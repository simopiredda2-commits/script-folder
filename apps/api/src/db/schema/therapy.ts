import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { clinicalEntry, entryStatus } from './clinical';
import { patient } from './patients';
import { appUser } from './users';

/** Piano terapeutico: farmaco, concessione, scadenza, centro, confezioni autorizzate. */
export const therapeuticPlan = pgTable('therapeutic_plan', {
  id: uuid().primaryKey().defaultRandom(),
  patientId: uuid()
    .notNull()
    .references(() => patient.id),
  drugAic: text(),
  drugName: text().notNull(),
  activeIngredient: text(),
  grantedOn: date().notNull(),
  expiresOn: date().notNull(),
  center: text(),
  specialist: text(),
  packsAuthorized: integer(),
  posologyText: text(),
  /** Piano su carta, dove la regione non ha ancora quello elettronico (es. Nota 85). */
  paperOnly: boolean().notNull().default(false),
  /** Come la terapia riservata: visibile solo al medico (tappa 9). */
  reserved: boolean().notNull().default(false),
  notes: text(),
  /** I piani non si cancellano: si annullano con un motivo (tappa 9). */
  status: entryStatus().notNull().default('active'),
  annulledAt: timestamp({ withTimezone: true }),
  annulledBy: uuid().references(() => appUser.id),
  annulReason: text(),
  createdBy: uuid().references(() => appUser.id),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }),
});

export const therapyKind = pgEnum('therapy_kind', ['chronic', 'as_needed', 'cycle']);
export const therapyStatus = pgEnum('therapy_status', ['active', 'suspended', 'ended']);

/**
 * Terapia: la scheda in tre parti dei requisiti (il farmaco, come si prende, come va in
 * ricetta) con le sue opzioni. I dati del farmaco sono una copia presa dalla banca dati al
 * momento della scelta.
 */
export const therapy = pgTable('therapy', {
  id: uuid().primaryKey().defaultRandom(),
  patientId: uuid()
    .notNull()
    .references(() => patient.id),
  // Il farmaco
  drugAic: text(),
  drugName: text().notNull(),
  activeIngredient: text(),
  atc: text(),
  drugClass: text(),
  equivalenceGroup: text(),
  dpc: boolean().notNull().default(false),
  // Come si prende
  dose: text(),
  doseUnit: text(),
  frequency: text(),
  timeOfDay: text(),
  route: text(),
  /** Unità al giorno, per il contatore delle confezioni (R11). */
  unitsPerDay: text(),
  kind: therapyKind().notNull(),
  startOn: date().notNull(),
  endOn: date(),
  // Come va in ricetta
  packsPerPrescription: integer().notNull().default(1),
  indicationEntryId: uuid().references(() => clinicalEntry.id),
  habitualExemptionCode: text(),
  aifaNote: text(),
  therapeuticPlanId: uuid().references(() => therapeuticPlan.id),
  suggestedByName: text(),
  suggestedByFacility: text(),
  suggestedOn: date(),
  patientInstructions: text(),
  /** Note del medico sulla terapia (D376): non vanno al paziente né in ricetta. */
  doctorNotes: text(),
  /** Promemoria sulla terapia, come sulle voci della cartella (D314, D376). */
  reminderOn: date(),
  reminderDoneAt: timestamp({ withTimezone: true }),
  reminderDoneBy: uuid().references(() => appUser.id),
  // Opzioni (Scheda della terapia)
  important: boolean().notNull().default(false),
  reserved: boolean().notNull().default(false),
  notReimbursable: boolean().notNull().default(false),
  byActiveIngredient: boolean().notNull().default(false),
  notSubstitutable: boolean().notNull().default(false),
  notSubstitutableReason: text(),
  /** Codice della motivazione di non sostituibilità, da 1 a 4 (linee guida del Sistema TS; D273). */
  notSubstitutableCode: text(),
  multiPrescription: boolean().notNull().default(false),
  suggestedS: boolean().notNull().default(false),
  hospitalH: boolean().notNull().default(false),
  // Stato
  status: therapyStatus().notNull().default('active'),
  suspendedReason: text(),
  createdBy: uuid()
    .notNull()
    .references(() => appUser.id),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Da dove viene l'INR di un controllo della TAO (D422). */
export const inrSource = pgEnum('inr_source', ['lab', 'studio', 'patient']);
/** In che cosa il medico scrive le dosi della TAO: compresse (anche frazioni) o milligrammi. */
export const anticoagulantDoseUnit = pgEnum('anticoagulant_dose_unit', ['tablet', 'mg']);

/** Una dose della TAO: il giorno e la dose come la scrive il medico («1/2», «3/4», «5»). */
export interface AnticoagulantDose {
  on: string;
  dose: string;
}

/**
 * Un controllo della terapia anticoagulante orale (D422), una voce clinica: il farmaco (la terapia
 * del paziente, o il nome scritto dal medico), l'INR con da dove viene e l'esame del referto, se
 * c'è, l'intervallo scritto dal medico, le dosi di ogni giorno fino al prossimo controllo e il
 * giorno del prossimo controllo. Tutto lo scrive il medico: il programma non propone la dose. Sta
 * qui, accanto alla terapia, perché la terapia sta in questo file e lo schema delle voci non la
 * importa.
 */
export const anticoagulationDetail = pgTable(
  'anticoagulation_detail',
  {
    entryId: uuid()
      .primaryKey()
      .references(() => clinicalEntry.id),
    therapyId: uuid().references(() => therapy.id),
    drugName: text().notNull(),
    inr: numeric().notNull(),
    inrSource: inrSource().notNull(),
    /** L'esame del referto da cui viene l'INR: una voce «lab_result» dello stesso paziente. */
    labResultEntryId: uuid().references(() => clinicalEntry.id),
    targetLow: numeric(),
    targetHigh: numeric(),
    doseUnit: anticoagulantDoseUnit().notNull(),
    doses: jsonb().$type<AnticoagulantDose[]>().notNull(),
    nextControlOn: date().notNull(),
  },
  (t) => [
    check('anticoagulation_detail_inr', sql`${t.inr} > 0`),
    check(
      'anticoagulation_detail_target',
      sql`(${t.targetLow} IS NULL) = (${t.targetHigh} IS NULL) AND (${t.targetLow} IS NULL OR ${t.targetLow} < ${t.targetHigh})`,
    ),
    check(
      'anticoagulation_detail_lab',
      sql`${t.labResultEntryId} IS NULL OR ${t.inrSource} = 'lab'`,
    ),
  ],
);
