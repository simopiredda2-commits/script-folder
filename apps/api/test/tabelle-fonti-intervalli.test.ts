import { sourceTableWarnings } from '@mmg/domain';
import { loadScaleCatalog, loadSourceTables } from '@mmg/reference';
import { describe, expect, it } from 'vitest';

/**
 * Nei dati delle scale e delle tabelle delle fonti, l'unico valore fuori dal suo intervallo è
 * quello della tabella 2 della Nota AIFA 97, punteggio 5, come stampato (D390, D394 punto 11).
 * Se la fonte cambia o arriva un'altra tabella con lo stesso errore, la prova lo dice.
 */
describe('valori fuori dal loro intervallo nei dati delle fonti', () => {
  it('c’è solo la riga del punteggio 5 della CHA2DS2-VASc, con l’avviso', () => {
    const tables = [
      ...loadScaleCatalog(null).flatMap((s) =>
        s.tabella_fonte ? [{ chiave: `${s.chiave}/${s.versione}`, tabella: s.tabella_fonte }] : [],
      ),
      ...loadSourceTables().map((t) => ({ chiave: t.chiave, tabella: t.tabella_fonte })),
    ];
    expect(tables.length).toBeGreaterThan(1);
    const found = tables.flatMap(({ chiave, tabella }) =>
      sourceTableWarnings(tabella.righe).flatMap((w, i) =>
        w ? [{ chiave, riga: tabella.righe[i]![0], avviso: w }] : [],
      ),
    );
    expect(found).toEqual([
      {
        chiave: expect.stringMatching(/^cha2ds2-vasc\//),
        riga: '5',
        avviso:
          'Il valore 12.56 è fuori dal suo intervallo (14.35-16.24): è scritto così nella fonte.',
      },
    ]);
  });
});
