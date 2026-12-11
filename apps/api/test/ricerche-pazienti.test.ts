import { buildFiscalCode } from '@mmg/domain';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  archive,
  clinicalEntry,
  exemption,
  patient,
  patientChoice,
  problemDetail,
  therapy,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { buildExport } from '../src/export/export';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Hit {
  pazienteId: string;
  nome: string;
  cognome: string;
  dataNascita: string;
  eta: number;
  sesso: string;
}
interface Result {
  data: string;
  inCarico: number;
  pazienti: Hit[];
}

/**
 * La ricerca dei pazienti con i criteri scritti dal medico, anche salvata (D294, D383, D392): sugli
 * assistiti in carico, con i problemi aperti e le ultime misure come il governo clinico, le terapie
 * non concluse e le esenzioni in corso. Solo il titolare; ogni ricerca va nel registro.
 */
describe('ricerca dei pazienti con i criteri del medico (D392)', () => {
  let t: TestDatabase;
  let s: Scenario;
  const cookies: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const post = (url: string, payload: object, cookie = cookies.titolare!) =>
    s.app.inject({ method: 'POST', url, headers: { cookie }, payload });
  const search = async (criteri: object, extra: object = {}) => {
    const res = await post('/api/ricerche/esegui', { criteri, ...extra });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Result>();
  };
  /** Solo i pazienti di questa prova, per chiave: lo scenario ha altri pazienti in carico. */
  const found = async (criteri: object) => {
    const keys = Object.fromEntries(Object.entries(ids).map(([k, v]) => [v, k]));
    return (await search(criteri)).pazienti.flatMap((p) => keys[p.pazienteId] ?? []);
  };

  async function addPatient(key: string, sex: 'M' | 'F', birth: string, inCare = true) {
    const [row] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(patient)
        .values({
          studioId: s.studioId,
          archiveId: s.archives.titolare,
          firstName: 'Prova',
          lastName: `Ricerca ${key}`,
          sex,
          birthDate: birth,
          fiscalCode: buildFiscalCode({
            surname: `Ricerca ${key}`,
            name: 'Prova',
            birthDate: birth,
            sex,
            placeCode: 'X001',
          }),
          createdAt: new Date('2026-01-01T09:00:00Z'),
        })
        .returning({ id: patient.id }),
    );
    ids[key] = row!.id;
    if (inCare)
      await t.db.insert(patientChoice).values({
        patientId: row!.id,
        doctorUserId: s.users.titolare.id,
        chosenOn: '2020-01-01',
        source: 'manual',
      });
    return row!.id;
  }
  async function problem(
    patientId: string,
    icdCode: string,
    extra: Partial<typeof problemDetail.$inferInsert> = {},
  ) {
    const [e] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(clinicalEntry)
        .values({
          patientId,
          kind: 'problem',
          occurredOn: '2025-01-10',
          authorUserId: s.users.titolare.id,
        })
        .returning({ id: clinicalEntry.id }),
    );
    await t.db
      .insert(problemDetail)
      .values({ entryId: e!.id, icdCode, description: `Problema ${icdCode} di prova`, ...extra });
  }
  async function lab(patientId: string, day: string, body: object) {
    const res = await post(`/api/pazienti/${patientId}/voci`, {
      tipo: 'esame_laboratorio',
      data: day,
      ...body,
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  }
  async function measure(patientId: string, key: string, value: string, day: string) {
    const res = await post(`/api/pazienti/${patientId}/voci`, {
      tipo: 'misura',
      data: day,
      parametro: key,
      valore: value,
    });
    expect(res.statusCode, res.body).toBe(201);
  }

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: new Date('2026-12-05T10:00:00Z') });
    for (const who of ['titolare', 'collega', 'segreteria', 'sostituto', 'amministratore'] as const)
      cookies[who] = await login(s, who);
    // A: diabete e ipertensione, metformina in corso, esenzione 013, pressione alta di recente.
    const a = await addPatient('A', 'F', '1950-03-01');
    await problem(a, '250.00');
    await problem(a, '401.9');
    // B: diabete; la metformina è conclusa; la pressione misurata due anni fa.
    const b = await addPatient('B', 'M', '1980-06-15');
    await problem(b, '250.00');
    // C: ipertensione; il diabete è risolto; nessuna misura.
    const c = await addPatient('C', 'F', '1940-01-01');
    await problem(c, '401.9');
    await problem(c, '250.00', { state: 'resolved', resolvedOn: '2025-06-01' });
    // D: diabete, ma senza una scelta del titolare: non è in carico.
    const d = await addPatient('D', 'M', '1960-01-01', false);
    await problem(d, '250.00');
    await withActor(t.db, s.users.titolare.id, async (tx) => {
      await tx.insert(therapy).values([
        {
          patientId: a,
          drugName: 'Metformina di prova 500 mg',
          activeIngredient: 'metformina cloridrato',
          atc: 'A10BA02',
          kind: 'chronic',
          startOn: '2024-01-01',
          createdBy: s.users.titolare.id,
        },
        {
          patientId: b,
          drugName: 'Metformina di prova 850 mg',
          activeIngredient: 'metformina cloridrato',
          atc: 'A10BA02',
          kind: 'chronic',
          startOn: '2023-01-01',
          endOn: '2025-12-31',
          status: 'ended',
          createdBy: s.users.titolare.id,
        },
        // Conclusa il giorno della ricerca: non conta, anche se la data di fine è quel giorno.
        {
          patientId: c,
          drugName: 'Metformina di prova 500 mg',
          activeIngredient: 'metformina cloridrato',
          atc: 'A10BA02',
          kind: 'chronic',
          startOn: '2025-01-01',
          endOn: '2026-12-05',
          status: 'ended',
          createdBy: s.users.titolare.id,
        },
        // Comincia dopo il giorno della ricerca: non conta.
        {
          patientId: c,
          drugName: 'Metformina di prova 1000 mg',
          activeIngredient: 'metformina cloridrato',
          atc: 'A10BA02',
          kind: 'chronic',
          startOn: '2027-01-01',
          createdBy: s.users.titolare.id,
        },
      ]);
      await tx.insert(exemption).values([
        { patientId: a, code: '013', validFrom: '2024-01-01', source: 'manual' },
        // Scaduta: non conta.
        {
          patientId: b,
          code: '013',
          validFrom: '2020-01-01',
          validTo: '2025-01-01',
          source: 'manual',
        },
        // Annullata: non conta.
        {
          patientId: c,
          code: '013',
          validFrom: '2024-01-01',
          source: 'manual',
          annulledAt: new Date('2026-01-10T10:00:00Z'),
          annulledBy: s.users.titolare.id,
          annulReason: 'Registrata per errore',
        },
      ]);
    });
    await measure(a, 'pressione_sistolica', '150', '2026-11-01');
    await measure(b, 'pressione_sistolica', '120', '2024-11-01');
    // Esami (D394, punto 12). A: emoglobina glicata con il codice LOINC, 6,5 % e poi 7,2 %.
    const hba1c = { esame: 'Emoglobina glicata', codiceLoinc: '4548-4', unita: '%' };
    await lab(a, '2026-03-01', { ...hba1c, valore: '6,5' });
    await lab(a, '2026-10-01', { ...hba1c, valore: '7,2' });
    // B: la stessa scritta a mano, senza codice, in mmol/mol.
    await lab(b, '2026-11-15', {
      esame: 'Emoglobina glicata (HbA1c)',
      valore: '58',
      unita: 'mmol/mol',
    });
    // C: una glicemia di due anni e mezzo fa.
    const glucose = { esame: 'Glicemia', codiceLoinc: '2345-7', unita: 'mg/dL' };
    await lab(c, '2024-06-01', { ...glucose, valore: '95' });
    // C: una glicemia recente scritta per errore e annullata: non conta.
    const wrong = await lab(c, '2026-11-20', { ...glucose, valore: '300' });
    const annul = await post(`/api/pazienti/${c}/voci/${wrong}/annulla`, {
      motivo: 'Registrata sul paziente sbagliato',
    });
    expect(annul.statusCode, annul.body).toBe(200);
    // D: non è in carico, anche con l'esame.
    await lab(d, '2026-10-01', { ...hba1c, valore: '8' });
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('i problemi aperti: uno dei codici, anche un secondo, nessuno degli esclusi; i risolti e i non in carico no', async () => {
    expect(await found({ con_problema: ['250'] })).toEqual(['A', 'B']);
    expect(await found({ con_problema: ['250.0'] })).toEqual(['A', 'B']);
    expect(await found({ con_problema: ['250'], anche_problema: ['401.9'] })).toEqual(['A']);
    expect(await found({ con_problema: ['250'], senza_problema: ['401'] })).toEqual(['B']);
    expect(await found({ con_problema: ['401'] })).toEqual(['A', 'C']);
  });

  it('età compiuta e sesso, con il nome, l’età e il sesso di ognuno', async () => {
    expect(await found({ eta_min: 70, sesso: 'F' })).toEqual(['A', 'C']);
    expect(await found({ eta_min: 75, eta_max: 80 })).toEqual(['A']);
    const r = await search({ con_problema: ['250'], sesso: 'M' });
    expect(r.data).toBe('2026-12-05');
    expect(r.inCarico).toBeGreaterThanOrEqual(3);
    expect(r.pazienti.find((p) => p.pazienteId === ids.B)).toMatchObject({
      nome: 'Prova',
      cognome: 'Ricerca B',
      eta: 46,
      sesso: 'M',
    });
  });

  it('terapie non concluse per codice ATC o principio attivo; esenzioni in corso', async () => {
    expect(await found({ terapia_atc: ['a10'] })).toEqual(['A']);
    expect(await found({ terapia_atc: ['A10BA02'] })).toEqual(['A']);
    expect(await found({ principio_attivo: 'METFOR' })).toEqual(['A']);
    // I caratteri jolly si cercano come lettere.
    expect(await found({ principio_attivo: 'met%' })).toEqual([]);
    expect(await found({ esenzione: ['013'] })).toEqual(['A']);
    expect(await found({ esenzione: ['013'], con_problema: ['401'] })).toEqual(['A']);
  });

  it('l’ultima misura fra due valori negli ultimi mesi, o nessuna misura negli ultimi mesi', async () => {
    const key = 'pressione_sistolica';
    expect(await found({ misura: { misura: key, mesi: 12, da: 140 } })).toEqual(['A']);
    expect(await found({ misura: { misura: key, mesi: 36, a: 130 } })).toEqual(['B']);
    expect(await found({ misura: { misura: key, mesi: 12, da: 100, a: 140 } })).toEqual([]);
    expect(await found({ senza_misura: { misura: key, mesi: 12 } })).toEqual(['B', 'C']);
  });

  it('esami: l’ultimo risultato per codice LOINC o per nome, fra due valori con l’unità; o nessun risultato (D394, punto 12)', async () => {
    expect(await found({ esame: { loinc: ['4548-4'], mesi: 12 } })).toEqual(['A']);
    expect(await found({ esame: { nome: 'GLICATA', mesi: 12 } })).toEqual(['A', 'B']);
    expect(await found({ esame: { loinc: ['2345-7'], nome: 'hba1c', mesi: 36 } })).toEqual([
      'B',
      'C',
    ]);
    expect(await found({ esame: { loinc: ['2345-7'], mesi: 12 } })).toEqual([]);
    // Con i valori conta l'ultimo risultato, con l'unità scritta: il 6,5 % di marzo no.
    expect(await found({ esame: { nome: 'glicata', mesi: 12, da: 7, unita: '%' } })).toEqual(['A']);
    expect(await found({ esame: { loinc: ['4548-4'], mesi: 12, a: 7, unita: '%' } })).toEqual([]);
    expect(
      await found({ esame: { nome: 'glicata', mesi: 12, da: 50, a: 60, unita: ' MMOL/mol ' } }),
    ).toEqual(['B']);
    expect(await found({ esame: { nome: 'glicata', mesi: 2, da: 7, unita: '%' } })).toEqual([]);
    expect(await found({ senza_esame: { loinc: ['2345-7'], mesi: 12 } })).toEqual(['A', 'B', 'C']);
    expect(await found({ senza_esame: { loinc: ['2345-7'], mesi: 36 } })).toEqual(['A', 'B']);
    expect(
      await found({ senza_esame: { nome: 'glicata', mesi: 12 }, con_problema: ['401'] }),
    ).toEqual(['C']);
  });

  it('criteri sbagliati: 400, senza eseguire', async () => {
    const bad = [
      {},
      { eta_min: 80, eta_max: 70 },
      { con_problema: ['ABC'] },
      { con_problema: [] },
      { con_problema: Array.from({ length: 21 }, (_, i) => String(100 + i)) },
      { terapia_atc: ['10A'] },
      { principio_attivo: 'me' },
      { misura: { misura: 'pressione_sistolica', mesi: 12, da: 150, a: 140 } },
      { misura: { misura: 'non_esiste', mesi: 12 } },
      { esame: { mesi: 12 } },
      { esame: { loinc: ['4548'], mesi: 12 } },
      { esame: { nome: 'gl', mesi: 12 } },
      { esame: { nome: 'glicata', mesi: 12, da: 7 } },
      { esame: { nome: 'glicata', mesi: 12, unita: '%' } },
      { esame: { nome: 'glicata', mesi: 12, da: 8, a: 7, unita: '%' } },
      { esame: { nome: 'glicata', mesi: 0 } },
      { senza_esame: { mesi: 12 } },
      { senza_esame: { nome: 'glicata', mesi: 12, da: 7 } },
      { sesso: 'X' },
      { altro: 1 },
    ];
    for (const criteri of bad)
      expect(
        (await post('/api/ricerche/esegui', { criteri })).statusCode,
        JSON.stringify(criteri),
      ).toBe(400);
  });

  it('solo il titolare, sui suoi archivi: la collega sul suo; segreteria e sostituto no, e il rifiuto va nel registro', async () => {
    for (const who of ['segreteria', 'sostituto', 'amministratore']) {
      const res = await post('/api/ricerche/esegui', { criteri: { sesso: 'F' } }, cookies[who]);
      expect(res.statusCode, who).toBe(403);
      const list = await s.app.inject({
        method: 'GET',
        url: '/api/ricerche',
        headers: { cookie: cookies[who]! },
      });
      expect(list.statusCode, who).toBe(403);
    }
    const refused = await t.db
      .select()
      .from(accessLog)
      .where(eq(accessLog.action, 'ricerca_pazienti'));
    expect(refused.filter((r) => r.outcome === 'negato')).toHaveLength(3);
    // La collega è titolare del suo archivio: cerca lì, e non trova i pazienti del titolare.
    const theirs = await post(
      '/api/ricerche/esegui',
      { criteri: { con_problema: ['250'] } },
      cookies.collega,
    );
    expect(theirs.statusCode, theirs.body).toBe(200);
    const hits = theirs.json<Result>().pazienti.map((p) => p.pazienteId);
    expect(hits.filter((id) => Object.values(ids).includes(id))).toEqual([]);
    const other = await post('/api/ricerche/esegui', {
      criteri: { sesso: 'F' },
      archivio: s.archives.collega,
    });
    expect(other.statusCode).toBe(403);
    // Anche l'archivio non permesso va nel registro come negato, con l'archivio chiesto.
    const denied = (
      await t.db.select().from(accessLog).where(eq(accessLog.action, 'ricerca_pazienti'))
    ).filter((r) => r.outcome === 'negato');
    expect(denied).toHaveLength(4);
    expect(denied.map((r) => r.details)).toContainEqual({ archivio: s.archives.collega });
  });

  it('ogni ricerca va nel registro: una riga per paziente trovato, con i criteri; nessuno, una riga', async () => {
    const logged = () =>
      t.db.select().from(accessLog).where(eq(accessLog.action, 'ricerca_pazienti'));
    const seen = new Set((await logged()).map((r) => r.id));
    await search({ con_problema: ['250'], anche_problema: ['401'] });
    let rows = (await logged()).filter((r) => !seen.has(r.id));
    rows.forEach((r) => seen.add(r.id));
    expect(rows.map((r) => r.patientId)).toEqual([ids.A]);
    expect(rows[0]).toMatchObject({
      outcome: 'consentito',
      details: {
        criteri: { con_problema: ['250'], anche_problema: ['401'] },
        archivi: [s.archives.titolare],
        trovati: 1,
      },
    });
    // Due trovati, due righe.
    await search({ con_problema: ['401'] });
    rows = (await logged()).filter((r) => !seen.has(r.id));
    rows.forEach((r) => seen.add(r.id));
    expect(rows.map((r) => r.patientId).sort()).toEqual([ids.A, ids.C].sort());
    expect(rows.every((r) => (r.details as { trovati: number }).trovati === 2)).toBe(true);
    await search({ con_problema: ['999'] });
    rows = (await logged()).filter((r) => !seen.has(r.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ patientId: null, details: { trovati: 0 } });
  });

  it('stampa e CSV dei trovati: il servizio rifà la ricerca e la registra come stampa o come esportazione, una riga per paziente (D394, punto 13)', async () => {
    const logged = (action: string) =>
      t.db.select().from(accessLog).where(eq(accessLog.action, action));
    const criteri = { con_problema: ['401'] };
    const printed = await post('/api/ricerche/stampa', { criteri });
    expect(printed.statusCode, printed.body).toBe(200);
    const list = printed.json<Result>();
    const all = list.pazienti.map((p) => p.pazienteId).sort();
    expect(all.filter((id) => Object.values(ids).includes(id))).toEqual([ids.A, ids.C].sort());
    const printRows = await logged('stampa_ricerca_pazienti');
    expect(printRows.map((r) => r.patientId).sort()).toEqual(all);
    expect(printRows[0]).toMatchObject({
      outcome: 'consentito',
      details: { criteri, archivi: [s.archives.titolare], trovati: all.length },
    });

    const csv = await post('/api/ricerche/csv', { criteri });
    expect(csv.statusCode, csv.body).toBe(200);
    expect(csv.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(csv.headers['content-disposition']).toBe(
      `attachment; filename="ricerca-pazienti-${list.data}.csv"`,
    );
    const [{ name }] = (await t.db
      .select({ name: archive.name })
      .from(archive)
      .where(eq(archive.id, s.archives.titolare))) as [{ name: string }];
    const lines = csv.body
      .replace(/^\uFEFF/, '')
      .trimEnd()
      .split('\r\n');
    expect(lines[0]).toBe('cognome;nome;data_nascita;eta;sesso;archivio');
    expect(lines.slice(1).sort()).toEqual(
      list.pazienti
        .map((p) => [p.cognome, p.nome, p.dataNascita, p.eta, p.sesso, name].join(';'))
        .sort(),
    );
    const csvRows = await logged('esportazione_ricerca_pazienti');
    expect(csvRows.map((r) => r.patientId).sort()).toEqual(all);
    expect(csvRows[0]).toMatchObject({
      outcome: 'consentito',
      details: { criteri, trovati: all.length },
    });

    // Nessun trovato: il CSV ha solo l'intestazione, e nel registro c'è una riga senza paziente.
    const none = await post('/api/ricerche/csv', { criteri: { con_problema: ['999'] } });
    expect(none.body.replace(/^\uFEFF/, '')).toBe(
      'cognome;nome;data_nascita;eta;sesso;archivio\r\n',
    );
    expect(
      (await logged('esportazione_ricerca_pazienti')).filter((r) => !r.patientId),
    ).toHaveLength(1);

    // Chi non può cercare non stampa e non scarica, e nemmeno il titolare in un archivio non suo:
    // ogni rifiuto va nel registro come negato, con l'azione dell'uscita.
    for (const [url, action] of [
      ['/api/ricerche/stampa', 'stampa_ricerca_pazienti'],
      ['/api/ricerche/csv', 'esportazione_ricerca_pazienti'],
    ] as const) {
      expect((await post(url, { criteri }, cookies.segreteria)).statusCode, url).toBe(403);
      expect((await post(url, { criteri, archivio: s.archives.collega })).statusCode, url).toBe(
        403,
      );
      const denied = (await logged(action)).filter((r) => r.outcome === 'negato');
      expect(
        denied.map((r) => r.details),
        url,
      ).toEqual(
        expect.arrayContaining([
          { permesso: 'patient_search.run' },
          { archivio: s.archives.collega },
        ]),
      );
      expect(denied, url).toHaveLength(2);
    }
  });

  it('le ricerche salvate sono del medico: nome, criteri, modifica, nome doppio, eliminazione', async () => {
    const criteri = {
      con_problema: ['250'],
      senza_misura: { misura: 'pressione_sistolica', mesi: 12 },
    };
    let res = await post('/api/ricerche', { nome: 'Diabetici senza pressione', criteri });
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json<{ id: string }>().id;
    expect(
      (await post('/api/ricerche', { nome: 'Diabetici senza pressione', criteri })).statusCode,
    ).toBe(409);
    expect((await post('/api/ricerche', { nome: ' ', criteri })).statusCode).toBe(400);
    expect((await post('/api/ricerche', { nome: 'Vuota', criteri: {} })).statusCode).toBe(400);
    const list = async (cookie = cookies.titolare!) =>
      (await s.app.inject({ method: 'GET', url: '/api/ricerche', headers: { cookie } })).json<{
        archivi: { id: string; nome: string }[];
        ricerche: { id: string; nome: string; criteri: object }[];
      }>();
    let mine = await list();
    expect(mine.archivi.map((a) => a.id)).toEqual([s.archives.titolare]);
    expect(mine.ricerche).toEqual([
      expect.objectContaining({ id, nome: 'Diabetici senza pressione', criteri }),
    ]);
    // Eseguita dalla ricerca salvata: il registro dice quale.
    const run = await search(criteri, { ricerca: id });
    expect(run.pazienti.some((p) => p.pazienteId === ids.B)).toBe(true);
    res = await s.app.inject({
      method: 'PUT',
      url: `/api/ricerche/${id}`,
      headers: { cookie: cookies.titolare! },
      payload: { nome: 'Diabetici', criteri: { con_problema: ['250'] } },
    });
    expect(res.statusCode, res.body).toBe(200);
    mine = await list();
    expect(mine.ricerche.map((r) => [r.nome, r.criteri])).toEqual([
      ['Diabetici', { con_problema: ['250'] }],
    ]);
    // La collega non la vede e non la tocca, nemmeno con l'identificativo.
    for (const method of ['PUT', 'DELETE'] as const) {
      const other = await s.app.inject({
        method,
        url: `/api/ricerche/${id}`,
        headers: { cookie: cookies.collega! },
        ...(method === 'PUT' ? { payload: { nome: 'X', criteri: { sesso: 'F' } } } : {}),
      });
      expect([403, 404], method).toContain(other.statusCode);
    }
    // Va nell'esportazione dell'archivio del titolare, con i criteri.
    const doc = await buildExport(t.db, s.archives.titolare, s.clock.now());
    expect(
      (doc.tabelle.saved_patient_search as { name: string; criteria: object }[]).map((r) => [
        r.name,
        r.criteria,
      ]),
    ).toEqual([['Diabetici', { con_problema: ['250'] }]]);
    res = await s.app.inject({
      method: 'DELETE',
      url: `/api/ricerche/${id}`,
      headers: { cookie: cookies.titolare! },
    });
    expect(res.statusCode).toBe(200);
    expect((await list()).ricerche).toEqual([]);
    expect(
      (
        await s.app.inject({
          method: 'DELETE',
          url: `/api/ricerche/${id}`,
          headers: { cookie: cookies.titolare! },
        })
      ).statusCode,
    ).toBe(404);
  });
});
