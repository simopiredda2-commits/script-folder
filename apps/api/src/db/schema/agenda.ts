import { sql } from 'drizzle-orm';
import {
  check,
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
import { studio } from './studio';
import { appUser } from './users';

export const appointmentKind = pgEnum('appointment_kind', ['office', 'home', 'televisit']);
export const appointmentStatus = pgEnum('appointment_status', [
  'booked',
  'done',
  'cancelled',
  'no_show',
]);

/** Da dove arriva un appuntamento o una richiesta: dallo studio, o dall'app dello studio (D451). */
export const recordSource = pgEnum('record_source', ['studio', 'app']);

/**
 * Appuntamento: visite in studio, domicili e televisite. Senza paziente è un impegno del medico,
 * con la nota che dice quale (D440). Chi prenota, chi cambia per ultimo e quando restano
 * sull'appuntamento; ogni cambiamento con un paziente va anche nel suo registro.
 */
export const appointment = pgTable(
  'appointment',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    patientId: uuid().references(() => patient.id),
    doctorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    kind: appointmentKind().notNull(),
    status: appointmentStatus().notNull().default('booked'),
    notes: text(),
    /** Perché è stato annullato, se chi annulla lo scrive (D440). */
    cancelReason: text(),
    /** Chi l'ha prenotato; vuoto se l'ha prenotato il paziente nell'app (D451). */
    createdBy: uuid().references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }),
    updatedBy: uuid().references(() => appUser.id),
    source: recordSource().notNull().default('studio'),
    /** L'appuntamento nel calendario dell'app, che con il collegamento acceso è quello vero. */
    externalId: text(),
  },
  (t) => [
    index().on(t.doctorUserId, t.startsAt),
    uniqueIndex('appointment_external_id_key')
      .on(t.studioId, t.externalId)
      .where(sql`${t.externalId} is not null`),
    check('appointment_ends_after_start', sql`${t.endsAt} > ${t.startsAt}`),
    check('appointment_cancel_reason', sql`${t.cancelReason} is null or ${t.status} = 'cancelled'`),
  ],
);

export const requestKind = pgEnum('patient_request_kind', [
  'therapy_repeat',
  'certificate',
  'appointment',
  'other',
  /** L'impegnativa per una visita o un esame chiesto dallo specialista (dall'app, D451). */
  'referral',
]);

/** Un allegato della richiesta che resta nell'app finché il medico non lo tiene in cartella. */
export interface AppRequestAttachment {
  id: string;
  nome: string;
  tipo: string;
  byte: number;
  /** La voce della cartella in cui il medico l'ha tenuto, se l'ha tenuto. */
  voceId?: string;
  /**
   * Il primo medico che l'ha aperto o tenuto in cartella (D471): finché manca, la richiesta
   * ricorda di farlo vedere al medico. Nome com'era in quel momento, e l'ora in ISO.
   */
  vistoDa?: string;
  vistoDaId?: string;
  vistoIl?: string;
  /**
   * La scelta sul documento (D472), della segreteria o del medico: resta da analizzare dal medico,
   * oppure si chiude con i dati in cartella. Nome com'era in quel momento, e l'ora in ISO.
   */
  scelta?: { strada: 'medico' | 'cartella'; da: string; daId: string; il: string };
  /** Il medico che ha tolto il segno «da analizzare», con la sua scelta (D472). */
  analisi?: { esito: 'cartella' | 'analizzato'; da: string; daId: string; il: string };
  /** Il documento messo sulla voce di un farmaco, di una visita o di un esame (D376, D472). */
  allegatoId?: string;
  voce?: string;
  /** La lettura del referto preparata da questo documento, per il medico (D371, D472). */
  letturaId?: string;
}
/**
 * Gli stati della richiesta, come in Ready! (D461): da trattare, per il medico, in attesa del
 * paziente, trattata, non accolta. La presa in carico non è uno stato: è chi e quando.
 */
export const requestStatus = pgEnum('patient_request_status', [
  'open',
  'for_doctor',
  'waiting_patient',
  'done',
  'rejected',
]);

/** Un messaggio della conversazione dopo il testo della richiesta (D461). */
export interface RequestMessage {
  /** L'identificativo del messaggio nell'app, per quelli che vengono da lì. */
  id?: string;
  da: 'paziente' | 'studio';
  /** Chi ha scritto, come si mostra; vuoto per il paziente stesso. */
  autore: string | null;
  testo: string;
  /** ISO 8601. */
  il: string;
}

/**
 * Che cosa ha preparato il pulsante dell'IA da una richiesta (D462): le bozze di ricetta per il
 * medico, chi le ha fatte preparare e quando. Serve a non prepararle due volte.
 */
export interface RequestAssist {
  /** ISO 8601. */
  il: string;
  da: string;
  ricette: string[];
  farmaci: string[];
  /**
   * Le visite e gli esami già prescritti scelti per l'impegnativa (D464): dalla segreteria per il
   * medico («scelte»), o messi dal medico nella ricetta specialistica in corso («in_ricetta»).
   */
  prestazioni?: { codice: string; descrizione: string }[];
  esito?: 'scelte' | 'in_ricetta';
}

/**
 * Richiesta del paziente: ripetizione di terapie, certificati, appuntamenti. La registra la
 * segreteria o il medico (`createdBy`); senza chi la registra viene da fuori, come Ready!. Una
 * richiesta di appuntamento prenotata porta all'appuntamento (D440).
 */
export const patientRequest = pgTable(
  'patient_request',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    kind: requestKind().notNull(),
    text: text(),
    status: requestStatus().notNull().default('open'),
    outcome: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid().references(() => appUser.id),
    handledBy: uuid().references(() => appUser.id),
    handledAt: timestamp({ withTimezone: true }),
    appointmentId: uuid().references(() => appointment.id),
    source: recordSource().notNull().default('studio'),
    /** L'identificativo della richiesta nell'app (D451). */
    externalId: text(),
    /** Gli allegati che restano nell'app: nome, tipo e grandezza, senza il contenuto. */
    appAttachments: jsonb().$type<AppRequestAttachment[]>(),
    /** La risposta mandata all'app (solo testo, D450): quando, o perché non è arrivata. */
    replySentAt: timestamp({ withTimezone: true }),
    replyError: text(),
    /** Presa in carico (D461): chi e quando; lo stato non cambia. */
    takenBy: uuid().references(() => appUser.id),
    takenAt: timestamp({ withTimezone: true }),
    /** Entro quando trattarla, come dice l'app (D461); le richieste registrate nello studio no. */
    dueAt: timestamp({ withTimezone: true }),
    /** Chi l'ha scritta nell'app, se non è il paziente: un familiare, chi lo assiste (D461). */
    writtenBy: text(),
    /** La conversazione dopo il testo: domande dello studio e risposte del paziente (D461). */
    messages: jsonb().$type<RequestMessage[]>(),
    /** Le ricette preparate con il pulsante dell'IA, da convalidare dal medico (D462). */
    assisted: jsonb().$type<RequestAssist[]>(),
  },
  (t) => [
    index().on(t.patientId),
    // L'identificativo è dell'app di uno studio: unico con il paziente, non fra tutti gli studi.
    uniqueIndex('patient_request_external_id_key')
      .on(t.externalId, t.patientId)
      .where(sql`${t.externalId} is not null`),
    check('patient_request_app_source', sql`(${t.source} = 'app') = (${t.externalId} is not null)`),
    check(
      'patient_request_outcome',
      sql`${t.status} <> 'rejected' or coalesce(btrim(${t.outcome}), '') <> ''`,
    ),
  ],
);
