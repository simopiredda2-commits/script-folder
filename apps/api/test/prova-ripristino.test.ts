import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { logAccess, verifyAccessLog } from '../src/audit/access-log';
import {
  checkRestoredDatabase,
  inSnapshot,
  readExpectedProtections,
  readFingerprint,
  readProtections,
  restoreProblems,
  type DataFingerprint,
} from '../src/backup/restore-check';
import { DEMO_USERS, seedDemo } from '../src/db/demo-seed';
import { encryptSecret } from '../src/security/secrets';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Prova di ripristino (D324): un database con i dati dimostrativi inventati si salva con pg_dump
 * e si ripristina con pg_restore in un database vuoto, con gli stessi comandi della procedura di
 * salvataggio e ripristino (`docs/procedure/salvataggio-ripristino.md`). Il database ripristinato
 * ha gli stessi dati, le stesse protezioni accese e la catena del registro integra, che continua
 * con le righe nuove; il controllo dopo il ripristino trova i guasti che deve trovare.
 */
const run = promisify(execFile);
const KEY = randomBytes(32);

/** pg_dump e pg_restore del client di PostgreSQL: in CI sono nell'immagine del lavoro. */
async function pgTool(tool: 'pg_dump' | 'pg_restore', args: string[]): Promise<void> {
  try {
    await run(tool, args, { maxBuffer: 16 * 1024 * 1024 });
  } catch (err) {
    if ((err as { code?: string }).code === 'ENOENT')
      throw new Error(
        `${tool} non c'è: serve il client di PostgreSQL 16 per la prova di ripristino`,
        { cause: err },
      );
    throw err;
  }
}

describe('salvataggio e ripristino del database', () => {
  let source: TestDatabase;
  let restored: TestDatabase;
  let dir: string;
  let before: DataFingerprint;

  beforeAll(async () => {
    source = await createTestDatabase();
    restored = await createTestDatabase({ migrate: false });
    dir = mkdtempSync(join(tmpdir(), 'prova-ripristino-'));
  });

  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await restored?.drop();
    await source?.drop();
  });

  it('le protezioni attese sono quelle di un database nuovo con le migrazioni di questo rilascio', async () => {
    const found = await inSnapshot(source.pool, readProtections);
    expect(found.disabled).toEqual([]);
    expect(
      { triggers: found.triggers, functions: found.functions },
      'le protezioni sono cambiate: si rigenera il file con «pnpm --filter @mmg/api ripristino:protezioni» e si rilegge la differenza',
    ).toEqual(readExpectedProtections());
    // Le protezioni di base ci sono: catena e immutabilità del registro, storico delle modifiche.
    const all = found.triggers.join('\n');
    expect(all).toContain('access_log_chain BEFORE INSERT ON public.access_log');
    expect(all).toContain('access_log_immutable BEFORE DELETE OR UPDATE ON public.access_log');
    expect(all).toContain('change_history_no_truncate BEFORE TRUNCATE ON public.change_history');
  });

  it('il database ripristinato ha gli stessi dati, le protezioni e la catena del registro', async () => {
    const seeded = await seedDemo(source.db, {
      encryptionKey: KEY,
      passwordFor: () => 'Prova-di-ripristino-1',
    });
    expect(seeded).not.toBeNull();
    // Un segreto del secondo fattore, cifrato con la chiave come fa l'accesso.
    await source.pool.query('update app_user set totp_secret_enc = $1 where username = $2', [
      encryptSecret(KEY, randomBytes(20)),
      DEMO_USERS[0]!.username,
    ]);
    for (const outcome of ['riuscito', 'fallito', 'riuscito'] as const)
      await logAccess(source.db, { action: 'accesso', outcome, workstation: 'Prova' });

    before = await inSnapshot(source.pool, readFingerprint);
    expect(before.rows).toBeGreaterThan(100);
    const sourceCheck = await checkRestoredDatabase(source.pool, { encryptionKey: KEY });
    expect(restoreProblems(sourceCheck)).toEqual([]);

    // I comandi della procedura: formato «custom», ripristino intero in un database vuoto.
    const file = join(dir, 'salvataggio.dump');
    await pgTool('pg_dump', ['--format=custom', '--file', file, source.url]);
    await pgTool('pg_restore', [
      '--exit-on-error',
      '--no-owner',
      '--no-privileges',
      '--dbname',
      restored.url,
      file,
    ]);

    const after = await inSnapshot(restored.pool, readFingerprint);
    expect(after).toEqual(before);

    const report = await checkRestoredDatabase(restored.pool, { encryptionKey: KEY });
    expect(restoreProblems(report)).toEqual([]);
    expect(report.migrations?.pending).toEqual([]);
    expect(report.accessLog).toMatchObject({ brokenAt: null });
    expect((report.accessLog as { rows: number }).rows).toBe(
      before.tables.find((t) => t.table === 'access_log')!.rows,
    );
    expect(report.secrets).toMatchObject({
      totp: { total: 1, unreadable: 0 },
      credentials: { unreadable: 0 },
    });
    expect(
      (report.secrets as { credentials: { total: number } }).credentials.total,
    ).toBeGreaterThan(0);
  }, 120_000);

  it('nel database ripristinato la catena continua e le protezioni lavorano', async () => {
    const last = await restored.pool.query<{ seq: string; hash: string }>(
      'select seq::text, hash from access_log order by seq desc limit 1',
    );
    await logAccess(restored.db, { action: 'accesso', outcome: 'riuscito', workstation: 'Prova' });
    const next = await restored.pool.query<{ seq: string; prev_hash: string }>(
      'select seq::text, prev_hash from access_log order by seq desc limit 1',
    );
    expect(Number(next.rows[0]!.seq)).toBe(Number(last.rows[0]!.seq) + 1);
    expect(next.rows[0]!.prev_hash).toBe(last.rows[0]!.hash);
    expect(await verifyAccessLog(restored.db)).toBeNull();

    await expect(
      restored.pool.query("update access_log set outcome = 'negato' where seq = 1"),
    ).rejects.toThrow('Il registro degli accessi non si modifica e non si cancella');
    await expect(restored.pool.query('truncate change_history')).rejects.toThrow(
      'Lo storico delle modifiche non si svuota',
    );
    // Il dato cambiato dopo il ripristino cambia l'impronta della sua tabella, e solo di quelle
    // che il cambiamento tocca: il registro con la riga nuova.
    const now = await inSnapshot(restored.pool, readFingerprint);
    const changed = now.tables
      .filter((t) => t.digest !== before.tables.find((b) => b.table === t.table)?.digest)
      .map((t) => t.table);
    expect(changed).toEqual(['access_log']);
    expect(now.digest).not.toBe(before.digest);
    // Anche un valore cambiato, con le stesse righe, cambia l'impronta della sua tabella.
    const [first] = (
      await restored.pool.query<{ tag: string; sha256: string }>(
        'select tag, sha256 from schema_migrations order by tag limit 1',
      )
    ).rows;
    const setSha = (sha256: string) =>
      restored.pool.query('update schema_migrations set sha256 = $1 where tag = $2', [
        sha256,
        first!.tag,
      ]);
    await setSha('0'.repeat(64));
    try {
      const edited = await inSnapshot(restored.pool, readFingerprint);
      expect(
        edited.tables
          .filter((t) => t.digest !== now.tables.find((b) => b.table === t.table)?.digest)
          .map((t) => t.table),
      ).toEqual(['schema_migrations']);
    } finally {
      await setSha(first!.sha256);
    }
  });

  it('il controllo trova la chiave sbagliata, le protezioni spente o tolte e la catena rotta', async () => {
    const wrongKey = restoreProblems(
      await checkRestoredDatabase(restored.pool, { encryptionKey: randomBytes(32) }),
    );
    expect(wrongKey).toHaveLength(2);
    expect(wrongKey[0]).toMatch(/^Segreti del secondo fattore che non si aprono .*: 1 su 1\./);
    expect(wrongKey[1]).toMatch(/^Credenziali dei servizi che non si aprono/);

    // Chi ha i permessi del proprietario può spegnere una protezione e cambiare una riga del
    // registro: il controllo vede la protezione spenta, e la catena rotta anche dopo la
    // riaccensione.
    await restored.pool.query('alter table access_log disable trigger access_log_immutable');
    expect(restoreProblems(await checkRestoredDatabase(restored.pool))).toEqual([
      'Protezioni spente: access_log.access_log_immutable.',
    ]);
    await restored.pool.query(
      `update access_log set details = '{"cambiata": true}'::jsonb where seq = 2`,
    );
    await restored.pool.query('alter table access_log enable trigger access_log_immutable');
    expect(restoreProblems(await checkRestoredDatabase(restored.pool))).toEqual([
      'La catena del registro degli accessi è rotta alla riga 2: una riga è stata cambiata o tolta.',
    ]);

    await restored.pool.query('drop trigger change_history_no_truncate on change_history');
    const dropped = restoreProblems(await checkRestoredDatabase(restored.pool));
    expect(dropped).toHaveLength(2);
    expect(dropped[1]).toBe(
      "Protezioni mancanti o diverse da questo rilascio: 1 (CREATE TRIGGER change_history_no_truncate BEFORE TRUNCATE ON public.change_history FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Lo storico delle modifiche non si svuota')).",
    );
  });

  it('il controllo trova le migrazioni di un altro rilascio', async () => {
    const tags = (
      await restored.pool.query<{ tag: string }>('select tag from schema_migrations order by tag')
    ).rows.map((r) => r.tag);
    const lastTag = tags.at(-1)!;
    await restored.pool.query('delete from schema_migrations where tag = $1', [lastTag]);
    await restored.pool.query(
      "update schema_migrations set sha256 = repeat('0', 64) where tag = $1",
      [tags[0]],
    );
    await restored.pool.query(
      "insert into schema_migrations (tag, sha256) values ('9999_futura', '')",
    );
    const problems = restoreProblems(await checkRestoredDatabase(restored.pool));
    expect(problems.slice(0, 3)).toEqual([
      'Migrazioni che questo rilascio non conosce: 9999_futura. Il database è di un rilascio successivo: si controlla con il programma di quel rilascio.',
      `Migrazioni diverse dai file di questo rilascio: ${tags[0]}.`,
      `Migrazioni da applicare: 1 (${lastTag}). Il database è di un rilascio precedente: si applicano con «pnpm db:migrate» e si rilancia il controllo.`,
    ]);
    // Con le migrazioni di un altro rilascio le protezioni non si confrontano: prima le migrazioni.
    expect(problems.some((p) => p.startsWith('Protezioni mancanti'))).toBe(false);
  });

  it('un database che non è del programma: il controllo lo dice e si ferma', async () => {
    const empty = await createTestDatabase({ migrate: false });
    try {
      const report = await checkRestoredDatabase(empty.pool);
      expect(report.migrations).toBeNull();
      expect(restoreProblems(report)).toEqual([
        "Nel database non c'è l'elenco delle migrazioni (schema_migrations): non è un database del programma, o il ripristino non è completo.",
      ]);
    } finally {
      await empty.drop();
    }
  });
});
