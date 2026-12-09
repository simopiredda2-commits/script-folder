import { index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { patient } from './patients';
import { appUser, archive } from './users';

/**
 * Stati della segnalazione di malattia infettiva nel programma (packages/domain,
 * `infectiousDiseaseTransition`).
 */
export const infectiousDiseaseStatus = pgEnum('infectious_disease_status', [
  'draft',
  'sent',
  'discarded',
]);

/**
 * Segnalazione di un caso di malattia infettiva alla struttura preposta dell'ASL (DM 7 marzo 2022,
 * art. 4 e 5; D426). Il medico la scrive nella cartella, il programma la controlla e prepara la
 * scheda con i dati dell'allegato B e l'informativa dell'allegato C; il medico la manda all'ASL con
 * il mezzo che l'ASL indica e qui registra quando, come e a chi. Le colonne tengono quello che serve
 * a cercare e a contare, e il termine; il resto sta in `content`, con il medico fissato all'invio.
 * Storico e divieto di cancellazione come gli altri dati dei pazienti: una bozza mai inviata si
 * scarta con il motivo.
 */
export const infectiousDiseaseReport = pgTable(
  'infectious_disease_report',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    archiveId: uuid()
      .notNull()
      .references(() => archive.id),
    /** Il medico segnalatore: la segnalazione è sua. */
    doctorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    status: infectiousDiseaseStatus().notNull().default('draft'),
    /** Quando il medico ha rilevato il caso: da qui corre il termine di 12 o 48 ore (art. 5, c. 1). */
    detectedAt: timestamp({ withTimezone: true }).notNull(),
    /** Il resto della segnalazione (InfectiousDiseaseInput senza `detectedAt`). */
    content: jsonb().notNull(),
    /** A chi è andata, quando e con quale mezzo; una nota per il riferimento della consegna. */
    recipient: text(),
    sentAt: timestamp({ withTimezone: true }),
    sentMeans: text(),
    sentNote: text(),
    sentRecordedAt: timestamp({ withTimezone: true }),
    sentRecordedBy: uuid().references(() => appUser.id),
    discardReason: text(),
    discardedAt: timestamp({ withTimezone: true }),
    discardedBy: uuid().references(() => appUser.id),
    preparedBy: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.patientId), index().on(t.doctorUserId, t.status)],
);
