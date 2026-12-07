/**
 * Le tabelle delle fonti si mostrano come stampate (D383). Una cella con un valore e il suo
 * intervallo, come «12.56 (14.35-16.24)», può avere il valore fuori dall'intervallo: è un errore
 * della fonte, che il programma non corregge. La riga resta com'è e porta l'avviso (D394, punto 11;
 * la tabella 2 della Nota AIFA 97, punteggio 5, segnalata all'AIFA con la lettera 3 di
 * `docs/lettere.md`).
 */

/** Un valore con il suo intervallo fra parentesi, con il punto o la virgola dei decimali. */
const VALUE_WITH_INTERVAL =
  /^\s*(-?\d+(?:[.,]\d+)?)\s*\(\s*(-?\d+(?:[.,]\d+)?)\s*[-–]\s*(-?\d+(?:[.,]\d+)?)\s*\)\s*$/;

const asNumber = (s: string) => Number(s.replace(',', '.'));

export interface OutOfInterval {
  value: string;
  low: string;
  high: string;
}

/** Il valore e il suo intervallo come scritti, se il valore ne è fuori; altrimenti null. */
export function outOfInterval(cell: string): OutOfInterval | null {
  const m = VALUE_WITH_INTERVAL.exec(cell);
  if (!m) return null;
  const [value, low, high] = [m[1]!, m[2]!, m[3]!];
  const v = asNumber(value);
  if (v >= asNumber(low) && v <= asNumber(high)) return null;
  return { value, low, high };
}

/**
 * Per ogni riga della tabella, l'avviso da mostrare sotto la riga, o null. La prima colonna è
 * l'intestazione della riga e non si guarda.
 */
export function sourceTableWarnings(rows: readonly (readonly string[])[]): (string | null)[] {
  return rows.map((row) => {
    const found = row
      .slice(1)
      .map(outOfInterval)
      .filter((x): x is OutOfInterval => x !== null);
    if (found.length === 0) return null;
    return found
      .map(
        (f) =>
          `Il valore ${f.value} è fuori dal suo intervallo (${f.low}-${f.high}): è scritto così nella fonte.`,
      )
      .join(' ');
  });
}
