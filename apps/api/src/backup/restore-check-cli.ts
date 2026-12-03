/**
 * Controllo di un database ripristinato, sul server, da chi gestisce il servizio (D324):
 *
 *   pnpm --filter @mmg/api ripristino:verifica                controlla il database di DATABASE_URL
 *   pnpm --filter @mmg/api ripristino:verifica -- --tabelle   … e stampa righe e impronta di ogni
 *                                                             tabella
 *
 * Legge migrazioni, catena del registro degli accessi, protezioni, segreti cifrati (con la chiave
 * di APP_ENCRYPTION_KEY) e impronta dei dati, in una transazione di sola lettura: non scrive nulla.
 * Esce con 1 se trova un problema. L'impronta dei dati si confronta con quella del database
 * salvato, presa con lo stesso comando prima del salvataggio, o con quella di un altro ripristino
 * dello stesso salvataggio. Non applica migrazioni.
 */
import { parseArgs } from 'node:util';
import { loadConfig } from '../config';
import { createPool } from '../db/client';
import { checkRestoredDatabase, restoreProblems, restoreSummary } from './restore-check';

const { values } = parseArgs({
  options: { tabelle: { type: 'boolean', default: false } },
  strict: true,
});

const config = loadConfig();
const pool = createPool(config.databaseUrl, { max: 1 });
try {
  const report = await checkRestoredDatabase(pool, { encryptionKey: config.encryptionKey });
  for (const line of restoreSummary(report)) console.log(line);
  if (values.tabelle && report.data && !(report.data instanceof Error)) {
    for (const t of report.data.tables) console.log(`  ${t.table}: ${t.rows} righe, ${t.digest}`);
    for (const s of report.data.sequences) console.log(`  ${s.sequence}: ${s.value}`);
  }
  const problems = restoreProblems(report);
  if (problems.length) {
    console.error(`\nProblemi trovati: ${problems.length}`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
  } else {
    console.log(
      "\nNessun problema trovato. Per la completezza si confronta l'impronta dei dati con quella del database salvato.",
    );
  }
} finally {
  await pool.end();
}
