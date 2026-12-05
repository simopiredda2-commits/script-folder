import { buildFiscalCode } from '@mmg/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  aft,
  aftMember,
  clinicalEntry,
  patient,
  patientChoice,
  problemDetail,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Status {
  tipo: string;
  testo: string;
}
interface Indicator {
  id: string;
  numeratore: number | null;
  denominatore: number | null;
  stato: Status | null;
  punti: { ottenuti: number; possibili: number; soglia: number } | null;
}
interface Area {
  id: string;
  periodo: { dal: string; al: string; testo: string; gruppo: string; fonte: string } | null;
  punteggio: {
    totale: number;
    massimo: number;
    stato: Status | null;
    fasce: { da: number; a: number; individuali: string | null; gruppo: string | null }[];
    nomeGruppo: string | null;
    gruppo: {
      nome: string;
      media: number | null;
      medici: number;
      fascia: { da: number; a: number } | null;
    } | null;
  } | null;
  indicatori: Indicator[];
}
interface Report {
  aree: Area[];
  scadenze: { id: string; titolo: string; entroIl: string | null; conteggio: string }[];
}

/**
 * I livelli appropriati di performance della gestione integrata del diabete (D365), su pazienti
 * inventati: chi si conta (tipo 2 dai codici, adulti, fuori la gravidanza, con l'adesione in corso),
 * gli esami per codice LOINC e unità, l'ultimo valore negli ultimi 12 mesi, i punti, la fascia, la
 * media dell'AFT solo dal 1° agosto 2026 e la dichiarazione con i dati al 30 luglio.
 */
describe('governo clinico: gestione integrata del diabete, LAP (D365)', () => {
  let t: TestDatabase;
  let a: Scenario;
  let b: Scenario;
  const cookies: Record<string, string> = {};

  async function addPatient(
    s: Scenario,
    archiveId: string,
    doctor: string,
    key: string,
    birth: string,
    codes: string[],
  ) {
    const sex = key.charCodeAt(1) % 2 ? 'M' : 'F';
    const [row] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(patient)
        .values({
          studioId: s.studioId,
          archiveId,
          firstName: 'Prova',
          lastName: `Diabete ${key}`,
          sex,
          birthDate: birth,
          fiscalCode: buildFiscalCode({
            surname: `Diabete ${key}`,
            name: 'Prova',
            birthDate: birth,
            sex,
            placeCode: 'X001',
          }),
          createdAt: new Date('2026-01-01T09:00:00Z'),
        })
        .returning({ id: patient.id }),
    );
    const id = row!.id;
    await t.db
      .insert(patientChoice)
      .values({ patientId: id, doctorUserId: doctor, chosenOn: '2015-01-01', source: 'manual' });
    for (const icdCode of codes) {
      const [e] = await withActor(t.db, s.users.titolare.id, (tx) =>
        tx
          .insert(clinicalEntry)
          .values({
            patientId: id,
            kind: 'problem',
            occurredOn: '2018-01-01',
            authorUserId: s.users.titolare.id,
            reserved: true,
          })
          .returning({ id: clinicalEntry.id }),
      );
      await t.db.insert(problemDetail).values({ entryId: e!.id, icdCode, description: 'Prova' });
    }
    return id;
  }
  const post = async (s: Scenario, cookie: string, pid: string, payload: object) => {
    const res = await s.app.inject({
      method: 'POST',
      url: `/api/pazienti/${pid}/voci`,
      headers: { cookie },
      payload,
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const lab = (
    s: Scenario,
    c: string,
    pid: string,
    day: string,
    loinc: string,
    v: string,
    u: string,
  ) =>
    post(s, c, pid, {
      tipo: 'esame_laboratorio',
      data: day,
      esame: 'Esame di prova',
      valore: v,
      unita: u,
      codiceLoinc: loinc,
    });
  const network = (
    s: Scenario,
    c: string,
    pid: string,
    rete = 'Gestione integrata del diabete',
    more: object = {},
  ) =>
    post(s, c, pid, {
      tipo: 'rete_di_patologia',
      data: '2020-01-10',
      rete,
      dal: '2020-01-10',
      ...more,
    });
  const measure = (
    s: Scenario,
    c: string,
    pid: string,
    parametro: string,
    valore: string,
    day = '2026-11-01',
  ) => post(s, c, pid, { tipo: 'misura', data: day, parametro, valore });
  const reportOf = async (s: Scenario, archiveId: string, cookie: string, day = '2026-12-05') => {
    const res = await s.app.inject({
      method: 'GET',
      url: `/api/archivi/${archiveId}/governo-clinico?al=${day}`,
      headers: { cookie },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Report>();
  };
  const gidOf = (r: Report) => r.aree.find((x) => x.id === 'gestione-integrata-diabete')!;

  beforeAll(async () => {
    t = await createTestDatabase();
    const clock = { clockAt: new Date('2026-12-05T10:00:00Z') };
    a = await createScenario(t.db, { name: 'Studio A di prova' }, clock);
    b = await createScenario(t.db, { name: 'Studio B di prova' }, clock);
    cookies.titolare = await login(a, 'titolare');
    cookies.collega = await login(a, 'collega');
    cookies.b = await login(b, 'titolare');
    const own = a.users.titolare.id;
    const arch = a.archives.titolare;
    const c = cookies.titolare;
    // G1: tutto registrato, valori a obiettivo, iperteso.
    const g1 = await addPatient(a, arch, own, 'g1', '1960-01-15', ['250.00', '401.9']);
    await network(a, c, g1);
    await lab(a, c, g1, '2026-10-01', '4548-4', '7,2', ' % ');
    await lab(a, c, g1, '2026-10-01', '13457-7', '120', 'mg/dl');
    await lab(a, c, g1, '2026-10-01', '9318-7', '15', 'mg/g');
    await lab(a, c, g1, '2026-10-01', '2160-0', '0,9', 'mg/dL');
    for (const [k, v] of [
      ['pressione_sistolica', '125'],
      ['pressione_diastolica', '75'],
      ['bmi', '27'],
      ['circonferenza_vita', '98'],
    ] as const)
      await measure(a, c, g1, k, v);
    // G2: il nome della rete scritto in un altro modo; l'ultima glicata in mmol/mol è 58,5 (7,50 %).
    const g2 = await addPatient(a, arch, own, 'g2', '1970-03-10', ['250.02']);
    await network(a, c, g2, 'gestione integrata del DIABETE  mellito');
    await lab(a, c, g2, '2026-05-01', '4548-4', '6,9', '%');
    await lab(a, c, g2, '2026-09-01', '59261-8', '58,5', 'mmol/mol');
    for (const loinc of ['2093-3', '2085-9', '2571-8'])
      await lab(a, c, g2, '2026-09-01', loinc, '150', 'mg/dL');
    await lab(a, c, g2, '2026-09-01', '38483-4', '0,8', 'mg/dL');
    await measure(a, c, g2, 'pressione_sistolica', '140');
    await measure(a, c, g2, 'pressione_diastolica', '85');
    // G9: glicata annullata e una di 14 mesi fa; LDL in mmol/L; iperteso con la sola sistolica.
    const g9 = await addPatient(a, arch, own, 'g9', '1962-06-06', ['250.00', '401.1']);
    await network(a, c, g9);
    const wrong = await lab(a, c, g9, '2026-10-01', '4548-4', '6,5', '%');
    const res = await a.app.inject({
      method: 'POST',
      url: `/api/pazienti/${g9}/voci/${wrong}/annulla`,
      headers: { cookie: c },
      payload: { motivo: 'Registrata per errore' },
    });
    expect(res.statusCode, res.body).toBe(200);
    await lab(a, c, g9, '2025-10-01', '4548-4', '6,8', '%');
    await lab(a, c, g9, '2026-10-01', '2089-1', '3,0', 'mmol/L');
    await measure(a, c, g9, 'pressione_sistolica', '128');
    // Fuori dalla gestione integrata: adesione sospesa, minorenne, gravidanza, tipo 1, adesione
    // finita, nessuna adesione.
    await network(a, c, await addPatient(a, arch, own, 'g3', '1950-02-02', ['250.00']), undefined, {
      stato: 'sospesa',
    });
    await network(a, c, await addPatient(a, arch, own, 'g4', '2010-02-02', ['250.00']));
    await network(a, c, await addPatient(a, arch, own, 'g5', '1985-05-05', ['250.00', '648.01']));
    await network(a, c, await addPatient(a, arch, own, 'g6', '1965-06-06', ['250.01']));
    await network(a, c, await addPatient(a, arch, own, 'g7', '1955-07-07', ['250.00']), undefined, {
      stato: 'conclusa',
      al: '2026-06-30',
    });
    await addPatient(a, arch, own, 'g8', '1958-08-08', ['250.00']);
    // Due colleghi dell'AFT, ciascuno con un diabetico in gestione integrata.
    const c1 = await addPatient(a, a.archives.collega, a.users.collega.id, 'c1', '1959-09-09', [
      '250.00',
    ]);
    await network(a, cookies.collega, c1);
    await lab(a, cookies.collega, c1, '2026-10-01', '4548-4', '7,0', '%');
    const b1 = await addPatient(b, b.archives.titolare, b.users.titolare.id, 'b1', '1961-01-01', [
      '250.02',
    ]);
    await network(b, cookies.b, b1);
  });
  afterAll(async () => t?.drop());

  it('conta solo i diabetici di tipo 2 adulti con l’adesione in corso; i punti a soglia raggiunta', async () => {
    const gid = gidOf(await reportOf(a, a.archives.titolare, cookies.titolare!));
    const got = Object.fromEntries(
      gid.indicatori.map((i) => [i.id, [i.numeratore, i.denominatore, i.punti?.ottenuti ?? null]]),
    );
    expect(got).toEqual({
      'gid-1-1-prevalenza': [3, 9, 150],
      'gid-2-1-hba1c': [2, 3, 0],
      'gid-2-2-profilo-lipidico': [3, 3, 100],
      'gid-2-3-pressione': [2, 3, 0],
      'gid-2-4-bmi': [1, 3, 0],
      'gid-2-5-circonferenza-vita': [1, 3, 0],
      'gid-2-6-microalbuminuria': [1, 3, 0],
      'gid-2-7-creatininemia': [2, 3, 50],
      'gid-3-1-hba1c-7-5': [1, 3, 100],
      'gid-3-2-ldl-130': [1, 3, 100],
      'gid-3-3-pressione-130-80': [1, 2, 100],
      // G1, G2, G3 (sospesa), G7 (finita), G8 (senza adesione), G9; fuori G4, G5 e G6.
      'gid-registrata': [3, 6, null],
    });
    expect(gid.indicatori.find((i) => i.id === 'gid-2-7-creatininemia')!.stato).toEqual({
      tipo: 'ok',
      testo: 'Soglia LAP 60 % raggiunta: 50 punti.',
    });
    expect(gid.punteggio).toMatchObject({
      totale: 600,
      massimo: 1000,
      stato: { tipo: 'info', testo: 'Fascia da 600 a 799 punti.' },
      nomeGruppo: 'AFT',
      // Il titolare non condivide: niente media.
      gruppo: null,
    });
    expect(gid.periodo).toMatchObject({
      dal: '2026-08-01',
      al: '2027-07-31',
      testo: 'dal 1° agosto 2026 al 31 luglio 2027',
      gruppo: 'AFT',
    });
  });

  it('la dichiarazione: con i dati al 30 luglio, entro il 30 settembre', async () => {
    const r = await reportOf(a, a.archives.titolare, cookies.titolare!);
    expect(
      r.scadenze.find((d) => d.id === 'dichiarazione-gestione-integrata-diabete'),
    ).toMatchObject({
      titolo:
        'Dichiarazione del punteggio LAP della gestione integrata del diabete (allegato B), periodo dal 1° agosto 2026 al 31 luglio 2027',
      entroIl: '2027-09-30',
      conteggio:
        'Punteggio al 5 dicembre 2026: 600 su 1000; si dichiara con i dati al 30 luglio 2027',
    });
    // Il 15/9/2026 si dichiara il periodo dell'équipe, con i dati al 30/7/2026; niente media.
    const before = await reportOf(a, a.archives.titolare, cookies.titolare!, '2026-09-15');
    expect(
      before.scadenze.find((d) => d.id === 'dichiarazione-gestione-integrata-diabete'),
    ).toMatchObject({
      titolo: expect.stringContaining('periodo dal 1° agosto 2024 al 31 luglio 2026'),
      entroIl: '2026-09-30',
      conteggio: 'Si dichiara con i dati al 30 luglio 2026: il conteggio a quel giorno li dà',
    });
    const july = gidOf(await reportOf(a, a.archives.titolare, cookies.titolare!, '2026-07-30'));
    expect(july.periodo).toMatchObject({ gruppo: 'équipe', al: '2026-07-31' });
    expect(july.punteggio).toMatchObject({ nomeGruppo: 'équipe', gruppo: null });
    // Al 30 luglio l'ultima glicata di G2 è quella di maggio (6,9 %), quella di G9 di ottobre 2025,
    // dentro i 12 mesi; quella di G1, di ottobre 2026, non c'è ancora.
    expect(july.indicatori.find((i) => i.id === 'gid-3-1-hba1c-7-5')).toMatchObject({
      numeratore: 2,
      denominatore: 3,
    });
  });

  it('la media dell’AFT dal 1° agosto 2026: dai tre medici che condividono, nella fascia sotto', async () => {
    const [group] = await t.db
      .insert(aft)
      .values({ name: 'AFT di prova', createdBy: a.users.titolare.id })
      .returning();
    await t.db.insert(aftMember).values(
      [a.users.titolare.id, a.users.collega.id, b.users.titolare.id].map((userId) => ({
        aftId: group!.id,
        userId,
        joinedAt: new Date(),
      })),
    );
    for (const [s, cookie] of [
      [a, cookies.titolare!],
      [a, cookies.collega!],
      [b, cookies.b!],
    ] as const) {
      const res = await s.app.inject({
        method: 'POST',
        url: `/api/aft/${group!.id}/conteggi`,
        headers: { cookie },
        payload: { condivide: true },
      });
      expect(res.statusCode, res.body).toBe(200);
    }
    // Titolare 600; collega 150 + 100 + 100 = 350; medico B 150 (la sola prevalenza).
    const gid = gidOf(await reportOf(a, a.archives.titolare, cookies.titolare!));
    expect(gid.punteggio!.gruppo).toMatchObject({
      nome: 'AFT di prova',
      medici: 3,
      fascia: { da: 300, a: 599 },
    });
    expect(gid.punteggio!.gruppo!.media).toBeCloseTo(1100 / 3, 9);
    const before = gidOf(await reportOf(a, a.archives.titolare, cookies.titolare!, '2026-07-30'));
    expect(before.punteggio!.gruppo).toBeNull();
    // Il CSV per l'ASL: i punti per indicatore e la riga del totale con la media.
    const csv = await a.app.inject({
      method: 'GET',
      url: `/api/archivi/${a.archives.titolare}/governo-clinico/esportazione`,
      headers: { cookie: cookies.titolare! },
    });
    const lines = csv.body
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(
      lines.find((l) => l.includes(';gid-3-3-pressione-130-80') || l.includes('130/80')),
    ).toMatch(/;1;2;50,0;.*;100;100;/);
    expect(lines.find((l) => l.includes('Punteggio dell’area'))).toMatch(
      /;Fascia da 600 a 799 punti\.;.*;600;1000;366,7;/,
    );
  });
});
