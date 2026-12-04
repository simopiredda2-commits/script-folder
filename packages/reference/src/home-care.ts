import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { regionalDataDir, type RegionalPackage } from '@mmg/regions';
import { z } from 'zod';

/**
 * Cure domiciliari da rendicontare (D353): i tipi di assistenza, le voci con il compenso e i
 * riepiloghi chiesti, come dati con la fonte. Quelli dell'accordo nazionale stanno in
 * `data/domiciliari/`; quelli di una regione nel suo pacchetto (`<chiave>/data/domiciliari/`), e
 * una voce della regione con lo stesso codice prende il posto di quella nazionale.
 */
export const HOME_CARE_DIR = join(import.meta.dirname, '..', 'data', 'domiciliari');

const source = z.string().min(1);
const code = z.string().regex(/^[A-Z][A-Z0-9-]*$/);
const careSchema = z
  .object({ codice: code, nome: z.string().min(1), fonte: source, nota: z.string().optional() })
  .strict();
const itemSchema = z
  .object({
    codice: code,
    assistenza: code,
    descrizione: z.string().min(1),
    /** In euro, con due decimali; vuoto se l'atto non lo dice: «da completare». */
    compenso: z
      .string()
      .regex(/^\d+\.\d{2}$/)
      .nullable(),
    fonte: source,
  })
  .strict();
const summarySchema = z
  .object({
    assistenza: code,
    entro_il_giorno: z.number().int().min(1).max(31).nullable(),
    contenuto: z.string().min(1),
    fonte: source,
  })
  .strict();
const fileSchema = z
  .object({
    versione: z.string().regex(/^\d{4}-\d{2}-\d{2}\.\d+$/),
    atto: z.string().min(1),
    in_vigore_dal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    trascritto_da: z.string().min(1),
    trascritto_il: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    controllato_da: z.string().min(1).nullable(),
    nota: z.string().min(1),
    assistenze: z.array(careSchema),
    voci: z.array(itemSchema),
    riepiloghi: z.array(summarySchema),
  })
  .strict();

export type HomeCareFile = z.infer<typeof fileSchema>;
export type HomeCareType = z.infer<typeof careSchema>;
export type HomeCareItem = z.infer<typeof itemSchema> & { atto: string };
export type HomeCareSummary = z.infer<typeof summarySchema>;

/** Il catalogo in uso: nazionale più quello della regione dello studio, se c'è. */
export interface HomeCareCatalog {
  /** Versioni dei file, nell'ordine: prima la nazionale, poi quella della regione. */
  versione: string;
  atti: string[];
  assistenze: HomeCareType[];
  voci: HomeCareItem[];
  riepiloghi: HomeCareSummary[];
}

function readFiles(dir: string | null): HomeCareFile[] {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const parsed = fileSchema.safeParse(JSON.parse(readFileSync(join(dir, f), 'utf8')));
      if (!parsed.success) throw new Error(`Cure domiciliari, ${f}: ${parsed.error.message}`);
      return parsed.data;
    });
}

/** Unisce i file: un codice ripetuto in un file dopo prende il posto di quello di prima. */
export function mergeHomeCare(files: readonly HomeCareFile[]): HomeCareCatalog {
  const care = new Map<string, HomeCareType>();
  const items = new Map<string, HomeCareItem>();
  const summaries = new Map<string, HomeCareSummary>();
  for (const f of files) {
    for (const a of f.assistenze) care.set(a.codice, a);
    for (const v of f.voci) items.set(v.codice, { ...v, atto: f.atto });
    for (const r of f.riepiloghi) summaries.set(r.assistenza, r);
  }
  for (const v of items.values())
    if (!care.has(v.assistenza))
      throw new Error(
        `Cure domiciliari: la voce ${v.codice} ha un'assistenza che non c'è (${v.assistenza})`,
      );
  for (const r of summaries.keys())
    if (!care.has(r))
      throw new Error(`Cure domiciliari: riepilogo di un'assistenza che non c'è (${r})`);
  return {
    versione: files.map((f) => f.versione).join(' + '),
    atti: files.map((f) => f.atto),
    assistenze: [...care.values()],
    voci: [...items.values()],
    riepiloghi: [...summaries.values()],
  };
}

/** Il catalogo delle cure domiciliari per la regione dello studio (nessuna: solo quello nazionale). */
export function loadHomeCareCatalog(
  pkg: RegionalPackage | null,
  nationalDir: string = HOME_CARE_DIR,
): HomeCareCatalog {
  return mergeHomeCare([
    ...readFiles(nationalDir),
    ...(pkg ? readFiles(regionalDataDir('domiciliari', pkg)) : []),
  ]);
}
