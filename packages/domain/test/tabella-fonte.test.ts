import { describe, expect, it } from 'vitest';
import { outOfInterval, sourceTableWarnings } from '../src';

/** Valore fuori dal suo intervallo nelle tabelle delle fonti (D394, punto 11). */
describe('valori fuori dal loro intervallo nelle tabelle delle fonti', () => {
  it('trova il valore fuori dall’intervallo, con il punto o la virgola, e lascia stare il resto', () => {
    expect(outOfInterval('12.56 (14.35-16.24)')).toEqual({
      value: '12.56',
      low: '14.35',
      high: '16.24',
    });
    expect(outOfInterval('17,1 (14,35–16,24)')).toEqual({
      value: '17,1',
      low: '14,35',
      high: '16,24',
    });
    expect(outOfInterval('9.27 (8.71-9.86)')).toBeNull();
    // Gli estremi sono dentro l'intervallo.
    expect(outOfInterval('8.71 (8.71-9.86)')).toBeNull();
    expect(outOfInterval('9.86 (8.71-9.86)')).toBeNull();
    // Le celle senza un valore con il suo intervallo non si guardano.
    for (const cell of ['<18,50', '18,50-24,99', 'Riga tre', '5', '12.56', '(14.35-16.24)'])
      expect(outOfInterval(cell), cell).toBeNull();
  });

  it('l’avviso sta sotto la riga che lo ha; la prima colonna non si guarda', () => {
    const rows = [
      ['4', '9.27 (8.71-9.86)'],
      ['5', '12.56 (14.35-16.24)'],
      ['1 (2-3)', 'Riga senza intervallo'],
    ];
    expect(sourceTableWarnings(rows)).toEqual([
      null,
      'Il valore 12.56 è fuori dal suo intervallo (14.35-16.24): è scritto così nella fonte.',
      null,
    ]);
  });
});
