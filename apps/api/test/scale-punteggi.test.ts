import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clinicalEntry, examinationDetail } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';
import { studioDayFrom } from './helpers/dates';

/**
 * Le scale e i punteggi come moduli che compila il medico (D383, D390): il medico sceglie le
 * risposte e scrive il totale; il servizio controlla che le risposte siano della scala e che il
 * totale stia tra il minimo e il massimo, senza sommare. Il catalogo e le tabelle delle fonti.
 */
describe('scale e punteggi (D383, D390)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST', url: string, payload?: object, cookie = doctor) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const voci = () => `/api/pazienti/${s.richPatient}/voci`;
  const VASC = { chiave: 'cha2ds2-vasc', versione: 'aifa-nota-97-2026' };
  const answers = {
    scompenso: 'no',
    ipertensione: 'si',
    eta: '75-e-oltre',
    diabete: 'no',
    ictus: 'no',
    vasculopatia: 'no',
    'sesso-femminile': 'si',
  };
  const form = (over: object = {}) => ({
    tipo: 'esame_obiettivo',
    data: studioDayFrom(s.clock.now(), 0),
    punteggio: '4',
    note: 'Osservazione del medico di prova.',
    modulo: { ...VASC, risposte: answers },
    ...over,
  });

  it('il catalogo della regione dello studio, una scala intera e la tabella del BMI', async () => {
    const list = (await req('GET', '/api/scale')).json<{
      scale: { chiave: string; massimo: number }[];
    }>();
    expect(list.scale.map((x) => x.chiave)).toEqual([
      'adl-katz',
      'cha2ds2-va',
      'cha2ds2-vasc',
      'gds-15',
      'has-bled',
      'iadl-lawton',
      // Dal pacchetto della regione dello studio di prova (D467).
      'uvg-sintesi-sanitaria',
    ]);
    const one = await req('GET', `/api/scale/${VASC.chiave}/${VASC.versione}`);
    expect(one.statusCode).toBe(200);
    expect(one.json().scala).toMatchObject({ nome: 'CHA₂DS₂-VASc', massimo: 9 });
    expect(one.json().scala.tabella_fonte.righe).toHaveLength(10);
    expect((await req('GET', '/api/scale/cha2ds2-vasc/altra')).statusCode).toBe(404);
    const bmi = await req('GET', '/api/tabelle-fonti/bmi-oms');
    expect(bmi.json().tabella.tabella_fonte.colonne[0]).toBe('Classe');
    expect((await req('GET', '/api/tabelle-fonti/altra')).statusCode).toBe(404);
    for (const url of ['/api/scale', '/api/tabelle-fonti/bmi-oms'])
      expect((await s.app.inject({ method: 'GET', url })).statusCode).toBe(401);
  });

  it('il medico compila la scala: risposte, totale suo e testo con i punti della fonte', async () => {
    const res = await req('POST', voci(), form());
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json().id as string;
    const all = (await req('GET', voci())).json<{
      voci: { id: string; note: string | null; dettaglio: Record<string, unknown> }[];
    }>();
    const entry = all.voci.find((v) => v.id === id)!;
    expect(entry.note).toBe('Osservazione del medico di prova.');
    expect(entry.dettaglio).toMatchObject({
      scala: 'CHA₂DS₂-VASc',
      punteggio: '4',
      modulo: { ...VASC, risposte: answers },
    });
    const text = entry.dettaglio.testo as string;
    expect(text).toContain('A Età: Età ≥75 anni — 2 punti');
    expect(text).toContain('Sc Sesso Femminile: Sì — 1 punto');
    expect(text.split('\n').at(-1)).toBe('Totale scritto dal medico: 4');
  });

  it('il totale è del medico: anche diverso dalla somma, purché tra il minimo e il massimo', async () => {
    // La somma delle risposte è 4: il medico scrive 5 e il servizio non lo corregge (D383).
    expect((await req('POST', voci(), form({ punteggio: '5' }))).statusCode).toBe(201);
  });

  it('rifiuta risposte mancanti o non della scala, totali fuori campo e testi mescolati', async () => {
    const bad = async (body: object, pattern: RegExp) => {
      const res = await req('POST', voci(), body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(JSON.stringify(res.json())).toMatch(pattern);
    };
    const missing: Record<string, string> = { ...answers };
    delete missing.eta;
    await bad(form({ modulo: { ...VASC, risposte: missing } }), /Manca la risposta a «Età»/);
    await bad(
      form({ modulo: { ...VASC, risposte: { ...answers, eta: '90' } } }),
      /non è tra quelle della scala/,
    );
    await bad(form({ punteggio: '10' }), /da 0 a 9/);
    await bad(form({ punteggio: 'quattro' }), /da 0 a 9/);
    await bad(form({ punteggio: undefined }), /da 0 a 9/);
    await bad(
      form({ modulo: { ...VASC, versione: 'altra', risposte: answers } }),
      /non è nel catalogo/,
    );
    await bad(form({ testo: 'Testo scritto a mano' }), /il testo e il nome li scrive il programma/);
    await bad(form({ scala: 'Altro nome' }), /il testo e il nome li scrive il programma/);
    await bad({ tipo: 'esame_obiettivo', data: form().data }, /scrivi il testo/);
  });

  it('nel database la scala sta tutta insieme, con il nome e un totale intero', async () => {
    const insert = (values: Partial<typeof examinationDetail.$inferInsert>) =>
      withActor(t.db, s.users.titolare.id, async (tx) => {
        const [e] = await tx
          .insert(clinicalEntry)
          .values({
            patientId: s.richPatient,
            kind: 'examination',
            occurredOn: form().data,
            authorUserId: s.users.titolare.id,
          })
          .returning({ id: clinicalEntry.id });
        await tx.insert(examinationDetail).values({ entryId: e!.id, text: 'x', ...values });
      });
    const full = {
      scale: 'CHA₂DS₂-VASc',
      score: '3',
      scaleKey: VASC.chiave,
      scaleVersion: VASC.versione,
      answers,
    };
    await expect(insert(full)).resolves.toBeUndefined();
    for (const broken of [
      { ...full, answers: null },
      { ...full, score: '3,5' },
      { ...full, scale: null },
    ])
      await expect(insert(broken)).rejects.toThrow();
  });
});
