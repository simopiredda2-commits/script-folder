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
 * Le sezioni del Profilo che mancavano al caso 476 (D309): le voci nuove della cartella
 * (protesi e impianti, interventi e procedure, visite e ricoveri, piano di cura, donazione degli
 * organi, reti di patologia) e le sei sezioni nel CDA2. Dati inventati (regola 1); i codici
 * vengono dai dizionari del Ministero.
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

describe('sezioni del Profilo per il caso 476 (D309)', () => {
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
    // Un farmaco nella banca dati in vigore, per la terapia del piano di cura: quello dell'esempio
    // del Ministero (PSS.xml di it-fse-support).
    const [ds] = await t.db
      .insert(referenceDataset)
      .values({
        kind: 'farmaci',
        series: 'farmaci-prova-pss-476',
        title: 'Farmaci di prova',
        mappingVersion: '1',
        origin: 'trascrizione',
        sha256: 'prova-pss-476',
        bytes: 1,
        validFrom: day(-30),
        validFromBasis: 'atto',
        rows: 1,
        importedBy: 'prova',
      })
      .returning();
    await t.db.insert(refDrug).values({
      datasetId: ds!.id,
      aic: '035606033',
      name: 'ARIXTRA',
      pack: '2,5MG/0,5ML SC 10 SIR',
      activeIngredient: 'FONDAPARINUX SODICO',
      atc: 'B01AX05',
    });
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

  it('le ricerche nella CND e nelle procedure, con le descrizioni leggibili', async () => {
    const cnd = await ok<{ voci: { codice: string; nome: string }[] }>(
      'GET',
      '/api/voci-cliniche/dispositivi?q=pace%20maker%20bicamerali',
    );
    expect(cnd.voci.map((v) => v.codice)).toContain('J010103');
    // Fra due spazi «???» è il trattino (D309).
    const dash = await ok<{ voci: { codice: string; nome: string }[] }>(
      'GET',
      '/api/voci-cliniche/dispositivi?q=A070199',
    );
    expect(dash.voci[0]).toEqual({ codice: 'A070199', nome: 'ADATTATORI E CONNETTORI – ALTRI' });
    const proc = await ok<{ voci: { codice: string; nome: string }[] }>(
      'GET',
      '/api/voci-cliniche/procedure?q=sostituzione%20totale%20anca',
    );
    expect(proc.voci).toContainEqual({ codice: '81.51', nome: 'Sostituzione totale dell’anca' });
    const catalog = await ok<{ tipiIncontro: { codice: string }[] }>(
      'GET',
      '/api/voci-cliniche/catalogo',
    );
    expect(catalog.tipiIncontro.map((x) => x.codice)).toEqual(
      expect.arrayContaining(['IMP', 'AMB', 'CARD', 'ACUTE', 'NONAC']),
    );
  });

  it('le reti di patologia della regione dello studio: il catalogo è da completare', async () => {
    const r = await ok<{ stato: string; reti: unknown[]; nota: string }>(
      'GET',
      '/api/voci-cliniche/reti-di-patologia',
    );
    expect(r).toMatchObject({ stato: 'da completare', reti: [] });
    expect(r.nota).toMatch(/nome della rete/);
  });

  it('i controlli formali delle voci nuove', async () => {
    await refused(
      { tipo: 'dispositivo', codiceCnd: 'X999' },
      /non è nella Classificazione Nazionale dei Dispositivi medici/,
    );
    await refused({ tipo: 'ricovero', tipoIncontro: 'XYZ' }, /il tipo non è nell’elenco ufficiale/);
    await refused(
      { tipo: 'ricovero', tipoIncontro: 'IMP', data: day(-3), al: day(-5) },
      /la fine viene prima dell’inizio/,
    );
    await refused(
      { tipo: 'procedura', descrizione: 'Intervento di prova', codice: '99.999' },
      /non è fra le procedure ICD-9-CM/,
    );
    await refused(
      { tipo: 'procedura', descrizione: 'Intervento di prova', stato: 'in_corso', al: day(0) },
      /in corso: la data di fine va solo quando è conclusa/,
    );
    await refused(
      {
        tipo: 'piano_di_cura',
        attivita: 'terapia',
        descrizione: 'Terapia di prova',
        codice: '012345678',
        dal: day(10),
      },
      /non è nella banca dati dei farmaci in vigore/,
    );
    await refused(
      { tipo: 'rete_di_patologia', rete: 'Rete di prova', stato: 'conclusa' },
      /serve la data di fine/,
    );
    await refused(
      { tipo: 'rete_di_patologia', rete: 'Rete di prova', codiceRete: 'R1', sistemaRete: '1.2.3' },
      /il codice non è nel catalogo della regione/,
    );
  });

  it('le voci nuove si registrano e compongono le sei sezioni del Profilo', async () => {
    await entry({
      tipo: 'dispositivo',
      codiceCnd: 'J010103',
      descrizione: 'Pacemaker bicamerale di prova',
      dal: day(-800),
    });
    const ricovero = await entry({
      tipo: 'ricovero',
      data: day(-802),
      tipoIncontro: 'IMP',
      struttura: 'Ospedale di prova',
      al: day(-797),
      motivo: 'Ricovero di prova',
    });
    await entry({
      tipo: 'procedura',
      data: day(-800),
      descrizione: 'Impianto di pacemaker di prova',
      codice: '37.80',
      codiceDiagnosi: '426.0',
      diagnosi: 'Blocco atrioventricolare completo',
      ricovero: ricovero.id,
    });
    const terapia = await entry({
      tipo: 'piano_di_cura',
      attivita: 'terapia',
      descrizione: 'Terapia di prova prevista',
      codice: '035606033',
      dal: day(15),
      al: day(45),
    });
    await entry({
      tipo: 'piano_di_cura',
      attivita: 'visita',
      descrizione: 'Controllo di prova',
      codice: 'AMB',
      dal: day(60),
    });
    const fatta = await entry({
      tipo: 'piano_di_cura',
      attivita: 'procedura',
      descrizione: 'Ecocardiogramma di prova',
      codice: '88.72',
      dal: day(-5),
    });
    await ok('PATCH', `${voci()}/${fatta.id}`, { fattaIl: day(-1) });
    await entry({ tipo: 'donazione_organi', data: day(-2000), scelta: 'dissenso' });
    await entry({
      tipo: 'donazione_organi',
      data: day(-100),
      scelta: 'assenso',
      dove: 'In Comune',
    });
    const rete = await entry({ tipo: 'rete_di_patologia', rete: 'Rete di prova', dal: day(-300) });
    await entry({
      tipo: 'rete_di_patologia',
      rete: 'Rete di prova conclusa',
      dal: day(-900),
      stato: 'conclusa',
      al: day(-400),
    });
    // La voce oscurata non entra mai.
    await entry({
      tipo: 'dispositivo',
      codiceCnd: 'J0101',
      descrizione: 'Oscurato',
      oscurata: true,
    });

    // Il farmaco del piano di cura ha nome e ATC dalla banca dati.
    const plans = await ok<{ voci: { id: string; dettaglio: Record<string, unknown> }[] }>(
      'GET',
      `${voci()}?tipo=piano_di_cura`,
    );
    expect(plans.voci.find((v) => v.id === terapia.id)!.dettaglio).toMatchObject({
      codice: '035606033',
      atc: 'B01AX05',
      nomeCodice: 'ARIXTRA 2,5MG/0,5ML SC 10 SIR',
    });

    const base = `/api/pazienti/${s.richPatient}/profilo-sanitario`;
    const p = await ok<Pss>('POST', `${base}/bozza`);
    const sec = p.contenuto.sezioni;
    const labels = (k: string) => sec[k]!.map((i) => i.etichetta);
    expect(labels('dispositivi')).toEqual([
      expect.stringMatching(/^Pacemaker bicamerale di prova/),
    ]);
    expect(labels('visiteRicoveri')).toEqual([
      expect.stringMatching(/^Ricovero, Ospedale di prova/),
    ]);
    expect(labels('procedure')).toEqual([expect.stringMatching(/^Impianto di pacemaker di prova/)]);
    // Il piano di cura ha solo le attività ancora da fare, nell'ordine della data prevista.
    expect(labels('pianoDiCura')).toEqual([
      expect.stringMatching(/^Terapia di prova prevista/),
      expect.stringMatching(/^Controllo di prova/),
    ]);
    // Della donazione degli organi, l'ultima dichiarazione.
    expect(labels('donazioneOrgani')).toEqual([expect.stringMatching(/^Assenso/)]);
    // Le reti in corso proposte, le concluse a scelta.
    expect(sec.retiDiPatologia!.map((i) => [i.etichetta.split(' (')[0], i.incluso])).toEqual([
      ['Rete di prova', true],
      ['Rete di prova conclusa', false],
    ]);

    // La rete si chiude: con lo stato «Conclusa» serve la fine.
    const closed = await req('PATCH', `${voci()}/${rete.id}`, { statoRete: 'conclusa' });
    expect(closed.statusCode, closed.body).toBe(400);
    await ok('PATCH', `${voci()}/${rete.id}`, { statoRete: 'conclusa', reteAl: day(-1) });
  });

  it('nel documento le sei sezioni, valide per lo schematron', async () => {
    const base = `/api/pazienti/${s.richPatient}/profilo-sanitario`;
    const open = (await ok<{ inLavorazione: Pss }>('GET', base)).inLavorazione;
    const p = await ok<Pss>('POST', `${base}/${open.id}/valida`, { confermo: true });
    expect(p.stato).toBe('validated');
    const pdf = await req('GET', `${base}/${open.id}/pdf`);
    const xml = (await extractCda(new Uint8Array(pdf.rawPayload)))!;
    const r = pssSchematron().validate(xml);
    expect(r.errors).toEqual([]);
    for (const code of ['46264-8', '18776-5', '47519-4', '46240-8', '42348-3', 'PSSIT99'])
      expect(xml, code).toContain(`code="${code}"`);
    expect(xml).toContain('code="J010103" codeSystem="2.16.840.1.113883.2.9.6.1.48"');
    expect(xml).toContain('code="37.80" codeSystem="2.16.840.1.113883.6.103"');
    expect(xml).toContain('code="IMP" codeSystem="2.16.840.1.113883.2.9.77.22.11.14"');
    expect(xml).toContain('code="035606033" codeSystem="2.16.840.1.113883.2.9.6.1.5"');
    expect(xml).toContain('code="B01AX05" codeSystem="2.16.840.1.113883.6.73"');
    // La visita del piano di cura in ActCode, come la vuole il caso del Ministero.
    expect(xml).toContain('code="AMB" codeSystem="2.16.840.1.113883.5.4"');
    expect(xml).not.toContain('Ecocardiogramma di prova');
    expect(xml).not.toContain('Oscurato');
    expect(xml).toContain('<td>Assenso</td>');
    // La rete senza catalogo della regione: il nome, con il codice «altro».
    expect(xml).toContain('Rete di prova');
  });
});
