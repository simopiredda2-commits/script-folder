import {
  extractCda,
  FseGatewayClient,
  pssSchematron,
  SIMULATED_FSE_AUDIENCE,
  SimulatedDocumentSigner,
  SimulatedFseGateway,
} from '@mmg/integrations';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exemption, referenceDataset, refExemption } from '../src/db/schema';
import { keepChoices, readContent, type PssContent } from '../src/fse/compose';
import { studioDate } from '../src/prescriptions/rules-check';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';
import { studioDayFrom } from './helpers/dates';

/**
 * Le sezioni del Profilo con i dati già in cartella (D307): esenzioni, vaccinazioni, gravidanze e
 * parto, esami di laboratorio. Dati inventati (regola 1).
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

describe('sezioni del Profilo con i dati della cartella (D307)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;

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
    const day = (offset: number) => studioDayFrom(s.clock.now(), offset);
    // Il catalogo delle esenzioni in vigore, di prova: la descrizione viene da lì (D244).
    const [ds] = await t.db
      .insert(referenceDataset)
      .values({
        kind: 'esenzioni',
        series: 'esenzioni-prova-pss',
        title: 'Catalogo delle esenzioni di prova',
        mappingVersion: '1',
        origin: 'trascrizione',
        sha256: 'prova-pss',
        bytes: 1,
        validFrom: day(-60),
        validFromBasis: 'atto',
        rows: 2,
        importedBy: 'prova',
      })
      .returning();
    await t.db.insert(refExemption).values([
      { datasetId: ds!.id, code: '013', description: 'Descrizione di prova dell’esenzione 013' },
      { datasetId: ds!.id, code: '031', description: 'Descrizione di prova dell’esenzione 031' },
    ]);
    const patientId = s.richPatient;
    await t.db.insert(exemption).values([
      { patientId, code: '013', validFrom: day(-100), validTo: day(300), source: 'manual' },
      { patientId, code: '031', validFrom: day(-400), validTo: day(-1), source: 'manual' },
      {
        patientId,
        code: '048',
        validFrom: day(-5),
        source: 'manual',
        annulledAt: s.clock.now(),
        annulReason: 'Registrata per errore',
      },
    ]);
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const base = () => `/api/pazienti/${s.richPatient}/profilo-sanitario`;
  const req = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie: doctor }, ...(payload ? { payload } : {}) });
  const ok = async <T>(method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
    const res = await req(method, url, payload);
    expect(res.statusCode, res.body).toBeLessThan(300);
    return res.json<T>();
  };
  const entry = (body: object) =>
    ok('POST', `/api/pazienti/${s.richPatient}/voci`, { data: studioDate(s.clock.now()), ...body });

  it('propone le esenzioni valide, le vaccinazioni e le gravidanze; gli esami a scelta', async () => {
    await entry({
      tipo: 'vaccinazione',
      vaccino: 'Vaccino antinfluenzale di prova',
      lotto: 'LOTTO-PROVA-1',
      dose: 1,
      // Con l'evidenza (D315): nel Profilo vanno solo le parole.
      note: 'Nessuna ==reazione== riferita',
    });
    await entry({ tipo: 'vaccinazione', vaccino: 'Vaccino oscurato di prova', oscurata: true });
    await entry({
      tipo: 'anamnesi',
      sezione: 'gravidanze',
      testo: 'Due gravidanze di prova, due parti a termine',
    });
    await entry({
      tipo: 'esame_laboratorio',
      esame: 'Glicemia di prova',
      valore: '98',
      unita: 'mg/dL',
      minimo: '70',
      massimo: '100',
    });
    const p = await ok<Pss>('POST', `${base()}/bozza`);
    const sec = p.contenuto.sezioni;
    const by = (key: string, label: RegExp) => sec[key]!.find((i) => label.test(i.etichetta));
    // Esenzioni: la valida inclusa con la descrizione del catalogo; la scaduta a scelta; quella
    // annullata no; quella dello scenario, valida e non nel catalogo di prova, con il solo codice.
    expect(by('esenzioni', /^013 – Descrizione di prova/)).toMatchObject({ incluso: true });
    expect(by('esenzioni', /^031 /)).toMatchObject({ incluso: false });
    expect(by('esenzioni', /^048/)).toBeUndefined();
    expect(by('esenzioni', /^P00/)).toMatchObject({ incluso: true });
    // Vaccinazioni: l'oscurata non entra mai.
    expect(sec.vaccinazioni!.map((i) => i.etichetta)).toEqual([
      expect.stringMatching(/^Vaccino antinfluenzale di prova/),
    ]);
    expect(sec.vaccinazioni![0]!.incluso).toBe(true);
    expect(sec.gravidanze!).toEqual([
      expect.objectContaining({ etichetta: 'Due gravidanze di prova, due parti a termine' }),
    ]);
    expect(sec.gravidanze![0]!.incluso).toBe(true);
    // Esami: nessuno proposto da sé, il medico sceglie quelli rilevanti.
    expect(sec.esami!).toEqual([expect.objectContaining({ incluso: false })]);
  });

  it('nel documento le quattro sezioni, con le voci scelte, valide per lo schematron', async () => {
    const open = (await ok<{ inLavorazione: Pss }>('GET', base())).inLavorazione;
    const lab = open.contenuto.sezioni.esami![0]!;
    await ok('PATCH', `${base()}/${open.id}`, { scelte: { esami: { [lab.id]: true } } });
    const p = await ok<Pss>('POST', `${base()}/${open.id}/valida`, { confermo: true });
    expect(p.stato).toBe('validated');
    const pdf = await req('GET', `${base()}/${open.id}/pdf`);
    const xml = (await extractCda(new Uint8Array(pdf.rawPayload)))!;
    expect(pssSchematron().validate(xml).errors).toEqual([]);
    for (const code of ['57827-8', '11369-6', '10162-6', '30954-2'])
      expect(xml, code).toContain(`code="${code}"`);
    expect(xml).toContain('Vaccino antinfluenzale di prova');
    expect(xml).toContain('<lotNumberText>LOTTO-PROVA-1</lotNumberText>');
    // Le note senza i segni dell'evidenza (D315).
    expect(xml).toContain('Nessuna reazione riferita');
    expect(xml).not.toContain('==');
    expect(xml).not.toContain('Vaccino oscurato di prova');
    expect(xml).toContain('Due gravidanze di prova, due parti a termine');
    expect(xml).toContain('Glicemia di prova');
    // Esenzioni nel catalogo nazionale; la scaduta non scelta non c'è.
    expect(xml).toContain('code="013" codeSystem="2.16.840.1.113883.2.9.6.1.22"');
    expect(xml).not.toContain('code="031"');
    // Nessun giudizio sul valore dell'esame (regola 3).
    expect(xml).not.toContain('interpretationCode');
  });

  it('un Profilo composto prima delle sezioni nuove si legge e si aggiorna senza errori', () => {
    const old = {
      composto: '2026-11-24T10:00:00Z',
      paziente: { cf: '', nome: '', cognome: '', sesso: null, nascita: '', luogoNascita: null },
      sezioni: {
        allergie: [],
        terapie: [],
        problemi: [],
        anamnesiFamiliare: [],
        parametri: [],
        stiliDiVita: [],
        capacitaMotoria: [],
      },
      assenze: {
        allergie: 'no-allergy-info',
        terapie: 'no-medication-info',
        problemi: 'no-problem-info',
        anamnesiFamiliare: 'no-problem-info',
      },
      esclusi: { oscurate: 0, riservate: 0 },
      nonInseribili: [],
    };
    const read = readContent(old);
    for (const key of ['esenzioni', 'vaccinazioni', 'gravidanze', 'esami'] as const)
      expect(read.sezioni[key], key).toEqual([]);
    const fresh = structuredClone(read);
    fresh.sezioni.vaccinazioni = [
      { id: 'v1', etichetta: 'Vaccino', incluso: true, manca: [], dati: {} as never },
    ];
    expect(() => keepChoices(fresh, old as unknown as PssContent)).not.toThrow();
  });
});
