// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HELP_CHAPTERS, helpChapterFor } from '@mmg/domain/help';
import { describe, expect, it } from 'vitest';

/**
 * Le istruzioni seguono l'interfaccia (D465): ogni pagina ha il suo capitolo, i nomi fra « » sono
 * quelli dei pulsanti e dei menu veri, le visite guidate indicano elementi che esistono e le
 * schermate ci sono.
 */
const SRC = join(import.meta.dirname, '..', 'src');
const SHOTS = join(import.meta.dirname, '..', '..', '..', 'docs', 'schermate');
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );
const source = files(SRC)
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');

/** Le rotte di App.tsx: quelle senza «/» in testa stanno dentro la cartella del paziente. */
function routes(): string[] {
  const app = readFileSync(join(SRC, 'App.tsx'), 'utf8');
  const paths = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]!);
  expect(app).toMatch(/<Route index element=/);
  return [
    ...paths.filter((p) => p !== '*').map((p) => (p.startsWith('/') ? p : `/pazienti/:id/${p}`)),
    '/pazienti/:id',
  ];
}

const texts = HELP_CHAPTERS.flatMap((c) => [
  c.summary,
  ...c.tasks.flatMap((t) => t.steps),
  ...(c.tour ?? []).map((s) => s.text),
]);

describe('istruzioni e interfaccia (D465)', () => {
  it('ogni rotta dell’interfaccia ha il suo capitolo', () => {
    const all = routes();
    expect(all.length).toBeGreaterThan(55);
    const missing = all.filter((r) => !helpChapterFor(r.replace(/:[a-zA-Z]+/g, 'x1')));
    expect(missing).toEqual([]);
  });

  it('i nomi fra « » sono nell’interfaccia', () => {
    const labels = new Set(texts.flatMap((t) => [...t.matchAll(/«([^»]+)»/g)].map((m) => m[1]!)));
    expect(labels.size).toBeGreaterThan(60);
    expect([...labels].filter((l) => !source.includes(l))).toEqual([]);
  });

  it('le visite guidate indicano elementi che ci sono', () => {
    const shell = readFileSync(join(SRC, 'components', 'Shell.tsx'), 'utf8');
    const targets = HELP_CHAPTERS.flatMap((c) => (c.tour ?? []).map((s) => s.target));
    expect(targets.length).toBeGreaterThan(10);
    // Le voci del menu in alto hanno `data-guida` fatto dall'indirizzo, come in Shell.tsx.
    const menu = new Set(
      [...shell.matchAll(/to: '(\/[^']*)'/g)].map(
        (m) => `menu-${m[1]!.slice(1).replace(/\//g, '-') || 'oggi'}`,
      ),
    );
    const missing = targets.filter((t) =>
      t.startsWith('menu-') ? !menu.has(t) : !source.includes(`data-guida="${t}"`),
    );
    expect(missing).toEqual([]);
  });

  it('le schermate citate ci sono', () => {
    const files = HELP_CHAPTERS.flatMap((c) => (c.screenshots ?? []).map((s) => s.file));
    expect(files.filter((f) => !existsSync(join(SHOTS, f)))).toEqual([]);
  });
});
