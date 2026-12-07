import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { clinicalEntry } from './clinical';
import { patient } from './patients';
import { therapy } from './therapy';
import { appUser } from './users';

/**
 * Allegato della cartella: referti e documenti in PDF o immagine (D121). Appartiene a una voce
 * sola (D376, D389): una voce clinica (il referto), una terapia, oppure la voce di un farmaco
 * senza terapia o di una visita o di un esame prescritti, riconosciuta dalla sua chiave come la
 * raggruppano i farmaci e le prestazioni prescritti (D152). Il contenuto è in attachment_content e
 * non cambia; qui cambiano solo il nome che si vede e lo stato «tolto», e lo storico resta.
 */
export const attachment = pgTable(
  'attachment',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    entryId: uuid().references(() => clinicalEntry.id),
    therapyId: uuid().references(() => therapy.id),
    /** Farmaco senza terapia o prestazione: «farmaco» o «prestazione». */
    itemKind: text(),
    /** La chiave della voce: aic:…, principio:…, farmaco:…, il codice o descrizione:… (D152). */
    itemKey: text(),
    /** Il nome della voce quando si è allegato il file: per la cronologia e l'esportazione. */
    itemLabel: text(),
    filename: text().notNull(),
    mediaType: text().notNull(),
    sizeBytes: integer().notNull(),
    sha256: text().notNull(),
    storageKey: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Chi l'ha allegato; vuoto per gli allegati di prima (D121). */
    createdBy: uuid().references(() => appUser.id),
    /** «Togli» (D376): esce dall'elenco con il motivo e resta nello storico. */
    removedAt: timestamp({ withTimezone: true }),
    removedBy: uuid().references(() => appUser.id),
    removeReason: text(),
  },
  (t) => [
    index().on(t.patientId),
    index().on(t.entryId),
    index().on(t.therapyId),
    index().on(t.patientId, t.itemKind, t.itemKey),
    check(
      'attachment_one_owner',
      sql`num_nonnulls(${t.entryId}, ${t.therapyId}, ${t.itemKey}) = 1
        and (${t.itemKey} is null) = (${t.itemKind} is null)
        and (${t.itemKey} is null) = (${t.itemLabel} is null)
        and (${t.itemKind} is null or ${t.itemKind} in ('farmaco', 'prestazione'))`,
    ),
    check(
      'attachment_removed',
      sql`(${t.removedAt} is null) = (${t.removedBy} is null)
        and (${t.removedAt} is null) = (${t.removeReason} is null)`,
    ),
  ],
);
