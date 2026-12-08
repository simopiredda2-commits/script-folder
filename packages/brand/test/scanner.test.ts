import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Spec, Validation } from '@cyclonedx/cyclonedx-library';
import { describe, expect, it } from 'vitest';
import { COMPANY_BRAND, PRODUCT_NAME } from '../brand';
import {
  lockedPackages,
  naps2Purl,
  naps2SourceArchive,
  nugetPurl,
  nugetSha512Hex,
  SCANNER_REF,
  scannerInventory,
  scannerRegistry,
  thirdPartyNotice,
  writeScannerBrand,
} from '../scripts/scanner';
import { ALLOWED_LICENSES, licenseAllowed } from './licenze';
import { repoRoot } from './nome-prodotto';

/**
 * Il programma per lo scanner (D378, D419) nelle prove di tutti i giorni, che girano anche senza
 * .NET: il registro delle licenze è quello dei file di blocco di NuGet, le licenze rispettano le
 * regole del progetto, il marchio scritto per la costruzione è completo, l'inventario dei
 * componenti è quello che si rigenera ed è valido per CycloneDX 1.7. Il registro contro i
 * pacchetti scaricati, il runtime e il worker lo controllano le prove .NET (scanner/Tests).
 */
const SCANNER = join(repoRoot, 'scanner');
const INVENTORY = join(repoRoot, 'docs', 'procedure', 'inventario-componenti-scanner.cdx.json');

/** La LGPL 2.1 è ammessa solo per NAPS2, usata in file separati e sostituibili (D419). */
const LGPL = 'LGPL-2.1-or-later';

/**
 * I testi delle licenze nella cartella LICENZE del programma: quelli della SPDX License List
 * (github.com/spdx/license-list-data, cartella text, release del 25/11/2026), con le impronte.
 */
const LICENSE_TEXTS: Record<string, string> = {
  'Apache-2.0.txt': '074e6e32c86a4c0ef8b3ed25b721ca23aca83df277cd88106ef7177c354615ff',
  'BSD-3-Clause.txt': '5a93d5831e1297ab10fe643e1a631e83be392896da14ee2951285a79012df69d',
  'LGPL-2.1-or-later.txt': '5749785c8bdefafcb5d798270ed0a967036fe2ca63dcedade1627565dfef81d2',
  'MIT.txt': 'b05785f9f18e6716bab63424b11454513b9943a222595b70411009202fc592b5',
};

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

interface CdxComponent {
  'bom-ref': string;
  name: string;
  version: string;
  purl: string;
  hashes?: { alg: string; content: string }[];
  licenses: unknown[];
  components?: CdxComponent[];
}
interface Cdx {
  metadata: { component: { 'bom-ref': string; name: string; version: string } };
  components: CdxComponent[];
  dependencies: { ref: string; dependsOn?: string[] }[];
}

describe('programma per lo scanner (D419)', () => {
  const registry = scannerRegistry(repoRoot);
  const program = registry.pacchetti.filter((p) => !p.prove && !p['solo-nel-worker']);

  it('il registro delle licenze ha i pacchetti dei file di blocco, alla stessa versione', () => {
    const inProgram = lockedPackages(repoRoot, ['Core', 'App']);
    const all = lockedPackages(repoRoot, ['Core', 'App', 'Tests']);
    const locked = registry.pacchetti.filter((p) => !p['solo-nel-worker']);
    expect(locked.map((p) => `${p.nome} ${p.versione}`).sort()).toEqual(
      [...all].map(([n, v]) => `${n} ${v}`).sort(),
    );
    for (const p of locked) expect(Boolean(p.prove), p.nome).toBe(!inProgram.has(p.nome));
    expect(program.length).toBeGreaterThan(20);
  });

  it('licenze: permissive come nel programma web, la LGPL solo per NAPS2 in file separati', () => {
    const entries = [...registry.pacchetti, ...registry.progetti, ...registry.piattaforma];
    const refused = entries.filter(
      (e) => !licenseAllowed(e.licenza) && !(e.licenza === LGPL && e.nome.startsWith('NAPS2.')),
    );
    expect(refused.map((e) => `${e.nome} ${e.versione}: ${e.licenza}`)).toEqual([]);
    expect(ALLOWED_LICENSES.has(LGPL)).toBe(false);
    // Le librerie di NAPS2 restano file che l'utente può sostituire: niente file unico, niente
    // riduzione del codice (GNU LGPL 2.1, sezione 6).
    const project = readFileSync(join(SCANNER, 'App', 'App.csproj'), 'utf-8');
    expect(project).toContain('<PublishSingleFile>false</PublishSingleFile>');
    expect(project).toContain('<PublishTrimmed>false</PublishTrimmed>');
    expect(registry.pacchetti.find((p) => p.nome === 'NAPS2.Sdk')?.licenza).toBe(LGPL);
  });

  it('i testi delle licenze sono quelli della SPDX, uno per ogni licenza usata', () => {
    const dir = join(SCANNER, 'licenze');
    expect(readdirSync(dir).sort()).toEqual(Object.keys(LICENSE_TEXTS).sort());
    for (const [file, hash] of Object.entries(LICENSE_TEXTS))
      expect(sha256(readFileSync(join(dir, file))), file).toBe(hash);
    const used = new Set(
      [...registry.pacchetti, ...registry.progetti, ...registry.piattaforma]
        .filter((e) => !e.prove)
        .flatMap((e) => e.licenza.replace(/[()]/g, ' ').split(/\s+(?:AND|OR)\s+|\s+/))
        .filter(Boolean),
    );
    expect([...used].sort()).toEqual(
      Object.keys(LICENSE_TEXTS)
        .map((f) => f.slice(0, -4))
        .sort(),
    );
  });

  it('il marchio per la costruzione: nome, colori, caratteri con le licenze, componenti', () => {
    const dir = mkdtempSync(join(tmpdir(), 'marchio-scanner-'));
    try {
      writeScannerBrand(repoRoot, dir);
      expect(JSON.parse(readFileSync(join(dir, 'marchio.json'), 'utf-8'))).toEqual({
        prodotto: PRODUCT_NAME,
        azienda: COMPANY_BRAND,
      });
      expect(readFileSync(join(dir, 'tokens.css'), 'utf-8')).toBe(
        readFileSync(join(repoRoot, 'packages', 'brand', 'tokens.css'), 'utf-8'),
      );
      // Ogni file del marchio che la pagina chiede c'è.
      const page = ['index.html', 'stile.css']
        .map((f) => readFileSync(join(SCANNER, 'App', 'Pagina', f), 'utf-8'))
        .join('\n');
      const asked = [...page.matchAll(/\/marchio\/([\w./-]+)/g)].map((m) => m[1]!);
      expect(asked.length).toBeGreaterThan(6);
      for (const file of asked) expect(existsSync(join(dir, file)), file).toBe(true);
      expect(readdirSync(join(dir, 'caratteri')).filter((f) => f.startsWith('OFL-'))).toHaveLength(
        3,
      );
      // L'elenco dei componenti: ogni libreria del programma e del worker, nessuna delle prove.
      const notice = readFileSync(join(dir, 'TERZE-PARTI.txt'), 'utf-8');
      expect(notice).toBe(thirdPartyNotice(repoRoot));
      const lines = new Set(notice.split('\n'));
      for (const p of registry.pacchetti)
        expect(
          lines.has(`${p.nome} ${p.versione}`) || lines.has(`${p.nome} ${p.versione} (come sopra)`),
          p.nome,
        ).toBe(!p.prove);
      for (const item of registry.worker.contenuto)
        expect(
          lines.has(item) ||
            lines.has(`${item} (come sopra)`) ||
            registry.piattaforma.some((p) => `${p.nome} ${p.versione}` === item),
          item,
        ).toBe(true);
      expect(notice).toContain(naps2SourceArchive(registry.worker.revisione));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('la pagina del programma non chiede niente fuori dal computer (regola 8)', () => {
    for (const file of readdirSync(join(SCANNER, 'App', 'Pagina'))) {
      const text = readFileSync(join(SCANNER, 'App', 'Pagina', file), 'utf-8');
      expect(text, file).not.toMatch(/https?:\/\//);
      for (const m of text.matchAll(/(?:src|href)="([^"]+)"/g))
        expect(m[1], file).toMatch(/^\/(?:pagina|marchio)\//);
    }
  });

  it(
    'l’inventario nel repository è quello che si rigenera, valido per CycloneDX 1.7',
    { timeout: 60_000 },
    async () => {
      const text = readFileSync(INVENTORY, 'utf-8');
      expect(text, 'Da rigenerare: pnpm --filter @mmg/brand inventario:componenti').toBe(
        scannerInventory(repoRoot),
      );
      const errors = await new Validation.JsonStrictValidator(Spec.Version.v1dot7).validate(text);
      expect(errors).toBeNull();
    },
  );

  it('l’inventario: i pacchetti del programma, il runtime e, dentro il worker, il suo contenuto', () => {
    const bom = JSON.parse(readFileSync(INVENTORY, 'utf-8')) as Cdx;
    expect(bom.metadata.component['bom-ref']).toBe(SCANNER_REF);
    expect(bom.metadata.component.name).toContain(PRODUCT_NAME);
    const runtime = registry.piattaforma.filter((p) => !p['solo-nel-worker']);
    const expected = [...program, ...runtime].map((p) => nugetPurl(p.nome, p.versione)).sort();
    expect(bom.components.map((c) => c.purl).sort()).toEqual(expected);
    for (const c of bom.components) {
      expect(c['bom-ref'], c.name).toBe(c.purl);
      expect(
        c.hashes?.map((h) => h.alg),
        c.name,
      ).toEqual(['SHA-512']);
      expect(c.hashes![0]!.content, c.name).toMatch(/^[0-9a-f]{128}$/);
      expect(c.licenses, c.name).toHaveLength(1);
    }
    for (const p of runtime) {
      const c = bom.components.find((x) => x.purl === nugetPurl(p.nome, p.versione))!;
      expect(c.hashes![0]!.content).toBe(nugetSha512Hex(p.sha512!));
    }
    const worker = bom.components.find((c) => c.name === registry.worker.pacchetto)!;
    expect(worker.components?.map((c) => `${c.name} ${c.version}`).sort()).toEqual(
      [...registry.worker.contenuto].sort(),
    );
    expect(worker.components?.find((c) => c.name === 'NAPS2.Worker')?.purl).toBe(
      naps2Purl(registry.worker.revisione, 'NAPS2.Worker'),
    );
    // Il grafo parte dal programma e raggiunge tutti i componenti principali.
    const graph = new Map(bom.dependencies.map((d) => [d.ref, d.dependsOn ?? []]));
    const reached = new Set<string>();
    const todo = [SCANNER_REF];
    while (todo.length) {
      const ref = todo.pop()!;
      if (reached.has(ref)) continue;
      reached.add(ref);
      todo.push(...(graph.get(ref) ?? []));
    }
    expect(bom.components.map((c) => c['bom-ref']).filter((r) => !reached.has(r))).toEqual([]);
    for (const p of runtime)
      expect(graph.get(SCANNER_REF)).toContain(nugetPurl(p.nome, p.versione));
  });
});
