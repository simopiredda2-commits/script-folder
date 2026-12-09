import { sql } from 'drizzle-orm';
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { patient } from './patients';
import { appUser, archive } from './users';

/** Stati della scheda di morte nel programma (packages/domain, `deathCertificateTransition`). */
export const deathCertificateStatus = pgEnum('death_certificate_status', [
  'draft',
  'delivered',
  'discarded',
]);

/**
 * Scheda di morte dell'ISTAT (D430): la denuncia della causa di morte al comune, entro 24 ore
 * dall'accertamento del decesso (DPR 285/1990, art. 1), sul modello di carta D4 o D4bis. Il medico
 * la scrive nella cartella, il programma la controlla e prepara i dati della parte A; il medico
 * consegna il modello e qui registra quando e a chi. Le colonne tengono quello che serve a cercare;
 * il resto sta in `content`. Una sola scheda non scartata per persona. Storico e divieto di
 * cancellazione come gli altri dati dei pazienti: una bozza mai consegnata si scarta con il motivo.
 */
export const deathCertificate = pgTable(
  'death_certificate',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    archiveId: uuid()
      .notNull()
      .references(() => archive.id),
    /** Il medico che dichiara le cause: la scheda è sua. */
    doctorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    status: deathCertificateStatus().notNull().default('draft'),
    /** DeathCertificateInput. */
    content: jsonb().notNull(),
    /** Quando è stato accertato il decesso: da qui le 24 ore, per «Oggi». */
    ascertainedAt: timestamp({ withTimezone: true }),
    /** La consegna del modello di carta: quando e a chi. */
    deliveredAt: timestamp({ withTimezone: true }),
    deliveredTo: text(),
    deliveryRecordedAt: timestamp({ withTimezone: true }),
    deliveryRecordedBy: uuid().references(() => appUser.id),
    /** Le comunicazioni all'ASL dopo la consegna: { il, testo, registrataIl, registrataDa }. */
    aslNotices: jsonb().notNull().default([]),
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
    index().on(t.doctorUserId, t.status),
    uniqueIndex('death_certificate_one_per_patient')
      .on(t.patientId)
      .where(sql`${t.status} <> 'discarded'`),
    index().on(t.patientId),
  ],
);
