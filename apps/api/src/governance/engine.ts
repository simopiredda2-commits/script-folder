import { ageAt, MEASURES, measureByKey, measureUnits } from '@mmg/domain';
import {
  influenzaSeasonOf,
  type GovernanceComputation,
  type GovernanceCriterion,
  type GovernanceIndicator,
  type GovernancePopulation,
  type InfluenzaCatalog,
} from '@mmg/reference';
import { and, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../db/client';
import {
  archive,
  clinicalEntry,
  diseaseNetworkDetail,
  labResultDetail,
  measurementDetail,
  patient,
  patientArchiveMove,
  patientChoice,
  problemDetail,
  riskFactorDetail,
  vaccinationDetail,
} from '../db/schema';
import { seasonVaccinations } from '../influenza/report';

/**
 * Il motore dei conteggi del governo clinico (D361, D362). Conta, non elenca: da qui escono solo
 * numeri, per archivio. Le voci riservate contano come le altre, perché nessun dato del singolo
 * paziente esce; le voci annullate no.
 */

type Db = Pick<Database, 'select' | 'selectDistinct' | 'selectDistinctOn'>;

/** Un assistito in carico il giorno del conteggio: solo ciò che serve per contarlo. */
export interface InCareRow {
  patientId: string;
  archiveId: string;
  sex: 'M' | 'F';
  birthDate: string;
}

export interface Count {
  num: number;
  den: number;
}

const move = alias(patientArchiveMove, 'spostamento');

/**
 * L'archivio in cui era il paziente alla fine del giorno: quello da cui è uscito con il primo
 * spostamento dopo quel giorno, se c'è, altrimenti quello di adesso (D240).
 */
const archiveAtDay = (day: string) => sql`coalesce((
  select ${move.fromArchiveId} from ${patientArchiveMove} as ${sql.identifier('spostamento')}
  where ${move.patientId} = ${patient.id}
    and (${move.movedAt} at time zone 'Europe/Rome')::date > ${day}::date
  order by ${move.movedAt}, ${move.id}
  limit 1
), ${patient.archiveId})`;

/** Una scelta del titolare dell'archivio in corso quel giorno: cominciata, non cessata, non annullata. */
const choiceInForce = (day: string) => sql`exists (
  select 1 from ${patientChoice}
  where ${patientChoice.patientId} = ${patient.id}
    and ${patientChoice.doctorUserId} = ${archive.ownerUserId}
    and ${patientChoice.chosenOn} <= ${day}::date
    and (${patientChoice.endedOn} is null or ${patientChoice.endedOn} > ${day}::date)
    and ${patientChoice.annulledAt} is null
)`;

/** Vivo quel giorno: senza data del decesso solo se non è segnato deceduto. */
const aliveOn = (day: string) =>
  or(gt(patient.deceasedOn, day), and(isNull(patient.deceasedOn), ne(patient.status, 'deceased')))!;

const inArchives = (archiveIds: readonly string[], day: string) =>
  and(eq(archive.studioId, patient.studioId), sql`${archiveAtDay(day)} = ${archive.id}`)!;

/**
 * Gli assistiti in carico a un archivio in un giorno (D362): nell'archivio quel giorno, con una
 * scelta in corso del titolare, vivi. Anche i temporanei, finché la loro scelta non è cessata.
 */
export async function inCareAt(
  db: Db,
  archiveIds: readonly string[],
  day: string,
): Promise<InCareRow[]> {
  if (!archiveIds.length) return [];
  return db
    .select({
      patientId: patient.id,
      archiveId: archive.id,
      sex: patient.sex,
      birthDate: patient.birthDate,
    })
    .from(patient)
    .innerJoin(archive, inArchives(archiveIds, day))
    .where(and(inArray(archive.id, [...archiveIds]), aliveOn(day), choiceInForce(day)));
}

/**
 * I pazienti dell'archivio quel giorno senza una scelta del titolare in corso (revocati, o senza
 * scelta registrata): non entrano nei conteggi, e la pagina dice quanti sono. Solo quelli già
 * registrati quel giorno.
 */
export async function withoutChoiceAt(db: Db, archiveId: string, day: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(patient)
    .innerJoin(archive, inArchives([archiveId], day))
    .where(
      and(
        eq(archive.id, archiveId),
        aliveOn(day),
        sql`(${patient.createdAt} at time zone 'Europe/Rome')::date <= ${day}::date`,
        sql`not ${choiceInForce(day)}`,
      ),
    );
  return row?.n ?? 0;
}

/** Gli stessi assistiti come sottoquery: i dati si leggono senza passare migliaia di identificativi. */
function inCareIds(db: Db, archiveIds: readonly string[], day: string) {
  return db
    .select({ id: patient.id })
    .from(patient)
    .innerJoin(archive, inArchives(archiveIds, day))
    .where(and(inArray(archive.id, [...archiveIds]), aliveOn(day), choiceInForce(day)));
}

/** Gli stati di un problema aperto; risolto o inattivo conta solo fino al giorno della risoluzione. */
const OPEN_STATES = ['active', 'recurrent', 'intermittent'] as const;
const CLOSING_STATES = ['resolved', 'inactive'] as const;

export const undot = (code: string) => code.replace('.', '').toUpperCase();

/** Il codice ICD-9-CM del problema: quello scelto dal medico per l'ICD-10-IM (D311), o il suo. */
export const problemIcd9 = sql<string | null>`coalesce(${problemDetail.icd9OutputCode},
    case when ${problemDetail.icdSystem} = 'ICD-9-CM' then ${problemDetail.icdCode} end)`;

/** Il problema è aperto quel giorno: dall'esordio (o dalla data della voce), finché non è risolto. */
export const problemOpenOn = (day: string) =>
  and(
    sql`coalesce(${problemDetail.onsetOn}, ${clinicalEntry.occurredOn}) <= ${day}::date`,
    or(
      and(
        inArray(problemDetail.state, [...OPEN_STATES]),
        or(isNull(problemDetail.resolvedOn), gt(problemDetail.resolvedOn, day)),
      ),
      and(inArray(problemDetail.state, [...CLOSING_STATES]), gt(problemDetail.resolvedOn, day)),
    ),
  );

/**
 * I codici ICD-9-CM dei problemi aperti quel giorno, senza punto: il codice ICD-9-CM scelto dal
 * medico per un problema in ICD-10-IM (D311), o il codice del problema se è in ICD-9-CM. Un
 * problema conta dall'esordio (o dalla data della voce) e finché non è risolto; i sospetti no.
 */
async function openProblemCodes(
  db: Db,
  ids: ReturnType<typeof inCareIds>,
  day: string,
  reservedAllowed = true,
): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ patientId: clinicalEntry.patientId, code: problemIcd9 })
    .from(problemDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, problemDetail.entryId))
    .where(
      and(
        inArray(clinicalEntry.patientId, ids),
        eq(clinicalEntry.status, 'active'),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
        problemOpenOn(day),
      ),
    );
  const out = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.code) continue;
    const list = out.get(r.patientId) ?? [];
    list.push(undot(r.code));
    out.set(r.patientId, list);
  }
  return out;
}

/**
 * La voce della misura porta il nome del parametro («Peso»), non la chiave del catalogo delle
 * misure (`peso`): gli indicatori usano le chiavi, e qui si passa dall'una all'altro.
 */
const MEASURE_LABEL = new Map<string, string>(MEASURES.map((m) => [m.key, m.label]));
const MEASURE_KEY = new Map<string, string>(MEASURES.map((m) => [m.label, m.key]));

/** L'ultima misura di un tipo: il giorno e il valore nell'unità principale del parametro. */
export interface LastMeasure {
  day: string;
  value: number;
}

/** Il valore nell'unità principale: i grammi in chili, i metri in centimetri (D312). */
export function inMainUnit(key: string, value: number, unit: string): number {
  const def = measureByKey(key);
  const alt = def ? measureUnits(def).find((u) => u.unit === unit) : undefined;
  return alt ? value * 10 ** alt.exponent : value;
}

/** L'ultima misura di ogni tipo fino a quel giorno, per paziente, per chiave. */
async function lastMeasurements(
  db: Db,
  ids: ReturnType<typeof inCareIds>,
  day: string,
  keys: readonly string[],
): Promise<Map<string, Map<string, LastMeasure>>> {
  const rows = await db
    .selectDistinctOn([clinicalEntry.patientId, measurementDetail.measure], {
      patientId: clinicalEntry.patientId,
      measure: measurementDetail.measure,
      day: sql<string>`${clinicalEntry.occurredOn}::text`,
      value: measurementDetail.value,
      unit: measurementDetail.unit,
    })
    .from(measurementDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, measurementDetail.entryId))
    .where(
      and(
        inArray(clinicalEntry.patientId, ids),
        eq(clinicalEntry.status, 'active'),
        lte(clinicalEntry.occurredOn, day),
        inArray(
          measurementDetail.measure,
          keys.map((k) => MEASURE_LABEL.get(k) ?? k),
        ),
      ),
    )
    .orderBy(
      clinicalEntry.patientId,
      measurementDetail.measure,
      desc(clinicalEntry.occurredOn),
      desc(clinicalEntry.createdAt),
    );
  const out = new Map<string, Map<string, LastMeasure>>();
  for (const r of rows) {
    const m = out.get(r.patientId) ?? new Map<string, LastMeasure>();
    const key = MEASURE_KEY.get(r.measure) ?? r.measure;
    m.set(key, { day: r.day, value: inMainUnit(key, Number(r.value), r.unit) });
    out.set(r.patientId, m);
  }
  return out;
}

/** Un risultato di laboratorio con il codice LOINC, dal più recente. */
interface LabResult {
  day: string;
  loinc: string;
  value: string;
  unit: string | null;
}

/** I risultati con i codici LOINC dati, dopo `since` e fino a quel giorno, per paziente. */
async function labResults(
  db: Db,
  ids: ReturnType<typeof inCareIds>,
  day: string,
  since: string,
  codes: readonly string[],
): Promise<Map<string, LabResult[]>> {
  const rows = await db
    .select({
      patientId: clinicalEntry.patientId,
      day: sql<string>`${clinicalEntry.occurredOn}::text`,
      loinc: labResultDetail.loincCode,
      value: labResultDetail.value,
      unit: labResultDetail.unit,
    })
    .from(labResultDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, labResultDetail.entryId))
    .where(
      and(
        inArray(clinicalEntry.patientId, ids),
        eq(clinicalEntry.status, 'active'),
        lte(clinicalEntry.occurredOn, day),
        gt(clinicalEntry.occurredOn, since),
        inArray(labResultDetail.loincCode, [...codes]),
      ),
    )
    .orderBy(desc(clinicalEntry.occurredOn), desc(clinicalEntry.createdAt));
  const out = new Map<string, LabResult[]>();
  for (const r of rows) {
    if (!r.loinc) continue;
    const list = out.get(r.patientId) ?? [];
    list.push({ day: r.day, loinc: r.loinc, value: r.value, unit: r.unit });
    out.set(r.patientId, list);
  }
  return out;
}

/** Il nome di una rete senza maiuscole, accenti e punteggiatura: «Gestione integrata del diabete». */
export const networkNameKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Le reti di patologia in corso quel giorno, per paziente (D309): dall'inizio (o dalla data della
 * voce) finché non è conclusa o interrotta; sospesa non conta.
 */
const networkInForce = (day: string, reservedAllowed: boolean) => {
  const d = diseaseNetworkDetail;
  return and(
    eq(clinicalEntry.status, 'active'),
    reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
    sql`coalesce(${d.joinedOn}, ${clinicalEntry.occurredOn}) <= ${day}::date`,
    or(
      and(eq(d.state, 'active'), or(isNull(d.leftOn), gt(d.leftOn, day))),
      and(inArray(d.state, ['completed', 'aborted']), gt(d.leftOn, day)),
    ),
  );
};

async function networksInForce(
  db: Db,
  ids: ReturnType<typeof inCareIds>,
  day: string,
  reservedAllowed = true,
): Promise<Map<string, string[]>> {
  const d = diseaseNetworkDetail;
  const rows = await db
    .select({ patientId: clinicalEntry.patientId, name: d.networkName })
    .from(d)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, d.entryId))
    .where(and(inArray(clinicalEntry.patientId, ids), networkInForce(day, reservedAllowed)));
  const out = new Map<string, string[]>();
  for (const r of rows)
    out.set(r.patientId, [...(out.get(r.patientId) ?? []), networkNameKey(r.name)]);
  return out;
}

/**
 * Da quando ciascun paziente è nella rete di patologia con uno dei nomi, fra quelle in corso quel
 * giorno (D410): il giorno d'ingresso più vecchio, o la data della voce.
 */
export async function networkSince(
  db: Db,
  patientIds: readonly string[],
  day: string,
  names: readonly string[],
  reservedAllowed: boolean,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!patientIds.length) return out;
  const d = diseaseNetworkDetail;
  const rows = await db
    .select({
      patientId: clinicalEntry.patientId,
      name: d.networkName,
      since: sql<string>`coalesce(${d.joinedOn}, ${clinicalEntry.occurredOn})::text`,
    })
    .from(d)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, d.entryId))
    .where(
      and(inArray(clinicalEntry.patientId, [...patientIds]), networkInForce(day, reservedAllowed)),
    );
  const wanted = names.map(networkNameKey);
  for (const r of rows) {
    if (!wanted.includes(networkNameKey(r.name))) continue;
    const before = out.get(r.patientId);
    if (!before || r.since < before) out.set(r.patientId, r.since);
  }
  return out;
}

/** Chi ha il fumo registrato fino a quel giorno, come «fuma» o «non fuma» (D284): «non noto» non conta. */
async function smokingRecorded(
  db: Db,
  ids: ReturnType<typeof inCareIds>,
  day: string,
): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ patientId: clinicalEntry.patientId })
    .from(riskFactorDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, riskFactorDetail.entryId))
    .where(
      and(
        inArray(clinicalEntry.patientId, ids),
        eq(clinicalEntry.status, 'active'),
        lte(clinicalEntry.occurredOn, day),
        inArray(riskFactorDetail.smokingStatus, ['yes', 'no']),
      ),
    );
  return new Set(rows.map((r) => r.patientId));
}

/** Chi è vaccinato contro l'influenza nella stagione fino a quel giorno, da chiunque (D354). */
async function fluVaccinated(
  db: Db,
  ids: ReturnType<typeof inCareIds>,
  day: string,
  season: string,
): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ patientId: clinicalEntry.patientId })
    .from(vaccinationDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, vaccinationDetail.entryId))
    .where(
      and(
        inArray(clinicalEntry.patientId, ids),
        eq(clinicalEntry.status, 'active'),
        lte(clinicalEntry.occurredOn, day),
        eq(vaccinationDetail.influenzaSeason, season),
      ),
    );
  return new Set(rows.map((r) => r.patientId));
}

interface Facts {
  problems: Map<string, string[]>;
  measures: Map<string, Map<string, LastMeasure>>;
  smoking: Set<string>;
  flu: Set<string>;
  networks: Map<string, string[]>;
  labs: Map<string, LabResult[]>;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Lo stesso giorno di tanti mesi prima (l'ultimo del mese, se quel giorno non c'è). */
export function monthsBefore(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) - months;
  const yy = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${pad(mm)}-${pad(Math.min(d, last))}`;
}

function hasProblem(facts: Facts, patientId: string, prefixes: readonly string[]): boolean {
  const codes = facts.problems.get(patientId);
  if (!codes) return false;
  const wanted = prefixes.map(undot);
  return codes.some((c) => wanted.some((p) => c.startsWith(p)));
}

/**
 * Nella popolazione dell'indicatore: età compiuta il giorno del conteggio, sesso, problemi aperti
 * (uno dei codici, anche uno del secondo elenco, nessuno degli esclusi), rete di patologia.
 */
function inPopulation(row: InCareRow, pop: GovernancePopulation, day: string, facts: Facts) {
  const age = ageAt(row.birthDate, day);
  const id = row.patientId;
  if (pop.eta_min !== undefined && age < pop.eta_min) return false;
  if (pop.eta_max !== undefined && age > pop.eta_max) return false;
  if (pop.sesso !== undefined && row.sex !== pop.sesso) return false;
  if (pop.problema_icd9 && !hasProblem(facts, id, pop.problema_icd9)) return false;
  if (pop.anche_problema_icd9 && !hasProblem(facts, id, pop.anche_problema_icd9)) return false;
  if (pop.escludi_problema_icd9 && hasProblem(facts, id, pop.escludi_problema_icd9)) return false;
  if (pop.rete_di_patologia) {
    const wanted = pop.rete_di_patologia.nomi.map(networkNameKey);
    if (!(facts.networks.get(id) ?? []).some((n) => wanted.includes(n))) return false;
  }
  return true;
}

/** Un risultato che è un numero, con la virgola o con il punto; «< 5» o «positivo» no. */
export function labNumber(value: string): number | null {
  return /^\s*\d+(?:[.,]\d+)?\s*$/.test(value) ? Number(value.trim().replace(',', '.')) : null;
}
/** L'unità senza spazi e senza maiuscole, per confrontare quella del referto con quella scritta. */
export const unitKey = (unit: string | null) => (unit ?? '').replace(/\s+/g, '').toLowerCase();

/**
 * Il criterio: per le misure, tutte quelle dell'elenco, registrate nei mesi prima del giorno; per
 * gli esami, almeno un gruppo con tutti i suoi esami; per l'ultimo esame e le ultime misure, il
 * valore più recente dei mesi prima del giorno, fino alla soglia compresa.
 */
function meets(row: InCareRow, criterion: GovernanceCriterion, day: string, facts: Facts) {
  const labs = () => facts.labs.get(row.patientId) ?? [];
  switch (criterion.tipo) {
    case 'vaccinazione_stagione':
      return facts.flu.has(row.patientId);
    case 'fumo':
      return facts.smoking.has(row.patientId);
    case 'problema_icd9':
      return hasProblem(facts, row.patientId, criterion.codici);
    case 'misura': {
      const since = monthsBefore(day, criterion.mesi);
      const last = facts.measures.get(row.patientId);
      return criterion.misure.every((k) => (last?.get(k)?.day ?? '') > since);
    }
    case 'popolazione':
      return inPopulation(row, criterion.popolazione, day, facts);
    case 'esami': {
      const since = monthsBefore(day, criterion.mesi);
      const recent = labs().filter((l) => l.day > since);
      return criterion.uno_fra.some((group) =>
        group.every((e) => recent.some((l) => e.loinc.includes(l.loinc))),
      );
    }
    case 'ultimo_esame': {
      const since = monthsBefore(day, criterion.mesi);
      const last = labs().find((l) => l.day > since && criterion.esame.loinc.includes(l.loinc));
      if (!last) return false;
      const rule = criterion.fino_a.find(
        (r) => r.loinc.includes(last.loinc) && unitKey(r.unita) === unitKey(last.unit),
      );
      const value = labNumber(last.value);
      return !!rule && value !== null && value <= rule.valore;
    }
    case 'ultime_misure': {
      const since = monthsBefore(day, criterion.mesi);
      const last = facts.measures.get(row.patientId);
      return criterion.fino_a.every((r) => {
        const m = last?.get(r.misura);
        return !!m && m.day > since && m.value <= r.valore;
      });
    }
  }
}

type Quota = Extract<GovernanceComputation, { tipo: 'quota' }>;

function countQuota(rows: readonly InCareRow[], calc: Quota, day: string, facts: Facts): Count {
  let num = 0;
  let den = 0;
  for (const r of rows) {
    if (!inPopulation(r, calc.popolazione, day, facts)) continue;
    den++;
    if (meets(r, calc.criterio, day, facts)) num++;
  }
  return { num, den };
}

/**
 * La categoria nell'elenco dei vaccinati per il portale (D354): sulle vaccinazioni della stagione
 * fatte nell'archivio fino a quel giorno, all'età in cui l'accordo della regione la chiede.
 */
async function categoryCount(
  db: Db,
  archiveId: string,
  season: string,
  day: string,
  influenza: InfluenzaCatalog,
): Promise<Count> {
  const upTo = influenza.elenco?.categoria_fino_a_anni ?? null;
  if (upTo === null) return { num: 0, den: 0 };
  const rows = await seasonVaccinations(db, archiveId, season, influenza, true);
  const due = rows.filter((r) => r.data <= day && r.eta <= upTo);
  return { num: due.filter((r) => r.categoria).length, den: due.length };
}

export interface ArchiveCounts {
  /** Assistiti in carico il giorno del conteggio. */
  assistiti: number;
  conteggi: Map<string, Count>;
}

/**
 * Conta gli indicatori per ogni archivio, il giorno dato: chi è in carico, poi i dati che gli
 * indicatori chiedono, letti una volta per tutti gli archivi. Gli indicatori senza calcolo («da
 * completare») non si contano.
 */
export async function countIndicators(
  db: Db,
  archiveIds: readonly string[],
  day: string,
  indicators: readonly GovernanceIndicator[],
  influenza: InfluenzaCatalog,
): Promise<Map<string, ArchiveCounts>> {
  const season = influenzaSeasonOf(day);
  const quotas = indicators.flatMap((i) =>
    i.calcolo?.tipo === 'quota' ? [{ id: i.id, calc: i.calcolo }] : [],
  );
  // Che cosa leggere: solo i dati che gli indicatori chiedono.
  const measureKeys = new Set<string>();
  const labCodes = new Set<string>();
  let labMonths = 0;
  let problems = false;
  let networks = false;
  let smoking = false;
  let flu = false;
  const population = (p: GovernancePopulation) => {
    if (p.problema_icd9 || p.anche_problema_icd9 || p.escludi_problema_icd9) problems = true;
    if (p.rete_di_patologia) networks = true;
  };
  for (const { calc } of quotas) {
    population(calc.popolazione);
    const c = calc.criterio;
    if (c.tipo === 'problema_icd9') problems = true;
    if (c.tipo === 'popolazione') population(c.popolazione);
    if (c.tipo === 'misura') c.misure.forEach((k) => measureKeys.add(k));
    if (c.tipo === 'ultime_misure') c.fino_a.forEach((r) => measureKeys.add(r.misura));
    if (c.tipo === 'esami' || c.tipo === 'ultimo_esame') {
      const exams = c.tipo === 'esami' ? c.uno_fra.flat() : [c.esame];
      exams.forEach((e) => e.loinc.forEach((code) => labCodes.add(code)));
      labMonths = Math.max(labMonths, c.mesi);
    }
    if (c.tipo === 'fumo') smoking = true;
    if (c.tipo === 'vaccinazione_stagione') flu = true;
  }
  const rows = await inCareAt(db, archiveIds, day);
  const ids = inCareIds(db, archiveIds, day);
  const facts: Facts = {
    problems: problems ? await openProblemCodes(db, ids, day) : new Map<string, string[]>(),
    measures: measureKeys.size
      ? await lastMeasurements(db, ids, day, [...measureKeys])
      : new Map<string, Map<string, LastMeasure>>(),
    smoking: smoking ? await smokingRecorded(db, ids, day) : new Set(),
    flu: flu ? await fluVaccinated(db, ids, day, season) : new Set(),
    networks: networks ? await networksInForce(db, ids, day) : new Map<string, string[]>(),
    labs: labCodes.size
      ? await labResults(db, ids, day, monthsBefore(day, labMonths), [...labCodes])
      : new Map<string, LabResult[]>(),
  };
  const out = new Map<string, ArchiveCounts>();
  for (const archiveId of archiveIds) {
    const own = rows.filter((r) => r.archiveId === archiveId);
    const conteggi = new Map<string, Count>();
    for (const { id, calc } of quotas) conteggi.set(id, countQuota(own, calc, day, facts));
    for (const i of indicators)
      if (i.calcolo?.tipo === 'categoria_vaccinati')
        conteggi.set(i.id, await categoryCount(db, archiveId, season, day, influenza));
    out.set(archiveId, { assistiti: own.length, conteggi });
  }
  return out;
}

/**
 * Gli assistiti in carico all'archivio quel giorno nella popolazione, per la scheda per paziente
 * (D410). Senza le voci riservate, se chi guarda non le legge: un problema o una rete riservati
 * non portano il paziente nella scheda; un problema escluso, anche riservato, lo tiene fuori per
 * tutti, senza dire perché.
 */
export async function populationAt(
  db: Db,
  archiveId: string,
  day: string,
  pop: GovernancePopulation,
  reservedAllowed: boolean,
): Promise<InCareRow[]> {
  const rows = await inCareAt(db, [archiveId], day);
  if (!rows.length) return [];
  const ids = inCareIds(db, [archiveId], day);
  const anyProblem = !!(pop.problema_icd9 || pop.anche_problema_icd9 || pop.escludi_problema_icd9);
  const all = anyProblem ? await openProblemCodes(db, ids, day) : new Map<string, string[]>();
  const visible =
    anyProblem && !reservedAllowed ? await openProblemCodes(db, ids, day, false) : all;
  const networks = pop.rete_di_patologia
    ? await networksInForce(db, ids, day, reservedAllowed)
    : new Map<string, string[]>();
  const facts = (problems: Map<string, string[]>): Facts => ({
    problems,
    networks,
    measures: new Map(),
    smoking: new Set(),
    flu: new Set(),
    labs: new Map(),
  });
  const included: GovernancePopulation = { ...pop, escludi_problema_icd9: undefined };
  const excluded = pop.escludi_problema_icd9;
  return rows.filter(
    (r) =>
      inPopulation(r, included, day, facts(visible)) &&
      !(excluded && hasProblem(facts(all), r.patientId, excluded)),
  );
}

/**
 * I dati per la ricerca dei pazienti con i criteri del medico (D392): i problemi aperti e le ultime
 * misure degli assistiti in carico, letti come per i conteggi. La ricerca elenca i nomi: la fa solo
 * il titolare dell'archivio, che legge anche le voci riservate, e così le riservate contano come le
 * altre.
 */
export async function searchFacts(
  db: Db,
  archiveIds: readonly string[],
  day: string,
  needs: { problems: boolean; measureKeys: readonly string[] },
): Promise<Pick<Facts, 'problems' | 'measures'>> {
  const ids = inCareIds(db, archiveIds, day);
  return {
    problems: needs.problems ? await openProblemCodes(db, ids, day) : new Map<string, string[]>(),
    measures: needs.measureKeys.length
      ? await lastMeasurements(db, ids, day, needs.measureKeys)
      : new Map<string, Map<string, LastMeasure>>(),
  };
}

/** Nella popolazione: età compiuta, sesso e problemi aperti, come per gli indicatori (D392). */
export function matchesPopulation(
  row: InCareRow,
  pop: GovernancePopulation,
  day: string,
  facts: Pick<Facts, 'problems'>,
): boolean {
  return inPopulation(row, pop, day, {
    problems: facts.problems,
    measures: new Map(),
    smoking: new Set(),
    flu: new Set(),
    networks: new Map(),
    labs: new Map(),
  });
}

/** La quota in percentuale; nessun valore se non c'è nessuno da contare. */
export const percent = (c: Count): number | null => (c.den > 0 ? (c.num / c.den) * 100 : null);

/** La mediana: il valore di mezzo, o la media dei due di mezzo. */
export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}
