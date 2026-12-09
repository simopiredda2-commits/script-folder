import { index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { patient } from './patients';
import { appUser, archive } from './users';

/**
 * Stati del certificato medico introduttivo nel programma (packages/domain,
 * `disabilityCertificateTransition`).
 */
export const disabilityCertificateStatus = pgEnum('disability_certificate_status', [
  'draft',
  'sent',
  'discarded',
]);

/**
 * Certificato medico introduttivo per il riconoscimento della condizione di disabilità (D.Lgs.
 * 62/2024, art. 8; D427). Il medico lo scrive nella cartella, il programma lo controlla e prepara
 * la scheda nell'ordine dei passaggi del servizio dell'INPS; il medico lo inserisce nel servizio e
 * qui registra il numero che l'INPS gli dà e quando. Le colonne tengono quello che serve a cercare;
 * il resto sta in `content`. Storico e divieto di cancellazione come gli altri dati dei pazienti:
 * una bozza mai inviata si scarta con il motivo.
 */
export const disabilityCertificate = pgTable(
  'disability_certificate',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    archiveId: uuid()
      .notNull()
      .references(() => archive.id),
    /** Il medico certificatore: il certificato è suo. */
    doctorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    status: disabilityCertificateStatus().notNull().default('draft'),
    /** DisabilityCertificateInput. */
    content: jsonb().notNull(),
    /** Il numero del certificato che dà il servizio dell'INPS, e quando è stato inviato. */
    inpsNumber: text(),
    sentAt: timestamp({ withTimezone: true }),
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
