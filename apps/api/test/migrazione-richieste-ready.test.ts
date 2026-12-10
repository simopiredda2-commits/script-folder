import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationsDir, runMigrations } from '../src/db/migrate';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * La migrazione 0117 (D461) su un database con richieste inventate: «In lavorazione» non c'è più.
 * La richiesta con la domanda al paziente diventa «in attesa del paziente», con la domanda nella
 * conversazione; le altre tornano da trattare, prese in carico da chi le lavorava. Le chiuse
 * restano come sono, e il vincolo dell'esito torna.
 */
describe('migrazione delle richieste come in Ready! su un database con dati (D461)', () => {
  let t: TestDatabase;
  let dir: string;

  beforeAll(async () => {
    t = await createTestDatabase({ migrate: false });
    // Le migrazioni fino alla 0116: la cartella copiata, senza le voci dalla 0117 in poi.
    dir = mkdtempSync(join(tmpdir(), 'mmg-migr-richieste-'));
    cpSync(migrationsDir, dir, { recursive: true });
    const journalPath = join(dir, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
      entries: { idx: number; tag: string }[];
    };
    journal.entries = journal.entries.filter((e) => e.idx < 117);
    writeFileSync(journalPath, JSON.stringify(journal));
    await runMigrations(t.pool, dir);
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await t?.drop();
  });

  it('in lavorazione diventa in attesa del paziente o da trattare, presa in carico', async () => {
    const q = (sql: string, values: unknown[] = []) => t.pool.query(sql, values);
    const studioId = (await q(`insert into studio (name) values ('Studio inventato') returning id`))
      .rows[0].id;
    const userId = (
      await q(
        `insert into app_user (studio_id, username, display_name, password_hash, roles)
         values ($1, 'segreteria-inventata', 'Segreteria Inventata', 'x', '{secretary}') returning id`,
        [studioId],
      )
    ).rows[0].id;
    const archiveId = (
      await q(
        `insert into archive (studio_id, owner_user_id, name) values ($1, $2, 'Archivio') returning id`,
        [studioId, userId],
      )
    ).rows[0].id;
    const patientId = (
      await q(
        `insert into patient (studio_id, archive_id, first_name, last_name, sex, birth_date, fiscal_code)
         values ($1, $2, 'Paziente', 'Inventato', 'F', '1970-01-01', 'NVNPZN70A41X000Y') returning id`,
        [studioId, archiveId],
      )
    ).rows[0].id;
    const add = async (status: string, outcome: string | null, handled: boolean) =>
      (
        await q(
          `insert into patient_request (patient_id, kind, text, status, outcome, handled_by, handled_at, created_at)
           values ($1, 'other', 'Richiesta inventata', $2, $3, $4, $5, '2026-12-01T08:00:00Z') returning id`,
          [
            patientId,
            status,
            outcome,
            handled ? userId : null,
            handled ? '2026-12-02T09:30:00Z' : null,
          ],
        )
      ).rows[0].id as string;
    const asked = await add('in_progress', 'Chiesto al paziente: Serve la lettera', true);
    const working = await add('in_progress', null, true);
    const closed = await add('rejected', 'Serve prima la visita', true);
    const fresh = await add('open', null, false);

    await runMigrations(t.pool);

    const rows = new Map(
      (
        await q(
          `select id, status::text, outcome, messages, taken_by, taken_at from patient_request`,
        )
      ).rows.map((r: { id: string }) => [r.id, r]),
    );
    expect(rows.get(asked)).toMatchObject({
      status: 'waiting_patient',
      outcome: null,
      taken_by: userId,
      messages: [
        {
          da: 'studio',
          autore: 'Segreteria Inventata',
          testo: 'Serve la lettera',
          il: '2026-12-02T09:30:00.000Z',
        },
      ],
    });
    expect(rows.get(working)).toMatchObject({ status: 'open', taken_by: userId, messages: null });
    expect(rows.get(closed)).toMatchObject({
      status: 'rejected',
      outcome: 'Serve prima la visita',
    });
    expect(rows.get(fresh)).toMatchObject({ status: 'open', taken_by: null, taken_at: null });
    // Il vincolo dell'esito c'è di nuovo, e lo stato vecchio non c'è più.
    await expect(
      q(`update patient_request set outcome = null where id = $1`, [closed]),
    ).rejects.toThrow(/patient_request_outcome/);
    await expect(
      q(`update patient_request set status = 'in_progress' where id = $1`, [fresh]),
    ).rejects.toThrow();
  });
});
