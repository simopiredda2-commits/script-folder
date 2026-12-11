/**
 * Le scale dello studio (D468): una scala che lo studio ha il diritto di usare (con la licenza o il
 * permesso del titolare dei diritti, o perché l'uso è libero) e che il produttore del programma non
 * può distribuire. Il titolare la scrive o la incolla in un testo semplice, il programma la legge
 * qui, la mostra in anteprima e, con la dichiarazione dello studio, la aggiunge alle scale che lo
 * studio compila come le altre: il medico sceglie le risposte e scrive il totale, il programma non
 * somma (D383, D390).
 *
 * Il testo, una riga per volta:
 *
 * - la prima riga è il nome della scala;
 * - una riga che comincia con «Fonte:» dice dove lo studio ha preso la scala (obbligatoria);
 * - una riga che comincia con «Istruzioni:» è il testo che si legge sopra il modulo (facoltativa);
 * - una riga che finisce con un numero intero da 0 a 100 è una risposta, con i suoi punti; il
 *   numero può essere scritto dopo «=», «:», un trattino o tra parentesi, anche seguito da «punti»;
 * - ogni altra riga apre una voce; le righe vuote non contano.
 *
 * Funzione pura, uguale nella pagina (l'anteprima) e nel servizio (il salvataggio).
 */

export const STUDIO_SCALE_LIMITS = {
  /** Caratteri dell'intero testo. */
  text: 20_000,
  name: 120,
  source: 300,
  instructions: 1_000,
  line: 300,
  items: 60,
  options: 20,
  /** Il totale si scrive con al più tre cifre (`examination_detail.score`). */
  maxTotal: 999,
} as const;

/** La chiave delle scale dello studio comincia sempre così: le altre non la usano. */
export const STUDIO_SCALE_PREFIX = 'studio-';

export interface StudioScaleOption {
  testo: string;
  punti: number;
}
export interface StudioScaleItem {
  testo: string;
  opzioni: StudioScaleOption[];
}
export interface StudioScaleDraft {
  nome: string;
  fonte: string;
  istruzioni: string | null;
  voci: StudioScaleItem[];
  minimo: number;
  massimo: number;
}

export type StudioScaleParse =
  { ok: true; scala: StudioScaleDraft } | { ok: false; errori: string[] };

const LABEL = /^(fonte|istruzioni)\s*:\s*(.*)$/i;
/**
 * Una risposta: il testo, un separatore facoltativo, il numero (anche tra parentesi) e «punti» o
 * «punto» facoltativi. Il numero non deve essere attaccato a una lettera («B12» non è una risposta).
 */
const ANSWER = /^(.*?)[\s=:\-–—(]*(?<![\p{L}\d])(\d{1,3})\s*(?:punti|punto)?\s*\)?\s*\.?$/iu;

/** Legge il testo di una scala dello studio; gli errori sono in italiano, con il numero di riga. */
export function parseStudioScaleText(text: string): StudioScaleParse {
  const L = STUDIO_SCALE_LIMITS;
  const errors: string[] = [];
  if (text.length > L.text)
    return { ok: false, errori: [`Il testo è troppo lungo: al più ${L.text} caratteri.`] };
  let name: string | null = null;
  let source: string | null = null;
  let instructions: string | null = null;
  const items: StudioScaleItem[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) return;
    if (line.length > L.line) {
      errors.push(`Riga ${n}: è troppo lunga, al più ${L.line} caratteri.`);
      return;
    }
    if (name === null) {
      name = line;
      if (line.length > L.name) errors.push(`Il nome è troppo lungo: al più ${L.name} caratteri.`);
      return;
    }
    const label = LABEL.exec(line);
    if (label) {
      const which = label[1]!.toLowerCase();
      const value = label[2]!.trim();
      if (!value) errors.push(`Riga ${n}: dopo «${label[1]}:» manca il testo.`);
      else if (which === 'fonte') {
        if (source !== null) errors.push(`Riga ${n}: la fonte è già scritta.`);
        else if (value.length > L.source)
          errors.push(`Riga ${n}: la fonte è troppo lunga, al più ${L.source} caratteri.`);
        source = value;
      } else {
        instructions = instructions ? `${instructions} ${value}` : value;
        if (instructions.length > L.instructions)
          errors.push(`Le istruzioni sono troppo lunghe: al più ${L.instructions} caratteri.`);
      }
      return;
    }
    const answer = ANSWER.exec(line);
    if (answer) {
      const label = answer[1]!.trim();
      const points = Number(answer[2]);
      const item = items.at(-1);
      if (!item) errors.push(`Riga ${n}: una risposta prima della prima voce.`);
      else if (!label) errors.push(`Riga ${n}: una risposta senza testo, solo con i punti.`);
      else if (points > 100) errors.push(`Riga ${n}: i punti di una risposta vanno da 0 a 100.`);
      else if (item.opzioni.some((o) => o.testo.toLowerCase() === label.toLowerCase()))
        errors.push(`Riga ${n}: la voce «${item.testo}» ha già la risposta «${label}».`);
      else item.opzioni.push({ testo: label, punti: points });
      return;
    }
    items.push({ testo: line, opzioni: [] });
  });
  if (name === null) return { ok: false, errori: ['Il testo è vuoto: la prima riga è il nome.'] };
  if (source === null) errors.push('Manca la fonte: una riga che comincia con «Fonte:».');
  if (items.length === 0) errors.push('Nessuna voce: una riga senza punti apre una voce.');
  if (items.length > L.items) errors.push(`Troppe voci: al più ${L.items}.`);
  const seen = new Set<string>();
  for (const item of items) {
    const key = item.testo.toLowerCase();
    if (seen.has(key)) errors.push(`La voce «${item.testo}» è scritta due volte.`);
    seen.add(key);
    if (item.opzioni.length < 2)
      errors.push(
        `La voce «${item.testo}» ha ${item.opzioni.length === 0 ? 'nessuna risposta' : 'una sola risposta'}: ne servono almeno due, ognuna con i suoi punti in fondo alla riga.`,
      );
    if (item.opzioni.length > L.options)
      errors.push(`La voce «${item.testo}» ha troppe risposte: al più ${L.options}.`);
  }
  const sum = (pick: (p: number[]) => number) =>
    items.reduce((t, v) => t + (v.opzioni.length ? pick(v.opzioni.map((o) => o.punti)) : 0), 0);
  const minimo = sum((p) => Math.min(...p));
  const massimo = sum((p) => Math.max(...p));
  if (massimo > L.maxTotal)
    errors.push(`Il totale più alto è ${massimo}: il totale si scrive con al più tre cifre.`);
  if (errors.length) return { ok: false, errori: errors };
  return {
    ok: true,
    scala: { nome: name, fonte: source!, istruzioni: instructions, voci: items, minimo, massimo },
  };
}

/** Il testo di una scala dello studio, nel formato che si legge qui: per scriverne una versione nuova. */
export function studioScaleText(s: Omit<StudioScaleDraft, 'minimo' | 'massimo'>): string {
  return [
    s.nome,
    `Fonte: ${s.fonte}`,
    ...(s.istruzioni ? [`Istruzioni: ${s.istruzioni}`] : []),
    '',
    ...s.voci.flatMap((v) => [v.testo, ...v.opzioni.map((o) => `${o.testo} = ${o.punti}`), '']),
  ]
    .join('\n')
    .trimEnd();
}

/** La chiave della scala dal nome: lettere senza accenti e cifre, con il prefisso dello studio. */
export function studioScaleKey(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return `${STUDIO_SCALE_PREFIX}${slug || 'scala'}`;
}

/** Quello che lo studio dichiara aggiungendo una scala: resta con la scala e nel registro. */
export const STUDIO_SCALE_DECLARATION =
  'Lo studio dichiara di avere il diritto di usare questa scala nel programma (licenza o permesso del titolare dei diritti, o uso libero dichiarato dall’autore) e che il testo è quello della fonte indicata.';
