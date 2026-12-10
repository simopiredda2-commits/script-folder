import { parseArgs } from 'node:util';
import { loadConfig } from '../config';
import { createDatabase, createPool } from '../db/client';
import { rotateSecretsKey, type FieldReport } from './key-rotation';
import { parseKey } from './secrets';

/**
 * Cambio della chiave dei segreti, dal server (D442): la chiave di oggi in APP_ENCRYPTION_KEY,
 * quella nuova in APP_ENCRYPTION_KEY_NUOVA, mai sulla riga di comando. Prima `--mostra`, poi
 * `--conferma`, con il servizio fermo e dopo un salvataggio completo
 * (`docs/procedure/malware-ransomware.md`).
 */
const COMMAND = 'pnpm --filter @mmg/api segreti:chiave --';
const USAGE = [`Uso: ${COMMAND} --mostra`, `     ${COMMAND} --conferma`].join('\n');

function print(reports: FieldReport[], applied: boolean) {
  console.log(
    `${'Campo'.padEnd(34)}${(applied ? 'Cifrati di nuovo' : 'Da cifrare di nuovo').padEnd(22)}${'Già con la nuova'.padEnd(19)}Illeggibili`,
  );
  for (const r of reports)
    console.log(
      `${r.name.padEnd(34)}${String(r.current).padEnd(22)}${String(r.alreadyNew).padEnd(19)}${r.unreadable}`,
    );
  const unreadable = reports.reduce((n, r) => n + r.unreadable, 0);
  if (unreadable > 0)
    console.log(
      `${unreadable} segreti non si aprono con nessuna delle due chiavi: restano come sono, e chi li usa li reinserisce (secondo fattore o credenziali).`,
    );
}

const { values } = parseArgs({
  options: { mostra: { type: 'boolean' }, conferma: { type: 'boolean' } },
  strict: true,
});
if (Boolean(values.mostra) === Boolean(values.conferma)) {
  console.error(USAGE);
  process.exit(64);
}
const fresh = process.env.APP_ENCRYPTION_KEY_NUOVA;
if (!fresh) {
  console.error(
    'APP_ENCRYPTION_KEY_NUOVA mancante: la chiave nuova, 32 byte in base64 (per esempio da «openssl rand -base64 32»).',
  );
  process.exit(64);
}
const config = loadConfig();
const newKey = parseKey(fresh);
const pool = createPool(config.databaseUrl);
try {
  const db = createDatabase(pool);
  const apply = Boolean(values.conferma);
  const reports = await rotateSecretsKey(db, config.encryptionKey, newKey, apply);
  print(reports, apply);
  if (apply)
    console.log(
      'Fatto. Adesso la chiave nuova va in APP_ENCRYPTION_KEY al posto di quella di oggi, poi si riavvia il servizio. La chiave di prima si tiene con i salvataggi fatti prima di oggi, finché scadono.',
    );
  else console.log(`Per cambiare la chiave, con il servizio fermo: ${COMMAND} --conferma`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
