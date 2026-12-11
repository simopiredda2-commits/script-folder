import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { clinicalEntry } from './clinical';
import { disabilityCertificate } from './disability-certificate';
import { patient } from './patients';
import { therapy } from './therapy';
import { appUser } from './users';

/**
 * Allegato della cartella: referti e documenti in PDF o immagine (D121). Appartiene a una voce
 * sola (D376, D389): una voce clinica (il referto), una terapia, oppure la voce di un farmaco
 * senza terapia o di una visita o di un esame prescritti, riconosciuta dalla sua chiave come la
 * raggruppano i farmaci e le prestazioni prescritti (D152), oppure un certificato medico
 * introduttivo inviato, di cui è un documento dell'invio (D437). Il contenuto è in
 * attachment_content e non cambia; qui cambiano solo il nome che si vede e lo stato «tolto», e lo
 * storico resta.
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
    /**
     * Il certificato medico introduttivo inviato di cui il file è un documento dell'invio (D437):
     * il certificato scaricato dal servizio dell'INPS o la ricevuta firmata dal paziente.
     */
    disabilityCertificateId: uuid().references(() => disabilityCertificate.id),
    /** «inps_certificate» o «signed_receipt»: uno solo non tolto per certificato. */
    disabilityCertificateRole: text(),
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
    /**
     * «Sposta in un'altra cartella» (D394, punto 5; D397): quando e chi l'ha portato in questa
     * cartella da quella di un altro paziente. La cartella di prima non si dice.
     */
    movedAt: timestamp({ withTimezone: true }),
    movedBy: uuid().references(() => appUser.id),
  },
  (t) => [
    index().on(t.patientId),
    index().on(t.entryId),
    index().on(t.therapyId),
    index().on(t.patientId, t.itemKind, t.itemKey),
    index().on(t.disabilityCertificateId),
    uniqueIndex('attachment_sending_document_open')
      .on(t.disabilityCertificateId, t.disabilityCertificateRole)
      .where(sql`${t.disabilityCertificateId} is not null and ${t.removedAt} is null`),
    check(
      'attachment_one_owner',
      sql`num_nonnulls(${t.entryId}, ${t.therapyId}, ${t.itemKey}, ${t.disabilityCertificateId}) = 1
        and (${t.itemKey} is null) = (${t.itemKind} is null)
        and (${t.itemKey} is null) = (${t.itemLabel} is null)
        and (${t.itemKind} is null or ${t.itemKind} in ('farmaco', 'prestazione'))
        and (${t.disabilityCertificateId} is null) = (${t.disabilityCertificateRole} is null)
        and (${t.disabilityCertificateRole} is null
          or ${t.disabilityCertificateRole} in ('inps_certificate', 'signed_receipt'))`,
    ),
    check(
      'attachment_removed',
      sql`(${t.removedAt} is null) = (${t.removedBy} is null)
        and (${t.removedAt} is null) = (${t.removeReason} is null)`,
    ),
    check('attachment_moved', sql`(${t.movedAt} is null) = (${t.movedBy} is null)`),
  ],
);

/**
 * La traccia di un documento tolto dalla cartella del paziente sbagliato (D394, punto 5; D397):
 * «Documento tolto: era di un altro paziente», chi, quando e il motivo, sulla voce dove stava.
 * Senza il file e senza i dati dell'altro paziente: il documento è andato nella cartella giusta,
 * oppure si è cancellato perché il paziente giusto non è fra gli assistiti dello studio, e le due
 * cartelle le tiene il registro degli accessi. Non cambia e non si cancella.
 */
export const attachmentTrace = pgTable(
  'attachment_trace',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    /** L'allegato tolto: serve alla porta del database e non si mostra mai. */
    attachmentId: uuid().notNull(),
    /** La voce dove stava, come per l'allegato: la terapia, oppure il tipo e la chiave. */
    therapyId: uuid().references(() => therapy.id),
    itemKind: text(),
    itemKey: text(),
    itemLabel: text(),
    removedAt: timestamp({ withTimezone: true }).notNull(),
    removedBy: uuid()
      .notNull()
      .references(() => appUser.id),
    removeReason: text().notNull(),
  },
  (t) => [
    index().on(t.patientId),
    index().on(t.attachmentId),
    check(
      'attachment_trace_one_owner',
      sql`num_nonnulls(${t.therapyId}, ${t.itemKey}) = 1
        and (${t.itemKey} is null) = (${t.itemKind} is null)
        and (${t.itemKey} is null) = (${t.itemLabel} is null)
        and (${t.itemKind} is null or ${t.itemKind} in ('farmaco', 'prestazione'))`,
    ),
  ],
);

/**
 * La segnalazione della segreteria (D394, punto 5; D397): l'allegato è di un altro paziente. Lo
 * sposta il medico (regola 5), oppure chiude la segnalazione: «È di questo paziente». Una aperta
 * per allegato; si chiude una volta sola, e non si cancella.
 */
export const attachmentFlag = pgTable(
  'attachment_flag',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    /** Senza vincolo: l'allegato cancellato perché di chi non è assistito lascia la segnalazione. */
    attachmentId: uuid().notNull(),
    flaggedAt: timestamp({ withTimezone: true }).notNull(),
    flaggedBy: uuid()
      .notNull()
      .references(() => appUser.id),
    closedAt: timestamp({ withTimezone: true }),
    closedBy: uuid().references(() => appUser.id),
  },
  (t) => [
    index().on(t.patientId, t.attachmentId),
    uniqueIndex('attachment_flag_open')
      .on(t.patientId, t.attachmentId)
      .where(sql`${t.closedAt} is null`),
    check('attachment_flag_closed', sql`(${t.closedAt} is null) = (${t.closedBy} is null)`),
  ],
);

/**
 * La scelta su un documento messo sulla voce (D472): resta da analizzare dal medico, oppure si
 * chiude con i dati in cartella. La fa la segreteria o il medico, quando allega; il programma non
 * sceglie e non preseleziona. Il segno «da analizzare» lo toglie solo un medico, con una scelta:
 * «Dati in cartella» oppure «Analizzato»; aprire il file non basta. Una riga per documento; si
 * chiude una volta sola e segue il documento quando lo si sposta nella cartella giusta (D397).
 */
export const attachmentReview = pgTable(
  'attachment_review',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    /** Senza vincolo, come la segnalazione: il documento cancellato perché di chi non è assistito. */
    attachmentId: uuid().notNull(),
    /** «for_doctor»: da analizzare dal medico; «data_in_record»: chiuso con i dati in cartella. */
    route: text().notNull(),
    chosenAt: timestamp({ withTimezone: true }).notNull(),
    chosenBy: uuid()
      .notNull()
      .references(() => appUser.id),
    closedAt: timestamp({ withTimezone: true }),
    closedBy: uuid().references(() => appUser.id),
    /** La scelta del medico che toglie il segno: «data_in_record» oppure «analyzed». */
    outcome: text(),
  },
  (t) => [
    uniqueIndex().on(t.attachmentId),
    index().on(t.patientId),
    check(
      'attachment_review_form',
      sql`${t.route} in ('for_doctor', 'data_in_record')
        and (${t.outcome} is null or ${t.outcome} in ('data_in_record', 'analyzed'))
        and (${t.closedAt} is null) = (${t.closedBy} is null)
        and (${t.closedAt} is null) = (${t.outcome} is null)
        and (${t.route} = 'for_doctor' or ${t.closedAt} is null)`,
    ),
  ],
);
