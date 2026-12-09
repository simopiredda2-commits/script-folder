import {
  boolean,
  date,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { studio } from './studio';
import { appUser, archive } from './users';

/** Nucleo familiare: per la ricerca per famiglia e per i collegamenti tra assistiti. */
export const family = pgTable('family', {
  id: uuid().primaryKey().defaultRandom(),
  studioId: uuid()
    .notNull()
    .references(() => studio.id),
  label: text().notNull(),
});

export const patientStatus = pgEnum('patient_status', [
  'active',
  'revoked',
  'deceased',
  'temporary',
]);
export const sex = pgEnum('sex', ['M', 'F']);
/** Canali del promemoria della ricetta (Consegna al paziente, R15). */
export const reminderChannel = pgEnum('reminder_channel', [
  'paper',
  'email',
  'pec',
  'sms',
  'messaging_app',
  'phone',
  'fse',
]);

/** Paziente: anagrafica, dati SSN, recapiti, lavoro e stato. */
export const patient = pgTable(
  'patient',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    archiveId: uuid()
      .notNull()
      .references(() => archive.id),
    familyId: uuid().references(() => family.id),
    firstName: text().notNull(),
    lastName: text().notNull(),
    sex: sex().notNull(),
    birthDate: date().notNull(),
    birthPlaceCode: text(),
    birthPlaceName: text(),
    fiscalCode: text().notNull(),
    phone: text(),
    email: text(),
    residenceStreet: text(),
    residenceNumber: text(),
    residenceTown: text(),
    residenceProvince: text(),
    residencePostalCode: text(),
    domicile: text(),
    asl: text(),
    district: text(),
    assistanceType: text(),
    status: patientStatus().notNull().default('active'),
    deceasedOn: date(),
    /** Causa del decesso in ICD. */
    deathCauseIcd: text(),
    /** Cittadini stranieri: tessera europea (TEAM) ed ente estero. */
    foreignHealthCard: text(),
    foreignInstitution: text(),
    occupation: text(),
    employmentCondition: text(),
    /** Email del datore di lavoro per i certificati INPS. */
    employerEmail: text(),
    /** Canale preferito per il promemoria, con recapito e data della scelta (R15). */
    reminderChannel: reminderChannel(),
    reminderContact: text(),
    reminderChannelChosenOn: date(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('patient_studio_fiscal_code_key').on(t.studioId, t.fiscalCode),
    index().on(t.archiveId),
    index().on(t.lastName, t.firstName),
  ],
);

export const dataSource = pgEnum('data_source', ['registry', 'manual']);

/** Scelta e revoca del medico (sincronizzate con l'anagrafe regionale, D302). */
export const patientChoice = pgTable('patient_choice', {
  id: uuid().primaryKey().defaultRandom(),
  patientId: uuid()
    .notNull()
    .references(() => patient.id),
  doctorUserId: uuid()
    .notNull()
    .references(() => appUser.id),
  chosenOn: date().notNull(),
  expiresOn: date(),
  endedOn: date(),
  endReason: text(),
  source: dataSource().notNull(),
  /**
   * Annullamento (D197): i dati dei pazienti non si cancellano. Una scelta che non c'è più
   * nell'anagrafe resta, annullata con il motivo; autore vuoto se l'ha annullata il controllo
   * sull'anagrafe.
   */
  annulledAt: timestamp({ withTimezone: true }),
  annulledBy: uuid().references(() => appUser.id),
  annulReason: text(),
});

/** Esenzione: codice, validità e codice da riportare in ricetta. */
export const exemption = pgTable('exemption', {
  id: uuid().primaryKey().defaultRandom(),
  patientId: uuid()
    .notNull()
    .references(() => patient.id),
  code: text().notNull(),
  validFrom: date().notNull(),
  validTo: date(),
  prescriptionCode: text(),
  source: dataSource().notNull(),
  /** Annullamento, come per le scelte (D197): l'esenzione resta, con data, autore e motivo. */
  annulledAt: timestamp({ withTimezone: true }),
  annulledBy: uuid().references(() => appUser.id),
  annulReason: text(),
});

export const consentStatus = pgEnum('consent_status', ['given', 'refused', 'revoked']);

/**
 * Consensi, compresi quelli alla consultazione del Fascicolo Sanitario Elettronico (DM 7
 * settembre 2023, art. 8): un'espressione per riga; la revoca chiude la riga, un consenso nuovo
 * è una riga nuova.
 */
export const consent = pgTable('consent', {
  id: uuid().primaryKey().defaultRandom(),
  patientId: uuid()
    .notNull()
    .references(() => patient.id),
  kind: text().notNull(),
  /** Per i consensi fuori elenco: che cosa si consente. */
  description: text(),
  status: consentStatus().notNull(),
  givenOn: date(),
  revokedOn: date(),
  /** Chi l'ha espresso, se non il paziente (genitore, tutore, delegato: art. 8, c. 2, 3, 5). */
  expressedBy: text(),
  notes: text(),
  recordedBy: uuid().references(() => appUser.id),
  recordedAt: timestamp({ withTimezone: true }).defaultNow(),
});

/** Delega: chi può ricevere ricette e promemoria per il paziente (R16). */
export const delegation = pgTable('delegation', {
  id: uuid().primaryKey().defaultRandom(),
  patientId: uuid()
    .notNull()
    .references(() => patient.id),
  delegateName: text().notNull(),
  delegateFiscalCode: text(),
  delegatePhone: text(),
  delegateEmail: text(),
  scope: text().notNull(),
  validFrom: date().notNull(),
  validTo: date(),
  revokedOn: date(),
});

/** Il ruolo di un familiare del paziente (D316), con le parole in `@mmg/domain` (`RELATIVE_ROLES`). */
export const relativeRole = pgEnum('relative_role', [
  'mother',
  'father',
  'parent',
  'guardian',
  'support_administrator',
  'curator',
  'relative',
]);

/**
 * Genitori, tutori e familiari di riferimento del paziente (D316, requisito lombardo F1.5), con i
 * recapiti, come dato a sé: le deleghe dicono chi ritira ricette e promemoria, questi dicono chi è
 * la persona e, per il consenso, chi rappresenta il paziente. Non si cancellano: «Togli» scrive
 * chi e quando, e lo storico tiene ogni modifica.
 */
export const patientRelative = pgTable(
  'patient_relative',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    role: relativeRole().notNull(),
    /** La relazione in parole, se serve: «nonna», «madre affidataria». */
    relationship: text(),
    lastName: text().notNull(),
    firstName: text().notNull(),
    fiscalCode: text(),
    phone: text(),
    email: text(),
    /** Amministratore di sostegno con l'assistenza o la rappresentanza in ambito sanitario. */
    healthRepresentation: boolean().notNull().default(false),
    /** Assiste il paziente: chi se ne prende cura ogni giorno (D421). */
    assists: boolean().notNull().default(false),
    /**
     * Incaricato dal paziente di ricevere le informazioni e di esprimere il consenso in sua vece
     * (L. 219/2017, art. 1, c. 3; D421).
     */
    informationDelegate: boolean().notNull().default(false),
    /** Il provvedimento di nomina, per tutore, curatore e amministratore di sostegno. */
    courtOrder: text(),
    validFrom: date(),
    validTo: date(),
    notes: text(),
    createdBy: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp({ withTimezone: true }),
    removedBy: uuid().references(() => appUser.id),
  },
  (t) => [index().on(t.patientId)],
);
