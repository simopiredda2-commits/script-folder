import { sql } from 'drizzle-orm';
import {
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { patient } from './patients';
import { appUser, archive } from './users';

/** L'esito di un invio della scheda: «sending» finché il portale non risponde. */
export const integratedCareOutcome = pgEnum('integrated_care_outcome', [
  'sending',
  'accepted',
  'rejected',
  'unreachable',
  'no_answer',
]);

/**
 * Invio della scheda dei pazienti in gestione integrata al portale della regione (D410): la scheda
 * come è partita, chi l'ha mandata e l'esito. Non si cancella; l'esito si scrive una volta sola,
 * quando il portale risponde o quando l'invio resta senza risposta.
 */
export const integratedCareSending = pgTable(
  'integrated_care_sending',
  {
    id: uuid().primaryKey().defaultRandom(),
    archiveId: uuid()
      .notNull()
      .references(() => archive.id),
    /** L'area della scheda nel catalogo del governo clinico. */
    area: text().notNull(),
    periodFrom: date().notNull(),
    periodTo: date().notNull(),
    outcome: integratedCareOutcome().notNull(),
    /** Numero o ricevuta del portale, se l'ha accolta. */
    protocol: text(),
    message: text(),
    /** Ambiente del portale: «simulator» finché il collegamento vero non c'è. */
    environment: text().notNull(),
    patients: integer().notNull(),
    /** La scheda come è stata mandata, senza le credenziali. */
    content: jsonb().notNull(),
    sentBy: uuid()
      .notNull()
      .references(() => appUser.id),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index().on(t.archiveId, t.area, t.periodFrom),
    // Un invio alla volta per archivio, area e periodo.
    uniqueIndex('integrated_care_sending_one')
      .on(t.archiveId, t.area, t.periodFrom)
      .where(sql`${t.outcome} = 'sending'`),
  ],
);

/**
 * Un campo della scheda scritto a mano per un paziente (D410): resta per gli invii dopo. Gli esami
 * scritti a mano hanno anche il giorno dell'esame (D416).
 */
export const integratedCareValue = pgTable(
  'integrated_care_value',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    area: text().notNull(),
    field: text().notNull(),
    value: text().notNull(),
    day: date(),
    updatedBy: uuid()
      .notNull()
      .references(() => appUser.id),
    updatedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex().on(t.patientId, t.area, t.field)],
);
