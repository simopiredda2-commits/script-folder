import {
  bigint,
  bigserial,
  boolean,
  customType,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { studio } from './studio';
import { PROGRAM_VERSION } from '@mmg/domain';

/** Byte grezzi (dati cifrati). */
export const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

export const userRole = pgEnum('user_role', [
  'owner_doctor',
  'secretary',
  'substitute_doctor',
  'administrator',
]);
export const userStatus = pgEnum('user_status', ['active', 'suspended']);

/** Utente: nome, ruoli, secondo fattore, stato. */
export const appUser = pgTable(
  'app_user',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    username: text().notNull(),
    displayName: text().notNull(),
    email: text(),
    passwordHash: text().notNull(),
    roles: userRole().array().notNull(),
    status: userStatus().notNull().default('active'),
    /** Segreto TOTP cifrato con la chiave dell'applicazione. */
    totpSecretEnc: bytea(),
    totpEnabledAt: timestamp({ withTimezone: true }),
    /** Ultimo intervallo TOTP usato: lo stesso codice non vale due volte. */
    totpLastStep: bigint({ mode: 'number' }),
    /**
     * Password sbagliate di seguito all'accesso: le sbaglia anche chi conosce solo il nome utente,
     * quindi il conto si blocca solo alla soglia alta dello studio (D188).
     */
    failedLogins: integer().notNull().default(0),
    /**
     * Codici a 6 cifre sbagliati di seguito (all'accesso e allo sblocco della sessione) e password
     * attuali sbagliate nel cambio della password: li sbaglia solo chi ha già la password o una
     * sessione, e il conto si blocca alla soglia bassa dello studio (D188).
     */
    failedCodes: integer().notNull().default(0),
    lockedUntil: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /**
     * Password temporanea data dall'amministratore: al primo accesso va cambiata prima di ogni
     * altra cosa (tappa 14).
     */
    mustChangePassword: boolean().notNull().default(false),
    passwordChangedAt: timestamp({ withTimezone: true }),
    /**
     * Conferma di un medico titolare (tappa 14): un utente con un ruolo che apre dati dei
     * pazienti, creato dall'amministratore o a cui l'amministratore aggiunge quel ruolo, non entra
     * finché un titolare attivo dello studio non lo conferma. Colonna esplicita: gli utenti di
     * prima, dei dati dimostrativi e delle prove non sono in attesa. Conferme e rifiuti vanno nel
     * registro delle azioni di amministrazione (qui niente storico: la riga ha l'impronta della
     * password e il segreto del secondo fattore).
     */
    awaitingConfirmation: boolean().notNull().default(false),
    /** Chi ha chiesto la conferma (l'amministratore che ha creato o cambiato l'utente) e quando. */
    confirmationRequestedBy: uuid().references((): AnyPgColumn => appUser.id),
    confirmationRequestedAt: timestamp({ withTimezone: true }),
    /**
     * Alla conferma il titolare riceve una password temporanea nuova, da consegnare di persona, e
     * il secondo fattore si riattiva: per gli utenti nuovi e per chi prima non aveva ruoli con i
     * dati dei pazienti, di cui l'amministratore può conoscere le credenziali.
     */
    confirmationIssuesPassword: boolean().notNull().default(false),
    /** Il titolare che ha confermato l'ultima richiesta, e quando. */
    confirmedBy: uuid().references((): AnyPgColumn => appUser.id),
    confirmedAt: timestamp({ withTimezone: true }),
    /**
     * Sospeso da chi gestisce il servizio, sul server (`pnpm utente:ripristina --sospendi` o
     * `--rifiuta`): dal programma non si riattiva, lo riattiva solo il server (`--riattiva`), che
     * toglie il segno. Vale solo mentre l'utente è sospeso (tappa 14, revisione dei poteri
     * dell'amministratore, problema 7).
     */
    suspendedByService: boolean().notNull().default(false),
    /**
     * Identità digitale collegata dall'utente stesso (D189): il codice fiscale che SPID o CIE
     * hanno riconosciuto, a sessione aperta e con il codice a 6 cifre. Serve a chi non ha un
     * profilo di medico (la segreteria) per ripristinare da sé le credenziali; per il medico vale
     * il codice fiscale del suo profilo. L'amministratore non lo scrive.
     */
    identityFiscalCode: text(),
    identityLinkedAt: timestamp({ withTimezone: true }),
    /**
     * L'ultima versione di cui l'utente ha letto le «Novità» (D406). Un utente nuovo comincia dalla
     * versione in cui è creato, senza la storia di prima. Vuota solo per chi c'era prima delle
     * «Novità»: vede quelle dei rilasci dal giorno della sua creazione.
     */
    releaseNotesSeen: text().$defaultFn(() => PROGRAM_VERSION),
  },
  (t) => [uniqueIndex('app_user_username_key').on(t.username)],
);

/**
 * Profilo del medico: codice regionale, ASL, intestazioni, timbro. Le credenziali dei servizi
 * esterni stanno in `service_credential` (D100).
 */
export const doctorProfile = pgTable('doctor_profile', {
  userId: uuid()
    .primaryKey()
    .references(() => appUser.id),
  regionalCode: text(),
  /** Codice fiscale del medico: va sul promemoria (DM 2 novembre 2011, allegato 2, campo 20). */
  fiscalCode: text(),
  /**
   * Correzione del codice fiscale proposta dall'amministratore (D181): resta in sospeso, e vale
   * quello di prima, finché il medico non la conferma dal programma.
   */
  pendingFiscalCode: text(),
  pendingFiscalCodeBy: uuid().references(() => appUser.id),
  pendingFiscalCodeAt: timestamp({ withTimezone: true }),
  asl: text(),
  /**
   * Codice dell'ASL presso cui opera il medico, tre cifre dell'elenco del Ministero (D267): entra
   * nel codice con cui il programma si presenta ai servizi della regione, dove il pacchetto della
   * regione lo chiede (`client_id`, `X-Gestionale`; D266, D301). `asl` resta il nome, come lo
   * scrive lo studio.
   */
  aslCode: text(),
  headerText: text(),
  stampText: text(),
  /** Nome e cognome separati, come li vuole il Profilo Sanitario Sintetico (tappa 11). */
  firstName: text(),
  lastName: text(),
  /** Recapiti di studio: il Profilo Sanitario Sintetico ne vuole almeno uno (tappa 11). */
  phone: text(),
  email: text(),
  pec: text(),
  /**
   * Dati della ricetta bianca elettronica (specifiche del Sistema TS del 12/11/2026, D447): il
   * numero di iscrizione all'albo come lo scrive il medico (numIscrizAlbo), la lettera della
   * specializzazione delle sue credenziali del Sistema TS (codSpecializzazione: F per il medico di
   * medicina generale) e la specializzazione clinica in parole (specialClinica), facoltativa:
   * va nel messaggio se c'è; non apre i farmaci a prescrizione limitativa (D448). Li scrive il medico.
   */
  orderNumber: text(),
  tsSpecialization: text(),
  clinicalSpecialization: text(),
  /**
   * Impaginazione dei certificati dai modelli, scelta dal medico (tappa 13): carattere standard
   * del PDF, dimensione, allineamento dell'intestazione (`headerText`, una riga per riga), margini,
   * luogo proposto per «luogo e data». Il timbro è `stampText`.
   */
  printFont: text().notNull().default('sans'),
  printFontSize: integer().notNull().default(11),
  printHeaderAlign: text().notNull().default('left'),
  printMarginMm: integer().notNull().default(20),
  printPlace: text(),
  /**
   * Primo numero dei certificati di infortunio all'INAIL (D318): l'identificativo è un progressivo
   * del medico che l'INAIL non accetta due volte. Chi ne ha già mandati con un altro programma
   * mette qui il numero dopo l'ultimo usato; vuoto vale 1.
   */
  workInjuryFirstNumber: integer(),
});

/** Archivio dei pazienti di un medico titolare. In medicina di gruppo ce n'è uno per titolare. */
export const archive = pgTable('archive', {
  id: uuid().primaryKey().defaultRandom(),
  studioId: uuid()
    .notNull()
    .references(() => studio.id),
  ownerUserId: uuid()
    .notNull()
    .references(() => appUser.id),
  name: text().notNull(),
  /**
   * Il titolare decide che cosa vede la segreteria del suo archivio, oltre ad anagrafica e
   * terapie non riservate (D30). Spenti per difetto; da confermare con il consulente privacy.
   */
  secretaryCanReadDiary: boolean().notNull().default(false),
  secretaryCanReadSummary: boolean().notNull().default(false),
  /**
   * Le voci del nomenclatore dei presidi (allegato 2, gruppo 04.49) che il titolare considera
   * medicazioni avanzate: per quelle vale la regola dello specialista (D123, D237).
   */
  advancedDressingCodes: text().array().notNull().default([]),
});

export const grantKind = pgEnum('grant_kind', ['substitution', 'group_colleague']);

/** Autorizzazione di un medico su un archivio non suo: sostituzione o medicina di gruppo. */
export const archiveGrant = pgTable('archive_grant', {
  id: uuid().primaryKey().defaultRandom(),
  archiveId: uuid()
    .notNull()
    .references(() => archive.id),
  granteeUserId: uuid()
    .notNull()
    .references(() => appUser.id),
  kind: grantKind().notNull(),
  validFrom: timestamp({ withTimezone: true }).notNull(),
  validTo: timestamp({ withTimezone: true }).notNull(),
  reason: text().notNull(),
  grantedBy: uuid()
    .notNull()
    .references(() => appUser.id),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp({ withTimezone: true }),
});

export const secretaryArchiveDecision = pgEnum('secretary_archive_decision', [
  'confermata',
  'rifiutata',
  'da_confermare',
]);

/**
 * Segreteria e archivio (D181): in medicina di gruppo ogni titolare conferma la segreteria per il
 * suo archivio. Ogni riga è una decisione e non si cambia: vale l'ultima. Senza righe, o con
 * l'ultima «da confermare» (per esempio quando il ruolo di segreteria torna), la segreteria non
 * vede l'archivio finché il titolare non la conferma. `decidedBy` è vuoto per le decisioni prese
 * fuori dal programma (la migrazione che ha introdotto la regola).
 */
export const archiveSecretary = pgTable(
  'archive_secretary',
  {
    seq: bigserial({ mode: 'number' }).primaryKey(),
    archiveId: uuid()
      .notNull()
      .references(() => archive.id),
    userId: uuid()
      .notNull()
      .references(() => appUser.id),
    decision: secretaryArchiveDecision().notNull(),
    decidedBy: uuid().references(() => appUser.id),
    decidedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.archiveId, t.userId, t.seq)],
);

/** Sessione di lavoro su una postazione. Il token è conservato solo come impronta. */
export const session = pgTable(
  'session',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => appUser.id),
    tokenHash: text().notNull(),
    workstation: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastActivityAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    lockedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (t) => [uniqueIndex('session_token_hash_key').on(t.tokenHash), index().on(t.userId)],
);

export const challengePurpose = pgEnum('challenge_purpose', ['second_factor', 'enroll']);

/** Passo intermedio dell'accesso: password giusta, secondo fattore ancora da verificare. */
export const authChallenge = pgTable(
  'auth_challenge',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => appUser.id),
    tokenHash: text().notNull(),
    purpose: challengePurpose().notNull(),
    workstation: text().notNull(),
    /** Segreto TOTP proposto durante l'attivazione, cifrato. */
    pendingSecretEnc: bytea(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    /**
     * Codici provati su questo passaggio, giusti o sbagliati: ogni codice si conta prima di
     * guardarlo, in un solo comando, e arrivati ai tentativi dello studio il passaggio non ne
     * guarda altri (tappa 14, seconda revisione dei poteri dell'amministratore: con le richieste
     * in parallelo il conto dopo la verifica lasciava passare centinaia di codici). La colonna si
     * chiama ancora `failed_codes` dalla migrazione 0025, quando contava solo i codici sbagliati.
     */
    triedCodes: integer('failed_codes').notNull().default(0),
  },
  (t) => [uniqueIndex('auth_challenge_token_hash_key').on(t.tokenHash)],
);
