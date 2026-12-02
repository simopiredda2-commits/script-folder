import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadMappings, TRANSCRIPTIONS_DIR } from '@mmg/reference';
import type { Database } from '../../src/db/client';
import { importReferenceData } from '../../src/reference/importer';

const BASE = 'dm-2023-11-15-elenco-art-139';

/**
 * L'elenco delle malattie dell'art. 139 del repository (D320), copiato in `work` con chi lo ha
 * controllato e importato: senza il controllo non entra (A8). Restituisce l'esito dell'importazione.
 */
export async function importOccupationalDiseaseList(db: Database, work: string): Promise<string[]> {
  const root = join(work, 'trascrizioni-malattie-professionali');
  const dir = join(root, 'malattie-professionali');
  mkdirSync(dir, { recursive: true });
  const from = (ext: string) =>
    join(TRANSCRIPTIONS_DIR, 'malattie-professionali', `${BASE}.${ext}`);
  cpSync(from('csv'), join(dir, `${BASE}.csv`));
  const sheet = JSON.parse(readFileSync(from('json'), 'utf-8')) as Record<string, unknown>;
  writeFileSync(
    join(dir, `${BASE}.json`),
    JSON.stringify({ ...sheet, controllato_da: 'Persona di prova' }),
  );
  const syncDir = join(work, 'senza-sync-malattie-professionali');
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
