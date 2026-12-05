import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { regionalDataDir, type RegionalPackage } from '@mmg/regions';
import { z } from 'zod';
import { INFLUENZA_SEASON } from './influenza';

/**
 * Governo clinico che misura e non decide (D293, D360, D361): gli indicatori sono dati, con la
 * definizione, la fonte, chi l'ha scritta e la versione. Il programma conta sui pazienti
 * dell'archivio e mostra solo numeri: nessun elenco di pazienti da richiamare. Le definizioni
 * nazionali stanno qui (`data/governo-clinico/`); quelle della regione e dell'ASL nel pacchetto
 * regionale (`packages/regions/<chiave>/data/governo-clinico/`). Una definizione che aspetta un
 * valore dalla Regione o dall'ASL ha `calcolo` vuoto e dice che cosa manca (`da_completare`).
 */
export const GOVERNANCE_DIR = join(import.meta.dirname, '..', 'data', 'governo-clinico');

/** Un codice ICD-9-CM o l'inizio di un codice: «250», «733.0». */
const ICD9_PREFIX = z.string().regex(/^(?:[0-9]{3}|V[0-9]{2}|E[0-9]{3})(?:\.[0-9]{1,2})?$/);

/** Su quali assistiti in carico si conta: età al giorno del calcolo, sesso, un problema aperto. */
const populationSchema = z
  .object({
    eta_min: z.number().int().min(0).max(120).optional(),
    eta_max: z.number().int().min(0).max(120).optional(),
    sesso: z.enum(['F', 'M']).optional(),
    problema_icd9: z.array(ICD9_PREFIX).min(1).optional(),
  })
  .strict()
  .refine((p) => p.eta_min === undefined || p.eta_max === undefined || p.eta_min <= p.eta_max, {
    message: 'eta_min oltre eta_max',
  });

/** Chi si conta fra quelli: che cosa deve esserci nella cartella. */
const criterionSchema = z.discriminatedUnion('tipo', [
  /** Una vaccinazione antinfluenzale della stagione del giorno del calcolo (D354). */
  z.object({ tipo: z.literal('vaccinazione_stagione') }).strict(),
  /** Un parametro misurato negli ultimi mesi, fino al giorno del calcolo. */
  z
    .object({
      tipo: z.literal('misura'),
      misure: z.array(z.string().regex(/^[a-z_]+$/)).min(1),
      mesi: z.number().int().min(1).max(120),
    })
    .strict(),
  /** L'abitudine al fumo scritta con il valore codificato, sì o no (D284). */
  z.object({ tipo: z.literal('fumo') }).strict(),
  /** Un problema aperto al giorno del calcolo con uno dei codici. */
  z.object({ tipo: z.literal('problema_icd9'), codici: z.array(ICD9_PREFIX).min(1) }).strict(),
]);

const computationSchema = z.discriminatedUnion('tipo', [
  /** Quanti fra gli assistiti in carico della popolazione hanno il criterio. */
  z
    .object({ tipo: z.literal('quota'), popolazione: populationSchema, criterio: criterionSchema })
    .strict(),
  /**
   * Fra i vaccinati della stagione nell'elenco dell'archivio, quelli dell'età per cui l'accordo
   * della regione vuole la categoria, e quanti l'hanno (D354).
   */
  z.object({ tipo: z.literal('categoria_vaccinati') }).strict(),
]);

/** Una soglia o un obiettivo della fonte: la riga tratteggiata sulla barra. */
const thresholdSchema = z
  .object({
    valore: z.number().min(0).max(100),
    etichetta: z.string().min(1),
    /**
     * Che cosa dice lo stato quando il valore è sotto questa soglia (solo la prima) o la raggiunge;
     * «{mancanti}» diventa quanti mancano alla quota piena.
     */
    sotto: z.string().min(1).optional(),
    /** Avviso o errore: un errore è un obbligo della fonte che non è rispettato. */
    sotto_tipo: z.enum(['warn', 'err']).default('warn'),
    raggiunta: z.string().min(1).optional(),
  })
  .strict();

/** Una fascia della fonte, con il compenso: fino a un valore compreso. */
const bandSchema = z
  .object({
    fino_a: z.number().min(0).max(100),
    testo: z.string().min(1),
    compenso: z.string().min(1).nullable(),
  })
  .strict();

const indicatorSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    area: z.string().regex(/^[a-z0-9-]+$/),
    titolo: z.string().min(1),
    /** I codici accanto al titolo, se aiutano a capire («250»). */
    codici: z.string().min(1).optional(),
    tipo: z.enum(['processo', 'risultato', 'conteggio', 'qualita', 'rendicontazione']),
    che_cosa_misura: z.string().min(1),
    chi_si_conta: z.string().min(1),
    su_quali_assistiti: z.string().min(1),
    periodo: z.string().min(1),
    fonte: z.string().min(1),
    autore: z.string().min(1),
    calcolo: computationSchema.nullable(),
    da_completare: z.string().min(1).nullable(),
    /** «prevalenza» si scrive con un decimale, su una scala più corta. */
    formato: z.enum(['percentuale', 'prevalenza']).default('percentuale'),
    scala: z.number().positive().max(100).default(100),
    /** Vale solo per una stagione antinfluenzale: le soglie sono della sua circolare. */
    stagione: INFLUENZA_SEASON.optional(),
    soglie: z.array(thresholdSchema).default([]),
    fasce: z.array(bandSchema).default([]),
    /** Si confronta con la mediana dei medici dell'AFT che condividono i conteggi. */
    confronto_aft: z.boolean().default(true),
    /** Una riga in più sotto l'indicatore, per esempio la maggiorazione dell'AFT. */
    nota: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((i, ctx) => {
    if ((i.calcolo === null) === (i.da_completare === null))
      ctx.addIssue({
        code: 'custom',
        message: `${i.id}: o il calcolo o che cosa manca («da_completare»), non tutti e due`,
      });
    const ups = [...i.soglie.map((s) => s.valore), ...i.fasce.map((f) => f.fino_a)];
    if (ups.some((v) => v > i.scala))
      ctx.addIssue({ code: 'custom', message: `${i.id}: soglia oltre la scala` });
    for (const list of [i.soglie.map((s) => s.valore), i.fasce.map((f) => f.fino_a)])
      if (list.some((v, k) => k > 0 && v <= list[k - 1]!))
        ctx.addIssue({ code: 'custom', message: `${i.id}: soglie e fasce in ordine crescente` });
  });

const areaSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    /** «{anno}» e «{stagione}» si sostituiscono con l'anno e la stagione del giorno del calcolo. */
    titolo: z.string().min(1),
    fonte: z.string().min(1),
    nota: z.string().min(1).nullable(),
    ordine: z.number().int(),
  })
  .strict();

const fileSchema = z
  .object({
    versione: z.string().regex(/^\d{4}-\d{2}-\d{2}\.\d+$/),
    atto: z.string().min(1),
    scritto_da: z.string().min(1),
    scritto_il: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    controllato_da: z.string().min(1).nullable(),
    nota: z.string().min(1),
    aree: z.array(areaSchema).default([]),
    /** Le fonti e le note che la regione aggiunge alle aree nazionali. */
    aggiunte_aree: z
      .array(
        z
          .object({
            area: z.string().regex(/^[a-z0-9-]+$/),
            fonte: z.string().min(1).optional(),
            nota: z.string().min(1).optional(),
          })
          .strict(),
      )
      .default([]),
    indicatori: z.array(indicatorSchema),
  })
  .strict();

export type GovernanceFile = z.input<typeof fileSchema>;
export type GovernanceArea = z.infer<typeof areaSchema>;
export type GovernanceIndicator = z.infer<typeof indicatorSchema>;
export type GovernancePopulation = z.infer<typeof populationSchema>;
export type GovernanceCriterion = z.infer<typeof criterionSchema>;
export type GovernanceComputation = z.infer<typeof computationSchema>;
export type GovernanceThreshold = z.infer<typeof thresholdSchema>;
export type GovernanceBand = z.infer<typeof bandSchema>;

/** Le definizioni dello studio: le nazionali con quelle della sua regione, nell'ordine delle aree. */
export interface GovernanceCatalog {
  /** Le versioni dei file, nazionale e regionale, separate da « + ». */
  versione: string;
  aree: GovernanceArea[];
  indicatori: GovernanceIndicator[];
}

function readFiles(dir: string | null): z.infer<typeof fileSchema>[] {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const parsed = fileSchema.safeParse(JSON.parse(readFileSync(join(dir, f), 'utf8')));
      if (!parsed.success)
        throw new Error(
          `Governo clinico, ${f}: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
        );
      return parsed.data;
    });
}

/**
 * Unisce i file: un'area o un indicatore con lo stesso codice in due file è un errore, come un
 * indicatore in un'area che non c'è. L'ordine è quello delle aree, poi quello dei file.
 */
export function mergeGovernance(files: readonly GovernanceFile[]): GovernanceCatalog {
  const parsed = files.map((f) => fileSchema.parse(f));
  const aree: GovernanceArea[] = [];
  // Le aree si copiano: le aggiunte della regione non cambiano i file letti.
  const indicatori: GovernanceIndicator[] = [];
  for (const f of parsed) {
    for (const a of f.aree) {
      if (aree.some((x) => x.id === a.id))
        throw new Error(`Governo clinico: area «${a.id}» ripetuta`);
      aree.push({ ...a });
    }
    for (const i of f.indicatori) {
      if (indicatori.some((x) => x.id === i.id))
        throw new Error(`Governo clinico: indicatore «${i.id}» ripetuto`);
      indicatori.push(i);
    }
  }
  for (const f of parsed)
    for (const x of f.aggiunte_aree) {
      const a = aree.find((y) => y.id === x.area);
      if (!a) throw new Error(`Governo clinico: aggiunta a un'area che non c'è («${x.area}»)`);
      if (x.fonte) a.fonte = `${a.fonte}; ${x.fonte}`;
      if (x.nota) a.nota = a.nota ? `${a.nota} ${x.nota}` : x.nota;
    }
  for (const i of indicatori)
    if (!aree.some((a) => a.id === i.area))
      throw new Error(
        `Governo clinico: l'indicatore «${i.id}» è in un'area che non c'è («${i.area}»)`,
      );
  aree.sort((a, b) => a.ordine - b.ordine);
  const order = new Map(aree.map((a, k) => [a.id, k]));
  indicatori.sort((a, b) => order.get(a.area)! - order.get(b.area)!);
  return { versione: parsed.map((f) => f.versione).join(' + '), aree, indicatori };
}

/** Il catalogo dello studio: i file nazionali e quelli del pacchetto della sua regione, se li ha. */
export function loadGovernanceCatalog(
  pkg: RegionalPackage | null,
  nationalDir: string = GOVERNANCE_DIR,
): GovernanceCatalog {
  const regional = pkg ? readFiles(regionalDataDir('governo-clinico', pkg)) : [];
  return mergeGovernance([...readFiles(nationalDir), ...regional]);
}

/** Gli indicatori che valgono il giorno del calcolo: quelli di un'altra stagione no. */
export function governanceIndicatorsFor(
  catalog: GovernanceCatalog,
  season: string,
): GovernanceIndicator[] {
  return catalog.indicatori.filter((i) => !i.stagione || i.stagione === season);
}

/** Il titolo dell'area con l'anno e la stagione del giorno del calcolo. */
export function governanceAreaTitle(area: GovernanceArea, year: number, season: string): string {
  return area.titolo.replaceAll('{anno}', String(year)).replaceAll('{stagione}', season);
}

export type GovernanceStatusKind = 'ok' | 'info' | 'warn' | 'err';

export interface GovernanceStatus {
  tipo: GovernanceStatusKind;
  testo: string;
}

/**
 * Lo stato di un valore rispetto alle soglie e alle fasce della fonte: sotto la prima soglia,
 * l'avviso che la definizione scrive; dalla soglia più alta raggiunta, il suo testo; con le fasce,
 * la fascia e il compenso. Senza soglie né fasce, nessuno stato: il programma non giudica.
 */
export function governanceStatus(
  indicator: Pick<GovernanceIndicator, 'soglie' | 'fasce'>,
  value: number,
  missing = 0,
): GovernanceStatus | null {
  if (indicator.fasce.length) {
    const band = indicator.fasce.find((f) => value <= f.fino_a) ?? indicator.fasce.at(-1)!;
    return {
      tipo: 'info',
      testo: band.compenso ? `${band.testo}: ${band.compenso}.` : `${band.testo}.`,
    };
  }
  const reached = indicator.soglie.filter((s) => value >= s.valore);
  if (!reached.length) {
    const first = indicator.soglie[0];
    return first?.sotto
      ? { tipo: first.sotto_tipo, testo: first.sotto.replaceAll('{mancanti}', String(missing)) }
      : null;
  }
  const top = reached.at(-1)!;
  return top.raggiunta ? { tipo: 'ok', testo: top.raggiunta } : null;
}
