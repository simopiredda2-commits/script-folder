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
 *
 * Le popolazioni e gli esami che più indicatori usano si scrivono una volta nel file, con un nome,
 * e gli indicatori li richiamano. Un indicatore può dare punti quando il valore raggiunge la soglia
 * della fonte; l'area li somma, con le fasce della fonte, i periodi e la dichiarazione (D365).
 */
export const GOVERNANCE_DIR = join(import.meta.dirname, '..', 'data', 'governo-clinico');

/** Un codice ICD-9-CM o l'inizio di un codice: «250», «733.0». */
const ICD9_PREFIX = z.string().regex(/^(?:[0-9]{3}|V[0-9]{2}|E[0-9]{3})(?:\.[0-9]{1,2})?$/);
/** Il nome di una popolazione o di un esame del file: «gid», «colesterolo_ldl». */
const KEY = z.string().regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/);
/** Un codice LOINC: il numero e la cifra di controllo. */
const LOINC = z.string().regex(/^[0-9]{1,7}-[0-9]$/);
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const MONTHS = z.number().int().min(1).max(120);

/**
 * Su quali assistiti in carico si conta: età al giorno del calcolo, sesso, un problema aperto,
 * anche un secondo problema, nessuno dei problemi esclusi, una rete di patologia in corso.
 */
const populationSchema = z
  .object({
    eta_min: z.number().int().min(0).max(120).optional(),
    eta_max: z.number().int().min(0).max(120).optional(),
    sesso: z.enum(['F', 'M']).optional(),
    problema_icd9: z.array(ICD9_PREFIX).min(1).optional(),
    /** Anche un problema aperto con uno di questi codici: per esempio l'ipertensione. */
    anche_problema_icd9: z.array(ICD9_PREFIX).min(1).optional(),
    /** Nessun problema aperto con questi codici: per esempio il diabete in gravidanza. */
    escludi_problema_icd9: z.array(ICD9_PREFIX).min(1).optional(),
    /**
     * Una rete di patologia in corso quel giorno, con uno di questi nomi: così si scrive finché la
     * regione non dà i codici (D309). Maiuscole, accenti e punteggiatura non contano.
     */
    rete_di_patologia: z
      .object({ nomi: z.array(z.string().trim().min(1)).min(1) })
      .strict()
      .optional(),
  })
  .strict()
  .refine((p) => p.eta_min === undefined || p.eta_max === undefined || p.eta_min <= p.eta_max, {
    message: 'eta_min oltre eta_max',
  });

/** Una popolazione scritta lì o il nome di una popolazione del file. */
const populationRef = z.union([KEY, populationSchema]);

/** Un esame del file: il nome e i codici LOINC del dizionario del Ministero che lo dicono (D310). */
const examSchema = z.object({ nome: z.string().min(1), loinc: z.array(LOINC).min(1) }).strict();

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
  /** Essere in una popolazione: per esempio nella gestione integrata, fra tutti gli assistiti. */
  z.object({ tipo: z.literal('popolazione'), popolazione: populationRef }).strict(),
  /** Esami con un risultato negli ultimi mesi: tutti quelli di almeno uno dei gruppi. */
  z
    .object({
      tipo: z.literal('esami'),
      mesi: MONTHS,
      uno_fra: z.array(z.array(KEY).min(1)).min(1),
    })
    .strict(),
  /**
   * L'ultimo risultato dell'esame negli ultimi mesi, fino a un valore compreso: la soglia vale per
   * i codici LOINC e l'unità della regola; un risultato con altri codici o in altre unità, o che
   * non è un numero, non conta.
   */
  z
    .object({
      tipo: z.literal('ultimo_esame'),
      esame: KEY,
      mesi: MONTHS,
      fino_a: z
        .array(
          z
            .object({ loinc: z.array(LOINC).min(1), unita: z.string().min(1), valore: z.number() })
            .strict(),
        )
        .min(1),
    })
    .strict(),
  /** L'ultimo valore di ogni misura negli ultimi mesi, fino a un valore compreso: tutte. */
  z
    .object({
      tipo: z.literal('ultime_misure'),
      mesi: MONTHS,
      fino_a: z
        .array(z.object({ misura: z.string().regex(/^[a-z_]+$/), valore: z.number() }).strict())
        .min(1),
    })
    .strict(),
]);

const computationSchema = z.discriminatedUnion('tipo', [
  /** Quanti fra gli assistiti in carico della popolazione hanno il criterio. */
  z
    .object({ tipo: z.literal('quota'), popolazione: populationRef, criterio: criterionSchema })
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
    /** I punti dell'indicatore quando il valore raggiunge la soglia, che è fra le `soglie`. */
    punteggio: z
      .object({ punti: z.number().int().positive(), soglia: z.number().min(0).max(100) })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((i, ctx) => {
    if (i.punteggio && !i.soglie.some((s) => s.valore === i.punteggio!.soglia))
      ctx.addIssue({ code: 'custom', message: `${i.id}: la soglia dei punti va fra le soglie` });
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

/**
 * Un periodo della fonte, con il nome del gruppo di medici che vi fa la media; senza la fine, si
 * ripete ogni anno dal giorno di inizio. `media_aft`: il gruppo è l'AFT del programma, e la media
 * dei medici che condividono i conteggi si mostra.
 */
const periodSchema = z
  .object({
    dal: DAY,
    al: DAY.nullable(),
    gruppo: z.string().min(1),
    media_aft: z.boolean(),
    fonte: z.string().min(1),
  })
  .strict();

/** Il punteggio dell'area: la somma dei punti dei suoi indicatori, con le fasce della fonte. */
const scoreSchema = z
  .object({
    massimo: z.number().int().positive(),
    fasce: z
      .array(
        z
          .object({
            da: z.number().int().min(0),
            a: z.number().int().min(0),
            /** Gli importi della fonte, come stampati: del medico e del gruppo. */
            individuali: z.string().min(1).nullable(),
            gruppo: z.string().min(1).nullable(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

/** La dichiarazione del punteggio di ogni periodo, entro un giorno dell'anno della sua fine. */
const MONTH_DAY = /^(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$/;

const declarationSchema = z
  .object({
    /** Il giorno (MM-GG) entro cui si dichiara, nell'anno in cui il periodo finisce. */
    giorno: z.string().regex(MONTH_DAY),
    /** Il giorno (MM-GG) dei dati da dichiarare, in quell'anno, se la fonte lo dice; se no la fine. */
    dati_al: z.string().regex(MONTH_DAY).optional(),
    titolo: z.string().min(1),
    fonte: z.string().min(1),
  })
  .strict();

/** Il codice di un campo della scheda per paziente: «hba1c», «arruolato_il». */
const FIELD_ID = z.string().regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/);
const sheetCommon = {
  id: FIELD_ID,
  /** Il nome nella pagina. */
  titolo: z.string().min(1),
  /** Il nome della colonna nell'atto, o del campo nel portale, come scritto. */
  colonna: z.string().min(1),
  nota: z.string().min(1).nullable().default(null),
};
/** Quanto è lungo, al più, un campo scritto a mano. */
const LENGTH = z.number().int().min(1).max(1000);
/**
 * I campi del paziente: la testata della scheda del portale o gli esami, ognuno con la sua data
 * (D416). Le unità del portale sono quelle che il portale vuole: un valore con un'altra unità, o
 * senza, si segnala prima dell'invio, e il medico decide; il programma non converte (D411).
 */
const fieldCommon = {
  ...sheetCommon,
  sezione: z.enum(['paziente', 'esami']).default('esami'),
  /** Vuoto non manca: i campi del portale che l'atto non chiede (D416). */
  facoltativo: z.boolean().default(false),
};
const PORTAL_UNITS = z.array(z.string().min(1)).min(1).optional();
/**
 * Un campo della scheda per paziente (D410, D416) e da dove il programma prende il valore: il più
 * recente scritto in cartella nel periodo, come scritto, con la data. Il programma non lo giudica
 * (regola 3): un valore che manca si segna, e basta.
 */
const sheetFieldSchema = z.discriminatedUnion('tipo', [
  /** Il giorno d'ingresso nella rete di patologia della popolazione della scheda. */
  z.object({ tipo: z.literal('ingresso_rete'), ...fieldCommon }).strict(),
  /** L'esordio scritto nel problema aperto della popolazione della scheda: il più vecchio. */
  z.object({ tipo: z.literal('inizio_problema'), ...fieldCommon }).strict(),
  /** L'ultimo risultato dell'esame del file nel periodo, con l'unità. */
  z
    .object({ tipo: z.literal('esame'), ...fieldCommon, esame: KEY, unita_portale: PORTAL_UNITS })
    .strict(),
  /** Le ultime misure nel periodo, scritte insieme: la pressione, sistolica e diastolica. */
  z
    .object({
      tipo: z.literal('misure'),
      ...fieldCommon,
      misure: z.array(z.string().min(1)).min(1).max(3),
      unita_portale: PORTAL_UNITS,
    })
    .strict(),
  /** L'ultimo fumo registrato fino al giorno del conteggio: «Sì» o «No»; «non noto» manca. */
  z.object({ tipo: z.literal('fumo'), ...fieldCommon }).strict(),
  /** Le terapie in corso il giorno del conteggio, con dose e frequenza. */
  z.object({ tipo: z.literal('terapia_in_corso'), ...fieldCommon }).strict(),
  /** I problemi aperti il giorno del conteggio. */
  z.object({ tipo: z.literal('problemi_aperti'), ...fieldCommon }).strict(),
  /**
   * Scritto a mano nella pagina, per paziente: resta per gli invii dopo. Un testo, una data, sì o
   * no, una delle scelte; gli esami scritti a mano hanno anche la data (D416).
   */
  z
    .object({
      tipo: z.literal('a_mano'),
      ...fieldCommon,
      formato: z.enum(['testo', 'data', 'si_no', 'scelta']).default('testo'),
      lunghezza: LENGTH.optional(),
      scelte: z.array(z.string().min(1)).min(2).optional(),
      con_data: z.boolean().default(false),
    })
    .strict(),
]);
/** Un campo della testata della scheda, una volta per invio. */
const sheetHeaderSchema = z.discriminatedUnion('tipo', [
  /** Scritto a mano nella pagina: si ripropone quello dell'ultimo invio. */
  z.object({ tipo: z.literal('a_mano'), ...sheetCommon, lunghezza: LENGTH }).strict(),
  /** Il nome del titolare dell'archivio. */
  z.object({ tipo: z.literal('medico'), ...sheetCommon }).strict(),
  /** Gli assistiti in carico all'archivio il giorno del conteggio. */
  z.object({ tipo: z.literal('assistiti'), ...sheetCommon }).strict(),
]);
/**
 * La scheda per paziente dell'area (D410): chi ci entra, i campi e il giorno entro cui si manda.
 * L'invio lo fa l'integrazione del pacchetto della regione, con le credenziali del progetto.
 */
const sheetSchema = z
  .object({
    titolo: z.string().min(1),
    fonte: z.string().min(1),
    nota: z.string().min(1).nullable(),
    /** Chi entra nella scheda: una popolazione del file, il giorno del conteggio. */
    popolazione: populationRef,
    /** Il giorno (MM-GG) entro cui si manda, nell'anno in cui il periodo finisce. */
    entro_il: z.string().regex(MONTH_DAY),
    testata: z.array(sheetHeaderSchema).default([]),
    campi: z.array(sheetFieldSchema).min(1),
  })
  .strict()
  .superRefine((sh, ctx) => {
    const ids = [...sh.testata, ...sh.campi].map((c) => c.id);
    const twice = ids.find((id, k) => ids.indexOf(id) !== k);
    if (twice) ctx.addIssue({ code: 'custom', message: `campo «${twice}» ripetuto nella scheda` });
    for (const c of sh.campi) {
      if (c.tipo !== 'a_mano') continue;
      const issue = (message: string) =>
        ctx.addIssue({ code: 'custom', message: `campo «${c.id}»: ${message}` });
      if ((c.formato === 'testo') !== (c.lunghezza !== undefined))
        issue('la lunghezza va data ai testi, e solo a loro');
      if ((c.formato === 'scelta') !== (c.scelte !== undefined))
        issue('le scelte vanno date ai campi a scelta, e solo a loro');
      if (c.formato === 'data' && c.con_data) issue('una data non ha un’altra data');
    }
  });
const areaSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    /** «{anno}» e «{stagione}» si sostituiscono con l'anno e la stagione del giorno del calcolo. */
    titolo: z.string().min(1),
    fonte: z.string().min(1),
    nota: z.string().min(1).nullable(),
    ordine: z.number().int(),
    periodi: z.array(periodSchema).default([]),
    punteggio: scoreSchema.optional(),
    dichiarazione: declarationSchema.optional(),
    scheda: sheetSchema.optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({ code: 'custom', message: `${a.id}: ${message}` });
    a.periodi.forEach((p, k) => {
      if (p.al !== null && p.al < p.dal) issue('un periodo finisce prima di cominciare');
      const before = a.periodi[k - 1];
      if (before && (before.al === null || before.al >= p.dal))
        issue('i periodi vanno in ordine, senza sovrapporsi; solo l’ultimo può non finire');
    });
    const bands = a.punteggio?.fasce ?? [];
    bands.forEach((f, k) => {
      if (f.da > f.a || f.a > a.punteggio!.massimo || (k > 0 && f.da <= bands[k - 1]!.a))
        issue('le fasce del punteggio vanno in ordine, dentro il massimo');
    });
    if (a.dichiarazione && !a.periodi.length) issue('la dichiarazione vuole i periodi');
    if (a.scheda && !a.periodi.length) issue('la scheda vuole i periodi');
  });

const fileSchema = z
  .object({
    versione: z.string().regex(/^\d{4}-\d{2}-\d{2}\.\d+$/),
    atto: z.string().min(1),
    scritto_da: z.string().min(1),
    scritto_il: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    controllato_da: z.string().min(1).nullable(),
    nota: z.string().min(1),
    /** Le popolazioni che gli indicatori del file richiamano per nome. */
    popolazioni: z.record(KEY, populationSchema).default({}),
    /** Gli esami che gli indicatori del file richiamano per nome. */
    esami: z.record(KEY, examSchema).default({}),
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
type RawArea = z.infer<typeof areaSchema>;
type RawSheet = z.infer<typeof sheetSchema>;
type RawSheetField = z.infer<typeof sheetFieldSchema>;
export type GovernanceSheetHeader = z.infer<typeof sheetHeaderSchema>;
export type GovernancePopulation = z.infer<typeof populationSchema>;
export type GovernanceThreshold = z.infer<typeof thresholdSchema>;
export type GovernanceBand = z.infer<typeof bandSchema>;
type RawFile = z.infer<typeof fileSchema>;
type RawCriterion = z.infer<typeof criterionSchema>;
type RawIndicator = z.infer<typeof indicatorSchema>;

/** Un esame del file, con il suo nome. */
export interface GovernanceExam {
  chiave: string;
  nome: string;
  loinc: string[];
}

/** Il criterio con le popolazioni e gli esami del file al posto dei loro nomi. */
export type GovernanceCriterion =
  | Exclude<RawCriterion, { tipo: 'popolazione' | 'esami' | 'ultimo_esame' }>
  | { tipo: 'popolazione'; popolazione: GovernancePopulation }
  | { tipo: 'esami'; mesi: number; uno_fra: GovernanceExam[][] }
  | (Omit<Extract<RawCriterion, { tipo: 'ultimo_esame' }>, 'esame'> & { esame: GovernanceExam });

export type GovernanceComputation =
  | { tipo: 'quota'; popolazione: GovernancePopulation; criterio: GovernanceCriterion }
  | { tipo: 'categoria_vaccinati' };

export type GovernanceIndicator = Omit<RawIndicator, 'calcolo'> & {
  calcolo: GovernanceComputation | null;
};

/** Un campo della scheda per paziente con l'esame del file al posto del suo nome. */
export type GovernanceSheetField =
  | Exclude<RawSheetField, { tipo: 'esame' }>
  | (Omit<Extract<RawSheetField, { tipo: 'esame' }>, 'esame'> & { esame: GovernanceExam });
/** La scheda per paziente con la popolazione e gli esami del file al posto dei loro nomi (D410). */
export type GovernanceSheet = Omit<RawSheet, 'popolazione' | 'campi'> & {
  popolazione: GovernancePopulation;
  campi: GovernanceSheetField[];
};
export type GovernanceArea = Omit<RawArea, 'scheda'> & { scheda?: GovernanceSheet };
/** Le definizioni dello studio: le nazionali con quelle della sua regione, nell'ordine delle aree. */
export interface GovernanceCatalog {
  /** Le versioni dei file, nazionale e regionale, separate da « + ». */
  versione: string;
  aree: GovernanceArea[];
  indicatori: GovernanceIndicator[];
}

/** Le popolazioni e gli esami del file dai loro nomi; un nome che non c'è è un errore. */
function resolvers(f: RawFile) {
  const population = (ref: string | GovernancePopulation, id: string): GovernancePopulation => {
    if (typeof ref !== 'string') return ref;
    const p = f.popolazioni[ref];
    if (!p) throw new Error(`Governo clinico, ${id}: la popolazione «${ref}» non è nel file`);
    return p;
  };
  const exam = (key: string, id: string): GovernanceExam => {
    const e = f.esami[key];
    if (!e) throw new Error(`Governo clinico, ${id}: l'esame «${key}» non è nel file`);
    return { chiave: key, ...e };
  };
  return { population, exam };
}

/** La scheda dell'area con la popolazione e gli esami del file al posto dei loro nomi. */
function resolveSheet(f: RawFile, areaId: string, sheet: RawSheet): GovernanceSheet {
  const { population, exam } = resolvers(f);
  const popolazione = population(sheet.popolazione, areaId);
  if (sheet.campi.some((c) => c.tipo === 'inizio_problema') && !popolazione.problema_icd9)
    throw new Error(
      `Governo clinico, ${areaId}: l'inizio del problema vuole i problemi della popolazione`,
    );
  return {
    ...sheet,
    popolazione,
    campi: sheet.campi.map((c) =>
      c.tipo === 'esame' ? { ...c, esame: exam(c.esame, `${areaId}, ${c.id}`) } : c,
    ),
  };
}

/** Mette le popolazioni e gli esami del file al posto dei loro nomi; un nome che non c'è è un errore. */
function resolveIndicators(f: RawFile): GovernanceIndicator[] {
  const { population, exam } = resolvers(f);
  const criterion = (c: RawCriterion, id: string): GovernanceCriterion => {
    switch (c.tipo) {
      case 'popolazione':
        return { tipo: 'popolazione', popolazione: population(c.popolazione, id) };
      case 'esami':
        return {
          tipo: 'esami',
          mesi: c.mesi,
          uno_fra: c.uno_fra.map((g) => g.map((k) => exam(k, id))),
        };
      case 'ultimo_esame': {
        const e = exam(c.esame, id);
        const other = c.fino_a.flatMap((r) => r.loinc).filter((code) => !e.loinc.includes(code));
        if (other.length)
          throw new Error(
            `Governo clinico, ${id}: codici LOINC che l'esame «${e.chiave}» non ha: ${other.join(', ')}`,
          );
        return { ...c, esame: e };
      }
      default:
        return c;
    }
  };
  return f.indicatori.map((i) => ({
    ...i,
    calcolo:
      i.calcolo?.tipo === 'quota'
        ? {
            tipo: 'quota',
            popolazione: population(i.calcolo.popolazione, i.id),
            criterio: criterion(i.calcolo.criterio, i.id),
          }
        : i.calcolo,
  }));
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
    for (const { scheda, ...a } of f.aree) {
      if (aree.some((x) => x.id === a.id))
        throw new Error(`Governo clinico: area «${a.id}» ripetuta`);
      aree.push({ ...a, ...(scheda ? { scheda: resolveSheet(f, a.id, scheda) } : {}) });
    }
    for (const i of resolveIndicators(f)) {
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
  // I punti: solo nelle aree con il punteggio, e la loro somma è il massimo della fonte.
  for (const a of aree) {
    const scored = indicatori.filter((i) => i.area === a.id && i.punteggio);
    if (!a.punteggio) {
      if (scored.length)
        throw new Error(
          `Governo clinico: «${scored[0]!.id}» dà punti in un'area senza punteggio («${a.id}»)`,
        );
      continue;
    }
    const sum = scored.reduce((s, i) => s + i.punteggio!.punti, 0);
    if (sum !== a.punteggio.massimo)
      throw new Error(
        `Governo clinico: i punti dell'area «${a.id}» fanno ${sum}, non ${a.punteggio.massimo}`,
      );
  }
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

/** Un valore raggiunge la soglia: con un margine per gli arrotondamenti delle percentuali. */
const reaches = (value: number, threshold: number) => value + 1e-9 >= threshold;

/** I punti di un indicatore con il punteggio: tutti dalla soglia in su, nessuno sotto o senza valore. */
export function governancePoints(
  indicator: Pick<GovernanceIndicator, 'punteggio'>,
  value: number | null,
): number | null {
  const p = indicator.punteggio;
  if (!p) return null;
  return value !== null && reaches(value, p.soglia) ? p.punti : 0;
}

/**
 * Lo stato di un valore rispetto alle soglie e alle fasce della fonte: con i punti, se la soglia dei
 * punti è raggiunta; sotto la prima soglia, l'avviso che la definizione scrive; dalla soglia più
 * alta raggiunta, il suo testo; con le fasce, la fascia e il compenso. Senza soglie né fasce,
 * nessuno stato: il programma non giudica.
 */
export function governanceStatus(
  indicator: Pick<GovernanceIndicator, 'soglie' | 'fasce' | 'punteggio'>,
  value: number,
  missing = 0,
): GovernanceStatus | null {
  const score = indicator.punteggio;
  if (score) {
    const label = indicator.soglie.find((s) => s.valore === score.soglia)!.etichetta;
    const points = score.punti === 1 ? 'punto' : 'punti';
    return reaches(value, score.soglia)
      ? { tipo: 'ok', testo: `Soglia ${label} raggiunta: ${score.punti} ${points}.` }
      : { tipo: 'warn', testo: `Sotto la soglia ${label}: 0 ${points} su ${score.punti}.` };
  }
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

/** Un periodo dell'area con le date del giorno del calcolo (D365). */
export interface GovernancePeriod {
  dal: string;
  al: string;
  gruppo: string;
  media_aft: boolean;
  fonte: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const addYears = (day: string, years: number) => {
  const y = Number(day.slice(0, 4)) + years;
  const md = day.slice(5);
  // Il 29 febbraio di un anno che non l'ha diventa il 28.
  return md === '02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))
    ? `${y}-02-28`
    : `${y}-${md}`;
};
/** Il giorno dopo. */
function dayAfter(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
/** Il giorno prima. */
export function dayBefore(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Il periodo dell'area che contiene il giorno; quello senza fine si ripete ogni anno. */
export function governancePeriod(
  area: Pick<GovernanceArea, 'periodi'>,
  day: string,
): GovernancePeriod | null {
  for (const p of area.periodi) {
    if (day < p.dal) continue;
    if (p.al !== null) {
      if (day <= p.al) return { ...p, al: p.al };
      continue;
    }
    let k = Number(day.slice(0, 4)) - Number(p.dal.slice(0, 4));
    if (addYears(p.dal, k) > day) k--;
    const dal = addYears(p.dal, k);
    return { ...p, dal, al: dayBefore(addYears(dal, 1)) };
  }
  return null;
}

const MONTH_NAMES = [
  'gennaio',
  'febbraio',
  'marzo',
  'aprile',
  'maggio',
  'giugno',
  'luglio',
  'agosto',
  'settembre',
  'ottobre',
  'novembre',
  'dicembre',
];
/** «1° agosto 2026», «31 luglio 2027». */
export function italianDate(day: string): string {
  const d = Number(day.slice(8, 10));
  return `${d === 1 ? '1°' : d} ${MONTH_NAMES[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
}
/** «dal 1° agosto 2026 al 31 luglio 2027». */
export const governancePeriodLabel = (p: Pick<GovernancePeriod, 'dal' | 'al'>) =>
  `dal ${italianDate(p.dal)} al ${italianDate(p.al)}`;

/**
 * La dichiarazione del punteggio da fare per prima dal giorno dato: quella del periodo appena
 * finito, finché il suo giorno non è passato, altrimenti quella del periodo in corso.
 */
export function governanceDeclaration(
  area: Pick<GovernanceArea, 'periodi' | 'dichiarazione'>,
  day: string,
): { periodo: GovernancePeriod; entroIl: string; datiAl: string } | null {
  const d = area.dichiarazione;
  const current = d ? governancePeriod(area, day) : null;
  if (!d || !current) return null;
  const due = (p: GovernancePeriod) => `${p.al.slice(0, 4)}-${d.giorno}`;
  const previous = governancePeriod(area, dayBefore(current.dal));
  const periodo = previous && day <= due(previous) ? previous : current;
  return {
    periodo,
    entroIl: due(periodo),
    datiAl: d.dati_al ? `${periodo.al.slice(0, 4)}-${d.dati_al}` : periodo.al,
  };
}

/**
 * Il periodo della scheda per paziente dell'area (D410): l'anno che finisce il giorno entro cui si
 * manda (per la gestione integrata del diabete dal 1° agosto al 31 luglio, anche quando il periodo
 * dei punteggi è di due anni), quello in corso il giorno dato o quello prima. Il gruppo è quello
 * del periodo dell'area in cui l'anno comincia; il giorno del conteggio è la fine dell'anno, o il
 * giorno dato se l'anno non è finito. Fuori dai periodi dell'area la scheda non c'è.
 */
export function governanceSheetPeriod(
  area: Pick<GovernanceArea, 'periodi' | 'scheda'>,
  day: string,
  which: 'corrente' | 'precedente' = 'corrente',
): { periodo: GovernancePeriod; entroIl: string; al: string } | null {
  const sheet = area.scheda;
  if (!sheet) return null;
  const y = Number(day.slice(0, 4));
  // Con addYears il 29 febbraio di un anno che non l'ha diventa il 28.
  let end = addYears(`${y}-${sheet.entro_il}`, 0);
  if (end < day) end = addYears(end, 1);
  if (which === 'precedente') end = addYears(end, -1);
  const dal = dayAfter(addYears(end, -1));
  const lap = governancePeriod(area, dal);
  if (!lap) return null;
  return { periodo: { ...lap, dal, al: end }, entroIl: end, al: end < day ? end : day };
}

/**
 * La fascia della fonte in cui cade un punteggio, se c'è: l'ultima da cui il punteggio parte. Una
 * media fra due fasce (599,5) resta in quella sotto: la successiva comincia da 600.
 */
export function governanceScoreBand(
  area: Pick<GovernanceArea, 'punteggio'>,
  total: number,
): { da: number; a: number } | null {
  const score = area.punteggio;
  const band = score ? [...score.fasce].reverse().find((f) => total >= f.da) : undefined;
  return band && total <= score!.massimo ? { da: band.da, a: band.a } : null;
}

/** Lo stato del punteggio dell'area: la fascia della fonte, o nessuna fascia. */
export function governanceScoreStatus(
  area: Pick<GovernanceArea, 'punteggio'>,
  total: number,
): GovernanceStatus | null {
  const bands = area.punteggio?.fasce;
  if (!bands) return null;
  const band = governanceScoreBand(area, total);
  return band
    ? { tipo: 'info', testo: `Fascia da ${band.da} a ${band.a} punti.` }
    : { tipo: 'warn', testo: `Nessuna fascia: la prima comincia da ${bands[0]!.da} punti.` };
}
