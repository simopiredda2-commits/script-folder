import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { PRODUCT_NAME } from '../brand';

/** Radice del repository. */
export const repoRoot = join(import.meta.dirname, '..', '..', '..');

/** Cartelle di codice in cui il nome del prodotto non deve comparire. */
export const guardedRoots = [
  'apps',
  'packages',
  'sync',
  'fixtures',
  'scripts',
  'deploy',
  'scanner',
];

/** Unica eccezione: il pacchetto del marchio. */
export const allowedPrefix = ['packages', 'brand', ''].join(sep);

/**
 * Copie di file di terzi, identiche agli originali: non le scriviamo noi. La parola ci compare come
 * codice del vocabolario HL7 (ActClass «FOLDER»), non come nome del prodotto (D305). Si saltano solo
 * finché il contenuto ha l'impronta dell'originale: un file cambiato si controlla come gli altri.
 */
export const thirdPartyCopies: ReadonlyMap<string, string> = new Map([
  [
    join('packages', 'integrations', 'fse-ufficiale', 'xsd', 'coreschemas', 'voc.xsd'),
    '6f4cd8a02b89f4dcd2e8b451e7bb74cab4c09d205e05a2252385f1d00e05985a',
  ],
]);

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/**
 * Cartelle generate dalla costruzione del programma per lo scanner (D419), fuori dal repository:
 * il marchio, scritto da questo pacchetto con il nome, e le uscite di .NET.
 */
const generatedDirs = new Set([join('scanner', 'App', 'marchio')]);
const scannerBuildDirs = new Set(['bin', 'obj']);

const skippedDirs = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.vite',
  '__pycache__',
  'test-results',
  'playwright-report',
]);

export interface Occurrence {
  file: string;
  line: number;
  text: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Il nome del prodotto in qualsiasi combinazione di maiuscole e minuscole. */
export const namePattern = new RegExp(escapeRegExp(PRODUCT_NAME), 'i');

/**
 * Cerca il nome del prodotto nei percorsi e nel contenuto dei file di testo sotto `roots`,
 * saltando `allowed` (percorso relativo alla radice).
 */
export function findNameOccurrences(
  root: string = repoRoot,
  roots: string[] = guardedRoots,
  allowed: string | null = allowedPrefix,
  copies: ReadonlyMap<string, string> = thirdPartyCopies,
): Occurrence[] {
  const found: Occurrence[] = [];
  const visit = (abs: string) => {
    const rel = relative(root, abs);
    if (allowed && (rel + sep).startsWith(allowed)) return;
    const st = statSync(abs);
    if (st.isDirectory()) {
      const name = abs.split(sep).pop()!;
      if (skippedDirs.has(name) || generatedDirs.has(rel)) return;
      if (rel.startsWith(`scanner${sep}`) && scannerBuildDirs.has(name)) return;
      for (const entry of readdirSync(abs)) visit(join(abs, entry));
      return;
    }
    if (namePattern.test(rel)) found.push({ file: rel, line: 0, text: '(nel percorso)' });
    const buf = readFileSync(abs);
    if (buf.includes(0)) return; // file binario
    if (copies.get(rel) === sha256(buf)) return; // copia identica di un file di terzi
    buf
      .toString('utf8')
      .split('\n')
      .forEach((text, i) => {
        if (namePattern.test(text)) found.push({ file: rel, line: i + 1, text: text.trim() });
      });
  };
  for (const r of roots) {
    const abs = join(root, r);
    try {
      statSync(abs);
    } catch {
      continue;
    }
    visit(abs);
  }
  return found;
}
