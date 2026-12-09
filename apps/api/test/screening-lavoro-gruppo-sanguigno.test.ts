import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordedWork } from '../src/clinical/work';
import { archive } from '../src/db/schema';
import { studioDate } from '../src/prescriptions/rules-check';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Screening oncologici, lavoro ed esposizioni, gruppo sanguigno (D420): i controlli formali, la
 * lettura delle voci, la cronologia e il gruppo sanguigno nell'intestazione della cartella.
 * Pazienti e datori di lavoro inventati (regola 1).
 */
describe('screening oncologici, lavoro e gruppo sanguigno (D420)', () => {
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
    // Il titolare lascia leggere il riepilogo alla segreteria (D30): le voci riservate no.
    await t.db
      .update(archive)
      .set({ secretaryCanReadSummary: true })
      .where(eq(archive.id, s.archives.titolare));
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (cookie: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const voci = () => `/api/pazienti/${s.richPatient}/voci`;
  const entry = async (body: object) => {
    const res = await req(doctor, 'POST', voci(), { data: day(0), ...body });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const refused = async (body: object, message: RegExp) => {
    const res = await req(doctor, 'POST', voci(), { data: day(0), ...body });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json<{ errore: string }>().errore).toMatch(message);
  };
  const malformed = async (body: object) => {
    const res = await req(doctor, 'POST', voci(), { data: day(0), ...body });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json<{ errore: string }>().errore).toBe('Dati non validi');
  };
  const bloodGroup = async (cookie: string) => {
    const res = await req(cookie, 'GET', `/api/pazienti/${s.richPatient}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ riepilogo: { gruppoSanguigno: { valore: string; data: string } | null } }>()
      .riepilogo.gruppoSanguigno;
  };

  it('i controlli formali dello screening e del lavoro', async () => {
    await refused(
      { tipo: 'screening', programma: 'mammella', test: 'pap_test' },
      /Pap test: non è un test dello screening scelto \(cancro della mammella\)/,
    );
    await refused(
      { tipo: 'screening', programma: 'colon_retto', test: 'approfondimento' },
      /Approfondimento: manca il nome dell’esame/,
    );
    await malformed({ tipo: 'screening', programma: 'prostata', test: 'mammografia' });
    await malformed({
      tipo: 'screening',
      programma: 'mammella',
      test: 'mammografia',
      esito: 'dubbio',
    });
    await refused(
      { tipo: 'lavoro', datore: 'Datore di prova', assicurato: 'altro' },
      /Lavoro: con «Altro» si scrive che tipo di assicurato/,
    );
    await refused(
      {
        tipo: 'lavoro',
        datore: 'Datore di prova',
        assicurato: 'dipendente',
        dal: day(-10),
        al: day(-20),
      },
      /Lavoro: la fine viene prima dell’inizio/,
    );
    await refused(
      { tipo: 'lavoro', datore: 'Datore di prova', assicurato: 'dipendente', dal: day(5) },
      /Lavoro: l’inizio è nel futuro/,
    );
    // I campi del certificato dell'INAIL hanno le sue misure e le sue forme.
    await malformed({ tipo: 'lavoro', datore: 'D'.repeat(71), assicurato: 'dipendente' });
    await malformed({ tipo: 'lavoro', datore: 'Datore', assicurato: 'dipendente', cap: '1012' });
    await malformed({ tipo: 'lavoro', datore: 'Datore', assicurato: 'dipendente', comune: '1272' });
    await malformed({
      tipo: 'lavoro',
      datore: 'Datore',
      assicurato: 'dipendente',
      civico: '123456',
    });
    await malformed({
      tipo: 'lavoro',
      datore: 'Datore',
      assicurato: 'dipendente',
      settore: 'pesca',
    });
  });

  it('le voci si leggono con i loro campi, e la cronologia le dice in una riga', async () => {
    const screening = await entry({
      tipo: 'screening',
      data: day(-30),
      programma: 'colon_retto',
      test: 'approfondimento',
      nomeTest: 'Colonscopia di prova',
      esito: 'negativo',
    });
    const work = await entry({
      tipo: 'lavoro',
      datore: 'Officina di prova S.r.l.',
      dal: '2005-04-01',
      assicurato: 'dipendente',
      via: 'Via di Prova',
      civico: '3/B',
      cap: '00000',
      comune: '000000',
      settore: 'industria',
      sottosettore: 'Sottosettore di prova',
      mansione: 'Tornitore',
      esposizioni: 'Oli minerali di prova',
    });
    const list = async (tipo: string) => {
      const res = await req(doctor, 'GET', `${voci()}?tipo=${tipo}`);
      expect(res.statusCode, res.body).toBe(200);
      return res.json<{ voci: { id: string; dettaglio: Record<string, unknown> }[] }>().voci;
    };
    expect((await list('screening')).find((v) => v.id === screening)?.dettaglio).toEqual({
      programma: 'colon_retto',
      test: 'approfondimento',
      nomeTest: 'Colonscopia di prova',
      esito: 'negativo',
    });
    expect((await list('lavoro')).find((v) => v.id === work)?.dettaglio).toEqual({
      datore: 'Officina di prova S.r.l.',
      dal: '2005-04-01',
      al: null,
      assicurato: 'dipendente',
      assicuratoAltro: null,
      via: 'Via di Prova',
      civico: '3/B',
      cap: '00000',
      comune: '000000',
      settore: 'industria',
      sottosettore: 'Sottosettore di prova',
      mansione: 'Tornitore',
      esposizioni: 'Oli minerali di prova',
    });
    const res = await req(doctor, 'GET', `/api/pazienti/${s.richPatient}/cronologia`);
    expect(res.statusCode, res.body).toBe(200);
    const rows = res.json<{ cronologia: { id: string; titolo: string; testo: string | null }[] }>()
      .cronologia;
    expect(rows.find((r) => r.id === screening)).toMatchObject({
      titolo: 'Screening: Approfondimento (secondo livello), Colonscopia di prova',
      testo: 'Cancro del colon-retto · Negativo',
    });
    expect(rows.find((r) => r.id === work)).toMatchObject({
      titolo: 'Lavoro: Officina di prova S.r.l., Tornitore',
      testo: 'Esposizioni: Oli minerali di prova',
    });
  });

  it('le attività per i certificati: prima quella in corso, poi per fine; le riservate solo a chi le legge', async () => {
    const reserved = await entry({
      tipo: 'lavoro',
      datore: 'Datore riservato di prova',
      dal: '2019-01-01',
      al: '2020-06-30',
      assicurato: 'autonomo',
      riservata: true,
    });
    await entry({
      tipo: 'lavoro',
      datore: 'Datore concluso di prova',
      dal: '1995-01-01',
      al: '2004-12-31',
      assicurato: 'dipendente',
    });
    const names = async (reservedAllowed: boolean) =>
      (await recordedWork(t.db, s.richPatient, reservedAllowed)).map((w) => w.employer);
    // L'attività in corso della prova di prima, poi le concluse dalla più recente.
    expect(await names(true)).toEqual([
      'Officina di prova S.r.l.',
      'Datore riservato di prova',
      'Datore concluso di prova',
    ]);
    expect(await names(false)).toEqual(['Officina di prova S.r.l.', 'Datore concluso di prova']);
    // Annullata, non si propone più.
    const annul = await req(doctor, 'POST', `${voci()}/${reserved}/annulla`, {
      motivo: 'Scritta nella cartella sbagliata (prova)',
    });
    expect(annul.statusCode, annul.body).toBeLessThan(300);
    expect(await names(true)).toEqual(['Officina di prova S.r.l.', 'Datore concluso di prova']);
  });

  it('il gruppo sanguigno: l’ultimo nell’intestazione, il riservato solo a chi lo può leggere', async () => {
    const group = (valore: string, data: string, extra: object = {}) =>
      entry({
        tipo: 'esame_laboratorio',
        data,
        esame: 'Gruppo sanguigno ABO e Rh (D)',
        valore,
        codiceLoinc: '882-1',
        ...extra,
      });
    expect(await bloodGroup(doctor)).toBeNull();
    await group('A Rh (D) positivo', day(-400));
    expect(await bloodGroup(doctor)).toEqual({ valore: 'A Rh (D) positivo', data: day(-400) });
    // Un altro esame qualsiasi non conta; uno più recente prende il posto del primo.
    await entry({
      tipo: 'esame_laboratorio',
      esame: 'Glicemia',
      valore: '90',
      codiceLoinc: '2345-7',
    });
    const newer = await group('A Rh (D) negativo', day(-10));
    expect(await bloodGroup(doctor)).toEqual({ valore: 'A Rh (D) negativo', data: day(-10) });
    // Il più recente annullato: torna il precedente.
    const annul = await req(doctor, 'POST', `${voci()}/${newer}/annulla`, {
      motivo: 'Scritto nella cartella sbagliata (prova)',
    });
    expect(annul.statusCode, annul.body).toBeLessThan(300);
    expect(await bloodGroup(doctor)).toEqual({ valore: 'A Rh (D) positivo', data: day(-400) });
    // Riservato: il medico lo vede, la segreteria vede quello non riservato.
    await group('O Rh (D) positivo', day(-1), { riservata: true });
    expect(await bloodGroup(doctor)).toMatchObject({ valore: 'O Rh (D) positivo' });
    expect(await bloodGroup(secretary)).toEqual({ valore: 'A Rh (D) positivo', data: day(-400) });
  });
});
