/**
 * Il programma per lo scanner (D378, D419) visto dal pacchetto del marchio. Il programma è in .NET
 * e non scrive il nome del prodotto (regola 6): prima della costruzione prende da qui il marchio
 * (nome, colori, caratteri, loghi) e l'elenco dei componenti di terze parti con le loro licenze.
 * Qui c'è anche il suo inventario dei componenti in CycloneDX 1.7 (D324), fatto come quello del
 * programma web, dai file di blocco di NuGet e dal registro delle licenze (scanner/licenze.json).
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Enums, Models, Serialize, Spec } from '@cyclonedx/cyclonedx-library';
import { COMPANY_BRAND, PRODUCT_NAME } from '../brand';
import { license, website } from './component-inventory';

/** Il titolo del programma, uguale a quello che scrive il programma stesso. */
export const SCANNER_TITLE = 'Programma per lo scanner';

/** Una voce del registro delle licenze del programma. */
export interface ScannerEntry {
  nome: string;
  versione: string;
  licenza: string;
  verifica: 'espressione' | 'file' | 'fonte' | 'come';
  copyright: string;
  sito: string | null;
  /** Solo per le prove: non entra nel programma. */
  prove?: boolean;
  /** Solo dentro NAPS2.Worker.exe, il processo a 32 bit di NAPS2 per gli scanner TWAIN su Windows. */
  'solo-nel-worker'?: boolean;
  /** Impronta SHA-512 del pacchetto di NuGet, in base64 (per il runtime). */
  sha512?: string;
  fonte?: string;
}

/** Il registro delle licenze del programma (scanner/licenze.json). */
export interface ScannerRegistry {
  nota: string;
  /** Pacchetti di NuGet. */
  pacchetti: ScannerEntry[];
  /** Progetti di NAPS2 che non sono pacchetti. */
  progetti: ScannerEntry[];
  /** Il runtime .NET che il programma porta con sé, per ogni sistema per cui si costruisce. */
  piattaforma: ScannerEntry[];
  /** NAPS2.Worker.exe: da quale pacchetto viene, da quale revisione di NAPS2, che cosa contiene. */
  worker: { pacchetto: string; file: string; revisione: string; contenuto: string[] };
}

export function scannerRegistry(repoRoot: string): ScannerRegistry {
  return JSON.parse(
    readFileSync(join(repoRoot, 'scanner', 'licenze.json'), 'utf-8'),
  ) as ScannerRegistry;
}

/** Una voce di un file di blocco di NuGet (packages.lock.json). */
interface LockEntry {
  type: 'Direct' | 'Transitive' | 'Project' | 'CentralTransitive';
  resolved?: string;
  contentHash?: string;
  dependencies?: Record<string, string>;
}

/** Le sezioni di un file di blocco: «net10.0» e quelle per sistema («net10.0/win-x64»). */
export function scannerLock(
  repoRoot: string,
  project: string,
): Record<string, Record<string, LockEntry>> {
  const doc = JSON.parse(
    readFileSync(join(repoRoot, 'scanner', project, 'packages.lock.json'), 'utf-8'),
  ) as { dependencies: Record<string, Record<string, LockEntry>> };
  return doc.dependencies;
}

/** I pacchetti di uno o più progetti, «nome» → versione, da tutte le sezioni. */
export function lockedPackages(repoRoot: string, projects: string[]): Map<string, string> {
  const found = new Map<string, string>();
  for (const project of projects)
    for (const section of Object.values(scannerLock(repoRoot, project)))
      for (const [name, entry] of Object.entries(section))
        if (entry.type !== 'Project' && entry.resolved) found.set(name, entry.resolved);
  return found;
}

/** La versione del programma, da scanner/Directory.Build.props. */
export function scannerVersion(repoRoot: string): string {
  const props = readFileSync(join(repoRoot, 'scanner', 'Directory.Build.props'), 'utf-8');
  const m = /<Version>([^<]+)<\/Version>/.exec(props);
  if (!m) throw new Error('Manca la versione in scanner/Directory.Build.props');
  return m[1]!;
}

/** Impronta SHA-512 di NuGet (in base64) come esadecimale. */
export function nugetSha512Hex(contentHash: string): string {
  const hex = Buffer.from(contentHash, 'base64').toString('hex');
  if (hex.length !== 128)
    throw new Error(`Impronta SHA-512 di lunghezza sbagliata: ${contentHash}`);
  return hex;
}

export const nugetPurl = (name: string, version: string) =>
  `pkg:nuget/${encodeURIComponent(name)}@${encodeURIComponent(version)}`;

/** Il nome dell'archivio del codice sorgente di NAPS2 che si distribuisce con il programma. */
export const naps2SourceArchive = (revision: string) =>
  `sorgente-naps2-${revision.slice(0, 12)}.tar.gz`;

/** I sistemi per cui si costruisce il programma, come li scrive .NET, e il loro nome. */
const SYSTEMS: Record<string, string> = {
  'win-x64': 'Windows',
  'osx-arm64': 'Mac con processore Apple',
  'osx-x64': 'Mac con processore Intel',
};

/** I caratteri inclusi nel programma: pacchetto, file nel pacchetto, nome nel programma. */
const FONTS = [
  ['@fontsource/ibm-plex-sans', 'ibm-plex-sans-latin-400-normal.woff2', 'ibm-plex-sans-400.woff2'],
  ['@fontsource/ibm-plex-sans', 'ibm-plex-sans-latin-600-normal.woff2', 'ibm-plex-sans-600.woff2'],
  ['@fontsource/ibm-plex-mono', 'ibm-plex-mono-latin-400-normal.woff2', 'ibm-plex-mono-400.woff2'],
  [
    '@fontsource/special-gothic-expanded-one',
    'special-gothic-expanded-one-latin-400-normal.woff2',
    'special-gothic-expanded-one-400.woff2',
  ],
] as const;

const described = (e: ScannerEntry) => [
  `${e.nome} ${e.versione}`,
  `  Licenza: ${e.licenza}`,
  `  Titolari: ${e.copyright}`,
  ...(e.sito ? [`  Sito: ${e.sito}`] : []),
  '',
];

/** L'elenco dei componenti di terze parti, per la cartella LICENZE del programma. */
export function thirdPartyNotice(repoRoot: string): string {
  const registry = scannerRegistry(repoRoot);
  const program = registry.pacchetti.filter((p) => !p.prove && !p['solo-nel-worker']);
  const runtime = registry.piattaforma.filter((p) => !p['solo-nel-worker']);
  const lines = [
    `${SCANNER_TITLE} – ${PRODUCT_NAME} by ${COMPANY_BRAND}, versione ${scannerVersion(repoRoot)}`,
    '',
    'Componenti di terze parti inclusi nel programma, con le loro licenze. In questa cartella ci sono',
    'i testi delle licenze (LGPL-2.1-or-later.txt, Apache-2.0.txt, BSD-3-Clause.txt, MIT.txt e, per i',
    'caratteri, OFL-*.txt) e, nelle cartelle «pacchetti», «piattaforma» e «worker», i file di licenza e',
    'di avviso così come sono nei pacchetti, ognuno nella cartella «nome-versione».',
    '',
    '1. Librerie del programma',
    '',
  ];
  for (const p of program) lines.push(...described(p));
  lines.push(
    '2. Runtime .NET, incluso nel programma: in ogni programma c’è quello del suo sistema',
    '',
  );
  const groups = new Map<string, ScannerEntry[]>();
  for (const p of runtime) {
    const base = p.nome.replace(/\.[a-z]+-[a-z0-9]+$/, '');
    groups.set(base, [...(groups.get(base) ?? []), p]);
  }
  for (const [base, entries] of groups) {
    const first = entries[0]!;
    lines.push(
      `${base} ${first.versione}`,
      `  Sistemi: ${entries.map((e) => SYSTEMS[e.nome.slice(base.length + 1)] ?? e.nome).join(', ')}`,
      ...described(first).slice(1),
    );
  }
  const worker = registry.worker;
  const all = [...registry.pacchetti, ...registry.progetti, ...registry.piattaforma];
  lines.push(
    `3. Solo nel programma per Windows: ${worker.file}, il processo a 32 bit di NAPS2 per gli`,
    `   scanner TWAIN (pacchetto ${worker.pacchetto}), con dentro:`,
    '',
  );
  for (const item of worker.contenuto) {
    const entry = all.find((e) => `${e.nome} ${e.versione}` === item);
    if (!entry) throw new Error(`${item}: nel worker ma non nel registro delle licenze`);
    if (program.includes(entry)) lines.push(`${item} (come sopra)`, '');
    else lines.push(...described(entry));
  }
  lines.push(
    '4. Caratteri IBM Plex Sans, IBM Plex Mono e Special Gothic Expanded One (pacchetti @fontsource)',
    '  Licenza: OFL-1.1, con i titolari scritti nei file OFL-*.txt',
    '',
    'Le librerie di NAPS2 SDK (file NAPS2.*.dll) sono usate senza modifiche, come file separati: si',
    'possono sostituire con altre versioni compatibili (GNU LGPL 2.1, sezione 6). NAPS2.Worker.exe è il',
    'programma di NAPS2 così come lo distribuisce il suo autore. Il codice sorgente di NAPS2, revisione',
    `${worker.revisione}, si distribuisce insieme al programma (file`,
    `${naps2SourceArchive(worker.revisione)}) ed è anche su https://github.com/cyanfish/naps2.`,
    '',
  );
  return lines.join('\n');
}

/**
 * Scrive il marchio del programma in `target` (scanner/App/marchio, fuori dal repository): nome,
 * colori, caratteri con le loro licenze, segno del prodotto, simbolo di SCRIPT, componenti.
 */
export function writeScannerBrand(repoRoot: string, target: string): void {
  const brand = join(repoRoot, 'packages', 'brand');
  const require = createRequire(join(brand, 'package.json'));
  mkdirSync(join(target, 'caratteri'), { recursive: true });
  writeFileSync(
    join(target, 'marchio.json'),
    `${JSON.stringify({ prodotto: PRODUCT_NAME, azienda: COMPANY_BRAND }, null, 2)}\n`,
  );
  copyFileSync(join(brand, 'tokens.css'), join(target, 'tokens.css'));
  copyFileSync(join(brand, 'assets', 'logo', 'segno.svg'), join(target, 'segno.svg'));
  copyFileSync(join(brand, 'assets', 'logo', 'favicon.svg'), join(target, 'favicon.svg'));
  copyFileSync(
    join(brand, 'assets', 'script', 'script_simbolo.svg'),
    join(target, 'script-simbolo.svg'),
  );
  for (const [pkg, file, name] of FONTS) {
    const dir = dirname(require.resolve(`${pkg}/package.json`));
    copyFileSync(join(dir, 'files', file), join(target, 'caratteri', name));
    copyFileSync(join(dir, 'LICENSE'), join(target, 'caratteri', `OFL-${pkg.split('/')[1]}.txt`));
  }
  writeFileSync(join(target, 'TERZE-PARTI.txt'), thirdPartyNotice(repoRoot));
}

/** L'identificativo del programma nell'inventario: fisso, perché il file sia riproducibile. */
export const SCANNER_REF = 'programma-per-lo-scanner';

/** L'indirizzo di un progetto di NAPS2 a una revisione (NAPS2.Worker non è un pacchetto). */
export const naps2Purl = (revision: string, name: string) =>
  `pkg:github/cyanfish/naps2@${revision}#${encodeURIComponent(name)}`;

const component = (e: ScannerEntry, ref: string, purl: string, sha512Hex: string | null) =>
  new Models.Component(Enums.ComponentType.Library, e.nome, {
    bomRef: ref,
    version: e.versione,
    purl,
    hashes: new Models.HashDictionary(
      sha512Hex ? [[Enums.HashAlgorithm['SHA-512'], sha512Hex]] : [],
    ),
    licenses: new Models.LicenseRepository([license(e.licenza)]),
    copyright: e.copyright,
    externalReferences: new Models.ExternalReferenceRepository(website(e.sito)),
  });

/**
 * L'inventario del programma in JSON CycloneDX 1.7: i pacchetti di NuGet che entrano nel
 * programma (non quelli delle prove), con l'impronta SHA-512 del file di blocco, la licenza del
 * registro e il grafo delle dipendenze della sezione «net10.0»; il runtime .NET per ogni sistema,
 * con l'impronta del pacchetto; e, dentro il componente di NAPS2.Worker.exe, quello che contiene.
 */
export function scannerInventory(repoRoot: string): string {
  const registry = scannerRegistry(repoRoot);
  const bom = new Models.Bom();
  const application = new Models.Component(
    Enums.ComponentType.Application,
    `${PRODUCT_NAME} – ${SCANNER_TITLE.toLowerCase()}`,
    {
      bomRef: SCANNER_REF,
      version: scannerVersion(repoRoot),
      supplier: new Models.OrganizationalEntity({ name: COMPANY_BRAND }),
    },
  );
  bom.metadata.component = application;
  // Il programma è fatto di due progetti: le dipendenze dirette sono quelle dirette di ciascuno.
  // Le dipendenze di un pacchetto sono l'unione di quelle dei due file di blocco: in App, che usa
  // ASP.NET Core, NuGet toglie quelle che il framework dà già (per esempio i registri di
  // Microsoft.Extensions), che restano dipendenze del pacchetto.
  const sections = ['Core', 'App'].map((p) => scannerLock(repoRoot, p)['net10.0'] ?? {});
  const entries = new Map<string, LockEntry>();
  const direct = new Set<string>();
  for (const section of sections)
    for (const [name, entry] of Object.entries(section)) {
      if (entry.type === 'Project') {
        for (const dependency of Object.keys(entry.dependencies ?? {})) direct.add(dependency);
        continue;
      }
      if (entry.type === 'Direct') direct.add(name);
      const known = entries.get(name);
      if (known && (known.resolved !== entry.resolved || known.contentHash !== entry.contentHash))
        throw new Error(`${name}: versioni diverse nei file di blocco di Core e App`);
      entries.set(name, {
        ...entry,
        dependencies: { ...known?.dependencies, ...entry.dependencies },
      });
    }
  const byName = new Map<string, Models.Component>();
  for (const p of registry.pacchetti.filter((p) => !p.prove && !p['solo-nel-worker'])) {
    const entry = entries.get(p.nome);
    if (!entry?.contentHash || entry.resolved !== p.versione)
      throw new Error(`${p.nome} ${p.versione}: non è nei file di blocco del programma`);
    const purl = nugetPurl(p.nome, p.versione);
    const c = component(p, purl, purl, nugetSha512Hex(entry.contentHash));
    byName.set(p.nome, c);
    bom.components.add(c);
  }
  for (const [name, entry] of entries) {
    const c = byName.get(name);
    if (!c) throw new Error(`${name}: nei file di blocco ma non nel registro delle licenze`);
    if (direct.has(name)) application.dependencies.add(c.bomRef);
    for (const dependency of Object.keys(entry.dependencies ?? {})) {
      const target = byName.get(dependency);
      if (!target) throw new Error(`${name} dipende da ${dependency}, fuori dall'elenco`);
      c.dependencies.add(target.bomRef);
    }
  }
  for (const p of registry.piattaforma.filter((p) => !p['solo-nel-worker'])) {
    if (!p.sha512) throw new Error(`${p.nome}: manca l'impronta del pacchetto`);
    const purl = nugetPurl(p.nome, p.versione);
    const c = component(p, purl, purl, nugetSha512Hex(p.sha512));
    bom.components.add(c);
    application.dependencies.add(c.bomRef);
  }
  // Quello che c'è dentro NAPS2.Worker.exe: componenti del componente, senza impronta, perché
  // stanno nel file del worker e non a sé.
  const worker = registry.worker;
  const workerComponent = byName.get(worker.pacchetto);
  if (!workerComponent) throw new Error(`${worker.pacchetto}: non è nel programma`);
  const all = [...registry.pacchetti, ...registry.progetti, ...registry.piattaforma];
  for (const item of worker.contenuto) {
    const e = all.find((x) => `${x.nome} ${x.versione}` === item);
    if (!e) throw new Error(`${item}: nel worker ma non nel registro delle licenze`);
    const purl = registry.progetti.includes(e)
      ? naps2Purl(worker.revisione, e.nome)
      : nugetPurl(e.nome, e.versione);
    workerComponent.components.add(
      component(e, `${worker.file}/${e.nome}@${e.versione}`, purl, null),
    );
  }
  const serializer = new Serialize.JsonSerializer(
    new Serialize.JSON.Normalize.Factory(Spec.Spec1dot7),
  );
  return `${serializer.serialize(bom, { sortLists: true, space: 2 })}\n`;
}
