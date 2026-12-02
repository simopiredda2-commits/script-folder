import {
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { patient } from './patients';
import { sendErrorKind } from './prescriptions';
import { studio } from './studio';
import { appUser, archive } from './users';

/** Stati del certificato di infortunio nel programma (packages/domain, `workInjuryTransition`). */
export const workInjuryStatus = pgEnum('work_injury_status', [
  'draft',
  'sending',
  'sent',
  'error',
  'file',
  'discarded',
]);

/**
 * Certificato medico di infortunio sul lavoro all'INAIL (D318). Le colonne tengono quello che
 * serve a cercare e a contare (stato, identificativo, tipo, data della visita); il resto del
 * certificato, come lo schema 2.1 lo chiede, sta in `content`, con i dati del lavoratore e del
 * medico fissati come sono stati scritti. Storico e divieto di cancellazione come gli altri dati
 * dei pazienti: un certificato mai inviato si scarta con il motivo.
 */
export const workInjuryCertificate = pgTable(
  'work_injury_certificate',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    archiveId: uuid()
      .notNull()
      .references(() => archive.id),
    /** Il medico certificatore: suo l'identificativo progressivo e suo il file per l'INAIL. */
    doctorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    status: workInjuryStatus().notNull().default('draft'),
    /** IdentificativoCertificatoUtente: progressivo del medico, mai azzerato, unico. */
    identifier: text().notNull(),
    /** P, C, D: primo, continuativo, definitivo. */
    type: text().notNull(),
    visitDate: date().notNull(),
    /** Il primo certificato dello stesso infortunio, per un continuativo o un definitivo. */
    firstId: uuid().references((): AnyPgColumn => workInjuryCertificate.id),
    /** Il resto del certificato (WorkInjuryInput senza identificativo, tipo e data della visita). */
    content: jsonb().notNull(),
    /** Il file per l'INAIL in cui il certificato è stato messo l'ultima volta. */
    fileId: uuid().references((): AnyPgColumn => workInjuryFile.id),
    /** Protocollo dell'INAIL, come il sito lo ha dato, e il giorno dell'invio. */
    protocol: text(),
    sentOn: date(),
    protocolRecordedAt: timestamp({ withTimezone: true }),
    protocolRecordedBy: uuid().references(() => appUser.id),
    /**
     * Invio dal programma con il servizio dei gestionali dell'INAIL (D319): l'identificativo che
     * l'INAIL dà al certificato, la sede competente («codice-descrizione»), l'ora in cui l'invio
     * è partito (per l'invio rimasto senza risposta) e il canale con cui il certificato è arrivato.
     */
    inailCertificateId: text(),
    inailOffice: text(),
    sendStartedAt: timestamp({ withTimezone: true }),
    sentChannel: text(),
    /** L'ultimo invio non riuscito: il tipo, i codici dell'INAIL o il messaggio. */
    lastErrorKind: sendErrorKind(),
    lastErrors: jsonb(),
    lastErrorMessage: text(),
    /** Gli avvisi dell'INAIL sull'ultimo invio (codici W della codifica). */
    lastWarnings: jsonb(),
    discardReason: text(),
    discardedAt: timestamp({ withTimezone: true }),
    discardedBy: uuid().references(() => appUser.id),
    preparedBy: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.patientId),
    uniqueIndex('work_injury_certificate_doctor_identifier_key').on(t.doctorUserId, t.identifier),
  ],
);

/**
 * File XML dello schema 2.1 per l'«Invio tramite file» sul sito dell'INAIL (D318): fino a 20
 * certificati dello stesso medico e dello stesso archivio, che il medico carica con le sue
 * credenziali. Il file resta com'è stato
 * scritto, con la sua impronta: si può scaricare di nuovo identico.
 */
export const workInjuryFile = pgTable(
  'work_injury_file',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    /**
     * Un file ha i certificati di un archivio solo, anche quando li scrive un sostituto: così
     * l'esportazione di un archivio non porta i dati dei pazienti di un altro (regola 4).
     */
    archiveId: uuid()
      .notNull()
      .references(() => archive.id),
    doctorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    fileName: text().notNull(),
    xml: text().notNull(),
    sha256: text().notNull(),
    bytes: integer().notNull(),
    certificates: integer().notNull(),
    createdBy: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.archiveId), index().on(t.doctorUserId)],
);

/** I certificati di un file, nell'ordine in cui il file li ha. */
export const workInjuryFileItem = pgTable(
  'work_injury_file_item',
  {
    fileId: uuid()
      .notNull()
      .references(() => workInjuryFile.id),
    certificateId: uuid()
      .notNull()
      .references(() => workInjuryCertificate.id),
    position: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.fileId, t.certificateId] }), index().on(t.certificateId)],
);

/**
 * Ogni chiamata al servizio dei gestionali dell'INAIL per un certificato (D319), riuscita o no:
 * il messaggio, il tracciamento (mai voucher, chiavi o credenziali), la risposta, l'esito, i
 * codici. Come gli invii all'INPS, non si cambia e non si cancella.
 */
export const workInjurySubmission = pgTable(
  'work_injury_submission',
  {
    id: uuid().primaryKey().defaultRandom(),
    certificateId: uuid()
      .notNull()
      .references(() => workInjuryCertificate.id),
    userId: uuid()
      .notNull()
      .references(() => appUser.id),
    environment: text().notNull(),
    request: jsonb(),
    tracking: jsonb(),
    response: jsonb(),
    outcome: text().notNull(),
    errorCodes: jsonb(),
    errorMessage: text(),
    durationMs: integer(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.certificateId)],
);
