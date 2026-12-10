import { SimulatedGateway, tsPhone } from '@mmg/integrations';
import type { DrugFacts } from '@mmg/rules';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, prescriptionLine } from '../src/db/schema';
import { createRulesCheck } from '../src/prescriptions/rules-check';
import { createScenario, login, SCENARIO_ASL, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';
import { regionalGateway } from './helpers/regional-gateway';

/** Regimi di fornitura dell'anagrafica AIFA, scritti come li scrive l'AIFA, per farmaci di prova. */
const RR = 'Medicinali soggetti a prescrizione medica';
const OTC = 'Medicinali non soggetti a prescrizione medica, da banco.';
const OSP =
  'Medicinali soggetti a prescrizione medica limitativa, utilizzabili esclusivamente in ambiente ospedaliero o in una struttura ad esso assimilabile';
const RRL =
  'Medicinali soggetti a prescrizione medica limitativa, vendibili al pubblico su prescrizione di centri ospedalieri o di specialisti';
const FACTS: Record<string, DrugFacts> = {
  '900000011': { supplyRegime: RR },
  '900000023': { supplyRegime: OTC },
  '900000035': { supplyRegime: OSP },
  '900000047': { supplyRegime: RRL },
};

describe('ricetta bianca elettronica (D447)', () => {
  let t: TestDatabase;
  let s: Scenario;
  const ts = new SimulatedGateway('sistema_ts');
  const c: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(
      t.db,
      {},
      {
        gateways: { regional: regionalGateway(), sistema_ts: ts },
        preSendChecks: (id, actor, input) =>
          createRulesCheck({ db: t.db, drugFacts: (aic) => (aic ? FACTS[aic] : undefined) })(
            id,
            actor,
            input,
          ),
      },
    );
    for (const who of ['titolare', 'segreteria'] as const) c[who] = await login(s, who);
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (who: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    s.app.inject({ method, url, payload, headers: { cookie: c[who]! } });
  /** I dati del titolare nello scenario, con le modifiche della prova. */
  const white = (extra: object = {}) => ({
    numeroIscrizioneAlbo: 'ALBO-PROVA-1',
    specializzazioneTs: 'F',
    specializzazioneClinica: '',
    ...extra,
  });
  const draft = async (body: object) => {
    const res = await req('titolare', 'POST', `/api/pazienti/${s.richPatient}/ricette`, body);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const line = (extra: object = {}) => ({
    drugName: 'Farmaco di prova 5 mg',
    activeIngredient: 'principio di prova',
    quantity: 1,
    ...extra,
  });
  const problems = async (id: string) => {
    const res = await req('titolare', 'POST', `/api/ricette/${id}/controlla`);
    expect(res.statusCode, res.body).toBe(200);
    return res
      .json<{ problemi: { ruleId: string; severity: string; message: string }[] }>()
      .problemi.filter((p) => p.ruleId === 'R33');
  };
  const adminEntries = async () =>
    (
      await t.db
        .select()
        .from(accessLog)
        .where(and(eq(accessLog.studioId, s.studioId), eq(accessLog.action, 'amministrazione')))
        .orderBy(asc(accessLog.seq))
    ).map((r) => ({ userId: r.userId, ...(r.details as Record<string, unknown>) }));

  it('il medico legge e scrive i suoi dati per la ricetta bianca; la segreteria no', async () => {
    const res = await req('titolare', 'GET', '/api/profilo/recapiti');
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.ricettaBianca).toEqual({
      numeroIscrizioneAlbo: 'ALBO-PROVA-1',
      specializzazioneTs: 'F',
      specializzazioneClinica: '',
      manca: [],
    });
    expect(body.specializzazioniTs).toHaveLength(14);
    expect(body.specializzazioniTs).toContainEqual({
      codice: 'F',
      nome: 'Medico di medicina generale',
    });

    // La lettera è una di quelle del Sistema TS; il «|» separa i campi del Sistema TS.
    for (const wrong of [
      white({ specializzazioneTs: 'Q' }),
      white({ numeroIscrizioneAlbo: 'ALBO|1' }),
      white({ specializzazioneClinica: 'Cardio|logia' }),
      white({ altro: 'x' }),
    ])
      expect((await req('titolare', 'PUT', '/api/profilo/ricetta-bianca', wrong)).statusCode).toBe(
        400,
      );
    expect(
      (await req('segreteria', 'PUT', '/api/profilo/ricetta-bianca', white())).statusCode,
    ).toBe(403);

    const before = (await adminEntries()).length;
    const changed = await req('titolare', 'PUT', '/api/profilo/ricetta-bianca', {
      ...white(),
      specializzazioneClinica: 'Cardiologia',
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json().ricettaBianca.specializzazioneClinica).toBe('Cardiologia');
    const entries = await adminEntries();
    expect(entries).toHaveLength(before + 1);
    expect(entries.at(-1)).toMatchObject({
      userId: s.users.titolare.id,
      area: 'profilo',
      azione: 'modifica',
      campi: ['medico.specializzazioneClinica'],
    });
    // Nel registro i nomi dei campi, mai i valori.
    expect(JSON.stringify(entries.at(-1))).not.toContain('Cardiologia');
    // Senza cambiamenti, niente riga nel registro.
    await req('titolare', 'PUT', '/api/profilo/ricetta-bianca', {
      ...white(),
      specializzazioneClinica: 'Cardiologia',
    });
    expect(await adminEntries()).toHaveLength(before + 1);
    await req('titolare', 'PUT', '/api/profilo/ricetta-bianca', white());
  });

  it('la ricetta bianca porta al Sistema TS i dati del medico e la terapia del dolore', async () => {
    const id = await draft({ kind: 'white', lines: [line({ painTherapy: true })] });
    const sent = await req('titolare', 'POST', `/api/ricette/${id}/firma-e-invia`);
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.json().esito).toBe('accepted');
    const message = ts.received.at(-1)!;
    expect(message.kind).toBe('white');
    expect(message.doctor).toMatchObject({
      orderNumber: 'ALBO-PROVA-1',
      tsSpecialization: 'F',
      clinicalSpecialization: null,
      address: {
        street: 'Via di Prova 1',
        postalCode: '00000',
        municipality: 'Comune di prova',
        province: 'TO',
      },
      regionCode: '010',
      aslCode: SCENARIO_ASL,
    });
    expect(tsPhone(message.doctor.phone ?? '')).not.toBeNull();
    expect(message.lines[0]).toMatchObject({ painTherapy: true });
    const [row] = await t.db
      .select({ painTherapy: prescriptionLine.painTherapy })
      .from(prescriptionLine)
      .where(eq(prescriptionLine.prescriptionId, id));
    expect(row).toEqual({ painTherapy: true });
  });

  it('la terapia del dolore si segna sulla riga solo nella ricetta bianca', async () => {
    const res = await req('titolare', 'POST', `/api/pazienti/${s.richPatient}/ricette`, {
      kind: 'pharma_ssn',
      lines: [line({ painTherapy: true })],
    });
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatch(/solo nella ricetta bianca/);
  });

  it('R33: senza il numero di iscrizione all’albo la ricetta bianca non parte', async () => {
    const cleared = await req('titolare', 'PUT', '/api/profilo/ricetta-bianca', {
      ...white(),
      numeroIscrizioneAlbo: '',
    });
    expect(cleared.json().ricettaBianca.manca).toEqual(['il numero di iscrizione all’albo']);
    try {
      const id = await draft({ kind: 'white', lines: [line()] });
      const received = ts.received.length;
      const res = await req('titolare', 'POST', `/api/ricette/${id}/firma-e-invia`);
      expect(res.statusCode).toBe(422);
      expect(res.json().errore).toMatch(
        /R33: Il Sistema TS vuole nella ricetta bianca dati del medico che mancano: il numero di iscrizione all’albo/,
      );
      expect(ts.received).toHaveLength(received);
    } finally {
      await req('titolare', 'PUT', '/api/profilo/ricetta-bianca', white());
    }
  });

  it('R33: i farmaci e la ripetibilità, dal regime di fornitura dell’anagrafica AIFA', async () => {
    const mixed = await draft({
      kind: 'white',
      lines: [
        line({ drugAic: '900000011', quantity: 2, repeatCount: 3 }),
        line({ drugAic: '900000023', drugName: 'Farmaco da banco di prova' }),
        line({ drugAic: '900000035', drugName: 'Farmaco ospedaliero di prova' }),
        line({ drugAic: '900000047', drugName: 'Farmaco limitativo di prova' }),
      ],
    });
    const found = (await problems(mixed)).map((p) => p.message);
    expect(found).toEqual([
      expect.stringMatching(/con più di una confezione la ricetta non è ripetibile/),
      expect.stringMatching(/Farmaco da banco di prova.*non va sulla stessa ricetta/),
      expect.stringMatching(/Farmaco ospedaliero di prova.*non si vende al pubblico/),
      expect.stringMatching(/Farmaco limitativo di prova.*non la prescrive sulla ricetta bianca/),
    ]);
    // Senza il codice AIC il regime non si sa: lo dice, e non blocca.
    const unknown = await draft({ kind: 'white', lines: [line()] });
    expect(await problems(unknown)).toEqual([
      expect.objectContaining({
        severity: 'info',
        message: expect.stringMatching(/non dice il regime di fornitura/),
      }),
    ]);
  });
  it('nel database la lettera è una di quelle del Sistema TS', async () => {
    const violated = async (letter: string) => {
      try {
        await t.db.execute(
          sql`update doctor_profile set ts_specialization = ${letter} where user_id = ${s.users.titolare.id}`,
        );
        return null;
      } catch (e) {
        const err = e as { constraint?: string; cause?: { constraint?: string } };
        return err.cause?.constraint ?? err.constraint ?? null;
      }
    };
    expect(await violated('Q')).toBe('doctor_profile_ts_specialization_check');
    expect(await violated('f')).toBe('doctor_profile_ts_specialization_check');
    expect(await violated('F')).toBeNull();
  });
});
