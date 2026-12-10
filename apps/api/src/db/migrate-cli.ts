import { loadConfig } from '../config';
import { createPool } from './client';
import { runMigrations } from './migrate';
import { grantServiceRole } from './service-role';

const pool = createPool(loadConfig().databaseUrl);
try {
  const applied = await runMigrations(pool);
  console.log(
    applied.length
      ? `Migrazioni applicate: ${applied.join(', ')}`
      : 'Nessuna migrazione da applicare.',
  );
  // In produzione il servizio usa un altro ruolo, che legge e scrive i dati (D442).
  const serviceRole = process.env.APP_UTENTE_SERVIZIO;
  if (serviceRole) {
    await grantServiceRole(pool, serviceRole);
    console.log(`Permessi del ruolo del servizio «${serviceRole}» rinnovati.`);
  }
} finally {
  await pool.end();
}
