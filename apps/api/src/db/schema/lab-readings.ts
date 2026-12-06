import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { clinicalEntry } from './clinical';
import { patient } from './patients';
import { appUser } from './users';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

/** Una lettura preparata aspetta il medico; lui la conferma o la scarta, anche chi l'ha preparata. */
export const labReadingStatus = pgEnum('lab_reading_status', ['pending', 'confirmed', 'discarded']);

/**
 * Lettura di un referto di laboratorio preparata per il medico (D366, punto 3; D371): i valori letti
 * nel browser, con il file del referto. In cartella entrano solo quando il medico li conferma, con
 * le sue correzioni: allora si scrivono gli esami e la voce «referto» con il file. La lettura resta
 * com'era stata preparata, con chi l'ha preparata e chi l'ha confermata o scartata, e il motivo
 * dello scarto. Non si cancella.
 */
export const labReading = pgTable(
  'lab_reading',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    status: labReadingStatus().notNull().default('pending'),
    /** Data del referto. */
    reportDate: date().notNull(),
    /** Il laboratorio, come è scritto sul referto. */
    laboratory: text(),
    /** Il codice fiscale letto sul referto, se c'è: il medico lo confronta con quello del paziente. */
    fiscalCode: text(),
    /** Come si è letto il file: dal testo del PDF, dalla scansione, o in parte l'uno e l'altro. */
    method: text().notNull(),
    /**
     * Le righe come le ha lasciate chi ha preparato: esame, valore, unità, minimo e massimo o
     * l'intervallo stampato, «da controllare» dove la lettura non era sicura.
     */
    results: jsonb().notNull(),
    note: text(),
    fileName: text().notNull(),
    mediaType: text().notNull(),
    sizeBytes: integer().notNull(),
    sha256: text().notNull(),
    preparedBy: uuid()
      .notNull()
      .references(() => appUser.id),
    preparedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Chi l'ha confermata o scartata, e quando. */
    decidedBy: uuid().references(() => appUser.id),
    decidedAt: timestamp({ withTimezone: true }),
    discardReason: text(),
    /** La voce «referto» con il file, scritta alla conferma insieme agli esami. */
    reportEntryId: uuid().references(() => clinicalEntry.id),
  },
  (t) => [
    index().on(t.patientId, t.status),
    index().on(t.status),
    check(
      'lab_reading_decision',
      sql`(${t.status} = 'pending' and ${t.decidedBy} is null and ${t.decidedAt} is null
            and ${t.discardReason} is null and ${t.reportEntryId} is null)
        or (${t.status} = 'confirmed' and ${t.decidedBy} is not null and ${t.decidedAt} is not null
            and ${t.discardReason} is null and ${t.reportEntryId} is not null)
        or (${t.status} = 'discarded' and ${t.decidedBy} is not null and ${t.decidedAt} is not null
            and ${t.discardReason} is not null and ${t.reportEntryId} is null)`,
    ),
  ],
);

/**
 * Il file di una lettura in attesa o scartata, nel database come gli allegati. Alla conferma passa
 * all'allegato della voce «referto»: lo stesso file, con la stessa impronta, non resta due volte.
 */
export const labReadingContent = pgTable('lab_reading_content', {
  readingId: uuid()
    .primaryKey()
    .references(() => labReading.id),
  content: bytea().notNull(),
});
