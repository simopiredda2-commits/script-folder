import { sql } from 'drizzle-orm';
import { check, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { studio } from './studio';
import { appUser } from './users';

/**
 * Le ricerche dei pazienti salvate dal medico, con i criteri che ha scritto lui (D294, D392): il
 * nome e i criteri, non i risultati. Sono del medico che le ha salvate: le vede e le cambia solo
 * lui, e vanno nell'esportazione dei suoi archivi.
 */
export const savedPatientSearch = pgTable(
  'saved_patient_search',
  {
    id: uuid().primaryKey().defaultRandom(),
    studioId: uuid()
      .notNull()
      .references(() => studio.id),
    userId: uuid()
      .notNull()
      .references(() => appUser.id),
    name: text().notNull(),
    criteria: jsonb().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('saved_patient_search_user_name').on(t.userId, t.name),
    check(
      'saved_patient_search_shape',
      sql`length(trim(${t.name})) between 1 and 100 and jsonb_typeof(${t.criteria}) = 'object'`,
    ),
  ],
);
