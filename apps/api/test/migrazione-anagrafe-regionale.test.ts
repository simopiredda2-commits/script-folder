import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationsDir, runMigrations } from '../src/db/migrate';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * La migrazione 0063 (D302) su un database con dati, inventati: le tabelle dell'anagrafe regionale
 * prendono i nomi nazionali e le righe restano com'erano, con la provenienza, lo storico e i divieti
 * di modifica. I nomi di prima si leggono dal file della migrazione, che è storia: la prova non li
 * scrive.
 */

const TAG = '0063_anagrafe_regionale';

/** I nomi di prima e di adesso, dalle rinomine della migrazione stessa. */
function renames(): Map<string, string> {
  const sql = readFileSync(join(migrationsDir, `${TAG}.sql`), 'utf8');
  return new Map(
    [...sql.matchAll(/ALTER TABLE "(\w+)" RENAME TO "(\w+)"/g)].map((m) => [m[1]!, m[2]!]),
  );
}

describe('migrazione dell’anagrafe regionale su un database con dati (D302)', () => {
  let t: TestDatabase;
  let dir: string;
  const tables = renames();
  /** Il nome di prima di una tabella di adesso. */
  const before = (now: string) => [...tables].find(([, n]) => n === now)![0];

  beforeAll(async () => {
    t = await createTestDatabase({ migrate: false });
    // Le migrazioni fino alla 0062: la cartella copiata, senza l'ultima voce del registro.
    dir = mkdtempSync(join(tmpdir(), 'mmg-migr-anagrafe-'));
    cpSync(migrationsDir, dir, { recursive: true });
    const journalPath = join(dir, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
      entries: { tag: string }[];
    };
    journal.entries = journal.entries.filter((e) => e.tag !== TAG);
    writeFileSync(journalPath, JSON.stringify(journal));
    await runMigrations(t.pool, dir);
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await t?.drop();
  });

  it('righe, provenienza e storico restano; nomi, colonne e divieti nuovi', async () => {
    expect(tables.size).toBe(6);
    const q = (sql: string, values: unknown[] = []) => t.pool.query(sql, values);
    // Uno studio, un medico, un archivio e un paziente inventati, con un'esenzione e una scelta
    // dell'anagrafe e il collegamento con la sua anagrafica.
    const studioId = (await q(`insert into studio (name) values ('Studio inventato') returning id`))
      .rows[0].id;
    const userId = (
      await q(
        `insert into app_user (studio_id, username, display_name, password_hash, roles)
         values ($1, 'medico-inventato', 'Medico Inventato', 'x', '{owner_doctor}') returning id`,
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
    const source = (await q(`select enum_range(null::data_source)::text[] as v`)).rows[0]
      .v[0] as string;
    await q(
      `insert into exemption (patient_id, code, valid_from, source) values ($1, '013', '2026-01-01', $2)`,
      [patientId, source],
    );
    await q(
      `insert into patient_choice (patient_id, doctor_user_id, chosen_on, source)
       values ($1, $2, '2026-01-01', $3)`,
      [patientId, userId, source],
    );
    await q(
      `insert into ${before('registry_link')} (patient_id, ${before('registry_link').replace('_link', '_id')}, checked_at, outcome, registry)
       values ($1, 'ID0001', now(), 'aggiornato', '{"asl": "ASL INVENTATA"}')`,
      [patientId],
    );
    await q(
      `insert into ${before('registry_change')} (studio_id, patient_id, at, kind, change, subject, description, trigger)
       values ($1, $2, now(), 'esenzione', 'nuova', '013', 'Esenzione 013', 'manuale')`,
      [studioId, patientId],
    );
    const historyBefore = Number(
      (await q(`select count(*) as n from change_history where row_id is not null`)).rows[0].n,
    );

    await runMigrations(t.pool);

    // Le tabelle di prima non ci sono più; quelle di adesso hanno le righe.
    for (const [old, now] of tables) {
      expect((await q(`select to_regclass($1) as r`, [old])).rows[0].r).toBeNull();
      expect((await q(`select to_regclass($1) as r`, [now])).rows[0].r).toBe(now);
    }
    const link = (await q(`select * from registry_link where patient_id = $1`, [patientId]))
      .rows[0];
    expect(link).toMatchObject({
      registry_id: 'ID0001',
      outcome: 'aggiornato',
      demographics: { asl: 'ASL INVENTATA' },
      demographics_dismissed: {},
    });
    // La provenienza delle righe di prima è quella nazionale.
    expect(
      (await q(`select source::text from exemption where patient_id = $1`, [patientId])).rows,
    ).toEqual([{ source: 'registry' }]);
    expect(
      (await q(`select source::text from patient_choice where patient_id = $1`, [patientId])).rows,
    ).toEqual([{ source: 'registry' }]);
    // Lo storico già scritto resta com'era; le variazioni non si modificano né si cancellano.
    expect(
      Number(
        (await q(`select count(*) as n from change_history where row_id is not null`)).rows[0].n,
      ),
    ).toBe(historyBefore);
    await expect(q(`update registry_change set description = 'altro'`)).rejects.toThrow(
      /dall’anagrafe regionale non si modificano/,
    );
    await expect(q(`truncate registry_change`)).rejects.toThrow(/non si cancellano/);
    // Il collegamento: una modifica dell'identificativo va nello storico, la cancellazione no.
    await q(`update registry_link set registry_id = 'ID0002' where patient_id = $1`, [patientId]);
    expect(
      Number(
        (await q(`select count(*) as n from change_history where table_name = 'registry_link'`))
          .rows[0].n,
      ),
    ).toBe(1);
    await expect(q(`delete from registry_link`)).rejects.toThrow(/non si cancellano/);
  });
});
