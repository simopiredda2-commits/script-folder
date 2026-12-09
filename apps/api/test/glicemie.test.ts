import { glucoseFromTable, guessGlucoseColumns, guessGlucoseDayFormat } from '@mmg/domain';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, clinicalEntry, glucoseDiaryDetail, patient } from '../src/db/schema';
import { studioDate } from '../src/prescriptions/rules-check';
import { buildXlsx } from './helpers/importazione-xlsx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Group {
  fonte: string;
  glucometro: string | null;
  valori: { giorno: string; ora: string | null; momento: string; valore: string; unita: string }[];
}

/**
 * Glicemie del glucometro del paziente (D424): i valori che il paziente porta, dal suo diario, letti
 * sul glucometro o dal file che il glucometro esporta. Il programma li registra come sono, con i
 * soli controlli di forma: qui la voce, i controlli, il file in CSV e in XLSX, la cartella stampata,
 * l'esportazione e la reimportazione. Pazienti, glucometri e valori inventati (regola 1).
 */
describe('Glicemie del glucometro del paziente (D424)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let day: (offset: number) => string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    day = (offset: number) => studioDate(new Date(s.clock.now().getTime() + offset * 86_400_000));
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST', url: string, payload?: object, cookie = doctor) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const base = () => `/api/pazienti/${s.richPatient}`;
  const write = async (body: object) => {
    const res = await req('POST', `${base()}/voci`, { tipo: 'glicemie', ...body });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const refused = async (body: object, message: string) => {
    const res = await req('POST', `${base()}/voci`, { tipo: 'glicemie', ...body });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json<{ errore: string }>().errore).toBe(message);
  };
  const groups = async () => {
    const res = await req('GET', `${base()}/voci?tipo=glicemie`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ voci: { id: string; data: string; dettaglio: Group }[] }>().voci;
  };
  const value = (giorno: string, momento: string, valore: string, extra: object = {}) => ({
    giorno,
    momento,
    valore,
    unita: 'mg/dL',
    ...extra,
  });
  const file = (nome: string, bytes: Uint8Array | string, cookie = doctor) =>
    req(
      'POST',
      `${base()}/glicemie/file`,
      { nome, contenuto: Buffer.from(bytes).toString('base64') },
      cookie,
    );

  it('un gruppo dal diario: i valori in ordine, con il numero letto, senza giudizi', async () => {
    const id = await write({
      data: day(-1),
      fonte: 'diario',
      valori: [
        value(day(-2), 'dopo_pranzo', '148'),
        value(day(-3), 'prima_colazione', '6,2', { unita: 'mmol/L' }),
        value(day(-2), 'prima_colazione', '096', { ora: '07:30' }),
        value(day(-2), 'prima_colazione', '41'),
      ],
      note: 'Il paziente porta il diario',
    });
    const g = (await groups()).find((v) => v.id === id)!;
    expect(g.dettaglio).toEqual({
      fonte: 'diario',
      glucometro: null,
      valori: [
        { giorno: day(-3), ora: null, momento: 'prima_colazione', valore: '6.2', unita: 'mmol/L' },
        { giorno: day(-2), ora: '07:30', momento: 'prima_colazione', valore: '96', unita: 'mg/dL' },
        { giorno: day(-2), ora: null, momento: 'prima_colazione', valore: '41', unita: 'mg/dL' },
        { giorno: day(-2), ora: null, momento: 'dopo_pranzo', valore: '148', unita: 'mg/dL' },
      ],
    });
    // Nel database i momenti con il loro codice, e niente altro che i valori.
    const [row] = await t.db
      .select()
      .from(glucoseDiaryDetail)
      .where(eq(glucoseDiaryDetail.entryId, id));
    expect(row!.source).toBe('diary');
    expect(row!.readings[0]).toEqual({
      on: day(-3),
      at: null,
      moment: 'before_breakfast',
      value: '6.2',
      unit: 'mmol/L',
    });
  });

  it('nel database i valori sono un elenco da 1 a 1000, anche fuori dal servizio', async () => {
    const id = await write({
      data: day(-1),
      fonte: 'diario',
      valori: [value(day(-2), 'notte', '99')],
    });
    const set = (readings: SQL) =>
      t.db.execute(
        sql`update glucose_diary_detail set readings = ${readings} where entry_id = ${id}`,
      );
    const rejected = async (readings: SQL) => {
      try {
        await set(readings);
      } catch (err) {
        const e = err as { message: string; cause?: { message: string } };
        expect(e.cause?.message ?? e.message).toMatch(/glucose_diary_detail_readings/);
        return;
      }
      throw new Error('Il vincolo doveva rifiutare i valori');
    };
    await rejected(sql`'[]'::jsonb`);
    await rejected(sql`'{"on": "2026-01-01"}'::jsonb`);
    await rejected(
      sql`(select jsonb_agg(jsonb_build_object('on', '2026-01-01')) from generate_series(1, 1001))`,
    );
  });

  it('controlli di forma: almeno un valore, i giorni, la forma del valore, nessuna riga ripetuta', async () => {
    await refused(
      { data: day(-1), fonte: 'diario', valori: [] },
      'Glicemie: serve almeno un valore',
    );
    const d0 = day(0).split('-').reverse().join('/');
    await refused(
      { data: day(-1), fonte: 'diario', valori: [value(day(0), 'notte', '120')] },
      `Glicemie: il valore del ${d0}, notte viene dopo la data della voce`,
    );
    await refused(
      { data: day(-1), fonte: 'glucometro', valori: [value(day(-1), 'notte', '1200')] },
      `Glicemia in mg/dL: un numero intero positivo, al più tre cifre (il valore del ${day(-1).split('-').reverse().join('/')}, notte)`,
    );
    await refused(
      {
        data: day(-1),
        fonte: 'diario',
        valori: [value(day(-1), 'notte', '120'), value(day(-1), 'notte', '120')],
      },
      `Glicemie: il valore del ${day(-1).split('-').reverse().join('/')}, notte, 120 mg/dL, è ripetuto`,
    );
    const many = Array.from({ length: 1001 }, (_, i) =>
      value(day(-1 - (i % 300)), 'non_indicato', '100', {
        ora: `${String(Math.floor(i / 300)).padStart(2, '0')}:00`,
      }),
    );
    await refused(
      { data: day(-1), fonte: 'file', valori: many },
      'Glicemie: al più 1000 valori per voce',
    );
    // La segreteria non scrive le voci della cartella, né legge il file del glucometro.
    const bySecretary = await req(
      'POST',
      `${base()}/voci`,
      { tipo: 'glicemie', data: day(-1), fonte: 'diario', valori: [value(day(-1), 'notte', '1')] },
      secretary,
    );
    expect(bySecretary.statusCode).toBe(403);
    expect(
      (await file('glicemie.csv', 'Data;Valore\n01/12/2026;112\n', secretary)).statusCode,
    ).toBe(403);
  });

  it('il file del glucometro in CSV: le righe come sono, con il loro numero; nel registro degli accessi', async () => {
    const d = (o: number) => day(o).split('-').reverse().join('/');
    const csv = [
      'Glucometro di prova;Esportazione;',
      '',
      'Data;Ora;Glicemia (mg/dL);Note',
      `${d(-3)};07:30;112;`,
      `${d(-3)};13:15;148 mg/dL;dopo pranzo`,
      `${d(-2)};07:20;HI;`,
      `${d(-2)};22:05;131;`,
    ].join('\r\n');
    const res = await file('glucometro.csv', csv);
    expect(res.statusCode, res.body).toBe(200);
    const read = res.json<{ fogli: { nome: string; righe: string[][]; numeri: number[] }[] }>();
    expect(read.fogli).toHaveLength(1);
    const [sheet] = read.fogli;
    expect(sheet!.righe.at(-1)).toEqual([d(-2), '22:05', '131', '']);
    expect(sheet!.numeri.at(-1)).toBe(7);
    // Come nella pagina: le colonne proposte, poi i valori, che entrano con la voce.
    const guess = guessGlucoseColumns(sheet!.righe);
    expect(guess).toEqual({ day: 0, time: 1, value: 2 });
    const r = glucoseFromTable(
      sheet!.righe,
      {
        dayColumn: guess.day!,
        timeColumn: guess.time,
        valueColumn: guess.value!,
        dayFormat: guessGlucoseDayFormat(sheet!.righe, guess.day!),
        unit: 'mg/dL',
      },
      sheet!.numeri,
    );
    expect(r.readings.map((x) => `${x.on} ${x.at} ${x.value}`)).toEqual([
      `${day(-3)} 07:30 112`,
      `${day(-3)} 13:15 148`,
      `${day(-2)} 22:05 131`,
    ]);
    const id = await write({
      data: day(0),
      fonte: 'file',
      glucometro: 'Glucometro di prova',
      valori: r.readings.map((x) => ({
        giorno: x.on,
        ora: x.at,
        momento: x.moment,
        valore: x.value,
        unita: x.unit,
      })),
    });
    expect((await groups()).find((v) => v.id === id)!.dettaglio.valori).toHaveLength(3);
    const logged = await t.db
      .select({ id: accessLog.id })
      .from(accessLog)
      .where(
        and(eq(accessLog.patientId, s.richPatient), eq(accessLog.action, 'lettura_file_glicemie')),
      );
    expect(logged.length).toBeGreaterThan(0);
  });

  it('il file in XLSX: la data con l’ora e l’orario come hh:mm', async () => {
    const serial = (iso: string) =>
      (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000;
    const bytes = buildXlsx([
      {
        name: 'Glicemie',
        rows: [
          ['Data e ora', 'Valore', 'Data', 'Ora', 'Data ISO'],
          // Le celle di tipo «d» (data ISO 8601), che scrivono alcuni programmi: l'ora resta,
          // la mezzanotte no.
          [
            { date: serial(day(-3)) + 0.3125 },
            112,
            { date: serial(day(-3)) },
            { time: 0.3125 },
            { raw: `<c r="E2" t="d"><v>${day(-3)}T07:30:00</v></c>` },
          ],
          [
            { date: serial(day(-2)) + 0.9 },
            6.4,
            { date: serial(day(-2)) },
            { time: 0.75 },
            { raw: `<c r="E3" t="d"><v>${day(-2)}T00:00:00</v></c>` },
          ],
        ],
      },
    ]);
    const res = await file('glucometro.xlsx', bytes);
    expect(res.statusCode, res.body).toBe(200);
    const [sheet] = res.json<{ fogli: { righe: string[][] }[] }>().fogli;
    expect(sheet!.righe.slice(1)).toEqual([
      [`${day(-3)} 07:30`, '112', day(-3), '07:30', `${day(-3)} 07:30`],
      [`${day(-2)} 21:36`, '6.4', day(-2), '18:00', day(-2)],
    ]);
    expect(guessGlucoseColumns(sheet!.righe)).toEqual({ day: 0, time: 'giorno', value: 1 });
  });

  it('un file che non è un CSV né un XLSX non si legge, con il motivo', async () => {
    const pdf = await file('referto.pdf', '%PDF-1.4\n%prova\n');
    expect(pdf.statusCode).toBe(400);
    expect(pdf.json<{ errore: string }>().errore).toBe(
      'Il file del glucometro si legge in CSV o in XLSX: dal programma del glucometro si esportano i valori in uno di questi formati.',
    );
    const json = await file('glicemie.json', '{"valori": [112, 131]}');
    expect(json.statusCode).toBe(400);
    expect(json.json<{ errore: string }>().errore).toMatch(
      /^Il file del glucometro si legge in CSV/,
    );
    const empty = await file('vuoto.csv', '');
    expect(empty.statusCode).toBe(400);
  });

  it('cartella stampata: da dove vengono, il glucometro e i valori in una riga', async () => {
    const res = await req('GET', `${base()}/cartella-stampata?formato=testo`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.body).toContain('Glicemie del paziente');
    const d = (o: number) => day(o).split('-').reverse().join('/');
    expect(res.body).toContain(
      `Valori: ${d(-3)} prima di colazione 6,2 mmol/L; ${d(-2)} 07:30 prima di colazione 96 mg/dL; ${d(-2)} prima di colazione 41 mg/dL; ${d(-2)} dopo pranzo 148 mg/dL`,
    );
    expect(res.body).toContain('Glucometro: Glucometro di prova');
  });

  it('esportazione e reimportazione: gli stessi gruppi con gli stessi valori', async () => {
    const exported = await req('GET', '/api/esportazione');
    expect(exported.statusCode).toBe(200);
    const [source] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    const rows = (patientId: string) =>
      t.db
        .select({ d: glucoseDiaryDetail, on: clinicalEntry.occurredOn })
        .from(glucoseDiaryDetail)
        .innerJoin(clinicalEntry, eq(clinicalEntry.id, glucoseDiaryDetail.entryId))
        .where(and(eq(clinicalEntry.patientId, patientId), eq(clinicalEntry.status, 'active')));
    const shape = (r: Awaited<ReturnType<typeof rows>>[number]) => ({
      on: r.on,
      source: r.d.source,
      device: r.d.device,
      readings: r.d.readings,
    });
    // In ordine anche per i valori: due gruppi possono avere lo stesso giorno e la stessa fonte.
    const key = (m: ReturnType<typeof shape>) => `${m.on}${m.source}${JSON.stringify(m.readings)}`;
    const sort = (x: ReturnType<typeof shape>[]) => x.sort((m, n) => key(m).localeCompare(key(n)));
    const before = sort((await rows(s.richPatient)).map(shape));
    expect(before.length).toBeGreaterThanOrEqual(2);

    const target = await createScenario(t.db);
    try {
      const cookie = await login(target, 'titolare');
      const up = await target.app.inject({
        method: 'POST',
        url: '/api/importazioni',
        headers: { cookie },
        payload: {
          nome: 'esportazione.json',
          contenuto: Buffer.from(exported.body).toString('base64'),
        },
      });
      expect(up.statusCode, up.body).toBe(201);
      const a = up.json<{ id: string; mappaturaProposta: unknown }>();
      for (const step of ['prova', 'importa']) {
        const res = await target.app.inject({
          method: 'POST',
          url: `/api/importazioni/${a.id}/${step}`,
          headers: { cookie },
          payload: { mappatura: a.mappaturaProposta },
        });
        expect(res.statusCode, res.body).toBe(200);
      }
      const [p] = await t.db
        .select({ id: patient.id })
        .from(patient)
        .where(
          and(eq(patient.studioId, target.studioId), eq(patient.fiscalCode, source!.fiscalCode)),
        );
      expect(sort((await rows(p!.id)).map(shape))).toEqual(before);
    } finally {
      await target.app.close();
    }
  });
});
