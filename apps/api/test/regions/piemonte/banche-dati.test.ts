import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMappings, readSyncState } from '@mmg/reference';
import { eq } from 'drizzle-orm';
import { strToU8 } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { referenceDataset } from '../../../src/db/schema';
import { studioDate } from '../../../src/prescriptions/rules-check';
import {
  EXAMPLE_TRANSCRIPTIONS,
  runSyncOnExample,
  serveExampleSite,
  type ExampleSite,
} from '../../../src/reference/example-site';
import { importReferenceData, type ImportLine } from '../../../src/reference/importer';
import { ReferenceData } from '../../../src/reference/lookup';
import { createTestDatabase, type TestDatabase } from '../../helpers/test-db';

const byFile = (report: ImportLine[]) => Object.fromEntries(report.map((r) => [r.file, r]));

/**
 * Le banche dati del Piemonte dall'output di sync al database: le fonti d'esempio del pacchetto
 * (DPC, catalogo, esenzioni e prestazioni) e le loro trascrizioni, con l'AIR d'esempio. Il resto si
 * prova con le fonti nazionali (banche-dati.test.ts).
 */
describe('banche dati del Piemonte: dall’output di sync al database', () => {
  let t: TestDatabase;
  let site: ExampleSite;
  let work: string;
  let syncDir: string;
  const repo = loadMappings();
  const today = studioDate(new Date());
  const imp = (extra: Partial<Parameters<typeof importReferenceData>[0]> = {}) =>
    importReferenceData({
      db: t.db,
      syncDir,
      mappings: repo,
      transcriptionsDir: EXAMPLE_TRANSCRIPTIONS,
      importedBy: 'prova',
      ...extra,
    });

  beforeAll(async () => {
    t = await createTestDatabase();
    site = await serveExampleSite();
    work = mkdtempSync(join(tmpdir(), 'mmg-bd-piemonte-'));
    syncDir = join(work, 'dati-pubblici');
    const run = await runSyncOnExample(site, syncDir);
    expect(run.code, run.output).toBe(0);
  }, 60_000);
  afterAll(async () => {
    await site?.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it('sync registra i PDF delle fonti del Piemonte nello stato che si importa', () => {
    const keys = readSyncState(syncDir).map((e) => `${e.fonte}/${e.chiave}`);
    expect(keys.filter((k) => k.startsWith('piemonte_')).sort()).toEqual([
      'piemonte_catalogo/catalogo_prova_allegato_c.pdf',
      'piemonte_dpc/farmaci_pht_dpc.pdf',
      'piemonte_esenzioni_prestazioni/esenzioni_prestazioni_prova.pdf',
    ]);
  });

  it('senza trascrizioni il PDF della DPC chiede una trascrizione', async () => {
    const r = byFile(await imp({ transcriptionsDir: undefined }));
    expect(r['piemonte_dpc/farmaci_pht_dpc.pdf']!.outcome).toBe('serve_trascrizione');
  });

  it('con le trascrizioni entrano DPC, catalogo ed esenzioni; l’AIR vale solo in Piemonte', async () => {
    const r = byFile(await imp());
    expect(r['piemonte_dpc/farmaci_pht_dpc.json']).toMatchObject({ outcome: 'importato', rows: 1 });
    // Un PDF trascritto non chiede più la trascrizione.
    expect(r['piemonte_dpc/farmaci_pht_dpc.pdf']).toBeUndefined();
    expect(r['esenzioni/catalogo-esenzioni.json']!.notes.join()).toMatch(
      /origine non verificabile/,
    );
    // D152: a ogni catalogo nuovo il rapporto ripete la prova della regola delle visite.
    expect(r['piemonte_catalogo/catalogo_prova_allegato_c.json']!.notes).toContain(
      'voci riconosciute come visite dalla descrizione: 1 su 2',
    );
    const [dpc] = await t.db
      .select()
      .from(referenceDataset)
      .where(eq(referenceDataset.kind, 'farmaci_dpc'));
    expect(dpc).toMatchObject({
      origin: 'trascrizione',
      validFrom: '2026-07-09',
      validFromBasis: 'atto',
      checkedBy: 'Seconda persona di prova',
      source: 'piemonte_dpc',
    });
    expect(dpc!.originSha256).toMatch(/^[0-9a-f]{64}$/);
    // L'AIR d'esempio vale solo in Piemonte, come la trascrizione vera (D232, D239).
    const air = await t.db
      .select({ region: referenceDataset.scopeRegion, asl: referenceDataset.scopeAsl })
      .from(referenceDataset)
      .where(eq(referenceDataset.series, 'piemonte-prestazioni-aggiuntive'));
    expect(air).toEqual([{ region: 'Piemonte', asl: null }]);
  });

  it('il catalogo in uso vale dalla data del suo atto (A6)', async () => {
    const versions = await new ReferenceData(t.db, repo).versions(today);
    expect(versions.find((v) => v.series === 'catalogo-piemonte')).toMatchObject({
      validFrom: '2026-10-30',
      act: 'Catalogo di prova delle prestazioni',
    });
  });

  it('PDF cambiato dopo la trascrizione: la trascrizione è superata e non entra', async () => {
    const copy = join(work, 'pdf-nuovo');
    cpSync(syncDir, copy, { recursive: true });
    site.override(
      'regions/piemonte/media/57684/download.pdf',
      strToU8('%PDF-1.4\nversione nuova di prova\n%%EOF\n'),
    );
    const run = await runSyncOnExample(site, copy, ['--solo', 'piemonte_dpc', '--forza']);
    expect(run.code, run.output).toBe(0);
    const r = byFile(await imp({ syncDir: copy }));
    expect(r['piemonte_dpc/farmaci_pht_dpc.json']!.outcome).toBe('trascrizione_superata');
  });
});
