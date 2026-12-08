import { measureByKey, MEASURES } from '@mmg/domain';
import type {
  IntegratedCarePortal,
  IntegratedCareResult,
  IntegratedCareSheet,
  ServiceAuth,
} from '@mmg/integrations';
import {
  governancePeriodLabel,
  governanceSheetPeriod,
  type GovernanceArea,
  type GovernanceCatalog,
  type GovernanceSheet,
  type GovernanceSheetField,
  type GovernanceSheetHeader,
} from '@mmg/reference';
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { secondsText } from '../admin/studio-service';
import { logAccessForPatients } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import {
  appUser,
  archive,
  clinicalEntry,
  doctorProfile,
  integratedCareSending,
  integratedCareValue,
  labResultDetail,
  measurementDetail,
  patient,
  problemDetail,
  riskFactorDetail,
  therapy,
} from '../db/schema';
import { withActor } from '../db/tx';
import { HttpError } from '../http/errors';
import {
  inCareAt,
  inMainUnit,
  labNumber,
  networkSince,
  populationAt,
  problemIcd9,
  problemOpenOn,
  undot,
} from './engine';

/**
 * La scheda per paziente di un'area del governo clinico (D381, D410): per la gestione integrata
 * del diabete, la scheda A1 dell'accordo del 2008. Per ogni paziente della popolazione, il giorno
 * del conteggio, il valore più recente che la cartella ha nel periodo, come scritto, con l'unità e
 * il giorno; quello che manca si segna. Il programma riporta e non giudica (regola 3): nessun
 * confronto con le soglie. I campi che la cartella non ha si scrivono a mano; la scheda la manda
 * il titolare al portale della regione, con le credenziali del progetto. I campi sono quelli della
 * scheda del portale (D411, D416): un controllo formale segnala prima dell'invio le unità diverse
 * da quelle del portale, i valori che non sono numeri e gli esami a mano senza giorno.
 */

export type SheetWhich = 'corrente' | 'precedente';

/** Il valore di un campo: come scritto in cartella, con l'unità e il giorno; vuoto se manca. */
export interface SheetValue {
  valore: string | null;
  unita: string | null;
  data: string | null;
}

export interface SheetColumn {
  id: string;
  tipo: string;
  titolo: string;
  colonna: string;
  nota: string | null;
  /** La testata della scheda del portale o gli esami (D416); nessuna nella testata dell'invio. */
  sezione: 'paziente' | 'esami' | null;
  /** Vuoto non manca. */
  facoltativo: boolean;
  aMano: boolean;
  /** Il campo a mano: un testo, una data, «Sì» o «No», una delle scelte. */
  formato: 'testo' | 'data' | 'si_no' | 'scelta' | null;
  lunghezza: number | null;
  scelte: string[] | null;
  /** L'esame scritto a mano ha anche il giorno. */
  conData: boolean;
  /** Le unità che il portale vuole per il valore. */
  unitaPortale: string[] | null;
}

/** Un valore da guardare prima dell'invio: il controllo è formale, e il medico decide (D416). */
export interface SheetCheck {
  campo: string;
  testo: string;
}

export interface SheetPatient {
  paziente: string;
  cognome: string;
  nome: string;
  codiceFiscale: string;
  nascita: string;
  sesso: 'M' | 'F';
  valori: Record<string, SheetValue>;
  /** I campi che nel periodo la cartella non ha, nell'ordine della scheda; i facoltativi no. */
  mancanti: string[];
  /** I valori da guardare prima dell'invio, nell'ordine della scheda. */
  segnalazioni: SheetCheck[];
  /** L'ultimo invio accolto del periodo con il paziente. */
  inviato: { il: string; protocollo: string | null } | null;
}

export interface SheetSending {
  id: string;
  esito: (typeof integratedCareSending.$inferSelect)['outcome'];
  protocollo: string | null;
  messaggio: string | null;
  pazienti: number;
  ambiente: string;
  inviatoDa: string;
  iniziatoIl: string;
  finitoIl: string | null;
}

export interface SheetView {
  area: string;
  titolo: string;
  fonte: string;
  nota: string | null;
  catalogo: string;
  periodo: { dal: string; al: string; testo: string; gruppo: string; quale: SheetWhich };
  entroIl: string;
  /** Il giorno del conteggio: la fine del periodo, o il giorno dato se il periodo non è finito. */
  al: string;
  testata: (SheetColumn & { valore: string | null })[];
  campi: SheetColumn[];
  pazienti: SheetPatient[];
  invii: SheetSending[];
}

type SheetArea = GovernanceArea & { scheda: GovernanceSheet };

/** L'area con la scheda, se il catalogo dello studio l'ha. */
export function sheetAreaOf(catalog: GovernanceCatalog, areaId: string): SheetArea {
  const a = catalog.aree.find((x) => x.id === areaId);
  if (!a?.scheda) throw new HttpError(404, 'Scheda per paziente sconosciuta');
  return a as SheetArea;
}

/** Un invio fermo da tanto è senza risposta: il servizio si è fermato a metà. */
const STALE_MS = 10 * 60_000;

const headerColumn = (h: GovernanceSheetHeader): SheetColumn => ({
  id: h.id,
  tipo: h.tipo,
  titolo: h.titolo,
  colonna: h.colonna,
  nota: h.nota,
  sezione: null,
  facoltativo: false,
  aMano: h.tipo === 'a_mano',
  formato: h.tipo === 'a_mano' ? 'testo' : null,
  lunghezza: h.tipo === 'a_mano' ? h.lunghezza : null,
  scelte: null,
  conData: false,
  unitaPortale: null,
});

const fieldColumn = (f: GovernanceSheetField): SheetColumn => ({
  id: f.id,
  tipo: f.tipo,
  titolo: f.titolo,
  colonna: f.colonna,
  nota: f.nota,
  sezione: f.sezione,
  facoltativo: f.facoltativo,
  aMano: f.tipo === 'a_mano',
  formato: f.tipo === 'a_mano' ? f.formato : null,
  lunghezza: f.tipo === 'a_mano' ? (f.lunghezza ?? null) : null,
  scelte: f.tipo === 'a_mano' ? (f.scelte ?? null) : null,
  conData: f.tipo === 'a_mano' && f.con_data,
  unitaPortale: f.tipo === 'esame' || f.tipo === 'misure' ? (f.unita_portale ?? null) : null,
});

const MEASURE_LABEL = new Map<string, string>(MEASURES.map((m) => [m.key, m.label]));
const MEASURE_KEY = new Map<string, string>(MEASURES.map((m) => [m.label, m.key]));

/** «7,2», «27»: il numero come si scrive in italiano, al più con due decimali. */
const italianNumber = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** «15/03/2026». */
const italianDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** Le ultime misure di ogni tipo nel periodo, per paziente, nell'unità principale. */
async function lastMeasures(
  db: Database,
  ids: readonly string[],
  from: string,
  to: string,
  keys: readonly string[],
  reservedAllowed: boolean,
): Promise<Map<string, Map<string, { day: string; value: number }>>> {
  const rows = await db
    .selectDistinctOn([clinicalEntry.patientId, measurementDetail.measure], {
      patientId: clinicalEntry.patientId,
      measure: measurementDetail.measure,
      day: clinicalEntry.occurredOn,
      value: measurementDetail.value,
      unit: measurementDetail.unit,
    })
    .from(measurementDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, measurementDetail.entryId))
    .where(
      and(
        inArray(clinicalEntry.patientId, [...ids]),
        eq(clinicalEntry.status, 'active'),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
        gte(clinicalEntry.occurredOn, from),
        lte(clinicalEntry.occurredOn, to),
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
  const out = new Map<string, Map<string, { day: string; value: number }>>();
  for (const r of rows) {
    const m = out.get(r.patientId) ?? new Map<string, { day: string; value: number }>();
    const key = MEASURE_KEY.get(r.measure) ?? r.measure;
    m.set(key, { day: r.day, value: inMainUnit(key, Number(r.value), r.unit) });
    out.set(r.patientId, m);
  }
  return out;
}

interface Lab {
  day: string;
  loinc: string;
  value: string;
  unit: string | null;
}

/** I risultati con i codici LOINC dati nel periodo, per paziente, dal più recente. */
async function periodLabs(
  db: Database,
  ids: readonly string[],
  from: string,
  to: string,
  codes: readonly string[],
  reservedAllowed: boolean,
): Promise<Map<string, Lab[]>> {
  const rows = await db
    .select({
      patientId: clinicalEntry.patientId,
      day: clinicalEntry.occurredOn,
      loinc: labResultDetail.loincCode,
      value: labResultDetail.value,
      unit: labResultDetail.unit,
    })
    .from(labResultDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, labResultDetail.entryId))
    .where(
      and(
        inArray(clinicalEntry.patientId, [...ids]),
        eq(clinicalEntry.status, 'active'),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
        gte(clinicalEntry.occurredOn, from),
        lte(clinicalEntry.occurredOn, to),
        inArray(labResultDetail.loincCode, [...new Set(codes)]),
      ),
    )
    .orderBy(desc(clinicalEntry.occurredOn), desc(clinicalEntry.createdAt));
  const out = new Map<string, Lab[]>();
  for (const r of rows) {
    if (!r.loinc) continue;
    out.set(r.patientId, [
      ...(out.get(r.patientId) ?? []),
      { day: r.day, loinc: r.loinc, value: r.value, unit: r.unit },
    ]);
  }
  return out;
}

interface Problem {
  code: string | null;
  description: string;
  onset: string | null;
}

/** I problemi aperti quel giorno, per paziente, dal più vecchio; i sospetti no. */
async function openProblems(
  db: Database,
  ids: readonly string[],
  day: string,
  reservedAllowed: boolean,
): Promise<Map<string, Problem[]>> {
  const rows = await db
    .select({
      patientId: clinicalEntry.patientId,
      code: problemIcd9,
      description: problemDetail.description,
      onset: problemDetail.onsetOn,
    })
    .from(problemDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, problemDetail.entryId))
    .where(
      and(
        inArray(clinicalEntry.patientId, [...ids]),
        eq(clinicalEntry.status, 'active'),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
        problemOpenOn(day),
      ),
    )
    .orderBy(
      asc(sql`coalesce(${problemDetail.onsetOn}, ${clinicalEntry.occurredOn})`),
      asc(problemDetail.description),
    );
  const out = new Map<string, Problem[]>();
  for (const r of rows)
    out.set(r.patientId, [
      ...(out.get(r.patientId) ?? []),
      { code: r.code, description: r.description, onset: r.onset },
    ]);
  return out;
}

/** L'ultimo fumo registrato fino a quel giorno, «fuma» o «non fuma» (D284): «non noto» no. */
async function lastSmoking(
  db: Database,
  ids: readonly string[],
  day: string,
  reservedAllowed: boolean,
): Promise<Map<string, { day: string; yes: boolean }>> {
  const rows = await db
    .selectDistinctOn([clinicalEntry.patientId], {
      patientId: clinicalEntry.patientId,
      day: clinicalEntry.occurredOn,
      status: riskFactorDetail.smokingStatus,
    })
    .from(riskFactorDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, riskFactorDetail.entryId))
    .where(
      and(
        inArray(clinicalEntry.patientId, [...ids]),
        eq(clinicalEntry.status, 'active'),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
        lte(clinicalEntry.occurredOn, day),
        inArray(riskFactorDetail.smokingStatus, ['yes', 'no']),
      ),
    )
    .orderBy(
      clinicalEntry.patientId,
      desc(clinicalEntry.occurredOn),
      desc(clinicalEntry.createdAt),
    );
  return new Map(rows.map((r) => [r.patientId, { day: r.day, yes: r.status === 'yes' }]));
}

/**
 * Le terapie in corso quel giorno, per paziente: il farmaco con la dose e la frequenza. Le sospese
 * no; le finite solo fino al giorno della fine.
 */
async function therapiesOn(
  db: Database,
  ids: readonly string[],
  day: string,
  reservedAllowed: boolean,
): Promise<Map<string, string[]>> {
  const rows = await db
    .select({
      patientId: therapy.patientId,
      drug: therapy.drugName,
      dose: therapy.dose,
      unit: therapy.doseUnit,
      frequency: therapy.frequency,
    })
    .from(therapy)
    .where(
      and(
        inArray(therapy.patientId, [...ids]),
        reservedAllowed ? undefined : eq(therapy.reserved, false),
        lte(therapy.startOn, day),
        or(
          and(eq(therapy.status, 'active'), or(isNull(therapy.endOn), gte(therapy.endOn, day))),
          and(eq(therapy.status, 'ended'), gte(therapy.endOn, day)),
        ),
      ),
    )
    .orderBy(asc(therapy.drugName), asc(therapy.startOn), asc(therapy.id));
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const dose = [r.dose, r.unit]
      .map((x) => x?.trim())
      .filter(Boolean)
      .join(' ');
    const text = [r.drug.trim(), dose, r.frequency?.trim()].filter(Boolean).join(', ');
    out.set(r.patientId, [...(out.get(r.patientId) ?? []), text]);
  }
  return out;
}

/** Gli invii fermi da più di dieci minuti restano senza risposta: il servizio si era fermato. */
async function settleStale(db: Database, archiveId: string, areaId: string, now: Date) {
  await db
    .update(integratedCareSending)
    .set({
      outcome: 'no_answer',
      finishedAt: now,
      message:
        'Il servizio si è fermato durante l’invio: non si sa se la scheda è arrivata. Controlla sul portale prima di mandarla di nuovo.',
    })
    .where(
      and(
        eq(integratedCareSending.archiveId, archiveId),
        eq(integratedCareSending.area, areaId),
        eq(integratedCareSending.outcome, 'sending'),
        lt(integratedCareSending.startedAt, new Date(now.getTime() - STALE_MS)),
      ),
    );
}

interface Content {
  sheet: IntegratedCareSheet;
  patientIds: string[];
}

/** Gli invii dell'archivio per l'area, dal più recente; con il periodo, solo quelli del periodo. */
async function sendingsOf(db: Database, archiveId: string, areaId: string, from?: string) {
  return db
    .select({ s: integratedCareSending, by: appUser.displayName })
    .from(integratedCareSending)
    .innerJoin(appUser, eq(appUser.id, integratedCareSending.sentBy))
    .where(
      and(
        eq(integratedCareSending.archiveId, archiveId),
        eq(integratedCareSending.area, areaId),
        from ? eq(integratedCareSending.periodFrom, from) : undefined,
      ),
    )
    .orderBy(desc(integratedCareSending.startedAt), desc(integratedCareSending.id));
}

/** I pazienti con la scheda del periodo accolta dal portale, per i conteggi del cruscotto. */
export async function sentPatientIds(
  db: Database,
  archiveId: string,
  areaId: string,
  periodFrom: string,
): Promise<Set<string>> {
  const rows = await db
    .select({ content: integratedCareSending.content })
    .from(integratedCareSending)
    .where(
      and(
        eq(integratedCareSending.archiveId, archiveId),
        eq(integratedCareSending.area, areaId),
        eq(integratedCareSending.periodFrom, periodFrom),
        eq(integratedCareSending.outcome, 'accepted'),
      ),
    );
  return new Set(rows.flatMap((r) => (r.content as Content).patientIds));
}

/** Il titolare dell'archivio: il nome e il codice fiscale del profilo. */
async function ownerOf(db: Database, archiveId: string) {
  const [o] = await db
    .select({ name: appUser.displayName, fiscalCode: doctorProfile.fiscalCode })
    .from(archive)
    .innerJoin(appUser, eq(appUser.id, archive.ownerUserId))
    .leftJoin(doctorProfile, eq(doctorProfile.userId, archive.ownerUserId))
    .where(eq(archive.id, archiveId));
  return { name: o?.name ?? '', fiscalCode: o?.fiscalCode ?? null };
}

interface SheetData {
  since: Map<string, string>;
  labs: Map<string, Lab[]>;
  measures: Map<string, Map<string, { day: string; value: number }>>;
  manual: Map<string, { value: string; day: string | null }>;
  problems: Map<string, Problem[]>;
  smoking: Map<string, { day: string; yes: boolean }>;
  therapies: Map<string, string[]>;
  /** I codici dei problemi della popolazione, senza punto. */
  prefixes: string[];
}

/** Il valore di un campo per un paziente, dai dati letti. */
function valueOf(field: GovernanceSheetField, id: string, data: SheetData): SheetValue {
  const none: SheetValue = { valore: null, unita: null, data: null };
  switch (field.tipo) {
    case 'ingresso_rete': {
      const day = data.since.get(id);
      return day ? { valore: italianDay(day), unita: null, data: day } : none;
    }
    case 'esame': {
      const lab = (data.labs.get(id) ?? []).find((l) => field.esame.loinc.includes(l.loinc));
      return lab
        ? { valore: lab.value.trim(), unita: lab.unit?.trim() || null, data: lab.day }
        : none;
    }
    case 'misure': {
      const m = data.measures.get(id);
      const got = field.misure.map((k) => m?.get(k));
      if (got.some((x) => !x)) return none;
      const all = got as { day: string; value: number }[];
      return {
        valore: all.map((x) => italianNumber(x.value)).join('/'),
        unita: measureByKey(field.misure[0]!)?.unit ?? null,
        data: all
          .map((x) => x.day)
          .sort()
          .at(-1)!,
      };
    }
    case 'inizio_problema': {
      const onset = (data.problems.get(id) ?? [])
        .filter((p) => p.code && data.prefixes.some((x) => undot(p.code!).startsWith(x)))
        .flatMap((p) => (p.onset ? [p.onset] : []))
        .sort()[0];
      return onset ? { valore: italianDay(onset), unita: null, data: onset } : none;
    }
    case 'fumo': {
      const sm = data.smoking.get(id);
      return sm ? { valore: sm.yes ? 'Sì' : 'No', unita: null, data: sm.day } : none;
    }
    case 'terapia_in_corso': {
      const t = data.therapies.get(id);
      return t?.length ? { valore: t.join('; '), unita: null, data: null } : none;
    }
    case 'problemi_aperti': {
      const pr = data.problems.get(id);
      return pr?.length
        ? { valore: pr.map((x) => x.description.trim()).join('; '), unita: null, data: null }
        : none;
    }
    case 'a_mano': {
      const v = data.manual.get(`${id}:${field.id}`);
      if (!v?.value) return none;
      if (field.formato === 'data')
        return { valore: italianDay(v.value), unita: null, data: v.value };
      return { valore: v.value, unita: null, data: field.con_data ? v.day : null };
    }
  }
}

/** Le unità come si confrontano: senza spazi, in minuscolo, «²» come «2», «µ» come «u». */
const portalUnit = (u: string) =>
  u.replace(/\s+/g, '').toLowerCase().replace(/²/g, '2').replace(/[µμ]/g, 'u');

/**
 * Il controllo formale prima dell'invio (D411, D416): l'unità che il portale vuole, un numero dove
 * il portale vuole un numero, il giorno degli esami scritti a mano. Non giudica il valore e non lo
 * converte (regola 3): segnala, e il medico decide.
 */
function checksOf(field: GovernanceSheetField, v: SheetValue, from: string): string[] {
  if (!v.valore) return [];
  const out: string[] = [];
  if ((field.tipo === 'esame' || field.tipo === 'misure') && field.unita_portale) {
    const want = field.unita_portale.join(' o ');
    if (field.tipo === 'esame' && labNumber(v.valore) === null) out.push('non è un numero');
    if (!v.unita) out.push(`senza unità: il portale vuole ${want}`);
    else if (!field.unita_portale.some((u) => portalUnit(u) === portalUnit(v.unita!)))
      out.push(`in ${v.unita}: il portale vuole ${want}`);
  }
  if (field.tipo === 'a_mano' && field.con_data) {
    if (!v.data) out.push('manca il giorno dell’esame');
    else if (v.data < from) out.push(`del ${italianDay(v.data)}, prima dell’anno della scheda`);
  }
  return out;
}

/**
 * La scheda del periodo per l'archivio (D410): i pazienti della popolazione il giorno del
 * conteggio, i valori, la testata e gli invii del periodo. Senza le voci riservate, se chi guarda
 * non le legge.
 */
export async function integratedCareSheet(
  db: Database,
  params: {
    archiveId: string;
    area: SheetArea;
    catalogVersion: string;
    today: string;
    which: SheetWhich;
    reservedAllowed: boolean;
    now: Date;
  },
): Promise<SheetView> {
  const { archiveId, area, today, which, reservedAllowed } = params;
  const sheet = area.scheda;
  const sp = governanceSheetPeriod(area, today, which);
  if (!sp) throw new HttpError(404, 'Per quel giorno la scheda non ha un periodo');
  await settleStale(db, archiveId, area.id, params.now);
  const { periodo } = sp;
  const rows = await populationAt(db, archiveId, sp.al, sheet.popolazione, reservedAllowed);
  const ids = rows.map((r) => r.patientId);
  const people = ids.length
    ? await db
        .select({
          id: patient.id,
          firstName: patient.firstName,
          lastName: patient.lastName,
          fiscalCode: patient.fiscalCode,
          birthDate: patient.birthDate,
          sex: patient.sex,
        })
        .from(patient)
        .where(inArray(patient.id, ids))
        .orderBy(asc(patient.lastName), asc(patient.firstName), asc(patient.id))
    : [];
  const measureKeys = sheet.campi.flatMap((c) => (c.tipo === 'misure' ? c.misure : []));
  const codes = sheet.campi.flatMap((c) => (c.tipo === 'esame' ? c.esame.loinc : []));
  const names = sheet.popolazione.rete_di_patologia?.nomi ?? [];
  const needs = (...kinds: GovernanceSheetField['tipo'][]) =>
    ids.length > 0 && sheet.campi.some((c) => kinds.includes(c.tipo));
  const data: SheetData = {
    since:
      ids.length && names.length && sheet.campi.some((c) => c.tipo === 'ingresso_rete')
        ? await networkSince(db, ids, sp.al, names, reservedAllowed)
        : new Map<string, string>(),
    labs:
      ids.length && codes.length
        ? await periodLabs(db, ids, periodo.dal, sp.al, codes, reservedAllowed)
        : new Map<string, Lab[]>(),
    measures:
      ids.length && measureKeys.length
        ? await lastMeasures(db, ids, periodo.dal, sp.al, measureKeys, reservedAllowed)
        : new Map<string, Map<string, { day: string; value: number }>>(),
    manual: new Map(),
    problems: needs('inizio_problema', 'problemi_aperti')
      ? await openProblems(db, ids, sp.al, reservedAllowed)
      : new Map<string, Problem[]>(),
    smoking: needs('fumo')
      ? await lastSmoking(db, ids, sp.al, reservedAllowed)
      : new Map<string, { day: string; yes: boolean }>(),
    therapies: needs('terapia_in_corso')
      ? await therapiesOn(db, ids, sp.al, reservedAllowed)
      : new Map<string, string[]>(),
    prefixes: (sheet.popolazione.problema_icd9 ?? []).map(undot),
  };
  if (ids.length)
    for (const v of await db
      .select()
      .from(integratedCareValue)
      .where(
        and(inArray(integratedCareValue.patientId, ids), eq(integratedCareValue.area, area.id)),
      ))
      if (v.value) data.manual.set(`${v.patientId}:${v.field}`, { value: v.value, day: v.day });
  const sendings = await sendingsOf(db, archiveId, area.id);
  const ofPeriod = sendings.filter((r) => r.s.periodFrom === periodo.dal);
  const sent = new Map<string, { il: string; protocollo: string | null }>();
  for (const { s } of [...ofPeriod].reverse())
    if (s.outcome === 'accepted')
      for (const pid of (s.content as Content).patientIds)
        sent.set(pid, { il: s.startedAt.toISOString(), protocollo: s.protocol });
  // La testata: il titolare, gli assistiti del giorno del conteggio e, a mano, l'ultimo scritto.
  const owner = await ownerOf(db, archiveId);
  const assisted = (await inCareAt(db, [archiveId], sp.al)).length;
  const lastHeader = sendings[0] ? (sendings[0].s.content as Content).sheet.header : [];
  const testata = sheet.testata.map((h) => ({
    ...headerColumn(h),
    valore:
      h.tipo === 'medico'
        ? owner.name
        : h.tipo === 'assistiti'
          ? String(assisted)
          : (lastHeader.find((x) => x.id === h.id)?.value ?? null),
  }));
  return {
    area: area.id,
    titolo: sheet.titolo,
    fonte: sheet.fonte,
    nota: sheet.nota,
    catalogo: params.catalogVersion,
    periodo: {
      dal: periodo.dal,
      al: periodo.al,
      testo: governancePeriodLabel(periodo),
      gruppo: periodo.gruppo,
      quale: which,
    },
    entroIl: sp.entroIl,
    al: sp.al,
    testata,
    campi: sheet.campi.map(fieldColumn),
    pazienti: people.map((p) => {
      const valori = Object.fromEntries(
        sheet.campi.map((c) => [c.id, valueOf(c, p.id, data)]),
      ) as Record<string, SheetValue>;
      return {
        paziente: p.id,
        cognome: p.lastName,
        nome: p.firstName,
        codiceFiscale: p.fiscalCode,
        nascita: p.birthDate,
        sesso: p.sex,
        valori,
        mancanti: sheet.campi
          .filter((c) => !c.facoltativo && !valori[c.id]!.valore)
          .map((c) => c.id),
        segnalazioni: sheet.campi.flatMap((c) =>
          checksOf(c, valori[c.id]!, periodo.dal).map((testo) => ({ campo: c.id, testo })),
        ),
        inviato: sent.get(p.id) ?? null,
      };
    }),
    invii: ofPeriod.map(({ s, by }) => ({
      id: s.id,
      esito: s.outcome,
      protocollo: s.protocol,
      messaggio: s.message,
      pazienti: s.patients,
      ambiente: s.environment,
      inviatoDa: by,
      iniziatoIl: s.startedAt.toISOString(),
      finitoIl: s.finishedAt?.toISOString() ?? null,
    })),
  };
}

/** Un giorno vero, AAAA-MM-GG: il 30 febbraio no. */
const isDay = (d: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};

/**
 * Un campo scritto a mano per un paziente della scheda (D410, D416): vuoto, si toglie il valore.
 * Si controlla la forma: la lunghezza del testo, la data, «Sì» o «No», una delle scelte; il giorno
 * dell'esame solo dove c'è, e né la data né il giorno dopo oggi. Resta per gli invii dopo; lo
 * storico lo tiene il database.
 */
export async function saveSheetValue(
  db: Database,
  params: {
    actor: Actor;
    area: SheetArea;
    patientId: string;
    field: string;
    value: string;
    /** Il giorno dell'esame scritto a mano. */
    day?: string | null;
    /** Il giorno dello studio: date e giorni non vanno oltre. */
    today: string;
    at: Date;
  },
) {
  const { actor, area, patientId, at, today } = params;
  const field = area.scheda.campi.find((c) => c.id === params.field);
  if (field?.tipo !== 'a_mano')
    throw new HttpError(400, 'Nella scheda quel campo non si scrive a mano');
  const value = params.value.trim();
  const bad = (why: string) => new HttpError(400, `${field.titolo}: ${why}`);
  const checkDay = (d: string, what: string | null) => {
    if (!isDay(d)) throw bad(`${what ? `${what} ` : ''}non è una data valida`);
    if (d > today) throw bad(`${what ?? 'la data'} è dopo oggi`);
  };
  if (value)
    switch (field.formato) {
      case 'testo':
        if (field.lunghezza !== undefined && value.length > field.lunghezza)
          throw bad(`al più ${field.lunghezza} caratteri`);
        break;
      case 'data':
        checkDay(value, null);
        break;
      case 'si_no':
        if (value !== 'Sì' && value !== 'No') throw bad('si scrive «Sì» o «No»');
        break;
      case 'scelta':
        if (!field.scelte?.includes(value))
          throw bad(`si sceglie fra ${(field.scelte ?? []).map((x) => `«${x}»`).join(' e ')}`);
        break;
    }
  const day = params.day ?? null;
  if (day !== null) {
    if (!field.con_data) throw bad('questo campo non ha il giorno');
    checkDay(day, 'il giorno dell’esame');
  }
  // Senza valore il giorno non resta.
  const kept = value ? day : null;
  await withActor(db, actor.userId, (tx) =>
    tx
      .insert(integratedCareValue)
      .values({
        patientId,
        area: area.id,
        field: field.id,
        value,
        day: kept,
        updatedBy: actor.userId,
        updatedAt: at,
      })
      .onConflictDoUpdate({
        target: [
          integratedCareValue.patientId,
          integratedCareValue.area,
          integratedCareValue.field,
        ],
        set: { value, day: kept, updatedBy: actor.userId, updatedAt: at },
      }),
  );
}

/** Un invio della scheda alla volta per archivio, area e periodo (indice unico parziale). */
function sendingClash(e: unknown): boolean {
  const err = e as { code?: string; constraint?: string; cause?: unknown };
  const pg = (err.cause ?? err) as { code?: string; constraint?: string };
  return pg.code === '23505' && pg.constraint === 'integrated_care_sending_one';
}

/** Con il simulatore in produzione non parte nulla: il collegamento vero si fa con l'ente. */
export const integratedCareSendable = (
  portal: IntegratedCarePortal,
  environment: 'prova' | 'produzione',
) => !(portal.environment === 'simulator' && environment === 'produzione');

/**
 * Manda al portale la scheda del periodo con i pazienti scelti (D410). Tre passi, come la
 * distinta delle prestazioni aggiuntive (D232): l'invio si segna «in corso», un solo invio alla
 * volta per periodo; il portale, fuori da ogni transazione e con un tempo massimo; l'esito, con il
 * registro degli accessi dei pazienti mandati. Senza risposta l'esito resta incerto: lo si dice, e
 * prima di rimandare si controlla sul portale.
 */
export async function sendIntegratedCare(params: {
  db: Database;
  portal: IntegratedCarePortal;
  environment: 'prova' | 'produzione';
  actor: Actor;
  archiveId: string;
  area: SheetArea;
  catalogVersion: string;
  today: string;
  which: SheetWhich;
  patientIds: readonly string[];
  header: Readonly<Record<string, string>>;
  /** Il medico ha visto i valori da guardare e manda lo stesso (D416). */
  confirmChecks: boolean;
  auth: ServiceAuth;
  at: Date;
  /** L'orologio, per l'ora dell'esito. */
  now: () => Date;
  timeoutMs: number;
}) {
  const { db, portal, actor, archiveId, area, at, timeoutMs } = params;
  if (!integratedCareSendable(portal, params.environment))
    throw new HttpError(
      409,
      'L’invio della scheda al portale non è ancora collegato: si completa quando l’ente darà le specifiche',
    );
  const view = await integratedCareSheet(db, {
    archiveId,
    area,
    catalogVersion: params.catalogVersion,
    today: params.today,
    which: params.which,
    reservedAllowed: true,
    now: at,
  });
  const wanted = new Set(params.patientIds);
  if (!wanted.size) throw new HttpError(400, 'Scegli almeno un paziente');
  const chosen = view.pazienti.filter((p) => wanted.has(p.paziente));
  if (chosen.length !== wanted.size)
    throw new HttpError(
      422,
      'Fra i pazienti scelti c’è chi non è nella scheda del periodo: ricarica la pagina',
    );
  // Il controllo è formale e il medico decide: senza la sua conferma non parte nulla.
  const flagged = chosen.filter((p) => p.segnalazioni.length > 0).length;
  if (flagged > 0 && !params.confirmChecks)
    throw new HttpError(
      409,
      `Ci sono valori da guardare per ${flagged === 1 ? '1 paziente' : `${flagged} pazienti`}: guardali, o conferma l’invio così`,
    );
  const header = view.testata.map((h) => {
    if (!h.aMano) return { id: h.id, value: h.valore };
    const v = params.header[h.id]?.trim() ?? '';
    if (h.lunghezza !== null && v.length > h.lunghezza)
      throw new HttpError(400, `${h.titolo}: al più ${h.lunghezza} caratteri`);
    return { id: h.id, value: v || null };
  });
  const owner = await ownerOf(db, archiveId);
  const sheet: IntegratedCareSheet = {
    area: area.id,
    catalog: view.catalogo,
    period: { from: view.periodo.dal, to: view.periodo.al },
    doctor: { fiscalCode: owner.fiscalCode, name: owner.name },
    header,
    patients: chosen.map((p) => ({
      fiscalCode: p.codiceFiscale,
      lastName: p.cognome,
      firstName: p.nome,
      birthDate: p.nascita,
      sex: p.sesso,
      fields: view.campi.map((c) => ({
        id: c.id,
        value: p.valori[c.id]!.valore,
        unit: p.valori[c.id]!.unita,
        date: p.valori[c.id]!.data,
      })),
    })),
  };
  const ids = chosen.map((p) => p.paziente);
  let id: string;
  try {
    const [row] = await db
      .insert(integratedCareSending)
      .values({
        archiveId,
        area: area.id,
        periodFrom: view.periodo.dal,
        periodTo: view.periodo.al,
        outcome: 'sending',
        environment: portal.environment,
        patients: ids.length,
        content: { sheet, patientIds: ids } satisfies Content,
        sentBy: actor.userId,
        startedAt: at,
      })
      .returning({ id: integratedCareSending.id });
    id = row!.id;
  } catch (e) {
    if (sendingClash(e))
      throw new HttpError(409, 'Un invio della scheda di questo periodo è già in corso');
    throw e;
  }
  const entry = {
    studioId: actor.studioId,
    userId: actor.userId,
    action: 'invio_scheda_gestione_integrata' as const,
    workstation: actor.workstation,
  };
  const details = {
    archivio: archiveId,
    area: area.id,
    periodo: `${view.periodo.dal}/${view.periodo.al}`,
    pazienti: ids.length,
    da_guardare: flagged,
  };
  const finish = (
    outcome: SheetSending['esito'],
    protocol: string | null,
    message: string | null,
  ) =>
    db
      .update(integratedCareSending)
      .set({ outcome, protocol, message, finishedAt: params.now() })
      .where(and(eq(integratedCareSending.id, id), eq(integratedCareSending.outcome, 'sending')));
  let result: IntegratedCareResult;
  let timer: NodeJS.Timeout | undefined;
  try {
    result = await Promise.race([
      portal.submit(sheet, params.auth),
      new Promise<never>((_, fail) => {
        timer = setTimeout(
          () => fail(new Error(`Nessuna risposta entro ${secondsText(timeoutMs)}`)),
          timeoutMs,
        );
      }),
    ]);
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Nessuna risposta';
    await finish('no_answer', null, message);
    // I dati sono forse partiti: restano nel registro dei pazienti.
    await logAccessForPatients(db, ids, {
      ...entry,
      outcome: 'fallito',
      details: { ...details, esito: 'senza_risposta' },
    });
    throw new HttpError(
      502,
      `${portal.name} non ha risposto: non si sa se la scheda è arrivata. Controlla sul portale prima di mandarla di nuovo.`,
    );
  } finally {
    clearTimeout(timer);
  }
  await finish(
    result.outcome,
    result.outcome === 'accepted' ? result.protocol : null,
    result.outcome === 'accepted' ? null : result.message,
  );
  await logAccessForPatients(db, ids, {
    ...entry,
    outcome: result.outcome === 'accepted' ? 'riuscito' : 'fallito',
    details: { ...details, esito: result.outcome },
  });
  return {
    id,
    esito: result.outcome,
    protocollo: result.outcome === 'accepted' ? result.protocol : null,
    messaggio: result.outcome === 'accepted' ? null : result.message,
    pazienti: ids.length,
  };
}

/** Le colonne del CSV della scheda: il paziente, poi ogni campo con il valore, l'unità e il giorno. */
export function sheetCsvColumns(view: Pick<SheetView, 'campi'>): string[] {
  return [
    'cognome',
    'nome',
    'codice_fiscale',
    'data_di_nascita',
    ...view.campi.flatMap((c) => [c.id, `${c.id}_unita`, `${c.id}_data`]),
    'da_guardare',
    'inviato_il',
    'protocollo',
  ];
}

export function sheetCsvRows(view: SheetView): Record<string, unknown>[] {
  const title = new Map(view.campi.map((c) => [c.id, c.titolo]));
  return view.pazienti.map((p) => ({
    cognome: p.cognome,
    nome: p.nome,
    codice_fiscale: p.codiceFiscale,
    data_di_nascita: p.nascita,
    ...Object.fromEntries(
      view.campi.flatMap((c) => [
        [c.id, p.valori[c.id]!.valore],
        [`${c.id}_unita`, p.valori[c.id]!.unita],
        [`${c.id}_data`, p.valori[c.id]!.data],
      ]),
    ),
    da_guardare:
      p.segnalazioni.map((x) => `${title.get(x.campo) ?? x.campo}: ${x.testo}`).join('; ') || null,
    inviato_il: p.inviato?.il.slice(0, 10) ?? null,
    protocollo: p.inviato?.protocollo ?? null,
  }));
}
