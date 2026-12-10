import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TEMPLATE_FIELD_TYPES, templateIssues, type CertificateTemplate } from '@mmg/domain';
import { REGIONS_DIR } from '@mmg/regions';
import { z } from 'zod';

/**
 * Modelli dei certificati del programma (tappa 13): uno per file in `apps/api/modelli/`. Gli
 * ufficiali hanno il testo dell'atto, con la fonte e la versione (D142, D143); i proposti un testo
 * nostro dai requisiti di legge, con che cosa resta da verificare (D160). Si leggono una volta; un
 * file sbagliato ferma l'avvio, invece di dare un certificato sbagliato.
 */
export const OFFICIAL_TEMPLATES_DIR = join(import.meta.dirname, '..', '..', 'modelli');

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data AAAA-MM-GG');

const conditionSchema = z.object({ field: z.string(), value: z.string() }).strict();

/** La condizione di un campo: un valore di una scelta, o uno di più valori (D458). */
const fieldConditionSchema = z.union([
  conditionSchema,
  z.object({ field: z.string(), values: z.array(z.string()).min(1) }).strict(),
]);

const fieldSchema = z
  .object({
    key: z.string(),
    label: z.string().min(1),
    type: z.enum(TEMPLATE_FIELD_TYPES),
    required: z.boolean(),
    options: z.array(z.string().min(1)).optional(),
    help: z.string().optional(),
    max: z.number().int().positive().optional(),
    boxes: z.boolean().optional(),
    // Campi condizionati e limiti di data (D321).
    onlyWhen: fieldConditionSchema.optional(),
    requiredWhen: fieldConditionSchema.optional(),
    // Il riquadro in cui il campo si mostra (D458).
    group: z.string().optional(),
    notBefore: z.string().optional(),
    notAfterIssue: z.boolean().optional(),
  })
  .strict();

/**
 * Il file del modulo ufficiale di un modello. Quelli di una regione stanno nei dati del suo
 * pacchetto: «regions/<chiave>/moduli/x.pdf» è `packages/regions/<chiave>/data/moduli/x.pdf` (D452);
 * gli altri nella cartella dei modelli.
 */
export function officialFormPath(file: string, dir = OFFICIAL_TEMPLATES_DIR): string {
  const regional = /^regions\/([a-z0-9-]+)\/moduli\/([^/]+)$/.exec(file);
  return regional
    ? join(REGIONS_DIR, regional[1]!, 'data', 'moduli', regional[2]!)
    : join(dir, file);
}

/** Un punto di un modulo senza campi: pagina da 1, x e y in punti dal basso a sinistra (D452). */
const spotSchema = z
  .object({
    page: z.number().int().min(1),
    x: z.number(),
    y: z.number(),
    width: z.number().positive().optional(),
    // La misura più grande del carattere di un testo (D458).
    size: z.number().positive().optional(),
  })
  .strict();

/** Il modulo ufficiale di un ente su cui si stampa il certificato (D321). */
const officialFormSchema = z
  .object({
    file: z.string(),
    sha256: z.string(),
    pages: z.array(z.number().int().min(1)).optional(),
    texts: z.array(
      z
        .object({
          label: z.string(),
          // Un modulo senza campi ha i punti al posto dei campi (D452).
          fields: z.array(z.string().min(1)).default([]),
          spots: z.array(spotSchema).optional(),
          value: z.string(),
          optional: z.boolean().optional(),
          dateFormat: z.literal('GG/MM/AA').optional(),
        })
        .strict(),
    ),
    marks: z.array(
      z
        .object({
          when: conditionSchema,
          boxes: z.array(z.object({ field: z.string(), state: z.string() }).strict()).default([]),
          spots: z.array(spotSchema).optional(),
        })
        .strict(),
    ),
  })
  .strict();

const templateSchema = z
  .object({
    key: z.string(),
    title: z.string().min(1),
    version: isoDate,
    official: z.boolean(),
    source: z
      .object({
        act: z.string().min(1),
        publication: z.string().optional(),
        url: z.url(),
        checkedOn: isoDate,
        note: z.string().optional(),
      })
      .strict(),
    validityMonths: z.number().int().positive().nullable(),
    forDoctor: z.array(z.string().min(1)),
    fields: z.array(fieldSchema),
    // Vuoto solo per i modelli sul modulo ufficiale di un ente: lo controlla templateIssues.
    body: z.array(z.string().min(1)),
    signature: z.string().min(1),
    // Struttura comune (D158): riferimento, note, luogo e data, altre firme.
    reference: z.string().min(1).optional(),
    notes: z.array(z.string().min(1)).optional(),
    placeDateLabel: z.string().optional(),
    otherSignatures: z.array(z.string().min(1)).optional(),
    // Modello proposto (D160): che cosa resta da verificare.
    proposal: z.string().min(1).optional(),
    officialForm: officialFormSchema.optional(),
  })
  .strict()
  .refine((t) => t.official !== (t.proposal !== undefined), {
    message:
      'un modello del programma è ufficiale (official true) oppure proposto (official false, con proposal)',
  });

/** Legge e controlla i modelli del programma di una cartella, ufficiali e proposti. */
export function loadOfficialTemplates(dir = OFFICIAL_TEMPLATES_DIR): CertificateTemplate[] {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  return files.map((f) => {
    const parsed = templateSchema.safeParse(JSON.parse(readFileSync(join(dir, f), 'utf8')));
    if (!parsed.success)
      throw new Error(`Modello ${f}: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
    const t: CertificateTemplate = parsed.data;
    const issues = templateIssues(t);
    if (`${t.key}.json` !== f) issues.push(`il file deve chiamarsi ${t.key}.json`);
    // Il modulo dell'ente è quello verificato: un file diverso, o mancante, ferma l'avvio (D321).
    if (t.officialForm && !issues.length) {
      let actual: string;
      try {
        actual = createHash('sha256')
          .update(readFileSync(officialFormPath(t.officialForm.file, dir)))
          .digest('hex');
      } catch {
        actual = 'file mancante';
      }
      if (actual !== t.officialForm.sha256)
        issues.push(`il modulo ${t.officialForm.file} non ha l'impronta del modello (${actual})`);
    }
    if (issues.length) throw new Error(`Modello ${f}: ${issues.join('; ')}`);
    return t;
  });
}

let cache: CertificateTemplate[] | null = null;

/** I modelli del programma, ufficiali e proposti. */
export function officialTemplates(): CertificateTemplate[] {
  cache ??= loadOfficialTemplates();
  return cache;
}

/**
 * I modelli di un pacchetto regionale (D288, D347), in `modelli/regions/<chiave>/`, con le stesse
 * regole dei nazionali; nessuno ha la chiave di un modello nazionale. Vuoto se il pacchetto non ne ha.
 */
export function loadRegionalTemplates(
  region: string,
  dir = OFFICIAL_TEMPLATES_DIR,
): CertificateTemplate[] {
  const here = join(dir, 'regions', region);
  if (!existsSync(here)) return [];
  const national = new Set(loadOfficialTemplates(dir).map((t) => t.key));
  const templates = loadOfficialTemplates(here);
  for (const t of templates)
    if (national.has(t.key))
      throw new Error(
        `Modello ${t.key}.json del pacchetto ${region}: la chiave è di un modello nazionale`,
      );
  return templates;
}

const regional = new Map<string, CertificateTemplate[]>();

/**
 * I modelli del programma per uno studio: i nazionali e quelli del pacchetto della sua regione
 * (D347). Gli studi delle altre regioni non vedono i modelli di un pacchetto.
 */
export function templatesForRegion(region: string | null): CertificateTemplate[] {
  if (!region) return officialTemplates();
  if (!regional.has(region)) regional.set(region, loadRegionalTemplates(region));
  return [...officialTemplates(), ...regional.get(region)!];
}
