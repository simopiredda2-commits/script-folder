import {
  ALLERGY_AGENT_DB,
  ALLERGY_CRITICALITY_DB,
  ALLERGY_KIND_DB,
  CRITICALITY_HL7,
  intoleranceType,
  keyOf,
  lifestyleFor,
  MOTOR_CAPACITIES,
  PREGNANCY_COUNTS,
  PROBLEM_CATEGORY_KIND,
  problemStatusDef,
  problemStatusFromKind,
  problemIcd9Code,
  PSS_UCUM,
  PSS_VITALS,
  relativeByCode,
  routeFor,
  type AllergyAgent,
  plainText,
} from '@mmg/domain';
import {
  FSE_DICTIONARIES,
  fseDictionaryEntry,
  itDate,
  loincEntry,
  ucumUnit,
  EXEMPTION_CATALOG,
  type CdaAddress,
  type CdaAllergy,
  type CdaExemption,
  type CdaFamilyCondition,
  type CdaLabResult,
  type CdaLifestyle,
  type CdaPregnancyNote,
  type CdaProblem,
  type CdaTherapy,
  type CdaVaccination,
  type CdaVital,
  type CdaCarePlanActivity,
  type CdaDevice,
  type CdaDiseaseNetwork,
  type CdaEncounter,
  type CdaOrganDonation,
  type CdaProcedure,
} from '@mmg/integrations';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { icd9Procedure } from '../clinical/entries';
import type { Database } from '../db/client';
import {
  allergyDetail,
  anamnesisCount,
  anamnesisDetail,
  clinicalEntry,
  exemption,
  functionalStatusDetail,
  labResultDetail,
  measurementDetail,
  problemDetail,
  riskFactorDetail,
  therapy,
  vaccinationDetail,
  carePlanDetail,
  deviceDetail,
  diseaseNetworkDetail,
  encounterDetail,
  organDonationDetail,
  procedureDetail,
} from '../db/schema';

/**
 * Composizione del Profilo Sanitario Sintetico dalla cartella (tappa 11, D134). Si propongono
 * i dati obbligatori del DM 27/6/2025; i facoltativi si propongono anche loro, e il medico toglie
 * quello che non vuole. Le voci oscurate non entrano mai (DM 7/9/2023, art. 4, c. 3); le
 * riservate non si propongono. Il medico controlla tutto prima della validazione.
 */

export interface PssItem<T> {
  /** Voce di origine: la voce della cartella o la terapia. */
  id: string;
  etichetta: string;
  incluso: boolean;
  /** Che cosa manca perché la voce possa entrare; vuoto se può entrare. */
  manca: string[];
  dati: T;
}

export interface PssMotorCapacity {
  id: string;
  code: string;
  display: string;
  since: string;
}

export interface PssSections {
  allergie: PssItem<CdaAllergy>[];
  terapie: PssItem<CdaTherapy>[];
  problemi: PssItem<CdaProblem>[];
  anamnesiFamiliare: PssItem<CdaFamilyCondition>[];
  parametri: PssItem<CdaVital>[];
  stiliDiVita: PssItem<CdaLifestyle>[];
  capacitaMotoria: PssItem<PssMotorCapacity>[];
  /** Sezioni con i dati già in cartella, dal 1/12/2026 (D307). */
  esenzioni: PssItem<CdaExemption>[];
  vaccinazioni: PssItem<CdaVaccination>[];
  gravidanze: PssItem<CdaPregnancyNote>[];
  esami: PssItem<CdaLabResult>[];
  /** Le sezioni che mancavano al caso 476, con le voci nuove in cartella (D309). */
  dispositivi: PssItem<CdaDevice>[];
  pianoDiCura: PssItem<CdaCarePlanActivity>[];
  procedure: PssItem<CdaProcedure>[];
  visiteRicoveri: PssItem<CdaEncounter>[];
  /** L'ultima dichiarazione, se c'è: la sezione ne ha una sola. */
  donazioneOrgani: PssItem<CdaOrganDonation>[];
  retiDiPatologia: PssItem<CdaDiseaseNetwork>[];
}

export const PSS_SECTION_KEYS = [
  'allergie',
  'terapie',
  'problemi',
  'anamnesiFamiliare',
  'parametri',
  'stiliDiVita',
  'capacitaMotoria',
  'esenzioni',
  'vaccinazioni',
  'gravidanze',
  'esami',
  'dispositivi',
  'pianoDiCura',
  'procedure',
  'visiteRicoveri',
  'donazioneOrgani',
  'retiDiPatologia',
] as const satisfies readonly (keyof PssSections)[];
export type PssSectionKey = (typeof PSS_SECTION_KEYS)[number];

/** Quando una sezione obbligatoria resta vuota: «nessuna nota» o «nessuna informazione». */
export interface PssAbsences {
  allergie: 'no-known-allergies' | 'no-allergy-info';
  terapie: 'no-known-medications' | 'no-medication-info';
  problemi: 'no-known-problems' | 'no-problem-info';
  anamnesiFamiliare: 'no-known-problems' | 'no-problem-info';
}

export interface PssContent {
  composto: string;
  paziente: {
    cf: string;
    nome: string;
    cognome: string;
    sesso: 'M' | 'F' | null;
    nascita: string;
    luogoNascita: CdaAddress | null;
  };
  sezioni: PssSections;
  /** Per difetto «nessuna informazione»: «nessuna nota» lo decide il medico. */
  assenze: PssAbsences;
  esclusi: { oscurate: number; riservate: number };
  /**
   * Voci che non possono entrare così come sono, con il motivo e la sezione in cui andrebbero
   * (la sezione dalle bozze dell'audit D259 in poi).
   */
  nonInseribili: { etichetta: string; motivo: string; sezione?: PssSectionKey }[];
}

/**
 * Il contenuto salvato di un Profilo: un Profilo composto prima delle sezioni nuove (D307, D309)
 * non le ha, e le ha vuote.
 */
export function readContent(raw: unknown): PssContent {
  const c = raw as PssContent;
  const missing = PSS_SECTION_KEYS.filter((k) => !Array.isArray(c.sezioni[k]));
  if (!missing.length) return c;
  return { ...c, sezioni: { ...c.sezioni, ...Object.fromEntries(missing.map((k) => [k, []])) } };
}

export const DEFAULT_ABSENCES: PssAbsences = {
  allergie: 'no-allergy-info',
  terapie: 'no-medication-info',
  problemi: 'no-problem-info',
  anamnesiFamiliare: 'no-problem-info',
};

/** «Nessuna … nota» per ogni sezione obbligatoria, con le parole della pagina. */
const KNOWN_ABSENCE = {
  allergie: {
    value: 'no-known-allergies',
    title: 'Allergie e intolleranze',
    label: 'Nessuna allergia nota',
  },
  terapie: {
    value: 'no-known-medications',
    title: 'Terapie farmacologiche',
    label: 'Nessuna terapia nota',
  },
  problemi: {
    value: 'no-known-problems',
    title: 'Patologie croniche',
    label: 'Nessun problema noto',
  },
  anamnesiFamiliare: {
    value: 'no-known-problems',
    title: 'Anamnesi familiare',
    label: 'Nessuna patologia nota in famiglia',
  },
} as const satisfies Record<keyof PssAbsences, { value: string; title: string; label: string }>;

/** Voci della cartella per una sezione: quelle proposte e quelle che non possono entrare. */
export function recordedIn(c: PssContent, key: keyof PssAbsences): number {
  return (
    (c.sezioni[key] as PssItem<unknown>[]).length +
    c.nonInseribili.filter((n) => n.sezione === key).length
  );
}

/**
 * «Nessuna … nota» dice che in cartella non c'è niente (audit D259): con voci in cartella,
 * anche se nessuna entra, il Profilo direbbe il falso. Si scrive «Nessuna informazione», oppure si
 * includono le voci. Che cosa non va, una riga per sezione; vuoto se le assenze sono vere.
 */
export function absenceProblems(c: PssContent): string[] {
  return (Object.keys(KNOWN_ABSENCE) as (keyof PssAbsences)[]).flatMap((key) => {
    const known = KNOWN_ABSENCE[key];
    const included = (c.sezioni[key] as PssItem<unknown>[]).some((i) => i.incluso);
    return c.assenze[key] === known.value && !included && recordedIn(c, key) > 0
      ? [
          `${known.title}: in cartella ci sono voci, quindi «${known.label}» non si può scrivere. Includi le voci che possono entrare, o scegli «Nessuna informazione»`,
        ]
      : [];
  });
}

const CRITICALITY_FROM_DB = Object.fromEntries(
  Object.entries(ALLERGY_CRITICALITY_DB).map(([k, v]) => [
    v,
    CRITICALITY_HL7[k as keyof typeof CRITICALITY_HL7],
  ]),
) as Record<string, 'L' | 'M' | 'H'>;

/** Quello che la cartella offre al Profilo, voce per voce. */
export async function composePss(
  db: Database,
  patientId: string,
  today: string,
  options: {
    /** Le descrizioni delle esenzioni dal catalogo in vigore (D244); senza, restano i codici. */
    exemptionDescriptions?: (
      codes: readonly string[],
      date: string,
    ) => Promise<Map<string, string>>;
  } = {},
): Promise<Omit<PssContent, 'paziente' | 'composto'>> {
  const entries = await db
    .select()
    .from(clinicalEntry)
    .where(and(eq(clinicalEntry.patientId, patientId), eq(clinicalEntry.status, 'active')))
    .orderBy(desc(clinicalEntry.occurredOn), desc(clinicalEntry.createdAt));
  const excluded = { oscurate: 0, riservate: 0 };
  const usable = entries.filter((e) => {
    if (e.obscured) {
      excluded.oscurate++;
      return false;
    }
    if (e.reserved) {
      excluded.riservate++;
      return false;
    }
    return true;
  });
  const byId = new Map(usable.map((e) => [e.id, e]));
  const ids = [...byId.keys()];
  const of = <T extends { entryId: string }>(rows: T[]) =>
    rows.filter((r) => byId.has(r.entryId)).map((r) => ({ e: byId.get(r.entryId)!, d: r }));
  const [problems, allergies, anamnesis, measures, risks, functional, vaccinations, labResults] =
    ids.length
      ? await Promise.all([
          db.select().from(problemDetail).where(inArray(problemDetail.entryId, ids)),
          db.select().from(allergyDetail).where(inArray(allergyDetail.entryId, ids)),
          db.select().from(anamnesisDetail).where(inArray(anamnesisDetail.entryId, ids)),
          db.select().from(measurementDetail).where(inArray(measurementDetail.entryId, ids)),
          db.select().from(riskFactorDetail).where(inArray(riskFactorDetail.entryId, ids)),
          db
            .select()
            .from(functionalStatusDetail)
            .where(inArray(functionalStatusDetail.entryId, ids)),
          db.select().from(vaccinationDetail).where(inArray(vaccinationDetail.entryId, ids)),
          db.select().from(labResultDetail).where(inArray(labResultDetail.entryId, ids)),
        ])
      : [[], [], [], [], [], [], [], []];
  const order = (a: { e: { occurredOn: string } }, b: { e: { occurredOn: string } }) =>
    b.e.occurredOn.localeCompare(a.e.occurredOn);
  const notInsertable: PssContent['nonInseribili'] = [];

  // Allergie: le attive proposte; le non più attive a scelta del medico.
  const allergie: PssItem<CdaAllergy>[] = of(allergies)
    .sort(order)
    .map(({ e, d }) => {
      const agent: AllergyAgent =
        (d.agentCategory ? keyOf(ALLERGY_AGENT_DB, d.agentCategory) : undefined) ??
        (d.drugRelated ? 'farmaco' : 'altro');
      const kind = keyOf(ALLERGY_KIND_DB, d.kind) ?? 'allergia';
      // Le note senza i segni dell'evidenza (D315): nel Profilo vanno solo le parole.
      const comment = [d.reaction, e.notes && plainText(e.notes)].filter(Boolean).join('. ');
      return {
        id: e.id,
        etichetta: d.substance,
        incluso: d.active,
        manca: [],
        dati: {
          id: e.id,
          type: intoleranceType(kind, agent),
          agent:
            d.agentCode && d.agentSystem
              ? {
                  code: d.agentCode,
                  system: d.agentSystem as 'AIC' | 'ATC' | 'ALLERGENI',
                  display: d.substance,
                }
              : { text: d.substance },
          status: d.active ? 'active' : 'inactive',
          onsetOn: e.occurredOn,
          endOn: d.active ? null : today,
          criticality: d.criticality ? (CRITICALITY_FROM_DB[d.criticality] ?? null) : null,
          comment: comment || null,
        },
      };
    });

  // Problemi: cronici in corso o non attivi, organi mancanti, trapianti e malformazioni proposti;
  // gli altri no. Il sospetto non entra: il Profilo non sa dire una diagnosi da confermare (D313).
  const problemi: PssItem<CdaProblem>[] = of(problems)
    .sort(order)
    .map(({ e, d }) => {
      const category = keyOf(PROBLEM_CATEGORY_KIND, d.category) ?? 'diagnosi';
      const state = problemStatusDef(problemStatusFromKind(d.state));
      const organ = category === 'organo_mancante';
      const dictionary =
        organ && d.icdCode
          ? fseDictionaryEntry(FSE_DICTIONARIES.missingOrgans, d.icdCode)
          : undefined;
      // Il Profilo vuole ICD-9-CM (schematron 4.0): per un problema in ICD-10-IM vale il codice
      // ICD-9-CM che il medico ha scelto (D311).
      const code = organ ? d.icdCode : problemIcd9Code(d);
      const manca = !state.pss
        ? ['Problema sospetto: il Profilo non ha uno stato per una diagnosi da confermare']
        : !code
          ? [
              d.icdSystem === 'ICD-10-IM'
                ? 'Manca il codice ICD-9-CM del problema: con ICD-10-IM si sceglie nel problema'
                : 'Manca il codice ICD-9-CM del problema',
            ]
          : organ && !dictionary
            ? ['Il codice non è nell’elenco ufficiale degli organi mancanti']
            : [];
      const proposed =
        category !== 'diagnosi' ||
        (d.chronic && (state.pss === 'active' || state.pss === 'inactive'));
      return {
        id: e.id,
        etichetta:
          state.key === 'attivo'
            ? d.description
            : `${d.description} (${state.label.toLowerCase()})`,
        incluso: proposed && !manca.length,
        manca,
        dati: {
          id: e.id,
          code: {
            code: code ?? '',
            system: organ ? 'ORGANI_MANCANTI' : 'ICD9CM',
            display: dictionary?.description ?? d.description,
          },
          text: d.description,
          state: state.pss ?? 'active',
          stateLabel: state.label,
          chronic: d.chronic,
          onsetOn: d.onsetOn,
          resolvedOn: d.resolvedOn,
        },
      };
    });

  // Anamnesi familiare: entra solo con il parente e il codice della patologia.
  const anamnesiFamiliare: PssItem<CdaFamilyCondition>[] = [];
  for (const { e, d } of of(anamnesis).sort(order)) {
    if (d.section !== 'family') continue;
    const relative = d.relativeCode ? relativeByCode(d.relativeCode) : undefined;
    if (!relative || !d.icdCode) {
      notInsertable.push({
        etichetta: `Anamnesi familiare: ${d.text.slice(0, 80)}`,
        motivo: 'Indica il parente e il codice ICD-9-CM della patologia',
        sezione: 'anamnesiFamiliare',
      });
      continue;
    }
    anamnesiFamiliare.push({
      id: e.id,
      etichetta: `${relative.label}: ${d.text}`,
      incluso: true,
      manca: [],
      dati: {
        id: e.id,
        relative: { code: relative.code, display: relative.label, sex: relative.sex },
        code: { code: d.icdCode, display: d.text },
        text: d.text,
        onsetAge: d.onsetAge,
        recordedOn: e.occurredOn,
      },
    });
  }

  // Parametri: l'ultimo valore di altezza, peso, BMI e pressione (facoltativi, proposti).
  const parametri: PssItem<CdaVital>[] = [];
  const seenMeasures = new Set<string>();
  for (const { e, d } of of(measures).sort(order)) {
    const def = PSS_VITALS[d.measure as keyof typeof PSS_VITALS];
    if (!def || seenMeasures.has(d.measure)) continue;
    seenMeasures.add(d.measure);
    // L'unità scritta in cartella, con il suo codice UCUM: anche grammi e metri (D312).
    const ucum = PSS_UCUM[d.unit];
    parametri.push({
      id: e.id,
      etichetta: `${d.measure}: ${d.value} ${d.unit} (${itDate(e.occurredOn)})`,
      incluso: !!ucum,
      manca: ucum ? [] : [`L’unità ${d.unit} non ha un codice UCUM per il Profilo`],
      dati: {
        id: e.id,
        loinc: def.loinc,
        label: d.measure,
        value: d.value,
        unit: ucum ?? def.unit,
        measuredOn: e.occurredOn,
      },
    });
  }

  // Stili di vita: l'ultimo valore di fumo, alcol e attività fisica.
  const stiliDiVita: PssItem<CdaLifestyle>[] = [];
  const seenFactors = new Set<string>();
  for (const { e, d } of of(risks).sort(order)) {
    const map = lifestyleFor(d.factor);
    if (!map) {
      notInsertable.push({
        etichetta: `${d.factor}: ${d.value}`,
        motivo: 'Il Profilo ha i codici solo per fumo, alcol e attività fisica',
        sezione: 'stiliDiVita',
      });
      continue;
    }
    if (seenFactors.has(map.factor)) continue;
    seenFactors.add(map.factor);
    stiliDiVita.push({
      id: e.id,
      etichetta: `${map.label}: ${d.value}`,
      incluso: true,
      manca: [],
      dati: {
        id: e.id,
        loinc: map.loinc,
        label: map.label,
        text: d.value,
        recordedOn: e.occurredOn,
      },
    });
  }

  // Capacità motoria: l'ultima.
  const capacitaMotoria: PssItem<PssMotorCapacity>[] = [];
  const latest = of(functional).sort(order)[0];
  if (latest) {
    const m = MOTOR_CAPACITIES.find((x) => x.code === latest.d.motorCapacity);
    if (m)
      capacitaMotoria.push({
        id: latest.e.id,
        etichetta: `${m.label} (dal ${itDate(latest.e.occurredOn)})`,
        incluso: true,
        manca: [],
        dati: { id: latest.e.id, code: m.code, display: m.label, since: latest.e.occurredOn },
      });
  }

  // Terapie: le croniche in corso proposte; le altre a scelta. Le riservate non si propongono.
  const therapies = await db
    .select()
    .from(therapy)
    .where(and(eq(therapy.patientId, patientId), eq(therapy.status, 'active')))
    .orderBy(therapy.startOn);
  const terapie: PssItem<CdaTherapy>[] = [];
  for (const t of therapies) {
    if (t.reserved) {
      excluded.riservate++;
      continue;
    }
    const route = routeFor(t.route);
    const manca = [
      ...(!t.drugAic && !t.atc ? ['Manca il codice AIC o ATC del farmaco'] : []),
      ...(!route ? ['Scegli la via di somministrazione nella scheda della terapia'] : []),
    ];
    const dosage = [
      t.dose && `${t.dose}${t.doseUnit ? ` ${t.doseUnit}` : ''}`,
      t.frequency,
      t.timeOfDay,
    ]
      .filter(Boolean)
      .join(', ');
    terapie.push({
      id: t.id,
      etichetta: t.drugName,
      incluso: t.kind === 'chronic' && !manca.length,
      manca,
      dati: {
        id: t.id,
        drug: { aic: t.drugAic, atc: t.atc, name: t.drugName, atcName: t.activeIngredient },
        route: route
          ? { code: route.code, display: route.display, label: route.label }
          : { code: '', display: '' },
        startOn: t.startOn,
        endOn: t.endOn,
        status: 'active',
        dosage: dosage || null,
      },
    });
  }

  // Esenzioni (D307): quelle registrate e non annullate; le valide alla data proposte, le scadute a
  // scelta. Il codice va nel catalogo nazionale: un catalogo della regione lo darà il suo pacchetto.
  const exemptionRows = await db
    .select()
    .from(exemption)
    .where(and(eq(exemption.patientId, patientId), isNull(exemption.annulledAt)))
    .orderBy(desc(exemption.validFrom));
  const descriptions = options.exemptionDescriptions
    ? await options.exemptionDescriptions(
        exemptionRows.map((x) => x.code),
        today,
      )
    : new Map<string, string>();
  const esenzioni: PssItem<CdaExemption>[] = exemptionRows.map((x) => {
    const active = !x.validTo || x.validTo >= today;
    const display = descriptions.get(x.code.trim()) ?? null;
    return {
      id: x.id,
      etichetta: `${x.code}${display ? ` – ${display}` : ''}${x.validTo ? ` (fino al ${itDate(x.validTo)})` : ''}`,
      incluso: active,
      manca: [],
      dati: {
        id: x.id,
        code: x.code.trim(),
        codeSystem: EXEMPTION_CATALOG,
        display,
        fromOn: x.validFrom,
        toOn: x.validTo,
        active,
      },
    };
  });

  // Vaccinazioni (D307): tutte proposte. Il vaccino scelto dalla banca dati con l'AIC e l'ATC
  // (D310); quelli di prima con il nome scritto in cartella.
  const vaccinazioni: PssItem<CdaVaccination>[] = of(vaccinations)
    .sort(order)
    .map(({ e, d }) => ({
      id: e.id,
      etichetta: `${d.vaccine} (${itDate(e.occurredOn)})`,
      incluso: true,
      manca: [],
      dati: {
        id: e.id,
        vaccine: d.aicCode
          ? { code: d.aicCode, system: 'AIC' as const, display: d.vaccine, atc: d.atcCode }
          : { text: d.vaccine },
        givenOn: e.occurredOn,
        lot: d.lot,
        doseNumber: d.doseNumber,
        comment: e.notes && plainText(e.notes),
      },
    }));

  // Gravidanze e parto (D307): le voci dell'anamnesi delle gravidanze, il testo e i numeri della
  // storia ostetrica con i codici LOINC (D310), nell'ordine del dominio.
  const pregnancyEntries = of(anamnesis).filter(({ d }) => d.section === 'pregnancies');
  const pregnancyCounts = pregnancyEntries.length
    ? await db
        .select()
        .from(anamnesisCount)
        .where(
          inArray(
            anamnesisCount.entryId,
            pregnancyEntries.map(({ e }) => e.id),
          ),
        )
    : [];
  const gravidanze: PssItem<CdaPregnancyNote>[] = pregnancyEntries.sort(order).map(({ e, d }) => {
    const counts = PREGNANCY_COUNTS.flatMap((c) => {
      const row = pregnancyCounts.find((r) => r.entryId === e.id && r.code === c.code);
      return row ? [{ code: c.code, display: c.label, value: row.value }] : [];
    });
    const label = [d.text, counts.map((c) => `${c.display} ${c.value}`).join(', ')]
      .filter(Boolean)
      .join(' · ');
    return {
      id: e.id,
      etichetta: label.length > 120 ? `${label.slice(0, 117)}…` : label,
      incluso: true,
      manca: [],
      dati: { id: e.id, text: d.text, recordedOn: e.occurredOn, counts },
    };
  });

  // Esami (D307): i risultati di laboratorio, a scelta del medico; nessuno proposto da sé.
  const esami: PssItem<CdaLabResult>[] = of(labResults)
    .sort(order)
    .map(({ e, d }) => ({
      id: e.id,
      etichetta: `${d.analyte}: ${d.value}${d.unit ? ` ${d.unit}` : ''} (${itDate(e.occurredOn)})`,
      incluso: false,
      manca: [],
      dati: {
        id: e.id,
        analyte: d.analyte,
        value: d.value,
        unit: d.unit,
        referenceLow: d.referenceLow,
        referenceHigh: d.referenceHigh,
        referenceText: d.referenceText,
        performedOn: e.occurredOn,
        // Il codice LOINC scelto dal medico e l'unità, se è UCUM (D310).
        loinc: d.loincCode
          ? {
              code: d.loincCode,
              display: d.loincDescription ?? loincEntry(d.loincCode)?.description ?? d.analyte,
            }
          : null,
        ucum: d.unit ? ucumUnit(d.unit) !== undefined : false,
      },
    }));

  // Le sezioni che mancavano al caso 476 (D309): le voci nuove della cartella.
  const [devices, encounters, procedures, plans, donations, networks] = ids.length
    ? await Promise.all([
        db.select().from(deviceDetail).where(inArray(deviceDetail.entryId, ids)),
        db.select().from(encounterDetail).where(inArray(encounterDetail.entryId, ids)),
        db.select().from(procedureDetail).where(inArray(procedureDetail.entryId, ids)),
        db.select().from(carePlanDetail).where(inArray(carePlanDetail.entryId, ids)),
        db.select().from(organDonationDetail).where(inArray(organDonationDetail.entryId, ids)),
        db.select().from(diseaseNetworkDetail).where(inArray(diseaseNetworkDetail.entryId, ids)),
      ])
    : [[], [], [], [], [], []];

  // Protesi, impianti e ausili: tutti proposti.
  const dispositivi: PssItem<CdaDevice>[] = of(devices)
    .sort(order)
    .map(({ e, d }) => ({
      id: e.id,
      etichetta: `${d.description || d.cndDescription}${d.suppliedOn ? ` (${itDate(d.suppliedOn)})` : ''}`,
      incluso: true,
      manca: [],
      dati: {
        id: e.id,
        cnd: { code: d.cndCode, display: d.cndDescription },
        text: d.description || d.cndDescription,
        suppliedOn: d.suppliedOn,
      },
    }));

  // Visite e ricoveri: le voci registrate dal medico, proposte; servono anche agli interventi.
  const encounterOf = (
    e: { id: string; occurredOn: string },
    d: typeof encounterDetail.$inferSelect,
  ): CdaEncounter => ({
    id: e.id,
    type: { code: d.typeCode, display: d.typeDescription },
    facility: d.facility,
    fromOn: e.occurredOn,
    toOn: d.endedOn,
    reason: d.reason,
  });
  const encounterById = new Map(of(encounters).map(({ e, d }) => [e.id, encounterOf(e, d)]));
  const visiteRicoveri: PssItem<CdaEncounter>[] = of(encounters)
    .sort(order)
    .map(({ e, d }) => ({
      id: e.id,
      etichetta: `${[d.typeDescription, d.facility].filter(Boolean).join(', ')} (${itDate(e.occurredOn)}${d.endedOn && d.endedOn !== e.occurredOn ? ` – ${itDate(d.endedOn)}` : ''})`,
      incluso: true,
      manca: [],
      dati: encounterOf(e, d),
    }));

  // Interventi e procedure: tutti proposti, con la diagnosi e la visita o il ricovero collegati.
  const procedure: PssItem<CdaProcedure>[] = of(procedures)
    .sort(order)
    .map(({ e, d }) => ({
      id: e.id,
      etichetta: `${d.description} (${itDate(e.occurredOn)})`,
      incluso: true,
      manca: [],
      dati: {
        id: e.id,
        code: d.code
          ? { code: d.code, display: icd9Procedure(d.code)?.description ?? d.description }
          : null,
        text: d.description,
        status: d.state === 'suspended' ? 'active' : d.state,
        fromOn: e.occurredOn,
        toOn: d.endedOn,
        reason: d.reasonCode ? { code: d.reasonCode, display: d.reasonDescription } : null,
        // Solo una visita o un ricovero che entra anche lui (non oscurato, non riservato).
        encounter: d.encounterEntryId ? (encounterById.get(d.encounterEntryId) ?? null) : null,
      },
    }));

  // Piano di cura: le attività non ancora fatte, proposte.
  const pianoDiCura: PssItem<CdaCarePlanActivity>[] = of(plans)
    .filter(({ d }) => !d.doneOn)
    .sort((a, b) => a.d.plannedFrom.localeCompare(b.d.plannedFrom))
    .map(({ e, d }) => {
      const base = { id: e.id, text: d.description, fromOn: d.plannedFrom, toOn: d.plannedTo };
      const dati: CdaCarePlanActivity =
        d.activity === 'medication'
          ? {
              ...base,
              kind: 'medication',
              drug: { aic: d.code ?? '', atc: d.atcCode, name: d.codeDescription ?? d.description },
            }
          : d.activity === 'encounter'
            ? {
                ...base,
                kind: 'encounter',
                type: { code: d.code ?? '', display: d.codeDescription ?? '' },
              }
            : d.activity === 'exam'
              ? {
                  ...base,
                  kind: 'exam',
                  loinc: { code: d.code ?? '', display: d.codeDescription ?? d.description },
                }
              : {
                  ...base,
                  kind: 'procedure',
                  code: d.code
                    ? { code: d.code, display: d.codeDescription ?? d.description }
                    : null,
                };
      const manca =
        d.activity === 'medication' && !d.code
          ? ['Manca il codice AIC del farmaco o del vaccino']
          : d.activity === 'exam' && !d.code
            ? ['Manca il codice LOINC dell’esame']
            : [];
      return {
        id: e.id,
        etichetta: `${d.description} (${itDate(d.plannedFrom)})`,
        incluso: !manca.length,
        manca,
        dati,
      };
    });

  // Donazione degli organi: l'ultima dichiarazione, proposta.
  const lastDonation = of(donations).sort(order)[0];
  const donazioneOrgani: PssItem<CdaOrganDonation>[] = lastDonation
    ? [
        {
          id: lastDonation.e.id,
          etichetta: `${lastDonation.d.choice === 'consent' ? 'Assenso' : 'Dissenso'} (${itDate(lastDonation.e.occurredOn)})`,
          incluso: true,
          manca: [],
          dati: {
            id: lastDonation.e.id,
            choice: lastDonation.d.choice,
            declaredOn: lastDonation.e.occurredOn,
            where: lastDonation.d.declaredWhere,
          },
        },
      ]
    : [];

  // Reti di patologia: quelle in corso o sospese proposte, le concluse a scelta.
  const retiDiPatologia: PssItem<CdaDiseaseNetwork>[] = of(networks)
    .sort(order)
    .map(({ e, d }) => ({
      id: e.id,
      etichetta: `${d.networkName}${d.joinedOn ? ` (dal ${itDate(d.joinedOn)})` : ''}`,
      incluso: d.state === 'active' || d.state === 'suspended',
      manca: [],
      dati: {
        id: e.id,
        network:
          d.networkCode && d.networkCodeSystem
            ? { code: d.networkCode, system: d.networkCodeSystem, display: d.networkName }
            : { text: d.networkName },
        status: d.state,
        fromOn: d.joinedOn,
        toOn: d.leftOn,
        comment: e.notes && plainText(e.notes),
      },
    }));

  return {
    sezioni: {
      allergie,
      terapie,
      problemi,
      anamnesiFamiliare,
      parametri,
      stiliDiVita,
      capacitaMotoria,
      esenzioni,
      vaccinazioni,
      gravidanze,
      esami,
      dispositivi,
      pianoDiCura,
      procedure,
      visiteRicoveri,
      donazioneOrgani,
      retiDiPatologia,
    },
    assenze: { ...DEFAULT_ABSENCES },
    esclusi: excluded,
    nonInseribili: notInsertable,
  };
}

/** Le scelte del medico su un contenuto nuovo: si tengono quelle sulle voci che ci sono ancora. */
export function keepChoices(fresh: PssContent, previous: PssContent | null): PssContent {
  if (!previous) return fresh;
  const out = structuredClone(fresh);
  for (const key of PSS_SECTION_KEYS) {
    const before = new Map(
      ((previous.sezioni[key] ?? []) as PssItem<unknown>[]).map((i) => [i.id, i.incluso]),
    );
    for (const item of out.sezioni[key] as PssItem<unknown>[]) {
      const was = before.get(item.id);
      if (was !== undefined) item.incluso = was && !item.manca.length;
    }
  }
  out.assenze = { ...previous.assenze };
  // Una «nessuna … nota» scelta prima non vale più se ora in cartella ci sono voci (audit D259).
  for (const key of Object.keys(KNOWN_ABSENCE) as (keyof PssAbsences)[])
    if (out.assenze[key] === KNOWN_ABSENCE[key].value && recordedIn(out, key) > 0)
      out.assenze = { ...out.assenze, [key]: DEFAULT_ABSENCES[key] };
  return out;
}
