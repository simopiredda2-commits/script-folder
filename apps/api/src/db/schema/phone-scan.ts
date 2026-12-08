import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { attachment } from './attachments';
import { patient } from './patients';
import { therapy } from './therapy';
import { appUser } from './users';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

/**
 * Scansione dal telefono (D377, D418): il codice del QR che il PC chiede per una voce e il PDF che
 * il telefono manda. Il codice vale per una voce, per un invio e per pochi minuti, ed è di chi l'ha
 * chiesto: si tiene solo la sua impronta. Il documento entra in cartella solo quando chi l'ha
 * chiesto lo conferma: diventa un allegato della voce. Scartato, il file si toglie. La richiesta
 * resta, con chi l'ha fatta, quando il documento è arrivato e com'è finita: non si cancella.
 */
export const phoneScan = pgTable(
  'phone_scan',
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
    /** Chi ha chiesto il codice: il solo che vede il documento arrivato e lo conferma. */
    requestedBy: uuid()
      .notNull()
      .references(() => appUser.id),
    /** L'impronta SHA-256 del codice del QR; il codice non si conserva. */
    tokenHash: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    /** L'arrivo del PDF dal telefono, una volta sola. */
    receivedAt: timestamp({ withTimezone: true }),
    pages: integer(),
    sizeBytes: integer(),
    sha256: text(),
    /** «confermata» (con l'allegato) o «scartata», una volta sola. */
    outcome: text(),
    closedAt: timestamp({ withTimezone: true }),
    attachmentId: uuid().references(() => attachment.id),
  },
  (t) => [
    uniqueIndex().on(t.tokenHash),
    index().on(t.patientId, t.requestedBy),
    check(
      'phone_scan_owner',
      sql`(${t.therapyId} is not null) <> (${t.itemKind} is not null and ${t.itemKey} is not null)`,
    ),
    check(
      'phone_scan_outcome',
      sql`${t.outcome} is null or ${t.outcome} in ('confermata', 'scartata')`,
    ),
  ],
);

/** Il PDF arrivato dal telefono, finché chi l'ha chiesto non lo conferma o lo scarta. */
export const phoneScanContent = pgTable('phone_scan_content', {
  scanId: uuid()
    .primaryKey()
    .references(() => phoneScan.id),
  content: bytea().notNull(),
});
