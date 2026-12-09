import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { attachment } from './attachments';
import { patient } from './patients';
import { studio } from './studio';
import { therapy } from './therapy';
import { appUser } from './users';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

/**
 * Il programma per lo scanner di un PC abbinato allo studio (D419, D432, D433). L'amministratore
 * chiede un codice di abbinamento, che vale pochi minuti e una volta sola; il programma lo usa e
 * riceve la sua credenziale, che il servizio tiene solo come impronta. Poi il programma aspetta le
 * richieste di scansione dal nostro servizio. L'abbinamento si toglie e non si cancella.
 */
export const scannerDevice = pgTable(
  'scanner_device',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    /** Il nome del PC che sceglie l'amministratore: «Segreteria», «Studio del medico». */
    name: text().notNull(),
    createdBy: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** L'impronta SHA-256 del codice di abbinamento; il codice non si conserva. */
    pairingHash: text().notNull(),
    pairingExpiresAt: timestamp({ withTimezone: true }).notNull(),
    /** L'abbinamento fatto dal programma, una volta sola, con quello che dice di sé. */
    pairedAt: timestamp({ withTimezone: true }),
    /** L'impronta SHA-256 della credenziale del programma; la credenziale non si conserva. */
    secretHash: text(),
    computer: text(),
    system: text(),
    programVersion: text(),
    /** Tolto dall'amministratore (con chi) o dal programma stesso (senza). */
    revokedAt: timestamp({ withTimezone: true }),
    revokedBy: uuid().references(() => appUser.id),
  },
  (t) => [
    uniqueIndex().on(t.pairingHash),
    uniqueIndex().on(t.secretHash),
    index().on(t.studioId),
    check('scanner_device_name', sql`length(${t.name}) between 1 and 60`),
  ],
);

/**
 * L'ultima volta che il programma si è fatto sentire e gli scanner che ha trovato, con le scelte
 * di ciascuno. Cambia a ogni domanda del programma: non è un dato del paziente e non ha storia.
 */
export const scannerPresence = pgTable('scanner_presence', {
  deviceId: uuid()
    .primaryKey()
    .references(() => scannerDevice.id),
  lastSeenAt: timestamp({ withTimezone: true }).notNull(),
  scanners: jsonb().notNull().default([]),
  listedAt: timestamp({ withTimezone: true }),
});

/**
 * Una scansione chiesta allo scanner di un PC per una voce (D433), come quella dal telefono
 * (D418): la richiesta, con lo scanner e le scelte; il programma la prende, scansiona e manda il
 * PDF, oppure dice perché non è riuscita. Il documento entra in cartella solo quando chi l'ha
 * chiesto lo conferma: diventa un allegato della voce. La richiesta resta: non si cancella.
 */
export const scannerScan = pgTable(
  'scanner_scan',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    /** La voce, come per gli allegati (D376): la terapia, o il farmaco o la prestazione. */
    therapyId: uuid().references(() => therapy.id),
    itemKind: text(),
    itemKey: text(),
    itemLabel: text(),
    /** Chi ha chiesto la scansione: il solo che vede il documento arrivato e lo conferma. */
    requestedBy: uuid()
      .notNull()
      .references(() => appUser.id),
    deviceId: uuid()
      .notNull()
      .references(() => scannerDevice.id),
    /** Il nome del PC e dello scanner quando si è chiesto: la richiesta si capisce da sola. */
    deviceName: text().notNull(),
    scannerId: text().notNull(),
    scannerName: text().notNull(),
    side: text().notNull(),
    colors: text().notNull(),
    dpi: integer().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Entro quando il programma deve prendere la richiesta. */
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    takenAt: timestamp({ withTimezone: true }),
    /** L'arrivo del PDF dal programma, una volta sola. */
    receivedAt: timestamp({ withTimezone: true }),
    pages: integer(),
    sizeBytes: integer(),
    sha256: text(),
    /** La scansione non riuscita, con il codice e il messaggio del programma. */
    failedAt: timestamp({ withTimezone: true }),
    errorCode: text(),
    errorMessage: text(),
    /** «confermata» (con l'allegato) o «scartata», una volta sola. */
    outcome: text(),
    closedAt: timestamp({ withTimezone: true }),
    attachmentId: uuid().references(() => attachment.id),
  },
  (t) => [
    index().on(t.patientId, t.requestedBy),
    index().on(t.deviceId, t.takenAt),
    check(
      'scanner_scan_owner',
      sql`(${t.therapyId} is not null) <> (${t.itemKind} is not null and ${t.itemKey} is not null)`,
    ),
    check('scanner_scan_side', sql`${t.side} in ('vetro', 'alimentatore', 'fronte-retro')`),
    check('scanner_scan_colors', sql`${t.colors} in ('colori', 'grigi', 'bianco-e-nero')`),
    check('scanner_scan_dpi', sql`${t.dpi} in (150, 200, 300, 600)`),
    check(
      'scanner_scan_outcome',
      sql`${t.outcome} is null or ${t.outcome} in ('confermata', 'scartata')`,
    ),
  ],
);

/** Il PDF arrivato dallo scanner, finché chi l'ha chiesto non lo conferma o lo scarta. */
export const scannerScanContent = pgTable('scanner_scan_content', {
  scanId: uuid()
    .primaryKey()
    .references(() => scannerScan.id),
  content: bytea().notNull(),
});
