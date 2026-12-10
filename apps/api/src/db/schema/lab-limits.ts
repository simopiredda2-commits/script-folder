import { sql } from 'drizzle-orm';
import {
  check,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { patient } from './patients';
import { appUser } from './users';

/**
 * Il limite di una scheda delle linee guida scelto dal medico per il paziente (D369, punto 2;
 * D374; D445): per esempio l'obiettivo dell'LDL della Nota 13 per la classe di rischio che
 * stabilisce lui. Il programma confronta i valori con questo limite e scrive chi l'ha scelto,
 * quando e da quale fonte; non lo sceglie mai dai dati del paziente.
 *
 * Il limite si salva com'era sulla scheda (segno, numeri, unità, testo, fonte), così una versione
 * nuova della scheda non cambia la scelta fatta. Non si modifica e non si cancella: si toglie, con
 * chi e quando, e se ne sceglie un altro. Uno solo per scheda e paziente alla volta.
 */
export const labLimit = pgTable(
  'lab_limit',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    /** La scheda e la sua versione, la fascia scelta. */
    cardKey: text().notNull(),
    cardVersion: text().notNull(),
    bandKey: text().notNull(),
    operator: text().notNull(),
    low: numeric(),
    high: numeric(),
    unit: text().notNull(),
    /** Il limite come si legge: «< 100 mg/dL»; la fascia: «rischio alto»; la fonte della scheda. */
    label: text().notNull(),
    bandName: text().notNull(),
    source: text().notNull(),
    chosenBy: uuid()
      .notNull()
      .references(() => appUser.id),
    chosenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Chi l'ha tolto e quando: da allora vale solo l'intervallo del referto, o un altro limite. */
    endedBy: uuid().references(() => appUser.id),
    endedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index().on(t.patientId),
    uniqueIndex('lab_limit_active')
      .on(t.patientId, t.cardKey)
      .where(sql`${t.endedAt} is null`),
    check(
      'lab_limit_bounds',
      sql`(${t.operator} = 'tra' and ${t.low} is not null and ${t.high} is not null and ${t.low} < ${t.high})
        or (${t.operator} in ('<', '≤') and ${t.low} is null and ${t.high} is not null)
        or (${t.operator} in ('>', '≥') and ${t.low} is not null and ${t.high} is null)`,
    ),
    check('lab_limit_end', sql`(${t.endedBy} is null) = (${t.endedAt} is null)`),
  ],
);
