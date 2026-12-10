import { boolean, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { studio } from './studio';
import { appUser, archive, bytea } from './users';

/**
 * Il collegamento dello studio con la sua app delle prenotazioni e delle richieste (Ready!, D449,
 * D451). Spento per difetto; lo accende l'amministratore con l'indirizzo dell'app e la chiave dello
 * studio, che si salva cifrata (`key_enc`, con lo studio nei dati legati). La cartella chiama
 * sempre l'app: qui restano l'esito dell'ultimo elenco mandato e il segno delle richieste lette.
 */
export const readyLink = pgTable('ready_link', {
  studioId: uuid()
    .primaryKey()
    .references(() => studio.id),
  enabled: boolean().notNull().default(false),
  baseUrl: text(),
  keyEnc: bytea(),
  updatedAt: timestamp({ withTimezone: true }),
  updatedBy: uuid().references(() => appUser.id),
  /** L'ultimo elenco degli assistiti mandato (scambio 5), riuscito o no. */
  listSentAt: timestamp({ withTimezone: true }),
  listRows: integer(),
  listRejected: integer(),
  listError: text(),
  /** L'impronta dell'ultimo elenco arrivato all'app: si manda di nuovo solo se cambia. */
  listHash: text(),
  /** Le richieste lette dall'app (scambio 3): quando, fino a che ora dell'app, con quale errore. */
  requestsCheckedAt: timestamp({ withTimezone: true }),
  requestsCursor: text(),
  requestsError: text(),
  /** Le richieste dell'app di pazienti che lo studio non ha in carico, all'ultima lettura. */
  requestsUnmatched: integer(),
});

/**
 * Gli archivi che mandano il loro elenco all'app (scambio 5): lo sceglie il titolare per il suo
 * archivio, come ogni esportazione (D21, D451). Senza riga l'archivio non manda niente.
 */
export const readyListArchive = pgTable(
  'ready_list_archive',
  {
    archiveId: uuid()
      .primaryKey()
      .references(() => archive.id),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    enabledAt: timestamp({ withTimezone: true }).notNull(),
    enabledBy: uuid()
      .notNull()
      .references(() => appUser.id),
  },
  (t) => [index().on(t.studioId)],
);
