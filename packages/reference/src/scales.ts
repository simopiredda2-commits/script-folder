import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { regionalDataDir, type RegionalPackage } from '@mmg/regions';
import { z } from 'zod';

/**
 * Le scale e i punteggi come moduli di carta (D383, D390): il catalogo è un dato, con le voci, le
 * risposte e i loro punti, la fonte, la versione e la licenza, trascritto dalla fonte. Il medico
 * sceglie le risposte e scrive il totale: il programma non somma, non sceglie risposte dai dati
 * della cartella e non dà fasce né consigli. Accanto al modulo, la tabella e le note della fonte,
 * uguali per ogni paziente. Le scale nazionali stanno qui (`data/scale/`); quelle di una regione
 * nel suo pacchetto (`packages/regions/<chiave>/data/scale/`).
 *
 * Le tabelle delle fonti senza modulo (le classi del BMI accanto al BMI scritto dal medico) stanno
 * in `data/tabelle-fonti/`, con lo stesso formato della tabella di una scala.
 */
export const SCALES_DIR = join(import.meta.dirname, '..', 'data', 'scale');
export const SOURCE_TABLES_DIR = join(import.meta.dirname, '..', 'data', 'tabelle-fonti');

const KEY = z.string().regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/);
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const TEXT = z.string().trim().min(1);

/** Un documento della fonte: dove si legge, quando l'abbiamo letto e l'impronta della nostra copia. */
export const sourceDocSchema = z
  .object({
    titolo: TEXT,
    ente: TEXT,
    atto: TEXT.optional(),
    url: z.string().url(),
    pagine: TEXT.optional(),
    /** La data dell'atto o della pubblicazione, se la fonte la dice. */
    data: DAY.optional(),
    letto_il: DAY,
    /** L'impronta del file scaricato; manca solo per una pagina web citata per i nomi. */
    sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  })
  .strict();

/** Una tabella della fonte, come stampata: uguale per ogni paziente, nessuna riga evidenziata. */
const sourceTableSchema = z
  .object({
    titolo: TEXT,
    colonne: z.array(TEXT).min(2),
    righe: z.array(z.array(z.string())).min(1),
    note: z.array(TEXT).default([]),
  })
  .strict()
  .refine((t) => t.righe.every((r) => r.length === t.colonne.length), {
    message: 'una riga ha un numero di celle diverso dalle colonne',
  });

const optionSchema = z
  .object({ chiave: KEY, testo: TEXT, punti: z.number().int().min(0).max(100) })
  .strict();

const itemSchema = z
  .object({
    chiave: KEY,
    /** La sigla o il numero della voce nella fonte (C, H, ADL_1…), solo da mostrare. */
    sigla: TEXT.optional(),
    testo: TEXT,
    dettaglio: TEXT.optional(),
    opzioni: z.array(optionSchema).min(2),
  })
  .strict()
  .refine((i) => new Set(i.opzioni.map((o) => o.chiave)).size === i.opzioni.length, {
    message: 'due risposte con la stessa chiave',
  });

export const provenance = {
  fonti: z.array(sourceDocSchema).min(1),
  licenza: TEXT,
  note_trascrizione: z.array(TEXT).default([]),
  scritto_da: TEXT,
  scritto_il: DAY,
  /** Chi ha controllato la trascrizione sulla fonte; vuoto finché nessuno l'ha fatto. */
  controllato_da: TEXT.nullable(),
};

const scaleSchema = z
  .object({
    chiave: KEY,
    versione: KEY,
    nome: TEXT,
    titolo: TEXT,
    /** Le istruzioni del modulo della fonte, se ne ha. */
    istruzioni: TEXT.optional(),
    voci: z.array(itemSchema).min(1),
    tabella_fonte: sourceTableSchema.optional(),
    /** Le note della fonte da mostrare accanto al modulo, uguali per ogni paziente. */
    note_fonte: z.array(TEXT).default([]),
    ...provenance,
  })
  .strict()
  .refine((s) => new Set(s.voci.map((v) => v.chiave)).size === s.voci.length, {
    message: 'due voci con la stessa chiave',
  });

const sourceTableFileSchema = z
  .object({
    chiave: KEY,
    versione: KEY,
    nome: TEXT,
    titolo: TEXT,
    tabella_fonte: sourceTableSchema,
    ...provenance,
  })
  .strict();

export type ScaleFile = z.input<typeof scaleSchema>;
export type ScaleItem = z.infer<typeof itemSchema>;
export type SourceDocument = z.infer<typeof sourceDocSchema>;
export type SourceTable = z.infer<typeof sourceTableSchema>;
export type SourceTableFile = z.infer<typeof sourceTableFileSchema>;

/**
 * Una scala del catalogo, con il punteggio più basso e quello più alto che le risposte permettono:
 * servono solo a rifiutare un totale scritto male, non a calcolare il totale del paziente.
 */
export type Scale = z.infer<typeof scaleSchema> & {
  minimo: number;
  massimo: number;
  /**
   * Solo nelle scale dello studio (D468), che non vengono da un file: la fonte scritta dallo studio
   * e la sua dichiarazione. Le loro `fonti` sono vuote.
   */
  dello_studio?: { fonte: string; dichiarazione: string };
};

/** Le chiavi che cominciano così sono delle scale dello studio (D468): i file non le usano. */
export const STUDIO_SCALE_KEY_PREFIX = 'studio-';

function readJsonFiles(dir: string | null): { file: string; data: unknown }[] {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({
      file: join(dir, f),
      data: JSON.parse(readFileSync(join(dir, f), 'utf8')) as unknown,
    }));
}

function parseOrThrow<T>(schema: z.ZodType<T>, file: string, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) {
    const where = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`${file}: ${where}`);
  }
  return r.data;
}

/** Le scale lette dai file, con il minimo e il massimo; una chiave e una versione una volta sola. */
export function parseScales(files: readonly { file: string; data: unknown }[]): Scale[] {
  const seen = new Set<string>();
  const out: Scale[] = [];
  for (const { file, data } of files) {
    const s = parseOrThrow(scaleSchema, file, data);
    const id = `${s.chiave}/${s.versione}`;
    if (s.chiave.startsWith(STUDIO_SCALE_KEY_PREFIX))
      throw new Error(
        `${file}: le chiavi «${STUDIO_SCALE_KEY_PREFIX}…» sono delle scale dello studio`,
      );
    if (seen.has(id)) throw new Error(`${file}: la scala ${id} c'è già`);
    seen.add(id);
    const sum = (pick: (points: number[]) => number) =>
      s.voci.reduce((t, v) => t + pick(v.opzioni.map((o) => o.punti)), 0);
    out.push({ ...s, minimo: sum((p) => Math.min(...p)), massimo: sum((p) => Math.max(...p)) });
  }
  return out.sort(
    (a, b) => a.nome.localeCompare(b.nome, 'it') || a.versione.localeCompare(b.versione),
  );
}

/** Il catalogo dello studio: le scale nazionali e quelle del pacchetto della sua regione, se le ha. */
export function loadScaleCatalog(
  pkg: RegionalPackage | null,
  nationalDir: string = SCALES_DIR,
): Scale[] {
  const regional = pkg ? readJsonFiles(regionalDataDir('scale', pkg)) : [];
  return parseScales([...readJsonFiles(nationalDir), ...regional]);
}

/** Le tabelle delle fonti senza modulo, per chiave. */
export function loadSourceTables(dir: string = SOURCE_TABLES_DIR): SourceTableFile[] {
  const seen = new Set<string>();
  return readJsonFiles(dir).map(({ file, data }) => {
    const t = parseOrThrow(sourceTableFileSchema, file, data);
    if (seen.has(t.chiave)) throw new Error(`${file}: la tabella ${t.chiave} c'è già`);
    seen.add(t.chiave);
    return t;
  });
}

/** La scala di quella chiave e versione, se c'è nel catalogo. */
export function findScale(
  catalog: readonly Scale[],
  key: string,
  version: string,
): Scale | undefined {
  return catalog.find((s) => s.chiave === key && s.versione === version);
}

/**
 * Le risposte scritte dal medico, controllate sulla scala: una risposta per ogni voce, tra quelle
 * della voce, e il totale scritto dal medico tra il minimo e il massimo. Il totale non si confronta
 * con la somma delle risposte: la somma è del medico (D383). Restituisce gli errori, in italiano.
 */
export function checkScaleAnswers(
  scale: Scale,
  answers: Readonly<Record<string, string>>,
  total: number,
): string[] {
  const errors: string[] = [];
  const items = new Map(scale.voci.map((v) => [v.chiave, v]));
  for (const key of Object.keys(answers)) {
    if (!items.has(key)) errors.push(`La voce «${key}» non è della scala ${scale.nome}.`);
  }
  for (const v of scale.voci) {
    const a = answers[v.chiave];
    if (a === undefined) errors.push(`Manca la risposta a «${v.testo}».`);
    else if (!v.opzioni.some((o) => o.chiave === a))
      errors.push(`La risposta a «${v.testo}» non è tra quelle della scala.`);
  }
  if (!Number.isInteger(total) || total < scale.minimo || total > scale.massimo)
    errors.push(
      `Il totale è un numero intero da ${scale.minimo} a ${scale.massimo}, come scritto dal medico.`,
    );
  return errors;
}

/**
 * Le risposte in testo, una riga per voce con i punti della risposta come nella fonte, e il totale
 * scritto dal medico: è il testo della voce clinica, per la stampa, l'esportazione e la ricerca.
 */
export function scaleAnswersText(
  scale: Scale,
  answers: Readonly<Record<string, string>>,
  total: number,
): string {
  const lines = scale.voci.map((v) => {
    const o = v.opzioni.find((x) => x.chiave === answers[v.chiave]);
    const label = v.sigla ? `${v.sigla} ${v.testo}` : v.testo;
    return `${label}: ${o ? `${o.testo} — ${o.punti} ${o.punti === 1 ? 'punto' : 'punti'}` : '—'}`;
  });
  return [...lines, `Totale scritto dal medico: ${total}`].join('\n');
}
