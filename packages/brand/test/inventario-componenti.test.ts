import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Spec, Validation } from '@cyclonedx/cyclonedx-library';
import { describe, expect, it } from 'vitest';
import {
  APPLICATION_REF,
  componentInventory,
  npmPurl,
  readLockfile,
  sha512Hex,
} from '../scripts/component-inventory';

/**
 * Inventario dei componenti del programma (NF4.14, D324): il file nel repository è quello che
 * si rigenera dalle dipendenze di oggi, è valido per lo schema di CycloneDX 1.7, elenca tutte le
 * dipendenze di produzione dei progetti del workspace con la versione installata, e il grafo
 * delle dipendenze porta dall'applicazione a ogni componente.
 */

const ROOT = join(import.meta.dirname, '..', '..', '..');
const FILE = join(ROOT, 'docs', 'procedure', 'inventario-componenti.cdx.json');

interface CdxComponent {
  'bom-ref': string;
  type: string;
  name: string;
  group?: string;
  version: string;
  purl: string;
  hashes: { alg: string; content: string }[];
  licenses: ({ license: { id?: string; name?: string } } | { expression: string })[];
}
interface Cdx {
  metadata: { component: { 'bom-ref': string; name: string; version: string } };
  components: CdxComponent[];
  dependencies: { ref: string; dependsOn?: string[] }[];
}

const inventory = () => JSON.parse(readFileSync(FILE, 'utf-8')) as Cdx;
const fullName = (c: CdxComponent) => (c.group ? `${c.group}/${c.name}` : c.name);

/**
 * Gli schemi che la libreria usa per controllare l'inventario. Il 02/12/2026 sono stati confrontati
 * con quelli pubblicati da CycloneDX sul suo sito (cyclonedx.org/schema): uguali, a parte il nome
 * «SNAPSHOT» che la libreria dà ai file collegati. Una libreria nuova con schemi diversi fa
 * diventare rossa questa prova: si rifà il confronto prima di aggiornare le impronte.
 */
const VERIFIED_SCHEMAS: Record<string, string> = {
  'bom-1.7.SNAPSHOT.schema.json':
    'dd7942f6a2e93bc3305da220e61a7931cc536fd10ee5fa063809055c6c1c2ffb',
  'spdx.SNAPSHOT.schema.json': '4b345e2329f209f34e960ae2a8e7cb46a166907e6a45e94978565925dc47b359',
  'cryptography-defs.SNAPSHOT.schema.json':
    '027b059a729a06d591bac79a584ef04f83fc32d91a826fdba6ad3c98a10e5b44',
  'jsf-0.82.SNAPSHOT.schema.json':
    '8bae002c25e723db7ee1f26afde680ae1a2b1a8f6b4b4b0fd65dc3becb090aae',
};

/** Un lockfile piccolo con i casi che il lettore deve riconoscere. Nomi inventati. */
const SAMPLE = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .:
    devDependencies:
      prova-solo-sviluppo:
        specifier: 1.0.0
        version: 1.0.0

  apps/uno:
    dependencies:
      '@ambito/primo':
        specifier: ^2.0.0
        version: 2.0.0(pari-x@3.0.0)
      '@mmg/due':
        specifier: workspace:*
        version: link:../../packages/due
    optionalDependencies:
      facoltativo:
        specifier: 1.0.0
        version: 1.0.0

packages:

  '@ambito/primo@2.0.0':
    resolution: {integrity: sha512-primo==}
    peerDependencies:
      pari-x: '*'

  pari-x@3.0.0:
    resolution: {integrity: sha512-pari==, tarball: indirizzo}
    engines: {node: '>=18'}

snapshots:

  '@ambito/primo@2.0.0(pari-x@3.0.0)':
    dependencies:
      pari-x: 3.0.0
      soprannome: vero@4.0.0
    optionalDependencies:
      solo-un-sistema: 1.0.0
      poi-obbligatorio: 1.0.0
    transitivePeerDependencies:
      - supports-color

  '@ambito/primo@2.0.0(pari-x@3.1.0)':
    dependencies:
      poi-obbligatorio: 1.0.0
    optionalDependencies:
      soprannome: vero@4.0.0

  pari-x@3.0.0: {}
`;

describe('inventario dei componenti (NF4.14)', () => {
  it(
    'il file nel repository è quello che si rigenera dalle dipendenze di oggi',
    { timeout: 120_000 },
    () => {
      expect(
        readFileSync(FILE, 'utf-8'),
        'Inventario da rigenerare: pnpm --filter @mmg/brand inventario:componenti',
      ).toBe(componentInventory(ROOT));
    },
  );

  it('è valido per lo schema di CycloneDX 1.7, verificato su quello pubblicato', async () => {
    const library = dirname(
      createRequire(import.meta.url).resolve('@cyclonedx/cyclonedx-library/package.json'),
    );
    for (const [file, sha256] of Object.entries(VERIFIED_SCHEMAS))
      expect(
        createHash('sha256')
          .update(readFileSync(join(library, 'res', 'schema', file)))
          .digest('hex'),
        file,
      ).toBe(sha256);
    const errors = await new Validation.JsonStrictValidator(Spec.Version.v1dot7).validate(
      readFileSync(FILE, 'utf-8'),
    );
    expect(errors).toBeNull();
  });

  it('le dipendenze dirette sono quelle di produzione dei progetti, alla versione installata', () => {
    const projects = [
      '.',
      'fixtures',
      ...['apps', 'packages'].flatMap((d) => readdirSync(join(ROOT, d)).map((p) => `${d}/${p}`)),
    ].filter((p) => existsSync(join(ROOT, p, 'package.json')));
    expect(projects.length).toBeGreaterThan(8);
    const expected = new Set<string>();
    for (const project of projects) {
      const pkg = JSON.parse(readFileSync(join(ROOT, project, 'package.json'), 'utf-8')) as {
        dependencies?: Record<string, string>;
        optionalDependencies?: Record<string, string>;
      };
      for (const [name, range] of Object.entries({
        ...pkg.dependencies,
        ...pkg.optionalDependencies,
      })) {
        if (range.startsWith('workspace:')) continue;
        const installed = JSON.parse(
          readFileSync(join(ROOT, project, 'node_modules', name, 'package.json'), 'utf-8'),
        ) as { version: string };
        expected.add(`${name}@${installed.version}`);
      }
    }
    const bom = inventory();
    const byRef = new Map(bom.components.map((c) => [c['bom-ref'], c]));
    const app = bom.dependencies.find((d) => d.ref === APPLICATION_REF);
    const direct = (app?.dependsOn ?? []).map((ref) => {
      const c = byRef.get(ref);
      return c ? `${fullName(c)}@${c.version}` : `(manca ${ref})`;
    });
    expect(direct.sort()).toEqual([...expected].sort());
  });

  it('ogni componente: purl, impronta SHA-512 e licenza; il grafo li raggiunge tutti', () => {
    const bom = inventory();
    expect(bom.metadata.component['bom-ref']).toBe(APPLICATION_REF);
    expect(bom.components.length).toBeGreaterThan(50);
    for (const c of bom.components) {
      const where = `${fullName(c)}@${c.version}`;
      expect(c.type, where).toBe('library');
      expect(c.purl, where).toBe(npmPurl(fullName(c), c.version));
      expect(c['bom-ref'], where).toBe(c.purl);
      expect(
        c.hashes.map((h) => h.alg),
        where,
      ).toEqual(['SHA-512']);
      expect(c.hashes[0]!.content, where).toMatch(/^[0-9a-f]{128}$/);
      expect(c.licenses, where).toHaveLength(1);
    }
    const refs = new Set(bom.components.map((c) => c['bom-ref']));
    const graph = new Map(bom.dependencies.map((d) => [d.ref, d.dependsOn ?? []]));
    // Una voce per ogni componente e per l'applicazione, e solo riferimenti dell'inventario.
    expect([...graph.keys()].sort()).toEqual([...refs, APPLICATION_REF].sort());
    for (const [ref, deps] of graph)
      for (const dep of deps) expect(refs.has(dep), `${ref} → ${dep}`).toBe(true);
    const reached = new Set<string>();
    const todo = [APPLICATION_REF];
    while (todo.length) {
      const ref = todo.pop()!;
      if (reached.has(ref)) continue;
      reached.add(ref);
      todo.push(...(graph.get(ref) ?? []));
    }
    expect([...refs].filter((r) => !reached.has(r))).toEqual([]);
  });

  it('lettore del lockfile: «peer», ambiti, alias, facoltativi, collegamenti e sviluppo', () => {
    const lock = readLockfile(SAMPLE);
    expect(Object.fromEntries(lock.integrities)).toEqual({
      '@ambito/primo@2.0.0': 'sha512-primo==',
      'pari-x@3.0.0': 'sha512-pari==',
    });
    // Le due varianti «peer» di primo si uniscono; un facoltativo in una variante e obbligatorio
    // nell'altra conta come obbligatorio, in tutti e due gli ordini. L'alias porta al pacchetto
    // vero, anche fra i facoltativi.
    expect(Object.fromEntries(lock.dependencies.get('@ambito/primo@2.0.0')!)).toEqual({
      'pari-x@3.0.0': false,
      'vero@4.0.0': false,
      'solo-un-sistema@1.0.0': true,
      'poi-obbligatorio@1.0.0': false,
    });
    expect(lock.dependencies.has('pari-x@3.0.0')).toBe(false);
    // Né lo sviluppo, né i collegamenti fra i progetti del workspace.
    expect([...lock.direct].sort()).toEqual(['@ambito/primo@2.0.0', 'facoltativo@1.0.0']);
    expect(() => readLockfile(SAMPLE.replace('pari-x: 3.0.0', 'pari-x'))).toThrow(
      /non riconosciuta/,
    );
  });

  it('impronta da base64 a esadecimale; purl con l’ambito codificato', () => {
    const data = Buffer.from('contenuto inventato');
    const digest = (encoding: 'base64' | 'hex') =>
      createHash('sha512').update(data).digest(encoding);
    expect(sha512Hex(`sha512-${digest('base64')}`)).toBe(digest('hex'));
    expect(() => sha512Hex('sha1-AAAA')).toThrow(/non SHA-512/);
    expect(() => sha512Hex('sha512-AAAA')).toThrow(/lunghezza/);
    expect(npmPurl('@fastify/cookie', '11.1.5')).toBe('pkg:npm/%40fastify/cookie@11.1.5');
    expect(npmPurl('pg', '8.23.1')).toBe('pkg:npm/pg@8.23.1');
  });
});
