import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { studio } from './studio';
import { appUser } from './users';

/**
 * Postazioni dello studio (tappa 14): il nome che ognuno scrive all'accesso, condivisa (ambulatorio,
 * segreteria) o personale. Servono a ricordare le preferenze di stampa di ogni computer. Non si
 * cancellano: si archiviano.
 */
export const workstation = pgTable(
  'workstation',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    name: text().notNull(),
    shared: boolean().notNull().default(true),
    notes: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex('workstation_name_key')
      .on(t.studioId, sql`lower(${t.name})`)
      .where(sql`${t.archivedAt} is null`),
  ],
);

/**
 * Preferenze di stampa per tipo di documento (tappa 14): per lo studio (postazione vuota) e, se
 * serve, per una postazione. La stampante si sceglie comunque nella finestra di stampa del browser:
 * il programma propone quella preferita, il numero di copie e, dove il formato non è fissato da un
 * atto, la carta.
 */
export const printSetting = pgTable(
  'print_setting',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    workstationId: uuid().references(() => workstation.id),
    /** Tipo di documento (`PRINT_DOCUMENT_KINDS` del dominio). */
    documentKind: text().notNull(),
    printerName: text(),
    /** Formato della carta, dove il documento lo consente: «A4» o «A5». */
    paper: text(),
    copies: integer().notNull().default(1),
    /** Solo per il promemoria: «completo» o «solo_nre». */
    reminderVariant: text(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid().references(() => appUser.id),
  },
  (t) => [
    uniqueIndex('print_setting_key').on(
      t.studioId,
      sql`coalesce(${t.workstationId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      t.documentKind,
    ),
  ],
);

export const studioListKind = pgEnum('studio_list_kind', [
  'suggeritore',
  'posologia',
  'pacchetto',
  'contatto',
]);

/**
 * Elenchi dello studio (tappa 14): medici suggeritori, posologie, pacchetti di prestazioni, contatti
 * utili. I campi di ogni tipo sono in `data`, controllati dal servizio. Non si cancellano: si
 * archiviano, perché una terapia o una ricetta può averli usati.
 */
export const studioListItem = pgTable(
  'studio_list_item',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    kind: studioListKind().notNull(),
    label: text().notNull(),
    data: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdBy: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.studioId, t.kind)],
);

export const noticeKind = pgEnum('notice_kind', ['studio', 'fascicolo', 'aft']);

/**
 * Informative per i pazienti (D317): i testi dello studio che il paziente firma. Ogni salvataggio
 * è una versione nuova, che non si cambia e non si cancella; l'ultima di ogni tipo è quella in
 * vigore, e un testo vuoto toglie l'informativa. Il modulo di un consenso dice la versione in
 * vigore quando il consenso è stato registrato.
 */
export const studioNotice = pgTable(
  'studio_notice',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** L'ordine delle versioni, dato dal database (come per la nota del paziente, D315). */
    seq: bigint({ mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    kind: noticeKind().notNull(),
    title: text().notNull(),
    text: text().notNull(),
    authorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.studioId, t.kind, t.seq)],
);

/**
 * Scale dello studio (D468): una scala che lo studio ha il diritto di usare e che il produttore del
 * programma non distribuisce, scritta da un titolare nel testo semplice di `parseStudioScaleText`,
 * con la sua dichiarazione. Le voci lette dal testo (`items`) sono quelle che si compilano; il
 * testo resta per scriverne una versione nuova e per l'esportazione. Non si cambia e non si
 * cancella: una versione nuova ha la stessa chiave e la versione dopo, e la vecchia si ritira. Una
 * scala compilata resta leggibile anche ritirata, perché la voce clinica ha il suo testo.
 */
export const studioScale = pgTable(
  'studio_scale',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    scaleKey: text().notNull(),
    version: integer().notNull(),
    name: text().notNull(),
    source: text().notNull(),
    instructions: text(),
    items: jsonb()
      .$type<{ testo: string; opzioni: { testo: string; punti: number }[] }[]>()
      .notNull(),
    sourceText: text().notNull(),
    declaration: text().notNull(),
    authorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp({ withTimezone: true }),
    withdrawnBy: uuid().references(() => appUser.id),
  },
  (t) => [
    uniqueIndex().on(t.studioId, t.scaleKey, t.version),
    check(
      'studio_scale_form',
      sql`${t.scaleKey} ~ '^studio-[a-z0-9]+(-[a-z0-9]+)*$' and ${t.version} >= 1
        and jsonb_typeof(${t.items}) = 'array'
        and (${t.withdrawnAt} is null) = (${t.withdrawnBy} is null)`,
    ),
  ],
);

/**
 * Le parole con cui si cercano le frasi del refertante accanto alla scelta sul referto (D473):
 * scritte da un medico dello studio, nessun elenco già pronto né parole d'esempio del programma
 * (D475). La ricerca si fa nel browser, sul testo della lettura del referto (D370); le frasi si
 * copiano tali e quali. Una riga per studio; la storia tiene le parole di prima.
 */
export const studioReportWords = pgTable(
  'studio_report_words',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .unique()
      .references(() => studio.id),
    words: text().array().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull(),
    updatedBy: uuid()
      .notNull()
      .references(() => appUser.id),
  },
  (t) => [check('studio_report_words_form', sql`cardinality(${t.words}) <= 100`)],
);
