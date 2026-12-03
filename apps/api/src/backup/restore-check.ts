import type { CredentialService } from '@mmg/domain';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import { credentialsOpen } from '../credentials/service';
import { migrationsDir, readMigrations } from '../db/migrate';
import { decryptSecret } from '../security/secrets';

/**
 * Controllo di un database ripristinato (D324, procedura di salvataggio e ripristino di SCRIPT).
 *
 * Dopo ogni ripristino, di prova o vero, chi gestisce il servizio controlla che il database sia
 * quello di questo rilascio e che sia integro:
 *
 * - migrazioni: tutte quelle dei file, nessuna sconosciuta, nessuna cambiata (D9);
 * - registro degli accessi: la catena delle impronte è integra (migrazione 0002);
 * - protezioni: i trigger che rendono non modificabili registro, storico e dati clinici, e le
 *   funzioni che usano, uguali a quelle di un database nuovo con le stesse migrazioni (il file
 *   `expected-protections.json`, scritto da `pnpm --filter @mmg/api ripristino:protezioni`) e
 *   tutti accesi;
 * - chiave di cifratura: i segreti del secondo fattore e le credenziali dei servizi si aprono con
 *   la chiave dell'applicazione (un salvataggio senza la sua chiave non li riporta);
 * - dati: righe e impronta di ogni tabella e valore di ogni sequenza, per confrontare il database
 *   ripristinato con quello salvato.
 *
 * Tutto si legge in una transazione di sola lettura, su una fotografia unica: il controllo non
 * scrive nulla e si può lanciare anche sul database in uso.
 */

/** Le protezioni che il database deve avere con le migrazioni di questo rilascio. */
export const PROTECTIONS_FILE = join(import.meta.dirname, 'expected-protections.json');

export interface Protections {
  /** I trigger come li descrive Postgres: tabella, momento, operazioni, funzione e argomenti. */
  triggers: string[];
  /** Le funzioni dello schema, con l'impronta del corpo. */
  functions: string[];
}

export interface MigrationState {
  applied: number;
  /** L'ultima migrazione dei file che il database ha. */
  last: string | null;
  /** Nei file e non nel database: il database è di un rilascio precedente. */
  pending: string[];
  /** Nel database e non nei file: il database è di un rilascio successivo. */
  unknown: string[];
  /** Con un'impronta diversa da quella del file. */
  changed: string[];
}

export interface AccessLogState {
  rows: number;
  lastAt: Date | null;
  /** Il primo numero di riga in cui la catena è rotta, o null. */
  brokenAt: number | null;
}

export interface ProtectionState {
  triggers: number;
  functions: number;
  /** Attese e assenti, o presenti con una definizione diversa. */
  missing: string[];
  /** Presenti e non attese. */
  unexpected: string[];
  /** Presenti ma spente: tabella e nome del trigger. */
  disabled: string[];
}

export interface SecretState {
  totp: { total: number; unreadable: number };
  credentials: { total: number; unreadable: number };
}

export interface TableFingerprint {
  table: string;
  rows: number;
  digest: string;
}

export interface DataFingerprint {
  tables: TableFingerprint[];
  sequences: { sequence: string; value: string }[];
  rows: number;
  /** Impronta di tutto: tabelle, righe, impronte delle tabelle e sequenze. */
  digest: string;
}

export interface RestoreReport {
  /** null: nel database non c'è l'elenco delle migrazioni. */
  migrations: MigrationState | null;
  accessLog: AccessLogState | Error | null;
  protections: ProtectionState | Error | null;
  /** null: chiave non data, segreti non controllati. */
  secrets: SecretState | Error | null;
  data: DataFingerprint | Error | null;
}

type Client = pg.PoolClient | pg.Client;

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Le impostazioni della sessione che rendono uguali, su ogni server, il testo delle righe e la
 * descrizione dei trigger.
 */
const SESSION = [
  'set local search_path to public',
  "set local timezone to 'UTC'",
  "set local datestyle to 'ISO, YMD'",
  "set local intervalstyle to 'postgres'",
  'set local extra_float_digits to 1',
  "set local bytea_output to 'hex'",
];

/** Esegue `fn` in una transazione di sola lettura, su una fotografia unica del database. */
export async function inSnapshot<T>(
  pool: pg.Pool,
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin isolation level repeatable read read only');
    for (const statement of SESSION) await client.query(statement);
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Una parte del controllo in un punto di salvataggio: se non riesce, le altre vanno avanti. */
async function part<T>(client: Client, fn: () => Promise<T>): Promise<T | Error> {
  await client.query('savepoint parte_del_controllo');
  try {
    const result = await fn();
    await client.query('release savepoint parte_del_controllo');
    return result;
  } catch (err) {
    await client.query('rollback to savepoint parte_del_controllo');
    return err instanceof Error ? err : new Error(String(err));
  }
}

/** Trigger e funzioni dello schema, con i trigger spenti. */
export async function readProtections(
  client: Client,
): Promise<Protections & { disabled: string[] }> {
  const triggers = await client.query<{ def: string; enabled: string; name: string; tbl: string }>(
    `select pg_get_triggerdef(t.oid) as def, t.tgenabled as enabled, t.tgname as name,
            c.relname as tbl
       from pg_trigger t
       join pg_class c on c.oid = t.tgrelid
       join pg_namespace n on n.oid = c.relnamespace
      where not t.tgisinternal and n.nspname = 'public'`,
  );
  const functions = await client.query<{ signature: string; source: string }>(
    `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
            p.prosrc as source
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'`,
  );
  return {
    triggers: triggers.rows.map((r) => r.def).sort(byText),
    functions: functions.rows
      .map((r) => `${r.signature} ${sha(r.source).slice(0, 16)}`)
      .sort(byText),
    // «O» acceso, «A» acceso sempre; «D» spento, «R» solo nelle repliche (spento nel servizio).
    disabled: triggers.rows
      .filter((r) => r.enabled !== 'O' && r.enabled !== 'A')
      .map((r) => `${r.tbl}.${r.name}`)
      .sort(byText),
  };
}

export function readExpectedProtections(file: string = PROTECTIONS_FILE): Protections {
  return JSON.parse(readFileSync(file, 'utf8')) as Protections;
}

export function writeExpectedProtections(
  protections: Protections,
  file: string = PROTECTIONS_FILE,
): void {
  const { triggers, functions } = protections;
  writeFileSync(file, `${JSON.stringify({ triggers, functions }, null, 2)}\n`);
}

export function compareProtections(
  found: Protections & { disabled: string[] },
  expected: Protections,
): ProtectionState {
  const has = (list: string[]) => new Set(list);
  const foundAll = has([...found.triggers, ...found.functions]);
  const expectedAll = has([...expected.triggers, ...expected.functions]);
  return {
    triggers: found.triggers.length,
    functions: found.functions.length,
    missing: [...expected.triggers, ...expected.functions].filter((x) => !foundAll.has(x)),
    unexpected: [...found.triggers, ...found.functions].filter((x) => !expectedAll.has(x)),
    disabled: found.disabled,
  };
}

/** Le migrazioni del database confrontate con i file di questo rilascio. */
export async function readMigrationState(
  client: Client,
  dir: string = migrationsDir,
): Promise<MigrationState | null> {
  const exists = await client.query<{ ok: boolean }>(
    `select to_regclass('public.schema_migrations') is not null as ok`,
  );
  if (!exists.rows[0]?.ok) return null;
  const { rows } = await client.query<{ tag: string; sha256: string }>(
    'select tag, sha256 from schema_migrations',
  );
  const files = readMigrations(dir);
  const applied = new Map(rows.map((r) => [r.tag, r.sha256]));
  const known = new Set(files.map((f) => f.tag));
  const appliedFiles = files.filter((f) => applied.has(f.tag));
  return {
    applied: rows.length,
    last: appliedFiles.at(-1)?.tag ?? null,
    pending: files.filter((f) => !applied.has(f.tag)).map((f) => f.tag),
    unknown: rows
      .map((r) => r.tag)
      .filter((tag) => !known.has(tag))
      .sort(byText),
    changed: appliedFiles.filter((f) => applied.get(f.tag) !== f.sha256).map((f) => f.tag),
  };
}

export async function readAccessLog(client: Client): Promise<AccessLogState> {
  const summary = await client.query<{ n: string; last_at: Date | null }>(
    'select count(*)::text as n, max(at) as last_at from access_log',
  );
  const verify = await client.query<{ broken: string | null }>(
    'select mmg_access_log_verify()::text as broken',
  );
  const broken = verify.rows[0]?.broken;
  return {
    rows: Number(summary.rows[0]?.n ?? 0),
    lastAt: summary.rows[0]?.last_at ?? null,
    brokenAt: broken == null ? null : Number(broken),
  };
}

/** Quanti segreti non si aprono con la chiave: il valore dei segreti non esce mai. */
export async function readSecrets(client: Client, key: Buffer): Promise<SecretState> {
  const totp = await client.query<{ enc: Buffer }>(
    'select totp_secret_enc as enc from app_user where totp_secret_enc is not null',
  );
  const opens = (enc: Buffer) => {
    try {
      decryptSecret(key, enc);
      return true;
    } catch {
      return false;
    }
  };
  const credentials = await client.query<{
    user_id: string;
    service: CredentialService;
    enc: Buffer;
  }>('select user_id, service, secret_enc as enc from service_credential');
  return {
    totp: {
      total: totp.rows.length,
      unreadable: totp.rows.filter((r) => !opens(r.enc)).length,
    },
    credentials: {
      total: credentials.rows.length,
      unreadable: credentials.rows.filter((r) => !credentialsOpen(key, r.user_id, r.service, r.enc))
        .length,
    },
  };
}

/**
 * Righe e impronta di ogni tabella, e valore di ogni sequenza. L'impronta di una tabella non
 * dipende dall'ordine delle righe: è la somma delle impronte delle righe, ognuna dal testo della
 * riga (con le impostazioni della sessione fissate da `inSnapshot`). Serve a vedere se due
 * database hanno gli stessi dati, non a difendersi da chi li cambia apposta: per questo ci sono
 * la catena del registro e le protezioni.
 */
export async function readFingerprint(client: Client): Promise<DataFingerprint> {
  const names = await client.query<{ name: string }>(
    `select c.relname as name
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p')`,
  );
  const tables: TableFingerprint[] = [];
  for (const table of names.rows.map((r) => r.name).sort(byText)) {
    const { rows } = await client.query<{ n: string; s: string }>(
      `select count(*)::text as n,
              coalesce(sum(('x' || substr(encode(sha256(convert_to(t::text, 'UTF8')), 'hex'), 1, 15))
                           ::bit(60)::bigint::numeric), 0)::text as s
         from ${quote(table)} t`,
    );
    const n = rows[0]?.n ?? '0';
    tables.push({
      table,
      rows: Number(n),
      digest: sha(`${table}\n${n}\n${rows[0]?.s}`).slice(0, 16),
    });
  }
  const seqs = await client.query<{ name: string; value: string | null }>(
    `select sequencename as name, last_value::text as value
       from pg_sequences
      where schemaname = 'public'`,
  );
  const sequences = seqs.rows
    .map((r) => ({ sequence: r.name, value: r.value ?? '-' }))
    .sort((a, b) => byText(a.sequence, b.sequence));
  const lines = [
    ...tables.map((t) => `${t.table} ${t.rows} ${t.digest}`),
    ...sequences.map((s) => `${s.sequence} ${s.value}`),
  ];
  return {
    tables,
    sequences,
    rows: tables.reduce((n, t) => n + t.rows, 0),
    digest: sha(lines.join('\n')).slice(0, 16),
  };
}

/** Il controllo intero di un database ripristinato. */
export async function checkRestoredDatabase(
  pool: pg.Pool,
  options: { encryptionKey?: Buffer; expected?: Protections; migrationsDir?: string } = {},
): Promise<RestoreReport> {
  const expected = options.expected ?? readExpectedProtections();
  return inSnapshot(pool, async (client) => {
    const migrations = await readMigrationState(client, options.migrationsDir);
    if (!migrations)
      return { migrations, accessLog: null, protections: null, secrets: null, data: null };
    const accessLog = await part(client, () => readAccessLog(client));
    const protections = await part(client, async () =>
      compareProtections(await readProtections(client), expected),
    );
    const key = options.encryptionKey;
    const secrets = key ? await part(client, () => readSecrets(client, key)) : null;
    const data = await part(client, () => readFingerprint(client));
    return { migrations, accessLog, protections, secrets, data };
  });
}

const list = (items: string[], max = 5) =>
  items.length > max
    ? `${items.slice(0, max).join('; ')} e altre ${items.length - max}`
    : items.join('; ');

/** I problemi del controllo, in parole; nessuno se il database è a posto. */
export function restoreProblems(report: RestoreReport): string[] {
  const problems: string[] = [];
  const m = report.migrations;
  if (!m) {
    problems.push(
      "Nel database non c'è l'elenco delle migrazioni (schema_migrations): non è un database del programma, o il ripristino non è completo.",
    );
    return problems;
  }
  if (m.unknown.length)
    problems.push(
      `Migrazioni che questo rilascio non conosce: ${list(m.unknown)}. Il database è di un rilascio successivo: si controlla con il programma di quel rilascio.`,
    );
  if (m.changed.length)
    problems.push(`Migrazioni diverse dai file di questo rilascio: ${list(m.changed)}.`);
  if (m.pending.length)
    problems.push(
      `Migrazioni da applicare: ${m.pending.length} (${list(m.pending)}). Il database è di un rilascio precedente: si applicano con «pnpm db:migrate» e si rilancia il controllo.`,
    );

  const log = report.accessLog;
  if (log instanceof Error) problems.push(`Il registro degli accessi non si legge: ${log.message}`);
  else if (log?.brokenAt != null)
    problems.push(
      `La catena del registro degli accessi è rotta alla riga ${log.brokenAt}: una riga è stata cambiata o tolta.`,
    );

  const p = report.protections;
  if (p instanceof Error) problems.push(`Le protezioni non si leggono: ${p.message}`);
  else if (p && !m.pending.length && !m.unknown.length) {
    // Con migrazioni da applicare o sconosciute le protezioni sono di un altro rilascio: il
    // problema da risolvere prima è quello delle migrazioni.
    if (p.missing.length)
      problems.push(
        `Protezioni mancanti o diverse da questo rilascio: ${p.missing.length} (${list(p.missing, 3)}).`,
      );
    if (p.unexpected.length)
      problems.push(
        `Protezioni che questo rilascio non ha: ${p.unexpected.length} (${list(p.unexpected, 3)}).`,
      );
  }
  if (p && !(p instanceof Error) && p.disabled.length)
    problems.push(`Protezioni spente: ${list(p.disabled)}.`);

  const s = report.secrets;
  if (s instanceof Error) problems.push(`I segreti cifrati non si leggono: ${s.message}`);
  else if (s) {
    if (s.totp.unreadable)
      problems.push(
        `Segreti del secondo fattore che non si aprono con la chiave dell'applicazione: ${s.totp.unreadable} su ${s.totp.total}. La chiave (APP_ENCRYPTION_KEY) non è quella del database salvato.`,
      );
    if (s.credentials.unreadable)
      problems.push(
        `Credenziali dei servizi che non si aprono con la chiave dell'applicazione: ${s.credentials.unreadable} su ${s.credentials.total}. La chiave (APP_ENCRYPTION_KEY) non è quella del database salvato.`,
      );
  }

  if (report.data instanceof Error)
    problems.push(`Le tabelle non si leggono: ${report.data.message}`);
  return problems;
}

/** Il riassunto del controllo, una riga per parte. */
export function restoreSummary(report: RestoreReport): string[] {
  const m = report.migrations;
  if (!m) return ["Migrazioni: l'elenco non c'è."];
  const lines = [`Migrazioni: ${m.applied} applicate, l'ultima ${m.last ?? 'nessuna'}.`];
  const log = report.accessLog;
  if (log && !(log instanceof Error))
    lines.push(
      `Registro degli accessi: ${log.rows} righe${log.lastAt ? `, l'ultima del ${log.lastAt.toISOString()}` : ''}; catena ${log.brokenAt == null ? 'integra' : `rotta alla riga ${log.brokenAt}`}.`,
    );
  const p = report.protections;
  if (p && !(p instanceof Error))
    lines.push(`Protezioni: ${p.triggers} trigger e ${p.functions} funzioni.`);
  const s = report.secrets;
  if (s === null) lines.push('Chiave di cifratura: non controllata (manca la chiave).');
  else if (!(s instanceof Error))
    lines.push(
      `Chiave di cifratura: si aprono ${s.totp.total - s.totp.unreadable} segreti del secondo fattore su ${s.totp.total} e ${s.credentials.total - s.credentials.unreadable} credenziali dei servizi su ${s.credentials.total}.`,
    );
  const d = report.data;
  if (d && !(d instanceof Error))
    lines.push(
      `Dati: ${d.tables.length} tabelle, ${d.rows} righe, ${d.sequences.length} sequenze; impronta ${d.digest}.`,
    );
  return lines;
}
