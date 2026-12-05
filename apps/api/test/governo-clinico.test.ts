import { buildFiscalCode } from '@mmg/domain';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  aft,
  aftMember,
  clinicalEntry,
  measurementDetail,
  patient,
  patientArchiveMove,
  patientChoice,
  problemDetail,
  riskFactorDetail,
  vaccinationDetail,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { checkMeasureKeys, governanceCatalog as studioCatalogFor } from '../src/governance/catalog';
import { median, monthsBefore } from '../src/governance/engine';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Indicator {
  id: string;
  numeratore: number | null;
  denominatore: number | null;
  valore: number | null;
  daCompletare: string | null;
  stato: { tipo: string; testo: string } | null;
  aft: { mediana: number | null; insieme: number | null; medici: number } | null;
}
interface Report {
  al: string;
  stagione: string;
  assistiti: number;
  senzaScelta: number;
  aft: { nome: string; condivido: boolean; medici: number } | null;
  aree: { id: string; titolo: string; indicatori: Indicator[] }[];
  scadenze: {
    id: string;
    titolo: string;
    entroIl: string | null;
    conteggio: string;
    avviso: boolean;
  }[];
}

const SEASON = '2026-2027';

/**
 * Governo clinico (D360–D362): i conteggi per archivio a una data, sugli assistiti in carico quel
 * giorno (archivio, scelta del titolare, in vita), con gli indicatori del catalogo nazionale e del
 * pacchetto della regione dello studio. Solo numeri: nessun nome. Il confronto con l'AFT solo con
 * il consenso del titolare e con almeno tre medici che condividono.
 */
describe('governo clinico: conteggi per archivio (D361, D362)', () => {
  let t: TestDatabase;
  let a: Scenario;
  let b: Scenario;
  const cookies: Record<string, string> = {};
  const ids: Record<string, string> = {};
  /** I pazienti dello scenario senza scelta, già nell'archivio prima dei nostri. */
  let baseline = 0;
  const get = (url: string, cookie: string) =>
    a.app.inject({ method: 'GET', url, headers: { cookie } });
  const reportOf = async (archiveId: string, cookie: string, day?: string) => {
    const res = await get(
      `/api/archivi/${archiveId}/governo-clinico${day ? `?al=${day}` : ''}`,
      cookie,
    );
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Report>();
  };
  const indicator = (r: Report, id: string) =>
    r.aree.flatMap((x) => x.indicatori).find((i) => i.id === id)!;

  async function addPatient(
    s: Scenario,
    archiveId: string,
    who: { key: string; sex: 'M' | 'F'; birth: string; deceasedOn?: string },
  ) {
    const [row] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(patient)
        .values({
          studioId: s.studioId,
          archiveId,
          firstName: 'Prova',
          lastName: `Governo ${who.key}`,
          sex: who.sex,
          birthDate: who.birth,
          fiscalCode: buildFiscalCode({
            surname: `Governo ${who.key}`,
            name: 'Prova',
            birthDate: who.birth,
            sex: who.sex,
            placeCode: 'X001',
          }),
          // Registrato prima del giorno del conteggio, qualunque sia il giorno della prova.
          createdAt: new Date('2026-01-01T09:00:00Z'),
          ...(who.deceasedOn ? { status: 'deceased' as const, deceasedOn: who.deceasedOn } : {}),
        })
        .returning({ id: patient.id }),
    );
    ids[who.key] = row!.id;
    return row!.id;
  }
  const choose = (patientId: string, doctor: string, from: string, endedOn?: string) =>
    t.db.insert(patientChoice).values({
      patientId,
      doctorUserId: doctor,
      chosenOn: from,
      endedOn: endedOn ?? null,
      source: 'manual',
    });
  async function entry(
    s: Scenario,
    patientId: string,
    kind: 'problem' | 'measurement' | 'risk_factor' | 'vaccination',
    day: string,
    annulled = false,
  ) {
    const [e] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(clinicalEntry)
        .values({
          patientId,
          kind,
          occurredOn: day,
          authorUserId: s.users.titolare.id,
          reserved: kind === 'problem',
          ...(annulled
            ? {
                status: 'annulled' as const,
                annulledAt: new Date(),
                annulledBy: s.users.titolare.id,
                annulReason: 'Registrata per errore',
              }
            : {}),
        })
        .returning({ id: clinicalEntry.id }),
    );
    return e!.id;
  }
  const problem = async (
    patientId: string,
    detail: Partial<typeof problemDetail.$inferInsert> & { description: string },
    day = '2025-01-10',
  ) => {
    const entryId = await entry(a, patientId, 'problem', day);
    await t.db.insert(problemDetail).values({ entryId, ...detail });
  };
  /** Le misure dal servizio, come le registra il medico: la voce porta il nome del parametro. */
  const measure = async (patientId: string, key: string, day: string) => {
    const res = await a.app.inject({
      method: 'POST',
      url: `/api/pazienti/${patientId}/voci`,
      headers: { cookie: cookies.titolare! },
      payload: { tipo: 'misura', data: day, parametro: key, valore: key === 'peso' ? '70' : '130' },
    });
    expect(res.statusCode, res.body).toBe(201);
  };
  const smoking = async (patientId: string, status: 'yes' | 'no' | 'unknown', day: string) => {
    const entryId = await entry(a, patientId, 'risk_factor', day);
    await t.db
      .insert(riskFactorDetail)
      .values({ entryId, factor: 'fumo', value: status, smokingStatus: status });
  };
  const flu = async (
    patientId: string,
    day: string,
    opts: { season?: string; category?: string; annulled?: boolean } = {},
  ) => {
    const entryId = await entry(a, patientId, 'vaccination', day, opts.annulled);
    await t.db.insert(vaccinationDetail).values({
      entryId,
      vaccine: 'Vaccino antinfluenzale di prova',
      archiveId: a.archives.titolare,
      influenzaSeason: opts.season ?? SEASON,
      riskCategory: opts.category ?? null,
    });
  };

  beforeAll(async () => {
    t = await createTestDatabase();
    const clock = { clockAt: new Date('2026-12-05T10:00:00Z') };
    a = await createScenario(t.db, { name: 'Studio A di prova' }, clock);
    b = await createScenario(t.db, { name: 'Studio B di prova' }, clock);
    cookies.titolare = await login(a, 'titolare');
    cookies.collega = await login(a, 'collega');
    cookies.segreteria = await login(a, 'segreteria');
    cookies.sostituto = await login(a, 'sostituto');
    cookies.bTitolare = await login(b, 'titolare');
    const owner = a.users.titolare.id;
    const arch = a.archives.titolare;
    baseline = (await reportOf(arch, cookies.titolare)).senzaScelta;
    // In carico il 5/12/2026: P1, P2, P6, P8 (arrivato dall'archivio della collega), P9.
    const p1 = await addPatient(a, arch, { key: 'p1', sex: 'F', birth: '1950-03-01' });
    await choose(p1, owner, '2020-01-01');
    await flu(p1, '2026-10-20');
    await problem(p1, { icdCode: '250.00', description: 'Diabete mellito', onsetOn: '2018-04-01' });
    await measure(p1, 'peso', '2026-06-01');
    await measure(p1, 'pressione_sistolica', '2023-01-01');
    await smoking(p1, 'no', '2025-01-01');
    const p2 = await addPatient(a, arch, { key: 'p2', sex: 'M', birth: '1955-07-10' });
    await choose(p2, owner, '2021-05-01');
    await problem(p2, {
      icdCode: '428.0',
      description: 'Scompenso cardiaco',
      state: 'resolved',
      onsetOn: '2025-01-01',
      resolvedOn: '2026-03-01',
    });
    await problem(p2, {
      icdCode: 'E11.9',
      icdSystem: 'ICD-10-IM',
      icd9OutputCode: '250.00',
      description: 'Diabete mellito di tipo 2',
    });
    await problem(p2, { icdCode: '401.9', description: 'Ipertensione', state: 'suspected' });
    await measure(p2, 'peso', monthsBefore('2026-12-05', 24));
    await smoking(p2, 'unknown', '2025-01-01');
    // Fuori: P3 con la scelta cessata, P4 deceduto, P5 senza scelta.
    const p3 = await addPatient(a, arch, { key: 'p3', sex: 'F', birth: '1990-02-02' });
    await choose(p3, owner, '2019-01-01', '2026-06-30');
    const p4 = await addPatient(a, arch, {
      key: 'p4',
      sex: 'M',
      birth: '1940-01-01',
      deceasedOn: '2026-11-01',
    });
    await choose(p4, owner, '2010-01-01');
    await addPatient(a, arch, { key: 'p5', sex: 'F', birth: '1980-05-05' });
    const p6 = await addPatient(a, arch, { key: 'p6', sex: 'M', birth: '1960-01-01' });
    await choose(p6, owner, '2015-01-01');
    await flu(p6, '2025-10-20', { season: '2025-2026' });
    await flu(p6, '2026-10-21', { annulled: true });
    await measure(p6, 'pressione_sistolica', '2025-01-01');
    // P8: nell'archivio della collega fino all'1/9/2026, poi del titolare.
    const p8 = await addPatient(a, arch, { key: 'p8', sex: 'F', birth: '1945-04-04' });
    await choose(p8, a.users.collega.id, '2015-01-01', '2026-09-01');
    await choose(p8, owner, '2026-09-01');
    await t.db.insert(patientArchiveMove).values({
      studioId: a.studioId,
      patientId: p8,
      fromArchiveId: a.archives.collega,
      toArchiveId: arch,
      movedAt: new Date('2026-09-01T08:00:00Z'),
      movedBy: owner,
    });
    await flu(p8, '2026-11-10', { category: 'ETA-60' });
    const p9 = await addPatient(a, arch, { key: 'p9', sex: 'M', birth: '1975-06-06' });
    await choose(p9, owner, '2018-01-01');
    await flu(p9, '2026-10-25');
  });
  afterAll(async () => t?.drop());

  it('conta gli assistiti in carico quel giorno: archivio, scelta del titolare, in vita', async () => {
    const r = await reportOf(a.archives.titolare, cookies.titolare!);
    expect(r.al).toBe('2026-12-05');
    expect(r.stagione).toBe(SEASON);
    expect(r.assistiti).toBe(5);
    // P3 (scelta cessata) e P5 (nessuna scelta): nell'archivio, fuori dai conteggi.
    expect(r.senzaScelta - baseline).toBe(2);
    expect(r.aree.map((x) => x.id)).toEqual([
      'aft',
      'gestione-integrata-diabete',
      'screening',
      'antinfluenzale',
      'malattie-croniche',
      'completezza',
    ]);
    expect(r.aree.find((x) => x.id === 'antinfluenzale')!.titolo).toBe(
      `Vaccinazione antinfluenzale ${SEASON}`,
    );
  });

  it('antinfluenzale dai 65 anni: vaccinati della stagione, da chiunque; le annullate no', async () => {
    const r = await reportOf(a.archives.titolare, cookies.titolare!);
    const i = indicator(r, 'antinfluenzale-65-anni');
    expect([i.numeratore, i.denominatore, i.valore]).toEqual([2, 4, 50]);
    expect(i.stato).toEqual({ tipo: 'warn', testo: expect.stringMatching(/Sotto il 75 %/) });
  });

  it('la categoria nell’elenco: chi l’accordo la chiede e manca è un errore da sistemare', async () => {
    const r = await reportOf(a.archives.titolare, cookies.titolare!);
    const i = indicator(r, 'antinfluenzale-categoria');
    expect([i.numeratore, i.denominatore]).toEqual([0, 1]);
    expect(i.stato).toEqual({ tipo: 'err', testo: expect.stringMatching(/^1 senza categoria/) });
    expect(i.aft).toBeNull();
    const list = r.scadenze.find((d) => d.id === 'vaccinati-antinfluenzali')!;
    expect(list).toMatchObject({ entroIl: '2027-01-31', avviso: true });
    expect(list.conteggio).toBe('3 vaccinati, 1 senza categoria');
  });

  it('malattie croniche dai codici ICD-9-CM dei problemi aperti, anche da ICD-10-IM', async () => {
    const r = await reportOf(a.archives.titolare, cookies.titolare!);
    expect(indicator(r, 'cronici-diabete')).toMatchObject({
      numeratore: 2,
      denominatore: 5,
      valore: 40,
    });
    // Lo scompenso di P2 è risolto dall'1/3/2026: oggi non conta, a febbraio sì.
    expect(indicator(r, 'cronici-scompenso')).toMatchObject({ numeratore: 0, denominatore: 5 });
    const feb = await reportOf(a.archives.titolare, cookies.titolare!, '2026-02-01');
    expect(indicator(feb, 'cronici-scompenso').numeratore).toBe(1);
    expect(indicator(r, 'cronici-bpco')).toMatchObject({
      valore: null,
      numeratore: null,
      daCompletare: expect.stringMatching(/./),
    });
  });

  it('completezza: fumo registrato (non «non noto»), peso e pressione negli ultimi 24 mesi', async () => {
    const r = await reportOf(a.archives.titolare, cookies.titolare!);
    expect(indicator(r, 'completezza-fumo')).toMatchObject({ numeratore: 1, denominatore: 5 });
    // Il peso di P2 è di 24 mesi esatti prima: fuori dalla finestra.
    expect(indicator(r, 'completezza-peso')).toMatchObject({ numeratore: 1, denominatore: 5 });
    expect(indicator(r, 'completezza-pressione')).toMatchObject({ numeratore: 1, denominatore: 5 });
    // La voce porta il nome del parametro, non la chiave: il conteggio passa dall'uno all'altra.
    const [row] = await t.db
      .select({ measure: measurementDetail.measure })
      .from(measurementDetail)
      .innerJoin(clinicalEntry, eq(clinicalEntry.id, measurementDetail.entryId))
      .where(eq(clinicalEntry.patientId, ids.p1!))
      .limit(1);
    expect(['Peso', 'Pressione sistolica']).toContain(row!.measure);
  });

  it('a una data passata: chi era in carico allora, e nell’archivio in cui era', async () => {
    const june = await reportOf(a.archives.titolare, cookies.titolare!, '2026-06-01');
    // P3 (scelta fino al 30/6) e P4 (deceduto a novembre) sì; P8 era della collega.
    expect(june.assistiti).toBe(6);
    const colleague = await reportOf(a.archives.collega, cookies.collega!, '2026-06-01');
    expect(colleague.assistiti).toBe(1);
    const res = await get(
      `/api/archivi/${a.archives.titolare}/governo-clinico?al=2026-12-06`,
      cookies.titolare!,
    );
    expect(res.statusCode).toBe(400);
  });

  it('la segreteria legge i conteggi; chi ha solo l’accesso concesso no, e resta nel registro', async () => {
    const r = await reportOf(a.archives.titolare, cookies.segreteria!);
    expect(r.assistiti).toBe(5);
    expect(JSON.stringify(r)).not.toMatch(/Governo p\d/);
    const list = await get('/api/governo-clinico/archivi', cookies.segreteria!);
    expect(list.json<{ archivi: { nome: string }[] }>().archivi.map((x) => x.nome)).toEqual([
      'Archivio Marchi',
      'Archivio Serra',
    ]);
    const denied = await get(
      `/api/archivi/${a.archives.titolare}/governo-clinico`,
      cookies.sostituto!,
    );
    expect(denied.statusCode).toBe(403);
    const logs = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.action, 'governo_clinico'), eq(accessLog.studioId, a.studioId)));
    expect(logs.filter((l) => l.outcome === 'negato')).toHaveLength(1);
    expect(logs.every((l) => l.patientId === null)).toBe(true);
  });

  it('il CSV per l’ASL: solo numeri, uno per indicatore, con la fonte e la versione', async () => {
    const res = await get(
      `/api/archivi/${a.archives.titolare}/governo-clinico/esportazione`,
      cookies.titolare!,
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    const lines = res.body
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe(
      'archivio;al;area;indicatore;codici;numeratore;denominatore;percentuale;stato;mediana_aft;aft_insieme;punti;punti_possibili;media_punti_aft;fonte;catalogo',
    );
    const diabetes = lines.find((l) => l.includes(';250;'))!;
    expect(diabetes).toMatch(/;2;5;40,0;/);
    expect(res.body).not.toMatch(/Governo p\d/);
  });

  it('il confronto con l’AFT: con il consenso, e con almeno tre medici che condividono', async () => {
    const [group] = await t.db
      .insert(aft)
      .values({ name: 'AFT di prova', createdBy: a.users.titolare.id })
      .returning();
    const doctors = [a.users.titolare.id, a.users.collega.id, b.users.titolare.id];
    await t.db
      .insert(aftMember)
      .values(doctors.map((userId) => ({ aftId: group!.id, userId, joinedAt: new Date() })));
    const share = async (cookie: string, on: boolean, s: Scenario = a) => {
      const res = await s.app.inject({
        method: 'POST',
        url: `/api/aft/${group!.id}/conteggi`,
        headers: { cookie },
        payload: { condivide: on },
      });
      expect(res.statusCode, res.body).toBe(200);
    };
    // Senza il consenso del titolare il confronto non c'è.
    let r = await reportOf(a.archives.titolare, cookies.titolare!);
    expect(r.aft).toEqual({ nome: 'AFT di prova', condivido: false, medici: 0 });
    expect(indicator(r, 'cronici-diabete').aft).toBeNull();
    // Un assistito diabetico per la collega e per il medico dell'altro studio.
    for (const [s, archiveId, owner, key] of [
      [a, a.archives.collega, a.users.collega.id, 'c1'],
      [b, b.archives.titolare, b.users.titolare.id, 'b1'],
    ] as const) {
      const id = await addPatient(s, archiveId, { key, sex: 'F', birth: '1950-01-01' });
      await choose(id, owner, '2020-01-01');
      const entryId = await entry(s, id, 'problem', '2025-01-01');
      await t.db
        .insert(problemDetail)
        .values({ entryId, icdCode: '250.00', description: 'Diabete mellito' });
    }
    await share(cookies.titolare!, true);
    await share(cookies.collega!, true);
    r = await reportOf(a.archives.titolare, cookies.titolare!);
    // Due medici: né mediana né insieme, perché direbbero il valore dell'altro.
    expect(indicator(r, 'cronici-diabete').aft).toEqual({
      mediana: null,
      insieme: null,
      medici: 2,
    });
    await share(cookies.bTitolare!, true, b);
    r = await reportOf(a.archives.titolare, cookies.titolare!);
    expect(r.aft).toEqual({ nome: 'AFT di prova', condivido: true, medici: 3 });
    // 40 %, 100 %, 100 %: mediana 100; insieme (2 + 1 + 1) / (5 + 1 + 1).
    const d = indicator(r, 'cronici-diabete').aft!;
    expect(d.medici).toBe(3);
    expect(d.mediana).toBe(100);
    expect(d.insieme).toBeCloseTo((4 / 7) * 100, 6);
    // Chi smette di condividere esce dal confronto: di nuovo due medici.
    await share(cookies.collega!, false);
    r = await reportOf(a.archives.titolare, cookies.titolare!);
    expect(indicator(r, 'cronici-diabete').aft!.medici).toBe(2);
  });

  it('una misura che il programma non registra ferma il catalogo al caricamento', () => {
    const catalog = studioCatalogFor(null);
    expect(checkMeasureKeys(catalog)).toBe(catalog);
    const wrong = structuredClone(catalog);
    const i = wrong.indicatori.find((x) => x.id === 'completezza-peso')!;
    if (i.calcolo?.tipo === 'quota' && i.calcolo.criterio.tipo === 'misura')
      i.calcolo.criterio.misure = ['peso_corporeo'];
    expect(() => checkMeasureKeys(wrong)).toThrow(
      'completezza-peso: misure che il programma non registra: peso_corporeo',
    );
  });

  it('aritmetica: mediana e mesi prima', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(monthsBefore('2026-12-05', 24)).toBe('2024-12-05');
    expect(monthsBefore('2026-03-31', 1)).toBe('2026-02-28');
    expect(monthsBefore('2026-01-15', 13)).toBe('2024-12-15');
  });
});
