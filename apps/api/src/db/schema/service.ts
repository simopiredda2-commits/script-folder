import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Avvisi di SCRIPT per chi usa il programma (D406): le manutenzioni programmate, annunciate
 * almeno cinque giorni lavorativi prima (livelli di servizio, punto 2.2), e i cambiamenti in
 * arrivo che toccano il lavoro, qualche giorno prima del rilascio. Valgono per tutti gli studi del
 * server; li scrive chi gestisce il servizio, dal server (`pnpm --filter @mmg/api avvisi`). Un
 * avviso si vede da `show_from` alla sua fine: `ends_at` per una manutenzione, `starts_at` per un
 * cambiamento, che dal rilascio passa alle «Novità».
 */
export const serviceAnnouncement = pgTable(
  'service_announcement',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** «maintenance»: il programma si ferma; «change»: un cambiamento che tocca il lavoro. */
    kind: text().notNull(),
    /** Il testo per chi lavora, scritto da chi gestisce il servizio. */
    text: text().notNull(),
    /** L'inizio della manutenzione o il giorno del rilascio. */
    startsAt: timestamp({ withTimezone: true }).notNull(),
    /** La fine della manutenzione; vuota per un cambiamento. */
    endsAt: timestamp({ withTimezone: true }),
    /** Da quando si vede nel programma. */
    showFrom: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Chi lo ha scritto, dal server. */
    author: text().notNull(),
  },
  (t) => [
    check('service_announcement_kind', sql`${t.kind} in ('maintenance', 'change')`),
    check(
      'service_announcement_window',
      sql`(${t.kind} = 'maintenance') = (${t.endsAt} is not null)
        and (${t.endsAt} is null or ${t.endsAt} > ${t.startsAt})
        and ${t.showFrom} <= ${t.startsAt}`,
    ),
    check('service_announcement_text', sql`length(${t.text}) between 1 and 400`),
    index('service_announcement_starts').on(t.startsAt),
  ],
);
