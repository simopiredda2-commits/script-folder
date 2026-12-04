import { ageAt } from '@mmg/domain';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, patient, refDrug, referenceDataset, vaccinationDetail } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { buildExport } from '../src/export/export';
import { entryHandlers } from '../src/import/destinations';
import { exportTables } from '../src/import/export-format';
import { influenzaCatalog } from '../src/influenza/catalog';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Catalog {
  versione: string;
  stagioni: {
    stagione: string;
    atti: string[];
    gruppi: { codice: string }[];
    categorie: { codice: string; gruppo: string; descrizione: string; fonte: string }[];
  }[];
  elenco: { categoria_fino_a_anni: number | null } | null;
}

interface FluList {
  stagione: string;
  vaccinati: {
    voce: string;
    paziente: string;
    data: string;
    eta: number;
    categoria: string | null;
    descrizioneCategoria: string | null;
    categoriaMancante: boolean;
  }[];
  senzaStagione: { voce: string; paziente: string }[];
  categorieMancanti: number;
  formati: { id: string }[];
}

const SEASON = '2026-2027';

/**
 * Vaccinazione antinfluenzale (D354): la voce della vaccinazione porta la stagione e la categoria
 * del catalogo dello studio, scelte dal medico; l'elenco della stagione per archivio le legge, con
 * la data di nascita e l'età, e le vaccinazioni con un vaccino antinfluenzale senza la stagione a
 * parte. Le categorie nazionali si leggono dal catalogo; che cosa chiede la regione si prova nel suo
 * pacchetto.
 */
describe('vaccinazione antinfluenzale ed elenco dei vaccinati (D354)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor = '';
  let catalog: Catalog;
  const req = (method: 'GET' | 'POST', url: string, cookie: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const vaccinate = (patientId: string, body: object) =>
    req('POST', `/api/pazienti/${patientId}/voci`, doctor, {
      tipo: 'vaccinazione',
      data: '2026-10-20',
      vaccino: 'Vaccino antinfluenzale di prova',
      ...body,
    });
  const ok = async (patientId: string, body: object) => {
    const res = await vaccinate(patientId, body);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const listUrl = () =>
    `/api/archivi/${s.archives.titolare}/vaccinazioni-antinfluenzali?stagione=${SEASON}`;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: new Date('2026-11-20T11:00:00Z') });
    doctor = await login(s, 'titolare');
    const res = await req('GET', '/api/antinfluenzale/catalogo', doctor);
    expect(res.statusCode, res.body).toBe(200);
    catalog = res.json<Catalog>();
    // Un vaccino antinfluenzale nella banca dati in vigore (anagrafica AIFA pubblica).
    const [ds] = await t.db
      .insert(referenceDataset)
      .values({
        kind: 'farmaci',
        series: 'farmaci-prova-antinfluenzale',
        title: 'Farmaci di prova',
        mappingVersion: '1',
        origin: 'trascrizione',
        sha256: 'prova-antinfluenzale',
        bytes: 1,
        validFrom: '2026-10-01',
        validFromBasis: 'atto',
        rows: 1,
        importedBy: 'prova',
      })
      .returning();
    await t.db.insert(refDrug).values({
      datasetId: ds!.id,
      aic: '043132036',
      name: 'FLUARIX TETRA',
      pack: '1 SIRINGA 0,5 ML',
      activeIngredient: 'VACCINO INFLUENZALE',
      atc: 'J07BB02',
    });
  });
  afterAll(async () => t?.drop());

  it('il catalogo ha le 29 categorie della Tabella 2 della circolare, con la fonte', () => {
    const season = catalog.stagioni.find((x) => x.stagione === SEASON)!;
    expect(season.atti[0]).toMatch(/prot\. 0005134 del 23\/06\/2026/);
    expect(season.gruppi).toHaveLength(4);
    const national = season.categorie.filter((c) => c.fonte === season.atti[0]);
    expect(national).toHaveLength(29);
    expect(national.map((c) => c.codice)).toEqual(
      expect.arrayContaining(['ETA-60', 'PATOLOGIA-A', 'PATOLOGIA-L', 'DONATORI-SANGUE']),
    );
    expect(national.find((c) => c.codice === 'ETA-60')!.descrizione).toBe(
      'Persone di età pari o superiore a 60 anni',
    );
  });

  it('stagione e categoria si controllano sul catalogo della stagione', async () => {
    const [p] = s.patients.titolare;
    const bad = async (body: object, message: RegExp) => {
      const res = await vaccinate(p!, body);
      expect(res.statusCode, res.body).toBe(400);
      expect(res.body).toMatch(message);
    };
    await bad({ categoria: 'ETA-60' }, /la categoria va con la stagione/);
    await bad({ stagione: '2019-2020' }, /la stagione antinfluenzale non è nel catalogo/);
    await bad({ stagione: '2026-2028' }, /due anni di seguito/);
    await bad({ stagione: SEASON, categoria: 'NON-ESISTE' }, /non è fra quelle della stagione/);
  });

  it('nell’importazione la riga fuori dal catalogo si scarta con il motivo, senza valori del file', () => {
    const handlers = entryHandlers(undefined, undefined, influenzaCatalog(null));
    const row = (extra: Record<string, string>) =>
      handlers.vaccinazioni.prepare(
        { data: '2026-10-20', vaccino: 'Vaccino antinfluenzale', ...extra },
        '2026-12-04',
      );
    expect(row({ stagione: SEASON, categoria: 'ETA-60' })).toMatchObject({ ok: true });
    expect(row({ stagione: '2019-2020' })).toEqual({
      ok: false,
      errors: ['Vaccinazione: la stagione antinfluenzale non è nel catalogo'],
    });
    expect(row({ stagione: SEASON, categoria: 'NON-ESISTE' })).toEqual({
      ok: false,
      errors: ['Vaccinazione: la categoria non è fra quelle della stagione antinfluenzale'],
    });
    expect(row({ categoria: 'ETA-60' })).toMatchObject({ ok: false });
  });

  it('l’elenco della stagione: vaccinati dell’archivio con età e categoria', async () => {
    const [a, b] = s.patients.titolare;
    const first = await ok(a!, { stagione: SEASON, categoria: 'ETA-60', lotto: 'LOTTO-1' });
    const second = await ok(b!, { stagione: SEASON });
    // Annullata, senza stagione con un vaccino antinfluenzale, un altro vaccino: fuori dall'elenco.
    const annulled = await ok(b!, { data: '2026-10-21', stagione: SEASON, categoria: 'CONTATTI' });
    const cancel = await req('POST', `/api/pazienti/${b}/voci/${annulled}/annulla`, doctor, {
      motivo: 'Scritta due volte',
    });
    expect(cancel.statusCode, cancel.body).toBe(200);
    const unseasoned = await ok(a!, { data: '2026-11-02', aic: '043132036' });
    await ok(b!, { data: '2026-10-25', vaccino: 'Vaccino di prova di un’altra malattia' });

    // La vaccinazione tiene l'archivio del medico e la categoria scelta.
    const [stored] = await t.db
      .select()
      .from(vaccinationDetail)
      .where(eq(vaccinationDetail.entryId, first));
    expect(stored).toMatchObject({
      archiveId: s.archives.titolare,
      influenzaSeason: SEASON,
      riskCategory: 'ETA-60',
    });

    const res = await req('GET', listUrl(), doctor);
    expect(res.statusCode, res.body).toBe(200);
    const r = res.json<FluList>();
    expect(r.vaccinati.map((v) => v.voce).sort()).toEqual([first, second].sort());
    const births = new Map(
      (
        await t.db
          .select({ id: patient.id, birthDate: patient.birthDate })
          .from(patient)
          .where(inArray(patient.id, [a!, b!]))
      ).map((x) => [x.id, x.birthDate]),
    );
    const upTo = catalog.elenco?.categoria_fino_a_anni ?? null;
    const one = r.vaccinati.find((v) => v.voce === first)!;
    expect(one).toMatchObject({
      paziente: a,
      data: '2026-10-20',
      eta: ageAt(births.get(a!)!, '2026-10-20'),
      categoria: 'ETA-60',
      descrizioneCategoria: 'Persone di età pari o superiore a 60 anni',
      categoriaMancante: false,
    });
    const two = r.vaccinati.find((v) => v.voce === second)!;
    const age = ageAt(births.get(b!)!, '2026-10-20');
    expect(two).toMatchObject({ categoria: null, eta: age });
    expect(two.categoriaMancante).toBe(upTo !== null && age <= upTo);
    expect(r.categorieMancanti).toBe(two.categoriaMancante ? 1 : 0);
    expect(r.senzaStagione.map((v) => v.voce)).toEqual([unseasoned]);

    // Una riga del registro per paziente dell'elenco.
    const logged = await t.db
      .select({ patientId: accessLog.patientId })
      .from(accessLog)
      .where(eq(accessLog.action, 'elenco_vaccinazioni_antinfluenzali'));
    expect(new Set(logged.map((l) => l.patientId))).toEqual(new Set([a, b]));
  });

  it('il CSV nei formati dei dati', async () => {
    const url = `/api/archivi/${s.archives.titolare}/vaccinazioni-antinfluenzali/esportazione?stagione=${SEASON}`;
    const list = await req('GET', url, doctor);
    expect(list.statusCode, list.body).toBe(200);
    const lines = list.body
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe(
      'Cognome;Nome;Codice fiscale;Data di nascita;Data della vaccinazione;Categoria;Descrizione della categoria',
    );
    expect(lines).toHaveLength(3);
    expect(lines.some((l) => l.includes(';20/10/2026;ETA-60;'))).toBe(true);
    const register = await req('GET', `${url}&formato=registro-vaccinazioni`, doctor);
    expect(register.body).toMatch(/^\uFEFF?Data della vaccinazione;Cognome;Nome;Codice fiscale/);
    expect(register.body).toContain('LOTTO-1');
    expect((await req('GET', `${url}&formato=nessuno`, doctor)).statusCode).toBe(400);
  });

  it('lo leggono il titolare e la segreteria; non un altro medico, e il no resta nel registro', async () => {
    // Una vaccinazione riservata: la vede il medico, non la segreteria, nemmeno nel CSV.
    const reserved = await ok(s.patients.titolare[0]!, {
      stagione: SEASON,
      categoria: 'ETA-60',
      riservata: true,
    });
    const secretary = await login(s, 'segreteria');
    const forSecretary = await req('GET', listUrl(), secretary);
    expect(forSecretary.statusCode).toBe(200);
    const secretaryList = forSecretary.json<FluList & { soloNonRiservate: boolean }>();
    expect(secretaryList.vaccinati.map((v) => v.voce)).not.toContain(reserved);
    expect(secretaryList.soloNonRiservate).toBe(true);
    const forDoctor = (await req('GET', listUrl(), doctor)).json<
      FluList & { soloNonRiservate: boolean }
    >();
    expect(forDoctor.vaccinati.map((v) => v.voce)).toContain(reserved);
    expect(forDoctor.soloNonRiservate).toBe(false);
    const csvUrl = `/api/archivi/${s.archives.titolare}/vaccinazioni-antinfluenzali/esportazione?stagione=${SEASON}&formato=registro-vaccinazioni`;
    const lines = (body: string) => body.split('\r\n').filter(Boolean).length;
    expect(lines((await req('GET', csvUrl, secretary)).body)).toBe(
      lines((await req('GET', csvUrl, doctor)).body) - 1,
    );
    for (const who of ['collega', 'sostituto'] as const) {
      const res = await req('GET', listUrl(), await login(s, who));
      expect(res.statusCode, `${who}: ${res.body}`).toBe(403);
    }
    const denied = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.action, 'elenco_vaccinazioni_antinfluenzali'),
          eq(accessLog.outcome, 'negato'),
        ),
      );
    expect(denied.length).toBeGreaterThanOrEqual(2);
    const archives = await req(
      'GET',
      '/api/vaccinazioni-antinfluenzali/archivi',
      await login(s, 'collega'),
    );
    expect(archives.json<{ archivi: { id: string }[] }>().archivi.map((x) => x.id)).not.toContain(
      s.archives.titolare,
    );
  });

  it('l’esportazione completa e la reimportazione portano stagione e categoria', async () => {
    const doc = await buildExport(t.db, s.archives.titolare, s.clock.now());
    const exported = (
      doc.tabelle as unknown as Record<string, { influenza_season: string | null }[]>
    ).vaccination_detail!;
    expect(exported.filter((r) => r.influenza_season === SEASON).length).toBeGreaterThanOrEqual(2);
    const vaccinations = exportTables(doc as unknown as Record<string, unknown>).tables.find(
      (x) => x.name === 'Vaccinazioni',
    )!;
    expect(vaccinations.records[0]!.cells).toEqual(
      expect.arrayContaining([
        'Stagione antinfluenzale (es. 2026-2027)',
        'Categoria della vaccinazione antinfluenzale (codice del catalogo)',
      ]),
    );
    expect(vaccinations.records.some((r) => r.cells.includes('ETA-60'))).toBe(true);
  });

  it('il database rifiuta una categoria senza stagione, e le vaccinazioni non si cancellano', async () => {
    const [row] = await t.db.select().from(vaccinationDetail).limit(1);
    const failure = (e: { message: string; cause?: { message: string } }) =>
      e.cause?.message ?? e.message;
    const noSeason = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(vaccinationDetail)
        .set({ influenzaSeason: null, riskCategory: 'ETA-60' })
        .where(eq(vaccinationDetail.entryId, row!.entryId)),
    ).then(() => null, failure);
    expect(noSeason).toMatch(/vaccination_detail_risk_category/);
    const error = await t.db.execute(sql`delete from vaccination_detail`).then(() => null, failure);
    expect(error).toMatch(/non si cancellano/);
  });
});
