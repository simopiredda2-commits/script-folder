import {
  type DisabilityDocumentationEntry,
  INAIL_ITALY,
  type InailMunicipality,
  type WorkInjuryTables,
} from '@mmg/domain';
import {
  type DatasetKind,
  diagnosisByCode,
  type DiagnosisHit,
  type DiagnosisIndex,
  exemptionFamily,
  icd10imByCode,
  icd9Equivalents,
  type Icd10imHit,
  type Icd10imIndex,
  type Icd9Equivalent,
  indexDiagnoses,
  proposeDiagnoses,
  type DiagnosisProposal,
  indexIcd10im,
  indexInfectiousDiseases,
  indexOccupationalDiseases,
  indexTranscoding,
  indexServices,
  KINDS,
  loadServiceSearchData,
  type MappingSet,
  infectiousDiseaseByPremalCode,
  type InfectiousDiseaseIndex,
  type InfectiousDiseaseRow,
  type OccupationalDiseaseIndex,
  type OccupationalDiseaseList,
  type OccupationalDiseaseRow,
  occupationalDiseasesByCode,
  packContainers,
  packUnits,
  SERVICE_SEARCH_DATA,
  searchDiagnoses,
  searchIcd10im,
  searchInfectiousDiseases,
  searchOccupationalDiseases,
  scopeKey,
  searchServices,
  type ServiceIndex,
  type TranscodingIndex,
} from '@mmg/reference';
import {
  shortageText,
  type DrugFacts,
  type ExemptionServiceEntry,
  type ServiceCatalogEntry,
  type ServiceNoteFacts,
} from '@mmg/rules';
import { and, desc, eq, gte, ilike, inArray, isNotNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/client';
import type { Tx } from '../db/tx';
import {
  refDiagnosis,
  refDiagnosisAbbreviation,
  refDiagnosisAlphabetic,
  refDiagnosisIcd10im,
  refIcd10imTranscoding,
  refDpcDrug,
  refDrug,
  refDrugClass,
  refDrugRegistry,
  refDrugShortage,
  refDrugTransparency,
  refAdditionalService,
  refSupply,
  refExemption,
  refExemptionService,
  refDisabilityDocumentation,
  refInfectiousDisease,
  refInailAsl,
  refInailMunicipality,
  refInailNation,
  refInailPostalCode,
  refMunicipality,
  refLeaList,
  refOccupationalDisease,
  refService,
  refServiceNote,
  referenceDataset,
  referenceUpdateRun,
} from '../db/schema';
import { type DrugProposals, rankProposals, writtenDrug } from './drug-proposal';
import type { SeriesStatus } from './update';

/** Versione di una banca dati, come la vedono le schermate (A6). */
export interface DatasetVersion {
  kind: DatasetKind;
  kindLabel: string;
  series: string;
  title: string;
  validFrom: string;
  validFromBasis: string;
  downloadedAt: string | null;
  importedAt: string;
  rows: number;
  act: string | null;
  origin: string;
  /** Oltre quanti giorni la versione è più vecchia del previsto; null = nessuna soglia d'età. */
  staleAfterDays: number | null;
  /**
   * Vero se più vecchia del previsto (A6, D156): la sua fonte non è stata controllata nell'ultimo
   * aggiornamento, l'aggiornamento di stanotte manca, una versione più nuova aspetta qualcuno, o è
   * oltre la soglia d'età. Null se non si sa nulla (nessun aggiornamento registrato e nessuna
   * soglia). Non blocca nulla: il controllo finale resta del SAC.
   */
  stale: boolean | null;
  /** Perché è più vecchia del previsto, in parole. */
  staleReasons: string[];
  /** Ultimo controllo riuscito della sua fonte, se si sa. */
  checkedAt: string | null;
}

/** Da dove la consultazione sa se le versioni sono aggiornate (D156). */
export interface Freshness {
  now: () => Date;
  /** Da quando dovrebbe esserci un aggiornamento nuovo; null senza aggiornamento automatico. */
  expectedSince: (at: Date) => Date | null;
}

const dayIt = (d: Date | string) =>
  new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome' }).format(new Date(d));

/**
 * Il collegamento dell'anagrafica a un documento della Banca Dati Farmaci dell'AIFA (D391), solo se
 * è del farmaco di quell'AIC: nel collegamento il codice del farmaco sono le prime sei cifre
 * dell'AIC, senza gli zeri davanti. La forma intera la controlla l'importazione.
 */
export function aifaDocumentLink(link: string | null, aic: string): string | null {
  // Solo in https su aifa.gov.it, come le schede dei registri (D206).
  if (!link || safeAifaUrl(link) !== link) return null;
  const m = /\/farmaci\/([0-9]+)\/stampati\?ts=(?:RCP|FI)$/.exec(link);
  return m && /^[0-9]{9}$/.test(aic) && Number(m[1]) === Number(aic.slice(0, 6)) ? link : null;
}

export interface DrugInfo {
  aic: string;
  name: string | null;
  pack: string | null;
  activeIngredient: string | null;
  atc: string | null;
  form: string | null;
  supplyRegime: string | null;
  /** Ditta titolare dell'AIC: per i generici, il fornitore (D151). */
  holder: string | null;
  drugClass: string | null;
  price: string | null;
  equivalenceGroup: string | null;
  aifaNote: string | null;
  dpc: boolean;
  planRequired: boolean | null;
  /**
   * Lista di trasparenza AIFA (D202): prezzo di riferimento del SSN e differenza fra il prezzo al
   * pubblico e quello di riferimento, che paga l'assistito se non accetta l'equivalente.
   */
  referencePrice: string | null;
  priceDifference: string | null;
  /** Annotazione della lista di trasparenza, in parole (non è la nota AIFA numerata). */
  transparencyRemark: string | null;
  /** Carenza secondo l'elenco AIFA in vigore (D202); null se il farmaco non c'è. */
  shortage: DrugShortage | null;
  /**
   * Stato amministrativo della confezione nell'anagrafica AIFA in vigore («Autorizzata»,
   * «Sospesa»; D205); null se l'anagrafica non lo dice.
   */
  adminState: string | null;
  /**
   * Scheda tecnica (RCP) e foglio illustrativo (FI) nella Banca Dati Farmaci dell'AIFA (D391): i
   * collegamenti dell'anagrafica in vigore, che il medico apre sul sito dell'AIFA. Il programma non
   * scarica i documenti e non legge il loro testo. Null se l'anagrafica non ha il collegamento.
   */
  documents: { rcp: string | null; fi: string | null };
  /**
   * Registri di monitoraggio e piani terapeutici AIFA attivi per lo stesso ATC (D206): il file non
   * ha l'AIC. Vuoto se l'elenco non è importato o non ne ha.
   */
  registries: DrugRegistry[];
  /** I fatti che le regole guardano; i campi senza una fonte restano assenti (= non noti). */
  facts: DrugFacts;
}

/** Una carenza come la dice l'elenco AIFA dei farmaci carenti (D202). */
export interface DrugShortage {
  since: string | null;
  expectedEnd: string | null;
  equivalentAvailable: boolean | null;
  reason: string | null;
  /** «Suggerimenti/Indicazioni AIFA» dell'elenco. */
  aifaAdvice: string | null;
  /** «Nota AIFA» dell'elenco: un testo in parole, non il numero di una nota AIFA. */
  aifaNote: string | null;
  /** La carenza in parole alla data della consultazione, come nella R21. */
  text: string;
}

/** Un registro o un piano terapeutico AIFA, come lo dice l'elenco dei registri attivi (D206). */
export interface DrugRegistry {
  name: string;
  activeIngredient: string | null;
  atc: string | null;
  /** «Tipologia di Monitoraggio» dell'elenco: Registro, Piano Terapeutico, Registro semplificato… */
  type: string | null;
  state: string | null;
  condition: string | null;
  /** «Indicazione rimborsata», con le parole dell'elenco. */
  indication: string | null;
  since: string | null;
  /** La scheda sul sito di AIFA; null se l'indirizzo dell'elenco non è in https su aifa.gov.it. */
  sheetUrl: string | null;
}

/**
 * L'indirizzo di una scheda AIFA, solo se è in https su aifa.gov.it o un suo sottodominio: un
 * collegamento in una pagina del programma non porta altrove, anche se un file importato lo
 * dicesse (D206). Gli spazi e gli a capo intorno si tolgono; il resto resta com'è.
 */
export function safeAifaUrl(raw: string | null | undefined): string | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && (host === 'aifa.gov.it' || host.endsWith('.aifa.gov.it'))
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** Una terapia come la guarda A7: il farmaco e i fatti che la scheda ha registrato (D205). */
export interface TherapyFacts {
  id: string;
  drugAic: string | null;
  drugClass: string | null;
  aifaNote: string | null;
  activeIngredient: string | null;
  atc: string | null;
  /** La scheda ha un piano terapeutico collegato. */
  hasPlan: boolean;
}

/** Una variazione AIFA su un farmaco in terapia (A7, D205). */
export interface AifaChange {
  kind: 'sospesa' | 'anagrafica' | 'classe' | 'nota' | 'piano';
  /** La data della versione che la mostra. */
  since: string;
  /** In parole, con la fonte e la versione. */
  text: string;
}

type ShortageRow = typeof refDrugShortage.$inferSelect;

/** La riga dell'elenco come carenza, con il testo alla data. */
function toShortage(row: ShortageRow, date: string): DrugShortage {
  const facts = {
    since: row.startOn,
    expectedEnd: row.expectedEndOn,
    equivalentAvailable: row.equivalentAvailable,
    reason: row.reason,
  };
  return {
    ...facts,
    aifaAdvice: row.aifaAdvice,
    aifaNote: row.aifaNote,
    text: shortageText(facts, date),
  };
}

/** Quanti farmaci mostra al più una ricerca: oltre, si precisa la ricerca (audit, D259). */
export const SEARCH_LIMIT = 30;
/** Quanti farmaci con lo stesso nome si confrontano per la proposta di un farmaco scritto (D387). */
const PROPOSAL_POOL = 80;

/**
 * Quanto un farmaco risponde alla ricerca (audit, D259): prima AIC e ATC; poi le confezioni con il
 * solo principio attivo cercato (un generico, o un marchio come LIPITOR per l'atorvastatina); poi i
 * nomi che cominciano con il testo; poi il resto, con le associazioni (A/B) in fondo. Così i primi
 * trenta non sono le associazioni che vengono prima in ordine alfabetico.
 */
export function drugRank(
  d: { aic: string; atc?: string | null; name: string | null; activeIngredient: string | null },
  q: string,
): number {
  const text = q.trim().toLowerCase();
  const ingredient = (d.activeIngredient ?? '').trim().toLowerCase();
  const single = !/[/+,]/.test(ingredient);
  if (d.aic.startsWith(text) || (d.atc ?? '').toLowerCase().startsWith(text)) return 0;
  if (single && ingredient.startsWith(text)) return 1;
  if ((d.name ?? '').toLowerCase().startsWith(text)) return 2;
  return single ? 3 : 4;
}

/** Sinonimi e sigle dei materiali (D153), letti una volta. */
const SERVICE_SEARCH = loadServiceSearchData(SERVICE_SEARCH_DATA);

interface ServiceRow {
  regionalCode: string;
  nationalCode: string | null;
  description: string;
  branch: string | null;
  fee: string | null;
  notes: string | null;
  cycle: boolean | null;
  sessions: number | null;
}

/** Codici del nomenclatore confrontati senza punti né spazi, come in R10 (D154). */
const compactNational = (code: string) => code.replace(/[\s.]/g, '').toUpperCase();

/** Note del nomenclatore per versione dell'elenco (D276): come gli indici, non cambiano più. */
const NOTE_INDEXES = new Map<string, Map<string, ServiceNoteFacts>>();
const MAX_NOTE_INDEXES = 4;

/**
 * Indici della ricerca delle prestazioni, per versione del catalogo. Una versione importata non
 * cambia più (A2): l'indice non va mai rifatto, e una versione nuova ha il suo.
 */
const SERVICE_INDEXES = new Map<string, ServiceIndex<ServiceRow>>();
const MAX_SERVICE_INDEXES = 8;

/** Indici delle diagnosi ICD-9-CM, per versione del catalogo, come quelli delle prestazioni. */
const DIAGNOSIS_INDEXES = new Map<string, DiagnosisIndex>();
const MAX_DIAGNOSIS_INDEXES = 4;
/** Quante diagnosi mostra al più una ricerca: oltre, si precisa la domanda. */
const DIAGNOSIS_SEARCH_LIMIT = 50;

/**
 * Indici ICD-10-IM e della transcodifica (D311), per versione e per tratto di validità: dentro un
 * tratto valgono sempre le stesse righe, e l'indice non va rifatto a ogni data.
 */
const ICD10IM_INDEXES = new Map<string, Icd10imIndex>();
const TRANSCODING_INDEXES = new Map<string, TranscodingIndex>();
const MAX_ICD10IM_INDEXES = 4;
/** Gli allegati del DPCM LEA che il programma mostra (D350); «10» comprende 10A, 10B e 10C. */
export const LEA_LIST_ANNEXES = ['4A', '9', '10'] as const;
export type LeaListAnnex = (typeof LEA_LIST_ANNEXES)[number];
/** Una voce di un allegato del DPCM LEA, come stampata (D350). */
export interface LeaListEntry {
  annex: string;
  section: string;
  subsection: string | null;
  group: string | null;
  entryType: string;
  marker: string | null;
  code: string | null;
  description: string;
  condition: string | null;
  note: string | null;
}
/** Indici dell'elenco delle malattie dell'art. 139 (D320), per versione. */
const OCCUPATIONAL_INDEXES = new Map<string, OccupationalDiseaseIndex>();
const MAX_OCCUPATIONAL_INDEXES = 2;
/** Quante malattie dell'elenco mostra al più una ricerca: oltre, si precisa la domanda. */
export const OCCUPATIONAL_SEARCH_LIMIT = 50;
/** Indici dell'elenco delle malattie infettive dell'allegato A del DM PREMAL (D426), per versione. */
const INFECTIOUS_INDEXES = new Map<string, InfectiousDiseaseIndex>();
const MAX_INFECTIOUS_INDEXES = 2;
/** L'elenco ha 80 righe: una ricerca senza parole le mostra tutte. */
export const INFECTIOUS_SEARCH_LIMIT = 100;

/** La documentazione da allegare del DM 94/2025 (D427), per versione: 45 voci. */
const DISABILITY_DOCUMENTATION = new Map<string, DisabilityDocumentationEntry[]>();
const MAX_DISABILITY_DOCUMENTATION = 2;

/** I giorni in cui cambiano le righe valide, per versione: gli inizi e i giorni dopo le fini. */
const VALIDITY_BOUNDS = new Map<string, string[]>();

/** Il giorno dopo AAAA-MM-GG. */
const nextDay = (iso: string) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Tiene al più `max` voci in una cache: la più vecchia esce per prima. */
function remember<T>(cache: Map<string, T>, key: string, value: T, max: number): T {
  if (cache.size >= max) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
  return value;
}
const MS_PER_DAY = 86_400_000;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

/** Testo da cercare, senza i caratteri jolly di LIKE. */
function likeText(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const lower = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/**
 * Il regime di fornitura AIFA dice «Ricetta Ministeriale a Ricalco»: stupefacente della sezione A
 * della tabella dei medicinali (R23, D272).
 */
export const ministerialPad = (supplyRegime: string | null | undefined) =>
  /ricetta ministeriale a ricalco/.test(lower(supplyRegime));

/** Ordine degli equivalenti: prima il prezzo; a parità, nome e AIC, lo stesso a ogni ricerca. */
/**
 * La carenza che vale alla data, fra quelle dell'elenco per lo stesso AIC (tre AIC compaiono due
 * volte nell'elenco del 17/11/2026): quella cominciata più di recente; se nessuna è cominciata,
 * la prima prevista (D202).
 */
export function shortageAt<T extends { startOn: string | null }>(
  rows: readonly T[],
  date: string,
): T | null {
  const started = rows
    .filter((r) => r.startOn === null || r.startOn <= date)
    .sort((a, b) => (b.startOn ?? '').localeCompare(a.startOn ?? ''));
  if (started.length) return started[0]!;
  return [...rows].sort((a, b) => (a.startOn ?? '').localeCompare(b.startOn ?? ''))[0] ?? null;
}

export function compareEquivalents(
  a: Pick<DrugInfo, 'aic' | 'name' | 'price'>,
  b: Pick<DrugInfo, 'aic' | 'name' | 'price'>,
): number {
  return (
    (a.price ?? '').localeCompare(b.price ?? '', 'it', { numeric: true }) ||
    lower(a.name).localeCompare(lower(b.name)) ||
    a.aic.localeCompare(b.aic)
  );
}

/**
 * Banche dati alla data: per ogni serie vale la versione con la data di inizio più recente non
 * successiva alla data chiesta; a parità di data, l'ultima importata (A5).
 */
/** Una voce del catalogo delle prestazioni aggiuntive (PPIP) in vigore a una data (D212). */
export interface AdditionalServiceItem {
  code: string;
  section: string;
  description: string;
  /** Soggetta ad autorizzazione (sezione B dell'allegato 6): servono gli estremi. */
  authorization: boolean;
  /** Compenso in euro, se l'atto lo dice. */
  compensation: number | null;
  notes: string | null;
  datasetId: string;
  series: string;
  /** L'atto da cui viene la voce, come lo dice la trascrizione. */
  act: string | null;
  validFrom: string;
}

/**
 * Dove si guarda una banca dati che può valere solo in una regione o in un'ASL (D232): la regione
 * dello studio e l'ASL del titolare dell'archivio. Senza, valgono solo le serie di tutta Italia.
 */
export interface ReferenceScope {
  region?: string | null;
  asl?: string | null;
}

/** La versione vale dove la si guarda: nessun ambito, oppure la stessa regione e la stessa ASL. */
function inScope(
  d: { scopeRegion: string | null; scopeAsl: string | null },
  scope: ReferenceScope,
) {
  if (d.scopeRegion && scopeKey(d.scopeRegion) !== scopeKey(scope.region)) return false;
  if (d.scopeAsl && scopeKey(d.scopeAsl) !== scopeKey(scope.asl)) return false;
  return true;
}

const specificity = (d: { scopeRegion: string | null; scopeAsl: string | null }) =>
  d.scopeAsl ? 2 : d.scopeRegion ? 1 : 0;

/**
 * Per lo stesso codice in due serie: vale l'atto più recente; con la stessa data quello più
 * vicino (ASL, poi regione, poi Italia); poi l'ultimo importato. Mai l'ordine delle righe (D232).
 */
function wins(
  d: {
    validFrom: string;
    scopeRegion: string | null;
    scopeAsl: string | null;
    importedAt: Date;
    id: string;
  },
  prev: {
    validFrom: string;
    scopeRegion: string | null;
    scopeAsl: string | null;
    importedAt: Date;
    id: string;
  },
) {
  if (d.validFrom !== prev.validFrom) return d.validFrom > prev.validFrom;
  if (specificity(d) !== specificity(prev)) return specificity(d) > specificity(prev);
  if (d.importedAt.getTime() !== prev.importedAt.getTime())
    return d.importedAt.getTime() > prev.importedAt.getTime();
  return d.id > prev.id;
}

/** Una voce del nomenclatore dei presidi del DPCM LEA (D218). */
export interface SupplyCatalogItem {
  /** Un presidio con il suo codice, o una malattia rara che dà diritto ai presidi dell'allegato. */
  entryType: 'presidio' | 'malattia_rara';
  code: string;
  description: string;
  group: string;
  /** Allegato del DPCM: «2» o «3». */
  annex: string;
  /** La quantità stampata nell'allegato e l'intestazione della sua colonna, se ci sono (D237). */
  quantity: string | null;
  quantityHeading: string | null;
  series: string;
  act: string | null;
  validFrom: string;
}

/** Sezioni del nomenclatore prima (A, B), poi gli accordi che aggiungono voci; i numeri in ordine. */
const sectionRank = (section: string) => (section === 'A' ? 0 : section === 'B' ? 1 : 2);
export const compareAdditionalServices = (a: AdditionalServiceItem, b: AdditionalServiceItem) =>
  sectionRank(a.section) - sectionRank(b.section) ||
  a.code.localeCompare(b.code, 'it', { numeric: true });

export class ReferenceData {
  constructor(
    /** Anche una transazione aperta, per leggere dentro di essa (D364). */
    private readonly db: Database | Tx,
    private readonly mappings?: MappingSet,
    private readonly freshness?: Freshness,
  ) {}

  /** Stato delle serie dopo l'ultimo aggiornamento finito, e se quello di stanotte manca. */
  private async updateState() {
    const [last] = await this.db
      .select({
        startedAt: referenceUpdateRun.startedAt,
        seriesStatus: referenceUpdateRun.seriesStatus,
      })
      .from(referenceUpdateRun)
      .where(isNotNull(referenceUpdateRun.finishedAt))
      .orderBy(desc(referenceUpdateRun.startedAt))
      .limit(1);
    const [started] = await this.db
      .select({ startedAt: referenceUpdateRun.startedAt })
      .from(referenceUpdateRun)
      .orderBy(desc(referenceUpdateRun.startedAt))
      .limit(1);
    const series = new Map(
      ((last?.seriesStatus as SeriesStatus[] | null) ?? []).map((x) => [x.series, x]),
    );
    const expected = this.freshness ? this.freshness.expectedSince(this.freshness.now()) : null;
    const late =
      expected && (!started || started.startedAt.getTime() < expected.getTime())
        ? `l’aggiornamento di ogni notte manca dal ${dayIt(expected)}`
        : null;
    return { series, last: last ?? null, late, scheduled: expected !== null };
  }

  async inEffect(kind: DatasetKind, date: string) {
    return this.db
      .selectDistinctOn([referenceDataset.series])
      .from(referenceDataset)
      .where(and(eq(referenceDataset.kind, kind), lte(referenceDataset.validFrom, date)))
      .orderBy(
        referenceDataset.series,
        desc(referenceDataset.validFrom),
        desc(referenceDataset.importedAt),
        desc(referenceDataset.id),
      );
  }

  private async ids(kind: DatasetKind, date: string): Promise<string[]> {
    return (await this.inEffect(kind, date)).map((d) => d.id);
  }

  private staleAfter(series: string, kind: DatasetKind): number | null {
    const m =
      this.mappings?.mappings.find((x) => x.id === series) ??
      this.mappings?.mappings.find((x) => x.origine === 'trascrizione' && x.tipo === kind);
    return m?.vecchiaDopoGiorni ?? null;
  }

  /** Le versioni in uso alla data, per tipo (A6). */
  async versions(
    date: string,
    kinds: readonly DatasetKind[] = Object.keys(KINDS) as DatasetKind[],
  ) {
    const out: DatasetVersion[] = [];
    const state = await this.updateState();
    for (const kind of kinds) {
      for (const d of await this.inEffect(kind, date)) {
        const staleAfterDays = this.staleAfter(d.series, kind);
        const reference = d.downloadedAt
          ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(d.downloadedAt)
          : d.validFrom;
        const status = state.series.get(d.series);
        // Una versione che sync non aggiorna (trascrizione senza PDF scaricato) non dipende dalla notte.
        const updatable = d.origin === 'sync' || !!d.source;
        const reasons: string[] = [...(status?.pending ?? [])];
        if (status?.checkFailed && state.last) {
          reasons.push(
            `l’aggiornamento del ${dayIt(state.last.startedAt)} non è riuscito a controllare la fonte`,
          );
        }
        if (state.late && updatable) reasons.push(state.late);
        const tooOld = staleAfterDays !== null && daysBetween(reference, date) > staleAfterDays;
        if (tooOld) reasons.push(`scaricata da più di ${staleAfterDays} giorni`);
        const known =
          status !== undefined || staleAfterDays !== null || (state.scheduled && updatable);
        out.push({
          kind,
          kindLabel: KINDS[kind].label,
          series: d.series,
          title: d.title,
          validFrom: d.validFrom,
          validFromBasis: d.validFromBasis,
          downloadedAt: d.downloadedAt?.toISOString() ?? null,
          importedAt: d.importedAt.toISOString(),
          rows: d.rows,
          act: d.act,
          origin: d.origin,
          staleAfterDays,
          stale: reasons.length > 0 ? true : known ? false : null,
          staleReasons: reasons,
          checkedAt: status?.checkedAt ?? null,
        });
      }
    }
    return out;
  }

  /** Farmaci per AIC alla data, con i fatti per le regole. */
  async drugs(aics: readonly string[], date: string): Promise<Map<string, DrugInfo>> {
    const out = new Map<string, DrugInfo>();
    const wanted = [...new Set(aics.filter(Boolean))];
    if (!wanted.length) return out;
    const [drugIds, classIds, dpcIds, transparencyIds, shortageIds] = await Promise.all([
      this.ids('farmaci', date),
      this.ids('farmaci_classe', date),
      this.ids('farmaci_dpc', date),
      this.ids('farmaci_trasparenza', date),
      this.ids('farmaci_carenti', date),
    ]);
    const drugs = drugIds.length
      ? await this.db
          .select()
          .from(refDrug)
          .where(and(inArray(refDrug.datasetId, drugIds), inArray(refDrug.aic, wanted)))
      : [];
    const classes = classIds.length
      ? await this.db
          .select()
          .from(refDrugClass)
          .where(and(inArray(refDrugClass.datasetId, classIds), inArray(refDrugClass.aic, wanted)))
      : [];
    const dpc = dpcIds.length
      ? await this.db.select().from(refDpcDrug).where(inArray(refDpcDrug.datasetId, dpcIds))
      : [];
    const transparency = transparencyIds.length
      ? await this.db
          .select()
          .from(refDrugTransparency)
          .where(
            and(
              inArray(refDrugTransparency.datasetId, transparencyIds),
              inArray(refDrugTransparency.aic, wanted),
            ),
          )
      : [];
    const shortages = shortageIds.length
      ? await this.db
          .select()
          .from(refDrugShortage)
          .where(
            and(
              inArray(refDrugShortage.datasetId, shortageIds),
              inArray(refDrugShortage.aic, wanted),
            ),
          )
      : [];
    for (const aic of wanted) {
      const d = drugs.filter((x) => x.aic === aic);
      const c = classes.filter((x) => x.aic === aic);
      const t = transparency.filter((x) => x.aic === aic);
      const s = shortages.filter((x) => x.aic === aic);
      if (!d.length && !c.length && !t.length && !s.length) continue;
      const shortage = shortageAt(s, date);
      const pick = <T>(values: (T | null)[]) =>
        values.find((v) => v !== null && v !== undefined) ?? null;
      const activeIngredient = pick([
        ...d.map((x) => x.activeIngredient),
        ...c.map((x) => x.activeIngredient),
        ...t.map((x) => x.activeIngredient),
        ...s.map((x) => x.activeIngredient),
      ]);
      const atc = pick([...d.map((x) => x.atc), ...t.map((x) => x.atc), ...s.map((x) => x.atc)]);
      const inDpc = dpc.find(
        (x) =>
          (atc !== null && x.atc !== null && x.atc === atc) ||
          (activeIngredient !== null && lower(x.activeIngredient) === lower(activeIngredient)),
      );
      const classA = c.find((x) => x.drugClass === 'A');
      const aifaNote = pick([...c.map((x) => x.aifaNote), inDpc?.aifaNote ?? null]);
      const facts: DrugFacts = {};
      // Classe A: a carico del SSN (classificazione AIFA). Le altre classi non dicono da sole
      // se il farmaco è prescrivibile dal medico di medicina generale: restano non note.
      if (classA) facts.reimbursableSsn = true;
      // La classe degli elenchi in vigore, o null se non hanno la confezione: la R8 lo dice senza
      // dedurne «non a carico» (D59, D261). Senza elenchi in vigore resta non nota.
      if (classIds.length) facts.listedClass = classA ? 'A' : pick(c.map((x) => x.drugClass));
      if (aifaNote) facts.aifaNote = aifaNote;
      // L'elenco DPC dice quando il piano serve; quando non c'è, non dice che non serve.
      if (inDpc?.planRequired === true) facts.requiresPlan = true;
      // L'elenco dei carenti dice che il farmaco è carente; quando non c'è, la R21 tace (D202).
      if (shortage) {
        facts.shortage = {
          since: shortage.startOn,
          expectedEnd: shortage.expectedEndOn,
          equivalentAvailable: shortage.equivalentAvailable,
          reason: shortage.reason,
        };
      }
      // L'anagrafica in vigore dice «Sospesa»: la R22 informa (D210). «Autorizzata», nessuno stato
      // o nessuna riga non sono una sospensione, come nelle variazioni sui farmaci in terapia.
      if (d.some((x) => lower(x.adminState) === 'sospesa')) facts.suspended = true;
      // Regime «prescrizione medica speciale con Ricetta Ministeriale a Ricalco»: stupefacente
      // della sezione A della tabella dei medicinali (R23, D272).
      if (d.some((x) => ministerialPad(x.supplyRegime))) facts.ministerialPad = true;
      // Unità per confezione dalla descrizione dell'anagrafica AIFA (D252): «- 28 COMPRESSE».
      // Solo compresse, capsule e bustine; il resto resta non noto.
      const units = packUnits(pick(d.map((x) => x.pack)));
      if (units) {
        facts.unitsPerPack = units.count;
        facts.packUnit = units.unit;
      }
      // Codice ATC, forma farmaceutica, regime di fornitura e contenitori della confezione, come li
      // scrive l'anagrafica AIFA (D401): R3, R8 e R23 li confrontano con gli elenchi delle regole.
      const form = pick(d.map((x) => x.form));
      const supplyRegime = pick(d.map((x) => x.supplyRegime));
      const containers = packContainers(pick(d.map((x) => x.pack)));
      if (atc) facts.atc = atc;
      if (form) facts.form = form;
      if (supplyRegime) facts.supplyRegime = supplyRegime;
      if (containers) facts.containersPerPack = containers;
      out.set(aic, {
        aic,
        name: pick([...d.map((x) => x.name), ...t.map((x) => x.name), ...s.map((x) => x.name)]),
        pack: pick([...d.map((x) => x.pack), ...t.map((x) => x.pack)]),
        activeIngredient,
        atc,
        form,
        supplyRegime,
        holder: pick([
          ...d.map((x) => x.holder),
          ...t.map((x) => x.holder),
          ...s.map((x) => x.holder),
        ]),
        drugClass: classA ? 'A' : pick(c.map((x) => x.drugClass)),
        // Il prezzo al pubblico della lista di trasparenza è il più recente (esce ogni mese, il 15):
        // vale prima di quello delle liste di classe (D202).
        price: pick([
          ...t.map((x) => x.publicPrice),
          ...(classA ? [classA] : c).map((x) => x.price),
        ]),
        equivalenceGroup: pick([
          ...c.map((x) => x.equivalenceGroup),
          ...t.map((x) => x.equivalenceGroup),
        ]),
        aifaNote,
        dpc: !!inDpc,
        planRequired: inDpc?.planRequired ?? null,
        referencePrice: pick(t.map((x) => x.referencePrice)),
        priceDifference: pick(t.map((x) => x.priceDifference)),
        transparencyRemark: pick(t.map((x) => x.remark)),
        shortage: shortage ? toShortage(shortage, date) : null,
        adminState: pick(d.map((x) => x.adminState)),
        documents: {
          rcp: aifaDocumentLink(pick(d.map((x) => x.rcpLink)), aic),
          fi: aifaDocumentLink(pick(d.map((x) => x.fiLink)), aic),
        },
        registries: [],
        facts,
      });
    }
    await this.attachRegistries(out, date);
    return out;
  }

  /**
   * I registri AIFA in vigore alla data, per ATC (D206). Il collegamento è per ATC e non per
   * principio attivo: l'ATC dell'elenco è un codice, il nome del principio attivo è scritto in
   * modi diversi nei file AIFA («Sacubitril e Valsartan», «VALSARTAN/SACUBITRIL»).
   */
  private async attachRegistries(drugs: Map<string, DrugInfo>, date: string) {
    const atcs = [
      ...new Set([...drugs.values()].map((d) => d.atc?.trim().toUpperCase()).filter(Boolean)),
    ] as string[];
    if (!atcs.length) return;
    const ids = await this.ids('registri_aifa', date);
    if (!ids.length) return;
    const rows = await this.db
      .select()
      .from(refDrugRegistry)
      .where(and(inArray(refDrugRegistry.datasetId, ids), inArray(refDrugRegistry.atc, atcs)))
      // I più recenti prima; a parità di data, per nome e patologia: lo stesso ordine ogni volta.
      .orderBy(
        sql`${refDrugRegistry.monitoringStart} desc nulls last`,
        refDrugRegistry.name,
        refDrugRegistry.condition,
        refDrugRegistry.id,
      );
    for (const info of drugs.values()) {
      const atc = info.atc?.trim().toUpperCase();
      info.registries = rows
        .filter((r) => r.atc === atc)
        .map((r) => ({
          name: r.name,
          activeIngredient: r.activeIngredient,
          atc: r.atc,
          type: r.monitoringType,
          state: r.monitoringState,
          condition: r.condition,
          indication: r.reimbursedIndication,
          since: r.monitoringStart,
          sheetUrl: safeAifaUrl(r.sheetUrl),
        }));
    }
  }

  /**
   * Le carenze alla data per gli AIC dati (D202), una per AIC come nella R21: per le terapie in
   * corso e per la pagina Oggi. Senza l'elenco importato, nessuna carenza.
   */
  async shortages(aics: readonly string[], date: string): Promise<Map<string, DrugShortage>> {
    const wanted = [...new Set(aics)];
    const out = new Map<string, DrugShortage>();
    if (!wanted.length) return out;
    const ids = await this.ids('farmaci_carenti', date);
    if (!ids.length) return out;
    const rows = await this.db
      .select()
      .from(refDrugShortage)
      .where(and(inArray(refDrugShortage.datasetId, ids), inArray(refDrugShortage.aic, wanted)));
    for (const aic of wanted) {
      const row = shortageAt(
        rows.filter((r) => r.aic === aic),
        date,
      );
      if (row) out.set(aic, toShortage(row, date));
    }
    return out;
  }

  /**
   * Scheda tecnica e foglio illustrativo nella Banca Dati Farmaci dell'AIFA (D391) per gli AIC, dalle
   * anagrafiche delle confezioni in vigore alla data: solo gli AIC con almeno un collegamento.
   */
  async documents(
    aics: readonly string[],
    date: string,
  ): Promise<Map<string, DrugInfo['documents']>> {
    const wanted = [...new Set(aics)];
    const out = new Map<string, DrugInfo['documents']>();
    if (!wanted.length) return out;
    const ids = await this.ids('farmaci', date);
    if (!ids.length) return out;
    const rows = await this.db
      .select({ aic: refDrug.aic, rcpLink: refDrug.rcpLink, fiLink: refDrug.fiLink })
      .from(refDrug)
      .where(and(inArray(refDrug.datasetId, ids), inArray(refDrug.aic, wanted)));
    for (const aic of wanted) {
      const mine = rows.filter((r) => r.aic === aic);
      const rcp = aifaDocumentLink(mine.find((r) => r.rcpLink)?.rcpLink ?? null, aic);
      const fi = aifaDocumentLink(mine.find((r) => r.fiLink)?.fiLink ?? null, aic);
      if (rcp || fi) out.set(aic, { rcp, fi });
    }
    return out;
  }

  /** Le versioni di un tipo superate alla data: in vigore prima, o importate prima nello stesso giorno. */
  private async superseded(kind: DatasetKind, date: string, current: readonly { id: string }[]) {
    const now = new Set(current.map((d) => d.id));
    const all = await this.db
      .select({
        id: referenceDataset.id,
        series: referenceDataset.series,
        validFrom: referenceDataset.validFrom,
      })
      .from(referenceDataset)
      .where(and(eq(referenceDataset.kind, kind), lte(referenceDataset.validFrom, date)));
    return all.filter((d) => !now.has(d.id));
  }

  /**
   * Le variazioni AIFA che toccano i farmaci in terapia alla data (A7, D205): la confezione sospesa
   * o uscita dall'anagrafica, la classe, la nota e il piano. Classe e nota si confrontano con quelle
   * che la scheda della terapia ha registrato dalla banca dati: c'è una variazione se i dati in
   * vigore dicono altro e quelli registrati si ritrovano in una versione superata (così non si
   * scambia per una variazione una scheda scritta a mano). Il piano: l'elenco DPC in vigore lo
   * chiede, la terapia non ne ha uno e una versione superata dell'elenco non lo chiedeva. Mai un
   * «no» per assenza (D59): una confezione che non c'è più è «uscita dall'anagrafica», non
   * «revocata». Senza le versioni che servono, nessuna variazione.
   */
  async aifaChanges(
    therapies: readonly TherapyFacts[],
    date: string,
  ): Promise<Map<string, AifaChange[]>> {
    const out = new Map<string, AifaChange[]>();
    const add = (id: string, change: AifaChange) => out.set(id, [...(out.get(id) ?? []), change]);
    const aics = [...new Set(therapies.map((t) => t.drugAic).filter((a): a is string => !!a))];
    if (!aics.length) return out;
    const [drugNow, classNow, dpcNow] = await Promise.all([
      this.inEffect('farmaci', date),
      this.inEffect('farmaci_classe', date),
      this.inEffect('farmaci_dpc', date),
    ]);
    const [drugOld, classOld, dpcOld] = await Promise.all([
      this.superseded('farmaci', date, drugNow),
      this.superseded('farmaci_classe', date, classNow),
      this.superseded('farmaci_dpc', date, dpcNow),
    ]);
    const validFrom = new Map(
      [...drugNow, ...drugOld, ...classNow, ...classOld, ...dpcNow, ...dpcOld].map((d) => [
        d.id,
        d.validFrom,
      ]),
    );
    const day = (datasetId: string) => dayIt(validFrom.get(datasetId)!);
    const latest = (ids: readonly string[]) =>
      ids.reduce((a, b) => (validFrom.get(b)! > validFrom.get(a)! ? b : a));

    // Le righe si leggono una volta e si indicizzano per AIC (o per ATC e principio attivo): con
    // migliaia di terapie e una versione nuova dell'anagrafica quasi ogni giorno, il calcolo
    // non cresce con il numero delle versioni superate (D209).
    const group = <T, K>(rows: readonly T[], key: (r: T) => K) => {
      const m = new Map<K, T[]>();
      for (const r of rows) {
        const k = key(r);
        const list = m.get(k);
        if (list) list.push(r);
        else m.set(k, [r]);
      }
      return m;
    };

    // Anagrafica delle confezioni: sospesa, o non più presente.
    const drugsNow = drugNow.length
      ? await this.db
          .select({
            aic: refDrug.aic,
            datasetId: refDrug.datasetId,
            adminState: refDrug.adminState,
          })
          .from(refDrug)
          .where(
            and(
              inArray(
                refDrug.datasetId,
                drugNow.map((d) => d.id),
              ),
              inArray(refDrug.aic, aics),
            ),
          )
      : [];
    const drugsNowBy = group(drugsNow, (r) => r.aic);
    const missing = drugNow.length ? aics.filter((a) => !drugsNowBy.has(a)) : [];
    // Per gli AIC che non ci sono più: l'ultima versione superata che li aveva, una riga per AIC.
    const lastSeen =
      missing.length && drugOld.length
        ? await this.db
            .select({
              aic: refDrug.aic,
              last: sql<string>`max(${referenceDataset.validFrom})::text`,
            })
            .from(refDrug)
            .innerJoin(referenceDataset, eq(referenceDataset.id, refDrug.datasetId))
            .where(
              and(
                inArray(
                  refDrug.datasetId,
                  drugOld.map((d) => d.id),
                ),
                inArray(refDrug.aic, missing),
              ),
            )
            .groupBy(refDrug.aic)
        : [];
    const lastSeenBy = new Map(lastSeen.map((r) => [r.aic, r.last]));

    // Classe: le righe in vigore per gli AIC in terapia; delle versioni superate, solo quali
    // classi e serie li avevano, una riga per AIC, classe e serie.
    const classesNow = classNow.length
      ? await this.db
          .select({ aic: refDrugClass.aic, drugClass: refDrugClass.drugClass })
          .from(refDrugClass)
          .where(
            and(
              inArray(
                refDrugClass.datasetId,
                classNow.map((d) => d.id),
              ),
              inArray(refDrugClass.aic, aics),
            ),
          )
      : [];
    const classesNowBy = group(classesNow, (r) => r.aic);
    const classesOld = classOld.length
      ? await this.db
          .selectDistinct({
            aic: refDrugClass.aic,
            drugClass: refDrugClass.drugClass,
            series: referenceDataset.series,
          })
          .from(refDrugClass)
          .innerJoin(referenceDataset, eq(referenceDataset.id, refDrugClass.datasetId))
          .where(
            and(
              inArray(
                refDrugClass.datasetId,
                classOld.map((d) => d.id),
              ),
              inArray(refDrugClass.aic, aics),
            ),
          )
      : [];
    const classesOldBy = group(classesOld, (r) => r.aic);

    // Elenco DPC: per principio attivo o ATC, come nei dati del farmaco. Le righe in vigore con il
    // loro ordine (vale la prima che corrisponde); delle versioni superate, le note per ATC e per
    // principio attivo, e per ogni versione dove chiedeva il piano.
    const dpcRows = (ids: string[]) =>
      ids.length
        ? this.db.select().from(refDpcDrug).where(inArray(refDpcDrug.datasetId, ids))
        : Promise.resolve([]);
    const dpcsNow = (await dpcRows(dpcNow.map((d) => d.id))).map((r, index) => ({ ...r, index }));
    const dpcsOld = await dpcRows(dpcOld.map((d) => d.id));
    const keysOf = (r: { activeIngredient: string | null; atc: string | null }) => [
      ...(r.atc !== null ? [`atc:${r.atc}`] : []),
      ...(r.activeIngredient !== null ? [`ing:${lower(r.activeIngredient)}`] : []),
    ];
    const dpcsNowBy = new Map<string, typeof dpcsNow>();
    for (const r of dpcsNow)
      for (const k of keysOf(r)) dpcsNowBy.set(k, [...(dpcsNowBy.get(k) ?? []), r]);
    const note = (v: string | null | undefined) => (v ?? '').trim() || null;
    const oldNotes = new Map<string, Set<string | null>>();
    const oldPlans = new Map<string, Set<string>>();
    for (const r of dpcsOld) {
      for (const k of keysOf(r)) {
        oldNotes.set(k, (oldNotes.get(k) ?? new Set()).add(note(r.aifaNote)));
        if (r.planRequired === true)
          oldPlans.set(r.datasetId, (oldPlans.get(r.datasetId) ?? new Set()).add(k));
      }
    }

    for (const t of therapies) {
      if (!t.drugAic) continue;
      const aic = t.drugAic;
      const mine = drugsNowBy.get(aic) ?? [];
      const suspended = mine.find((r) => lower(r.adminState) === 'sospesa');
      if (suspended) {
        add(t.id, {
          kind: 'sospesa',
          since: validFrom.get(suspended.datasetId)!,
          text: `confezione sospesa secondo l’anagrafica AIFA delle confezioni (versione del ${day(suspended.datasetId)})`,
        });
      } else if (!mine.length && drugNow.length) {
        const last = lastSeenBy.get(aic);
        if (last) {
          const now = latest(drugNow.map((d) => d.id));
          add(t.id, {
            kind: 'anagrafica',
            since: validFrom.get(now)!,
            text: `non è più nell’anagrafica AIFA delle confezioni (versione del ${day(now)}); c’era in quella del ${dayIt(last)}`,
          });
        }
      }

      const recorded = (t.drugClass ?? '').trim().toUpperCase();
      if (recorded === 'A' || recorded === 'H') {
        const now = classesNowBy.get(aic) ?? [];
        const before = (classesOldBy.get(aic) ?? []).filter((r) => r.drugClass === recorded);
        if (before.length && !now.some((r) => r.drugClass === recorded)) {
          // La versione in vigore della stessa serie, che non lo ha più in quella classe.
          const series = new Set(before.map((r) => r.series));
          const nowIds = classNow.filter((d) => series.has(d.series)).map((d) => d.id);
          const other = now.find((r) => r.drugClass !== recorded)?.drugClass ?? null;
          if (nowIds.length) {
            const v = latest(nowIds);
            add(t.id, {
              kind: 'classe',
              since: validFrom.get(v)!,
              text: other
                ? `negli elenchi AIFA è passato dalla classe ${recorded} alla classe ${other} (versione del ${day(v)}); nella terapia è segnato in classe ${recorded}`
                : `non è più nell’elenco AIFA dei farmaci di classe ${recorded} (versione del ${day(v)}); nella terapia è segnato in classe ${recorded}`,
            });
          }
        }
      }

      // Le chiavi della terapia nell'elenco DPC: l'ATC e il principio attivo che la scheda ha.
      const keys = keysOf(t);
      const firstNow = (ok: (r: (typeof dpcsNow)[number]) => boolean) =>
        keys
          .flatMap((k) => dpcsNowBy.get(k) ?? [])
          .filter(ok)
          .sort((a, b) => a.index - b.index)[0];
      const dpcNowRow = firstNow(() => true);
      const recordedNote = note(t.aifaNote);
      if (recordedNote && dpcNowRow && note(dpcNowRow.aifaNote) !== recordedNote) {
        const before = keys.some((k) => oldNotes.get(k)?.has(recordedNote));
        if (before) {
          const current = note(dpcNowRow.aifaNote);
          add(t.id, {
            kind: 'nota',
            since: validFrom.get(dpcNowRow.datasetId)!,
            text: current
              ? `nell’elenco DPC la nota AIFA è ora la ${current} (versione del ${day(dpcNowRow.datasetId)}); nella terapia è segnata la ${recordedNote}`
              : `nell’elenco DPC la nota AIFA non c’è più (versione del ${day(dpcNowRow.datasetId)}); nella terapia è segnata la ${recordedNote}`,
          });
        }
      }
      const planNow = firstNow((r) => r.planRequired === true);
      if (planNow && !t.hasPlan) {
        // Una versione superata dell'elenco che non lo chiedeva: con il farmaco senza piano, o senza
        // il farmaco.
        const before = dpcOld.some((d) => !keys.some((k) => oldPlans.get(d.id)?.has(k)));
        if (before) {
          add(t.id, {
            kind: 'piano',
            since: validFrom.get(planNow.datasetId)!,
            text: `l’elenco DPC chiede il piano terapeutico (versione del ${day(planNow.datasetId)}); la terapia non ha un piano collegato`,
          });
        }
      }
    }
    return out;
  }

  /** Ricerca per nome commerciale, principio attivo, AIC o ATC. */
  async searchDrugs(q: string, date: string, limit = SEARCH_LIMIT): Promise<DrugInfo[]> {
    const text = q.trim();
    if (!text) return [];
    const like = `%${likeText(text)}%`;
    const prefix = `${likeText(text)}%`;
    const [drugIds, classIds, transparencyIds] = await Promise.all([
      this.ids('farmaci', date),
      this.ids('farmaci_classe', date),
      this.ids('farmaci_trasparenza', date),
    ]);
    const aics = new Set<string>();
    if (drugIds.length) {
      const match: SQL = or(
        ilike(refDrug.aic, prefix),
        ilike(refDrug.atc, prefix),
        ilike(refDrug.name, like),
        ilike(refDrug.activeIngredient, like),
      )!;
      // Lo stesso ordine di drugRank, prima del taglio: le confezioni che rispondono meglio entrano
      // nei primi, non quelle che vengono prima nell'alfabeto (audit, D259).
      const single = sql`(${refDrug.activeIngredient} !~ '[/+,]')`;
      const rank = sql<number>`case
        when ${refDrug.aic} ilike ${prefix} or ${refDrug.atc} ilike ${prefix} then 0
        when ${single} and ${refDrug.activeIngredient} ilike ${prefix} then 1
        when ${refDrug.name} ilike ${prefix} then 2
        when ${single} then 3
        else 4 end`;
      // Senza DISTINCT: con l'ordine calcolato Postgres non lo accetta. Lo stesso AIC in due
      // versioni dell'anagrafica si conta una volta, qui.
      for (const r of await this.db
        .select({ aic: refDrug.aic })
        .from(refDrug)
        .where(and(inArray(refDrug.datasetId, drugIds), match))
        .orderBy(rank, refDrug.name, refDrug.aic)
        .limit(limit * drugIds.length)) {
        if (aics.size >= limit) break;
        aics.add(r.aic);
      }
    }
    if (classIds.length && aics.size < limit) {
      for (const r of await this.db
        .selectDistinct({ aic: refDrugClass.aic })
        .from(refDrugClass)
        .where(
          and(
            inArray(refDrugClass.datasetId, classIds),
            or(ilike(refDrugClass.aic, prefix), ilike(refDrugClass.activeIngredient, like)),
          ),
        )
        .orderBy(refDrugClass.aic)
        .limit(limit))
        aics.add(r.aic);
    }
    // La lista di trasparenza ha nome, AIC, ATC e principio attivo (D202).
    if (transparencyIds.length && aics.size < limit) {
      for (const r of await this.db
        .selectDistinct({ aic: refDrugTransparency.aic, name: refDrugTransparency.name })
        .from(refDrugTransparency)
        .where(
          and(
            inArray(refDrugTransparency.datasetId, transparencyIds),
            or(
              ilike(refDrugTransparency.aic, prefix),
              ilike(refDrugTransparency.atc, prefix),
              ilike(refDrugTransparency.name, like),
              ilike(refDrugTransparency.activeIngredient, like),
            ),
          ),
        )
        .orderBy(refDrugTransparency.name, refDrugTransparency.aic)
        .limit(limit))
        aics.add(r.aic);
    }
    const found = await this.drugs([...aics].slice(0, limit), date);
    return [...found.values()].sort(
      (a, b) =>
        drugRank(a, text) - drugRank(b, text) ||
        lower(a.name).localeCompare(lower(b.name)) ||
        a.aic.localeCompare(b.aic),
    );
  }

  /**
   * Il farmaco della lista dell'AIFA in vigore per un farmaco scritto senza codice AIC, per nome e
   * confezione (D379, punto 6; D387): la proposta e i farmaci vicini, che il medico conferma.
   */
  async proposeDrugs(written: string, date: string): Promise<DrugProposals> {
    const w = writtenDrug(written);
    if (!w.name) return { proposta: null, altre: [] };
    return rankProposals(w, await this.searchDrugs(w.name, date, PROPOSAL_POOL));
  }

  /**
   * Farmaci dello stesso gruppo di equivalenza (liste AIFA), escluso quello di partenza: dalle
   * liste di classe e dalla lista di trasparenza, che usano gli stessi codici di gruppo (D202).
   */
  async equivalents(aic: string, date: string): Promise<DrugInfo[]> {
    const own = (await this.drugs([aic], date)).get(aic);
    if (!own?.equivalenceGroup) return [];
    const [classIds, transparencyIds] = await Promise.all([
      this.ids('farmaci_classe', date),
      this.ids('farmaci_trasparenza', date),
    ]);
    const inClass = classIds.length
      ? await this.db
          .selectDistinct({ aic: refDrugClass.aic })
          .from(refDrugClass)
          .where(
            and(
              inArray(refDrugClass.datasetId, classIds),
              eq(refDrugClass.equivalenceGroup, own.equivalenceGroup),
            ),
          )
      : [];
    const inTransparency = transparencyIds.length
      ? await this.db
          .selectDistinct({ aic: refDrugTransparency.aic })
          .from(refDrugTransparency)
          .where(
            and(
              inArray(refDrugTransparency.datasetId, transparencyIds),
              eq(refDrugTransparency.equivalenceGroup, own.equivalenceGroup),
            ),
          )
      : [];
    const found = await this.drugs(
      [...new Set([...inClass, ...inTransparency].map((r) => r.aic))].filter((x) => x !== aic),
      date,
    );
    return [...found.values()].sort(compareEquivalents);
  }

  /**
   * Catalogo regionale per parole chiave (D153): parole in qualunque ordine, sinonimi, sigle dei
   * materiali per esteso, codice del catalogo o del nomenclatore. Le varianti dello stesso codice
   * del nomenclatore restano vicine.
   */
  async searchServices(q: string, date: string, limit = SEARCH_LIMIT) {
    const ids = await this.ids('prestazioni', date);
    if (!q.trim() || !ids.length) return [];
    const index = await this.serviceIndex(ids);
    const noteOf = await this.serviceNotes(date);
    return searchServices(index, q, limit).map((h) => ({
      ...h.item,
      /** Il materiale tra quadre, per esteso se la sigla è nota. */
      material: h.material,
      /** La nota del nomenclatore, se l'elenco delle note è in uso (D276). */
      note: (h.item.nationalCode && noteOf?.(h.item.nationalCode)) || null,
    }));
  }

  /**
   * Le note del nomenclatore in vigore alla data (DPCM LEA, allegati 4 e 4D; D276): la nota del
   * codice del nomenclatore, o null se il codice non ne ha; undefined se nessun elenco è in uso.
   */
  async serviceNotes(
    date: string,
  ): Promise<((nationalCode: string) => ServiceNoteFacts | null) | undefined> {
    const ids = await this.ids('note_prestazioni', date);
    if (!ids.length) return undefined;
    const key = [...ids].sort().join(',');
    let byCode = NOTE_INDEXES.get(key);
    if (!byCode) {
      const rows = await this.db
        .select({
          nationalCode: refServiceNote.nationalCode,
          note: refServiceNote.note,
          noteKind: refServiceNote.noteKind,
          noteText: refServiceNote.noteText,
        })
        .from(refServiceNote)
        .where(inArray(refServiceNote.datasetId, ids));
      byCode = new Map(
        rows.map((r) => [
          compactNational(r.nationalCode),
          {
            note: r.note,
            // L'importazione accetta solo questi due valori (packages/reference, D276).
            kind: r.noteKind === 'appropriatezza' ? 'appropriatezza' : 'condizione',
            text: r.noteText,
          },
        ]),
      );
      if (NOTE_INDEXES.size >= MAX_NOTE_INDEXES) {
        NOTE_INDEXES.delete(NOTE_INDEXES.keys().next().value!);
      }
      NOTE_INDEXES.set(key, byCode);
    }
    const index = byCode;
    return (code) => index.get(compactNational(code)) ?? null;
  }

  /**
   * Il catalogo delle prestazioni in uso alla data, per le regole e per la ricetta (D154): la voce
   * del codice del catalogo, o null se il codice non c'è; undefined se nessun catalogo è importato.
   */
  async serviceLookup(
    date: string,
  ): Promise<((code: string) => ServiceCatalogEntry | null) | undefined> {
    const ids = await this.ids('prestazioni', date);
    if (!ids.length) return undefined;
    const index = await this.serviceIndex(ids);
    // Lo stesso codice può stare in più branche, una riga per branca (D157): le branche si
    // raccolgono (R25); ciclo e sedute valgono se una riga li dice (D276).
    const byCode = new Map<string, ServiceCatalogEntry & { branches: string[] }>();
    for (const { item } of index.entries) {
      const key = item.regionalCode.trim().toUpperCase();
      const entry = byCode.get(key) ?? { nationalCode: null, branches: [], cycle: false };
      entry.nationalCode = item.nationalCode;
      entry.description ??= item.description;
      const branch = item.branch?.trim();
      if (branch && !entry.branches.includes(branch)) entry.branches.push(branch);
      if (item.cycle) entry.cycle = true;
      if (item.sessions !== null) entry.sessions = Math.max(entry.sessions ?? 0, item.sessions);
      byCode.set(key, entry);
    }
    return (code) => byCode.get(code.trim().toUpperCase()) ?? null;
  }

  private async serviceIndex(ids: string[]) {
    const key = [...ids].sort().join(',');
    const cached = SERVICE_INDEXES.get(key);
    if (cached) return cached;
    const rows = await this.db
      .select({
        regionalCode: refService.regionalCode,
        nationalCode: refService.nationalCode,
        description: refService.description,
        branch: refService.branch,
        fee: refService.fee,
        notes: refService.notes,
        cycle: refService.cycle,
        sessions: refService.sessions,
      })
      .from(refService)
      .where(inArray(refService.datasetId, ids));
    const index = indexServices(rows, SERVICE_SEARCH);
    if (SERVICE_INDEXES.size >= MAX_SERVICE_INDEXES) {
      SERVICE_INDEXES.delete(SERVICE_INDEXES.keys().next().value!);
    }
    SERVICE_INDEXES.set(key, index);
    return index;
  }

  /**
   * Diagnosi ICD-9-CM per descrizione o per codice (D186), nel catalogo in vigore alla data. Senza
   * catalogo in uso (per esempio una trascrizione ancora da controllare) nessun risultato.
   */
  async searchDiagnoses(
    q: string,
    date: string,
    limit = DIAGNOSIS_SEARCH_LIMIT,
  ): Promise<{ hits: DiagnosisHit[]; total: number }> {
    const index = await this.diagnosisIndex(date);
    if (!index || !q.trim()) return { hits: [], total: 0 };
    return searchDiagnoses(index, q, limit);
  }

  /**
   * La voce del catalogo ICD-9-CM in vigore alla data per un codice: null se il codice non c'è,
   * undefined se nessun catalogo è in uso.
   */
  async diagnosis(code: string, date: string): Promise<DiagnosisHit | null | undefined> {
    const index = await this.diagnosisIndex(date);
    return index ? diagnosisByCode(index, code) : undefined;
  }

  /**
   * I codici ICD-9-CM proposti per le parole del medico (D446), dal catalogo in vigore alla data:
   * undefined se nessun catalogo è in uso.
   */
  async proposeDiagnoses(text: string, date: string): Promise<DiagnosisProposal[] | undefined> {
    const index = await this.diagnosisIndex(date);
    return index ? proposeDiagnoses(index, text) : undefined;
  }

  private async diagnosisIndex(date: string): Promise<DiagnosisIndex | undefined> {
    const ids = await this.ids('diagnosi', date);
    if (!ids.length) return undefined;
    // L'indice alfabetico del manuale in uso alla stessa data (D455), se c'è.
    const alphabeticIds = await this.ids('diagnosi_indice', date);
    // Le sigle (D459) valgono con l'indice, che ne ha le voci.
    const abbreviationIds = alphabeticIds.length ? await this.ids('diagnosi_sigle', date) : [];
    const key = [ids, alphabeticIds, abbreviationIds].map((l) => [...l].sort().join(',')).join('|');
    const cached = DIAGNOSIS_INDEXES.get(key);
    if (cached) return cached;
    const rows = await this.db
      .select({
        code: refDiagnosis.code,
        description: refDiagnosis.description,
        parentCode: refDiagnosis.parentCode,
        includedTerms: refDiagnosis.includedTerms,
        notes: refDiagnosis.notes,
        chapter: refDiagnosis.chapter,
        section: refDiagnosis.section,
      })
      .from(refDiagnosis)
      .where(inArray(refDiagnosis.datasetId, ids));
    const alphabetic = alphabeticIds.length
      ? await this.db
          .select({
            identifier: refDiagnosisAlphabetic.identifier,
            parentIdentifier: refDiagnosisAlphabetic.parentIdentifier,
            level: refDiagnosisAlphabetic.level,
            term: refDiagnosisAlphabetic.term,
            codes: refDiagnosisAlphabetic.codes,
            reference: refDiagnosisAlphabetic.reference,
            tableName: refDiagnosisAlphabetic.tableName,
          })
          .from(refDiagnosisAlphabetic)
          .where(inArray(refDiagnosisAlphabetic.datasetId, alphabeticIds))
      : [];
    const abbreviations = abbreviationIds.length
      ? await this.db
          .select({
            abbreviation: refDiagnosisAbbreviation.abbreviation,
            words: refDiagnosisAbbreviation.words,
            indexIdentifier: refDiagnosisAbbreviation.indexIdentifier,
            indexCode: refDiagnosisAbbreviation.indexCode,
            code: refDiagnosisAbbreviation.code,
          })
          .from(refDiagnosisAbbreviation)
          .where(inArray(refDiagnosisAbbreviation.datasetId, abbreviationIds))
      : [];
    const index = indexDiagnoses(rows, alphabetic, abbreviations);
    if (DIAGNOSIS_INDEXES.size >= MAX_DIAGNOSIS_INDEXES) {
      DIAGNOSIS_INDEXES.delete(DIAGNOSIS_INDEXES.keys().next().value!);
    }
    DIAGNOSIS_INDEXES.set(key, index);
    return index;
  }

  /**
   * Il tratto di validità che contiene la data, per le versioni date: il primo giorno del tratto, o
   * «prima» se la data viene prima di ogni riga.
   */
  private async validitySegment(
    table: typeof refDiagnosisIcd10im | typeof refIcd10imTranscoding,
    ids: string[],
    date: string,
  ): Promise<string> {
    const key = `${table === refDiagnosisIcd10im ? 'elenco' : 'transcodifica'}:${ids.join(',')}`;
    let bounds = VALIDITY_BOUNDS.get(key);
    if (!bounds) {
      const rows = await this.db
        .selectDistinct({ from: table.validityFrom, to: table.validityTo })
        .from(table)
        .where(inArray(table.datasetId, ids));
      bounds = [...new Set(rows.flatMap((r) => [r.from, nextDay(r.to)]))].sort();
      remember(VALIDITY_BOUNDS, key, bounds, MAX_ICD10IM_INDEXES * 2);
    }
    return bounds.filter((b) => b <= date).pop() ?? 'prima';
  }

  /** L'elenco ICD-10-IM con le righe valide alla data (D311); undefined senza versione in uso. */
  private async icd10imIndex(date: string): Promise<Icd10imIndex | undefined> {
    const ids = [...(await this.ids('diagnosi_icd10im', date))].sort();
    if (!ids.length) return undefined;
    const key = `${ids.join(',')}@${await this.validitySegment(refDiagnosisIcd10im, ids, date)}`;
    const cached = ICD10IM_INDEXES.get(key);
    if (cached) return cached;
    const t = refDiagnosisIcd10im;
    const rows = await this.db
      .select({
        code: t.code,
        description: t.description,
        level: t.level,
        parentCode: t.parentCode,
        terminal: t.terminal,
        dagger: t.dagger,
        asterisk: t.asterisk,
        includedTerms: t.includedTerms,
        excludedTerms: t.excludedTerms,
        notes: t.notes,
        validFrom: t.validityFrom,
        validTo: t.validityTo,
      })
      .from(t)
      .where(and(inArray(t.datasetId, ids), lte(t.validityFrom, date), gte(t.validityTo, date)));
    return remember(ICD10IM_INDEXES, key, indexIcd10im(rows), MAX_ICD10IM_INDEXES);
  }

  /** La tabella di transcodifica con le righe valide alla data (D311); undefined senza versione. */
  private async transcodingIndex(date: string): Promise<TranscodingIndex | undefined> {
    const ids = [...(await this.ids('transcodifica_icd10im', date))].sort();
    if (!ids.length) return undefined;
    const key = `${ids.join(',')}@${await this.validitySegment(refIcd10imTranscoding, ids, date)}`;
    const cached = TRANSCODING_INDEXES.get(key);
    if (cached) return cached;
    const t = refIcd10imTranscoding;
    const rows = await this.db
      .select({
        icd9Code: t.icd9Code,
        icd9Title: t.icd9Title,
        icd10Code: t.icd10Code,
        icd10Title: t.icd10Title,
        validFrom: t.validityFrom,
        validTo: t.validityTo,
      })
      .from(t)
      .where(and(inArray(t.datasetId, ids), lte(t.validityFrom, date), gte(t.validityTo, date)));
    return remember(TRANSCODING_INDEXES, key, indexTranscoding(rows), MAX_ICD10IM_INDEXES);
  }

  /**
   * Diagnosi ICD-10-IM per descrizione o per codice, fra le righe valide alla data (D311). Senza
   * elenco in uso nessun risultato.
   */
  async searchIcd10im(
    q: string,
    date: string,
    limit = DIAGNOSIS_SEARCH_LIMIT,
  ): Promise<{ hits: Icd10imHit[]; total: number }> {
    const index = await this.icd10imIndex(date);
    if (!index || !q.trim()) return { hits: [], total: 0 };
    return searchIcd10im(index, q, limit);
  }

  /**
   * La voce ICD-10-IM di un codice valida alla data: null se il codice non c'è, undefined se nessun
   * elenco è in uso.
   */
  async icd10im(code: string, date: string): Promise<Icd10imHit | null | undefined> {
    const index = await this.icd10imIndex(date);
    return index ? icd10imByCode(index, code) : undefined;
  }

  /**
   * L'elenco delle malattie dell'art. 139 in uso alla data (D320), con l'atto e chi l'ha
   * controllato; undefined se nessuna versione è in uso. Una serie sola: l'elenco intero del
   * decreto più recente.
   */
  private async occupationalIndex(
    date: string,
  ): Promise<
    { index: OccupationalDiseaseIndex; act: string | null; checkedBy: string | null } | undefined
  > {
    const sets = await this.inEffect('malattie_professionali', date);
    const d = sets[0];
    if (!d) return undefined;
    const meta = { act: d.act, checkedBy: d.checkedBy };
    const cached = OCCUPATIONAL_INDEXES.get(d.id);
    if (cached) return { index: cached, ...meta };
    const t = refOccupationalDisease;
    const rows = await this.db.select().from(t).where(eq(t.datasetId, d.id)).orderBy(t.position);
    const index = indexOccupationalDiseases(
      rows.map((r): OccupationalDiseaseRow => ({
        list: r.list,
        group: r.group,
        groupTitle: r.groupTitle,
        agentNumber: r.agentNumber,
        agent: r.agent || null,
        work: r.work || null,
        section: r.section || null,
        heading: r.heading || null,
        disease: r.disease || null,
        code: r.code,
        printedCode: r.printedCode || null,
        icd10: r.icd10 || null,
        position: r.position,
        transcriptionNote: r.transcriptionNote || null,
        decreeNote: r.decreeNote || null,
      })),
    );
    return {
      index: remember(OCCUPATIONAL_INDEXES, d.id, index, MAX_OCCUPATIONAL_INDEXES),
      ...meta,
    };
  }

  /**
   * Le voci di un allegato del DPCM LEA in uso alla data (D350): 4A, 9 o 10 (con 10A, 10B e 10C),
   * nell'ordine del PDF, con l'atto e chi l'ha controllato. Disponibile false: nessuna versione.
   */
  async leaList(
    annex: LeaListAnnex,
    date: string,
  ): Promise<{
    available: boolean;
    entries: LeaListEntry[];
    act: string | null;
    checkedBy: string | null;
  }> {
    const annexes = annex === '10' ? ['10A', '10B', '10C'] : [annex];
    const sets = await this.inEffect('lea_elenchi', date);
    const t = refLeaList;
    for (const d of sets) {
      const rows = await this.db
        .select()
        .from(t)
        .where(and(eq(t.datasetId, d.id), inArray(t.annex, annexes)))
        .orderBy(t.position);
      if (!rows.length) continue;
      return {
        available: true,
        entries: rows.map((r) => ({
          annex: r.annex,
          section: r.section,
          subsection: r.subsection || null,
          group: r.group || null,
          entryType: r.entryType,
          marker: r.marker || null,
          code: r.code || null,
          description: r.description,
          condition: r.condition || null,
          note: r.note || null,
        })),
        act: d.act,
        checkedBy: d.checkedBy,
      };
    }
    return { available: false, entries: [], act: null, checkedBy: null };
  }

  /**
   * Malattie dell'elenco dell'art. 139 per parole, codice identificativo o ICD-10 (D320), nella
   * versione in uso alla data; `list` restringe a una lista. Disponibile false: nessuna versione.
   */
  async searchOccupationalDiseases(
    q: string,
    date: string,
    list?: OccupationalDiseaseList,
    limit = OCCUPATIONAL_SEARCH_LIMIT,
  ): Promise<{
    available: boolean;
    hits: OccupationalDiseaseRow[];
    total: number;
    act: string | null;
    checkedBy: string | null;
  }> {
    const found = await this.occupationalIndex(date);
    if (!found) return { available: false, hits: [], total: 0, act: null, checkedBy: null };
    const { hits, total } = q.trim()
      ? searchOccupationalDiseases(found.index, q, limit, list)
      : { hits: [], total: 0 };
    return { available: true, hits, total, act: found.act, checkedBy: found.checkedBy };
  }

  /**
   * L'elenco delle malattie infettive dell'allegato A del DM 7 marzo 2022 in uso alla data (D426),
   * con l'atto e chi l'ha controllato; undefined se nessuna versione è in uso. Una serie sola:
   * l'allegato intero del decreto più recente.
   */
  private async infectiousIndex(
    date: string,
  ): Promise<
    { index: InfectiousDiseaseIndex; act: string | null; checkedBy: string | null } | undefined
  > {
    const sets = await this.inEffect('malattie_infettive', date);
    const d = sets[0];
    if (!d) return undefined;
    const meta = { act: d.act, checkedBy: d.checkedBy };
    const cached = INFECTIOUS_INDEXES.get(d.id);
    if (cached) return { index: cached, ...meta };
    const t = refInfectiousDisease;
    const rows = await this.db.select().from(t).where(eq(t.datasetId, d.id)).orderBy(t.position);
    const index = indexInfectiousDiseases(
      rows.map((r): InfectiousDiseaseRow => ({
        code: r.code,
        disease: r.disease,
        printedText: r.printedText,
        premalCode: r.premalCode,
        premalDisease: r.premalDisease,
        alert: r.alert,
        position: r.position,
        pdfPage: r.pdfPage,
        specsPage: r.specsPage,
        transcriptionNote: r.transcriptionNote || null,
        decreeNote: r.decreeNote || null,
      })),
    );
    return {
      index: remember(INFECTIOUS_INDEXES, d.id, index, MAX_INFECTIOUS_INDEXES),
      ...meta,
    };
  }

  /**
   * Malattie infettive dell'elenco per parole, codice ICD-9-CM o codice PREMAL (D426), nella
   * versione in uso alla data; senza parole tutte, nell'ordine del decreto. Disponibile false:
   * nessuna versione (la trascrizione entra in uso quando una persona l'ha controllata).
   */
  async searchInfectiousDiseases(
    q: string,
    date: string,
    limit = INFECTIOUS_SEARCH_LIMIT,
  ): Promise<{
    available: boolean;
    hits: InfectiousDiseaseRow[];
    total: number;
    act: string | null;
    checkedBy: string | null;
  }> {
    const found = await this.infectiousIndex(date);
    if (!found) return { available: false, hits: [], total: 0, act: null, checkedBy: null };
    const { hits, total } = searchInfectiousDiseases(found.index, q, limit);
    return { available: true, hits, total, act: found.act, checkedBy: found.checkedBy };
  }

  /**
   * La riga di un codice PREMAL nella versione in uso: null se il codice non c'è, undefined se
   * nessuna versione è in uso.
   */
  async infectiousDiseaseByPremalCode(
    code: string,
    date: string,
  ): Promise<InfectiousDiseaseRow | null | undefined> {
    const found = await this.infectiousIndex(date);
    return found ? infectiousDiseaseByPremalCode(found.index, code) : undefined;
  }

  /**
   * La documentazione da allegare al certificato introduttivo del DM 10 aprile 2025, n. 94 in uso
   * alla data (D427), nell'ordine della Gazzetta, con l'atto e chi l'ha controllata; undefined se
   * nessuna versione è in uso (la trascrizione entra in uso quando una persona l'ha controllata).
   */
  async disabilityDocumentation(
    date: string,
  ): Promise<
    | { entries: DisabilityDocumentationEntry[]; act: string | null; checkedBy: string | null }
    | undefined
  > {
    const sets = await this.inEffect('documentazione_disabilita', date);
    const d = sets[0];
    if (!d) return undefined;
    const meta = { act: d.act, checkedBy: d.checkedBy };
    const cached = DISABILITY_DOCUMENTATION.get(d.id);
    if (cached) return { entries: cached, ...meta };
    const t = refDisabilityDocumentation;
    const rows = await this.db.select().from(t).where(eq(t.datasetId, d.id)).orderBy(t.position);
    const entries = rows.map((r): DisabilityDocumentationEntry => ({
      pathology: r.pathology,
      category: r.category,
      excludedFifthDigits: r.excludedFifthDigits || null,
      part: r.part,
      level: r.level,
      item: r.item,
      position: r.position,
    }));
    return {
      entries: remember(DISABILITY_DOCUMENTATION, d.id, entries, MAX_DISABILITY_DOCUMENTATION),
      ...meta,
    };
  }

  /** Le righe di un codice identificativo nella versione in uso; undefined senza versione. */
  async occupationalDiseasesByCode(
    code: string,
    date: string,
  ): Promise<OccupationalDiseaseRow[] | undefined> {
    const found = await this.occupationalIndex(date);
    return found ? occupationalDiseasesByCode(found.index, code) : undefined;
  }

  /**
   * I codici ICD-9-CM che la tabella di transcodifica in vigore alla data collega al codice
   * ICD-10-IM (D311): fra questi sceglie il medico. Undefined se nessuna tabella è in uso.
   */
  async icd9For(icd10Code: string, date: string): Promise<Icd9Equivalent[] | undefined> {
    const index = await this.transcodingIndex(date);
    return index ? icd9Equivalents(index, icd10Code) : undefined;
  }

  async searchExemptions(q: string, date: string, limit = SEARCH_LIMIT) {
    const text = q.trim();
    const ids = await this.ids('esenzioni', date);
    if (!text || !ids.length) return [];
    return this.db
      .select({ code: refExemption.code, description: refExemption.description })
      .from(refExemption)
      .where(
        and(
          inArray(refExemption.datasetId, ids),
          or(
            ilike(refExemption.code, `${likeText(text)}%`),
            ilike(refExemption.description, `%${likeText(text)}%`),
          ),
        ),
      )
      .orderBy(refExemption.code)
      .limit(limit);
  }

  /**
   * Le descrizioni delle esenzioni dal catalogo in vigore alla data, per codice (D244). Un codice
   * che il catalogo non ha, o un catalogo che non c'è, resta senza descrizione: non se ne inventa
   * una.
   */
  async exemptionDescriptions(codes: readonly string[], date: string) {
    const out = new Map<string, string>();
    const wanted = [...new Set(codes.map((c) => c.trim()).filter(Boolean))];
    if (!wanted.length) return out;
    const ids = await this.ids('esenzioni', date);
    if (!ids.length) return out;
    for (const r of await this.db
      .select({ code: refExemption.code, description: refExemption.description })
      .from(refExemption)
      .where(and(inArray(refExemption.datasetId, ids), inArray(refExemption.code, wanted))))
      if (!out.has(r.code)) out.set(r.code, r.description);
    return out;
  }

  // ------------------------------------------------------------ tabelle dell'INAIL (D318)

  /** Le versioni in uso delle quattro tabelle dell'INAIL; null se ne manca una. */
  private async inailIds(date: string) {
    const [comuni, asl, cap, nazioni] = await Promise.all([
      this.ids('inail_comuni', date),
      this.ids('inail_asl', date),
      this.ids('inail_cap', date),
      this.ids('inail_nazioni', date),
    ]);
    return comuni.length && asl.length && cap.length && nazioni.length
      ? { comuni, asl, cap, nazioni }
      : null;
  }

  /**
   * Se le quattro tabelle dell'INAIL sono in uso alla data: le ricerche e i controlli le vogliono
   * tutte, e senza una rispondono vuoti. La pagina lo dice invece di «nessun comune trovato».
   */
  async inailAvailable(date: string): Promise<boolean> {
    return (await this.inailIds(date)) !== null;
  }

  /**
   * Le tabelle dell'INAIL per i controlli del certificato di infortunio (D318), lette per i codici
   * del certificato dalle versioni in uso alla data. Undefined se una delle quattro tabelle non è
   * stata importata: i controlli con le tabelle non si possono fare, e il servizio lo dice.
   */
  async inailTables(
    codes: { istat: readonly string[]; nations: readonly string[] },
    date: string,
  ): Promise<WorkInjuryTables | undefined> {
    const ids = await this.inailIds(date);
    if (!ids) return undefined;
    const istat = [...new Set(codes.istat.map((c) => c.trim()).filter((c) => /^\d{6}$/.test(c)))];
    const nations = [
      ...new Set(codes.nations.map((c) => c.trim().toUpperCase()).filter((c) => c.length > 0)),
    ];
    const [towns, asls, caps, known] = await Promise.all([
      istat.length
        ? this.db
            .select()
            .from(refInailMunicipality)
            .where(
              and(
                inArray(refInailMunicipality.datasetId, ids.comuni),
                inArray(refInailMunicipality.istatCode, istat),
              ),
            )
        : [],
      istat.length
        ? this.db
            .select({ istatCode: refInailAsl.istatCode, aslCode: refInailAsl.aslCode })
            .from(refInailAsl)
            .where(
              and(inArray(refInailAsl.datasetId, ids.asl), inArray(refInailAsl.istatCode, istat)),
            )
        : [],
      istat.length
        ? this.db
            .select({
              istatCode: refInailPostalCode.istatCode,
              postalCode: refInailPostalCode.postalCode,
            })
            .from(refInailPostalCode)
            .where(
              and(
                inArray(refInailPostalCode.datasetId, ids.cap),
                inArray(refInailPostalCode.istatCode, istat),
              ),
            )
        : [],
      nations.length
        ? this.db
            .select({ code: refInailNation.code })
            .from(refInailNation)
            .where(
              and(
                inArray(refInailNation.datasetId, ids.nazioni),
                inArray(refInailNation.code, nations),
              ),
            )
        : [],
    ]);
    const group = <T>(rows: T[], key: (r: T) => string) => {
      const out = new Map<string, T[]>();
      for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
      return out;
    };
    const byTown = group(towns.map(inailMunicipality), (r) => r.istatCode);
    const byAsl = group(asls, (r) => r.istatCode);
    const byCap = group(caps, (r) => r.istatCode);
    const nationSet = new Set(known.map((n) => n.code));
    return {
      municipalities: (c) => byTown.get(c.trim()) ?? [],
      aslCodes: (c) => [...new Set((byAsl.get(c.trim()) ?? []).map((r) => r.aslCode))],
      postalCodes: (c) => [...new Set((byCap.get(c.trim()) ?? []).map((r) => r.postalCode))],
      hasNation: (c) => nationSet.has(c.trim().toUpperCase()),
    };
  }

  /**
   * Il luogo di nascita per il certificato di infortunio (D318) dal codice catastale scritto
   * nell'anagrafica o nel codice fiscale: in Italia il comune che aveva quel codice alla data di
   * nascita, con il codice ISTAT di allora (l'INAIL vuole il comune valido alla data di nascita);
   * all'estero la nazione, con il suo codice. Null se le tabelle non lo hanno, undefined se non ci
   * sono.
   */
  async inailBirthPlace(
    code: string,
    birthDate: string,
    date: string,
  ): Promise<{ nation: string; istatCode: string | null; name: string } | null | undefined> {
    const ids = await this.inailIds(date);
    if (!ids) return undefined;
    const c = code.trim().toUpperCase();
    if (/^Z\d{3}$/.test(c)) {
      const [n] = await this.db
        .select({ nation: refInailNation.nation })
        .from(refInailNation)
        .where(and(inArray(refInailNation.datasetId, ids.nazioni), eq(refInailNation.code, c)))
        .limit(1);
      return n ? { nation: c, istatCode: null, name: n.nation } : null;
    }
    const [m] = await this.db
      .select({ istatCode: refInailMunicipality.istatCode, name: refInailMunicipality.name })
      .from(refInailMunicipality)
      .where(
        and(
          inArray(refInailMunicipality.datasetId, ids.comuni),
          eq(refInailMunicipality.cadastralCode, c),
          lte(refInailMunicipality.validFrom, birthDate),
          or(
            sql`${refInailMunicipality.validTo} is null`,
            gte(refInailMunicipality.validTo, birthDate),
          ),
        ),
      )
      .orderBy(refInailMunicipality.istatCode)
      .limit(1);
    return m ? { nation: INAIL_ITALY, istatCode: m.istatCode, name: m.name } : null;
  }

  /**
   * I comuni attivi oggi con quel nome, per la residenza del paziente e il comune dello studio
   * (D318): il nome si confronta senza maiuscole, accenti, apostrofi e spazi («Agliè» è «AGLIE'»),
   * la sigla della provincia, se c'è, restringe. Undefined se le tabelle non ci sono.
   */
  async inailActiveMunicipalities(
    name: string,
    provinceAbbr: string | null,
    date: string,
  ): Promise<InailMunicipality[] | undefined> {
    const ids = await this.inailIds(date);
    if (!ids) return undefined;
    const wanted = scopeKey(name);
    if (!wanted) return [];
    const province = provinceAbbr?.trim().toUpperCase() || null;
    const rows = await this.db
      .select()
      .from(refInailMunicipality)
      .where(
        and(
          inArray(refInailMunicipality.datasetId, ids.comuni),
          eq(refInailMunicipality.status, 'A'),
          province
            ? eq(refInailMunicipality.provinceAbbr, province)
            : ilike(refInailMunicipality.name, `${likeText(name.trim().slice(0, 2))}%`),
        ),
      );
    return rows.map(inailMunicipality).filter((r) => scopeKey(r.name) === wanted);
  }

  /** ASL e CAP (con la sede INAIL) di un comune, dalle tabelle in uso (D318). */
  async inailMunicipalityCodes(istatCode: string, date: string) {
    const ids = await this.inailIds(date);
    if (!ids) return undefined;
    const [asl, cap] = await Promise.all([
      this.db
        .select({ code: refInailAsl.aslCode, name: refInailAsl.aslName })
        .from(refInailAsl)
        .where(and(inArray(refInailAsl.datasetId, ids.asl), eq(refInailAsl.istatCode, istatCode)))
        .orderBy(refInailAsl.aslCode),
      this.db
        .select({
          postalCode: refInailPostalCode.postalCode,
          branchCode: refInailPostalCode.branchCode,
          branchName: refInailPostalCode.branchName,
        })
        .from(refInailPostalCode)
        .where(
          and(
            inArray(refInailPostalCode.datasetId, ids.cap),
            eq(refInailPostalCode.istatCode, istatCode),
          ),
        )
        .orderBy(refInailPostalCode.postalCode),
    ]);
    return { asl, cap };
  }

  /**
   * Comuni per nome nelle tabelle dell'INAIL, validi alla data `at` (per il luogo di nascita la
   * data di nascita, per gli indirizzi oggi), per la ricerca nel modulo del certificato (D318).
   */
  async searchInailMunicipalities(q: string, at: string, date: string, limit = SEARCH_LIMIT) {
    const ids = await this.inailIds(date);
    const text = q.trim();
    if (!ids || text.length < 2) return [];
    const rows = await this.db
      .select()
      .from(refInailMunicipality)
      .where(
        and(
          inArray(refInailMunicipality.datasetId, ids.comuni),
          ilike(refInailMunicipality.name, `${likeText(text)}%`),
          lte(refInailMunicipality.validFrom, at),
          or(sql`${refInailMunicipality.validTo} is null`, gte(refInailMunicipality.validTo, at)),
        ),
      )
      .orderBy(refInailMunicipality.name, refInailMunicipality.provinceAbbr)
      .limit(limit);
    return rows.map(inailMunicipality);
  }

  /** Nazione e cittadinanza dei codici dati, dalle tabelle dell'INAIL in uso (D318). */
  async inailNationNames(codes: readonly string[], date: string) {
    const out = new Map<string, { nation: string; citizenship: string | null }>();
    const ids = await this.inailIds(date);
    const wanted = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
    if (!ids || !wanted.length) return out;
    for (const r of await this.db
      .select({
        code: refInailNation.code,
        nation: refInailNation.nation,
        citizenship: refInailNation.citizenship,
      })
      .from(refInailNation)
      .where(
        and(inArray(refInailNation.datasetId, ids.nazioni), inArray(refInailNation.code, wanted)),
      ))
      out.set(r.code, { nation: r.nation, citizenship: r.citizenship });
    return out;
  }

  /** Nazioni e cittadinanze dell'INAIL per nome o codice, per il modulo del certificato (D318). */
  async searchInailNations(q: string, date: string, limit = SEARCH_LIMIT) {
    const ids = await this.inailIds(date);
    const text = q.trim();
    if (!ids || !text) return [];
    return this.db
      .select({
        code: refInailNation.code,
        nation: refInailNation.nation,
        citizenship: refInailNation.citizenship,
      })
      .from(refInailNation)
      .where(
        and(
          inArray(refInailNation.datasetId, ids.nazioni),
          or(
            ilike(refInailNation.nation, `${likeText(text)}%`),
            ilike(refInailNation.citizenship, `${likeText(text)}%`),
            eq(refInailNation.code, text.toUpperCase()),
          ),
        ),
      )
      .orderBy(refInailNation.nation)
      .limit(limit);
  }

  async municipality(cadastralCode: string, date: string) {
    const ids = await this.ids('comuni', date);
    if (!ids.length) return undefined;
    const [m] = await this.db
      .select({
        istatCode: refMunicipality.istatCode,
        name: refMunicipality.name,
        region: refMunicipality.region,
        provinceAbbr: refMunicipality.provinceAbbr,
        cadastralCode: refMunicipality.cadastralCode,
      })
      .from(refMunicipality)
      .where(
        and(
          inArray(refMunicipality.datasetId, ids),
          eq(refMunicipality.cadastralCode, cadastralCode.toUpperCase()),
        ),
      );
    return m ?? null;
  }

  /**
   * Catalogo delle esenzioni e associazioni esenzione–prestazioni alla data, come funzioni
   * sincrone per le regole. Senza la banca dati le funzioni restituiscono undefined (= non noto).
   */
  /**
   * Le prestazioni aggiuntive in vigore alla data, di tutte le serie che valgono per l'archivio:
   * l'accordo nazionale, quello regionale della regione dello studio e, quando ci sarà, quello
   * aziendale dell'ASL del titolare (D212, D232). Se lo stesso codice è in più serie vale l'atto
   * più recente; con la stessa data, quello più vicino (l'ASL prima della regione, la regione prima
   * dell'Italia), poi l'ultimo importato.
   */
  async additionalServices(
    date: string,
    scope: ReferenceScope = {},
  ): Promise<AdditionalServiceItem[]> {
    const sets = (await this.inEffect('prestazioni_aggiuntive', date)).filter((d) =>
      inScope(d, scope),
    );
    if (!sets.length) return [];
    const byId = new Map(sets.map((d) => [d.id, d]));
    const rows = await this.db
      .select()
      .from(refAdditionalService)
      .where(inArray(refAdditionalService.datasetId, [...byId.keys()]));
    const best = new Map<string, AdditionalServiceItem>();
    for (const r of rows) {
      const d = byId.get(r.datasetId)!;
      const item: AdditionalServiceItem = {
        code: r.code,
        section: r.section,
        description: r.description,
        authorization: r.authorization,
        compensation: r.compensation === null ? null : Number(r.compensation),
        notes: r.notes,
        datasetId: r.datasetId,
        series: d.series,
        act: d.act,
        validFrom: d.validFrom,
      };
      const prev = best.get(r.code);
      if (!prev || wins(d, byId.get(prev.datasetId)!)) best.set(r.code, item);
    }
    return [...best.values()].sort(compareAdditionalServices);
  }

  /**
   * Il nomenclatore dei presidi in vigore alla data (D218): presidi e malattie rare dell'allegato 3,
   * poi quelli degli altri allegati che verranno trascritti. Una voce è uguale in due serie se ha lo
   * stesso tipo, codice e descrizione: vale la serie più recente. Ordine dell'allegato.
   */
  async supplyCatalog(date: string): Promise<SupplyCatalogItem[]> {
    const sets = await this.inEffect('presidi', date);
    if (!sets.length) return [];
    const byId = new Map(sets.map((d) => [d.id, d]));
    const rows = await this.db
      .select()
      .from(refSupply)
      .where(inArray(refSupply.datasetId, [...byId.keys()]))
      .orderBy(refSupply.id);
    const best = new Map<string, SupplyCatalogItem>();
    for (const r of rows) {
      const d = byId.get(r.datasetId)!;
      const item: SupplyCatalogItem = {
        entryType: r.entryType === 'malattia_rara' ? 'malattia_rara' : 'presidio',
        code: r.code,
        description: r.description,
        group: r.group,
        annex: r.annex,
        quantity: r.quantity || null,
        quantityHeading: r.quantityHeading || null,
        series: d.series,
        act: d.act,
        validFrom: d.validFrom,
      };
      const key = `${item.entryType}|${item.code}|${item.description}`;
      const prev = best.get(key);
      if (!prev || prev.validFrom < item.validFrom) best.set(key, item);
    }
    return [...best.values()];
  }

  async exemptionLookups(date: string): Promise<{
    /** C'è un catalogo delle esenzioni in vigore alla data. */
    catalogLoaded: boolean;
    exemptionExists: (code: string) => boolean | undefined;
    exemptionServices: (code: string) => readonly ExemptionServiceEntry[] | undefined;
  }> {
    const [catalogIds, serviceIds] = await Promise.all([
      this.ids('esenzioni', date),
      this.ids('esenzioni_prestazioni', date),
    ]);
    const codes = catalogIds.length
      ? new Set(
          (
            await this.db
              .select({ code: refExemption.code })
              .from(refExemption)
              .where(inArray(refExemption.datasetId, catalogIds))
          ).map((r) => r.code),
        )
      : null;
    // Le voci di ogni esenzione (D338): le righe di un elenco di sole coppie sono prestazioni.
    const services = new Map<string, ExemptionServiceEntry[]>();
    if (serviceIds.length) {
      for (const r of await this.db
        .select()
        .from(refExemptionService)
        .where(inArray(refExemptionService.datasetId, serviceIds))) {
        let list = services.get(r.exemptionCode);
        if (!list) services.set(r.exemptionCode, (list = []));
        list.push({
          kind:
            r.entryType === 'visita_controllo' || r.entryType === 'testo'
              ? r.entryType
              : 'prestazione',
          serviceCode: r.serviceCode?.trim() || null,
          description: r.description?.trim() || null,
          condition: r.condition?.trim() || null,
        });
      }
    }
    // Un codice assente è inesistente solo se il catalogo copre la sua famiglia (D190).
    const families = codes ? new Set([...codes].map(exemptionFamily)) : null;
    return {
      catalogLoaded: codes !== null,
      exemptionExists: (code) =>
        !codes || !families
          ? undefined
          : codes.has(code)
            ? true
            : families.has(exemptionFamily(code))
              ? false
              : undefined,
      // Un'esenzione senza prestazioni nell'elenco non è «nessuna prestazione»: è non nota.
      exemptionServices: (code) => services.get(code),
    };
  }
}

/** Una riga del foglio COMUNI come la vuole il dominio (D318). */
function inailMunicipality(r: typeof refInailMunicipality.$inferSelect): InailMunicipality {
  return {
    istatCode: r.istatCode,
    name: r.name,
    provinceAbbr: r.provinceAbbr,
    cadastralCode: r.cadastralCode,
    validFrom: r.validFrom,
    validTo: r.validTo,
    status: r.status,
  };
}
