import { and, desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, studioMeasureSetting } from '../src/db/schema';
import { composePss } from '../src/fse/compose';
import { entryHandlers } from '../src/import/destinations';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';
import { studioDayFrom } from './helpers/dates';

interface Setting {
  chiave: string;
  nome: string;
  unitaPrincipale: string;
  unita: string;
  unitaPossibili: string[];
  minimo: number | null;
  massimo: number | null;
  massimoFisico: number | null;
}

/** Tutti i parametri come li manda la pagina: quelli dati cambiano, gli altri restano. */
const body = (all: Setting[], changes: Record<string, Partial<Setting>>) => ({
  parametri: all.map((p) => ({
    chiave: p.chiave,
    unita: changes[p.chiave]?.unita ?? p.unita,
    minimo:
      changes[p.chiave] && 'minimo' in changes[p.chiave]! ? changes[p.chiave]!.minimo : p.minimo,
    massimo:
      changes[p.chiave] && 'massimo' in changes[p.chiave]! ? changes[p.chiave]!.massimo : p.massimo,
  })),
});

describe('parametri dello studio: polso e respiro, unità e limiti (D312)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let admin: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    admin = await login(s, 'amministratore');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const day = (offset: number) => studioDayFrom(s.clock.now(), offset);
  const req = (method: 'GET' | 'POST' | 'PUT', url: string, cookie: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const settings = async (cookie = doctor) => {
    const res = await req('GET', '/api/studio/parametri', cookie);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ parametri: Setting[]; puoModificare: boolean }>();
  };
  const measures = `/api/pazienti/${'PAZIENTE'}/parametri`;
  const url = () => measures.replace('PAZIENTE', s.richPatient);

  it('per difetto l’unità principale e nessun limite; li leggono tutti, li cambiano medici e amministratore', async () => {
    const mine = await settings();
    expect(mine.puoModificare).toBe(true);
    expect(mine.parametri.map((p) => p.chiave)).toEqual([
      'pressione_sistolica',
      'pressione_diastolica',
      'frequenza_cardiaca',
      'frequenza_respiratoria',
      'peso',
      'altezza',
      'bmi',
      'circonferenza_vita',
      'glicemia',
      'saturazione',
    ]);
    const peso = mine.parametri.find((p) => p.chiave === 'peso')!;
    expect(peso).toMatchObject({
      unitaPrincipale: 'kg',
      unita: 'kg',
      unitaPossibili: ['kg', 'g'],
      minimo: null,
      massimo: null,
    });
    expect(mine.parametri.find((p) => p.chiave === 'saturazione')!.massimoFisico).toBe(100);
    expect((await settings(secretary)).puoModificare).toBe(false);
    expect((await settings(admin)).puoModificare).toBe(true);
    // La segreteria non li cambia, e il tentativo resta nel registro.
    const denied = await req(
      'PUT',
      '/api/studio/parametri',
      secretary,
      body(mine.parametri, { peso: { massimo: 400 } }),
    );
    expect(denied.statusCode).toBe(403);
  });

  it('unità fuori elenco e limiti sbagliati si rifiutano, con il motivo', async () => {
    const all = (await settings()).parametri;
    const bad = async (changes: Record<string, Partial<Setting>>) => {
      const res = await req('PUT', '/api/studio/parametri', doctor, body(all, changes));
      expect(res.statusCode, res.body).toBe(400);
      return res.json().errore as string;
    };
    expect(await bad({ peso: { unita: 'lb' } })).toContain(
      'Peso: l’unità lb non è fra quelle del parametro (kg, g)',
    );
    expect(await bad({ peso: { minimo: 400, massimo: 3 } })).toContain(
      'Peso: il minimo dev’essere minore del massimo',
    );
    expect(await bad({ saturazione: { massimo: 101 } })).toContain(
      'Saturazione: il massimo non può superare 100 %',
    );
    expect(await bad({ altezza: { minimo: 0 } })).toContain('Altezza: il minimo dev’essere');
    // Niente scritto.
    const rows = await t.db.select().from(studioMeasureSetting);
    expect(rows).toEqual([]);
  });

  it('il medico sceglie grammi e limiti per il peso: valgono nel modulo, con il registro', async () => {
    const all = (await settings()).parametri;
    const saved = await req(
      'PUT',
      '/api/studio/parametri',
      doctor,
      body(all, { peso: { unita: 'g', minimo: 0.3, massimo: 400 } }),
    );
    expect(saved.statusCode, saved.body).toBe(200);
    const peso = (await settings()).parametri.find((p) => p.chiave === 'peso')!;
    expect(peso).toMatchObject({ unita: 'g', minimo: 0.3, massimo: 400 });
    // Nel registro di amministrazione: prima e dopo, solo il parametro cambiato.
    const [log] = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.action, 'amministrazione'),
          sql`${accessLog.details}->>'tipo' = 'parametri'`,
        ),
      )
      .orderBy(desc(accessLog.at))
      .limit(1);
    expect(log!.details).toMatchObject({
      area: 'elenchi',
      azione: 'modifica',
      parametri: [
        {
          parametro: 'Peso',
          prima: 'kg, minimo —, massimo —',
          dopo: 'g, minimo 0.3, massimo 400',
        },
      ],
    });

    // 500 kg è fuori dai limiti: la visita non si registra, e il messaggio non ripete il valore.
    const over = await req('POST', url(), doctor, {
      data: day(0),
      misure: [
        { parametro: 'frequenza_cardiaca', valore: '72' },
        { parametro: 'peso', valore: '500', unita: 'kg' },
      ],
    });
    expect(over.statusCode).toBe(400);
    expect(over.json().errore).toBe(
      'Peso: il valore è fuori dai limiti dello studio (da 0,3 a 400 kg): controlla che non sia un errore di battitura',
    );
    // 3450 g sono dentro i limiti in chili: si registra in grammi, con polso e respiro.
    const ok = await req('POST', url(), doctor, {
      data: day(0),
      misure: [
        { parametro: 'frequenza_cardiaca', valore: '72' },
        { parametro: 'frequenza_respiratoria', valore: '16' },
        { parametro: 'peso', valore: '3450', unita: 'g' },
      ],
    });
    expect(ok.statusCode, ok.body).toBe(201);
    // 299 g sono meno di 0,3 kg: fuori.
    const under = await req('POST', url(), doctor, {
      data: day(0),
      misure: [{ parametro: 'peso', valore: '299', unita: 'g' }],
    });
    expect(under.statusCode).toBe(400);
    // Un'unità che il parametro non ha si rifiuta.
    const lb = await req('POST', url(), doctor, {
      data: day(0),
      misure: [{ parametro: 'peso', valore: '150', unita: 'lb' }],
    });
    expect(lb.statusCode).toBe(400);
    expect(lb.json().errore).toContain('l’unità lb non è fra quelle del parametro');

    const series = (await req('GET', url(), doctor)).json().parametri as {
      parametro: string;
      unita: string;
      valori: { data: string; valore: string }[];
    }[];
    expect(series.find((x) => x.parametro === 'Peso' && x.unita === 'g')!.valori).toEqual([
      expect.objectContaining({ data: day(0), valore: '3450' }),
    ]);
    expect(series.find((x) => x.parametro === 'Frequenza cardiaca')!.unita).toBe('battiti/min');
    expect(series.find((x) => x.parametro === 'Frequenza respiratoria')!.unita).toBe('atti/min');
  });

  it('nel Profilo il peso in grammi va con il codice UCUM «g», senza conversioni', async () => {
    const c = await composePss(t.db, s.richPatient, day(0));
    const peso = c.sezioni.parametri.find((i) => /^Peso:/.test(i.etichetta))!;
    expect(peso).toMatchObject({ incluso: true, manca: [] });
    expect(peso.etichetta).toMatch(/^Peso: 3450 g /);
    expect(peso.dati).toMatchObject({ loinc: '29463-7', value: '3450', unit: 'g' });
    // Polso e respiro non sono fra i parametri del Profilo (DM 27/6/2025, allegato 1: peso, altezza,
    // BMI, pressione; docs/fse.md): restano in cartella.
    expect(c.sezioni.parametri.some((i) => /^Frequenza/.test(i.etichetta))).toBe(false);
  });

  it('i limiti valgono anche per la voce singola', async () => {
    const res = await req('POST', `/api/pazienti/${s.richPatient}/voci`, doctor, {
      tipo: 'misura',
      data: day(0),
      parametro: 'peso',
      valore: '0,2',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errore).toContain('fuori dai limiti dello studio');
  });

  it('i limiti valgono anche nell’importazione, senza valori del file nel messaggio', () => {
    const handlers = entryHandlers(undefined, { peso: { min: 0.3, max: 400 } });
    const today = day(0);
    const over = handlers.parametri.prepare(
      { data: today, parametro: 'peso', valore: 720, unita: null },
      today,
    );
    expect(over).toEqual({
      ok: false,
      errors: [
        'Peso: il valore è fuori dai limiti dello studio (da 0,3 a 400 kg): controlla che non sia un errore di battitura',
      ],
    });
    // In grammi, con l'unità del file.
    const grams = handlers.parametri.prepare(
      { data: today, parametro: 'peso', valore: 3450, unita: 'g' },
      today,
    );
    expect(grams).toMatchObject({ ok: true });
    // Una colonna per parametro: l'unità principale.
    const columns = handlers.parametri.prepare({ data: today, valore_peso: 72.5 }, today);
    expect(columns).toMatchObject({ ok: true });
    // L'unità senza parametro e valore non si capisce: la riga si ferma.
    const alone = handlers.parametri.prepare({ data: today, unita: 'g', valore_peso: 72 }, today);
    expect(alone).toEqual({
      ok: false,
      errors: ['«Unità» va insieme a «Parametro» e «Valore»'],
    });
    // Senza limiti dello studio, nessun controllo in più.
    expect(
      entryHandlers().parametri.prepare({ data: today, parametro: 'peso', valore: 720 }, today),
    ).toMatchObject({ ok: true });
  });

  it('tornare all’unità principale senza limiti toglie la riga: resta solo ciò che lo studio cambia', async () => {
    const all = (await settings()).parametri;
    const res = await req(
      'PUT',
      '/api/studio/parametri',
      admin,
      body(all, { peso: { unita: 'kg', minimo: null, massimo: null } }),
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(await t.db.select().from(studioMeasureSetting)).toEqual([]);
    // Senza cambiamenti non si scrive nulla nel registro.
    const count = async () =>
      (
        await t.db
          .select()
          .from(accessLog)
          .where(sql`${accessLog.details}->>'tipo' = 'parametri'`)
      ).length;
    const before = await count();
    const current = (await settings()).parametri;
    const again = await req('PUT', '/api/studio/parametri', admin, body(current, {}));
    expect(again.statusCode).toBe(200);
    expect(await count()).toBe(before);
  });
});
