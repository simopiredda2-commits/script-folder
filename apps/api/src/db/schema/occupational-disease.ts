import {
  date,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { patient } from './patients';
import { appUser, archive } from './users';

/**
 * Stati del certificato di malattia professionale nel programma (packages/domain,
 * `occupationalDiseaseTransition`).
 */
export const occupationalDiseaseStatus = pgEnum('occupational_disease_status', [
  'draft',
  'sent',
  'discarded',
]);

/**
 * Certificato medico di malattia professionale all'INAIL (D320). Il medico lo compila sul servizio
 * online dell'INAIL con la scheda che il programma prepara, e qui registra il numero che l'INAIL gli
 * dà. Le colonne tengono quello che serve a cercare e a contare; il resto del certificato sta in
 * `content`, con il medico fissato all'invio. Storico e divieto di cancellazione come gli altri
 * dati dei pazienti: una bozza mai inviata si scarta con il motivo.
 */
export const occupationalDiseaseCertificate = pgTable(
  'occupational_disease_certificate',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    archiveId: uuid()
      .notNull()
      .references(() => archive.id),
    /** Il medico certificatore: le credenziali del servizio online sono sue. */
    doctorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    status: occupationalDiseaseStatus().notNull().default('draft'),
    /** primo, continuativo, definitivo, riammissione. */
    type: text().notNull(),
    /** Data del rilascio: la prima assistenza, da cui corre il termine. */
    issueDate: date().notNull(),
    /** Il primo certificato della stessa malattia, per un continuativo, definitivo o riammissione. */
    firstId: uuid().references((): AnyPgColumn => occupationalDiseaseCertificate.id),
    /** Il resto del certificato (OccupationalDiseaseInput senza tipo e data del rilascio). */
    content: jsonb().notNull(),
    /** Il numero che il servizio online dell'INAIL ha dato al certificato, e il giorno dell'invio. */
    protocol: text(),
    sentOn: date(),
    protocolRecordedAt: timestamp({ withTimezone: true }),
    protocolRecordedBy: uuid().references(() => appUser.id),
    /**
     * Denuncia dell'art. 139 all'ASL e all'Ispettorato del lavoro, che resta del medico anche con
     * l'invio telematico (circolare INAIL n. 10 del 2016, § 6): quando e a chi.
     */
    art139SentOn: date(),
    art139Recipients: text(),
    art139RecordedAt: timestamp({ withTimezone: true }),
    art139RecordedBy: uuid().references(() => appUser.id),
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
