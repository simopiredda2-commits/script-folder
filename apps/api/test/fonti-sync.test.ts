import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_SOURCE_FILES, EXAMPLE_TRANSCRIPTIONS } from '../src/reference/example-site';
import { PUBLIC_SOURCE_FILES, sourceNamesOf } from '../src/reference/updates-service';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');

/** Le cartelle dei pacchetti regionali sotto una cartella, con il file cercato (D303). */
const regional = (dir: string, file: string) =>
  readdirSync(join(ROOT, dir, 'regions'))
    .sort()
    .map((k) => join(ROOT, dir, 'regions', k, file))
    .filter((f) => existsSync(f));

const sources = (file: string) =>
  (
    JSON.parse(readFileSync(file, 'utf-8')) as {
      fonti: { id: string; ente: string; titolo: string }[];
    }
  ).fonti;

/**
 * Le fonti di `sync/` e i dati d'esempio di ogni pacchetto regionale stanno nelle sue cartelle
 * (D303): il servizio le legge tutte, dopo quelle nazionali.
 */
describe('fonti e dati d’esempio dei pacchetti regionali (D303)', () => {
  it('le fonti pubbliche: quelle nazionali, poi quelle di ogni pacchetto, con i loro nomi', () => {
    expect(PUBLIC_SOURCE_FILES).toEqual([
      join(ROOT, 'sync', 'fonti.json'),
      ...regional('sync', 'fonti.json'),
    ]);
    expect(PUBLIC_SOURCE_FILES.length).toBeGreaterThan(1);
    const names = sourceNamesOf(PUBLIC_SOURCE_FILES);
    for (const file of PUBLIC_SOURCE_FILES)
      for (const s of sources(file)) expect(names[s.id], s.id).toBe(`${s.ente} · ${s.titolo}`);
  });

  it('le fonti e le trascrizioni d’esempio: quelle nazionali, poi quelle di ogni pacchetto', () => {
    const examples = join('fixtures', 'banche-dati');
    expect(EXAMPLE_SOURCE_FILES).toEqual([
      join(ROOT, examples, 'fonti-prova.json'),
      ...regional(examples, 'fonti-prova.json'),
    ]);
    expect(EXAMPLE_TRANSCRIPTIONS).toEqual([
      join(ROOT, examples, 'trascrizioni'),
      ...regional(examples, 'trascrizioni'),
    ]);
    expect(EXAMPLE_SOURCE_FILES.length).toBeGreaterThan(1);
    // Le fonti d'esempio hanno gli stessi id di quelle pubbliche.
    const publicIds = new Set(PUBLIC_SOURCE_FILES.flatMap((f) => sources(f).map((s) => s.id)));
    for (const file of EXAMPLE_SOURCE_FILES)
      for (const s of sources(file)) expect(publicIds.has(s.id), s.id).toBe(true);
  });
});
