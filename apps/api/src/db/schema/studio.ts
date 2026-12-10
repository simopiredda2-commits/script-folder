import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/** Tipo di studio: medico singolo o medicina di gruppo (più titolari, archivi separati). */
export const studioKind = pgEnum('studio_kind', ['single', 'group']);

/**
 * Tipo di struttura del tracciato dell'organizzazione del SIAP (specifiche funzionali del
 * Ministero, versione 1.3, § 3.10; D289): le chiavi di `STRUCTURE_TYPES` di `@mmg/domain`, nello
 * stesso ordine (una prova lo controlla). Codici e descrizioni del Ministero sono un dato.
 */
export const structureType = pgEnum('structure_type', [
  'gp_office',
  'pediatric_office',
  'aft',
  'uccp',
  'community_house',
  'out_of_hours',
  'tourist_service',
  'semi_residential',
  'residential',
]);

/** Studio medico: tutti i dati sono separati per studio. */
export const studio = pgTable(
  'studio',
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    address: text(),
    /**
     * Regione o provincia autonoma per l'intestazione del promemoria («SERVIZIO SANITARIO
     * NAZIONALE – REGIONE …», DM 2 novembre 2011, allegato 2, campo 1): il nome, senza «REGIONE».
     */
    regionName: text(),
    kind: studioKind().notNull().default('single'),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /**
     * Blocco della sessione dopo «pochi minuti» di inattività: 5, scelti da Simone alla prima
     * fermata (D29). Vuoto = blocco non attivo.
     */
    idleLockMinutes: integer().default(5),
    /**
     * Password sbagliate di seguito prima del blocco del conto: la soglia alta (D181, D188). Le
     * sbaglia anche chi conosce solo il nome utente: prima del blocco valgono le attese per indirizzo
     * e postazione (auth/login-sources.ts). 50: confermato alla fermata dopo la tappa 17 (D191).
     */
    maxFailedLogins: integer().default(50),
    /**
     * Codici a 6 cifre sbagliati di seguito, all'accesso e allo sblocco della sessione, e password
     * attuali sbagliate nel cambio della password, prima del blocco del conto: 5, la soglia scelta
     * alla prima fermata (D29). Li sbaglia solo chi ha già la password o una sessione (D188). È anche
     * il numero di codici che un passaggio dell'accesso guarda.
     */
    maxFailedCodes: integer().default(5),
    /** Durata del blocco del conto, per tutte e due le soglie: 15 minuti (D29). */
    failedLoginLockMinutes: integer().default(15),
    /**
     * Indirizzo completo dello studio (tappa 14): `address` è via e numero civico, poi CAP, comune e
     * provincia. Vanno sulla copia del certificato INPS per la visita in studio (D106) e sui documenti.
     */
    postalCode: text(),
    municipality: text(),
    province: text(),
    phone: text(),
    email: text(),
    pec: text(),
    /**
     * Intestazione dello studio, una riga per riga (fino a 6): l'amministratore la imposta
     * (requisiti, «Utenti e ruoli»); vale quando il medico non ha la sua (D145, D163).
     */
    headerText: text(),
    /**
     * Tempo massimo di attesa dell'invio al servizio delle ricette della regione, al Sistema TS e
     * all'INPS, in secondi (D94: 6–8).
     */
    sendTimeoutSeconds: integer().notNull().default(8),
    /**
     * Avvisi sugli accessi anomali (Garante, linee guida sul dossier sanitario, par. 7, lett. c):
     * cartelle diverse aperte da un utente in un giorno, fascia oraria anomala (dalle ore … alle
     * ore …), consultazioni dell'AFT di un collega in un giorno. Vuoti: valori da completare, avvisi
     * spenti (tappa 14).
     */
    alertDailyRecords: integer(),
    alertNightFromHour: integer(),
    alertNightToHour: integer(),
    alertAftDaily: integer(),
    /**
     * Scadenze in Oggi (D314): giorni di preavviso per i presidi e per le esenzioni, scelti dallo
     * studio. Vuoti per difetto, come le soglie degli avvisi: valori da completare. Senza, dei
     * presidi si vedono solo quelli finiti e da rinnovare, delle esenzioni nessuna.
     */
    supplyWarningDays: integer(),
    exemptionWarningDays: integer(),
    /**
     * Codice della struttura per il SIAP (D289): la codifica STS.11, 6 lettere maiuscole o cifre,
     * come lo dà la Regione o l'ASL. Nel transitorio è il codice progressivo delle specifiche del
     * Ministero (allegato 3), per uno studio di medicina generale «MM» e quattro cifre. Vuoto finché
     * lo studio non lo scrive.
     */
    structureCode: text(),
    /** Tipo di struttura per il SIAP: per difetto lo studio di medicina generale (D289). */
    structureType: structureType().notNull().default('gp_office'),
    /**
     * Lo studio compila la scheda di morte dell'ISTAT (D434): la compilano solo alcuni medici, in
     * alcune ASL e nella continuità assistenziale. Spenta per difetto: la voce, le scadenze in Oggi
     * e le schede nuove ci sono solo se l'amministratore la accende in Strumenti › Studio.
     */
    deathCertificates: boolean().notNull().default(false),
    /**
     * I codici ICD-9-CM proposti dalle parole del medico (D366, D446), uno degli strumenti che non
     * decidono: spenti per difetto, li accende l'amministratore in Strumenti › Studio.
     */
    codeProposals: boolean().notNull().default(false),
    /**
     * «Cerca nelle fonti» (D366, D460), uno degli strumenti che non decidono: spenta per difetto, la
     * accende l'amministratore in Strumenti › Studio.
     */
    sourceSearch: boolean().notNull().default(false),
  },
  (t) => [check('studio_structure_code', sql`${t.structureCode} ~ '^[A-Z0-9]{6}$'`)],
);

/**
 * Parametri dello studio (D312): l'unità proposta nel modulo e i limiti contro l'errore di
 * battitura di ogni parametro, nell'unità principale. Una riga per parametro che lo studio ha
 * cambiato; senza riga valgono l'unità principale e nessun limite. Non sono valori normali e non
 * giudicano il valore (regola 3). Li scrivono i medici e l'amministratore, come gli elenchi dello
 * studio (D181).
 */
export const studioMeasureSetting = pgTable(
  'studio_measure_setting',
  {
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    /** La chiave del parametro (`MEASURE_KEYS` di `@mmg/domain`). */
    measure: text().notNull(),
    /** L'unità proposta nel modulo, fra quelle ammesse dal parametro. */
    unit: text().notNull(),
    minValue: numeric({ precision: 7, scale: 2 }),
    maxValue: numeric({ precision: 7, scale: 2 }),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.studioId, t.measure] }),
    check('studio_measure_setting_min', sql`${t.minValue} is null or ${t.minValue} > 0`),
    check('studio_measure_setting_max', sql`${t.maxValue} is null or ${t.maxValue} > 0`),
    check(
      'studio_measure_setting_order',
      sql`${t.minValue} is null or ${t.maxValue} is null or ${t.minValue} < ${t.maxValue}`,
    ),
  ],
);
