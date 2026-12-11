import { describe, expect, it } from 'vitest';
import { HELP_CHAPTERS, HELP_MENUS, HELP_SCREENSHOTS, helpChapter, helpChapterFor } from '../src';

/** Le istruzioni del programma come dati (D465). */
describe('istruzioni del programma (D465)', () => {
  it('ogni pagina trova il suo capitolo, il più preciso', () => {
    expect(helpChapterFor('/')?.id).toBe('oggi');
    expect(helpChapterFor('/pazienti')?.id).toBe('pazienti');
    expect(helpChapterFor('/pazienti/nuovo')?.id).toBe('pazienti');
    expect(helpChapterFor('/pazienti/p1')?.id).toBe('cartella-riepilogo');
    expect(helpChapterFor('/pazienti/p1/ricetta')?.id).toBe('ricetta');
    expect(helpChapterFor('/pazienti/p1/terapie/t1/modifica')?.id).toBe('terapie');
    expect(helpChapterFor('/archivio/governo-clinico/scheda/diabete')?.id).toBe('archivio');
    expect(helpChapterFor('/ricette/')?.id).toBe('ricette');
    expect(helpChapterFor('/non-esiste')).toBeUndefined();
  });

  it('capitoli completi, nomi unici, ognuno in un menu', () => {
    const ids = HELP_CHAPTERS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of HELP_CHAPTERS) {
      expect(HELP_MENUS).toContain(c.menu);
      expect(c.summary.length).toBeGreaterThan(40);
      expect(c.tasks.length).toBeGreaterThan(0);
      for (const t of c.tasks) expect(t.steps.length).toBeGreaterThan(0);
      for (const s of c.tour ?? []) expect(s.target).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(helpChapter(c.id)).toBe(c);
    }
    expect(HELP_SCREENSHOTS.has('02-oggi.png')).toBe(true);
  });

  it('una pagina, un capitolo: due capitoli non si contendono la stessa rotta', () => {
    const seen = new Map<string, string>();
    for (const c of HELP_CHAPTERS)
      for (const p of c.paths) {
        expect(seen.get(p), p).toBeUndefined();
        seen.set(p, c.id);
      }
  });
});
