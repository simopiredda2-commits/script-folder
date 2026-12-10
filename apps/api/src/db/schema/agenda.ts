import { sql } from 'drizzle-orm';
import { check, index, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { patient } from './patients';
import { studio } from './studio';
import { appUser } from './users';

export const appointmentKind = pgEnum('appointment_kind', ['office', 'home', 'televisit']);
export const appointmentStatus = pgEnum('appointment_status', [
  'booked',
  'done',
  'cancelled',
  'no_show',
]);

/**
 * Appuntamento: visite in studio, domicili e televisite. Senza paziente è un impegno del medico,
 * con la nota che dice quale (D440). Chi prenota, chi cambia per ultimo e quando restano
 * sull'appuntamento; ogni cambiamento con un paziente va anche nel suo registro.
 */
export const appointment = pgTable(
  'appointment',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    patientId: uuid().references(() => patient.id),
    doctorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    kind: appointmentKind().notNull(),
    status: appointmentStatus().notNull().default('booked'),
    notes: text(),
    /** Perché è stato annullato, se chi annulla lo scrive (D440). */
    cancelReason: text(),
    createdBy: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }),
    updatedBy: uuid().references(() => appUser.id),
  },
  (t) => [
    index().on(t.doctorUserId, t.startsAt),
    check('appointment_ends_after_start', sql`${t.endsAt} > ${t.startsAt}`),
    check('appointment_cancel_reason', sql`${t.cancelReason} is null or ${t.status} = 'cancelled'`),
  ],
);

export const requestKind = pgEnum('patient_request_kind', [
  'therapy_repeat',
  'certificate',
  'appointment',
  'other',
]);
export const requestStatus = pgEnum('patient_request_status', [
  'open',
  'in_progress',
  'done',
  'rejected',
]);

/**
 * Richiesta del paziente: ripetizione di terapie, certificati, appuntamenti. La registra la
 * segreteria o il medico (`createdBy`); senza chi la registra viene da fuori, come Ready!. Una
 * richiesta di appuntamento prenotata porta all'appuntamento (D440).
 */
export const patientRequest = pgTable(
  'patient_request',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    kind: requestKind().notNull(),
    text: text(),
    status: requestStatus().notNull().default('open'),
    outcome: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid().references(() => appUser.id),
    handledBy: uuid().references(() => appUser.id),
    handledAt: timestamp({ withTimezone: true }),
    appointmentId: uuid().references(() => appointment.id),
  },
  (t) => [
    index().on(t.patientId),
    check(
      'patient_request_outcome',
      sql`${t.status} <> 'rejected' or coalesce(btrim(${t.outcome}), '') <> ''`,
    ),
  ],
);
