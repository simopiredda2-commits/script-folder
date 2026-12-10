import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inlineHtml, parseCollaudo, renderCollaudoPage } from '../scripts/collaudo';

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const doc = readFileSync(join(repoRoot, 'docs', 'collaudo.md'), 'utf8');

describe('pagina del collaudo (D262)', () => {
  it('prende dal documento tutte le voci, ognuna con chi, dove e che cosa guardare', () => {
    const { parti, voci } = parseCollaudo(doc);
    expect(parti.map((p) => p.n)).toEqual([1, 2, 3, 4, 5]);
    expect(voci).toHaveLength(doc.split('\n').filter((l) => l.startsWith('### ')).length);
    for (const v of voci) {
      expect(v.chi && v.dove && v.cosa, v.id).toBeTruthy();
      expect(v.perChi.length, v.id).toBeGreaterThan(0);
    }
    const g6 = voci.find((v) => v.id === 'G6')!;
    expect(g6.cosa).toContain('<strong>Condizione clinica (RAO)</strong>');
    expect(g6.cosa).toMatch(/<ul><li>.+<\/li><\/ul>$/);
  });

  it('si ferma su una voce senza un campo, o con una riga che non è un campo', () => {
    const parte = '## Parte 1 · Prova\n\nIntro.\n\n';
    expect(() =>
      parseCollaudo(
        parte + '### G1 · Prova\n\n- **Chi**: Simone\n- **Che cosa guardare**: tutto\n',
      ),
    ).toThrow(/G1 manca «dove»/);
    expect(() =>
      parseCollaudo(parte + '### G1 · Prova\n\n- **Chi**: Simone\n- **Dove**: qui\nriga sciolta\n'),
    ).toThrow(/G1 una riga non è un campo/);
  });

  it('scrive il markdown della riga in HTML, con i documenti che portano al repository', () => {
    expect(inlineHtml('`docs/fse.md` e `a<b>` con **nota** e 2 < 3')).toBe(
      '<a href="https://github.com/simopiredda2-commits/script-folder/blob/main/docs/fse.md" target="_blank" rel="noreferrer"><code>docs/fse.md</code></a> e <code>a&lt;b&gt;</code> con <strong>nota</strong> e 2 &lt; 3',
    );
    expect(inlineHtml('il codice `**…**` resta')).toBe('il codice <code>**…**</code> resta');
  });

  it('fa la pagina intera, con i caratteri dentro e il «Quando» preso dal documento', () => {
    const html = renderCollaudoPage(repoRoot);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toMatch(/<li>Il collaudo si fa adesso .+ Il filtro «Quando» le separa\.<\/li>/);
    const urls = [...html.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
    expect(urls).toHaveLength(4);
    for (const u of urls) expect(u).toMatch(/^data:font\/woff2;base64,/);
    expect(html).not.toMatch(/<(?:script|link|img)[^>]+(?:src|href)="https?:/);
  });
});
