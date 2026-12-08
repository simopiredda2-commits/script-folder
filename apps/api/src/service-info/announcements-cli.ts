/**
 * Avvisi di SCRIPT per chi usa il programma (D406), dal server, da chi gestisce il servizio:
 *
 *   pnpm --filter @mmg/api avvisi -- --elenco
 *   pnpm --filter @mmg/api avvisi -- --manutenzione --inizio "AAAA-MM-GG HH:MM" --fine "…" \
 *     [--dal "…"] --testo TESTO --autore NOME
 *   pnpm --filter @mmg/api avvisi -- --cambiamento --inizio "AAAA-MM-GG HH:MM" [--dal "…"] \
 *     --testo TESTO --autore NOME
 *   pnpm --filter @mmg/api avvisi -- --togli ID
 *
 * Una manutenzione si annuncia almeno cinque giorni lavorativi prima, fra le 22 e le 6 o la
 * domenica e nei festivi nazionali (livelli di servizio, punti 2.1 e 2.2): il comando avvisa se non
 * è così. Un cambiamento che tocca il lavoro si annuncia qualche giorno prima del rilascio e si
 * vede fino al rilascio; poi lo dicono le «Novità». Non applica migrazioni.
 */
import { loadConfig } from '../config';
import { createDatabase, createPool } from '../db/client';
import { runAnnouncementsCommand } from './announcements-command';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
try {
  process.exitCode = await runAnnouncementsCommand(
    createDatabase(pool),
    process.argv.slice(2).filter((a) => a !== '--'),
    new Date(),
    (line) => console.log(line),
    (line) => console.error(line),
  );
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
