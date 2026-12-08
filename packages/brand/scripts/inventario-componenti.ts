import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { componentInventory } from './component-inventory';
import { scannerInventory } from './scanner';

/**
 * Rigenera gli inventari dei componenti (D324) dopo un cambio delle dipendenze: quello del
 * programma web e quello del programma per lo scanner (D419). Le prove
 * `inventario-componenti.test.ts` e `scanner.test.ts` confrontano i file con quelli generati.
 */
const repoRoot = join(import.meta.dirname, '..', '..', '..');
const procedures = join(repoRoot, 'docs', 'procedure');
for (const [file, content] of [
  ['inventario-componenti.cdx.json', componentInventory(repoRoot)],
  ['inventario-componenti-scanner.cdx.json', scannerInventory(repoRoot)],
] as const) {
  writeFileSync(join(procedures, file), content);
  console.log(`Scritto ${join(procedures, file)}`);
}
