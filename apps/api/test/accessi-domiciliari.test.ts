import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, homeVisitDetail } from '../src/db/schema';
import { buildExport } from '../src/export/export';
import { exportTables } from '../src/import/export-format';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Catalog {
  versione: string;
  atti: string[];
  assistenze: { codice: string; nome: string }[];
  voci: { codice: string; assistenza: string; compenso: string | null; fonte: string }[];
}

interface Summary {
  mese: string;
  accessi: { voce: string; paziente: string; inizio: string; voci: string; importo: number }[];
  perAssistenza: {
    codice: string | null;
    accessi: number;
    importo: number | null;
    riepilogo: { entroIl: string | null } | null;
    pazienti: { paziente: string; accessi: number }[];
  }[];
  totale: number | null;
  formati: { id: string }[];
}

/**
 * Accessi a domicilio (D353): la nota del diario con il contatto «A domicilio» porta le ore,
 * l'assistenza e le voci del catalogo delle cure domiciliari dello studio, fotografate; il
 * riepilogo del mese le conta per assistenza e paziente, con il CSV. Le voci dell'accordo nazionale
 * (ADI e ADP) si leggono dal catalogo dello studio, senza scriverne gli importi qui: quelli della
 * regione si provano nel suo pacchetto.
 */
describe('accessi a domicilio e riepilogo del mese (D353)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor = '';
  let catalog: Catalog;
  const req = (method: 'GET' | 'POST', url: string, cookie: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const diary = (patientId: string, body: object) =>
    req('POST', `/api/pazienti/${patientId}/voci`, doctor, {
      tipo: 'diario',
      data: '2026-10-14',
      contatto: 'domicilio',
      testo: 'Controllo a domicilio: TESTO-CLINICO-RISERVATO',
      ...body,
    });
  const ok = async (patientId: string, body: object) => {
    const res = await diary(patientId, body);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const amount = (code: string) => Number(catalog.voci.find((v) => v.codice === code)!.compenso);

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: new Date('2026-11-20T11:00:00Z') });
    doctor = await login(s, 'titolare');
    const res = await req('GET', '/api/cure-domiciliari/catalogo', doctor);
    expect(res.statusCode, res.body).toBe(200);
    catalog = res.json<Catalog>();
  });
  afterAll(async () => t?.drop());

  it('il catalogo dello studio ha l’ADI e l’ADP dell’accordo nazionale, con le fonti', () => {
    expect(catalog.assistenze.map((a) => a.codice)).toEqual(expect.arrayContaining(['ADI', 'ADP']));
    for (const code of ['ADI-ACCESSO', 'ADP-ACCESSO']) {
      const item = catalog.voci.find((v) => v.codice === code)!;
      expect(item.compenso).toMatch(/^\d+\.\d{2}$/);
      expect(item.fonte).toMatch(/allegato [89]/);
    }
  });

  it('l’accesso va con il contatto «A domicilio», con ore e voci del catalogo', async () => {
    const [p] = s.patients.titolare;
    const bad = async (body: object, message: RegExp) => {
      const res = await diary(p!, body);
      expect(res.statusCode, res.body).toBe(400);
      expect(res.body).toMatch(message);
    };
    const visit = { inizio: '09:30', fine: '10:10', assistenza: 'ADP', voci: ['ADP-ACCESSO'] };
    await bad({ contatto: 'studio', accesso: visit }, /va con il contatto «A domicilio»/);
    await bad({ accesso: { ...visit, fine: '09:30' } }, /l’ora di fine viene dopo/);
    await bad({ accesso: { ...visit, inizio: '25:00' } }, /inizio/);
    await bad({ accesso: { ...visit, assistenza: null } }, /vanno con il tipo di assistenza/);
    await bad({ accesso: { ...visit, assistenza: 'XYZ', voci: [] } }, /«XYZ» non c’è/);
    await bad({ accesso: { ...visit, voci: ['NON-ESISTE'] } }, /«NON-ESISTE» non c’è/);
    await bad({ accesso: { ...visit, voci: ['ADI-ACCESSO'] } }, /non è dell’assistenza ADP/);
    await bad({ accesso: { ...visit, voci: ['ADP-ACCESSO', 'ADP-ACCESSO'] } }, /una volta sola/);
  });

  it('il riepilogo del mese conta gli accessi per assistenza e paziente', async () => {
    const [a, b] = s.patients.titolare;
    const visit = { inizio: '09:30', fine: '10:10', assistenza: 'ADP', voci: ['ADP-ACCESSO'] };
    const first = await ok(a!, { accesso: visit });
    await ok(a!, { data: '2026-10-21', accesso: { ...visit, inizio: '11:00', fine: '11:20' } });
    await ok(b!, {
      accesso: { inizio: '15:00', fine: '15:45', assistenza: 'ADI', voci: ['ADI-ACCESSO'] },
    });
    // Fuori dai programmi, annullato, di un altro mese, senza accesso: tre non contano come ADP.
    await ok(b!, { data: '2026-10-02', accesso: { inizio: '08:00', fine: '08:30' } });
    const annulled = await ok(a!, { data: '2026-10-28', accesso: visit });
    const cancel = await req('POST', `/api/pazienti/${a}/voci/${annulled}/annulla`, doctor, {
      motivo: 'Scritta due volte',
    });
    expect(cancel.statusCode, cancel.body).toBe(200);
    await ok(a!, { data: '2026-11-03', accesso: visit });
    await ok(a!, { data: '2026-10-29' });

    // La nota ha l'accesso, con le voci fotografate.
    const notes = await req('GET', `/api/pazienti/${a}/voci?tipo=diario`, doctor);
    const note = notes
      .json<{ voci: { id: string; dettaglio: { accesso?: object } }[] }>()
      .voci.find((v) => v.id === first)!;
    expect(note.dettaglio.accesso).toMatchObject({
      inizio: '09:30',
      fine: '10:10',
      assistenza: { codice: 'ADP' },
      voci: [
        {
          codice: 'ADP-ACCESSO',
          compenso: catalog.voci.find((v) => v.codice === 'ADP-ACCESSO')!.compenso,
        },
      ],
      catalogo: catalog.versione,
    });

    const res = await req(
      'GET',
      `/api/archivi/${s.archives.titolare}/accessi-domiciliari?mese=2026-10`,
      doctor,
    );
    expect(res.statusCode, res.body).toBe(200);
    const r = res.json<Summary>();
    expect(r.accessi.map((x) => x.inizio)).toEqual(['08:00', '09:30', '15:00', '11:00']);
    const adp = r.perAssistenza.find((g) => g.codice === 'ADP')!;
    expect(adp).toMatchObject({ accessi: 2, riepilogo: { entroIl: '2026-11-10' } });
    expect(adp.pazienti).toEqual([expect.objectContaining({ paziente: a, accessi: 2 })]);
    expect(adp.importo).toBeCloseTo(2 * amount('ADP-ACCESSO'), 2);
    expect(r.perAssistenza.find((g) => g.codice === 'ADI')!.accessi).toBe(1);
    // In fondo gli accessi fuori dai programmi, senza importo né riepilogo.
    expect(r.perAssistenza.at(-1)).toMatchObject({
      codice: null,
      accessi: 1,
      importo: 0,
      riepilogo: null,
    });
    expect(r.totale).toBeCloseTo(2 * amount('ADP-ACCESSO') + amount('ADI-ACCESSO'), 2);

    // Una riga del registro per paziente del riepilogo.
    const logged = await t.db
      .select({ patientId: accessLog.patientId })
      .from(accessLog)
      .where(eq(accessLog.action, 'riepilogo_accessi_domiciliari'));
    expect(new Set(logged.map((l) => l.patientId))).toEqual(new Set([a, b]));
  });

  it('il CSV nei formati dei dati, senza il testo della nota', async () => {
    const url = `/api/archivi/${s.archives.titolare}/accessi-domiciliari/esportazione?mese=2026-10`;
    const summary = await req('GET', url, doctor);
    expect(summary.statusCode, summary.body).toBe(200);
    const lines = summary.body
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe('Assistenza;Cognome;Nome;Numero degli accessi');
    expect(lines.filter((l) => l.startsWith('ADP;'))).toHaveLength(1);
    expect(lines.find((l) => l.startsWith('ADP;'))).toMatch(/;2$/);
    const visits = await req('GET', `${url}&formato=registro-accessi`, doctor);
    expect(visits.body).toMatch(
      /^\uFEFF?Data;Ora di inizio;Ora di fine;Cognome;Nome;Codice fiscale;Assistenza;Voci;Importo/,
    );
    expect(visits.body).toMatch(/14\/10\/2026;09:30;10:10;/);
    expect(visits.body).toContain(amount('ADP-ACCESSO').toFixed(2).replace('.', ','));
    for (const body of [summary.body, visits.body]) expect(body).not.toContain('TESTO-CLINICO');
    const unknown = await req('GET', `${url}&formato=nessuno`, doctor);
    expect(unknown.statusCode).toBe(400);
  });

  it('lo leggono il titolare e la segreteria; non un altro medico, e il no resta nel registro', async () => {
    const url = `/api/archivi/${s.archives.titolare}/accessi-domiciliari?mese=2026-10`;
    expect((await req('GET', url, await login(s, 'segreteria'))).statusCode).toBe(200);
    for (const who of ['collega', 'sostituto'] as const) {
      const res = await req('GET', url, await login(s, who));
      expect(res.statusCode, `${who}: ${res.body}`).toBe(403);
    }
    const denied = await t.db
      .select()
      .from(accessLog)
      .where(
        and(eq(accessLog.action, 'riepilogo_accessi_domiciliari'), eq(accessLog.outcome, 'negato')),
      );
    expect(denied.length).toBeGreaterThanOrEqual(2);
    const list = await req('GET', '/api/accessi-domiciliari/archivi', await login(s, 'collega'));
    expect(list.json<{ archivi: { id: string }[] }>().archivi.map((a) => a.id)).not.toContain(
      s.archives.titolare,
    );
  });

  it('l’esportazione completa ha gli accessi; reimportata, le note lo dicono', async () => {
    const doc = await buildExport(t.db, s.archives.titolare, s.clock.now());
    const exported = (doc.tabelle as unknown as Record<string, { entry_id: string }[]>)
      .home_visit_detail!;
    const stored = await t.db.select().from(homeVisitDetail);
    expect(exported.map((r) => r.entry_id).sort()).toEqual(stored.map((r) => r.entryId).sort());
    // Solo quelli delle note in vigore: la nota annullata non si importa, e il suo accesso nemmeno.
    expect(exportTables(doc as unknown as Record<string, unknown>).notes).toContain(
      `${stored.length - 1} accessi a domicilio: ore, assistenza e voci da rendicontare non si importano da qui (restano nell’esportazione)`,
    );
  });

  it('gli accessi non si cancellano: si annulla la nota', async () => {
    const rows = await t.db.select().from(homeVisitDetail);
    expect(rows.length).toBeGreaterThan(0);
    const error = await t.db.execute(sql`delete from home_visit_detail`).then(
      () => null,
      (e: { message: string; cause?: { message: string } }) => e.cause?.message ?? e.message,
    );
    expect(error).toMatch(/non si cancellano/);
  });
});
