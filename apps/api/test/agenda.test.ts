import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { studioInstant } from '../src/agenda/service';
import { accessLog, appointment, patientRequest } from '../src/db/schema';
import { middayOf, studioDayFrom } from './helpers/dates';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Appointment {
  id: string;
  inizio: string;
  fine: string;
  tipo: string;
  stato: string;
  note: string | null;
  motivoAnnullamento: string | null;
  paziente: { id: string; nome: string; cognome: string } | null;
  altroArchivio: boolean;
  prenotatoDa: string;
  cambiatoDa: string | null;
  richiestaId: string | null;
}

interface Day {
  giorno: string;
  oggi: string;
  medico: { id: string; nome: string } | null;
  medici: { id: string; nome: string }[];
  appuntamenti: Appointment[];
}

interface Request {
  id: string;
  paziente: { id: string };
  tipo: string;
  stato: string;
  esito: string | null;
  registrataDa: string | null;
  appuntamento: { id: string } | null;
}

describe('ora dello studio (D440)', () => {
  it('converte giorno e ora di Roma in un istante, anche nei giorni del cambio d’ora', () => {
    expect(studioInstant('2026-01-15', '09:30').toISOString()).toBe('2026-01-15T08:30:00.000Z');
    expect(studioInstant('2026-07-15', '09:30').toISOString()).toBe('2026-07-15T07:30:00.000Z');
    // Ultima domenica di marzo e di ottobre del 2026: l'ora cambia alle 2 e alle 3 di notte.
    expect(studioInstant('2026-03-29', '10:00').toISOString()).toBe('2026-03-29T08:00:00.000Z');
    expect(studioInstant('2026-10-25', '10:00').toISOString()).toBe('2026-10-25T09:00:00.000Z');
    expect(studioInstant('2026-03-29', '00:00').toISOString()).toBe('2026-03-28T23:00:00.000Z');
  });
});

describe('agenda dello studio e richieste dei pazienti (D440)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let colleague: string;
  let secretary: string;
  let substitute: string;
  let admin: string;
  let tomorrow: string;
  let yesterday: string;
  const req = (method: 'GET' | 'POST', url: string, cookie: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const dayOf = async (cookie: string, query: string) => {
    const res = await req('GET', `/api/agenda${query}`, cookie);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Day>();
  };
  const book = (cookie: string, body: object) => req('POST', '/api/agenda', cookie, body);
  const booked = async (cookie: string, body: object) => {
    const res = await book(cookie, body);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const logRows = async (patientId: string, action: string) =>
    t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.patientId, patientId), eq(accessLog.action, action)));

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: middayOf(new Date()) });
    doctor = await login(s, 'titolare');
    colleague = await login(s, 'collega');
    secretary = await login(s, 'segreteria');
    substitute = await login(s, 'sostituto');
    admin = await login(s, 'amministratore');
    tomorrow = studioDayFrom(s.clock.now(), 1);
    yesterday = studioDayFrom(s.clock.now(), -1);
  });
  afterAll(async () => {
    await t?.drop();
  });

  it('la segreteria prenota per il medico; il medico vede la sua giornata', async () => {
    const pid = s.patients.titolare[0]!;
    const id = await booked(secretary, {
      medicoId: s.users.titolare.id,
      pazienteId: pid,
      giorno: tomorrow,
      ora: '09:00',
      durata: 15,
      tipo: 'office',
      note: 'Controllo della pressione',
    });
    const mine = await dayOf(doctor, `?giorno=${tomorrow}`);
    expect(mine.medico?.id).toBe(s.users.titolare.id);
    expect(mine.medici.map((m) => m.id)).toEqual([s.users.titolare.id]);
    const a = mine.appuntamenti.find((x) => x.id === id)!;
    expect(a.paziente?.id).toBe(pid);
    expect(a.inizio).toBe(studioInstant(tomorrow, '09:00').toISOString());
    expect(a.fine).toBe(studioInstant(tomorrow, '09:15').toISOString());
    expect(a.prenotatoDa).toBe('Lucia Bassi');
    // La segreteria sceglie fra i medici dello studio: titolari e sostituto, non l'amministratore.
    const theirs = await dayOf(secretary, `?giorno=${tomorrow}&medico=${s.users.titolare.id}`);
    expect(theirs.medici.map((m) => m.id).sort()).toEqual(
      [s.users.titolare.id, s.users.collega.id, s.users.sostituto.id].sort(),
    );
    expect(theirs.appuntamenti.map((x) => x.id)).toContain(id);
    // Il medico non vede l'agenda dei colleghi e non ci prenota.
    expect((await req('GET', `/api/agenda?medico=${s.users.collega.id}`, doctor)).statusCode).toBe(
      403,
    );
    const other = await book(doctor, {
      medicoId: s.users.collega.id,
      pazienteId: pid,
      giorno: tomorrow,
      ora: '11:00',
      durata: 15,
      tipo: 'office',
    });
    expect(other.statusCode).toBe(403);
    // La prenotazione va nel registro del paziente; la lettura della giornata no (solo anagrafica).
    const rows = await logRows(pid, 'agenda_prenotazione');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.details).toMatchObject({ appuntamentoId: id, durata: 15, tipo: 'office' });
  });

  it('l’orario sovrapposto si prenota solo confermando', async () => {
    const body = {
      medicoId: s.users.titolare.id,
      pazienteId: s.patients.titolare[1]!,
      giorno: tomorrow,
      ora: '09:10',
      durata: 20,
      tipo: 'office',
    };
    const refused = await book(secretary, body);
    expect(refused.statusCode).toBe(409);
    const details = refused.json<{ dettagli: { sovrapposti: { inizio: string }[] } }>().dettagli;
    expect(details.sovrapposti.map((o) => o.inizio)).toEqual([
      studioInstant(tomorrow, '09:00').toISOString(),
    ]);
    // Il primo minuto dopo la fine non si sovrappone.
    await booked(secretary, { ...body, ora: '09:15', durata: 10 });
    await booked(secretary, { ...body, sovrapponi: true });
    // Un altro medico alla stessa ora: nessuna sovrapposizione.
    await booked(secretary, {
      ...body,
      medicoId: s.users.collega.id,
      pazienteId: s.patients.collega[0]!,
    });
  });

  it('un impegno senza paziente vuole la nota', async () => {
    const body = {
      medicoId: s.users.titolare.id,
      pazienteId: null,
      giorno: tomorrow,
      ora: '13:00',
      durata: 60,
      tipo: 'office',
    };
    expect((await book(doctor, body)).statusCode).toBe(400);
    const id = await booked(doctor, { ...body, note: 'Riunione dell’AFT' });
    const a = (await dayOf(doctor, `?giorno=${tomorrow}`)).appuntamenti.find((x) => x.id === id)!;
    expect(a.paziente).toBeNull();
    expect(a.note).toBe('Riunione dell’AFT');
    expect((await book(doctor, { ...body, ora: '15:00', durata: 25 })).statusCode).toBe(400);
  });

  it('il paziente di un archivio che il medico non gestisce: l’orario si vede, il nome no', async () => {
    const id = await booked(secretary, {
      medicoId: s.users.titolare.id,
      pazienteId: s.patients.collega[1]!,
      giorno: tomorrow,
      ora: '16:00',
      durata: 30,
      tipo: 'home',
      note: 'Visita a domicilio',
    });
    const a = (await dayOf(doctor, `?giorno=${tomorrow}`)).appuntamenti.find((x) => x.id === id)!;
    expect(a.altroArchivio).toBe(true);
    expect(a.paziente).toBeNull();
    expect(a.note).toBeNull();
    // Il medico non lo cambia; la segreteria sì.
    const move = { ora: '16:30' };
    expect((await req('POST', `/api/agenda/${id}/modifica`, doctor, move)).statusCode).toBe(403);
    expect((await req('POST', `/api/agenda/${id}/modifica`, secretary, move)).statusCode).toBe(200);
    // Il medico non prenota pazienti dell'archivio del collega.
    const refused = await book(doctor, {
      medicoId: s.users.titolare.id,
      pazienteId: s.patients.collega[1]!,
      giorno: tomorrow,
      ora: '18:00',
      durata: 15,
      tipo: 'office',
    });
    expect(refused.statusCode).toBe(403);
  });

  it('si sposta, anche a un altro medico, con il controllo delle sovrapposizioni', async () => {
    const pid = s.patients.titolare[2]!;
    const id = await booked(secretary, {
      medicoId: s.users.titolare.id,
      pazienteId: pid,
      giorno: tomorrow,
      ora: '10:00',
      durata: 15,
      tipo: 'office',
    });
    const onto = await req('POST', `/api/agenda/${id}/modifica`, secretary, { ora: '09:05' });
    expect(onto.statusCode).toBe(409);
    const moved = await req('POST', `/api/agenda/${id}/modifica`, secretary, {
      medicoId: s.users.sostituto.id,
      giorno: tomorrow,
      ora: '10:30',
      durata: 30,
      tipo: 'televisit',
    });
    expect(moved.statusCode, moved.body).toBe(200);
    const [row] = await t.db.select().from(appointment).where(eq(appointment.id, id));
    expect(row!.doctorUserId).toBe(s.users.sostituto.id);
    expect(row!.kind).toBe('televisit');
    expect(row!.endsAt.getTime() - row!.startsAt.getTime()).toBe(30 * 60_000);
    expect(row!.updatedBy).toBe(s.users.segreteria.id);
    // Il sostituto ha l'autorizzazione sull'archivio del titolare: vede il paziente.
    const theirs = await dayOf(substitute, `?giorno=${tomorrow}`);
    expect(theirs.appuntamenti.find((x) => x.id === id)?.paziente?.id).toBe(pid);
    expect(theirs.appuntamenti.find((x) => x.id === id)?.cambiatoDa).toBe('Lucia Bassi');
    expect((await logRows(pid, 'agenda_modifica'))[0]!.details).toMatchObject({
      appuntamentoId: id,
      dopo: { medicoId: s.users.sostituto.id, tipo: 'televisit' },
    });
    // Una durata fuori dall'elenco non passa.
    const odd = await req('POST', `/api/agenda/${id}/modifica`, secretary, { durata: 17 });
    expect(odd.statusCode).toBe(400);
  });

  it('annullato con il motivo, non si è presentato, fatto, e di nuovo prenotato', async () => {
    const pid = s.patients.titolare[3]!;
    const future = await booked(secretary, {
      medicoId: s.users.titolare.id,
      pazienteId: pid,
      giorno: tomorrow,
      ora: '12:00',
      durata: 15,
      tipo: 'office',
    });
    const state = (id: string, body: object, cookie = doctor) =>
      req('POST', `/api/agenda/${id}/stato`, cookie, body);
    expect((await state(future, { stato: 'done' })).statusCode).toBe(409);
    expect((await state(future, { stato: 'no_show', motivo: 'x' })).statusCode).toBe(400);
    expect(
      (await state(future, { stato: 'cancelled', motivo: 'Il paziente ha disdetto' })).statusCode,
    ).toBe(200);
    let [row] = await t.db.select().from(appointment).where(eq(appointment.id, future));
    expect(row!.status).toBe('cancelled');
    expect(row!.cancelReason).toBe('Il paziente ha disdetto');
    // Annullato non si sposta; liberato l'orario, un altro lo prende; riprenotare chiede conferma.
    expect(
      (await req('POST', `/api/agenda/${future}/modifica`, doctor, { ora: '12:30' })).statusCode,
    ).toBe(409);
    await booked(secretary, {
      medicoId: s.users.titolare.id,
      pazienteId: s.patients.titolare[4]!,
      giorno: tomorrow,
      ora: '12:00',
      durata: 15,
      tipo: 'office',
    });
    expect((await state(future, { stato: 'booked' })).statusCode).toBe(409);
    expect((await state(future, { stato: 'booked', sovrapponi: true })).statusCode).toBe(200);
    [row] = await t.db.select().from(appointment).where(eq(appointment.id, future));
    expect(row!.cancelReason).toBeNull();
    // Ieri: fatto o non si è presentato.
    const past = await booked(secretary, {
      medicoId: s.users.titolare.id,
      pazienteId: pid,
      giorno: yesterday,
      ora: '09:00',
      durata: 15,
      tipo: 'office',
    });
    expect((await state(past, { stato: 'done' })).statusCode).toBe(200);
    expect((await state(past, { stato: 'no_show' }, secretary)).statusCode).toBe(200);
    const states = (await logRows(pid, 'agenda_stato')).map((r) => r.details);
    expect(states).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          prima: 'booked',
          dopo: 'cancelled',
          motivo: 'Il paziente ha disdetto',
        }),
        expect.objectContaining({ prima: 'done', dopo: 'no_show' }),
      ]),
    );
  });

  it('l’agenda non è dell’amministratore', async () => {
    expect((await req('GET', '/api/agenda', admin)).statusCode).toBe(403);
    expect((await req('GET', '/api/richieste', admin)).statusCode).toBe(403);
    const random = '00000000-0000-4000-8000-000000000000';
    expect(
      (await req('POST', `/api/agenda/${random}/stato`, doctor, { stato: 'done' })).statusCode,
    ).toBe(404);
    expect(
      (await req('POST', '/api/agenda/non-un-id/stato', doctor, { stato: 'done' })).statusCode,
    ).toBe(400);
  });

  it('una richiesta di appuntamento si prenota dall’agenda e diventa fatta', async () => {
    const pid = s.patients.titolare[0]!;
    const created = await req('POST', '/api/richieste', secretary, {
      pazienteId: pid,
      tipo: 'appointment',
      testo: 'Chiede una visita per il rinnovo della patente',
    });
    expect(created.statusCode, created.body).toBe(201);
    const rid = created.json<{ id: string }>().id;
    const open = (await req('GET', '/api/richieste', doctor)).json<{ richieste: Request[] }>();
    expect(open.richieste.find((r) => r.id === rid)).toMatchObject({
      stato: 'open',
      registrataDa: 'Lucia Bassi',
      appuntamento: null,
    });
    // L'elenco mostra il testo: una riga del registro per paziente.
    expect(await logRows(pid, 'elenco_richieste')).toHaveLength(1);
    // Il collega non vede le richieste dei pazienti del titolare.
    const theirs = (await req('GET', '/api/richieste', colleague)).json<{ richieste: Request[] }>();
    expect(theirs.richieste.some((r) => r.id === rid)).toBe(false);
    // Con la richiesta di un altro paziente non si prenota.
    const wrong = await book(secretary, {
      medicoId: s.users.titolare.id,
      pazienteId: s.patients.titolare[1]!,
      giorno: tomorrow,
      ora: '17:00',
      durata: 15,
      tipo: 'office',
      richiestaId: rid,
    });
    expect(wrong.statusCode).toBe(404);
    const aid = await booked(secretary, {
      medicoId: s.users.titolare.id,
      pazienteId: pid,
      giorno: tomorrow,
      ora: '17:00',
      durata: 15,
      tipo: 'office',
      richiestaId: rid,
    });
    const [r] = await t.db.select().from(patientRequest).where(eq(patientRequest.id, rid));
    expect(r!.status).toBe('done');
    expect(r!.appointmentId).toBe(aid);
    expect(r!.handledBy).toBe(s.users.segreteria.id);
    expect(r!.outcome).toBe(`Prenotato il ${tomorrow.split('-').reverse().join('/')} alle 17:00`);
    const a = (await dayOf(doctor, `?giorno=${tomorrow}`)).appuntamenti.find((x) => x.id === aid)!;
    expect(a.richiestaId).toBe(rid);
    // Chiusa: non si prenota di nuovo e non si riapre dall'elenco.
    expect(
      (
        await book(secretary, {
          medicoId: s.users.titolare.id,
          pazienteId: pid,
          giorno: tomorrow,
          ora: '18:00',
          durata: 15,
          tipo: 'office',
          richiestaId: rid,
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await req('POST', `/api/richieste/${rid}/stato`, secretary, { stato: 'open' })).statusCode,
    ).toBe(409);
    const all = (await req('GET', '/api/richieste?tutte=1', secretary)).json<{
      richieste: Request[];
    }>();
    expect(all.richieste.find((x) => x.id === rid)?.appuntamento?.id).toBe(aid);
  });

  it('una richiesta rifiutata vuole l’esito', async () => {
    const pid = s.patients.titolare[2]!;
    const rid = (
      await req('POST', '/api/richieste', doctor, {
        pazienteId: pid,
        tipo: 'therapy_repeat',
        testo: 'Ripetizione delle terapie del mese',
      })
    ).json<{ id: string }>().id;
    const state = (body: object) => req('POST', `/api/richieste/${rid}/stato`, secretary, body);
    expect((await state({ stato: 'for_doctor' })).statusCode).toBe(200);
    expect((await state({ stato: 'rejected' })).statusCode).toBe(400);
    expect((await state({ stato: 'rejected', esito: '  ' })).statusCode).toBe(400);
    expect((await state({ stato: 'rejected', esito: 'Serve prima la visita' })).statusCode).toBe(
      200,
    );
    const [r] = await t.db.select().from(patientRequest).where(eq(patientRequest.id, rid));
    expect(r!.status).toBe('rejected');
    expect(r!.outcome).toBe('Serve prima la visita');
    expect(r!.handledAt).not.toBeNull();
    expect((await logRows(pid, 'richiesta_stato')).map((x) => x.details)).toEqual(
      expect.arrayContaining([expect.objectContaining({ prima: 'for_doctor', dopo: 'rejected' })]),
    );
    // Il database rifiuta una richiesta rifiutata senza esito anche fuori dal servizio.
    await expect(
      t.db.update(patientRequest).set({ outcome: null }).where(eq(patientRequest.id, rid)),
    ).rejects.toThrow();
    // Il testo è obbligatorio, e il paziente dell'altro archivio non è del titolare.
    expect(
      (await req('POST', '/api/richieste', doctor, { pazienteId: pid, tipo: 'other', testo: ' ' }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await req('POST', '/api/richieste', doctor, {
          pazienteId: s.patients.collega[0]!,
          tipo: 'other',
          testo: 'x',
        })
      ).statusCode,
    ).toBe(403);
  });
});

describe('«Oggi» nei giorni del cambio dell’ora (D440)', () => {
  // Il 31/10/2027 la giornata di Roma dura 25 ore, il 28/03/2027 23: la giornata di «Oggi» finisce
  // all'inizio del giorno dopo da calendario, non 24 ore dopo l'inizio. Giorni del 2027 perché
  // «Oggi» legge le regole di prescrizione, in vigore dal 26/11/2026.
  const cases = [
    { at: '2027-10-31T11:00:00Z', giorno: '2027-10-31', ora: '23:30', inOggi: true },
    { at: '2027-03-28T10:00:00Z', giorno: '2027-03-29', ora: '00:30', inOggi: false },
  ];
  let u: TestDatabase;
  beforeAll(async () => {
    u = await createTestDatabase();
  });
  afterAll(async () => {
    await u?.drop();
  });

  it.each(cases)('$giorno alle $ora, con l’orologio a $at: in «Oggi» $inOggi', async (c) => {
    const sc = await createScenario(u.db, {}, { clockAt: new Date(c.at) });
    const cookie = await login(sc, 'titolare');
    const res = await sc.app.inject({
      method: 'POST',
      url: '/api/agenda',
      headers: { cookie },
      payload: {
        medicoId: sc.users.titolare.id,
        pazienteId: sc.patients.titolare[0]!,
        giorno: c.giorno,
        ora: c.ora,
        durata: 15,
        tipo: 'office',
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json<{ id: string }>().id;
    const today = await sc.app.inject({ method: 'GET', url: '/api/oggi', headers: { cookie } });
    expect(today.statusCode, today.body).toBe(200);
    const ids = today.json<{ appuntamenti: { id: string }[] }>().appuntamenti.map((a) => a.id);
    expect(ids.includes(id)).toBe(c.inOggi);
  });
});
