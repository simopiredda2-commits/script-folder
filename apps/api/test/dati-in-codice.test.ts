import {
  extractCda,
  FseGatewayClient,
  pssSchematron,
  SIMULATED_FSE_AUDIENCE,
  SimulatedDocumentSigner,
  SimulatedFseGateway,
} from '@mmg/integrations';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refDrug, referenceDataset } from '../src/db/schema';
import { studioDate } from '../src/prescriptions/rules-check';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * I dati in codice del Profilo (D310): il vaccino dalla banca dati dei farmaci (AIC e ATC), i numeri
 * della storia ostetrica con i codici LOINC, gli esami con il codice LOINC e l'unità UCUM, l'esame
 * da fare nel piano di cura. Pazienti inventati (regola 1); i codici vengono dai dizionari del
 * Ministero e dall'anagrafica AIFA pubblica.
 */
interface Item {
  id: string;
  etichetta: string;
  incluso: boolean;
}
interface Pss {
  id: string;
  stato: string;
  contenuto: { sezioni: Record<string, Item[]> };
}
type Voci = { voci: { id: string; dettaglio: Record<string, unknown> }[] };

describe('dati in codice del Profilo (D310)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let day: (offset: number) => string;

  beforeAll(async () => {
    t = await createTestDatabase();
    let clock = () => new Date();
    const now = () => clock();
    const simulator = new SimulatedFseGateway({ now });
    s = await createScenario(
      t.db,
      {},
      {
        fse: {
          gateway: new FseGatewayClient(simulator, simulator.issueCredentials('Prova'), now),
          audience: SIMULATED_FSE_AUDIENCE,
          signer: new SimulatedDocumentSigner({ now }),
          simulator,
        },
      },
    );
    clock = () => s.clock.now();
    doctor = await login(s, 'titolare');
    day = (offset: number) => studioDate(new Date(s.clock.now().getTime() + offset * 86_400_000));
    // Un vaccino e un farmaco che non lo è, nella banca dati in vigore (anagrafica AIFA pubblica).
    const [ds] = await t.db
      .insert(referenceDataset)
      .values({
        kind: 'farmaci',
        series: 'farmaci-prova-dati-in-codice',
        title: 'Farmaci di prova',
        mappingVersion: '1',
        origin: 'trascrizione',
        sha256: 'prova-dati-in-codice',
        bytes: 1,
        validFrom: day(-30),
        validFromBasis: 'atto',
        rows: 2,
        importedBy: 'prova',
      })
      .returning();
    await t.db.insert(refDrug).values([
      {
        datasetId: ds!.id,
        aic: '043132036',
        name: 'FLUARIX TETRA',
        pack: '1 SIRINGA 0,5 ML',
        activeIngredient: 'VACCINO INFLUENZALE',
        atc: 'J07BB02',
      },
      {
        datasetId: ds!.id,
        aic: '035606033',
        name: 'ARIXTRA',
        pack: '2,5MG/0,5ML SC 10 SIR',
        activeIngredient: 'FONDAPARINUX SODICO',
        atc: 'B01AX05',
      },
    ]);
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie: doctor }, ...(payload ? { payload } : {}) });
  const ok = async <T>(method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
    const res = await req(method, url, payload);
    expect(res.statusCode, res.body).toBeLessThan(300);
    return res.json<T>();
  };
  const voci = () => `/api/pazienti/${s.richPatient}/voci`;
  const entry = (body: object) => ok<{ id: string }>('POST', voci(), { data: day(0), ...body });
  const refused = async (body: object, message: RegExp) => {
    const res = await req('POST', voci(), { data: day(0), ...body });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json<{ errore: string }>().errore).toMatch(message);
  };
  const detail = async (tipo: string, id: string) =>
    (await ok<Voci>('GET', `${voci()}?tipo=${tipo}`)).voci.find((v) => v.id === id)!.dettaglio;

  it('le ricerche nel LOINC e nell’UCUM del Ministero, i numeri delle gravidanze nel catalogo', async () => {
    const loinc = await ok<{ voci: { codice: string; nome: string }[] }>(
      'GET',
      '/api/voci-cliniche/loinc?q=glucose%20bld',
    );
    expect(loinc.voci[0]).toEqual({ codice: '2339-0', nome: 'Glucose (Bld) [Mass/Vol]' });
    const byCode = await ok<{ voci: { codice: string }[] }>(
      'GET',
      '/api/voci-cliniche/loinc?q=2345-7',
    );
    expect(byCode.voci[0]!.codice).toBe('2345-7');
    const ucum = await ok<{ voci: { codice: string; nome: string }[] }>(
      'GET',
      '/api/voci-cliniche/ucum?q=milligram%20deciliter',
    );
    expect(ucum.voci[0]).toEqual({ codice: 'mg/dL', nome: 'milligram per deciliter' });
    const catalog = await ok<{
      conteggiGravidanze: { chiave: string; nome: string }[];
      attivitaPiano: { chiave: string }[];
    }>('GET', '/api/voci-cliniche/catalogo');
    expect(catalog.conteggiGravidanze).toHaveLength(11);
    expect(catalog.conteggiGravidanze[0]).toEqual({ chiave: '11996-6', nome: 'Gravidanze' });
    expect(catalog.attivitaPiano.map((a) => a.chiave)).toContain('esame');
  });

  it('i controlli formali dei dati in codice', async () => {
    await refused(
      { tipo: 'vaccinazione', vaccino: 'Vaccino di prova', aic: '035606033' },
      /il farmaco scelto non è un vaccino \(ATC J07\)/,
    );
    await refused(
      { tipo: 'vaccinazione', vaccino: 'Vaccino di prova', aic: '012345678' },
      /non è nella banca dati dei farmaci in vigore/,
    );
    await refused(
      {
        tipo: 'esame_laboratorio',
        esame: 'Glicemia di prova',
        valore: '98',
        codiceLoinc: '2345-0',
      },
      /il codice LOINC non è nel dizionario LOINC del Ministero/,
    );
    await refused(
      { tipo: 'anamnesi', sezione: 'familiare', testo: 'Prova', conteggi: { '11996-6': 1 } },
      /valgono solo per «Gravidanze e parto»/,
    );
    await refused(
      { tipo: 'anamnesi', sezione: 'gravidanze', testo: 'Prova', conteggi: { '11996-6': -1 } },
      /Gravidanze: serve un numero intero da 0 a 99/,
    );
    // Un numero oltre il limite del modulo non arriva al database (sarebbe un errore generico).
    await refused(
      { tipo: 'anamnesi', sezione: 'gravidanze', testo: 'Prova', conteggi: { '11996-6': 40000 } },
      /Gravidanze: serve un numero intero da 0 a 99/,
    );
    await refused(
      { tipo: 'piano_di_cura', attivita: 'esame', descrizione: 'Esame di prova', dal: day(10) },
      /Esame: scegli il codice LOINC/,
    );
  });

  it('le voci si registrano con i codici, e il servizio completa nome, ATC e descrizioni', async () => {
    const vaccine = await entry({
      tipo: 'vaccinazione',
      vaccino: 'Antinfluenzale di prova',
      aic: '043132036',
      lotto: 'LOTTO-DI-PROVA',
      dose: 1,
    });
    expect(await detail('vaccinazione', vaccine.id)).toMatchObject({
      vaccino: 'FLUARIX TETRA 1 SIRINGA 0,5 ML',
      aic: '043132036',
      atc: 'J07BB02',
    });
    const lab = await entry({
      tipo: 'esame_laboratorio',
      esame: 'Glicemia di prova',
      valore: '98',
      unita: 'mg/dL',
      minimo: '70',
      massimo: '100',
      codiceLoinc: '2345-7',
    });
    expect(await detail('esame_laboratorio', lab.id)).toMatchObject({
      codiceLoinc: '2345-7',
      descrizioneLoinc: 'Glucose [Mass/Vol]',
      unitaUcum: true,
    });
    // L'unità scritta in un altro modo resta com'è: non è un codice UCUM.
    const labText = await entry({
      tipo: 'esame_laboratorio',
      esame: 'Colesterolo di prova',
      valore: '190',
      unita: 'mg/dl',
    });
    expect(await detail('esame_laboratorio', labText.id)).toMatchObject({
      codiceLoinc: null,
      unitaUcum: false,
    });
    const pregnancies = await entry({
      tipo: 'anamnesi',
      sezione: 'gravidanze',
      testo: 'Storia ostetrica di prova',
      conteggi: { '11614-5': 0, '11996-6': 2, '11639-2': 2 },
    });
    const counted = await detail('anamnesi', pregnancies.id);
    expect(counted).toMatchObject({ conteggi: { '11996-6': 2, '11639-2': 2, '11614-5': 0 } });
    // Nell'ordine dei numeri del dominio, non in quello dei codici o della registrazione.
    expect(Object.keys(counted.conteggi as object)).toEqual(['11996-6', '11639-2', '11614-5']);
    const exam = await entry({
      tipo: 'piano_di_cura',
      attivita: 'esame',
      descrizione: 'Emoglobina glicata di prova',
      codice: '4548-4',
      dal: day(30),
    });
    expect(await detail('piano_di_cura', exam.id)).toMatchObject({
      codice: '4548-4',
      nomeCodice: 'HbA1c (Bld) [Mass fraction]',
    });
  });

  it('nel Profilo i dati in codice, validi per lo schematron e per il simulatore del Gateway', async () => {
    const base = `/api/pazienti/${s.richPatient}/profilo-sanitario`;
    const p = await ok<Pss>('POST', `${base}/bozza`);
    const sec = p.contenuto.sezioni;
    expect(sec.gravidanze!.map((i) => i.etichetta)).toContain(
      'Storia ostetrica di prova · Gravidanze 2, Nascite nei termini 2, Aborti spontanei 0',
    );
    const labs = sec.esami!.filter((i) => /di prova/.test(i.etichetta));
    await ok('PATCH', `${base}/${p.id}`, {
      scelte: { esami: Object.fromEntries(labs.map((i) => [i.id, true])) },
    });
    const v = await ok<Pss>('POST', `${base}/${p.id}/valida`, { confermo: true });
    expect(v.stato).toBe('validated');
    const pdf = await req('GET', `${base}/${p.id}/pdf`);
    const xml = (await extractCda(new Uint8Array(pdf.rawPayload)))!;
    expect(pssSchematron().validate(xml).errors).toEqual([]);
    // Il vaccino in AIC con l'ATC come traduzione.
    expect(xml).toContain(
      'code="043132036" codeSystem="2.16.840.1.113883.2.9.6.1.5" codeSystemName="AIC"',
    );
    expect(xml).toContain('<translation code="J07BB02" codeSystem="2.16.840.1.113883.6.73"');
    // I numeri della storia ostetrica, interi con il codice LOINC.
    expect(xml).toMatch(
      /code="11996-6"[^>]*displayName="Gravidanze"\/>.*?<value xsi:type="INT" value="2"\/>/s,
    );
    // L'esame con il LOINC: valore PQ e intervallo IVL_PQ in UCUM.
    expect(xml).toContain('code="2345-7" codeSystem="2.16.840.1.113883.6.1"');
    expect(xml).toContain('<value xsi:type="PQ" value="98" unit="mg/dL"/>');
    expect(xml).toContain('<low value="70" unit="mg/dL"/><high value="100" unit="mg/dL"/>');
    // L'unità non UCUM resta nel testo, il valore come stringa.
    expect(xml).toContain('<value xsi:type="ST">190 mg/dl</value>');
    // L'esame da fare nel piano di cura, richiesto, con il LOINC.
    expect(xml).toMatch(/<observation classCode="OBS" moodCode="RQO">.*?code="4548-4"/s);
  });
});
