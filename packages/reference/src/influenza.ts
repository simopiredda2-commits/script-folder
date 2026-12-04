import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { regionalDataDir, type RegionalPackage } from '@mmg/regions';
import { z } from 'zod';

/**
 * Vaccinazione antinfluenzale (D354): le categorie a cui la vaccinazione è raccomandata e offerta
 * gratis, una stagione per file, dalla circolare del Ministero (`data/antinfluenzale/`). Il
 * pacchetto della regione dello studio (`<chiave>/data/antinfluenzale/`) aggiunge le categorie
 * della regione e che cosa chiede l'accordo per l'elenco dei vaccinati. La categoria la sceglie il
 * medico: il programma non la propone dalle diagnosi (regola 3).
 */
export const INFLUENZA_DIR = join(import.meta.dirname, '..', 'data', 'antinfluenzale');

const text = z.string().min(1);
const code = z.string().regex(/^[A-Z][A-Z0-9-]*$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const version = z.string().regex(/^\d{4}-\d{2}-\d{2}\.\d+$/);

/** Una stagione, «2026-2027»: due anni di seguito. */
export const INFLUENZA_SEASON = z
  .string()
  .regex(/^\d{4}-\d{4}$/)
  .refine((s) => Number(s.slice(5)) === Number(s.slice(0, 4)) + 1, {
    message: 'La stagione è di due anni di seguito (es. 2026-2027)',
  });

const groupSchema = z.object({ codice: code, nome: text }).strict();
const categorySchema = z
  .object({
    codice: code,
    gruppo: code,
    /** La voce della tabella che raccoglie più categorie (le patologie a–l). */
    voce: text.optional(),
    lettera: z
      .string()
      .regex(/^[a-z]$/)
      .optional(),
    descrizione: text,
  })
  .strict();
const seasonFileSchema = z
  .object({
    versione: version,
    stagione: INFLUENZA_SEASON,
    atto: text,
    url: z.url(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    trascritto_da: text,
    trascritto_il: day,
    controllato_da: text.nullable(),
    nota: text,
    gruppi: z.array(groupSchema).min(1),
    categorie: z.array(categorySchema).min(1),
  })
  .strict();

const regionalSeasonSchema = z
  .object({
    stagione: INFLUENZA_SEASON,
    atto: text,
    /** Il giorno da cui i medici di medicina generale vaccinano, se l'atto lo dice. */
    inizio: day.nullable(),
    registrazione: text,
    categorie: z.array(categorySchema.extend({ fonte: text }).strict()),
  })
  .strict();
const listSchema = z
  .object({
    contenuto: text,
    /** Fino a che età (compresa) l'elenco vuole la categoria; vuoto: per tutti. */
    categoria_fino_a_anni: z.number().int().min(0).max(120).nullable(),
    /** Giorno e mese del secondo anno della stagione entro cui si manda l'elenco. */
    entro_il: z
      .object({ giorno: z.number().int().min(1).max(31), mese: z.number().int().min(1).max(12) })
      .strict()
      .nullable(),
    canale: text,
    compenso: text,
    fonte: text,
  })
  .strict();
const regionalFileSchema = z
  .object({
    versione: version,
    atto: text,
    in_vigore_dal: day,
    trascritto_da: text,
    trascritto_il: day,
    controllato_da: text.nullable(),
    nota: text,
    elenco: listSchema,
    stagioni: z.array(regionalSeasonSchema),
  })
  .strict();

export type InfluenzaSeasonFile = z.infer<typeof seasonFileSchema>;
export type InfluenzaRegionalFile = z.infer<typeof regionalFileSchema>;
export type InfluenzaList = z.infer<typeof listSchema> & { atto: string };
export type InfluenzaGroup = z.infer<typeof groupSchema>;

export interface InfluenzaCategory {
  codice: string;
  gruppo: string;
  voce?: string;
  lettera?: string;
  descrizione: string;
  /** L'atto da cui viene: la circolare della stagione o la fonte della regione. */
  fonte: string;
}

export interface InfluenzaSeason {
  stagione: string;
  /** La circolare del Ministero e, se c'è, l'atto della regione. */
  atti: string[];
  inizio: string | null;
  registrazione: string | null;
  gruppi: InfluenzaGroup[];
  categorie: InfluenzaCategory[];
}

/** Il catalogo in uso: le stagioni nazionali con le aggiunte della regione dello studio. */
export interface InfluenzaCatalog {
  /** Versioni dei file, nell'ordine: prima le nazionali, poi quella della regione. */
  versione: string;
  /** Le stagioni, dalla più recente. */
  stagioni: InfluenzaSeason[];
  /** Che cosa chiede l'accordo della regione per l'elenco dei vaccinati; vuoto senza regione. */
  elenco: InfluenzaList | null;
}

function readJson<T>(dir: string | null, schema: z.ZodType<T>): T[] {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const parsed = schema.safeParse(JSON.parse(readFileSync(join(dir, f), 'utf8')));
      if (!parsed.success) throw new Error(`Antinfluenzale, ${f}: ${parsed.error.message}`);
      return parsed.data;
    });
}

/**
 * Unisce le stagioni nazionali e il file della regione: una categoria della regione con lo stesso
 * codice prende il posto di quella nazionale; una stagione o un gruppo che non ci sono sono errori.
 */
export function mergeInfluenza(
  seasons: readonly InfluenzaSeasonFile[],
  regional: InfluenzaRegionalFile | null,
): InfluenzaCatalog {
  const out = new Map<string, InfluenzaSeason>();
  for (const f of seasons) {
    if (out.has(f.stagione)) throw new Error(`Antinfluenzale: stagione ${f.stagione} ripetuta`);
    const codes = new Set<string>();
    for (const c of f.categorie) {
      if (codes.has(c.codice))
        throw new Error(`Antinfluenzale ${f.stagione}: categoria ${c.codice} ripetuta`);
      codes.add(c.codice);
      if (!f.gruppi.some((g) => g.codice === c.gruppo))
        throw new Error(`Antinfluenzale ${f.stagione}: ${c.codice} ha un gruppo che non c'è`);
    }
    out.set(f.stagione, {
      stagione: f.stagione,
      atti: [f.atto],
      inizio: null,
      registrazione: null,
      gruppi: f.gruppi,
      categorie: f.categorie.map((c) => ({ ...c, fonte: f.atto })),
    });
  }
  for (const r of regional?.stagioni ?? []) {
    const s = out.get(r.stagione);
    if (!s) throw new Error(`Antinfluenzale: la regione ha la stagione ${r.stagione}, che non c'è`);
    s.atti.push(r.atto);
    s.inizio = r.inizio;
    s.registrazione = r.registrazione;
    for (const c of r.categorie) {
      if (!s.gruppi.some((g) => g.codice === c.gruppo))
        throw new Error(`Antinfluenzale ${r.stagione}: ${c.codice} ha un gruppo che non c'è`);
      const i = s.categorie.findIndex((x) => x.codice === c.codice);
      if (i >= 0) s.categorie[i] = c;
      else s.categorie.push(c);
    }
  }
  return {
    versione: [...seasons.map((f) => f.versione), ...(regional ? [regional.versione] : [])].join(
      ' + ',
    ),
    stagioni: [...out.values()].sort((a, b) => b.stagione.localeCompare(a.stagione)),
    elenco: regional ? { ...regional.elenco, atto: regional.atto } : null,
  };
}

/** Il catalogo per la regione dello studio (nessuna: solo le stagioni nazionali). */
export function loadInfluenzaCatalog(
  pkg: RegionalPackage | null,
  nationalDir: string = INFLUENZA_DIR,
): InfluenzaCatalog {
  const regional = pkg ? readJson(regionalDataDir('antinfluenzale', pkg), regionalFileSchema) : [];
  if (regional.length > 1)
    throw new Error('Antinfluenzale: il pacchetto della regione ha più di un file');
  return mergeInfluenza(readJson(nationalDir, seasonFileSchema), regional[0] ?? null);
}

/** La stagione di una data: da agosto la stagione che comincia quell'anno (scelta di D354). */
export function influenzaSeasonOf(date: string): string {
  const y = Number(date.slice(0, 4));
  return Number(date.slice(5, 7)) >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

/** Il primo e l'ultimo giorno della stagione, per trovare le vaccinazioni senza stagione. */
export function influenzaSeasonBounds(season: string): { from: string; to: string } {
  return { from: `${season.slice(0, 4)}-08-01`, to: `${season.slice(5)}-07-31` };
}

/** Il giorno entro cui si manda l'elenco della stagione, se l'accordo lo dice. */
export function influenzaListDeadline(season: string, list: InfluenzaList | null): string | null {
  if (!list?.entro_il) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${season.slice(5)}-${pad(list.entro_il.mese)}-${pad(list.entro_il.giorno)}`;
}
