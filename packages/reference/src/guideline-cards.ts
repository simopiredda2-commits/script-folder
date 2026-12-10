import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { provenance } from './scales';

/**
 * Le schede delle linee guida accanto agli esami e alla pressione (D367, D372–D374, D445): gli
 * intervalli come sono scritti nella fonte, uguali per ogni paziente, con fonte, sezione, versione
 * e licenza, come le scale (D390). Il programma le mostra; non mette il valore del paziente sulla
 * scheda e non sceglie la classe o l'obiettivo. Il limite di una fascia lo sceglie il medico, se
 * vuole (D369, punto 2; D374): è un dato della scheda, trascritto dai valori della fonte.
 * Sono fonti nazionali o internazionali; una scheda regionale andrà nel pacchetto della regione.
 */
export const GUIDELINE_CARDS_DIR = join(import.meta.dirname, '..', 'data', 'schede-linee-guida');

const KEY = z.string().regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/);
const TEXT = z.string().trim().min(1);
const TINT = z.number().int().min(1).max(6);

/** Un'espressione regolare valida, da applicare al nome dell'esame senza accenti, minuscolo. */
const PATTERN = TEXT.refine(
  (p) => {
    try {
      new RegExp(p, 'u');
      return true;
    } catch {
      return false;
    }
  },
  { message: 'espressione regolare non valida' },
);

/** Il limite che il medico può scegliere da una fascia, con i numeri della fonte (D374). */
const limitSchema = z
  .object({
    op: z.enum(['<', '≤', '≥', '>', 'tra']),
    min: z.number().optional(),
    max: z.number().optional(),
    testo: TEXT,
    nome: TEXT,
  })
  .strict()
  .refine(
    (l) =>
      l.op === 'tra'
        ? l.min !== undefined && l.max !== undefined && l.min < l.max
        : l.op === '<' || l.op === '≤'
          ? l.max !== undefined && l.min === undefined
          : l.min !== undefined && l.max === undefined,
    { message: 'il limite non ha i numeri del suo segno' },
  );

const examsSchema = z
  .object({
    /** I codici LOINC dell'esame, nel dizionario del Ministero (D310). */
    loinc: z.array(z.string().regex(/^\d{1,7}-\d$/)).default([]),
    /** Per gli esami senza codice: il nome contiene una di queste parole e nessuna delle escluse. */
    nomi: z.array(PATTERN).min(1),
    esclusi: z.array(PATTERN).default([]),
    /** L'unità dei valori della scheda: con un'unità diversa la scheda non si mostra. */
    unita: TEXT,
  })
  .strict();

const bandSchema = z
  .object({
    chiave: KEY,
    valori: TEXT,
    nome: z.string(),
    dettaglio: TEXT.optional(),
    tinta: TINT,
    limite: limitSchema.optional(),
  })
  .strict();

const pressureBandSchema = z
  .object({
    chiave: KEY,
    nome: TEXT,
    sistolica: TEXT,
    legame: z.enum(['e', 'e/o']),
    diastolica: TEXT,
    tinta: TINT,
  })
  .strict();

/** «Leggi il passo»: il testo della fonte dove si può riprodurre, altrimenti il motivo. */
const passageSchema = z.union([
  z.object({ dove: TEXT, testo: z.array(TEXT).min(1) }).strict(),
  z.object({ motivo: TEXT }).strict(),
]);

const common = {
  chiave: KEY,
  versione: KEY,
  titolo: TEXT,
  /** Fonte, sezione e pagina, sotto il titolo. */
  fonte_breve: TEXT,
  note: z.array(TEXT).default([]),
  passo: passageSchema,
  ...provenance,
};

const uniqueKeys = (bands: readonly { chiave: string }[]) =>
  new Set(bands.map((b) => b.chiave)).size === bands.length;

const cardSchema = z.discriminatedUnion('forma', [
  z
    .object({
      ...common,
      forma: z.enum(['obiettivi', 'banda']),
      esami: examsSchema,
      fasce: z.array(bandSchema).min(2).refine(uniqueKeys, { message: 'due fasce uguali' }),
    })
    .strict(),
  z
    .object({
      ...common,
      forma: z.literal('pressione'),
      fasce: z.array(pressureBandSchema).min(2).refine(uniqueKeys, { message: 'due fasce uguali' }),
    })
    .strict(),
]);

export type GuidelineCard = z.infer<typeof cardSchema>;
export type ExamGuidelineCard = Extract<GuidelineCard, { forma: 'obiettivi' | 'banda' }>;

/** Le schede lette dai file, controllate; una chiave una volta sola. */
export function loadGuidelineCards(dir: string = GUIDELINE_CARDS_DIR): GuidelineCard[] {
  if (!existsSync(dir)) return [];
  const seen = new Set<string>();
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const file = join(dir, f);
      const r = cardSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
      if (!r.success) {
        const where = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new Error(`${file}: ${where}`);
      }
      if (seen.has(r.data.chiave)) throw new Error(`${file}: la scheda ${r.data.chiave} c'è già`);
      seen.add(r.data.chiave);
      return r.data;
    });
}
