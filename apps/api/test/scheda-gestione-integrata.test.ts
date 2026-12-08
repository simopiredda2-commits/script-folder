import { buildFiscalCode } from '@mmg/domain';
import {
  SimulatedIntegratedCarePortal,
  type IntegratedCarePortal,
  type IntegratedCareResult,
} from '@mmg/integrations';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  clinicalEntry,
  integratedCareSending,
  integratedCareValue,
  patient,
  patientChoice,
  problemDetail,
  therapy,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { checkMeasureKeys, governanceCatalog } from '../src/governance/catalog';
import { studioPackage } from '../src/regions/region';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Value {
  valore: string | null;
  unita: string | null;
  data: string | null;
}
interface SheetPatient {
  paziente: string;
  cognome: string;
  codiceFiscale: string;
  valori: Record<string, Value>;
  mancanti: string[];
  segnalazioni: { campo: string; testo: string }[];
  inviato: { il: string; protocollo: string | null } | null;
}
interface Sheet {
  periodo: { dal: string; al: string; gruppo: string; quale: string };
  entroIl: string;
  al: string;
  testata: { id: string; aMano: boolean; valore: string | null }[];
  campi: {
    id: string;
    tipo: string;
    aMano: boolean;
    sezione: string;
    formato: string | null;
    conData: boolean;
    unitaPortale: string[] | null;
  }[];
  pazienti: SheetPatient[];
  invii: { esito: string; protocollo: string | null; messaggio: string | null; pazienti: number }[];
  soloNonRiservate: boolean;
  puoInviare: boolean;
  invio: { portale: string; ambiente: string; attivo: boolean; credenziali: string } | null;
}

const AREA = 'gestione-integrata-diabete';

/**
 * La scheda dei pazienti in gestione integrata del diabete (D410), su pazienti inventati: chi c'è,
 * l'ultimo valore dell'anno della scheda con il giorno, quello che manca, le voci riservate, i campi
 * a mano, chi prepara e chi manda, l'invio con il simulatore (accolto, rifiutato, senza risposta,
 * uno alla volta), la scadenza del 31 luglio e il CSV. Con i campi del portale (D416): epoca di
 * insorgenza, fumo, terapia in corso e problemi aperti dalla cartella; date, «Sì» o «No», scelte e
 * giorno degli esami a mano; il controllo formale e la conferma del medico prima dell'invio.
 */
describe('governo clinico: scheda della gestione integrata del diabete (D410, D416)', () => {
  let t: TestDatabase;
  let a: Scenario;
  let prod: Scenario;
  const cookies: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let decision: IntegratedCareResult['outcome'] = 'accepted';
  let mode: 'normal' | 'hang' | 'gate' = 'normal';
  let release: () => void = () => undefined;
  let gate: Promise<void> = Promise.resolve();
  const sim = new SimulatedIntegratedCarePortal({
    name: 'Portale di prova (simulato)',
    decide: () => decision,
  });
  const portal: IntegratedCarePortal = {
    environment: 'simulator',
    name: sim.name,
    submit: (sheet, auth) =>
      mode === 'hang'
        ? new Promise(() => undefined)
        : mode === 'gate'
          ? gate.then(() => sim.submit(sheet, auth))
          : sim.submit(sheet, auth),
  };
  const url = (archiveId: string, rest = '') =>
    `/api/archivi/${archiveId}/governo-clinico/schede/${AREA}${rest}`;
  const req = (
    s: Scenario,
    who: string,
    method: 'GET' | 'PUT' | 'POST',
    path: string,
    payload?: object,
  ) =>
    s.app.inject({
      method,
      url: path,
      headers: { cookie: cookies[who]! },
      ...(payload ? { payload } : {}),
    });
  const sheetOf = async (who = 'titolare', periodo = 'corrente') => {
    const res = await req(a, who, 'GET', url(a.archives.titolare, `?periodo=${periodo}`));
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Sheet>();
  };
  const row = (sh: Sheet, key: string) => sh.pazienti.find((p) => p.paziente === ids[key])!;

  async function addPatient(
    key: string,
    birth: string,
    codes: string[],
    reserved = false,
    archiveId = a.archives.titolare,
  ) {
    const sex = key.charCodeAt(1) % 2 ? 'M' : 'F';
    const s = a;
    const [r] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(patient)
        .values({
          studioId: s.studioId,
          archiveId,
          firstName: 'Prova',
          lastName: `Scheda ${key}`,
          sex,
          birthDate: birth,
          fiscalCode: buildFiscalCode({
            surname: `Scheda ${key}`,
            name: 'Prova',
            birthDate: birth,
            sex,
            placeCode: 'X001',
          }),
          createdAt: new Date('2026-01-01T09:00:00Z'),
        })
        .returning({ id: patient.id }),
    );
    const id = r!.id;
    ids[key] = id;
    await t.db.insert(patientChoice).values({
      patientId: id,
      doctorUserId: s.users.titolare.id,
      chosenOn: '2015-01-01',
      source: 'manual',
    });
    for (const icdCode of codes) {
      const [e] = await withActor(t.db, s.users.titolare.id, (tx) =>
        tx
          .insert(clinicalEntry)
          .values({
            patientId: id,
            kind: 'problem',
            occurredOn: '2018-01-01',
            authorUserId: s.users.titolare.id,
            reserved,
          })
          .returning({ id: clinicalEntry.id }),
      );
      await t.db.insert(problemDetail).values({ entryId: e!.id, icdCode, description: 'Prova' });
    }
    return id;
  }
  const voce = async (pid: string, payload: object) => {
    const res = await req(a, 'titolare', 'POST', `/api/pazienti/${pid}/voci`, payload);
    expect(res.statusCode, res.body).toBe(201);
  };
  const lab = (pid: string, day: string, loinc: string, v: string, u: string, riservata = false) =>
    voce(pid, {
      tipo: 'esame_laboratorio',
      data: day,
      esame: 'Esame di prova',
      valore: v,
      unita: u,
      codiceLoinc: loinc,
      ...(riservata ? { riservata } : {}),
    });
  const network = (pid: string) =>
    voce(pid, {
      tipo: 'rete_di_patologia',
      data: '2020-01-10',
      rete: 'Gestione integrata del diabete',
      dal: '2020-01-10',
    });
  const measure = (pid: string, parametro: string, valore: string, day = '2026-11-01') =>
    voce(pid, { tipo: 'misura', data: day, parametro, valore });
  const logged = (action: string, outcome: string) =>
    t.db
      .select({ patientId: accessLog.patientId, userId: accessLog.userId })
      .from(accessLog)
      .where(and(eq(accessLog.action, action), eq(accessLog.outcome, outcome)));

  beforeAll(async () => {
    t = await createTestDatabase();
    const clockAt = new Date('2026-12-05T10:00:00Z');
    a = await createScenario(
      t.db,
      { name: 'Studio A di prova' },
      { clockAt, integratedCarePortal: portal, sendTimeoutMs: 300 },
    );
    prod = await createScenario(
      t.db,
      { name: 'Studio P di prova' },
      { clockAt, environment: 'produzione' },
    );
    for (const who of ['titolare', 'segreteria', 'collega', 'sostituto'] as const)
      cookies[who] = await login(a, who);
    cookies.prod = await login(prod, 'titolare');
    // S1: tutto registrato; la glicata di luglio è dell'anno prima della scheda.
    const s1 = await addPatient('s1', '1960-01-15', ['250.00']);
    await network(s1);
    await lab(s1, '2026-07-15', '4548-4', '6,9', '%');
    await lab(s1, '2026-09-01', '4548-4', '7,5', '%');
    await lab(s1, '2026-10-01', '4548-4', '7,2', '%');
    await lab(s1, '2026-10-01', '13457-7', '120', 'mg/dl');
    await lab(s1, '2026-10-01', '14959-1', '15', 'mg/g');
    await lab(s1, '2026-10-01', '2160-0', '0,9', 'mg/dL');
    await measure(s1, 'pressione_sistolica', '125');
    await measure(s1, 'pressione_diastolica', '75');
    await measure(s1, 'bmi', '27,5');
    await measure(s1, 'circonferenza_vita', '98');
    // S2: solo una glicata riservata, che la segreteria non vede.
    const s2 = await addPatient('s2', '1970-03-10', ['250.02']);
    await network(s2);
    await lab(s2, '2026-11-02', '4548-4', '6,8', '%', true);
    // S3: il diabete è riservato; la segreteria non lo vede nella scheda.
    const s3 = await addPatient('s3', '1962-06-06', ['250.00'], true);
    await network(s3);
    // S4: diabetico senza la gestione integrata: fuori.
    await addPatient('s4', '1958-08-08', ['250.00']);
    // Un paziente dell'archivio del collega.
    await addPatient('c1', '1959-09-09', ['250.00'], false, a.archives.collega);
  });
  afterAll(async () => t?.drop());

  it('l’anno della scheda, i pazienti in gestione integrata, l’ultimo valore con il giorno e i mancanti', async () => {
    const sh = await sheetOf();
    expect(sh.periodo).toMatchObject({ dal: '2026-08-01', al: '2027-07-31', gruppo: 'AFT' });
    expect(sh.entroIl).toBe('2027-07-31');
    expect(sh.al).toBe('2026-12-05');
    expect(sh.pazienti.map((p) => p.paziente).sort()).toEqual(
      [ids.s1, ids.s2, ids.s3].sort() as string[],
    );
    const s1 = row(sh, 's1');
    expect(s1.valori.arruolato_il).toEqual({
      valore: '10/01/2020',
      unita: null,
      data: '2020-01-10',
    });
    expect(s1.valori.hba1c).toEqual({ valore: '7,2', unita: '%', data: '2026-10-01' });
    expect(s1.valori.colesterolo_ldl).toMatchObject({ valore: '120', data: '2026-10-01' });
    expect(s1.valori.pressione).toMatchObject({ valore: '125/75', data: '2026-11-01' });
    expect(s1.valori.bmi).toMatchObject({ valore: '27,5' });
    expect(s1.valori.circonferenza_vita).toMatchObject({ valore: '98' });
    expect(s1.valori.creatininemia).toMatchObject({ valore: '0,9', unita: 'mg/dL' });
    // Nessun confronto con i LAP né con i limiti: solo quello che c'è e quello che manca.
    expect(s1.valori.albuminuria).toMatchObject({ valore: '15', unita: 'mg/g' });
    expect(s1.mancanti).toEqual(['cad']);
    // Il portale vuole la microalbuminuria in mg/dl: si segnala, non si converte (D416).
    expect(s1.segnalazioni).toEqual([
      { campo: 'albuminuria', testo: 'in mg/g: il portale vuole mg/dl' },
    ]);
    expect(s1.valori.inizio_diabete).toEqual({ valore: null, unita: null, data: null });
    expect(sh.campi.find((c) => c.id === 'hba1c')).toMatchObject({
      sezione: 'esami',
      unitaPortale: ['mmol/mol', '%'],
    });
    expect(row(sh, 's2').valori.hba1c).toMatchObject({ valore: '6,8', data: '2026-11-02' });
    expect(row(sh, 's3').mancanti).toContain('hba1c');
    // L'anno prima: la glicata di luglio.
    const before = await sheetOf('titolare', 'precedente');
    expect(before.periodo).toMatchObject({ dal: '2025-08-01', al: '2026-07-31', gruppo: 'équipe' });
    expect(row(before, 's1').valori.hba1c).toMatchObject({ valore: '6,9', data: '2026-07-15' });
    // La testata: il medico e gli assistiti dal programma, il resto a mano.
    expect(sh.testata.find((h) => h.id === 'medico')).toMatchObject({
      valore: 'Dott.ssa Elena Marchi',
    });
    expect(sh.testata.filter((h) => h.aMano).map((h) => h.id)).toEqual(['distretto', 'gruppo']);
    expect(sh.puoInviare).toBe(true);
    expect(sh.soloNonRiservate).toBe(false);
    expect(sh.invio).toEqual({
      portale: 'Portale di prova (simulato)',
      ambiente: 'simulator',
      attivo: true,
      credenziali: 'progetto-diabete',
    });
    // I nomi mostrati restano nel registro, uno per paziente.
    const log = await logged('scheda_gestione_integrata', 'consentito');
    expect(log.map((r) => r.patientId)).toEqual(expect.arrayContaining([ids.s1, ids.s2, ids.s3]));
  });

  it('la segreteria prepara senza le voci riservate e non manda; chi non è dell’archivio no', async () => {
    const sh = await sheetOf('segreteria');
    expect(sh.soloNonRiservate).toBe(true);
    expect(sh.puoInviare).toBe(false);
    expect(sh.pazienti.map((p) => p.paziente).sort()).toEqual([ids.s1, ids.s2].sort() as string[]);
    expect(row(sh, 's2').valori.hba1c!.valore).toBeNull();
    const put = await req(a, 'segreteria', 'PUT', url(a.archives.titolare, `/pazienti/${ids.s1}`), {
      campo: 'cad',
      valore: '  CAD di prova  ',
    });
    expect(put.statusCode, put.body).toBe(200);
    expect(row(await sheetOf(), 's1').valori.cad!.valore).toBe('CAD di prova');
    const send = await req(a, 'segreteria', 'POST', url(a.archives.titolare, '/invii'), {
      pazienti: [ids.s1],
    });
    expect(send.statusCode).toBe(403);
    for (const who of ['collega', 'sostituto']) {
      const res = await req(a, who, 'GET', url(a.archives.titolare));
      expect(res.statusCode, who).toBe(403);
    }
    const denied = await logged('scheda_gestione_integrata', 'negato');
    expect(denied.map((r) => r.userId)).toEqual(
      expect.arrayContaining([a.users.collega.id, a.users.sostituto.id]),
    );
  });

  it('i campi a mano: solo quelli della scheda, con la lunghezza, per i pazienti dell’archivio', async () => {
    const put = (pid: string, body: object) =>
      req(a, 'titolare', 'PUT', url(a.archives.titolare, `/pazienti/${pid}`), body);
    expect((await put(ids.s1!, { campo: 'hba1c', valore: '7' })).statusCode).toBe(400);
    expect((await put(ids.s1!, { campo: 'cad', valore: 'x'.repeat(81) })).statusCode).toBe(400);
    expect((await put(ids.c1!, { campo: 'cad', valore: 'x' })).statusCode).toBe(404);
    expect(
      (
        await req(
          a,
          'titolare',
          'GET',
          `/api/archivi/${a.archives.titolare}/governo-clinico/schede/altra`,
        )
      ).statusCode,
    ).toBe(404);
  });

  it('i campi del portale: dalla cartella epoca di insorgenza, fumo, terapie, problemi ed esami (D416)', async () => {
    const s1 = ids.s1!;
    const problem = (descrizione: string, codice: string, extra: object = {}) =>
      voce(s1, {
        tipo: 'problema',
        data: '2026-11-01',
        descrizione,
        codice,
        stato: 'attivo',
        ...extra,
      });
    await problem('Diabete mellito tipo 2', '250.00', { dal: '2016-03-15' });
    // L'esordio più vecchio, ma non è il diabete: per l'epoca di insorgenza non conta.
    await problem('Ipertensione arteriosa', '401.9', { dal: '2010-06-01' });
    await problem('Lombalgia risolta', '724.2', {
      dal: '2026-01-01',
      stato: 'risolto',
      risoltoIl: '2026-06-01',
    });
    await problem('Problema riservato di prova', '300.00', { dal: '2020-02-02', riservata: true });
    const smoke = (data: string, fumo: string) =>
      voce(s1, { tipo: 'stile_di_vita', data, fattore: 'fumo', fumo });
    await smoke('2026-09-01', 'yes');
    await smoke('2026-10-01', 'no');
    await smoke('2026-11-01', 'unknown');
    const base = {
      patientId: s1,
      kind: 'chronic' as const,
      startOn: '2026-01-01',
      createdBy: a.users.titolare.id,
    };
    await withActor(t.db, a.users.titolare.id, (tx) =>
      tx.insert(therapy).values([
        {
          ...base,
          drugName: 'METFORMINA DI PROVA',
          dose: '500',
          doseUnit: 'mg',
          frequency: 'due volte al giorno',
        },
        {
          ...base,
          drugName: 'FARMACO FINITO DI PROVA',
          status: 'ended' as const,
          endOn: '2026-08-15',
        },
        { ...base, drugName: 'FARMACO SOSPESO DI PROVA', status: 'suspended' as const },
        { ...base, drugName: 'FARMACO RISERVATO DI PROVA', reserved: true },
      ]),
    );
    await lab(s1, '2026-10-01', '2345-7', '110', 'mg/dL');
    await lab(s1, '2026-10-01', '14933-6', '0,35', 'mmol/L');
    await lab(s1, '2026-10-01', '2085-9', 'vedi referto', 'mg/dl');
    await lab(s1, '2026-10-01', '1920-8', '22', 'U/L');
    await measure(s1, 'peso', '80');
    await measure(s1, 'altezza', '172');
    const put = (campo: string, valore: string, data?: string | null) =>
      req(a, 'titolare', 'PUT', url(a.archives.titolare, `/pazienti/${s1}`), {
        campo,
        valore,
        ...(data !== undefined ? { data } : {}),
      });
    const ok = async (campo: string, valore: string, data?: string | null) => {
      const res = await put(campo, valore, data);
      expect(res.statusCode, `${campo}: ${res.body}`).toBe(200);
    };
    const refused = async (re: RegExp, campo: string, valore: string, data?: string | null) => {
      const res = await put(campo, valore, data);
      expect(res.statusCode, campo).toBe(400);
      expect(res.body).toMatch(re);
    };
    // La forma dei campi a mano: scelte, «Sì» o «No», date vere e non dopo oggi.
    await ok('esame_urine', 'PATOLOGICO', '2026-10-15');
    await refused(
      /si sceglie fra «NORMALE» e «PATOLOGICO»/,
      'esame_urine',
      'ANORMALE',
      '2026-10-15',
    );
    await ok('consenso_informato', 'Sì');
    await refused(/si scrive «Sì» o «No»/, 'consenso_dati', 'si');
    await ok('ultima_visita_diabetologia', '2026-04-20');
    await refused(/Data di chiusura: non è una data valida/, 'chiusa_il', '2026-02-30');
    await refused(/Data di chiusura: la data è dopo oggi/, 'chiusa_il', '2026-12-06');
    await refused(/il giorno dell’esame è dopo oggi/, 'fondo_oculare', 'Nella norma', '2026-12-06');
    await refused(/il giorno dell’esame non è una data valida/, 'fondo_oculare', 'x', '2026-13-01');
    await refused(/questo campo non ha il giorno/, 'cad', 'CAD di prova', '2026-10-01');
    await refused(/quel campo non si scrive a mano/, 'fumo', 'No');
    await ok('emocromo', 'Nella norma', '2026-05-10');
    await ok('ecg', 'Ritmo sinusale', null);
    // Senza valore il giorno non resta.
    await ok('autocontrollo', '', '2026-10-20');
    const sh = await sheetOf();
    const v = row(sh, 's1').valori;
    expect(v.inizio_diabete).toEqual({ valore: '15/03/2016', unita: null, data: '2016-03-15' });
    expect(v.fumo).toEqual({ valore: 'No', unita: null, data: '2026-10-01' });
    expect(v.terapia_in_corso!.valore).toBe(
      'FARMACO RISERVATO DI PROVA; METFORMINA DI PROVA, 500 mg, due volte al giorno',
    );
    expect(v.problemi_aperti!.valore).toBe(
      'Ipertensione arteriosa; Diabete mellito tipo 2; Prova; Problema riservato di prova',
    );
    expect(v.glicemia).toEqual({ valore: '110', unita: 'mg/dL', data: '2026-10-01' });
    expect(v.peso).toMatchObject({ valore: '80', unita: 'kg' });
    expect(v.altezza).toMatchObject({ valore: '172', unita: 'cm' });
    expect(v.ast).toEqual({ valore: '22', unita: 'U/L', data: '2026-10-01' });
    expect(v.esame_urine).toEqual({ valore: 'PATOLOGICO', unita: null, data: '2026-10-15' });
    expect(v.consenso_informato).toMatchObject({ valore: 'Sì', data: null });
    expect(v.ultima_visita_diabetologia).toEqual({
      valore: '20/04/2026',
      unita: null,
      data: '2026-04-20',
    });
    expect(v.autocontrollo).toEqual({ valore: null, unita: null, data: null });
    const [kept] = await t.db
      .select({ value: integratedCareValue.value, day: integratedCareValue.day })
      .from(integratedCareValue)
      .where(eq(integratedCareValue.field, 'autocontrollo'));
    expect(kept).toEqual({ value: '', day: null });
    // I facoltativi vuoti non mancano; i valori da guardare, nell'ordine della scheda.
    expect(row(sh, 's1').mancanti).toEqual([]);
    expect(row(sh, 's1').segnalazioni).toEqual([
      { campo: 'albuminuria', testo: 'in mg/g: il portale vuole mg/dl' },
      { campo: 'uricemia', testo: 'in mmol/L: il portale vuole mg/dl' },
      { campo: 'colesterolo_hdl', testo: 'non è un numero' },
      { campo: 'emocromo', testo: 'del 10/05/2026, prima dell’anno della scheda' },
      { campo: 'ecg', testo: 'manca il giorno dell’esame' },
    ]);
    // La segreteria non vede le voci riservate; l'anno prima ha la terapia finita ad agosto.
    const desk = row(await sheetOf('segreteria'), 's1').valori;
    expect(desk.terapia_in_corso!.valore).toBe('METFORMINA DI PROVA, 500 mg, due volte al giorno');
    expect(desk.problemi_aperti!.valore).toBe(
      'Ipertensione arteriosa; Diabete mellito tipo 2; Prova',
    );
    const before = row(await sheetOf('titolare', 'precedente'), 's1');
    expect(before.valori.terapia_in_corso!.valore).toMatch(/^FARMACO FINITO DI PROVA; /);
    expect(before.valori.fumo).toEqual({ valore: null, unita: null, data: null });
    expect(before.segnalazioni.map((x) => x.campo)).toEqual(['ecg']);
  });

  it('l’invio vuole le credenziali del progetto, senza PIN; il portale accoglie i pazienti scelti', async () => {
    const send = (body: object) =>
      req(a, 'titolare', 'POST', url(a.archives.titolare, '/invii'), body);
    const none = await send({ pazienti: [ids.s1] });
    expect(none.statusCode, none.body).toBe(422);
    expect(none.body).toMatch(/Progetto Diabete/);
    expect((await send({ pazienti: [] })).statusCode).toBe(400);
    const withPin = await req(a, 'titolare', 'PUT', '/api/profilo/credenziali/progetto-diabete', {
      utente: 'UTENTE-PROGETTO',
      password: 'parola-di-prova',
      pin: '1234',
      passwordCambiataIl: '2026-11-01',
    });
    expect(withPin.statusCode).toBe(400);
    const saved = await req(a, 'titolare', 'PUT', '/api/profilo/credenziali/progetto-diabete', {
      utente: 'UTENTE-PROGETTO',
      password: 'parola-di-prova',
      passwordCambiataIl: '2026-11-01',
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const status = await req(a, 'titolare', 'GET', '/api/profilo/credenziali');
    expect(
      status
        .json<{ servizi: { servizio: string; pin: boolean }[] }>()
        .servizi.find((s) => s.servizio === 'progetto-diabete'),
    ).toMatchObject({ pin: false });
    expect((await send({ pazienti: [ids.s4] })).statusCode).toBe(422);
    // I valori da guardare: senza la conferma del medico non parte nulla (D416).
    const testata = { distretto: 'Distretto di prova', gruppo: 'AFT di prova' };
    const flagged = await send({ pazienti: [ids.s1], testata });
    expect(flagged.statusCode).toBe(409);
    expect(flagged.body).toMatch(/valori da guardare per 1 paziente/);
    expect(sim.sheets.length).toBe(0);
    const ok = await send({ pazienti: [ids.s1], testata, confermaControlli: true });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({
      esito: 'accepted',
      protocollo: 'SIM-GI-2027-0001',
      pazienti: 1,
    });
    const sent = sim.sheets.at(-1)!;
    expect(sent.username).toBe('UTENTE-PROGETTO');
    expect(sent.sheet.period).toEqual({ from: '2026-08-01', to: '2027-07-31' });
    expect(sent.sheet.patients.map((p) => p.lastName)).toEqual(['Scheda s1']);
    expect(sent.sheet.patients[0]!.fields.find((f) => f.id === 'hba1c')).toEqual({
      id: 'hba1c',
      value: '7,2',
      unit: '%',
      date: '2026-10-01',
    });
    expect(sent.sheet.patients[0]!.fields.find((f) => f.id === 'esame_urine')).toEqual({
      id: 'esame_urine',
      value: 'PATOLOGICO',
      unit: null,
      date: '2026-10-15',
    });
    expect(sent.sheet.patients[0]!.fields.length).toBe(44);
    expect(sent.sheet.header).toEqual(
      expect.arrayContaining([
        { id: 'distretto', value: 'Distretto di prova' },
        { id: 'medico', value: 'Dott.ssa Elena Marchi' },
      ]),
    );
    const sh = await sheetOf();
    expect(row(sh, 's1').inviato).toMatchObject({ protocollo: 'SIM-GI-2027-0001' });
    expect(row(sh, 's2').inviato).toBeNull();
    expect(sh.invii[0]).toMatchObject({ esito: 'accepted', pazienti: 1 });
    // La testata scritta a mano resta per la volta dopo.
    expect(sh.testata.find((h) => h.id === 'distretto')?.valore).toBe('Distretto di prova');
    const log = await logged('invio_scheda_gestione_integrata', 'riuscito');
    expect(log.map((r) => r.patientId)).toEqual([ids.s1]);
    // Il cruscotto: la scheda dell'area e la scadenza del 31 luglio, solo numeri.
    const rep = await req(
      a,
      'titolare',
      'GET',
      `/api/archivi/${a.archives.titolare}/governo-clinico?al=2026-12-05`,
    );
    const body = rep.json<{
      aree: { id: string; scheda: { entroIl: string } | null }[];
      scadenze: { id: string; entroIl: string; conteggio: string }[];
    }>();
    expect(body.aree.find((x) => x.id === AREA)?.scheda).toMatchObject({ entroIl: '2027-07-31' });
    expect(body.scadenze.find((d) => d.id === `scheda-${AREA}`)).toMatchObject({
      entroIl: '2027-07-31',
      conteggio: '3 pazienti, 1 con la scheda inviata',
    });
  });

  it('rifiutata, senza risposta, una alla volta; l’esito si scrive una volta sola', async () => {
    const send = () =>
      req(a, 'titolare', 'POST', url(a.archives.titolare, '/invii'), { pazienti: [ids.s2] });
    decision = 'rejected';
    const no = await send();
    expect(no.json()).toMatchObject({
      esito: 'rejected',
      messaggio: 'Simulatore: scheda rifiutata per prova',
    });
    decision = 'accepted';
    mode = 'hang';
    const hang = await send();
    expect(hang.statusCode).toBe(502);
    expect(hang.body).toMatch(/non si sa se la scheda è arrivata/);
    // Con l'orologio fermo della prova gli invii hanno la stessa ora: si guardano gli esiti.
    expect((await sheetOf()).invii.map((i) => i.esito).sort()).toEqual([
      'accepted',
      'no_answer',
      'rejected',
    ]);
    expect((await logged('invio_scheda_gestione_integrata', 'fallito')).length).toBe(2);
    // Uno alla volta: il secondo invio, mentre il primo aspetta il portale, si ferma.
    mode = 'gate';
    gate = new Promise((r) => (release = r));
    const first = send();
    for (let i = 0; i < 100; i++) {
      const open = await t.db
        .select({ id: integratedCareSending.id })
        .from(integratedCareSending)
        .where(eq(integratedCareSending.outcome, 'sending'));
      if (open.length) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const second = await send();
    expect(second.statusCode).toBe(409);
    expect(second.body).toMatch(/già in corso/);
    release();
    expect((await first).json()).toMatchObject({ esito: 'accepted' });
    mode = 'normal';
    // Un invio fermo da più di dieci minuti è senza risposta: il servizio si è fermato a metà.
    const [stale] = await t.db
      .insert(integratedCareSending)
      .values({
        archiveId: a.archives.titolare,
        area: AREA,
        periodFrom: '2026-08-01',
        periodTo: '2027-07-31',
        outcome: 'sending',
        environment: 'simulator',
        patients: 1,
        content: { sheet: {}, patientIds: [ids.s3] },
        sentBy: a.users.titolare.id,
        startedAt: new Date(a.clock.now().getTime() - 11 * 60_000),
      })
      .returning({ id: integratedCareSending.id });
    const settled = (await sheetOf()).invii.filter((i) => i.esito === 'no_answer');
    expect(settled.length).toBe(2);
    expect(settled.map((i) => i.messaggio)).toContainEqual(
      expect.stringMatching(/si è fermato durante l’invio/),
    );
    expect(stale).toBeTruthy();
    // Gli invii non si cancellano e l'esito non si riscrive.
    const [done] = await t.db.select().from(integratedCareSending).limit(1);
    const reason = (p: PromiseLike<unknown>) =>
      Promise.resolve(p).then(
        () => 'accettato',
        (e: { message: string; cause?: { message: string } }) => e.cause?.message ?? e.message,
      );
    expect(
      await reason(
        t.db
          .update(integratedCareSending)
          .set({ outcome: 'rejected' })
          .where(eq(integratedCareSending.id, done!.id)),
      ),
    ).toMatch(/si scrive solo l'esito, una volta/);
    expect(
      await reason(
        t.db.delete(integratedCareSending).where(eq(integratedCareSending.id, done!.id)),
      ),
    ).toMatch(/Gli invii della scheda della gestione integrata non si cancellano/);
  });

  it('una misura della scheda che il programma non registra ferma il catalogo', async () => {
    const catalog = governanceCatalog(await studioPackage(t.db, a.studioId));
    expect(checkMeasureKeys(catalog)).toBe(catalog);
    const wrong = structuredClone(catalog);
    const field = wrong.aree.find((x) => x.id === AREA)!.scheda!.campi.find((c) => c.id === 'bmi')!;
    if (field.tipo === 'misure') field.misure = ['indice_di_massa'];
    expect(() => checkMeasureKeys(wrong)).toThrow(
      `${AREA}, scheda, bmi: misure che il programma non registra: indice_di_massa`,
    );
  });

  it('il CSV della scheda, con il registro; con il simulatore, in produzione, l’invio è spento', async () => {
    const csv = await req(a, 'titolare', 'GET', url(a.archives.titolare, '/esportazione'));
    expect(csv.statusCode, csv.body).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    const [head, ...lines] = csv.body.trim().split(/\r?\n/);
    expect(head).toMatch(/^cognome;nome;codice_fiscale;data_di_nascita;arruolato_il;/);
    expect(head).toMatch(/;da_guardare;inviato_il;protocollo$/);
    expect(lines.length).toBe(3);
    expect(csv.body).toContain('Uricemia: in mmol/L: il portale vuole mg/dl');
    expect((await logged('esportazione_scheda_gestione_integrata', 'consentito')).length).toBe(3);
    const sh = await req(prod, 'prod', 'GET', url(prod.archives.titolare));
    expect(sh.statusCode, sh.body).toBe(200);
    expect(sh.json<Sheet>().invio).toMatchObject({ attivo: false });
    const send = await req(prod, 'prod', 'POST', url(prod.archives.titolare, '/invii'), {
      pazienti: [ids.s1],
    });
    expect(send.statusCode).toBe(409);
  });
});
