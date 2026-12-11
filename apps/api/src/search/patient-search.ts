import { ageAt, MEASURES } from '@mmg/domain';
import type { GovernancePopulation } from '@mmg/reference';
import {
  and,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  like,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { clinicalEntry, exemption, labResultDetail, patient, therapy } from '../db/schema';
import {
  inCareAt,
  labNumber,
  matchesPopulation,
  monthsBefore,
  searchFacts,
  unitKey,
  type InCareRow,
} from '../governance/engine';

/** Al più tanti codici per criterio: la ricerca è scritta a mano dal medico. */
const MAX_CODES = 20;

const upper = (s: string) => s.trim().toUpperCase();

/** Un codice ICD-9-CM o il suo inizio, con o senza punto: «250», «250.0», «V45». */
const ICD9 = z
  .string()
  .transform(upper)
  .pipe(
    z
      .string()
      .regex(
        /^(?:[0-9]{3}|V[0-9]{2}|E[0-9]{3})(?:\.?[0-9]{1,2})?$/,
        'Codice ICD-9-CM: tre cifre (o V e due cifre, o E e tre cifre), poi una o due cifre',
      ),
  );

/** Un codice ATC o il suo inizio: «C», «C09», «C09AA», «C09AA05». */
const ATC = z
  .string()
  .transform(upper)
  .pipe(
    z
      .string()
      .regex(
        /^[A-Z](?:[0-9]{2}(?:[A-Z](?:[A-Z](?:[0-9]{2})?)?)?)?$/,
        'Codice ATC: una lettera, poi due cifre, due lettere e due cifre, anche solo l’inizio',
      ),
  );

/** Un codice di esenzione come lo scrive il medico: «013», «048», «E01», «0A31». */
const EXEMPTION = z
  .string()
  .transform(upper)
  .pipe(
    z
      .string()
      .regex(/^[0-9A-Z][0-9A-Z.]{0,9}$/, 'Codice di esenzione: lettere e cifre, al più dieci'),
  );

/** Un codice LOINC come sul referto: «4548-4». */
const LOINC = z
  .string()
  .trim()
  .regex(/^[0-9]{1,7}-[0-9]$/, 'Codice LOINC: cifre, un trattino e una cifra, come «4548-4»');

const codes = <T extends z.ZodType>(item: T) => z.array(item).min(1).max(MAX_CODES).optional();

/**
 * L'esame di un criterio (D394, punto 12): i codici LOINC scelti nei referti, o le lettere del nome
 * scritto sul referto, o tutti e due; un risultato conta se ha uno dei codici o se il nome le
 * contiene.
 */
const EXAM = {
  loinc: codes(LOINC),
  nome: z.string().trim().min(3).max(100).optional(),
  mesi: z.number().int().min(1).max(120),
};
const EXAM_NAMED = {
  message: 'Esame: scrivere il codice LOINC o le lettere del nome',
};
const named = (e: { loinc?: string[]; nome?: string }) => !!e.loinc || !!e.nome;

const MEASURE_KEY = z.enum(MEASURES.map((m) => m.key) as [string, ...string[]]);
const MONTHS = z.number().int().min(1).max(120);
const AGE = z.number().int().min(0).max(120);

/**
 * I criteri della ricerca, tutti scritti dal medico (D294, D392): il programma non ne propone di
 * già pronti. Fra gli assistiti in carico oggi, quelli che hanno tutti i criteri scritti.
 */
export const patientSearchCriteria = z
  .object({
    eta_min: AGE.optional(),
    eta_max: AGE.optional(),
    sesso: z.enum(['F', 'M']).optional(),
    /** Un problema aperto oggi con uno di questi codici, o che comincia così. */
    con_problema: codes(ICD9),
    /** E anche un problema aperto con uno di questi codici. */
    anche_problema: codes(ICD9),
    /** Nessun problema aperto con questi codici. */
    senza_problema: codes(ICD9),
    /** Una terapia non conclusa con un codice ATC che comincia così. */
    terapia_atc: codes(ATC),
    /** Una terapia non conclusa con un principio attivo che contiene queste lettere. */
    principio_attivo: z.string().trim().min(3).max(100).optional(),
    /** Un'esenzione in corso oggi con uno di questi codici. */
    esenzione: codes(EXEMPTION),
    /** L'ultima misura del parametro negli ultimi mesi, fra i due valori compresi. */
    misura: z
      .object({
        misura: MEASURE_KEY,
        mesi: MONTHS,
        da: z.number().finite().optional(),
        a: z.number().finite().optional(),
      })
      .strict()
      .refine((m) => m.da === undefined || m.a === undefined || m.da <= m.a, {
        message: 'Misura: il primo valore è oltre il secondo',
      })
      .optional(),
    /** Nessuna misura del parametro negli ultimi mesi. */
    senza_misura: z.object({ misura: MEASURE_KEY, mesi: MONTHS }).strict().optional(),
    /**
     * Un risultato dell'esame negli ultimi mesi. Con i valori, l'ultimo risultato è un numero con
     * l'unità scritta, fra i due valori compresi.
     */
    esame: z
      .object({
        ...EXAM,
        da: z.number().finite().optional(),
        a: z.number().finite().optional(),
        unita: z.string().trim().min(1).max(30).optional(),
      })
      .strict()
      .refine(named, EXAM_NAMED)
      .refine((e) => e.da === undefined || e.a === undefined || e.da <= e.a, {
        message: 'Esame: il primo valore è oltre il secondo',
      })
      .refine((e) => (e.da === undefined && e.a === undefined) === (e.unita === undefined), {
        message: 'Esame: con i valori si scrive l’unità del referto, e l’unità solo con i valori',
      })
      .optional(),
    /** Nessun risultato dell'esame negli ultimi mesi. */
    senza_esame: z.object(EXAM).strict().refine(named, EXAM_NAMED).optional(),
  })
  .strict()
  .refine((c) => Object.values(c).some((v) => v !== undefined), {
    message: 'Scrivere almeno un criterio',
  })
  .refine((c) => c.eta_min === undefined || c.eta_max === undefined || c.eta_min <= c.eta_max, {
    message: 'Età: «da» è oltre «a»',
  });

export type PatientSearchCriteria = z.infer<typeof patientSearchCriteria>;

/** Un paziente trovato: quanto basta per riconoscerlo e aprire la cartella. */
export interface PatientSearchHit {
  pazienteId: string;
  archivioId: string;
  nome: string;
  cognome: string;
  dataNascita: string;
  eta: number;
  sesso: 'M' | 'F';
}

/** Le lettere di un testo da cercare con LIKE, senza i caratteri jolly. */
const likeText = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** L'ultimo risultato dell'esame per paziente, dopo `since` e fino a quel giorno, se c'è. */
async function lastLabResults(
  db: Database,
  patientIds: readonly string[],
  day: string,
  since: string,
  exam: { loinc?: string[]; nome?: string },
): Promise<Map<string, { value: string; unit: string | null }>> {
  const rows = await db
    .select({
      patientId: clinicalEntry.patientId,
      value: labResultDetail.value,
      unit: labResultDetail.unit,
    })
    .from(labResultDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, labResultDetail.entryId))
    .where(
      and(
        inArray(clinicalEntry.patientId, [...patientIds]),
        eq(clinicalEntry.status, 'active'),
        lte(clinicalEntry.occurredOn, day),
        gt(clinicalEntry.occurredOn, since),
        or(
          exam.loinc ? inArray(labResultDetail.loincCode, exam.loinc) : undefined,
          exam.nome ? ilike(labResultDetail.analyte, `%${likeText(exam.nome)}%`) : undefined,
        ),
      ),
    )
    .orderBy(desc(clinicalEntry.occurredOn), desc(clinicalEntry.createdAt));
  const out = new Map<string, { value: string; unit: string | null }>();
  for (const r of rows) if (!out.has(r.patientId)) out.set(r.patientId, r);
  return out;
}

/**
 * Esegue la ricerca il giorno dato sugli assistiti in carico degli archivi (D392): gli stessi
 * assistiti, gli stessi problemi aperti e le stesse ultime misure dei conteggi del governo clinico
 * (D362); le terapie non concluse e le esenzioni in corso quel giorno. Dal cognome.
 */
export async function runPatientSearch(
  db: Database,
  archiveIds: readonly string[],
  day: string,
  criteria: PatientSearchCriteria,
): Promise<{ inCarico: number; pazienti: PatientSearchHit[] }> {
  const c = criteria;
  const inCare = await inCareAt(db, archiveIds, day);
  const population: GovernancePopulation = {
    ...(c.eta_min !== undefined ? { eta_min: c.eta_min } : {}),
    ...(c.eta_max !== undefined ? { eta_max: c.eta_max } : {}),
    ...(c.sesso ? { sesso: c.sesso } : {}),
    ...(c.con_problema ? { problema_icd9: c.con_problema } : {}),
    ...(c.anche_problema ? { anche_problema_icd9: c.anche_problema } : {}),
    ...(c.senza_problema ? { escludi_problema_icd9: c.senza_problema } : {}),
  };
  const facts = await searchFacts(db, archiveIds, day, {
    problems: !!(c.con_problema || c.anche_problema || c.senza_problema),
    measureKeys: [
      ...new Set([c.misura?.misura, c.senza_misura?.misura].filter((k) => k !== undefined)),
    ],
  });
  let found: InCareRow[] = inCare.filter((r) => matchesPopulation(r, population, day, facts));
  if (c.misura) {
    const { misura: key, mesi, da, a } = c.misura;
    const since = monthsBefore(day, mesi);
    found = found.filter((r) => {
      const m = facts.measures.get(r.patientId)?.get(key);
      return (
        !!m &&
        m.day > since &&
        (da === undefined || m.value >= da) &&
        (a === undefined || m.value <= a)
      );
    });
  }
  if (c.senza_misura) {
    const { misura: key, mesi } = c.senza_misura;
    const since = monthsBefore(day, mesi);
    found = found.filter((r) => !((facts.measures.get(r.patientId)?.get(key)?.day ?? '') > since));
  }
  if (found.length && (c.terapia_atc || c.principio_attivo)) {
    const ids = await db
      .selectDistinct({ id: therapy.patientId })
      .from(therapy)
      .where(
        and(
          inArray(
            therapy.patientId,
            found.map((r) => r.patientId),
          ),
          ne(therapy.status, 'ended'),
          lte(therapy.startOn, day),
          or(isNull(therapy.endOn), gte(therapy.endOn, day)),
          c.terapia_atc ? or(...c.terapia_atc.map((p) => like(therapy.atc, `${p}%`))) : undefined,
          c.principio_attivo
            ? ilike(therapy.activeIngredient, `%${likeText(c.principio_attivo)}%`)
            : undefined,
        ),
      );
    const keep = new Set(ids.map((r) => r.id));
    found = found.filter((r) => keep.has(r.patientId));
  }
  if (found.length && c.esenzione) {
    const ids = await db
      .selectDistinct({ id: exemption.patientId })
      .from(exemption)
      .where(
        and(
          inArray(
            exemption.patientId,
            found.map((r) => r.patientId),
          ),
          inArray(sql`upper(${exemption.code})`, c.esenzione),
          lte(exemption.validFrom, day),
          or(isNull(exemption.validTo), gte(exemption.validTo, day)),
          isNull(exemption.annulledAt),
        ),
      );
    const keep = new Set(ids.map((r) => r.id));
    found = found.filter((r) => keep.has(r.patientId));
  }
  if (found.length && c.esame) {
    const { da, a, unita } = c.esame;
    const last = await lastLabResults(
      db,
      found.map((r) => r.patientId),
      day,
      monthsBefore(day, c.esame.mesi),
      c.esame,
    );
    found = found.filter((r) => {
      const l = last.get(r.patientId);
      if (!l) return false;
      if (unita === undefined) return true;
      const value = labNumber(l.value);
      return (
        value !== null &&
        unitKey(l.unit) === unitKey(unita) &&
        (da === undefined || value >= da) &&
        (a === undefined || value <= a)
      );
    });
  }
  if (found.length && c.senza_esame) {
    const last = await lastLabResults(
      db,
      found.map((r) => r.patientId),
      day,
      monthsBefore(day, c.senza_esame.mesi),
      c.senza_esame,
    );
    found = found.filter((r) => !last.has(r.patientId));
  }
  const names = found.length
    ? await db
        .select({ id: patient.id, nome: patient.firstName, cognome: patient.lastName })
        .from(patient)
        .where(
          inArray(
            patient.id,
            found.map((r) => r.patientId),
          ),
        )
    : [];
  const byId = new Map(names.map((n) => [n.id, n]));
  const pazienti = found
    .map((r): PatientSearchHit => {
      const n = byId.get(r.patientId)!;
      return {
        pazienteId: r.patientId,
        archivioId: r.archiveId,
        nome: n.nome,
        cognome: n.cognome,
        dataNascita: r.birthDate,
        eta: ageAt(r.birthDate, day),
        sesso: r.sex,
      };
    })
    .sort(
      (x, y) =>
        x.cognome.localeCompare(y.cognome, 'it') ||
        x.nome.localeCompare(y.nome, 'it') ||
        x.dataNascita.localeCompare(y.dataNascita),
    );
  return { inCarico: inCare.length, pazienti };
}
