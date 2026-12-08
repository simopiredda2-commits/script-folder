import { join } from 'node:path';
import { writeScannerBrand } from './scanner';

/**
 * Prima di costruire il programma per lo scanner: scrive in scanner/App/marchio il marchio e
 * l'elenco dei componenti (D419). La costruzione di rilascio senza questi file si ferma.
 */
const repoRoot = join(import.meta.dirname, '..', '..', '..');
const target = join(repoRoot, 'scanner', 'App', 'marchio');
writeScannerBrand(repoRoot, target);
console.log(`Scritto ${target}`);
