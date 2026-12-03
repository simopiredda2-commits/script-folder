import { buildApp } from './app';
import { loadConfig } from './config';
import { createDatabase, createPool } from './db/client';
import { loggedError } from './logging';
import { referenceUpdatesFromConfig } from './reference/updates-service';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const db = createDatabase(pool);
// Aggiornamento delle banche dati (D156): solo se la configurazione lo chiede (BANCHE_DATI_DIR).
// Gli errori come nel registro tecnico del servizio: tipo, codici e righe del codice, senza i
// messaggi che possono avere valori (logging.ts).
const referenceUpdates = referenceUpdatesFromConfig(db, config.referenceUpdate, {
  log: (message, err) => console.error(message, JSON.stringify(loggedError(err))),
});
// L'anagrafe regionale (D197, D302): il simulatore del pacchetto della regione finché non ci sono
// le credenziali dell'ente; la variabile del pacchetto accende il controllo di ogni notte.
const app = buildApp({
  db,
  config,
  logger: true,
  referenceUpdates,
  registryTimes: config.registryTimes ?? {},
});

const shutdown = async () => {
  await app.close();
  await pool.end();
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

await app.listen({ port: config.port, host: config.host });
await referenceUpdates.startScheduler();
if (referenceUpdates.time) {
  app.log.info(
    `Aggiornamento delle banche dati ogni notte alle ${referenceUpdates.time}; prossimo: ${referenceUpdates.nextRun()?.toISOString()}`,
  );
}
