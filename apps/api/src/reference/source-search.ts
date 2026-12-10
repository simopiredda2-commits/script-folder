import {
  type DatasetKind,
  drugStems,
  type GuidelineCard,
  indexSources,
  loadGuidelineCards,
  loadRcpSections,
  loadSnlgCatalog,
  nameCandidates,
  type QueryTerm,
  questionTerms,
  type RcpSections,
  rcpSectionsFor,
  type SnlgCatalog,
  type SourceHit,
  type SourceIndex,
  type SourcePassage,
  searchSources,
} from '@mmg/reference';
import { and, eq, inArray, isNotNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  patient,
  refDiagnosisAbbreviation,
  refDisabilityDocumentation,
  refDrug,
  refExemption,
  refExemptionService,
  refInfectiousDisease,
  refLeaList,
  refOccupationalDisease,
  refService,
  refServiceNote,
} from '../db/schema';
import { aifaDocumentLink, type ReferenceData } from './lookup';

/**
 * «Cerca nelle fonti» (D366, D460): i passi delle fonti che il programma ha già, per le parole della
 * domanda. Nessun servizio esterno e nessun dato del paziente: la domanda non va nel registro.
 */

/** Chi cerca, per il registro: l'indice del programma, senza servizi esterni. */
export const SOURCE_SEARCH_SERVICE = 'indice delle fonti del programma';

/** Le fonti fra cui sceglie il medico. */
export const SOURCE_GROUPS = ['atti', 'aifa', 'iss'] as const;
export type SourceGroup = (typeof SOURCE_GROUPS)[number];

const GROUP_TITLES: Record<SourceGroup, string> = {
  atti: 'Atti ufficiali e schede del programma',
  aifa: 'Schede tecniche dei farmaci (AIFA)',
  iss: 'Linee guida del Sistema nazionale (ISS)',
};

/**
 * Le banche dati degli atti ufficiali: il testo si mostra, perché gli atti ufficiali sono esclusi
 * dalla protezione del diritto d'autore (legge 633/1941, art. 5).
 */
export const SOURCE_ACT_KINDS = [
  'note_prestazioni',
  'esenzioni',
  'esenzioni_prestazioni',
  'lea_elenchi',
  'malattie_infettive',
  'malattie_professionali',
  'documentazione_disabilita',
] as const satisfies readonly DatasetKind[];

/** Quanti passi per fonte, al massimo. */
const ACT_LIMIT = 20;
const GUIDELINE_LIMIT = 10;
/** Quanti principi attivi per parola, quanti medicinali per principio attivo, quante parole. */
const INGREDIENTS_PER_WORD = 2;
const MEDICINALS_PER_INGREDIENT = 3;
const DRUG_WORDS = 3;

const AIFA_REASON =
  'Il testo della scheda tecnica si legge sul sito dell’AIFA: nel programma non si riporta.';
const ISS_REASON =
  'Il testo e il riassunto si leggono sul sito dell’Istituto Superiore di Sanità: nel programma non si riportano.';

type Dataset = Awaited<ReturnType<ReferenceData['inEffect']>>[number];

const join = (parts: readonly (string | null | undefined | false)[], sep = '\n') =>
  parts.filter((p): p is string => !!p).join(sep) || null;

const datasetLinks = (d: Dataset) =>
  d.url && d.url.startsWith('https://') ? [{ etichetta: 'Apri la fonte', url: d.url }] : [];

function actBase(d: Dataset) {
  return {
    tipo: 'atto' as const,
    fonte: d.act ? `${d.title} · ${d.act}` : d.title,
    motivo: null,
    data: d.validFrom,
    etichettaData: 'in vigore dal',
    collegamenti: datasetLinks(d),
  };
}

function cardPassage(c: GuidelineCard): SourcePassage {
  const first = c.fonti[0]!;
  return {
    id: `scheda:${c.chiave}`,
    tipo: 'scheda',
    fonte: c.fonte_breve,
    titolo: c.titolo,
    dove: 'dove' in c.passo ? c.passo.dove : null,
    testo: 'testo' in c.passo ? c.passo.testo.join('\n') : null,
    motivo: 'motivo' in c.passo ? c.passo.motivo : null,
    cercaAnche: c.fonte_breve,
    data: first.data ?? first.letto_il,
    etichettaData: first.data ? 'del' : 'letta il',
    collegamenti: c.fonti.map((f) => ({ etichetta: f.titolo, url: f.url })),
  };
}

function guidelinePassage(g: SnlgCatalog['linee_guida'][number]): SourcePassage {
  return {
    id: `snlg:${g.url}`,
    tipo: 'linea_guida',
    fonte: 'Sistema nazionale linee guida, Istituto Superiore di Sanità',
    titolo: g.titolo,
    dove: `Produttore: ${g.produttore}`,
    testo: null,
    motivo: ISS_REASON,
    cercaAnche: g.produttore,
    data: g.aggiornata,
    etichettaData: 'ultimo aggiornamento',
    collegamenti: [{ etichetta: 'Sul sito dell’ISS', url: g.url }],
  };
}

let statics:
  | { cards: SourcePassage[]; snlg: SnlgCatalog; snlgIndex: SourceIndex; rcp: RcpSections }
  | undefined;

/** Le fonti scritte come dati nel programma: si leggono una volta. */
function staticSources() {
  if (!statics) {
    const snlg = loadSnlgCatalog();
    statics = {
      cards: loadGuidelineCards().map(cardPassage),
      snlg,
      snlgIndex: indexSources(snlg.linee_guida.map(guidelinePassage)),
      rcp: loadRcpSections(),
    };
  }
  return statics;
}

const ACT_INDEXES = new Map<string, SourceIndex>();
const MAX_ACT_INDEXES = 4;

/** I passi di una versione di una banca dati degli atti, nell'ordine del file. */
async function actPassages(
  db: Database,
  kind: (typeof SOURCE_ACT_KINDS)[number],
  d: Dataset,
  names: { services: Map<string, string>; exemptions: Map<string, string> },
): Promise<SourcePassage[]> {
  const base = actBase(d);
  switch (kind) {
    case 'note_prestazioni':
      return (
        await db
          .select()
          .from(refServiceNote)
          .where(eq(refServiceNote.datasetId, d.id))
          .orderBy(refServiceNote.id)
      ).map((r) => {
        const name = names.services.get(r.nationalCode);
        return {
          ...base,
          id: `${d.id}:${r.id}`,
          titolo: `Prestazione ${r.nationalCode}${name ? ` · ${name}` : ''}`,
          dove: `Nota ${r.note}: ${r.noteKind === 'condizione' ? 'condizione di erogabilità' : 'indicazione di appropriatezza prescrittiva'}`,
          testo: r.noteText,
          cercaAnche: `${r.nationalCode} nota ${r.note}`,
        };
      });
    case 'esenzioni':
      return (
        await db
          .select()
          .from(refExemption)
          .where(eq(refExemption.datasetId, d.id))
          .orderBy(refExemption.id)
      ).map((r) => ({
        ...base,
        id: `${d.id}:${r.id}`,
        titolo: `Esenzione ${r.code}`,
        dove: null,
        testo: r.description,
        cercaAnche: null,
      }));
    case 'esenzioni_prestazioni':
      return (
        await db
          .select()
          .from(refExemptionService)
          .where(eq(refExemptionService.datasetId, d.id))
          .orderBy(refExemptionService.id)
      ).map((r) => {
        const name = names.exemptions.get(r.exemptionCode);
        return {
          ...base,
          id: `${d.id}:${r.id}`,
          titolo: `Esenzione ${r.exemptionCode}${name ? ` · ${name}` : ''}`,
          dove: r.serviceCode
            ? `Prestazione ${r.serviceCode}${r.marker ? ` ${r.marker}` : ''}`
            : r.entryType === 'visita_controllo'
              ? 'Visita di controllo'
              : null,
          testo: join([
            r.description,
            r.frequency && `Frequenza: ${r.frequency}`,
            r.condition && `Condizione: ${r.condition}`,
            r.alternative && 'Una delle voci legate da «OPPURE»',
            r.note && `Nota: ${r.note}`,
          ]),
          cercaAnche: join([r.exemptionCode, r.serviceCode], ' '),
        };
      });
    case 'lea_elenchi':
      return (
        await db
          .select()
          .from(refLeaList)
          .where(eq(refLeaList.datasetId, d.id))
          .orderBy(refLeaList.position, refLeaList.id)
      ).map((r) => ({
        ...base,
        id: `${d.id}:${r.id}`,
        titolo: `Allegato ${r.annex} · ${r.section}`,
        dove: join([r.subsection, r.group], ' › '),
        testo: join([
          r.code ? `${r.code}${r.marker ? ` ${r.marker}` : ''} · ${r.description}` : r.description,
          r.condition && `Condizione: ${r.condition}`,
          r.note && `Nota: ${r.note}`,
        ]),
        cercaAnche: r.code,
      }));
    case 'malattie_infettive':
      return (
        await db
          .select()
          .from(refInfectiousDisease)
          .where(eq(refInfectiousDisease.datasetId, d.id))
          .orderBy(refInfectiousDisease.position, refInfectiousDisease.id)
      ).map((r) => ({
        ...base,
        id: `${d.id}:${r.id}`,
        titolo: r.disease,
        dove: r.pdfPage ? `pagina ${r.pdfPage}` : null,
        testo: r.printedText,
        cercaAnche: r.code,
      }));
    case 'malattie_professionali':
      return (
        await db
          .select()
          .from(refOccupationalDisease)
          .where(eq(refOccupationalDisease.datasetId, d.id))
          .orderBy(refOccupationalDisease.position, refOccupationalDisease.id)
      ).map((r) => ({
        ...base,
        id: `${d.id}:${r.id}`,
        titolo: `Lista ${r.list}, gruppo ${r.group} · ${r.groupTitle}`,
        dove: join(
          [`voce ${r.printedCode ?? r.code}`, r.pdfPage ? `pagina ${r.pdfPage}` : null],
          ', ',
        ),
        testo: join([
          r.section,
          r.agent,
          r.work,
          r.heading,
          r.disease,
          r.icd10 && `ICD-10: ${r.icd10}`,
        ]),
        cercaAnche: r.code,
      }));
    case 'documentazione_disabilita':
      return (
        await db
          .select()
          .from(refDisabilityDocumentation)
          .where(eq(refDisabilityDocumentation.datasetId, d.id))
          .orderBy(refDisabilityDocumentation.position, refDisabilityDocumentation.id)
      ).map((r) => ({
        ...base,
        id: `${d.id}:${r.id}`,
        titolo: r.pathology,
        dove: join(
          [`punto ${r.part}`, r.gazettePage ? `pagina ${r.gazettePage} della Gazzetta` : null],
          ', ',
        ),
        testo: r.item,
        cercaAnche: r.category,
      }));
  }
}

/**
 * L'indice degli atti ufficiali in vigore alla data, con le schede delle linee guida: si costruisce
 * una volta per insieme di versioni.
 */
async function actIndex(db: Database, reference: ReferenceData, date: string) {
  const byKind = await Promise.all(
    SOURCE_ACT_KINDS.map(async (kind) => ({
      kind,
      datasets: await reference.inEffect(kind, date),
    })),
  );
  const datasets = byKind.flatMap((k) => k.datasets);
  const services = await reference.inEffect('prestazioni', date);
  const key = [...datasets, ...services]
    .map((d) => d.id)
    .sort()
    .join(',');
  let index = ACT_INDEXES.get(key);
  if (!index) {
    // I nomi delle prestazioni e delle esenzioni, per i titoli dei passi.
    const noteCodes = byKind.some((k) => k.kind === 'note_prestazioni' && k.datasets.length);
    const serviceNames = new Map<string, string>();
    if (noteCodes && services.length) {
      for (const r of await db
        .select({ code: refService.nationalCode, description: refService.description })
        .from(refService)
        .where(
          and(
            inArray(
              refService.datasetId,
              services.map((s) => s.id),
            ),
            isNotNull(refService.nationalCode),
          ),
        )
        .orderBy(refService.id)) {
        if (r.code && !serviceNames.has(r.code)) serviceNames.set(r.code, r.description);
      }
    }
    const exemptionNames = new Map<string, string>();
    const exemptionIds = byKind.find((k) => k.kind === 'esenzioni')!.datasets.map((d) => d.id);
    if (exemptionIds.length) {
      for (const r of await db
        .select({ code: refExemption.code, description: refExemption.description })
        .from(refExemption)
        .where(inArray(refExemption.datasetId, exemptionIds))
        .orderBy(refExemption.id)) {
        if (!exemptionNames.has(r.code)) exemptionNames.set(r.code, r.description);
      }
    }
    const passages = [...staticSources().cards];
    for (const { kind, datasets: list } of byKind) {
      for (const d of list) {
        passages.push(
          ...(await actPassages(db, kind, d, {
            services: serviceNames,
            exemptions: exemptionNames,
          })),
        );
      }
    }
    index = indexSources(passages);
    if (ACT_INDEXES.size >= MAX_ACT_INDEXES) ACT_INDEXES.delete(ACT_INDEXES.keys().next().value!);
    ACT_INDEXES.set(key, index);
  }
  return { index, datasets };
}

/** Le sigle in vigore alla data (D459): la sigla e le parole intere. */
async function abbreviations(db: Database, reference: ReferenceData, date: string) {
  const ids = (await reference.inEffect('diagnosi_sigle', date)).map((d) => d.id);
  const out = new Map<string, string>();
  if (!ids.length) return out;
  for (const r of await db
    .select({
      abbreviation: refDiagnosisAbbreviation.abbreviation,
      words: refDiagnosisAbbreviation.words,
    })
    .from(refDiagnosisAbbreviation)
    .where(inArray(refDiagnosisAbbreviation.datasetId, ids))) {
    if (!out.has(r.abbreviation)) out.set(r.abbreviation, r.words);
  }
  return out;
}

interface RcpIngredient {
  ingredient: string;
  medicinals: { name: string; url: string }[];
  others: number;
}

/**
 * I principi attivi dell'anagrafica dei farmaci in vigore che contengono una parola che inizia con la
 * radice, prima quelli da soli, con i medicinali che hanno la scheda tecnica nella Banca Dati Farmaci
 * dell'AIFA (D391): un medicinale per codice, le prime sei cifre dell'AIC.
 */
async function rcpIngredients(
  db: Database,
  datasetIds: readonly string[],
  stem: string,
): Promise<RcpIngredient[]> {
  if (!datasetIds.length || !/^[a-z]+$/.test(stem)) return [];
  const rows = await db
    .select({
      aic: refDrug.aic,
      name: refDrug.name,
      ingredient: refDrug.activeIngredient,
      rcp: refDrug.rcpLink,
    })
    .from(refDrug)
    .where(
      and(
        inArray(refDrug.datasetId, [...datasetIds]),
        isNotNull(refDrug.rcpLink),
        isNotNull(refDrug.activeIngredient),
        sql`${refDrug.activeIngredient} ~* ${`(^|[^a-z])${stem}`}`,
      ),
    )
    .orderBy(
      sql`(${refDrug.activeIngredient} ~ '[/+,]')`,
      refDrug.activeIngredient,
      refDrug.name,
      refDrug.aic,
    )
    .limit(1000);
  const byIngredient = new Map<string, Map<string, { name: string; url: string }>>();
  for (const r of rows) {
    const url = aifaDocumentLink(r.rcp, r.aic);
    if (!url || !r.ingredient) continue;
    let medicinals = byIngredient.get(r.ingredient);
    if (!medicinals)
      byIngredient.set(
        r.ingredient,
        (medicinals = new Map<string, { name: string; url: string }>()),
      );
    const code = r.aic.slice(0, 6);
    if (!medicinals.has(code)) medicinals.set(code, { name: r.name ?? `AIC ${r.aic}`, url });
  }
  return [...byIngredient].slice(0, INGREDIENTS_PER_WORD).map(([ingredient, medicinals]) => ({
    ingredient,
    medicinals: [...medicinals.values()].slice(0, MEDICINALS_PER_INGREDIENT),
    others: Math.max(0, medicinals.size - MEDICINALS_PER_INGREDIENT),
  }));
}

/** Un passo trovato, come lo riceve la pagina. */
export interface SourceResult {
  tipo: SourcePassage['tipo'] | 'scheda_tecnica';
  fonte: string;
  titolo: string;
  dove: string | null;
  testo: string | null;
  motivo: string | null;
  data: string | null;
  etichettaData: string | null;
  collegamenti: readonly { etichetta: string; url: string }[];
  evidenze: { titolo: [number, number][]; testo: [number, number][] };
  nota: string | null;
}

const hitResult = (h: SourceHit): SourceResult => ({
  tipo: h.passage.tipo,
  fonte: h.passage.fonte,
  titolo: h.passage.titolo,
  dove: h.passage.dove,
  testo: h.passage.testo,
  motivo: h.passage.motivo,
  data: h.passage.data,
  etichettaData: h.passage.etichettaData,
  collegamenti: h.passage.collegamenti,
  evidenze: h.highlights,
  nota: null,
});

export interface SourceSearchResponse {
  parole: string[];
  /** Le parole che nessuna delle fonti scelte contiene: non hanno contato. */
  nonTrovate: string[];
  gruppi: {
    fonte: SourceGroup;
    titolo: string;
    risultati: SourceResult[];
    /** Quanti altri passi rispondono, oltre quelli mostrati. */
    altri: number;
  }[];
  servizio: string;
  /** Le versioni delle fonti in cui si è cercato. */
  versioni: { titolo: string; etichetta: string; data: string }[];
}

/** Cerca la domanda nelle fonti scelte, alla data. */
export async function searchProgramSources(
  db: Database,
  reference: ReferenceData,
  date: string,
  question: string,
  groups: readonly SourceGroup[],
): Promise<SourceSearchResponse> {
  const { snlg, snlgIndex, rcp } = staticSources();
  const terms: QueryTerm[] = questionTerms(question, await abbreviations(db, reference, date));
  const known = new Set<string>();
  const out: SourceSearchResponse['gruppi'] = [];
  const versions: SourceSearchResponse['versioni'] = [];
  for (const group of SOURCE_GROUPS.filter((g) => groups.includes(g))) {
    if (group === 'atti') {
      const { index, datasets } = await actIndex(db, reference, date);
      const r = searchSources(index, terms, ACT_LIMIT);
      for (const t of terms) if (!r.unknown.includes(t.surface)) known.add(t.surface);
      out.push({
        fonte: group,
        titolo: GROUP_TITLES[group],
        risultati: r.hits.map(hitResult),
        altri: r.total - r.hits.length,
      });
      for (const d of datasets) {
        versions.push({ titolo: d.title, etichetta: 'in vigore dal', data: d.validFrom });
      }
    } else if (group === 'aifa') {
      const sections = rcpSectionsFor(terms, rcp.sezioni);
      const sectionWords = new Set(sections.flatMap((s) => s.parole));
      const drugDatasets = await reference.inEffect('farmaci', date);
      const results: SourceResult[] = [];
      const stems = drugStems(terms, rcp.sezioni).slice(0, DRUG_WORDS);
      for (const term of terms) {
        const key = term.alternatives[0]![0]!;
        if (stems.includes(key)) {
          const found = await rcpIngredients(
            db,
            drugDatasets.map((d) => d.id),
            key,
          );
          if (found.length) known.add(term.surface);
          for (const f of found) {
            results.push({
              tipo: 'scheda_tecnica',
              fonte:
                'Scheda tecnica (riassunto delle caratteristiche del prodotto), Banca Dati Farmaci dell’AIFA',
              titolo: f.ingredient,
              dove: sections.length
                ? sections.map((s) => `sezione ${s.numero} ${s.breve}`).join('; ')
                : null,
              testo: null,
              motivo: AIFA_REASON,
              data: null,
              etichettaData: null,
              collegamenti: f.medicinals.map((m) => ({ etichetta: m.name, url: m.url })),
              evidenze: { titolo: [], testo: [] },
              nota: f.others
                ? `Altri ${f.others} medicinali con lo stesso principio attivo: si trovano in «Farmaci».`
                : null,
            });
          }
        } else if (sections.some((s) => s.parole.some((w) => sectionWords.has(w)))) {
          // Le parole che portano a una sezione contano come trovate.
          if (rcpSectionsFor([term], rcp.sezioni).length) known.add(term.surface);
        }
      }
      out.push({ fonte: group, titolo: GROUP_TITLES[group], risultati: results, altri: 0 });
      for (const d of drugDatasets) {
        versions.push({ titolo: d.title, etichetta: 'in vigore dal', data: d.validFrom });
      }
      versions.push({
        titolo: `${rcp.titolo}: D.Lgs. 219/2006, allegato 2`,
        etichetta: 'letto il',
        data: rcp.fonti[0]!.letto_il,
      });
    } else {
      const r = searchSources(snlgIndex, terms, GUIDELINE_LIMIT);
      for (const t of terms) if (!r.unknown.includes(t.surface)) known.add(t.surface);
      out.push({
        fonte: group,
        titolo: GROUP_TITLES[group],
        risultati: r.hits.map(hitResult),
        altri: r.total - r.hits.length,
      });
      versions.push({ titolo: snlg.titolo, etichetta: 'letto il', data: snlg.fonti[0]!.letto_il });
    }
  }
  return {
    parole: terms.map((t) => t.surface),
    nonTrovate: terms.map((t) => t.surface).filter((w) => !known.has(w)),
    gruppi: out,
    servizio: SOURCE_SEARCH_SERVICE,
    versioni: versions,
  };
}

const ACCENTED = 'ÀÁÂÄÃÈÉÊËÌÍÎÏÒÓÔÖÕÙÚÛÜÇÑàáâäãèéêëìíîïòóôöõùúûüçñ';
const PLAIN = 'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn';

/** Un nome nel database come nameKey: minuscolo, senza accenti, parole separate da uno spazio. */
const nameSql = (column: SQLWrapper): SQL =>
  sql`btrim(regexp_replace(lower(translate(${column}, ${ACCENTED}, ${PLAIN})), '[^a-z0-9]+', ' ', 'g'))`;

/**
 * Se la domanda contiene il nome e il cognome di un paziente dello studio: allora non si cerca. Il
 * cognome da solo no, perché è spesso il nome di una malattia (Crohn, Parkinson).
 */
export async function namesStudioPatient(
  db: Database,
  studioId: string,
  question: string,
): Promise<boolean> {
  const candidates = nameCandidates(question);
  if (!candidates.length) return false;
  const [hit] = await db
    .select({ id: patient.id })
    .from(patient)
    .where(
      and(
        eq(patient.studioId, studioId),
        inArray(nameSql(patient.lastName), candidates),
        inArray(nameSql(patient.firstName), candidates),
      ),
    )
    .limit(1);
  return !!hit;
}
