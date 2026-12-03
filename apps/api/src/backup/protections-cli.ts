/**
 * Scrive le protezioni che il database deve avere con le migrazioni di questo rilascio (D324):
 *
 *   pnpm --filter @mmg/api ripristino:protezioni
 *
 * Crea un database vuoto e temporaneo con l'utente di DATABASE_URL (serve il permesso di creare
 * database, come per le prove), applica le migrazioni, legge trigger e funzioni, scrive
 * `expected-protections.json` e cancella il database. Si lancia dopo una migrazione che aggiunge,
 * cambia o toglie una protezione: la prova di ripristino lo chiede, e la differenza nel file si
 * rilegge prima del commit.
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createPool } from '../db/client';
import { runMigrations } from '../db/migrate';
import {
  inSnapshot,
  PROTECTIONS_FILE,
  readProtections,
  writeExpectedProtections,
} from './restore-check';

const adminUrl = process.env.DATABASE_URL;
if (!adminUrl) throw new Error('DATABASE_URL mancante: serve per creare il database temporaneo');

const name = `mmg_protezioni_${randomBytes(4).toString('hex')}`;
const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
await admin.query(`CREATE DATABASE ${name}`);
try {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const pool = createPool(url.toString(), { max: 1 });
  try {
    await runMigrations(pool);
    const found = await inSnapshot(pool, readProtections);
    if (found.disabled.length)
      throw new Error(`Protezioni spente dalle migrazioni: ${found.disabled.join(', ')}`);
    writeExpectedProtections(found);
    console.log(
      `Scritte ${found.triggers.length} protezioni e ${found.functions.length} funzioni in ${PROTECTIONS_FILE}`,
    );
  } finally {
    await pool.end();
  }
} finally {
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.end();
}
