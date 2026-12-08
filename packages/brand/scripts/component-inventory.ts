/**
 * Inventario dei componenti del programma (NF4.14, D324) nel formato standard CycloneDX 1.7, fatto
 * con la libreria ufficiale di CycloneDX. Elenca i pacchetti delle dipendenze di produzione di
 * tutto il workspace, come li installa pnpm (le stesse di `pnpm licenses list --prod`, compresi i
 * pacchetti richiesti come «peer» e installati da pnpm), una voce per nome e versione, con
 * l'impronta SHA-512 del pacchetto scritta nel lockfile, la licenza e il sito.
 *
 * Il file è riproducibile: niente numero di serie e niente data, liste in ordine. Così la prova
 * lo rigenera e lo confronta con quello nel repository, e un cambio delle dipendenze senza
 * l'inventario aggiornato la fa diventare rossa.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Enums, Models, Serialize, Spec, SPDX } from '@cyclonedx/cyclonedx-library';
import { PROGRAM_VERSION } from '@mmg/domain';
import { COMPANY_BRAND, PRODUCT_NAME } from '../brand';

/** Una voce di `pnpm licenses list --json`: un pacchetto, con le versioni installate. */
interface LicensedPackage {
  name: string;
  versions: string[];
  license: string;
  homepage?: string;
  description?: string;
}

/** Un pacchetto installato per la produzione, con la sua licenza. */
export interface InstalledPackage {
  name: string;
  version: string;
  license: string;
  homepage: string | null;
  description: string | null;
}

/** I pacchetti di produzione del workspace, come li vede pnpm, in ordine di nome e versione. */
export function productionPackages(repoRoot: string): InstalledPackage[] {
  const out = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
    cwd: repoRoot,
    encoding: 'utf-8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const byLicense = JSON.parse(out) as Record<string, LicensedPackage[]>;
  const found = new Map<string, InstalledPackage>();
  for (const list of Object.values(byLicense))
    for (const p of list)
      for (const version of p.versions)
        found.set(`${p.name}@${version}`, {
          name: p.name,
          version,
          license: p.license,
          homepage: p.homepage?.trim() || null,
          description: p.description?.trim() || null,
        });
  return [...found.values()].sort(
    (a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'),
  );
}

/** Che cosa serve del lockfile (versione 9): impronte, dipendenze e dipendenze dirette. */
export interface Lockfile {
  /** «nome@versione» → `sha512-…` in base64, come lo scrive pnpm (sezione `packages:`). */
  integrities: Map<string, string>;
  /**
   * «nome@versione» → i «nome@versione» da cui dipende (sezione `snapshots:`), ognuno con «vero» se
   * è solo facoltativo: pnpm può non installarlo, per esempio su un altro sistema operativo.
   */
  dependencies: Map<string, Map<string, boolean>>;
  /** Le dipendenze di produzione dei progetti del workspace, senza i collegamenti fra loro. */
  direct: Set<string>;
}

/** «nome@versione(peer…)» → «nome@versione»: le dipendenze «peer» scelte non contano. */
function packageKey(text: string): string {
  return text.replace(/^'|'$/g, '').replace(/\(.*$/, '');
}

/**
 * Legge il lockfile riga per riga: è YAML, ma pnpm lo scrive sempre nello stesso modo, con due
 * spazi per livello. Le sezioni che non servono si saltano.
 */
export function readLockfile(text: string): Lockfile {
  const lock: Lockfile = { integrities: new Map(), dependencies: new Map(), direct: new Set() };
  const PROD_GROUPS = new Set(['dependencies', 'optionalDependencies']);
  let section = '';
  let key: string | null = null;
  let group = '';
  let dependency: string | null = null;
  for (const line of text.split('\n')) {
    const indent = /^ */.exec(line)![0].length;
    const body = line.trim();
    if (!body) continue;
    if (indent === 0) {
      section = body.replace(/:.*$/, '');
      key = null;
      continue;
    }
    if (indent === 2) {
      key = body.replace(/:( \{\})?$/, '');
      group = '';
      continue;
    }
    if (indent === 4) {
      group = body.replace(/:.*$/, '');
      const integrity = /^resolution: \{integrity: ([^,}\s]+)/.exec(body);
      if (section === 'packages' && integrity && key)
        lock.integrities.set(packageKey(key), integrity[1]!);
      continue;
    }
    if (!key || !PROD_GROUPS.has(group)) continue;
    if (section === 'snapshots' && indent === 6) {
      const m = /^('?[^':]+'?): (\S+)$/.exec(body);
      if (!m) throw new Error(`Riga del lockfile non riconosciuta: ${body}`);
      const from = packageKey(key);
      // «nome: versione», oppure «alias: nome@versione» quando il pacchetto ha un altro nome.
      const target = packageKey(m[2]!);
      const to = /^\d/.test(target) ? `${packageKey(m[1]!)}@${target}` : target;
      if (!/^@?[^@]+@\d/.test(to))
        throw new Error(`Dipendenza del lockfile non riconosciuta: ${body}`);
      if (!lock.dependencies.has(from)) lock.dependencies.set(from, new Map());
      const targets = lock.dependencies.get(from)!;
      // Con le stesse dipendenze «peer» scelte in modi diversi, conta la più forte.
      targets.set(to, (targets.get(to) ?? true) && group === 'optionalDependencies');
    } else if (section === 'importers' && indent === 6) {
      dependency = packageKey(body.replace(/:$/, ''));
    } else if (section === 'importers' && indent === 8 && dependency) {
      const version = /^version: (\S+)$/.exec(body);
      if (version && !version[1]!.startsWith('link:'))
        lock.direct.add(`${dependency}@${packageKey(version[1]!)}`);
    }
  }
  return lock;
}

/** `sha512-<base64>` del lockfile come esadecimale, come lo vuole CycloneDX. */
export function sha512Hex(integrity: string): string {
  const m = /^sha512-([A-Za-z0-9+/]+={0,2})$/.exec(integrity);
  if (!m) throw new Error(`Impronta non SHA-512: ${integrity}`);
  const hex = Buffer.from(m[1]!, 'base64').toString('hex');
  if (hex.length !== 128) throw new Error(`Impronta SHA-512 di lunghezza sbagliata: ${integrity}`);
  return hex;
}

/** L'identificativo del pacchetto (purl) di un pacchetto npm: lo «@» dell'ambito si codifica. */
export function npmPurl(name: string, version: string): string {
  const scoped = /^@([^/]+)\/(.+)$/.exec(name);
  const path = scoped
    ? `${encodeURIComponent(`@${scoped[1]!}`)}/${encodeURIComponent(scoped[2]!)}`
    : encodeURIComponent(name);
  return `pkg:npm/${path}@${encodeURIComponent(version)}`;
}

/** La licenza come identificativo SPDX, espressione SPDX o, se non è né l'uno né l'altra, nome. */
export function license(text: string): Models.License {
  if (SPDX.isSupportedSpdxId(text)) return new Models.SpdxLicense(text);
  if (/\s(AND|OR|WITH)\s/.test(text)) return new Models.LicenseExpression(text);
  return new Models.NamedLicense(text);
}

/** Un indirizzo web da tenere come sito del componente: solo http e https. */
export function website(url: string | null): Models.ExternalReference[] {
  if (!url || !/^https?:\/\/\S+$/.test(url)) return [];
  return [new Models.ExternalReference(url, Enums.ExternalReferenceType.Website)];
}

/** L'identificativo dell'applicazione nell'inventario: fisso, perché il file sia riproducibile. */
export const APPLICATION_REF = 'applicazione';

/**
 * L'inventario in JSON CycloneDX 1.7, con due spazi e il ritorno a capo finale. Il grafo delle
 * dipendenze è quello del lockfile: l'applicazione dipende dai pacchetti che i progetti del
 * workspace chiedono per la produzione, ogni pacchetto da quelli che pnpm gli ha installato
 * (con i facoltativi installati). Un pacchetto senza dipendenze ha la voce vuota, come vuole lo
 * standard per dire «nessuna».
 */
export function componentInventory(repoRoot: string): string {
  const lock = readLockfile(readFileSync(join(repoRoot, 'pnpm-lock.yaml'), 'utf-8'));
  const bom = new Models.Bom();
  const application = new Models.Component(Enums.ComponentType.Application, PRODUCT_NAME, {
    bomRef: APPLICATION_REF,
    version: PROGRAM_VERSION,
    supplier: new Models.OrganizationalEntity({ name: COMPANY_BRAND }),
  });
  bom.metadata.component = application;
  const byKey = new Map<string, Models.Component>();
  for (const p of productionPackages(repoRoot)) {
    const key = `${p.name}@${p.version}`;
    const integrity = lock.integrities.get(key);
    if (!integrity) throw new Error(`Nel lockfile manca l'impronta di ${key}`);
    const scoped = /^(@[^/]+)\/(.+)$/.exec(p.name);
    const purl = npmPurl(p.name, p.version);
    const component = new Models.Component(
      Enums.ComponentType.Library,
      scoped ? scoped[2]! : p.name,
      {
        bomRef: purl,
        group: scoped ? scoped[1] : undefined,
        version: p.version,
        purl,
        description: p.description ?? undefined,
        hashes: new Models.HashDictionary([[Enums.HashAlgorithm['SHA-512'], sha512Hex(integrity)]]),
        licenses: new Models.LicenseRepository([license(p.license)]),
        externalReferences: new Models.ExternalReferenceRepository(website(p.homepage)),
      },
    );
    byKey.set(key, component);
    bom.components.add(component);
  }
  for (const key of lock.direct) {
    const component = byKey.get(key);
    if (!component)
      throw new Error(`Dipendenza di produzione del workspace fuori dall'elenco: ${key}`);
    application.dependencies.add(component.bomRef);
  }
  for (const [key, component] of byKey)
    for (const [dependency, optional] of lock.dependencies.get(key) ?? []) {
      const target = byKey.get(dependency);
      if (target) component.dependencies.add(target.bomRef);
      // Fuori dall'elenco può restare solo un facoltativo che pnpm non ha installato: non è un
      // componente del programma.
      else if (!optional) throw new Error(`${key} dipende da ${dependency}, fuori dall'elenco`);
    }
  const serializer = new Serialize.JsonSerializer(
    new Serialize.JSON.Normalize.Factory(Spec.Spec1dot7),
  );
  return `${serializer.serialize(bom, { sortLists: true, space: 2 })}\n`;
}
