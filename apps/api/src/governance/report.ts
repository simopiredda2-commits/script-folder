import {
  governanceAreaTitle,
  governanceDeclaration,
  governanceIndicatorsFor,
  governancePeriod,
  governancePeriodLabel,
  governancePoints,
  governanceScoreBand,
  governanceSheetPeriod,
  governanceScoreStatus,
  governanceStatus,
  italianDate,
  type GovernanceArea,
  influenzaListDeadline,
  influenzaSeasonOf,
  type GovernanceCatalog,
  type GovernanceIndicator,
  type GovernanceStatus,
  type InfluenzaCatalog,
} from '@mmg/reference';
import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Database } from '../db/client';
import { aft, aftMember, archive } from '../db/schema';
import { byCare, monthVisits } from '../home-care/report';
import { studioHomeCareCatalog } from '../home-care/catalog';
import { seasonVaccinations } from '../influenza/report';
import { monthRows, reportDeadline } from '../ppip/service';
import {
  countIndicators,
  median,
  percent,
  populationAt,
  withoutChoiceAt,
  type ArchiveCounts,
  type Count,
} from './engine';
import { sentPatientIds } from './integrated-care';

/**
 * Il confronto con l'AFT si mostra solo con almeno tre medici che condividono i conteggi e hanno
 * assistiti da contare: con due, la mediana e l'insieme direbbero il valore dell'altro (D361).
 */
export const AFT_MIN_DOCTORS = 3;

export interface AftView {
  nome: string;
  /** Il titolare dell'archivio condivide i suoi conteggi: senza, il confronto non si vede. */
  condivido: boolean;
  /** I medici dell'AFT che condividono, il titolare compreso. */
  medici: number;
}

export interface IndicatorView {
  id: string;
  titolo: string;
  codici: string | null;
  tipo: GovernanceIndicator['tipo'];
  cheCosaMisura: string;
  chiSiConta: string;
  suQualiAssistiti: string;
  periodo: string;
  fonte: string;
  autore: string;
  nota: string | null;
  daCompletare: string | null;
  formato: GovernanceIndicator['formato'];
  scala: number;
  soglie: { valore: number; etichetta: string }[];
  fasce: { finoA: number; testo: string; compenso: string | null }[];
  numeratore: number | null;
  denominatore: number | null;
  /** In percentuale; vuoto se non c'è nessuno da contare o se l'indicatore è da completare. */
  valore: number | null;
  stato: GovernanceStatus | null;
  aft: { mediana: number | null; insieme: number | null; medici: number } | null;
  /** I punti dell'indicatore, se la fonte li dà: tutti dalla soglia in su (D365). */
  punti: { ottenuti: number; possibili: number; soglia: number } | null;
}

/** Il punteggio dell'area: la somma dei punti, la fascia e la media del gruppo (D365). */
export interface ScoreView {
  totale: number;
  massimo: number;
  stato: GovernanceStatus | null;
  /** Le fasce della fonte, con gli importi come stampati: del medico e del gruppo del periodo. */
  fasce: { da: number; a: number; individuali: string | null; gruppo: string | null }[];
  /** Il gruppo del periodo per la fonte: «équipe», «AFT». */
  nomeGruppo: string | null;
  /**
   * La media dei punteggi dei medici dell'AFT che condividono i conteggi, con la sua fascia, da tre
   * medici; solo nei periodi in cui il gruppo della fonte è l'AFT.
   */
  gruppo: {
    nome: string;
    media: number | null;
    medici: number;
    fascia: { da: number; a: number } | null;
  } | null;
}

export interface AreaView {
  id: string;
  titolo: string;
  fonte: string;
  nota: string | null;
  indicatori: IndicatorView[];
  /** La scheda per paziente dell'area, se c'è (D410): il periodo in corso e quando si manda. */
  scheda: { titolo: string; periodo: string; entroIl: string } | null;
  periodo: {
    dal: string;
    al: string;
    testo: string;
    gruppo: string;
    /** Se nel periodo il punteggio di gruppo è la media dei medici dell'AFT. */
    mediaAft: boolean;
    fonte: string;
  } | null;
  punteggio: ScoreView | null;
}

export interface DeadlineView {
  id: string;
  titolo: string;
  entroIl: string | null;
  conteggio: string;
  fonte: string;
  /** Qualcosa da sistemare prima dell'invio (per esempio categorie mancanti). */
  avviso: boolean;
}

export interface GovernanceReport {
  archivio: { id: string; nome: string };
  al: string;
  stagione: string;
  catalogo: string;
  assistiti: number;
  senzaScelta: number;
  aft: AftView | null;
  aree: AreaView[];
  scadenze: DeadlineView[];
}

const MONTHS = [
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
const monthIt = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** Il mese prima. */
function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** Il mese il cui invio scade per primo dal giorno dato: quello prima, finché la sua scadenza non è passata. */
function dueMonth(day: string, dueDay: number): string {
  const month = day.slice(0, 7);
  return Number(day.slice(8, 10)) <= dueDay ? previousMonth(month) : month;
}

interface Peers {
  nome: string;
  condivido: boolean;
  /** Gli archivi di ogni medico che condivide, il titolare compreso. */
  archivi: Map<string, string[]>;
}

/**
 * L'AFT del titolare dell'archivio, se ne fa parte, e i medici che condividono i conteggi (D361):
 * solo numeri, e solo con il consenso di ciascuno, dato nella pagina dell'AFT.
 */
async function aftPeers(db: Database, ownerUserId: string): Promise<Peers | null> {
  const open = and(
    isNotNull(aftMember.joinedAt),
    isNull(aftMember.leftAt),
    isNull(aftMember.declinedAt),
  );
  const [own] = await db
    .select({ aftId: aftMember.aftId, nome: aft.name, condivido: aftMember.sharesCounts })
    .from(aftMember)
    .innerJoin(aft, eq(aft.id, aftMember.aftId))
    .where(and(eq(aftMember.userId, ownerUserId), open))
    .orderBy(asc(aftMember.joinedAt))
    .limit(1);
  if (!own) return null;
  const archivi = new Map<string, string[]>();
  if (!own.condivido) return { nome: own.nome, condivido: false, archivi };
  const rows = await db
    .select({ userId: aftMember.userId, archiveId: archive.id })
    .from(aftMember)
    .innerJoin(archive, eq(archive.ownerUserId, aftMember.userId))
    .where(and(eq(aftMember.aftId, own.aftId), open, eq(aftMember.sharesCounts, true)));
  for (const r of rows) archivi.set(r.userId, [...(archivi.get(r.userId) ?? []), r.archiveId]);
  return { nome: own.nome, condivido: true, archivi };
}

/** I conteggi di un medico: la somma dei suoi archivi. */
function doctorCount(
  counts: Map<string, ArchiveCounts>,
  archiveIds: readonly string[],
  id: string,
) {
  const sum: Count = { num: 0, den: 0 };
  for (const a of archiveIds) {
    const c = counts.get(a)?.conteggi.get(id);
    if (c) {
      sum.num += c.num;
      sum.den += c.den;
    }
  }
  return sum;
}

function indicatorView(
  i: GovernanceIndicator,
  count: Count | undefined,
  aftValues: IndicatorView['aft'],
): IndicatorView {
  const valore = count ? percent(count) : null;
  const points = count && i.calcolo ? governancePoints(i, valore) : null;
  return {
    id: i.id,
    titolo: i.titolo,
    codici: i.codici ?? null,
    tipo: i.tipo,
    cheCosaMisura: i.che_cosa_misura,
    chiSiConta: i.chi_si_conta,
    suQualiAssistiti: i.su_quali_assistiti,
    periodo: i.periodo,
    fonte: i.fonte,
    autore: i.autore,
    nota: i.nota ?? null,
    daCompletare: i.da_completare,
    formato: i.formato,
    scala: i.scala,
    soglie: i.soglie.map((s) => ({ valore: s.valore, etichetta: s.etichetta })),
    fasce: i.fasce.map((f) => ({ finoA: f.fino_a, testo: f.testo, compenso: f.compenso })),
    numeratore: count ? count.num : null,
    denominatore: count ? count.den : null,
    valore,
    stato: count && valore !== null ? governanceStatus(i, valore, count.den - count.num) : null,
    aft: aftValues,
    punti:
      points !== null && i.punteggio
        ? { ottenuti: points, possibili: i.punteggio.punti, soglia: i.punteggio.soglia }
        : null,
  };
}

/**
 * Il punteggio di un'area per l'archivio, con la fascia; la media dei medici dell'AFT che
 * condividono, se nel periodo il gruppo della fonte è l'AFT, da tre medici con assistiti contati.
 */
function areaScore(
  area: GovernanceArea,
  indicators: readonly GovernanceIndicator[],
  views: readonly IndicatorView[],
  period: ReturnType<typeof governancePeriod>,
  peers: Peers | null,
  peerCounts: Map<string, ArchiveCounts>,
): ScoreView | null {
  if (!area.punteggio) return null;
  const totale = views.reduce((s, i) => s + (i.punti?.ottenuti ?? 0), 0);
  let gruppo: ScoreView['gruppo'] = null;
  if (peers?.condivido && period?.media_aft) {
    const scored = indicators.filter((i) => i.punteggio && i.calcolo);
    const totals = [...peers.archivi.values()].flatMap((ids) => {
      const counts = scored.map((i) => ({ i, c: doctorCount(peerCounts, ids, i.id) }));
      if (!counts.some(({ c }) => c.den > 0)) return [];
      return [counts.reduce((s, { i, c }) => s + (governancePoints(i, percent(c)) ?? 0), 0)];
    });
    const media =
      totals.length >= AFT_MIN_DOCTORS ? totals.reduce((s, t) => s + t, 0) / totals.length : null;
    gruppo = {
      nome: peers.nome,
      media,
      medici: totals.length,
      fascia: media === null ? null : governanceScoreBand(area, media),
    };
  }
  return {
    totale,
    massimo: area.punteggio.massimo,
    stato: governanceScoreStatus(area, totale),
    fasce: area.punteggio.fasce.map((f) => ({
      da: f.da,
      a: f.a,
      individuali: f.individuali,
      gruppo: f.gruppo,
    })),
    nomeGruppo: period?.gruppo ?? null,
    gruppo,
  };
}

/** Le scadenze della rendicontazione dell'archivio: la prossima per ciascun invio, con i conteggi. */
async function deadlines(
  db: Database,
  studioId: string,
  archiveId: string,
  day: string,
  influenza: InfluenzaCatalog,
): Promise<DeadlineView[]> {
  const out: DeadlineView[] = [];
  // Prestazioni aggiuntive: la distinta del mese entro il 15 del mese dopo (ACN, allegato 6).
  const ppipMonth = dueMonth(day, 15);
  const ppip = await monthRows(db, archiveId, ppipMonth);
  const sent = ppip.filter((r) => r.inviata).length;
  out.push({
    id: 'prestazioni-aggiuntive',
    titolo: `Distinta delle prestazioni aggiuntive di ${monthIt(ppipMonth)}`,
    entroIl: reportDeadline(ppipMonth),
    conteggio: ppip.length
      ? `${ppip.length} ${ppip.length === 1 ? 'prestazione' : 'prestazioni'}, ${sent} ${sent === 1 ? 'inviata' : 'inviate'}`
      : 'Nessuna prestazione registrata',
    fonte: 'accordo collettivo nazionale, allegato 6, comma 4',
    avviso: false,
  });
  // Accessi a domicilio: il riepilogo di ogni assistenza che lo chiede, entro il giorno del catalogo.
  const care = await studioHomeCareCatalog(db, studioId);
  const days = [
    ...new Set(
      care.riepiloghi.flatMap((r) => (r.entro_il_giorno === null ? [] : [r.entro_il_giorno])),
    ),
  ];
  for (const dueDay of days) {
    const month = dueMonth(day, dueDay);
    const groups = byCare(await monthVisits(db, archiveId, month), care, month);
    for (const g of groups) {
      const summary = care.riepiloghi.find((r) => r.assistenza === g.codice);
      if (!g.riepilogo || summary?.entro_il_giorno !== dueDay) continue;
      out.push({
        id: `accessi-${g.codice}`,
        titolo: `Riepilogo degli accessi di ${monthIt(month)}: ${g.nome}`,
        entroIl: g.riepilogo.entroIl,
        conteggio: `${g.accessi} ${g.accessi === 1 ? 'accesso' : 'accessi'}`,
        fonte: g.riepilogo.fonte,
        avviso: false,
      });
    }
  }
  // Vaccinazione antinfluenzale: l'elenco della stagione, se l'accordo della regione lo chiede.
  const list = influenza.elenco;
  if (list) {
    const season = influenzaSeasonOf(day);
    const rows = (await seasonVaccinations(db, archiveId, season, influenza, true)).filter(
      (r) => r.data <= day,
    );
    const missing = rows.filter((r) => r.categoriaMancante).length;
    out.push({
      id: 'vaccinati-antinfluenzali',
      titolo: `Elenco dei vaccinati contro l'influenza, stagione ${season}`,
      entroIl: influenzaListDeadline(season, list),
      conteggio: `${rows.length} ${rows.length === 1 ? 'vaccinato' : 'vaccinati'}${missing ? `, ${missing} senza categoria` : ''}`,
      fonte: list.fonte,
      avviso: missing > 0,
    });
  }
  return out.sort((a, b) => (a.entroIl ?? '9999').localeCompare(b.entroIl ?? '9999'));
}

/**
 * Il cruscotto del governo clinico di un archivio a una data (D360, D361): le aree e gli
 * indicatori del catalogo della regione, contati sugli assistiti in carico quel giorno, con lo
 * stato dalle soglie, il confronto con l'AFT se il titolare condivide e le scadenze. Solo numeri.
 */
export async function governanceReport(
  db: Database,
  input: {
    studioId: string;
    archive: { id: string; name: string; ownerUserId: string };
    day: string;
    catalog: GovernanceCatalog;
    influenza: InfluenzaCatalog;
  },
): Promise<GovernanceReport> {
  const { archive: a, day, catalog, influenza } = input;
  const season = influenzaSeasonOf(day);
  const indicators = governanceIndicatorsFor(catalog, season);
  const own = await countIndicators(db, [a.id], day, indicators, influenza);
  const peers = await aftPeers(db, a.ownerUserId);
  const comparable = indicators.filter((i) => i.confronto_aft && i.calcolo);
  let peerCounts = new Map<string, ArchiveCounts>();
  if (peers?.condivido) {
    const others = [...peers.archivi.values()].flat().filter((id) => id !== a.id);
    peerCounts = await countIndicators(db, others, day, comparable, influenza);
  }
  for (const [id, c] of own) peerCounts.set(id, c);
  const mine = own.get(a.id)!;
  const year = Number(day.slice(0, 4));
  const aree: AreaView[] = catalog.aree.map((area) => {
    const inArea = indicators.filter((i) => i.area === area.id);
    const period = governancePeriod(area, day);
    const views = inArea.map((i) => {
      let aftValues: IndicatorView['aft'] = null;
      if (peers?.condivido && comparable.includes(i)) {
        const perDoctor = [...peers.archivi.values()].map((ids) =>
          doctorCount(peerCounts, ids, i.id),
        );
        const counted = perDoctor.filter((c) => c.den > 0);
        const enough = counted.length >= AFT_MIN_DOCTORS;
        const total = counted.reduce((s, c) => ({ num: s.num + c.num, den: s.den + c.den }), {
          num: 0,
          den: 0,
        });
        aftValues = {
          mediana: enough ? median(counted.map((c) => percent(c)!)) : null,
          insieme: enough ? percent(total) : null,
          medici: counted.length,
        };
      }
      return indicatorView(i, mine.conteggi.get(i.id), aftValues);
    });
    const sheet = governanceSheetPeriod(area, day);
    return {
      id: area.id,
      titolo: governanceAreaTitle(area, year, season),
      fonte: area.fonte,
      nota: area.nota,
      indicatori: views,
      scheda:
        sheet && area.scheda
          ? {
              titolo: area.scheda.titolo,
              periodo: governancePeriodLabel(sheet.periodo),
              entroIl: sheet.entroIl,
            }
          : null,
      periodo: period
        ? {
            dal: period.dal,
            al: period.al,
            testo: governancePeriodLabel(period),
            gruppo: period.gruppo,
            mediaAft: period.media_aft,
            fonte: period.fonte,
          }
        : null,
      punteggio: areaScore(area, inArea, views, period, peers, peerCounts),
    };
  });
  // La dichiarazione del punteggio delle aree che la chiedono, con il punteggio di quel giorno.
  const declarations: DeadlineView[] = catalog.aree.flatMap((area) => {
    const due = governanceDeclaration(area, day);
    const score = aree.find((x) => x.id === area.id)?.punteggio;
    if (!due || !area.dichiarazione) return [];
    return [
      {
        id: `dichiarazione-${area.id}`,
        titolo: `${area.dichiarazione.titolo}, periodo ${governancePeriodLabel(due.periodo)}`,
        entroIl: due.entroIl,
        // Il punteggio di oggi finché i dati da dichiarare non sono passati; poi il giorno dei dati,
        // che il conteggio a quella data dà.
        conteggio:
          day > due.datiAl
            ? `Si dichiara con i dati al ${italianDate(due.datiAl)}: il conteggio a quel giorno li dà`
            : `Punteggio al ${italianDate(day)}: ${score ? `${score.totale} su ${score.massimo}` : 'nessuno'}; si dichiara con i dati al ${italianDate(due.datiAl)}`,
        fonte: area.dichiarazione.fonte,
        avviso: false,
      },
    ];
  });
  // La scheda per paziente delle aree che l'hanno (D410), da mandare entro il giorno della fonte:
  // quanti pazienti ha oggi e quanti hanno la scheda del periodo accolta. Solo numeri.
  const sheets: DeadlineView[] = [];
  for (const area of catalog.aree) {
    const sp = governanceSheetPeriod(area, day);
    if (!sp || !area.scheda) continue;
    const rows = await populationAt(db, a.id, sp.al, area.scheda.popolazione, true);
    const sent = await sentPatientIds(db, a.id, area.id, sp.periodo.dal);
    const n = rows.length;
    const m = rows.filter((r) => sent.has(r.patientId)).length;
    sheets.push({
      id: `scheda-${area.id}`,
      titolo: `${area.scheda.titolo}, periodo ${governancePeriodLabel(sp.periodo)}`,
      entroIl: sp.entroIl,
      conteggio: `${n} ${n === 1 ? 'paziente' : 'pazienti'}, ${m} con la scheda inviata`,
      fonte: area.scheda.fonte,
      avviso: false,
    });
  }
  return {
    archivio: { id: a.id, nome: a.name },
    al: day,
    stagione: season,
    catalogo: catalog.versione,
    assistiti: mine.assistiti,
    senzaScelta: await withoutChoiceAt(db, a.id, day),
    aft: peers
      ? { nome: peers.nome, condivido: peers.condivido, medici: peers.archivi.size }
      : null,
    aree,
    scadenze: [
      ...(await deadlines(db, input.studioId, a.id, day, influenza)),
      ...declarations,
      ...sheets,
    ].sort((x, y) => (x.entroIl ?? '9999').localeCompare(y.entroIl ?? '9999')),
  };
}

const decimal = (v: number | null) => (v === null ? null : v.toFixed(1).replace('.', ','));

/**
 * Le righe del CSV per l'ASL: solo numeri, uno per indicatore, con la fonte e la versione; per le
 * aree con il punteggio, una riga in più con il totale, la fascia e la media del gruppo (D365).
 */
export function governanceCsvRows(report: GovernanceReport): Record<string, unknown>[] {
  return report.aree.flatMap((area) => [
    ...area.indicatori.map((i) => ({
      archivio: report.archivio.nome,
      al: report.al,
      area: area.titolo,
      indicatore: i.titolo,
      codici: i.codici,
      numeratore: i.numeratore,
      denominatore: i.denominatore,
      percentuale: decimal(i.valore),
      stato: i.daCompletare ? `da completare: ${i.daCompletare}` : (i.stato?.testo ?? null),
      mediana_aft: decimal(i.aft?.mediana ?? null),
      aft_insieme: decimal(i.aft?.insieme ?? null),
      punti: i.punti?.ottenuti ?? null,
      punti_possibili: i.punti?.possibili ?? null,
      media_punti_aft: null,
      fonte: i.fonte,
      catalogo: report.catalogo,
    })),
    ...(area.punteggio
      ? [
          {
            archivio: report.archivio.nome,
            al: report.al,
            area: area.titolo,
            indicatore: area.periodo
              ? `Punteggio dell’area, periodo ${area.periodo.testo}`
              : 'Punteggio dell’area',
            codici: null,
            numeratore: null,
            denominatore: null,
            percentuale: null,
            stato: area.punteggio.stato?.testo ?? null,
            mediana_aft: null,
            aft_insieme: null,
            punti: area.punteggio.totale,
            punti_possibili: area.punteggio.massimo,
            media_punti_aft: decimal(area.punteggio.gruppo?.media ?? null),
            fonte: area.fonte,
            catalogo: report.catalogo,
          },
        ]
      : []),
  ]);
}

export const GOVERNANCE_CSV_COLUMNS = [
  'archivio',
  'al',
  'area',
  'indicatore',
  'codici',
  'numeratore',
  'denominatore',
  'percentuale',
  'stato',
  'mediana_aft',
  'aft_insieme',
  'punti',
  'punti_possibili',
  'media_punti_aft',
  'fonte',
  'catalogo',
];
