import { APPOINTMENT_DURATIONS } from '@mmg/domain';
import { and, asc, desc, eq, gt, inArray, lt, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { logAccess, logAccessForPatients } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { appointment, appUser, patient, patientRequest, readyLink } from '../db/schema';
import { HttpError } from '../http/errors';
import { visibleArchives } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import { containsNre, NRE_IN_REPLY } from '../ready/requests';

const MS_PER_MINUTE = 60_000;

const isDoctor = (actor: Actor) =>
  actor.roles.some((r) => r === 'owner_doctor' || r === 'substitute_doctor');

/** Lo scarto dell'ora di Roma da UTC, in minuti, all'istante `at`. */
function romeOffsetMinutes(at: number): number {
  const name = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Rome',
    timeZoneName: 'longOffset',
  })
    .formatToParts(new Date(at))
    .find((p) => p.type === 'timeZoneName')!.value;
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

/** Il giorno AAAA-MM-GG all'ora HH:MM dello studio (Europe/Rome), come istante. */
export function studioInstant(date: string, time: string): Date {
  const naive = Date.parse(`${date}T${time}:00Z`);
  // Due passi: al cambio d'ora lo scarto giusto è quello dell'ora cercata, non quello della notte.
  const first = naive - romeOffsetMinutes(naive) * MS_PER_MINUTE;
  return new Date(naive - romeOffsetMinutes(first) * MS_PER_MINUTE);
}

const plusDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const day = z.iso.date();
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Ora nel formato HH:MM');
const duration = z
  .number()
  .int()
  .refine((n) => (APPOINTMENT_DURATIONS as readonly number[]).includes(n), 'Durata non prevista');
const kind = z.enum(['office', 'home', 'televisit']);
const notes = z.string().trim().max(500).nullable().optional();

const bookInput = z
  .object({
    medicoId: z.uuid(),
    pazienteId: z.uuid().nullable(),
    giorno: day,
    ora: clock,
    durata: duration,
    tipo: kind,
    note: notes,
    /** Si prenota anche se l'orario si sovrappone ad altri appuntamenti del medico (D440). */
    sovrapponi: z.boolean().optional(),
    /** La richiesta del paziente da cui viene, che diventa «fatta» (D440). */
    richiestaId: z.uuid().optional(),
  })
  .strict();

const changeInput = z
  .object({
    medicoId: z.uuid().optional(),
    giorno: day.optional(),
    ora: clock.optional(),
    durata: duration.optional(),
    tipo: kind.optional(),
    note: notes,
    sovrapponi: z.boolean().optional(),
  })
  .strict();

const statusInput = z
  .object({
    stato: z.enum(['booked', 'done', 'no_show', 'cancelled']),
    motivo: z.string().trim().max(500).nullable().optional(),
    sovrapponi: z.boolean().optional(),
  })
  .strict();

const requestInput = z
  .object({
    pazienteId: z.uuid(),
    tipo: z.enum(['therapy_repeat', 'referral', 'certificate', 'appointment', 'other']),
    testo: z.string().trim().min(1, 'Scrivi che cosa chiede il paziente').max(2000),
  })
  .strict();

const requestStatusInput = z
  .object({
    stato: z.enum(['open', 'in_progress', 'done', 'rejected']),
    esito: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

type Row = typeof appointment.$inferSelect;

/** Il calendario dell'app dello studio visto dall'Agenda (scambio 4, D451). */
export interface AppCalendar {
  refresh(studioId: string, from: string, to: string): Promise<{ errore: string | null } | null>;
  create(
    studioId: string,
    patientId: string | null,
    startsAt: Date,
    minutes: number,
  ): Promise<string | null>;
  move(studioId: string, externalId: string, startsAt: Date, minutes: number): Promise<void>;
  cancel(studioId: string, externalId: string): Promise<void>;
}

/** Il calendario dell'app riletto all'apertura, senza far aspettare l'Agenda più di tanto. */
export async function refreshQuickly(
  calendar: AppCalendar | undefined,
  studioId: string,
  from: string,
  to: string,
) {
  if (!calendar) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<{ errore: string }>((resolve) => {
    timer = setTimeout(
      () => resolve({ errore: 'Il calendario dell’app risponde lento: si rilegge fra poco' }),
      3000,
    );
  });
  try {
    return await Promise.race([calendar.refresh(studioId, from, to), slow]);
  } finally {
    clearTimeout(timer);
  }
}

export function createAgendaService(deps: {
  db: Database;
  now: () => Date;
  /** Dopo un cambio di stato di una richiesta dell'app: la risposta al paziente (D451). */
  onAppRequestStatus?: (requestId: string) => Promise<void>;
  /** Il calendario dell'app dello studio, che con il collegamento acceso è quello vero (D451). */
  appCalendar?: AppCalendar;
}) {
  const { db, now } = deps;

  /** Il collegamento con l'app dello studio, per la pagina delle richieste. */
  const appState = async (studioId: string) => {
    const [l] = await db
      .select({
        attivo: readyLink.enabled,
        letteIl: readyLink.requestsCheckedAt,
        errore: readyLink.requestsError,
        nonAbbinate: readyLink.requestsUnmatched,
      })
      .from(readyLink)
      .where(eq(readyLink.studioId, studioId));
    return l?.attivo
      ? { letteIl: l.letteIl, errore: l.errore, nonAbbinate: l.nonAbbinate ?? 0 }
      : null;
  };

  /** Gli archivi su cui chi chiede gestisce l'agenda; nessuno: niente agenda. */
  async function agendaArchives(actor: Actor): Promise<string[]> {
    const archives = await visibleArchives(db, actor, 'agenda.manage');
    if (archives.length === 0)
      throw new HttpError(403, 'L’agenda la gestiscono i medici e la segreteria dello studio');
    return archives;
  }

  /** I medici dello studio con un'agenda: al medico la sua, alla segreteria tutte (D440). */
  async function doctorsFor(actor: Actor) {
    const rows = await db
      .select({ id: appUser.id, nome: appUser.displayName })
      .from(appUser)
      .where(
        and(
          eq(appUser.studioId, actor.studioId),
          eq(appUser.status, 'active'),
          sql`${appUser.roles} && array['owner_doctor','substitute_doctor']::user_role[]`,
          isDoctor(actor) ? eq(appUser.id, actor.userId) : undefined,
        ),
      )
      .orderBy(asc(appUser.displayName));
    return rows;
  }

  async function checkDoctor(actor: Actor, doctorId: string) {
    const doctors = await doctorsFor(actor);
    const found = doctors.find((d) => d.id === doctorId);
    if (!found)
      throw new HttpError(
        403,
        isDoctor(actor)
          ? 'Il medico gestisce la sua agenda: quella dei colleghi la gestiscono loro o la segreteria'
          : 'Il medico non è fra quelli attivi dello studio',
      );
    return found;
  }

  async function checkPatient(actor: Actor, patientId: string, archives: string[]) {
    const [p] = await db
      .select({ id: patient.id, archiveId: patient.archiveId })
      .from(patient)
      .where(and(eq(patient.id, patientId), eq(patient.studioId, actor.studioId)));
    if (!p) throw new HttpError(404, 'Paziente non trovato');
    if (!archives.includes(p.archiveId))
      throw new HttpError(403, 'Il paziente è di un archivio di cui non gestisci l’agenda');
    return p;
  }

  /** Gli appuntamenti prenotati del medico che si accavallano con l'orario, tranne `except`. */
  async function overlapping(doctorId: string, startsAt: Date, endsAt: Date, except?: string) {
    return db
      .select({
        id: appointment.id,
        inizio: appointment.startsAt,
        fine: appointment.endsAt,
        nome: patient.firstName,
        cognome: patient.lastName,
      })
      .from(appointment)
      .leftJoin(patient, eq(patient.id, appointment.patientId))
      .where(
        and(
          eq(appointment.doctorUserId, doctorId),
          eq(appointment.status, 'booked'),
          lt(appointment.startsAt, endsAt),
          gt(appointment.endsAt, startsAt),
          except ? ne(appointment.id, except) : undefined,
        ),
      )
      .orderBy(asc(appointment.startsAt));
  }

  async function refuseOverlap(
    doctorId: string,
    startsAt: Date,
    endsAt: Date,
    confirmed: boolean | undefined,
    except?: string,
  ) {
    if (confirmed) return;
    const found = await overlapping(doctorId, startsAt, endsAt, except);
    if (found.length)
      throw new HttpError(409, 'L’orario si sovrappone ad altri appuntamenti del medico', {
        sovrapposti: found.map((o) => ({
          id: o.id,
          inizio: o.inizio,
          fine: o.fine,
          // Nella risposta solo chi è nell'agenda: è la stessa lista che chi prenota già vede.
          paziente: o.cognome ? `${o.cognome} ${o.nome}` : null,
        })),
      });
  }

  /** L'appuntamento, se chi chiede lo può cambiare (D440). */
  async function ownAppointment(actor: Actor, rawId: unknown): Promise<Row> {
    const id = z.uuid().parse(rawId);
    const archives = await agendaArchives(actor);
    const [row] = await db
      .select()
      .from(appointment)
      .where(and(eq(appointment.id, id), eq(appointment.studioId, actor.studioId)));
    if (!row) throw new HttpError(404, 'Appuntamento non trovato');
    await checkDoctor(actor, row.doctorUserId);
    if (row.patientId) await checkPatient(actor, row.patientId, archives);
    return row;
  }

  async function logAgenda(
    actor: Actor & { workstation?: string },
    patientId: string | null,
    action: 'agenda_prenotazione' | 'agenda_modifica' | 'agenda_stato',
    details: Record<string, unknown>,
  ) {
    if (!patientId) return;
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId,
      action,
      outcome: 'consentito',
      workstation: actor.workstation,
      details,
    });
  }

  return {
    /** La giornata di un medico (D440): gli appuntamenti con i pazienti che chi guarda vede. */
    async day(actor: Actor, query: unknown) {
      const q = z
        .object({ giorno: day.optional(), medico: z.uuid().optional() })
        .strict()
        .parse(query ?? {});
      const archives = await agendaArchives(actor);
      const doctors = await doctorsFor(actor);
      const today = studioDate(now());
      const date = q.giorno ?? today;
      const doctor = q.medico
        ? await checkDoctor(actor, q.medico)
        : (doctors.find((d) => d.id === actor.userId) ?? doctors[0] ?? null);
      if (!doctor)
        return {
          giorno: date,
          oggi: today,
          medico: null,
          medici: doctors,
          appuntamenti: [],
          app: null,
        };
      const from = studioInstant(date, '00:00');
      const to = studioInstant(plusDays(date, 1), '00:00');
      // Con il collegamento acceso il calendario è quello dell'app: prima si rilegge.
      const app = await refreshQuickly(deps.appCalendar, actor.studioId, date, date);
      const booker = alias(appUser, 'booker');
      const changer = alias(appUser, 'changer');
      const rows = await db
        .select({
          a: appointment,
          nome: patient.firstName,
          cognome: patient.lastName,
          dataNascita: patient.birthDate,
          archivio: patient.archiveId,
          prenotatoDa: booker.displayName,
          cambiatoDa: changer.displayName,
        })
        .from(appointment)
        .leftJoin(patient, eq(patient.id, appointment.patientId))
        .leftJoin(booker, eq(booker.id, appointment.createdBy))
        .leftJoin(changer, eq(changer.id, appointment.updatedBy))
        .where(
          and(
            eq(appointment.studioId, actor.studioId),
            eq(appointment.doctorUserId, doctor.id),
            lt(appointment.startsAt, to),
            gt(appointment.endsAt, from),
          ),
        )
        .orderBy(asc(appointment.startsAt), asc(appointment.endsAt));
      const ids = rows.map((r) => r.a.id);
      const requests = ids.length
        ? await db
            .select({ id: patientRequest.id, appointmentId: patientRequest.appointmentId })
            .from(patientRequest)
            .where(inArray(patientRequest.appointmentId, ids))
        : [];
      return {
        giorno: date,
        oggi: today,
        medico: doctor,
        medici: doctors,
        appuntamenti: rows.map((r) => {
          // Un paziente di un archivio che chi guarda non gestisce: l'orario è occupato, il nome no.
          const visible = !r.a.patientId || archives.includes(r.archivio!);
          return {
            id: r.a.id,
            inizio: r.a.startsAt,
            fine: r.a.endsAt,
            tipo: r.a.kind,
            stato: r.a.status,
            note: visible ? r.a.notes : null,
            motivoAnnullamento: visible ? r.a.cancelReason : null,
            paziente:
              r.a.patientId && visible
                ? {
                    id: r.a.patientId,
                    nome: r.nome,
                    cognome: r.cognome,
                    dataNascita: r.dataNascita,
                  }
                : null,
            altroArchivio: !visible,
            prenotatoDa: r.prenotatoDa,
            prenotatoIl: r.a.createdAt,
            cambiatoDa: r.cambiatoDa,
            cambiatoIl: r.a.updatedAt,
            richiestaId: requests.find((x) => x.appointmentId === r.a.id)?.id ?? null,
            // Nel calendario dell'app; prenotato dal paziente se viene da lì (D451).
            app: r.a.externalId !== null,
            origine: r.a.source,
          };
        }),
        app,
      };
    },

    /** Prenota (D440): un paziente, o un impegno del medico con la nota che dice quale. */
    async book(actor: Actor & { workstation?: string }, body: unknown) {
      const input = bookInput.parse(body);
      const archives = await agendaArchives(actor);
      await checkDoctor(actor, input.medicoId);
      if (input.pazienteId) await checkPatient(actor, input.pazienteId, archives);
      else if (!input.note) throw new HttpError(400, 'Senza paziente scrivi nella nota l’impegno');
      if (input.richiestaId && !input.pazienteId)
        throw new HttpError(400, 'La richiesta è di un paziente: prenota per lui');
      const startsAt = studioInstant(input.giorno, input.ora);
      const endsAt = new Date(startsAt.getTime() + input.durata * MS_PER_MINUTE);
      await refuseOverlap(input.medicoId, startsAt, endsAt, input.sovrapponi);
      // Prima nell'app: se l'orario lì è preso, non si prenota (D451).
      const externalId =
        (await deps.appCalendar?.create(
          actor.studioId,
          input.pazienteId ?? null,
          startsAt,
          input.durata,
        )) ?? null;
      const id = await db
        .transaction(async (tx) => {
          if (input.richiestaId) {
            const [r] = await tx
              .select()
              .from(patientRequest)
              .where(eq(patientRequest.id, input.richiestaId))
              .for('update');
            if (!r || r.patientId !== input.pazienteId)
              throw new HttpError(404, 'Richiesta non trovata per questo paziente');
            if (r.status === 'done' || r.status === 'rejected')
              throw new HttpError(409, 'La richiesta è già chiusa');
          }
          const [row] = await tx
            .insert(appointment)
            .values({
              studioId: actor.studioId,
              patientId: input.pazienteId,
              doctorUserId: input.medicoId,
              startsAt,
              endsAt,
              kind: input.tipo,
              notes: input.note || null,
              createdBy: actor.userId,
              createdAt: now(),
              externalId,
            })
            .returning({ id: appointment.id });
          if (input.richiestaId)
            await tx
              .update(patientRequest)
              .set({
                status: 'done',
                appointmentId: row!.id,
                handledBy: actor.userId,
                handledAt: now(),
                outcome: `Prenotato il ${input.giorno.split('-').reverse().join('/')} alle ${input.ora}`,
              })
              .where(eq(patientRequest.id, input.richiestaId));
          return row!.id;
        })
        .catch(async (err: unknown) => {
          // Prenotato nell'app ma non qui: si annulla anche lì, per non lasciare un orario preso.
          if (externalId)
            await deps.appCalendar?.cancel(actor.studioId, externalId).catch(() => undefined);
          throw err;
        });
      await logAgenda(actor, input.pazienteId, 'agenda_prenotazione', {
        appuntamentoId: id,
        medicoId: input.medicoId,
        inizio: startsAt.toISOString(),
        durata: input.durata,
        tipo: input.tipo,
        ...(input.richiestaId ? { richiestaId: input.richiestaId } : {}),
      });
      return { id };
    },

    /** Sposta o cambia un appuntamento prenotato: giorno, ora, durata, medico, tipo, nota (D440). */
    async change(actor: Actor & { workstation?: string }, rawId: unknown, body: unknown) {
      const input = changeInput.parse(body);
      const row = await ownAppointment(actor, rawId);
      if (row.status !== 'booked')
        throw new HttpError(
          409,
          'Si cambia un appuntamento prenotato: riportalo prima a prenotato',
        );
      const doctorId = input.medicoId ?? row.doctorUserId;
      if (input.medicoId) await checkDoctor(actor, input.medicoId);
      const oldDate = studioDate(row.startsAt);
      const oldTime = new Intl.DateTimeFormat('it-IT', {
        timeZone: 'Europe/Rome',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(row.startsAt);
      const oldMinutes = Math.round(
        (row.endsAt.getTime() - row.startsAt.getTime()) / MS_PER_MINUTE,
      );
      const startsAt = studioInstant(input.giorno ?? oldDate, input.ora ?? oldTime);
      const endsAt = new Date(startsAt.getTime() + (input.durata ?? oldMinutes) * MS_PER_MINUTE);
      const note = input.note === undefined ? row.notes : input.note || null;
      if (!row.patientId && !note)
        throw new HttpError(400, 'Senza paziente scrivi nella nota l’impegno');
      const moved =
        doctorId !== row.doctorUserId ||
        startsAt.getTime() !== row.startsAt.getTime() ||
        endsAt.getTime() !== row.endsAt.getTime();
      if (moved) await refuseOverlap(doctorId, startsAt, endsAt, input.sovrapponi, row.id);
      if (row.externalId && deps.appCalendar && (moved || input.durata !== undefined))
        await deps.appCalendar.move(
          actor.studioId,
          row.externalId,
          startsAt,
          Math.round((endsAt.getTime() - startsAt.getTime()) / MS_PER_MINUTE),
        );
      await db
        .update(appointment)
        .set({
          doctorUserId: doctorId,
          startsAt,
          endsAt,
          kind: input.tipo ?? row.kind,
          notes: note,
          updatedAt: now(),
          updatedBy: actor.userId,
        })
        .where(eq(appointment.id, row.id));
      await logAgenda(actor, row.patientId, 'agenda_modifica', {
        appuntamentoId: row.id,
        prima: {
          medicoId: row.doctorUserId,
          inizio: row.startsAt.toISOString(),
          fine: row.endsAt.toISOString(),
          tipo: row.kind,
        },
        dopo: {
          medicoId: doctorId,
          inizio: startsAt.toISOString(),
          fine: endsAt.toISOString(),
          tipo: input.tipo ?? row.kind,
        },
      });
      return { id: row.id };
    },

    /** Fatto, non si è presentato, annullato con il motivo, o di nuovo prenotato (D440). */
    async setStatus(actor: Actor & { workstation?: string }, rawId: unknown, body: unknown) {
      const input = statusInput.parse(body);
      const row = await ownAppointment(actor, rawId);
      if (row.status === input.stato) return { id: row.id };
      if (input.stato !== 'cancelled' && input.motivo)
        throw new HttpError(400, 'Il motivo si scrive solo quando si annulla');
      if (input.stato === 'booked')
        await refuseOverlap(row.doctorUserId, row.startsAt, row.endsAt, input.sovrapponi, row.id);
      if (input.stato === 'done' && row.startsAt.getTime() > now().getTime())
        throw new HttpError(409, 'Un appuntamento che non è ancora cominciato non è fatto');
      // Nell'app: annullato anche lì; un appuntamento disdetto nell'app non torna prenotato.
      if (row.externalId && input.stato === 'booked')
        throw new HttpError(
          409,
          'Nell’app un appuntamento annullato non torna: prenotane uno nuovo',
        );
      if (row.externalId && input.stato === 'cancelled') {
        if (!deps.appCalendar) throw new HttpError(409, 'L’appuntamento è dell’app');
        await deps.appCalendar.cancel(actor.studioId, row.externalId);
      }
      await db
        .update(appointment)
        .set({
          status: input.stato,
          cancelReason: input.stato === 'cancelled' ? input.motivo || null : null,
          updatedAt: now(),
          updatedBy: actor.userId,
        })
        .where(eq(appointment.id, row.id));
      await logAgenda(actor, row.patientId, 'agenda_stato', {
        appuntamentoId: row.id,
        prima: row.status,
        dopo: input.stato,
        ...(input.stato === 'cancelled' && input.motivo ? { motivo: input.motivo } : {}),
      });
      return { id: row.id };
    },

    /**
     * Le richieste dei pazienti (D440): aperte e in lavorazione, dalla più vecchia; con `tutte`
     * anche le ultime chiuse. Il testo può dire terapie: una riga del registro per paziente.
     */
    async requests(actor: Actor & { workstation?: string }, query: unknown) {
      const q = z
        .object({ tutte: z.enum(['1']).optional() })
        .strict()
        .parse(query ?? {});
      const archives = await visibleArchives(db, actor, 'patient_request.manage');
      if (archives.length === 0)
        throw new HttpError(
          403,
          'Le richieste dei pazienti le gestiscono i medici e la segreteria',
        );
      const recorder = alias(appUser, 'recorder');
      const handler = alias(appUser, 'handler');
      const open = inArray(patientRequest.status, ['open', 'in_progress']);
      const rows = await db
        .select({
          r: patientRequest,
          nome: patient.firstName,
          cognome: patient.lastName,
          dataNascita: patient.birthDate,
          registrataDa: recorder.displayName,
          gestitaDa: handler.displayName,
          appuntamentoInizio: appointment.startsAt,
          appuntamentoStato: appointment.status,
        })
        .from(patientRequest)
        .innerJoin(patient, eq(patient.id, patientRequest.patientId))
        .leftJoin(recorder, eq(recorder.id, patientRequest.createdBy))
        .leftJoin(handler, eq(handler.id, patientRequest.handledBy))
        .leftJoin(appointment, eq(appointment.id, patientRequest.appointmentId))
        .where(
          and(
            eq(patient.studioId, actor.studioId),
            inArray(patient.archiveId, archives),
            q.tutte ? undefined : open,
          ),
        )
        .orderBy(
          q.tutte ? desc(patientRequest.createdAt) : asc(patientRequest.createdAt),
          asc(patientRequest.id),
        )
        .limit(q.tutte ? 200 : 1000);
      await logAccessForPatients(db, [...new Set(rows.map((r) => r.r.patientId))], {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'elenco_richieste',
        outcome: 'consentito',
        workstation: actor.workstation,
        details: q.tutte ? { tutte: true } : {},
      });
      return {
        richieste: rows.map((r) => ({
          id: r.r.id,
          paziente: {
            id: r.r.patientId,
            nome: r.nome,
            cognome: r.cognome,
            dataNascita: r.dataNascita,
          },
          tipo: r.r.kind,
          testo: r.r.text,
          stato: r.r.status,
          esito: r.r.outcome,
          registrataIl: r.r.createdAt,
          // Senza chi l'ha registrata viene da fuori dello studio, come Ready!.
          registrataDa: r.registrataDa,
          gestitaDa: r.gestitaDa,
          gestitaIl: r.r.handledAt,
          appuntamento: r.r.appointmentId
            ? { id: r.r.appointmentId, inizio: r.appuntamentoInizio, stato: r.appuntamentoStato }
            : null,
          origine: r.r.source,
          // Dall'app (D451): gli allegati restano lì, e la risposta al paziente.
          ...(r.r.source === 'app'
            ? {
                allegatiApp: r.r.appAttachments ?? [],
                rispostaApp: { inviataIl: r.r.replySentAt, errore: r.r.replyError },
              }
            : {}),
        })),
        app: await appState(actor.studioId),
      };
    },

    /** Registra una richiesta arrivata allo studio: al telefono, di persona, per posta (D440). */
    async addRequest(actor: Actor & { workstation?: string }, body: unknown) {
      const input = requestInput.parse(body);
      const archives = await visibleArchives(db, actor, 'patient_request.manage');
      const [p] = await db
        .select({ archiveId: patient.archiveId })
        .from(patient)
        .where(and(eq(patient.id, input.pazienteId), eq(patient.studioId, actor.studioId)));
      if (!p) throw new HttpError(404, 'Paziente non trovato');
      if (!archives.includes(p.archiveId))
        throw new HttpError(403, 'Il paziente è di un archivio di cui non gestisci le richieste');
      const [row] = await db
        .insert(patientRequest)
        .values({
          patientId: input.pazienteId,
          kind: input.tipo,
          text: input.testo,
          createdBy: actor.userId,
          createdAt: now(),
        })
        .returning({ id: patientRequest.id });
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: input.pazienteId,
        action: 'richiesta_registrazione',
        outcome: 'consentito',
        workstation: actor.workstation,
        details: { richiestaId: row!.id, tipo: input.tipo },
      });
      return { id: row!.id };
    },

    /** In lavorazione, fatta, rifiutata con l'esito, o di nuovo aperta (D440). */
    async setRequestStatus(actor: Actor & { workstation?: string }, rawId: unknown, body: unknown) {
      const id = z.uuid().parse(rawId);
      const input = requestStatusInput.parse(body);
      const archives = await visibleArchives(db, actor, 'patient_request.manage');
      const [r] = await db
        .select({ r: patientRequest, archiveId: patient.archiveId })
        .from(patientRequest)
        .innerJoin(patient, eq(patient.id, patientRequest.patientId))
        .where(and(eq(patientRequest.id, id), eq(patient.studioId, actor.studioId)));
      if (!r) throw new HttpError(404, 'Richiesta non trovata');
      if (!archives.includes(r.archiveId))
        throw new HttpError(403, 'Il paziente è di un archivio di cui non gestisci le richieste');
      if (input.stato === 'rejected' && !input.esito)
        throw new HttpError(400, 'Scrivi perché la richiesta non si fa: lo si dice al paziente');
      // Dall'app l'esito va al paziente: sempre scritto, mai con il numero della ricetta (D450).
      const fromApp = r.r.source === 'app';
      if (fromApp && input.stato === 'done' && !(input.esito ?? r.r.outcome))
        throw new HttpError(400, 'Scrivi l’esito: lo legge il paziente nell’app');
      if (fromApp && input.esito && containsNre(input.esito))
        throw new HttpError(400, NRE_IN_REPLY);
      if (input.stato !== 'done' && r.r.appointmentId)
        throw new HttpError(409, 'La richiesta ha già il suo appuntamento: si cambia dall’agenda');
      const closing = input.stato === 'done' || input.stato === 'rejected';
      await db
        .update(patientRequest)
        .set({
          status: input.stato,
          outcome: input.esito === undefined ? r.r.outcome : input.esito || null,
          handledBy: input.stato === 'open' ? null : actor.userId,
          handledAt: closing ? now() : null,
        })
        .where(eq(patientRequest.id, id));
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: r.r.patientId,
        action: 'richiesta_stato',
        outcome: 'consentito',
        workstation: actor.workstation,
        details: { richiestaId: id, prima: r.r.status, dopo: input.stato },
      });
      if (fromApp && input.stato !== r.r.status) await deps.onAppRequestStatus?.(id);
      return { id };
    },
  };
}
