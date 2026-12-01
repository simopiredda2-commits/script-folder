/**
 * Evidenza nel testo (D315): il medico mette in evidenza parti del diario, delle note delle voci
 * e della nota del paziente con tre segni scritti nel testo stesso, che restano leggibili anche
 * nell'esportazione:
 *
 * - `**parole**` in grassetto;
 * - `==parole==` evidenziate, con l'evidenziatore giallo (D69);
 * - le righe che cominciano con «- » formano un elenco.
 *
 * Un segno vale solo se si apre e si chiude sulla stessa riga, con un carattere che non è uno
 * spazio subito dopo l'apertura e subito prima della chiusura: «PA ==> stabile ==> bene» o
 * «2 ** 3» restano come sono scritti. Un segno può stare dentro l'altro, una volta sola. Dove il
 * testo esce dal programma come dato di un altro sistema (il Profilo Sanitario Sintetico) i segni
 * si tolgono con `plainText`.
 */

export type EmphasisKind = 'bold' | 'mark';

export type EmphasisSpan =
  | { kind: 'text'; text: string }
  | { kind: EmphasisKind; children: EmphasisSpan[] };

/** Un paragrafo (righe che vanno a capo) o un elenco (una voce per riga). */
export type EmphasisBlock =
  | { kind: 'paragraph'; lines: EmphasisSpan[][] }
  | { kind: 'list'; items: EmphasisSpan[][] };

const MARKERS: Readonly<Record<string, EmphasisKind>> = { '**': 'bold', '==': 'mark' };

/** Il segno che apre un elenco, all'inizio della riga. */
export const LIST_MARKER = '- ';

const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);

/** Quanti segni uno dentro l'altro: oltre, il segno resta scritto. */
const MAX_DEPTH = 2;

/** Le parti di una riga: testo, grassetto, evidenziato. */
export function parseInline(line: string, depth = 0): EmphasisSpan[] {
  const out: EmphasisSpan[] = [];
  let plain = '';
  let i = 0;
  const flush = () => {
    if (plain) out.push({ kind: 'text', text: plain });
    plain = '';
  };
  while (i < line.length) {
    const marker = line.slice(i, i + 2);
    const kind = depth < MAX_DEPTH ? MARKERS[marker] : undefined;
    if (kind && !isSpace(line[i + 2])) {
      // La chiusura: lo stesso segno, dopo almeno un carattere, con una parola subito prima.
      let close = line.indexOf(marker, i + 3);
      while (close !== -1 && isSpace(line[close - 1])) close = line.indexOf(marker, close + 1);
      if (close !== -1) {
        flush();
        out.push({ kind, children: parseInline(line.slice(i + 2, close), depth + 1) });
        i = close + 2;
        continue;
      }
    }
    plain += line[i];
    i += 1;
  }
  flush();
  return out;
}

const lineBreaks = (text: string) => text.replace(/\r\n?/g, '\n').split('\n');

/** Il testo a blocchi: paragrafi separati dalle righe vuote, elenchi dalle righe con «- ». */
export function parseEmphasis(text: string): EmphasisBlock[] {
  const blocks: EmphasisBlock[] = [];
  let current: EmphasisBlock | null = null;
  for (const line of lineBreaks(text)) {
    if (line.startsWith(LIST_MARKER)) {
      if (current?.kind !== 'list') {
        current = { kind: 'list', items: [] };
        blocks.push(current);
      }
      current.items.push(parseInline(line.slice(LIST_MARKER.length)));
    } else if (line.trim() === '') {
      current = null;
    } else {
      if (current?.kind !== 'paragraph') {
        current = { kind: 'paragraph', lines: [] };
        blocks.push(current);
      }
      current.lines.push(parseInline(line));
    }
  }
  return blocks;
}

const spansText = (spans: EmphasisSpan[]): string =>
  spans.map((s) => (s.kind === 'text' ? s.text : spansText(s.children))).join('');

/**
 * Il testo senza i segni del grassetto e dell'evidenziato, per chi lo riceve come dato (il
 * Profilo Sanitario Sintetico). Le righe dell'elenco restano con il loro trattino: si leggono
 * bene anche così.
 */
export function plainText(text: string): string {
  return lineBreaks(text)
    .map((line) => spansText(parseInline(line)))
    .join('\n');
}

/** Il testo ha almeno un segno che vale. */
export function hasEmphasis(text: string): boolean {
  return plainText(text) !== text.replace(/\r\n?/g, '\n');
}
