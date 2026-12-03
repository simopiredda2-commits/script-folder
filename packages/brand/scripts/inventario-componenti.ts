import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { componentInventory } from './component-inventory';

/**
 * Rigenera l'inventario dei componenti (D324) dopo un cambio delle dipendenze: la prova
 * `inventario-componenti.test.ts` confronta il file nel repository con quello generato.
 */
const repoRoot = join(import.meta.dirname, '..', '..', '..');
const target = join(repoRoot, 'docs', 'procedure', 'inventario-componenti.cdx.json');
writeFileSync(target, componentInventory(repoRoot));
console.log(`Scritto ${target}`);
