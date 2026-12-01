/**
 * Rigenera `packages/integrations/accreditamento/casi-pss.json` dal repository del Ministero (D305):
 *
 *   pnpm --filter @mmg/api accreditamento:casi -- --ministero /percorso/it-fse-accreditamento-v2
 *
 * La cartella è una copia locale (git clone) di `ministero-salute/it-fse-accreditamento-v2`, fuori
 * dal repository (D92). Il comando non scarica niente: legge i file, ne scrive commit e impronte.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readXlsx } from '@mmg/reference';
import {
  CASES_FILE,
  documentCaseNumber,
  type AccreditationCase,
  type AccreditationCases,
  type RequiredSection,
  type SourceFile,
} from '@mmg/integrations/accreditamento';

const REPOSITORY = 'ministero-salute/it-fse-accreditamento-v2';
const TEST_DIR = 'Test Case';
const OK_FILE = join(
  TEST_DIR,
  'Validazione',
  '8-Profilo Sanitario Sintetico',
  'CDA2_Profilo_Sanitario_Sintetico_OK.xlsx',
);
const WHITELIST = join(TEST_DIR, 'CF WHITELIST.txt');
const SECTION = /^ClinicalDocument\/component\/structuredBody\/component\/section\[@ID=([^\]]+)\]$/;
const CF = /^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$/;

function source(dir: string, file: string): SourceFile & { content: Buffer } {
  const content = readFileSync(join(dir, file));
  return {
    file,
    sha256: createHash('sha256').update(content).digest('hex'),
    bytes: content.length,
    content,
  };
}

const plain = ({ file, sha256, bytes }: SourceFile): SourceFile => ({ file, sha256, bytes });

/** Indice delle colonne dall'intestazione, per nome. */
function columns(header: string[], names: string[]): number[] {
  return names.map((n) => {
    const i = header.findIndex((h) => h.trim().toUpperCase() === n.toUpperCase());
    if (i < 0) throw new Error(`Colonna «${n}» non trovata nell'intestazione`);
    return i;
  });
}

/** Le righe del Profilo della checklist (foglio TestCases). */
function pssCases(rows: string[][]): AccreditationCase[] {
  const headerAt = rows.findIndex((r) => r[0]?.trim() === 'ID');
  if (headerAt < 0) throw new Error('Intestazione dei casi non trovata nel foglio TestCases');
  const [id, service, type, name, description, outcome] = columns(rows[headerAt]!, [
    'ID',
    'SERVIZIO',
    'Tipo Documento',
    'NOME CASO TEST',
    'DESCRIZIONE CASO TEST',
    'CASO OK / KO',
  ]);
  return rows
    .slice(headerAt + 1)
    .filter((r) => /^\d+$/.test(r[id!]?.trim() ?? '') && r[type!]?.trim() === 'PSS')
    .map((r) => {
      const expected = r[outcome!]!.trim();
      if (expected !== 'OK' && expected !== 'KO')
        throw new Error(`Caso ${r[id!]}: esito atteso «${expected}»`);
      return {
        id: Number(r[id!]),
        service: r[service!]!.trim(),
        documentType: 'PSS',
        name: r[name!]!.trim(),
        description: r[description!]!.trim(),
        expected,
      };
    });
}

/** Le sezioni obbligatorie di un caso OK, con il loro codice (foglio «PSS - Caso di Test N»). */
function requiredSections(rows: string[][]): RequiredSection[] {
  const header = rows[0]!.map((h) => h.trim());
  const path = header.indexOf('Path');
  const mandatory = header.findIndex((h) => /^Obbligatorietà per Test case/i.test(h));
  const note = header.indexOf('Note');
  if (path < 0 || mandatory < 0 || note < 0)
    throw new Error('Intestazione del foglio dei casi OK non riconosciuta');
  const codes = new Map<string, string>();
  for (const r of rows) {
    const m = /section\[@ID=([^\]]+)\]\/code\/@code$/.exec(r[path] ?? '');
    const code = /[“"]\s*([^"”]+?)\s*[”"]/.exec(r[note] ?? '')?.[1];
    if (m && code) codes.set(m[1]!, code);
  }
  return rows
    .filter((r) => SECTION.test(r[path] ?? '') && r[mandatory]?.trim() === 'OBBLIGATORIO')
    .map((r) => {
      const label = SECTION.exec(r[path]!)![1]!;
      const code = codes.get(label);
      if (!code) throw new Error(`Codice della sezione ${label} non trovato`);
      return { label, code };
    });
}

function readMinistryCases(dir: string): AccreditationCases {
  const checklistName = readdirSync(join(dir, TEST_DIR)).find((n) =>
    /^accreditamento-checklist.*\.xlsx$/.test(n),
  );
  if (!checklistName) throw new Error(`Checklist non trovata in ${join(dir, TEST_DIR)}`);
  const checklist = source(dir, join(TEST_DIR, checklistName));
  const okFile = source(dir, OK_FILE);
  const whitelist = source(dir, WHITELIST);
  const testCases = readXlsx(checklist.content, { sheet: 'TestCases' }).rows;
  const cases = pssCases(testCases);
  const columns = testCases.find((r) => r[0]?.trim() === 'ID')!.map((h) => h.trim());
  const requiredByCase: Record<string, RequiredSection[]> = {};
  for (const c of cases.filter((x) => x.expected === 'OK')) {
    const n = documentCaseNumber(c.name);
    const sheet = `PSS - Caso di Test ${n}`;
    let rows: string[][];
    try {
      rows = readXlsx(okFile.content, { sheet }).rows;
    } catch (err) {
      if (!/non trovato/.test((err as Error).message)) throw err;
      // Il caso non ha un foglio di sezioni (nella 9.1.1 il caso rapido, CT25): lo si dice.
      console.warn(
        `Caso ${c.id} (${c.name}): nessun foglio «${sheet}», nessuna sezione richiesta.`,
      );
      continue;
    }
    requiredByCase[String(c.id)] = requiredSections(rows);
  }
  const fiscalCodes = whitelist.content
    .toString('utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => CF.test(l));
  const commit = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  return {
    source: {
      repository: REPOSITORY,
      commit,
      checklist: {
        ...plain(checklist),
        version: /_V([\d.]+)\.xlsx$/.exec(checklistName)?.[1] ?? '',
      },
      okCases: plain(okFile),
      whitelist: plain(whitelist),
    },
    fiscalCodes,
    columns,
    cases,
    requiredSections: requiredByCase,
  };
}

const at = process.argv.indexOf('--ministero');
const dir = at >= 0 ? process.argv[at + 1] : undefined;
if (!dir) {
  console.error('Uso: accreditamento:casi -- --ministero <copia di it-fse-accreditamento-v2>');
  process.exit(2);
}
const data = readMinistryCases(dir);
writeFileSync(CASES_FILE, `${JSON.stringify(data, null, 2)}\n`);
console.log(
  `Checklist ${data.source.checklist.version} (commit ${data.source.commit.slice(0, 7)}): ` +
    `${data.cases.length} casi del Profilo, ${data.fiscalCodes.length} codici fiscali.`,
);
for (const [id, sections] of Object.entries(data.requiredSections))
  console.log(`Caso ${id}: ${sections.length} sezioni obbligatorie.`);
