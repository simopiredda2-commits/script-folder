import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMappings } from '@mmg/reference';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EXAMPLE_TRANSCRIPTIONS,
  runSyncOnExample,
  serveExampleSite,
  type ExampleSite,
} from '../../../src/reference/example-site';
import { ReferenceData } from '../../../src/reference/lookup';
import {
  beginReferenceUpdate,
  issuesOf,
  type SeriesStatus,
  type UpdateRun,
  type UpdateSetup,
} from '../../../src/reference/update';
import { createTestDatabase, type TestDatabase } from '../../helpers/test-db';

/**
 * Aggiornamento delle banche dati (D156) con le fonti d'esempio del Piemonte: il catalogo regionale
 * controllato a ogni giro, e un documento nuovo nella pagina del catalogo. Il resto
 * dell'aggiornamento si prova con le fonti nazionali (aggiornamento-banche-dati.test.ts).
 */
describe('aggiornamento delle banche dati: le fonti del Piemonte (D156)', () => {
  let t: TestDatabase;
  let site: ExampleSite;
  let work: string;
  let setup: UpdateSetup;

  beforeAll(async () => {
    t = await createTestDatabase();
    site = await serveExampleSite();
    work = mkdtempSync(join(tmpdir(), 'mmg-aggiornamento-piemonte-'));
    setup = {
      dataDir: join(work, 'dati-pubblici'),
      transcriptionsDir: EXAMPLE_TRANSCRIPTIONS,
      mappings: loadMappings(),
      sync: (dest, signal) => runSyncOnExample(site, dest, [], signal),
    };
  });
  afterAll(async () => {
    await site?.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  const run = async (now = new Date()) =>
    (
      await beginReferenceUpdate(t.db, setup, {
        trigger: 'comando',
        requestedBy: 'prova',
        now: () => now,
      })
    ).done;
  const statusOf = (r: UpdateRun, series: string) =>
    (r.seriesStatus as SeriesStatus[]).find((x) => x.series === series)!;
  const reference = () => new ReferenceData(t.db, loadMappings());
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());

  it('primo giro: il catalogo regionale in uso, con la sua fonte controllata', async () => {
    const r = await run();
    expect(r.outcome, r.message ?? '').toBe('ok');
    const st = statusOf(r, 'catalogo-piemonte');
    expect(st.checkFailed).toBe(false);
    expect(st.pending).toEqual([]);
    expect(st.checkedAt).not.toBeNull();
  });

  it('documento nuovo nella pagina del catalogo: scaricato e segnalato, la versione in uso resta', async () => {
    site.override(
      'regions/piemonte/catalogo.html',
      new TextEncoder().encode(
        '<html><body><a href="/regions/piemonte/attach/catalogo_prova_allegato_c.pdf">Allegato C</a>' +
          '<a href="/regions/piemonte/attach/catalogo_nuovo.pdf">Catalogo nuovo</a></body></html>',
      ),
    );
    site.override(
      'regions/piemonte/attach/catalogo_nuovo.pdf',
      new TextEncoder().encode('%PDF-1.4 catalogo nuovo di prova'),
    );
    const r = await run();
    expect(r.outcome).toBe('da_verificare');
    expect(statusOf(r, 'catalogo-piemonte').pending.join(' ')).toMatch(
      /documenti nuovi della fonte da trascrivere: catalogo_nuovo\.pdf/,
    );
    expect(issuesOf(r)).toContainEqual(
      expect.objectContaining({
        level: 'da_verificare',
        source: 'piemonte_catalogo',
        file: 'catalogo_nuovo.pdf',
        what: 'serve una trascrizione',
      }),
    );
    const [catalogo] = await reference().versions(today, ['prestazioni']);
    expect(catalogo).toMatchObject({ series: 'catalogo-piemonte', stale: true });
    // In uso resta la trascrizione controllata (A8): i dati del PDF nuovo non si estraggono da soli.
    expect(catalogo!.title).toMatch(/catalogo/i);
  });
});
