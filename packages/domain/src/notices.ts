import { z } from 'zod';

/**
 * Informative per i pazienti (D317, requisito lombardo F2.1): i testi che lo studio consegna al
 * paziente e che il paziente firma. Il testo è dello studio: il programma non scrive testo legale,
 * e finché lo studio non l'ha scritto la stampa non c'è. Ogni salvataggio è una versione nuova,
 * che non si cambia e non si cancella. Il medico è titolare dei dati dei suoi pazienti
 * (docs/requisiti.md, «Privacy (GDPR)»).
 */
export const NOTICE_KINDS = [
  {
    key: 'studio',
    label: 'Informativa dello studio',
    help: 'Il trattamento dei dati personali dei pazienti da parte del medico, che ne è titolare. Va anche con «Altro consenso».',
  },
  {
    key: 'fascicolo',
    label: 'Informativa sul Fascicolo sanitario elettronico',
    help: 'Va con i consensi alla consultazione del Fascicolo.',
  },
  {
    key: 'aft',
    label: 'Informativa sulla condivisione con i medici dell’AFT',
    help: 'Va con i consensi alla condivisione della scheda sanitaria con i medici dell’AFT.',
  },
] as const;
export type NoticeKey = (typeof NOTICE_KINDS)[number]['key'];
export const NOTICE_KEYS = NOTICE_KINDS.map((k) => k.key) as [NoticeKey, ...NoticeKey[]];

export function noticeKind(key: string) {
  return NOTICE_KINDS.find((k) => k.key === key);
}

/** Limiti tecnici, contro i testi incollati per sbaglio: non valori di una norma. */
export const NOTICE_LIMITS = { title: 200, text: 30000 } as const;

/**
 * Il salvataggio di un'informativa: titolo, testo e la versione da cui è partita la modifica
 * (vuota se non c'era). Un testo vuoto toglie l'informativa: le versioni di prima restano.
 */
export const noticeBody = z
  .object({
    titolo: z
      .string()
      .trim()
      .max(NOTICE_LIMITS.title, {
        error: `Titolo: al massimo ${NOTICE_LIMITS.title} caratteri`,
      }),
    testo: z.string().max(NOTICE_LIMITS.text, {
      error: `Testo: al massimo ${NOTICE_LIMITS.text} caratteri`,
    }),
    versione: z.uuid({ error: 'Versione: quella da cui parte la modifica' }).nullable(),
  })
  .strict();
export type NoticeInput = z.infer<typeof noticeBody>;

/** Che cosa non va in un'informativa da salvare: il titolo serve se c'è il testo. */
export function noticeIssues(n: NoticeInput): string[] {
  return n.testo.trim() && !n.titolo ? ['Titolo: manca'] : [];
}

/**
 * I paragrafi da stampare: separati da una riga vuota; dentro un paragrafo gli a capo restano,
 * così un elenco scritto riga per riga si stampa riga per riga.
 */
export function noticeParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map((p) =>
      p
        .split('\n')
        .map((l) => l.trimEnd())
        .join('\n')
        .trim(),
    )
    .filter(Boolean);
}
