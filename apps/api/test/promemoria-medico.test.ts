import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Actor } from '../src/auth/service';
import { doctorReminders } from '../src/clinical/doctor-reminders';
import { accessLog, archive, therapy } from '../src/db/schema';
import { studioDayFrom } from './helpers/dates';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Reminder {
  voceId: string | null;
  terapiaId: string | null;
  pazienteId: string;
  data: string;
  titolo: string;
  puoSegnare: boolean;
}

interface List {
  oggi: string;
  fino: string | null;
  promemoria: Reminder[];
  completoFinoA: string | null;
}

/**
 * L'elenco di tutti i promemoria del medico, anche futuri, e lo spostamento della data senza aprire
 * la voce o la scheda della terapia (D314 «Non fatto», D391). Il programma non propone controlli
 * (D294): mostra le date scritte dal medico.
 */
describe('promemoria del medico: elenco e spostamento della data (D391)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let colleague: string;
  let normal: string;
  let reservedTherapy: string;
  const ids: string[] = [];
  const day = (offset: number) => studioDayFrom(s.clock.now(), offset);
  const req = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT',
    url: string,
    cookie: string,
    payload?: object,
  ) => s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const list = async (cookie: string, query = '') => {
    const res = await req('GET', `/api/promemoria${query}`, cookie);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<List>();
  };
  const keyOf = (r: Reminder) => r.voceId ?? r.terapiaId!;
  const mine = (v: List) => v.promemoria.map(keyOf).filter((k) => ids.includes(k));
  const entry = async (body: object, patient = s.richPatient, cookie = doctor) => {
    const res = await req('POST', `/api/pazienti/${patient}/voci`, cookie, body);
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json<{ id: string }>().id;
    ids.push(id);
    return id;
  };
  const move = (therapyId: string, payload: object, cookie = doctor) =>
    req('POST', `/api/pazienti/${s.richPatient}/terapie/${therapyId}/promemoria`, cookie, payload);

  let past: string;
  let future: string;
  let farFuture: string;
  let reservedEntry: string;
  let done: string;
  let others: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    colleague = await login(s, 'collega');
    const therapies = await t.db.select().from(therapy).where(eq(therapy.patientId, s.richPatient));
    normal = therapies.find((x) => !x.reserved)!.id;
    reservedTherapy = therapies.find((x) => x.reserved)!.id;
    ids.push(normal, reservedTherapy);
    await t.db
      .update(therapy)
      .set({ reminderOn: day(10) })
      .where(eq(therapy.id, normal));
    await t.db
      .update(therapy)
      .set({ reminderOn: day(3) })
      .where(eq(therapy.id, reservedTherapy));
    past = await entry({
      tipo: 'misura',
      data: day(-30),
      parametro: 'peso',
      valore: '80',
      promemoria: day(-2),
    });
    future = await entry({
      tipo: 'diario',
      data: day(-1),
      contatto: 'studio',
      testo: 'Visita di prova.',
      promemoria: day(20),
    });
    farFuture = await entry({
      tipo: 'diario',
      data: day(-1),
      contatto: 'telefono',
      testo: 'Telefonata di prova.',
      promemoria: day(400),
    });
    reservedEntry = await entry({
      tipo: 'diario',
      data: day(-2),
      contatto: 'telefono',
      testo: 'Nota riservata di prova.',
      riservata: true,
      promemoria: day(1),
    });
    done = await entry({
      tipo: 'misura',
      data: day(-4),
      parametro: 'peso',
      valore: '81',
      promemoria: day(2),
    });
    const res = await req('PATCH', `/api/pazienti/${s.richPatient}/voci/${done}`, doctor, {
      promemoriaFatto: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    others = await entry(
      { tipo: 'misura', data: day(-2), parametro: 'peso', valore: '70', promemoria: day(30) },
      s.patients.collega[0],
      colleague,
    );
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('tutti quelli da fare, anche futuri e anche sulle terapie, dal più vecchio; non i fatti', async () => {
    const v = await list(doctor);
    expect(v.oggi).toBe(day(0));
    expect(v.completoFinoA).toBeNull();
    expect(mine(v)).toEqual([past, reservedEntry, reservedTherapy, normal, future, farFuture]);
    expect(v.promemoria.find((r) => r.terapiaId === normal)).toMatchObject({
      voceId: null,
      pazienteId: s.richPatient,
      data: day(10),
      titolo: 'Farmaco di prova 5 mg',
      puoSegnare: true,
    });
    // Oggi resta com'era: fino al giorno.
    const today = (await req('GET', '/api/oggi', doctor)).json<{ scadenzario: Reminder[] }>();
    expect(today.scadenzario.map(keyOf).filter((k) => ids.includes(k))).toEqual([past]);
  });

  it('«fino» ferma l’elenco a un giorno; una data sbagliata o un parametro in più è un errore', async () => {
    const v = await list(doctor, `?fino=${day(10)}`);
    expect(v.fino).toBe(day(10));
    expect(mine(v)).toEqual([past, reservedEntry, reservedTherapy, normal]);
    for (const q of ['?fino=2026-02-30', '?fino=domani', `?fino=${day(1)}&archivio=x`])
      expect((await req('GET', `/api/promemoria${q}`, doctor)).statusCode, q).toBe(400);
  });

  it('ognuno vede gli archivi che legge; la segreteria solo se legge il diario, senza le riservate', async () => {
    expect(mine(await list(colleague))).toEqual([others]);
    const refused = await req('GET', '/api/promemoria', secretary);
    expect(refused.statusCode).toBe(403);
    await t.db
      .update(archive)
      .set({ secretaryCanReadDiary: true })
      .where(eq(archive.id, s.archives.titolare));
    try {
      const v = await list(secretary);
      expect(mine(v)).toEqual([past, normal, future, farFuture]);
      expect(v.promemoria.filter((r) => r.voceId).every((r) => !r.puoSegnare)).toBe(true);
    } finally {
      await t.db
        .update(archive)
        .set({ secretaryCanReadDiary: false })
        .where(eq(archive.id, s.archives.titolare));
    }
  });

  it('una riga del registro per ogni paziente dell’elenco', async () => {
    // Un promemoria anche di un secondo paziente: una riga per ognuno, non una sola.
    const second = s.patients.titolare.find((p) => p !== s.richPatient)!;
    const created = await req('POST', `/api/pazienti/${second}/voci`, doctor, {
      tipo: 'misura',
      data: day(-1),
      parametro: 'peso',
      valore: '75',
      promemoria: day(5),
    });
    expect(created.statusCode, created.body).toBe(201);
    const logged = async () =>
      t.db.select().from(accessLog).where(eq(accessLog.action, 'elenco_promemoria'));
    const seen = new Set((await logged()).map((r) => r.id));
    await list(doctor, `?fino=${day(30)}`);
    const rows = (await logged()).filter((r) => !seen.has(r.id));
    expect(rows.map((r) => r.patientId).sort()).toEqual([s.richPatient, second].sort());
    expect(rows[0]).toMatchObject({ outcome: 'consentito', details: { fino: day(30) } });
    // Fatto, perché non cambi gli elenchi delle prove che seguono.
    const id = created.json<{ id: string }>().id;
    const doneRes = await req('PATCH', `/api/pazienti/${second}/voci/${id}`, doctor, {
      promemoriaFatto: true,
    });
    expect(doneRes.statusCode, doneRes.body).toBe(200);
  });

  it('la data della terapia si sposta senza aprire la scheda; una data nuova riapre il promemoria', async () => {
    let res = await move(normal, { data: day(15) });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id: normal, promemoria: day(15) });
    res = await req(
      'POST',
      `/api/pazienti/${s.richPatient}/terapie/${normal}/promemoria-fatto`,
      doctor,
      {},
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(mine(await list(doctor))).not.toContain(normal);
    expect((await move(normal, { data: day(16) })).statusCode).toBe(200);
    const [row] = await t.db.select().from(therapy).where(eq(therapy.id, normal));
    expect(row).toMatchObject({ reminderOn: day(16), reminderDoneAt: null, reminderDoneBy: null });
    expect(mine(await list(doctor))).toContain(normal);
    // La stessa data su un promemoria aperto non cambia niente.
    expect((await move(normal, { data: day(16) })).statusCode).toBe(200);
  });

  it('la data della voce si sposta come nella voce; prima della voce no', async () => {
    let res = await req('PATCH', `/api/pazienti/${s.richPatient}/voci/${future}`, doctor, {
      promemoria: day(25),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await list(doctor)).promemoria.find((r) => r.voceId === future)!.data).toBe(day(25));
    res = await req('PATCH', `/api/pazienti/${s.richPatient}/voci/${future}`, doctor, {
      promemoria: day(-5),
    });
    expect(res.statusCode).toBe(400);
  });

  it('senza promemoria, con una data sbagliata o senza il permesso, la terapia non cambia', async () => {
    await t.db.update(therapy).set({ reminderOn: null }).where(eq(therapy.id, reservedTherapy));
    expect((await move(reservedTherapy, { data: day(1) })).statusCode).toBe(409);
    for (const bad of [{ data: '2026-02-30' }, { data: day(1), altro: 1 }, {}])
      expect((await move(normal, bad)).statusCode, JSON.stringify(bad)).toBe(400);
    expect((await move(normal, { data: day(1) }, colleague)).statusCode).toBe(403);
    const [row] = await t.db.select().from(therapy).where(eq(therapy.id, normal));
    expect(row!.reminderOn).toBe(day(16));
  });

  it('oltre il limite l’elenco si ferma al giorno del primo escluso, per tutti e due i tipi', async () => {
    const actor = {
      userId: s.users.titolare.id,
      studioId: s.studioId,
      roles: s.users.titolare.roles,
      workstation: null,
    } as unknown as Actor;
    const all = (await doctorReminders(t.db, actor))!;
    expect(all.cutFrom).toBeNull();
    const cut = (await doctorReminders(t.db, actor, { limit: 2 }))!;
    // Voci: past (-2), la riservata (1), future (25), farFuture (400): con 2 per tipo la prima
    // esclusa è future, dal giorno 25. Terapie: normal (16), sola, nel limite, ma dal giorno 25 in
    // poi l'elenco non è completo per nessun tipo.
    expect(cut.cutFrom).toBe(day(25));
    expect(cut.rows.map(keyOf).filter((k) => ids.includes(k))).toEqual([
      past,
      reservedEntry,
      normal,
    ]);
    expect(cut.rows.every((r) => r.data < day(25))).toBe(true);
    const tight = (await doctorReminders(t.db, actor, { limit: 1 }))!;
    // Con una per tipo la prima voce esclusa è la riservata, dal giorno 1: la terapia del giorno 16
    // è nel suo limite, ma viene dopo il taglio.
    expect(tight.cutFrom).toBe(day(1));
    expect(tight.rows.map(keyOf).filter((k) => ids.includes(k))).toEqual([past]);
  });
});
