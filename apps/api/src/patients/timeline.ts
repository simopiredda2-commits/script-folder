import {
  AFT_ACTIVITY_KINDS,
  can,
  keyOf,
  ADVANCE_DIRECTIVE_ACT_DB,
  ADVANCE_DIRECTIVE_ACT_LABELS,
  ADVANCE_DIRECTIVE_FORM_DB,
  ADVANCE_DIRECTIVE_FORM_LABELS,
  INFORMED_CONSENT_MODE_DB,
  INFORMED_CONSENT_MODE_LABELS,
  INFORMED_CONSENT_OUTCOME_DB,
  INFORMED_CONSENT_OUTCOME_LABELS,
  MOTOR_CAPACITIES,
  problemStatusFromKind,
  SCREENING_PROGRAM_DB,
  SCREENING_PROGRAM_LABELS,
  SCREENING_RESULT_DB,
  SCREENING_RESULT_LABELS,
  SCREENING_TEST_DB,
  SCREENING_TEST_LABELS,
} from '@mmg/domain';
import { and, desc, eq, gte, inArray, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor } from '../auth/service';
import { activeLabLimits } from '../clinical/lab-limits';
import type { Database } from '../db/client';
import {
  aftActivity,
  allergyDetail,
  anamnesisDetail,
  appUser,
  clinicalEntry,
  diaryDetail,
  examinationDetail,
  labResultDetail,
  measurementDetail,
  prescription,
  prescriptionLine,
  problemDetail,
  reportDetail,
  riskFactorDetail,
  therapy,
  vaccinationDetail,
  carePlanDetail,
  type clinicalEntryKind,
  deviceDetail,
  diseaseNetworkDetail,
  encounterDetail,
  functionalStatusDetail,
  organDonationDetail,
  procedureDetail,
  screeningDetail,
  workDetail,
  advanceDirectiveDetail,
  informedConsentDetail,
} from '../db/schema';
import { linkedOf, problemsById, type LinkedProblem } from '../clinical/entries';
import { historicalSummary, visibleHistorical } from '../prescriptions/historical';
import {
  itemAttachmentsForChronology,
  itemTracesForChronology,
} from '../clinical/item-attachments';
import { guardPatient } from './access';

/**
 * Filtri della cronologia: il tipo, come nella cartella dei requisiti (tutto, visite, ricette,
 * esami), e dal D315 il periodo, il problema e la diagnosi (requisito lombardo F3.2).
 */
export const timelineQuery = z
  .object({
    tipo: z.enum(['tutto', 'visite', 'ricette', 'esami']).default('tutto'),
    dal: z.iso.date().optional(),
    al: z.iso.date().optional(),
    /** Un problema del paziente: le voci collegate e il problema stesso. */
    problema: z.uuid().optional(),
    /** Una diagnosi, con la chiave delle opzioni dei filtri: classificazione e codice. */
    diagnosi: z.string().trim().min(1).max(80).optional(),
  })
  .strict()
  .refine((q) => !q.dal || !q.al || q.dal <= q.al, {
    message: 'Periodo: «dal» viene dopo «al»',
  });

/** La chiave di una diagnosi nei filtri: la classificazione e il codice (D315). */
export const diagnosisKey = (p: Pick<LinkedProblem, 'classificazione' | 'codice'>) =>
  p.codice ? `${p.classificazione} ${p.codice}` : null;

const VISIT_KINDS = ['diary', 'examination', 'measurement'] as const;
const EXAM_KINDS = ['lab_result', 'report'] as const;

export interface TimelineItem {
  id: string;
  data: string;
  tipo: string;
  /** Il tipo in una parola (D314). */
  etichetta: string;
  titolo: string;
  testo: string | null;
  annullata: boolean;
  autore: string | null;
  /**
   * I problemi a cui la voce si riferisce (D315): quelli collegati dal medico; per un problema, sé
   * stesso; per una ricetta, le indicazioni delle terapie delle sue righe.
   */
  problemi: LinkedProblem[];
  /** L'allegato di una voce (D376): l'indirizzo per aprirlo, a chi lo apre. */
  apri?: string | null;
}

/**
 * Il tipo di ogni voce in una parola, nella cronologia e nello scadenzario di Oggi (D314). Ogni
 * tipo del database ha la sua: prima i tipi aggiunti dopo la tappa 9 comparivano con il nome
 * interno (per esempio «care_plan»).
 */
const ENTRY_KIND_LABELS: Record<(typeof clinicalEntryKind.enumValues)[number], string> = {
  problem: 'Problema',
  diary: 'Visita',
  measurement: 'Parametro',
  anamnesis: 'Anamnesi',
  allergy: 'Allergia',
  risk_factor: 'Stile di vita',
  examination: 'Esame obiettivo',
  vaccination: 'Vaccinazione',
  lab_result: 'Esame di laboratorio',
  report: 'Referto',
  functional_status: 'Capacità motoria',
  device: 'Protesi o impianto',
  procedure: 'Intervento o procedura',
  encounter: 'Visita o ricovero',
  care_plan: 'Piano di cura',
  organ_donation: 'Donazione degli organi',
  disease_network: 'Rete di patologia',
  screening: 'Screening oncologico',
  work: 'Lavoro ed esposizioni',
  advance_directive: 'DAT',
  informed_consent: 'Consenso informato',
  anticoagulation: 'Controllo della TAO',
  glucose_diary: 'Glicemie del paziente',
};

/** Le altre righe della cronologia: ricette e attività dei colleghi dell'AFT. */
const OTHER_LABELS = {
  prescription: 'Ricetta',
  historical_prescription: 'Ricetta di un altro programma',
  aft_activity: 'AFT',
  attachment: 'Allegato',
} as const;

/** Il tipo di una voce clinica in una parola (D314). */
export const entryKindLabel = (kind: (typeof clinicalEntryKind.enumValues)[number]): string =>
  ENTRY_KIND_LABELS[kind];

const PRESCRIPTION_LABELS: Record<string, string> = {
  pharma_ssn: 'Ricetta farmaceutica SSN',
  specialist_ssn: 'Ricetta specialistica SSN',
  white: 'Ricetta bianca',
  devices: 'Ricetta per presidi',
};

/** Ricette fatte con un altro programma (tappa 15): il titolo lo dice sempre. */
const HISTORICAL_LABELS: Record<string, string> = {
  farmaco: 'Farmaco, ricetta fatta con un altro programma',
  prestazione: 'Prestazione, ricetta fatta con un altro programma',
};

/** Testo breve di ogni voce, dal suo dettaglio: nella cronologia e nello scadenzario (D314). */
export async function entryTexts(db: Database, ids: string[]) {
  const out = new Map<string, { titolo: string; testo: string | null }>();
  if (!ids.length) return out;
  const set = (id: string, titolo: string, testo: string | null = null) =>
    out.set(id, { titolo, testo });
  for (const r of await db.select().from(diaryDetail).where(inArray(diaryDetail.entryId, ids)))
    set(r.entryId, 'Nota di visita', r.text);
  // Il codice ICD-10-IM porta il nome della classificazione: lo stesso testo può essere un codice
  // ICD-9-CM (D311).
  for (const r of await db.select().from(problemDetail).where(inArray(problemDetail.entryId, ids)))
    set(
      r.entryId,
      r.description,
      r.icdCode && r.icdSystem === 'ICD-10-IM' ? `ICD-10-IM ${r.icdCode}` : r.icdCode,
    );
  for (const r of await db
    .select()
    .from(measurementDetail)
    .where(inArray(measurementDetail.entryId, ids)))
    set(r.entryId, r.measure, `${r.value} ${r.unit}`);
  for (const r of await db.select().from(allergyDetail).where(inArray(allergyDetail.entryId, ids)))
    set(r.entryId, `Allergia: ${r.substance}`, r.reaction);
  for (const r of await db
    .select()
    .from(anamnesisDetail)
    .where(inArray(anamnesisDetail.entryId, ids)))
    set(r.entryId, 'Anamnesi', r.text);
  for (const r of await db
    .select()
    .from(riskFactorDetail)
    .where(inArray(riskFactorDetail.entryId, ids)))
    set(r.entryId, r.factor, r.value);
  for (const r of await db
    .select()
    .from(examinationDetail)
    .where(inArray(examinationDetail.entryId, ids)))
    set(r.entryId, 'Esame obiettivo', r.text);
  for (const r of await db
    .select()
    .from(vaccinationDetail)
    .where(inArray(vaccinationDetail.entryId, ids)))
    set(
      r.entryId,
      `Vaccinazione: ${r.vaccine}`,
      [r.doseNumber && `dose ${r.doseNumber}`, r.lot && `lotto ${r.lot}`, r.campaign]
        .filter(Boolean)
        .join(' · ') || null,
    );
  for (const r of await db
    .select()
    .from(labResultDetail)
    .where(inArray(labResultDetail.entryId, ids)))
    set(r.entryId, r.analyte, `${r.value}${r.unit ? ` ${r.unit}` : ''}`);
  for (const r of await db.select().from(reportDetail).where(inArray(reportDetail.entryId, ids)))
    set(r.entryId, r.title, r.facility);
  // Le voci delle sezioni del Profilo che mancavano al caso 476 (D309).
  for (const r of await db.select().from(deviceDetail).where(inArray(deviceDetail.entryId, ids)))
    set(r.entryId, `Protesi o impianto: ${r.description || r.cndDescription}`, `CND ${r.cndCode}`);
  for (const r of await db
    .select()
    .from(encounterDetail)
    .where(inArray(encounterDetail.entryId, ids)))
    set(r.entryId, [r.typeDescription, r.facility].filter(Boolean).join(', '), r.reason);
  for (const r of await db
    .select()
    .from(procedureDetail)
    .where(inArray(procedureDetail.entryId, ids)))
    set(r.entryId, `Intervento o procedura: ${r.description}`, r.code && `ICD-9-CM ${r.code}`);
  for (const r of await db
    .select()
    .from(carePlanDetail)
    .where(inArray(carePlanDetail.entryId, ids)))
    set(r.entryId, `Piano di cura: ${r.description}`, r.doneOn ? 'fatta' : 'da fare');
  for (const r of await db
    .select()
    .from(organDonationDetail)
    .where(inArray(organDonationDetail.entryId, ids)))
    set(
      r.entryId,
      `Donazione degli organi: ${r.choice === 'consent' ? 'assenso' : 'dissenso'}`,
      r.declaredWhere,
    );
  for (const r of await db
    .select()
    .from(diseaseNetworkDetail)
    .where(inArray(diseaseNetworkDetail.entryId, ids)))
    set(r.entryId, `Rete di patologia: ${r.networkName}`);
  // Screening oncologici e lavoro (D420).
  for (const r of await db
    .select()
    .from(screeningDetail)
    .where(inArray(screeningDetail.entryId, ids))) {
    const program = keyOf(SCREENING_PROGRAM_DB, r.program);
    const test = keyOf(SCREENING_TEST_DB, r.test);
    const result = r.result ? keyOf(SCREENING_RESULT_DB, r.result) : undefined;
    set(
      r.entryId,
      `Screening: ${[test && SCREENING_TEST_LABELS[test], r.testName].filter(Boolean).join(', ')}`,
      [program && SCREENING_PROGRAM_LABELS[program], result && SCREENING_RESULT_LABELS[result]]
        .filter(Boolean)
        .join(' · '),
    );
  }
  for (const r of await db.select().from(workDetail).where(inArray(workDetail.entryId, ids)))
    set(
      r.entryId,
      `Lavoro: ${[r.employer, r.task].filter(Boolean).join(', ')}`,
      r.exposures && `Esposizioni: ${r.exposures}`,
    );
  // Volontà del paziente e consenso informato (D421).
  for (const r of await db
    .select()
    .from(advanceDirectiveDetail)
    .where(inArray(advanceDirectiveDetail.entryId, ids))) {
    const act = keyOf(ADVANCE_DIRECTIVE_ACT_DB, r.act);
    const form = keyOf(ADVANCE_DIRECTIVE_FORM_DB, r.form);
    const fiduciary = [r.fiduciaryFirstName, r.fiduciaryLastName].filter(Boolean).join(' ');
    set(
      r.entryId,
      `DAT: ${act ? ADVANCE_DIRECTIVE_ACT_LABELS[act].toLowerCase() : r.act}`,
      [form && ADVANCE_DIRECTIVE_FORM_LABELS[form], fiduciary && `fiduciario ${fiduciary}`]
        .filter(Boolean)
        .join(' · ') || null,
    );
  }
  for (const r of await db
    .select()
    .from(informedConsentDetail)
    .where(inArray(informedConsentDetail.entryId, ids))) {
    const outcome = keyOf(INFORMED_CONSENT_OUTCOME_DB, r.outcome);
    const mode = keyOf(INFORMED_CONSENT_MODE_DB, r.mode);
    set(
      r.entryId,
      `Consenso informato: ${r.treatment}`,
      [
        outcome && INFORMED_CONSENT_OUTCOME_LABELS[outcome],
        mode && INFORMED_CONSENT_MODE_LABELS[mode].toLowerCase(),
        r.expressedBy && `espresso da ${r.expressedBy}`,
      ]
        .filter(Boolean)
        .join(' · ') || null,
    );
  }
  // La capacità motoria: nel database c'è il codice del dizionario del Profilo; si mostra la sua
  // parola (D314).
  for (const r of await db
    .select()
    .from(functionalStatusDetail)
    .where(inArray(functionalStatusDetail.entryId, ids)))
    set(
      r.entryId,
      `Capacità motoria: ${MOTOR_CAPACITIES.find((m) => m.code === r.motorCapacity)?.label ?? r.motorCapacity}`,
    );
  return out;
}

/** Che cosa entra nella cronologia: per chi la legge, e per la scheda condivisa nell'AFT. */
export interface ChronologyScope {
  tipo: z.infer<typeof timelineQuery>['tipo'];
  /** Il periodo, il problema e la diagnosi scelti (D315). */
  filters?: Pick<z.infer<typeof timelineQuery>, 'dal' | 'al' | 'problema' | 'diagnosi'>;
  /** Le voci e le terapie riservate: solo per chi le può leggere. */
  reservedAllowed: boolean;
  /** Le ricette: solo per chi legge le terapie. */
  therapyAllowed: boolean;
  /** Gli allegati delle voci si aprono dalla cronologia: il medico (D376). */
  attachmentsOpenable?: boolean;
  /**
   * La scheda per un collega dell'AFT (D187): niente voci oscurate dal paziente né voci
   * annullate, niente ricette con i dati oscurati, e solo dal giorno del consenso se il paziente
   * non ha consentito di condividere i dati precedenti.
   */
  shared?: { since: string | null };
}

const isoDay = (at: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(at);

/** Le voci della cronologia di un paziente, in ordine di data, dalla più recente. */
export async function chronology(
  db: Database,
  patientId: string,
  scope: ChronologyScope,
): Promise<TimelineItem[]> {
  const { tipo, reservedAllowed, therapyAllowed, shared, filters } = scope;
  const since = shared?.since ?? null;
  const recent = (day: string) => !since || day >= since;
  const items: TimelineItem[] = [];
  // I problemi del paziente che chi legge può vedere: per i collegamenti delle voci (D315).
  const problems = await visibleProblems(db, patientId, { reservedAllowed, shared: !!shared });

  if (tipo !== 'ricette') {
    const kinds: SQL | undefined =
      tipo === 'visite'
        ? inArray(clinicalEntry.kind, [...VISIT_KINDS])
        : tipo === 'esami'
          ? inArray(clinicalEntry.kind, [...EXAM_KINDS])
          : undefined;
    const entries = await db
      .select({ e: clinicalEntry, author: appUser.displayName })
      .from(clinicalEntry)
      .innerJoin(appUser, eq(appUser.id, clinicalEntry.authorUserId))
      .where(
        and(
          eq(clinicalEntry.patientId, patientId),
          reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
          shared ? eq(clinicalEntry.obscured, false) : undefined,
          shared ? eq(clinicalEntry.status, 'active') : undefined,
          since ? gte(clinicalEntry.occurredOn, since) : undefined,
          kinds,
        ),
      );
    const text = await entryTexts(
      db,
      entries.map((x) => x.e.id),
    );
    for (const { e, author } of entries) {
      const d = text.get(e.id);
      items.push({
        id: e.id,
        data: e.occurredOn,
        tipo: e.kind,
        etichetta: ENTRY_KIND_LABELS[e.kind],
        titolo: d?.titolo ?? ENTRY_KIND_LABELS[e.kind],
        testo: d?.testo ?? e.notes,
        annullata: e.status === 'annulled',
        autore: author,
        problemi: linkedOf(e.kind === 'problem' ? [e.id] : e.linkedProblemIds, problems),
      });
    }
  }

  if ((tipo === 'tutto' || tipo === 'ricette') && therapyAllowed) {
    const rows = await db
      .select({
        p: prescription,
        line: prescriptionLine,
        reservedTherapy: therapy.reserved,
        indication: therapy.indicationEntryId,
      })
      .from(prescription)
      .innerJoin(prescriptionLine, eq(prescriptionLine.prescriptionId, prescription.id))
      .leftJoin(therapy, eq(therapy.id, prescriptionLine.therapyId))
      .where(
        and(
          eq(prescription.patientId, patientId),
          inArray(prescription.status, ['sent', 'paper']),
          // Il paziente ha chiesto di oscurare i suoi dati su quella ricetta: non si condivide.
          shared ? eq(prescription.obscured, false) : undefined,
        ),
      );
    const byId = new Map<
      string,
      { p: (typeof rows)[number]['p']; lines: string[]; indications: string[] }
    >();
    for (const { p, line, reservedTherapy, indication } of rows) {
      // Le righe di una terapia riservata solo per chi legge le riservate.
      if (reservedTherapy && !reservedAllowed) continue;
      const g = byId.get(p.id) ?? { p, lines: [], indications: [] };
      g.lines.push(
        `${line.drugName ?? line.serviceDescription ?? line.serviceCode ?? ''} × ${line.quantity}`,
      );
      // Il problema della ricetta è l'indicazione della terapia della riga (D315).
      if (indication && !g.indications.includes(indication)) g.indications.push(indication);
      byId.set(p.id, g);
    }
    for (const { p, lines, indications } of byId.values()) {
      const day = isoDay(p.sentAt ?? p.paperPrintedAt ?? p.preparedAt);
      if (!recent(day)) continue;
      items.push({
        id: p.id,
        data: day,
        tipo: 'prescription',
        etichetta: OTHER_LABELS.prescription,
        titolo: PRESCRIPTION_LABELS[p.kind] ?? p.kind,
        testo: lines.join('; '),
        annullata: false,
        autore: null,
        problemi: linkedOf(indications, problems),
      });
    }
    // Ricette fatte con un altro programma (tappa 15): un tipo a sé, mai confuse con le nostre.
    for (const h of await visibleHistorical(db, patientId, reservedAllowed)) {
      if (shared && h.annulledAt) continue;
      if (!recent(h.prescribedOn)) continue;
      items.push({
        id: h.id,
        data: h.prescribedOn,
        tipo: 'historical_prescription',
        etichetta: OTHER_LABELS.historical_prescription,
        titolo: HISTORICAL_LABELS[h.kind] ?? 'Ricetta fatta con un altro programma',
        testo: historicalSummary(h) || h.notes,
        annullata: !!h.annulledAt,
        autore: null,
        problemi: [],
      });
    }
  }
  // Gli allegati dei farmaci, delle visite e degli esami (D376): con le ricette, anche quelli tolti,
  // come le voci annullate. Non nella scheda condivisa nell'AFT: i documenti restano nella cartella.
  if ((tipo === 'tutto' || tipo === 'ricette') && therapyAllowed && !shared) {
    for (const { a, voce } of await itemAttachmentsForChronology(db, patientId, reservedAllowed)) {
      const day = isoDay(a.createdAt);
      items.push({
        id: a.id,
        data: day,
        tipo: 'attachment',
        etichetta: OTHER_LABELS.attachment,
        titolo: a.filename,
        testo: a.removeReason ? `${voce}; tolto: ${a.removeReason}` : voce,
        annullata: !!a.removedAt,
        autore: null,
        problemi: [],
        apri: scope.attachmentsOpenable ? `/api/pazienti/${patientId}/allegati-voce/${a.id}` : null,
      });
    }
    // I documenti tolti perché di un altro paziente (D397): solo la traccia, senza il file.
    for (const { t, voce } of await itemTracesForChronology(db, patientId, reservedAllowed)) {
      items.push({
        id: t.id,
        data: isoDay(t.removedAt),
        tipo: 'attachment',
        etichetta: OTHER_LABELS.attachment,
        titolo: 'Documento tolto: era di un altro paziente',
        testo: `${voce}; motivo: ${t.removeReason}`,
        annullata: true,
        autore: null,
        problemi: [],
        apri: null,
      });
    }
  }
  // Attività dei colleghi dell'AFT per questo paziente (registro di AFT, D161).
  if (tipo === 'tutto' || tipo === 'visite') {
    const rows = await db
      .select({ a: aftActivity, doctor: appUser.displayName })
      .from(aftActivity)
      .innerJoin(appUser, eq(appUser.id, aftActivity.doctorUserId))
      .where(eq(aftActivity.patientId, patientId));
    for (const { a, doctor } of rows) {
      const day = isoDay(a.performedAt);
      if (!recent(day)) continue;
      const kind = AFT_ACTIVITY_KINDS.find((k) => k.key === a.kind)?.label ?? a.kind;
      items.push({
        id: a.id,
        data: day,
        tipo: 'aft_activity',
        etichetta: OTHER_LABELS.aft_activity,
        titolo: `Collega dell’AFT: ${kind}`,
        testo: [a.outcome, a.notes].filter(Boolean).join('. '),
        annullata: false,
        autore: doctor,
        problemi: [],
      });
    }
  }
  items.sort((a, b) => b.data.localeCompare(a.data));
  return filterChronology(items, filters);
}

/**
 * I filtri del D315 sulle voci già pronte: il periodo (i giorni compresi), il problema e la
 * diagnosi. Le voci senza problemi collegati non hanno né problema né diagnosi.
 */
export function filterChronology(
  items: TimelineItem[],
  filters: ChronologyScope['filters'],
): TimelineItem[] {
  if (!filters) return items;
  const { dal, al, problema, diagnosi } = filters;
  return items.filter(
    (v) =>
      (!dal || v.data >= dal) &&
      (!al || v.data <= al) &&
      (!problema || v.problemi.some((p) => p.id === problema)) &&
      (!diagnosi || v.problemi.some((p) => diagnosisKey(p) === diagnosi)),
  );
}

/** I problemi del paziente che chi legge può vedere, con lo stato e la data (D315). */
async function visibleProblems(
  db: Database,
  patientId: string,
  opts: { reservedAllowed: boolean; shared: boolean },
) {
  const rows = await db
    .select({ id: clinicalEntry.id })
    .from(clinicalEntry)
    .where(and(eq(clinicalEntry.patientId, patientId), eq(clinicalEntry.kind, 'problem')));
  return problemsById(
    db,
    rows.map((r) => r.id),
    opts,
  );
}

/**
 * Le scelte dei filtri della cronologia (D315): i problemi del paziente, in corso prima, e le
 * diagnosi codificate, una per codice, con la descrizione del problema più recente.
 */
export async function chronologyFilters(
  db: Database,
  patientId: string,
  opts: { reservedAllowed: boolean },
) {
  const rows = await db
    .select({ id: clinicalEntry.id, data: clinicalEntry.occurredOn, d: problemDetail })
    .from(clinicalEntry)
    .innerJoin(problemDetail, eq(problemDetail.entryId, clinicalEntry.id))
    .where(
      and(
        eq(clinicalEntry.patientId, patientId),
        eq(clinicalEntry.status, 'active'),
        opts.reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
      ),
    )
    .orderBy(desc(clinicalEntry.occurredOn));
  const ended = (state: string) => state === 'resolved' || state === 'inactive';
  const problemi = [...rows]
    .sort((a, b) => Number(ended(a.d.state)) - Number(ended(b.d.state)))
    .map((r) => ({
      id: r.id,
      descrizione: r.d.description,
      codice: r.d.icdCode,
      classificazione: r.d.icdCode ? r.d.icdSystem : null,
      stato: problemStatusFromKind(r.d.state),
      dal: r.d.onsetOn ?? r.data,
    }));
  const diagnosi = new Map<
    string,
    { chiave: string; codice: string; classificazione: string; descrizione: string }
  >();
  for (const p of rows) {
    const key = p.d.icdCode ? `${p.d.icdSystem} ${p.d.icdCode}` : null;
    if (key && !diagnosi.has(key))
      diagnosi.set(key, {
        chiave: key,
        codice: p.d.icdCode!,
        classificazione: p.d.icdSystem,
        descrizione: p.d.description,
      });
  }
  return {
    problemi,
    diagnosi: [...diagnosi.values()].sort((a, b) => a.codice.localeCompare(b.codice)),
  };
}

/** Cronologia unica della cartella: voci cliniche e ricette in ordine di data. */
export async function timeline(db: Database, actor: Actor, patientId: string, rawQuery: unknown) {
  const { context } = await guardPatient(
    db,
    actor,
    patientId,
    'clinical.diary.read',
    'lettura_cronologia',
  );
  const { tipo, ...filters } = timelineQuery.parse(rawQuery ?? {});
  const at = { ...context, now: new Date() };
  const reservedAllowed = can(actor, 'reserved.read', at).allowed;
  return {
    cronologia: await chronology(db, patientId, {
      tipo,
      filters,
      reservedAllowed,
      therapyAllowed: can(actor, 'therapy.read', at).allowed,
      attachmentsOpenable: can(actor, 'clinical.write', at).allowed,
    }),
    filtri: await chronologyFilters(db, patientId, { reservedAllowed }),
  };
}

/**
 * Risultati di laboratorio: valore e intervallo stampato sul referto (D369), con i limiti che il
 * medico ha scelto dalle schede delle linee guida (D445); il programma non ne sceglie.
 */
export async function labResults(db: Database, actor: Actor, patientId: string) {
  const { context } = await guardPatient(
    db,
    actor,
    patientId,
    'clinical.diary.read',
    'lettura_esami',
  );
  const at = { ...context, now: new Date() };
  const reservedAllowed = can(actor, 'reserved.read', at).allowed;
  const rows = await db
    .select({
      id: clinicalEntry.id,
      data: clinicalEntry.occurredOn,
      esame: labResultDetail.analyte,
      valore: labResultDetail.value,
      unita: labResultDetail.unit,
      minimo: labResultDetail.referenceLow,
      massimo: labResultDetail.referenceHigh,
      intervallo: labResultDetail.referenceText,
      codicePrestazione: labResultDetail.serviceCode,
      // Per abbinare la scheda della linea guida all'esame (D445).
      codiceLoinc: labResultDetail.loincCode,
    })
    .from(labResultDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, labResultDetail.entryId))
    .where(
      and(
        eq(clinicalEntry.patientId, patientId),
        eq(clinicalEntry.status, 'active'),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
      ),
    )
    .orderBy(desc(clinicalEntry.occurredOn), labResultDetail.analyte);
  // Dalla tappa 15 la pagina Esami li aggiunge: li scrive il medico, come le altre voci.
  return {
    esami: rows,
    // I limiti delle schede delle linee guida scelti dal medico per il paziente (D445).
    limiti: await activeLabLimits(db, patientId),
    puoScrivere: can(actor, 'clinical.write', at).allowed,
  };
}

/** Ultimo valore di ogni parametro negli ultimi 12 mesi, per il riepilogo. */
export async function latestMeasurements(
  db: Database,
  patientId: string,
  reservedAllowed: boolean,
) {
  const since = new Date();
  since.setMonth(since.getMonth() - 12);
  const rows = await db
    .select({
      data: clinicalEntry.occurredOn,
      parametro: measurementDetail.measure,
      valore: measurementDetail.value,
      unita: measurementDetail.unit,
    })
    .from(measurementDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, measurementDetail.entryId))
    .where(
      and(
        eq(clinicalEntry.patientId, patientId),
        eq(clinicalEntry.status, 'active'),
        gte(clinicalEntry.occurredOn, since.toISOString().slice(0, 10)),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
      ),
    )
    .orderBy(desc(clinicalEntry.occurredOn));
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.parametro) ? false : (seen.add(r.parametro), true)));
}
