import { rmSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patient } from '../../../src/db/schema';
import { importPpipCatalog } from '../../helpers/ppip';
import { createScenario, login, type Scenario } from '../../helpers/scenario';
import { createTestDatabase, type TestDatabase } from '../../helpers/test-db';

/**
 * Le prestazioni aggiuntive dell'accordo integrativo regionale del Piemonte (AIR 2024, art. 35,
 * comma 4), trascritte nel pacchetto: valgono dal 1/1/2025, prima dell'allegato 6 dell'ACN
 * 2022-2024, accanto alle sue voci (D212). Il resto delle prestazioni aggiuntive si prova con un
 * accordo inventato (apps/api/test/ppip.test.ts).
 */
describe('prestazioni aggiuntive dell’AIR del Piemonte (D212)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let work: string;
  let cookie = '';

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: new Date('2026-11-20T11:00:00Z') });
    cookie = await login(s, 'titolare');
    const imported = await importPpipCatalog(t.db);
    work = imported.work;
    // L'ACN e l'AIR del pacchetto.
    expect(imported.outcomes).toEqual(['importato', 'importato']);
  });
  afterAll(async () => {
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  const at = async (data: string) =>
    (
      await s.app.inject({
        method: 'GET',
        url: `/api/prestazioni-aggiuntive/catalogo?data=${data}`,
        headers: { cookie },
      })
    ).json().voci as { codice: string; compenso: number | null }[];

  it('l’AIR dal 1/1/2025, dopo le voci dell’ACN; prima del 2025 nulla', async () => {
    const october = (await at('2026-10-15')).map((v) => v.codice);
    expect(october.at(-1)).toBe('AIR35.4');
    expect(october).toContain('A1');
    expect((await at('2026-10-15')).find((v) => v.codice === 'AIR35.4')).toMatchObject({
      compenso: 55,
    });
    expect((await at('2025-06-01')).map((v) => v.codice)).toEqual(['AIR35.4']);
    expect(await at('2024-06-01')).toEqual([]);
  });

  it('la voce dell’AIR si registra anche prima dell’ACN 2022-2024', async () => {
    const [pt] = await t.db
      .select()
      .from(patient)
      .where(eq(patient.archiveId, s.archives.titolare))
      .orderBy(patient.lastName, patient.firstName);
    const res = await s.app.inject({
      method: 'POST',
      url: `/api/pazienti/${pt!.id}/ppip`,
      headers: { cookie },
      payload: { codice: 'AIR35.4', data: '2025-12-01', luogo: 'studio' },
    });
    expect(res.statusCode, res.body).toBe(201);
  });
});
