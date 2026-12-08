/**
 * Il programma per lo scanner (D378, D419) visto dal pacchetto del marchio. Il programma è in .NET
 * e non scrive il nome del prodotto (regola 6): prima della costruzione prende da qui il marchio
 * (nome, colori, caratteri, loghi) e l'elenco dei componenti di terze parti con le loro licenze.
 * Qui c'è anche il suo inventario dei componenti in CycloneDX 1.7 (D324), fatto come quello del
 * programma web, dai file di blocco di NuGet e dal registro delle licenze.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Enums, Models, Serialize, Spec } from '@cyclonedx/cyclonedx-library';
import { COMPANY_BRAND, PRODUCT_NAME } from '../brand';
import { license, website } from './component-inventory';

/** Il titolo del programma, uguale a quello che scrive il programma stesso. */
export const SCANNER_TITLE = 'Programma per lo scanner';

/** Una voce del registro delle licenze del programma (scanner/licenze.json). */
export interface ScannerPackage {
  nome: string;
  versione: string;
  licenza: string;
  verifica: 'espressione' | 'file' | 'fonte';
  copyright: string;
  sito: string | null;
  prove?: boolean;
}

export function scannerRegistry(repoRoot: string): ScannerPackage[] {
  const doc = JSON.parse(readFileSync(join(repoRoot, 'scanner', 'licenze.json'), 'utf-8')) as {
    pacchetti: ScannerPackage[];
  };
  return doc.pacchetti;
}

/** Una voce di un file di blocco di NuGet (packages.lock.json). */
interface LockEntry {
  type: 'Direct' | 'Transitive' | 'Project' | 'CentralTransitive';
  resolved?: string;
  contentHash?: string;
  dependencies?: Record<string, string>;
}

/** Le sezioni di un file di blocco: «net10.0» e quelle per sistema («net10.0/win-x64»). */
export function scannerLock(repoRoot: string, project: string): Record<string, Record<string, LockEntry>> {
  const doc = JSON.parse(readFileSync(join(repoRoot, 'scanner', project, 'packages.lock.json'), 'utf-8')) as {
    dependencies: Record<string, Record<string, LockEntry>>;
  };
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

/** `contentHash` di NuGet (SHA-512 in base64) come esadecimale. */
export function nugetSha512Hex(contentHash: string): string {
  const hex = Buffer.from(contentHash, 'base64').toString('hex');
  if (hex.length !== 128) throw new Error(`Impronta SHA-512 di lunghezza sbagliata: ${contentHash}`);
  return hex;
}

export const nugetPurl = (name: string, version: string) =>
  `pkg:nuget/${encodeURIComponent(name)}@${encodeURIComponent(version)}`;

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

/** L'elenco dei componenti di terze parti, per la cartella LICENZE del programma. */
export function thirdPartyNotice(repoRoot: string): string {
  const lines = [
    `${SCANNER_TITLE} – ${PRODUCT_NAME} by ${COMPANY_BRAND}, versione ${scannerVersion(repoRoot)}`,
    '',
    'Componenti di terze parti inclusi nel programma, con le loro licenze.',
    'I testi delle licenze sono in questa cartella: LGPL-2.1-or-later.txt, Apache-2.0.txt,',
    'BSD-3-Clause.txt, MIT.txt e, per i caratteri, i file OFL-*.txt.',
    '',
  ];
  for (const p of scannerRegistry(repoRoot).filter((p) => !p.prove))
    lines.push(`${p.nome} ${p.versione}`, `  Licenza: ${p.licenza}`, `  Titolari: ${p.copyright}`, ...(p.sito ? [`  Sito: ${p.sito}`] : []), '');
  lines.push(
    'Caratteri IBM Plex Sans, IBM Plex Mono e Special Gothic Expanded One (pacchetti @fontsource)',
    '  Licenza: OFL-1.1, con i titolari scritti nei file OFL-*.txt',
    '',
    'Le librerie di NAPS2 SDK (file NAPS2.*.dll e NAPS2.Worker.exe) sono usate senza modifiche, come',
    'file separati: si possono sostituire con altre versioni compatibili (GNU LGPL 2.1, sezione 6).',
    'Il loro codice sorgente è su https://github.com/cyanfish/naps2.',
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
  copyFileSync(join(brand, 'assets', 'script', 'script_simbolo.svg'), join(target, 'script-simbolo.svg'));
  for (const [pkg, file, name] of FONTS) {
    const dir = dirname(require.resolve(`${pkg}/package.json`));
    copyFileSync(join(dir, 'files', file), join(target, 'caratteri', name));
    copyFileSync(join(dir, 'LICENSE'), join(target, 'caratteri', `OFL-${pkg.split('/')[1]}.txt`));
  }
  writeFileSync(join(target, 'TERZE-PARTI.txt'), thirdPartyNotice(repoRoot));
}

/** L'identificativo del programma nell'inventario: fisso, perché il file sia riproducibile. */
export const SCANNER_REF = 'programma-per-lo-scanner';

/**
 * L'inventario del programma in JSON CycloneDX 1.7: i pacchetti di NuGet che entrano nel
 * programma (non quelli delle prove), con l'impronta SHA-512 del file di blocco, la licenza del
 * registro e il grafo delle dipendenze della sezione «net10.0».
 */
export function scannerInventory(repoRoot: string): string {
  const bom = new Models.Bom();
  const application = new Models.Component(Enums.ComponentType.Application, `${PRODUCT_NAME} – ${SCANNER_TITLE.toLowerCase()}`, {
    bomRef: SCANNER_REF,
    version: scannerVersion(repoRoot),
    supplier: new Models.OrganizationalEntity({ name: COMPANY_BRAND }),
  });
  bom.metadata.component = application;
  const sections = ['Core', 'App'].map((p) => scannerLock(repoRoot, p)['net10.0'] ?? {});
  const entries = new Map<string, LockEntry>();
  for (const section of sections)
    for (const [name, entry] of Object.entries(section)) if (entry.type !== 'Project') entries.set(name, entry);
  const byName = new Map<string, Models.Component>();
  for (const p of scannerRegistry(repoRoot).filter((p) => !p.prove)) {
    const entry = entries.get(p.nome);
    if (!entry?.contentHash || entry.resolved !== p.versione)
      throw new Error(`${p.nome} ${p.versione}: non è nei file di blocco del programma`);
    const purl = nugetPurl(p.nome, p.versione);
    const component = new Models.Component(Enums.ComponentType.Library, p.nome, {
      bomRef: purl,
      version: p.versione,
      purl,
      hashes: new Models.HashDictionary([[Enums.HashAlgorithm['SHA-512'], nugetSha512Hex(entry.contentHash)]]),
      licenses: new Models.LicenseRepository([license(p.licenza)]),
      copyright: p.copyright,
      externalReferences: new Models.ExternalReferenceRepository(website(p.sito)),
    });
    byName.set(p.nome, component);
    bom.components.add(component);
  }
  for (const [name, entry] of entries) {
    const component = byName.get(name);
    if (!component) throw new Error(`${name}: nei file di blocco ma non nel registro delle licenze`);
    if (entry.type === 'Direct') application.dependencies.add(component.bomRef);
    for (const dependency of Object.keys(entry.dependencies ?? {})) {
      const target = byName.get(dependency);
      if (!target) throw new Error(`${name} dipende da ${dependency}, fuori dall'elenco`);
      component.dependencies.add(target.bomRef);
    }
  }
  const serializer = new Serialize.JsonSerializer(new Serialize.JSON.Normalize.Factory(Spec.Spec1dot7));
  return `${serializer.serialize(bom, { sortLists: true, space: 2 })}\n`;
}
