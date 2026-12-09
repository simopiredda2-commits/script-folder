import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadMappings, TRANSCRIPTIONS_DIR } from '@mmg/reference';
import type { Database } from '../../src/db/client';
import { importReferenceData } from '../../src/reference/importer';

/**
 * Le trascrizioni del repository di alcune cartelle (per esempio `icd9cm`), copiate in `work` con
 * chi le ha controllate e importate: senza il controllo non entrano (A8). Dà gli esiti
 * dell'importazione, uno per foglio.
 */
export async function importCheckedTranscriptions(
  db: Database,
  work: string,
  dirs: readonly string[],
): Promise<string[]> {
  const name = dirs.join('-');
  const root = join(work, `trascrizioni-${name}`);
  for (const d of dirs) {
    const to = join(root, d);
    cpSync(join(TRANSCRIPTIONS_DIR, d), to, { recursive: true });
    for (const f of readdirSync(to).filter((n) => n.endsWith('.json'))) {
      const sheet = JSON.parse(readFileSync(join(to, f), 'utf-8')) as Record<string, unknown>;
      writeFileSync(join(to, f), JSON.stringify({ ...sheet, controllato_da: 'Persona di prova' }));
    }
  }
  const syncDir = join(work, `senza-sync-${name}`);
  mkdirSync(syncDir, { recursive: true });
  writeFileSync(join(syncDir, 'stato.json'), JSON.stringify({ versione: 1, file: {} }));
  const report = await importReferenceData({
    db,
    syncDir,
    transcriptionsDir: root,
    mappings: loadMappings(),
    importedBy: 'prova',
  });
  return report.map((r) => r.outcome);
}
