/**
 * Voci cliniche scritte dall'interfaccia (tappa 9), dal paragrafo «Cartella del paziente» di
 * docs/requisiti.md: problemi e diagnosi, allergie e reazioni avverse, diario clinico, parametri,
 * anamnesi, stili di vita e fattori di rischio, esame obiettivo e valutazioni. Dalla tappa 15
 * anche vaccinazioni ed esami di laboratorio, che si scrivono a mano e arrivano dall'importazione.
 *
 * Solo controlli formali (regola 3): nessun giudizio sui valori, nessun calcolo clinico (R12).
 * Le voci non si cancellano: si annullano con un motivo, e lo storico resta.
 */

import type { InsuredKind, WorkSector } from './occupational-disease';
import { AGE_OF_MAJORITY, ageAt } from './sick-leave';

/** Tipi di voce che si scrivono dalla cartella, con il nome usato dall'interfaccia. */
export const ENTRY_TYPES = [
  'problema',
  'diario',
  'misura',
  'anamnesi',
  'allergia',
  'stile_di_vita',
  'esame_obiettivo',
  'capacita_motoria',
  'vaccinazione',
  'esame_laboratorio',
  // Le voci delle sezioni del Profilo che mancavano al caso 476 (D309).
  'dispositivo',
  'procedura',
  'ricovero',
  'piano_di_cura',
  'donazione_organi',
  'rete_di_patologia',
  // Dati nuovi fuori dal dispositivo medico (D385, D420).
  'screening',
  'lavoro',
  // Volontà del paziente e consenso informato (D385, D421).
  'dat',
  'consenso_informato',
  // Diario della terapia anticoagulante orale (D385, D422).
  'tao',
  // Glicemie del glucometro del paziente (D385, D424).
  'glicemie',
] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

/** Tipo della voce nel database (`clinical_entry.kind`). */
export const ENTRY_KIND = {
  problema: 'problem',
  diario: 'diary',
  misura: 'measurement',
  anamnesi: 'anamnesis',
  allergia: 'allergy',
  stile_di_vita: 'risk_factor',
  esame_obiettivo: 'examination',
  capacita_motoria: 'functional_status',
  vaccinazione: 'vaccination',
  esame_laboratorio: 'lab_result',
  dispositivo: 'device',
  procedura: 'procedure',
  ricovero: 'encounter',
  piano_di_cura: 'care_plan',
  donazione_organi: 'organ_donation',
  rete_di_patologia: 'disease_network',
  screening: 'screening',
  lavoro: 'work',
  dat: 'advance_directive',
  consenso_informato: 'informed_consent',
  tao: 'anticoagulation',
  glicemie: 'glucose_diary',
} as const satisfies Record<EntryType, string>;
export type EntryKind = (typeof ENTRY_KIND)[EntryType];

/** Il tipo dell'interfaccia dal tipo del database; undefined per le voci di altre tappe. */
export function entryTypeOf(kind: string): EntryType | undefined {
  return ENTRY_TYPES.find((t) => ENTRY_KIND[t] === kind);
}

export const ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  problema: 'Problema o diagnosi',
  diario: 'Nota del diario clinico',
  misura: 'Parametro',
  anamnesi: 'Anamnesi',
  allergia: 'Allergia o reazione avversa',
  stile_di_vita: 'Stile di vita o fattore di rischio',
  esame_obiettivo: 'Esame obiettivo o valutazione',
  capacita_motoria: 'Capacità motoria',
  vaccinazione: 'Vaccinazione',
  esame_laboratorio: 'Esame di laboratorio',
  dispositivo: 'Protesi, impianto o ausilio',
  procedura: 'Intervento o procedura',
  ricovero: 'Visita o ricovero',
  piano_di_cura: 'Attività del piano di cura',
  donazione_organi: 'Dichiarazione sulla donazione degli organi',
  rete_di_patologia: 'Rete di patologia',
  screening: 'Screening oncologico',
  lavoro: 'Lavoro ed esposizioni',
  dat: 'Disposizioni anticipate di trattamento (DAT)',
  consenso_informato: 'Consenso informato',
  tao: 'Terapia anticoagulante orale (TAO)',
  glicemie: 'Glicemie del paziente',
};

/** Tipo di contatto del diario: studio, domicilio, telefono, televisita. */
export const CONTACT_TYPES = ['studio', 'domicilio', 'telefono', 'televisita'] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];
export const CONTACT_KIND = {
  studio: 'office',
  domicilio: 'home',
  telefono: 'phone',
  televisita: 'televisit',
} as const satisfies Record<ContactType, string>;
export const CONTACT_LABELS: Record<ContactType, string> = {
  studio: 'In studio',
  domicilio: 'A domicilio',
  telefono: 'Al telefono',
  televisita: 'Televisita',
};

/**
 * Sezioni dell'anamnesi: familiare, fisiologica, patologica remota, patologica prossima (dal D316,
 * requisito lombardo F1.6: la malattia di adesso, dall'inizio dei sintomi), gravidanze.
 */
export const ANAMNESIS_SECTIONS = [
  'familiare',
  'fisiologica',
  'patologica_remota',
  'patologica_prossima',
  'gravidanze',
] as const;
export type AnamnesisSection = (typeof ANAMNESIS_SECTIONS)[number];
export const ANAMNESIS_KIND = {
  familiare: 'family',
  fisiologica: 'physiological',
  patologica_remota: 'remote_pathological',
  patologica_prossima: 'recent_pathological',
  gravidanze: 'pregnancies',
} as const satisfies Record<AnamnesisSection, string>;
export const ANAMNESIS_LABELS: Record<AnamnesisSection, string> = {
  familiare: 'Familiare',
  fisiologica: 'Fisiologica',
  patologica_remota: 'Patologica remota',
  patologica_prossima: 'Patologica prossima',
  gravidanze: 'Gravidanze',
};

/** Dal valore del database alla chiave dell'interfaccia. */
export function keyOf<K extends string, V extends string>(
  map: Record<K, V>,
  value: string,
): K | undefined {
  return (Object.keys(map) as K[]).find((k) => map[k] === value);
}

/**
 * Un'altra unità in cui si può scrivere un parametro (D312): quanto vale rispetto all'unità
 * principale, come potenza di dieci, così il confronto con i limiti dello studio è esatto (1 g è
 * 10⁻³ kg, 1 m è 10² cm). È un cambio d'unità, non un calcolo clinico.
 */
export interface MeasureAlternativeUnit {
  unit: string;
  /** Esponente della potenza di dieci: 1 unità = 10^exponent unità principali. */
  exponent: number;
  /** Cifre intere al più, se non sono 4: 5 per i grammi di un bambino, 1 per i metri. */
  digits?: number;
}

export interface MeasureDefinition {
  key: string;
  label: string;
  /** L'unità principale: quella dei limiti dello studio e quella proposta per difetto. */
  unit: string;
  /** Limite fisico del valore, se c'è (una percentuale non supera 100). */
  max?: number;
  /** Le altre unità ammesse (D312): grammi per i neonati, metri. */
  alternatives?: readonly MeasureAlternativeUnit[];
}

/**
 * I parametri dei requisiti («Parametri e misure»: pressione, peso, altezza, BMI, glicemia,
 * saturazione), con l'unità in cui si scrivono; dal D312 anche la frequenza cardiaca (il polso) e la
 * frequenza respiratoria, che il confronto con la Lombardia aveva trovato mancanti, e le altre unità
 * di peso e altezza. La pressione ha due valori. Il BMI si scrive come valore misurato: il programma
 * non lo calcola, perché i calcoli clinici restano fuori dalla prima versione (requisiti, R12;
 * scelta confermata alla fermata dopo la tappa 15, D181, e all'1/12/2026, D306).
 */
export const MEASURES = [
  { key: 'pressione_sistolica', label: 'Pressione sistolica', unit: 'mmHg' },
  { key: 'pressione_diastolica', label: 'Pressione diastolica', unit: 'mmHg' },
  { key: 'frequenza_cardiaca', label: 'Frequenza cardiaca', unit: 'battiti/min' },
  { key: 'frequenza_respiratoria', label: 'Frequenza respiratoria', unit: 'atti/min' },
  {
    key: 'peso',
    label: 'Peso',
    unit: 'kg',
    alternatives: [{ unit: 'g', exponent: -3, digits: 5 }],
  },
  {
    key: 'altezza',
    label: 'Altezza',
    unit: 'cm',
    alternatives: [{ unit: 'm', exponent: 2, digits: 1 }],
  },
  { key: 'bmi', label: 'BMI', unit: 'kg/m²' },
  // La circonferenza vita, che la gestione integrata del diabete chiede (D365).
  { key: 'circonferenza_vita', label: 'Circonferenza vita', unit: 'cm' },
  { key: 'glicemia', label: 'Glicemia', unit: 'mg/dL' },
  { key: 'saturazione', label: 'Saturazione', unit: '%', max: 100 },
] as const satisfies readonly MeasureDefinition[];
export type MeasureKey = (typeof MEASURES)[number]['key'];
export const MEASURE_KEYS = MEASURES.map((m) => m.key) as [MeasureKey, ...MeasureKey[]];

export function measureByKey(key: string): MeasureDefinition | undefined {
  return MEASURES.find((m) => m.key === key);
}

/** Le unità ammesse di un parametro, la principale per prima (D312). */
export function measureUnits(def: MeasureDefinition): MeasureAlternativeUnit[] {
  return [{ unit: def.unit, exponent: 0 }, ...(def.alternatives ?? [])];
}

/**
 * I limiti di un parametro scelti dallo studio, nell'unità principale (D312): contro l'errore di
 * battitura, non valori normali. Vuoti: nessun limite, finché lo studio non li scrive.
 */
export interface MeasureLimits {
  min?: number | null;
  max?: number | null;
}

/** I centesimi di un numero con al più due decimali, come intero: il confronto resta esatto. */
const hundredths = (n: number) => Math.round(n * 100);

/**
 * Confronta un valore scritto in un'unità con un limite nell'unità principale, senza decimali
 * binari: tutti e due in centesimi, moltiplicati per la potenza di dieci che manca. Negativo se il
 * valore è minore, zero se uguale, positivo se maggiore.
 */
export function compareWithLimit(value: number, exponent: number, limit: number): number {
  const v = hundredths(value) * 10 ** Math.max(exponent, 0);
  const l = hundredths(limit) * 10 ** Math.max(-exponent, 0);
  return v - l;
}

/** Un numero come lo scrive l'interfaccia: la virgola, senza zeri in fondo. */
const italian = (n: number) => String(n).replace('.', ',');

/** Fattori proposti dai requisiti («Stili di vita e fattori di rischio»); si può scriverne altri. */
export const LIFESTYLE_FACTORS = ['Fumo', 'Alcol', 'Attività fisica'] as const;

/** Il fattore è il fumo: allora serve anche il valore codificato del SIAP (D284). */
export const isSmokingFactor = (factor: string) => factor.trim().toLowerCase() === 'fumo';

/** I limiti dello studio in parole: «da 1 a 400 kg», «fino a 400 kg», «da 1 kg in su». */
export function measureLimitsText(def: MeasureDefinition, limits: MeasureLimits): string {
  const { min, max } = limits;
  if (min != null && max != null) return `da ${italian(min)} a ${italian(max)} ${def.unit}`;
  if (max != null) return `fino a ${italian(max)} ${def.unit}`;
  if (min != null) return `da ${italian(min)} ${def.unit} in su`;
  return 'nessun limite';
}

/**
 * Valore di un parametro scritto a mano: numero positivo, con la virgola o il punto, al più due
 * decimali, nell'unità scelta fra quelle ammesse (la principale, se non si dice). Con i limiti dello
 * studio (D312) un valore fuori dai limiti si rifiuta: è un controllo contro l'errore di battitura,
 * non un giudizio sul valore (regola 3). Restituisce il numero come testo con il punto e l'unità, o
 * un messaggio d'errore.
 */
export function parseMeasureValue(
  raw: string,
  def: MeasureDefinition,
  opts: { unit?: string | null; limits?: MeasureLimits | null } = {},
): { value: string; unit: string } | { error: string } {
  const units = measureUnits(def);
  const unit = opts.unit?.trim() || def.unit;
  const u = units.find((x) => x.unit === unit);
  if (!u)
    return {
      error: `${def.label}: l’unità ${unit} non è fra quelle del parametro (${units.map((x) => x.unit).join(', ')})`,
    };
  const text = raw.trim().replace(',', '.');
  if (!new RegExp(`^\\d{1,${u.digits ?? 4}}(?:\\.\\d{1,2})?$`).test(text))
    return { error: `${def.label}: scrivi un numero, al più con due decimali` };
  const n = Number(text);
  if (n <= 0) return { error: `${def.label}: il valore dev’essere maggiore di zero` };
  if (def.max !== undefined && compareWithLimit(n, u.exponent, def.max) > 0)
    return { error: `${def.label}: il valore non può superare ${def.max} ${def.unit}` };
  const limits = opts.limits ?? {};
  if (
    (limits.min != null && compareWithLimit(n, u.exponent, limits.min) < 0) ||
    (limits.max != null && compareWithLimit(n, u.exponent, limits.max) > 0)
  )
    return {
      // Senza il valore: lo stesso messaggio va nel rapporto dell'importazione, che non ripete i
      // valori del file (D173).
      error: `${def.label}: il valore è fuori dai limiti dello studio (${measureLimitsText(def, limits)}): controlla che non sia un errore di battitura`,
    };
  return { value: String(n), unit };
}

/**
 * I limiti che lo studio scrive per un parametro (D312): numeri positivi con al più due decimali,
 * nell'unità principale, il minimo sotto il massimo, e non oltre il limite fisico del parametro
 * (la saturazione arriva a 100). Messaggi vuoti se vanno bene.
 */
export function checkMeasureLimits(def: MeasureDefinition, limits: MeasureLimits): string[] {
  const out: string[] = [];
  const { min, max } = limits;
  for (const [name, v] of [
    ['minimo', min],
    ['massimo', max],
  ] as const) {
    if (v == null) continue;
    if (!Number.isFinite(v) || v <= 0 || !/^\d{1,5}(?:\.\d{1,2})?$/.test(String(v)))
      out.push(
        `${def.label}: il ${name} dev’essere un numero maggiore di zero, al più con due decimali`,
      );
  }
  if (out.length) return out;
  if (min != null && max != null && min >= max)
    out.push(`${def.label}: il minimo dev’essere minore del massimo`);
  if (def.max !== undefined && max != null && max > def.max)
    out.push(`${def.label}: il massimo non può superare ${def.max} ${def.unit}`);
  if (def.max !== undefined && min != null && min > def.max)
    out.push(`${def.label}: il minimo non può superare ${def.max} ${def.unit}`);
  return out;
}

/**
 * Stati del problema, scelti dal medico (D313): attivo e risolto dei requisiti, più sospetto,
 * ricorrente, intermittente e non attivo chiesti alla fermata dell'1/12/2026 (F6.2.5).
 *
 * - `active`: il problema è in corso, e va fra i «problemi attivi» (riepilogo, fascia, indicazione
 *   della terapia). Come nella gerarchia degli stati clinici di HL7 (CodeSystem condition-clinical
 *   3.0.0), la ricorrenza sta dentro «attivo», la remissione e la risoluzione dentro «non attivo».
 * - `pss`: lo stato clinico nel Profilo, dove il Ministero ha due codici, attivo e non attivo
 *   (dizionario 2.16.840.1.113883.2.9.77.22.11.11, schematron 4.0, ERRORE-b166); «resolved» è un
 *   problema non attivo chiuso, con la data di risoluzione. Il sospetto è una diagnosi provvisoria
 *   (condition-ver-status di HL7), che il Profilo non sa dire: scritto come problema attivo si
 *   leggerebbe come una diagnosi, e nel Profilo non entra (`null`).
 */
export const PROBLEM_STATUSES = [
  { key: 'attivo', label: 'Attivo', active: true, pss: 'active' },
  { key: 'sospetto', label: 'Sospetto', active: true, pss: null },
  { key: 'ricorrente', label: 'Ricorrente', active: true, pss: 'active' },
  { key: 'intermittente', label: 'Intermittente', active: true, pss: 'active' },
  { key: 'non_attivo', label: 'Non attivo', active: false, pss: 'inactive' },
  { key: 'risolto', label: 'Risolto', active: false, pss: 'resolved' },
] as const satisfies readonly {
  key: string;
  label: string;
  active: boolean;
  pss: 'active' | 'inactive' | 'resolved' | null;
}[];

export type ProblemStatus = (typeof PROBLEM_STATUSES)[number]['key'];

/** Le chiavi degli stati, nell'ordine in cui si scelgono. */
export const PROBLEM_STATUS_KEYS = PROBLEM_STATUSES.map((s) => s.key) as [
  ProblemStatus,
  ...ProblemStatus[],
];

/** La definizione di uno stato del problema. */
export function problemStatusDef(key: ProblemStatus) {
  const def = PROBLEM_STATUSES.find((s) => s.key === key);
  if (!def) throw new Error(`Stato del problema sconosciuto: ${key}`);
  return def;
}

/** Il problema è in corso: va fra i problemi attivi. */
export function isActiveProblemStatus(key: ProblemStatus): boolean {
  return problemStatusDef(key).active;
}

/** Lo stato come lo conserva il database (enum `problem_state`). */
export const PROBLEM_STATUS_KIND = {
  attivo: 'active',
  sospetto: 'suspected',
  ricorrente: 'recurrent',
  intermittente: 'intermittent',
  non_attivo: 'inactive',
  risolto: 'resolved',
} as const satisfies Record<ProblemStatus, string>;

/** Lo stato del dominio da quello del database. */
export function problemStatusFromKind(kind: string): ProblemStatus {
  const key = keyOf(PROBLEM_STATUS_KIND, kind);
  if (!key) throw new Error(`Stato del problema sconosciuto nel database: ${kind}`);
  return key;
}

/** Gli stati del database che vanno fra i problemi attivi. */
export const ACTIVE_PROBLEM_KINDS = PROBLEM_STATUS_KEYS.filter(isActiveProblemStatus).map(
  (k) => PROBLEM_STATUS_KIND[k],
);

/** Problema: stato con le date, come nei requisiti («attivi o risolti, con date»). */
export interface ProblemDates {
  state: ProblemStatus;
  onsetOn?: string | null;
  resolvedOn?: string | null;
}

/** Messaggi sulle date di un problema; vuoto se va bene. */
export function checkProblemDates(p: ProblemDates, today: string): string[] {
  const out: string[] = [];
  if (p.onsetOn && p.onsetOn > today) out.push('Inizio del problema: la data è nel futuro');
  if (p.state === 'risolto' && !p.resolvedOn)
    out.push('Problema risolto: manca la data di risoluzione');
  if (p.state !== 'risolto' && p.resolvedOn)
    out.push(
      `Problema ${problemStatusDef(p.state).label.toLowerCase()}: la data di risoluzione va solo sui problemi risolti`,
    );
  if (p.resolvedOn && p.resolvedOn > today) out.push('Risoluzione: la data è nel futuro');
  if (p.onsetOn && p.resolvedOn && p.resolvedOn < p.onsetOn)
    out.push('La risoluzione non può venire prima dell’inizio');
  return out;
}

/* Vaccinazioni (tappa 15) ------------------------------------------------------------------- */

/**
 * Numero della dose: limite tecnico a due cifre, non una regola clinica. Il vaccino si scrive con
 * il suo nome: un elenco ufficiale dei vaccini non è ancora tra le banche dati (fonte da
 * individuare), quindi il nome è libero e non si controlla.
 */
export const VACCINE_DOSE_MAX = 99;

/* Esami di laboratorio (tappa 15) ----------------------------------------------------------- */

/**
 * Risultati di un referto scritti insieme: limite tecnico per una richiesta sola. Un referto
 * completo ha qualche decina di esami; oltre, si registra in più volte.
 */
export const LAB_RESULTS_MAX = 100;

/**
 * Estremo dell'intervallo di riferimento come lo stampa il laboratorio: un numero, con il segno
 * se serve (alcuni intervalli sono negativi), la virgola o il punto. Un intervallo scritto in
 * altro modo («< 200», «negativo») va nel testo.
 */
const LAB_BOUND = /^[-+]?\d+(?:[.,]\d+)*$/;
/** Con un separatore solo il numero si legge senza dubbi (la virgola o il punto come decimali). */
const LAB_BOUND_SIMPLE = /^[-+]?\d+(?:[.,]\d+)?$/;

/** Intervallo di riferimento di un esame: minimo e massimo, o il testo stampato sul referto. */
export interface LabReference {
  minimo?: string | null;
  massimo?: string | null;
}

/**
 * Controlli formali sull'intervallo di riferimento: minimo e massimo sono numeri e il minimo non
 * supera il massimo. Il confronto del valore con l'intervallo è in `labPosition` (D369).
 */
export function checkLabReference(r: LabReference): string[] {
  const out: string[] = [];
  const min = r.minimo?.trim() || null;
  const max = r.massimo?.trim() || null;
  if (min && !LAB_BOUND.test(min))
    out.push(
      'Minimo dell’intervallo: scrivi un numero; un intervallo scritto in altro modo va nel testo',
    );
  if (max && !LAB_BOUND.test(max))
    out.push(
      'Massimo dell’intervallo: scrivi un numero; un intervallo scritto in altro modo va nel testo',
    );
  if (min && max && LAB_BOUND_SIMPLE.test(min) && LAB_BOUND_SIMPLE.test(max)) {
    const n = (s: string) => Number(s.replace(',', '.'));
    if (n(min) > n(max)) out.push('Intervallo: il minimo è più grande del massimo');
  }
  return out;
}

/** Dove sta il valore rispetto all'intervallo del referto: sotto il minimo o sopra il massimo. */
export type LabPosition = 'below' | 'above';

/**
 * Un numero con il punto seguito da tre cifre («150.000», «1.020») può avere il punto delle
 * migliaia o i decimali: non si legge senza dubbi. Con lo zero davanti («0.350») sono decimali.
 */
const LAB_AMBIGUOUS = /^[-+]?[1-9]\d{0,2}\.\d{3}$/;

/** Il numero di un valore o di un limite, o null quando non si legge senza dubbi. */
export const labNumber = (s: string | null | undefined): number | null => {
  const v = s?.trim() ?? '';
  return LAB_BOUND_SIMPLE.test(v) && !LAB_AMBIGUOUS.test(v) ? Number(v.replace(',', '.')) : null;
};

/**
 * Il valore di un esame rispetto all'intervallo stampato sul suo referto (D369): «below» sotto il
 * minimo, «above» sopra il massimo, null dentro l'intervallo o quando il confronto non si fa. È il
 * confronto del risultato con i limiti fissati dall'utilizzatore, che cambia solo la
 * rappresentazione (MDCG 2019-11 rev. 1, punto f.1): i limiti sono quelli del laboratorio, che chi
 * registra trascrive e il medico conferma. Si confrontano solo numeri che si leggono senza dubbi;
 * un intervallo scritto come testo («< 200», «negativo») si legge sul referto, senza calcolo.
 */
export function labPosition(
  value: string | null | undefined,
  r: LabReference & { intervallo?: string | null },
): LabPosition | null {
  if (r.intervallo?.trim()) return null;
  const v = labNumber(value);
  if (v === null) return null;
  const min = labNumber(r.minimo);
  const max = labNumber(r.massimo);
  if (min !== null && v < min) return 'below';
  if (max !== null && v > max) return 'above';
  return null;
}

/* Le sezioni del Profilo che mancavano al caso 476 (D309) ---------------------------------- */

/**
 * Stato di un intervento o di una procedura, e dell'appartenenza a una rete di patologia: le
 * parole dell'interfaccia e il valore del database, che è lo stato del Profilo (ActStatus).
 */
export const ACT_STATES = ['in_corso', 'conclusa', 'interrotta', 'sospesa'] as const;
export type ActState = (typeof ACT_STATES)[number];
export const ACT_STATE_DB = {
  in_corso: 'active',
  conclusa: 'completed',
  interrotta: 'aborted',
  sospesa: 'suspended',
} as const satisfies Record<ActState, string>;
export const ACT_STATE_LABELS: Record<ActState, string> = {
  in_corso: 'In corso',
  conclusa: 'Conclusa',
  interrotta: 'Interrotta',
  sospesa: 'Sospesa',
};
/** Un intervento è in corso, concluso o interrotto; «sospeso» vale solo per le reti. */
export const PROCEDURE_STATES = ['conclusa', 'in_corso', 'interrotta'] as const;

/** Che cosa prevede un'attività del piano di cura. */
export const CARE_PLAN_ACTIVITIES = ['terapia', 'visita', 'procedura', 'esame'] as const;
export type CarePlanActivity = (typeof CARE_PLAN_ACTIVITIES)[number];
export const CARE_PLAN_ACTIVITY_DB = {
  terapia: 'medication',
  visita: 'encounter',
  procedura: 'procedure',
  // L'esame da fare, con il codice LOINC (D310).
  esame: 'exam',
} as const satisfies Record<CarePlanActivity, string>;
export const CARE_PLAN_ACTIVITY_LABELS: Record<CarePlanActivity, string> = {
  terapia: 'Terapia o vaccinazione',
  visita: 'Visita o ricovero',
  procedura: 'Intervento o procedura',
  esame: 'Esame',
};

/**
 * I numeri della storia ostetrica (D310), nell'anamnesi «Gravidanze e parto»: i conteggi del value
 * set PregnancyObservation_PSSIT della guida HL7 Italia v1.5, con i codici LOINC e i nomi della
 * guida. Il medico scrive quelli che sa; il programma non li somma e non li confronta (regola 3).
 */
export const PREGNANCY_COUNTS = [
  { code: '11996-6', label: 'Gravidanze' },
  { code: '11640-0', label: 'Totale nascite' },
  { code: '11636-8', label: 'Nati vivi' },
  { code: '57062-2', label: 'Nati morti' },
  { code: '11639-2', label: 'Nascite nei termini' },
  { code: '11637-6', label: 'Nascite pretermine' },
  { code: '11638-4', label: 'Nati ancora in vita' },
  { code: '11612-9', label: 'Aborti' },
  { code: '11614-5', label: 'Aborti spontanei' },
  { code: '11613-7', label: 'Aborti indotti' },
  { code: '33065-4', label: 'Gravidanza ectopica' },
] as const;
export type PregnancyCountCode = (typeof PREGNANCY_COUNTS)[number]['code'];

/**
 * Il numero più grande che si scrive (D310): due cifre bastano per la storia ostetrica, e un numero
 * più grande è quasi sempre un errore di battitura. È un limite del modulo, non un giudizio clinico.
 */
export const PREGNANCY_COUNT_MAX = 99;

/** Un conteggio della storia ostetrica è un numero intero, da 0 a 99. */
export function checkPregnancyCounts(counts: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const [code, value] of Object.entries(counts)) {
    const known = PREGNANCY_COUNTS.find((c) => c.code === code);
    if (!known) out.push(`Gravidanze e parto: il codice ${code} non è fra i numeri previsti`);
    else if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > PREGNANCY_COUNT_MAX
    )
      out.push(`${known.label}: serve un numero intero da 0 a ${PREGNANCY_COUNT_MAX}`);
  }
  return out;
}

/** La scelta sulla donazione degli organi. */
export const ORGAN_DONATION_CHOICES = ['assenso', 'dissenso'] as const;
export type OrganDonationChoice = (typeof ORGAN_DONATION_CHOICES)[number];
export const ORGAN_DONATION_DB = {
  assenso: 'consent',
  dissenso: 'refusal',
} as const satisfies Record<OrganDonationChoice, string>;
export const ORGAN_DONATION_LABELS: Record<OrganDonationChoice, string> = {
  assenso: 'Assenso',
  dissenso: 'Dissenso',
};

/**
 * Screening oncologici (D385, D420): i tre programmi dell'allegato 1 dei LEA (DPCM 12/1/2017,
 * F8). I test di primo livello vengono dagli atti che i LEA citano: le raccomandazioni del
 * Ministero del 2006 (mammografia, Pap test, ricerca del sangue occulto nelle feci,
 * rettosigmoidoscopia) e il documento di indirizzo del 2013 sul test HPV-DNA come test primario,
 * con il Pap test come triage. Il secondo livello è l'approfondimento, con il nome dell'esame
 * scritto dal medico (colposcopia, colonscopia, ecografia…).
 */
export const SCREENING_PROGRAMS = ['mammella', 'cervice_uterina', 'colon_retto'] as const;
export type ScreeningProgram = (typeof SCREENING_PROGRAMS)[number];
export const SCREENING_PROGRAM_DB = {
  mammella: 'breast',
  cervice_uterina: 'cervix',
  colon_retto: 'colorectal',
} as const satisfies Record<ScreeningProgram, string>;
export const SCREENING_PROGRAM_LABELS: Record<ScreeningProgram, string> = {
  mammella: 'Cancro della mammella',
  cervice_uterina: 'Cancro della cervice uterina',
  colon_retto: 'Cancro del colon-retto',
};

export const SCREENING_TESTS = [
  'mammografia',
  'test_hpv',
  'pap_test',
  'sangue_occulto',
  'rettosigmoidoscopia',
  'approfondimento',
] as const;
export type ScreeningTest = (typeof SCREENING_TESTS)[number];
export const SCREENING_TEST_DB = {
  mammografia: 'mammography',
  test_hpv: 'hpv_test',
  pap_test: 'pap_test',
  sangue_occulto: 'fecal_occult_blood',
  rettosigmoidoscopia: 'sigmoidoscopy',
  approfondimento: 'follow_up',
} as const satisfies Record<ScreeningTest, string>;
export const SCREENING_TEST_LABELS: Record<ScreeningTest, string> = {
  mammografia: 'Mammografia',
  test_hpv: 'Test HPV-DNA',
  pap_test: 'Pap test',
  sangue_occulto: 'Ricerca del sangue occulto nelle feci',
  rettosigmoidoscopia: 'Rettosigmoidoscopia',
  approfondimento: 'Approfondimento (secondo livello)',
};
/** I test di ogni programma: quelli di primo livello e l'approfondimento. */
export const SCREENING_PROGRAM_TESTS: Record<ScreeningProgram, readonly ScreeningTest[]> = {
  mammella: ['mammografia', 'approfondimento'],
  cervice_uterina: ['test_hpv', 'pap_test', 'approfondimento'],
  colon_retto: ['sangue_occulto', 'rettosigmoidoscopia', 'approfondimento'],
};

/** L'esito come lo scrive il medico dal referto: il programma non lo giudica. */
export const SCREENING_RESULTS = ['negativo', 'positivo', 'inadeguato'] as const;
export type ScreeningResult = (typeof SCREENING_RESULTS)[number];
export const SCREENING_RESULT_DB = {
  negativo: 'negative',
  positivo: 'positive',
  inadeguato: 'inadequate',
} as const satisfies Record<ScreeningResult, string>;
export const SCREENING_RESULT_LABELS: Record<ScreeningResult, string> = {
  negativo: 'Negativo',
  positivo: 'Positivo',
  inadeguato: 'Inadeguato, da ripetere',
};

/** Controlli formali sullo screening: il test è del programma; l'approfondimento ha un nome. */
export function checkScreening(
  program: ScreeningProgram,
  test: ScreeningTest,
  testName: string | null | undefined,
): string[] {
  const out: string[] = [];
  if (!SCREENING_PROGRAM_TESTS[program].includes(test))
    out.push(
      `${SCREENING_TEST_LABELS[test]}: non è un test dello screening scelto (${SCREENING_PROGRAM_LABELS[program].toLowerCase()})`,
    );
  if (test === 'approfondimento' && !testName?.trim())
    out.push('Approfondimento: manca il nome dell’esame');
  return out;
}

/**
 * Il gruppo sanguigno è un esame (D420): LOINC 882-1 «ABO and Rh group (Bld)» del dizionario del
 * Ministero, con il nome della prestazione 90.65.3 del catalogo senza la parentesi, e il valore
 * scritto sempre allo stesso modo, «A Rh (D) positivo»: la testata della cartella lo mostra
 * com'è. Il gruppo O con la lettera, come nel nome del sistema ABO e dell'esame.
 */
export const BLOOD_GROUP_LOINC = '882-1';
export const BLOOD_GROUP_EXAM = 'Gruppo sanguigno ABO e Rh (D)';
export const ABO_GROUPS = ['O', 'A', 'B', 'AB'] as const;
export type AboGroup = (typeof ABO_GROUPS)[number];
export const RH_FACTORS = ['positivo', 'negativo'] as const;
export type RhFactor = (typeof RH_FACTORS)[number];

/** Il valore dell'esame: «A Rh (D) positivo». */
export function bloodGroupValue(abo: AboGroup, rh: RhFactor): string {
  return `${abo} Rh (D) ${rh}`;
}

/**
 * Controlli formali su un periodo (dal, al): il secondo non viene prima del primo. Per ciò che è
 * già avvenuto (interventi, visite e ricoveri, appartenenza a una rete) nessuna data è nel futuro.
 */
export function checkPeriod(
  label: string,
  from: string | null | undefined,
  to: string | null | undefined,
  today: string | null,
): string[] {
  const out: string[] = [];
  if (today && from && from > today) out.push(`${label}: l’inizio è nel futuro`);
  if (today && to && to > today) out.push(`${label}: la fine è nel futuro`);
  if (from && to && to < from) out.push(`${label}: la fine viene prima dell’inizio`);
  return out;
}

/**
 * Stato e fine di un atto (intervento, rete di patologia): con «conclusa» o «interrotta» la fine
 * c'è; con «in corso» o «sospesa» no (regole b305 dello schematron e del Profilo).
 */
export function checkActEnd(
  label: string,
  state: ActState,
  end: string | null | undefined,
): string[] {
  const closed = state === 'conclusa' || state === 'interrotta';
  if (closed && !end)
    return [`${label}: con lo stato «${ACT_STATE_LABELS[state]}» serve la data di fine`];
  if (!closed && end)
    return [`${label}: la data di fine va solo con lo stato «Conclusa» o «Interrotta»`];
  return [];
}

/**
 * Lavoro ed esposizioni (D385, D420): un'attività lavorativa del paziente, con i campi che
 * chiedono i certificati dell'INAIL (Mod. 5 SS bis e certificato di infortunio): datore, periodo,
 * sede, settore, sotto-settore, mansione e tipo di assicurato. Le esposizioni (agenti,
 * lavorazioni) sono il rischio delle attività precedenti nel certificato di malattia
 * professionale; il rischio per la patologia lo sceglie il medico, con la malattia. Le bozze dei
 * certificati le propongono dalla cartella; il medico le controlla.
 */
export const WORK_INSURED_KIND_DB = {
  dipendente: 'employee',
  autonomo: 'self_employed',
  altro: 'other',
} as const satisfies Record<InsuredKind, string>;
export const WORK_SECTOR_DB = {
  agricoltura: 'agriculture',
  industria: 'industry',
  artigianato: 'crafts',
  servizi: 'services',
  pubblica_amministrazione: 'public_administration',
} as const satisfies Record<WorkSector, string>;

/**
 * Disposizioni anticipate di trattamento (D385, D421): legge 22 dicembre 2017, n. 219, art. 4,
 * letto su Normattiva il 9/12/2026. La cartella registra che le DAT ci sono, in che forma, dove si
 * trovano, il fiduciario e, se il paziente la dà, una copia (c. 7). Il programma non legge e non
 * giudica le volontà. Vale l'ultima dichiarazione non annullata, come per la donazione degli
 * organi.
 */
export const ADVANCE_DIRECTIVE_ACTS = ['espresse', 'revocate'] as const;
export type AdvanceDirectiveAct = (typeof ADVANCE_DIRECTIVE_ACTS)[number];
export const ADVANCE_DIRECTIVE_ACT_DB = {
  espresse: 'expressed',
  revocate: 'revoked',
} as const satisfies Record<AdvanceDirectiveAct, string>;
export const ADVANCE_DIRECTIVE_ACT_LABELS: Record<AdvanceDirectiveAct, string> = {
  espresse: 'Espresse, rinnovate o modificate',
  revocate: 'Revocate',
};

/** Le forme dell'art. 4, c. 6 e 7: per esprimere, rinnovare, modificare e revocare le DAT. */
export const ADVANCE_DIRECTIVE_FORMS = [
  'atto_pubblico',
  'scrittura_autenticata',
  'stato_civile',
  'struttura_sanitaria',
  'videoregistrazione',
  'revoca_verbale',
] as const;
export type AdvanceDirectiveForm = (typeof ADVANCE_DIRECTIVE_FORMS)[number];
export const ADVANCE_DIRECTIVE_FORM_DB = {
  atto_pubblico: 'public_deed',
  scrittura_autenticata: 'authenticated_private_deed',
  stato_civile: 'civil_registry',
  struttura_sanitaria: 'health_facility',
  videoregistrazione: 'video',
  revoca_verbale: 'verbal_revocation',
} as const satisfies Record<AdvanceDirectiveForm, string>;
export const ADVANCE_DIRECTIVE_FORM_LABELS: Record<AdvanceDirectiveForm, string> = {
  atto_pubblico: 'Atto pubblico',
  scrittura_autenticata: 'Scrittura privata autenticata',
  stato_civile:
    'Scrittura privata consegnata all’ufficio dello stato civile del comune di residenza',
  struttura_sanitaria: 'Scrittura privata consegnata a una struttura sanitaria',
  videoregistrazione:
    'Videoregistrazione o dispositivi che consentono alla persona con disabilità di comunicare',
  revoca_verbale: 'Revoca verbale in emergenza, raccolta da un medico con due testimoni',
};

/** Il fiduciario delle DAT (art. 4, c. 1 e 2), come lo scrive la cartella. */
export interface Fiduciary {
  lastName?: string | null;
  firstName?: string | null;
  phone?: string | null;
  email?: string | null;
  accepted?: boolean | null;
}

/** Controlli formali sulle DAT: la revoca verbale vale per revocare; il fiduciario ha un nome. */
export function checkAdvanceDirective(
  act: AdvanceDirectiveAct,
  form: AdvanceDirectiveForm,
  fiduciary: Fiduciary,
): string[] {
  const out: string[] = [];
  if (form === 'revoca_verbale' && act !== 'revocate')
    out.push('DAT: la dichiarazione verbale vale solo per la revoca (art. 4, c. 6)');
  const named = !!fiduciary.lastName?.trim() && !!fiduciary.firstName?.trim();
  const any =
    !!fiduciary.lastName?.trim() ||
    !!fiduciary.firstName?.trim() ||
    !!fiduciary.phone?.trim() ||
    !!fiduciary.email?.trim() ||
    !!fiduciary.accepted;
  if (act === 'revocate' && any) out.push('DAT: con la revoca non si indica il fiduciario');
  else if (any && !named) out.push('DAT: del fiduciario servono cognome e nome');
  return out;
}

/** Il messaggio del controllo dell'età delle DAT (D423). */
export const ADVANCE_DIRECTIVE_MINOR =
  'DAT: le esprime la persona maggiorenne, e nel giorno della voce il paziente era minorenne (art. 4, c. 1)';

/**
 * Le DAT le esprime la persona maggiorenne (legge 219/2017, art. 4, c. 1, letta su Normattiva il
 * 9/12/2026), e le rinnova, le cambia o le revoca chi le ha espresse (c. 6): nel giorno della voce
 * il paziente ha almeno 18 anni (D423). La capacità di intendere e di volere non è un dato della
 * cartella: la valuta il medico. Il fiduciario maggiorenne (c. 2) non si controlla: la cartella non
 * ha la sua data di nascita.
 */
export function checkAdvanceDirectiveAge(birthDate: string, on: string): string[] {
  return ageAt(birthDate, on) < AGE_OF_MAJORITY ? [ADVANCE_DIRECTIVE_MINOR] : [];
}

/**
 * Consenso informato a un accertamento o a un trattamento (D385, D421): legge 219/2017, art. 1,
 * c. 3, 4 e 5, letto su Normattiva il 9/12/2026. Accettazione, rifiuto e revoca si annotano nella
 * cartella (c. 5), con il modo in cui sono documentati (c. 4); anche la rinuncia alle informazioni
 * (c. 3). Il documento firmato si allega alla voce.
 */
export const INFORMED_CONSENT_OUTCOMES = ['accettato', 'rifiutato', 'revocato'] as const;
export type InformedConsentOutcome = (typeof INFORMED_CONSENT_OUTCOMES)[number];
export const INFORMED_CONSENT_OUTCOME_DB = {
  accettato: 'accepted',
  rifiutato: 'refused',
  revocato: 'revoked',
} as const satisfies Record<InformedConsentOutcome, string>;
export const INFORMED_CONSENT_OUTCOME_LABELS: Record<InformedConsentOutcome, string> = {
  accettato: 'Accettato',
  rifiutato: 'Rifiutato',
  revocato: 'Revocato',
};

/** Come è documentato (art. 1, c. 4). */
export const INFORMED_CONSENT_MODES = ['scritto', 'videoregistrazione', 'dispositivi'] as const;
export type InformedConsentMode = (typeof INFORMED_CONSENT_MODES)[number];
export const INFORMED_CONSENT_MODE_DB = {
  scritto: 'written',
  videoregistrazione: 'video',
  dispositivi: 'device',
} as const satisfies Record<InformedConsentMode, string>;
export const INFORMED_CONSENT_MODE_LABELS: Record<InformedConsentMode, string> = {
  scritto: 'Per iscritto',
  videoregistrazione: 'Con una videoregistrazione',
  dispositivi: 'Con dispositivi che consentono alla persona con disabilità di comunicare',
};

/**
 * Diario della terapia anticoagulante orale (D385, D422), che i requisiti mettono fra le terapie
 * («terapia anticoagulante orale (TAO)»). Una voce per controllo: l'INR, da dove viene, l'intervallo
 * scritto dal medico, le dosi di ogni giorno fino al prossimo controllo e la data del prossimo
 * controllo. Tutto lo scrive il medico: il programma non propone la dose, non somma le dosi e non
 * dice se l'INR è dentro o fuori dall'intervallo (regola 3, `docs/dispositivo-medico.md`).
 */
export const INR_SOURCES = ['referto', 'studio', 'paziente'] as const;
export type InrSource = (typeof INR_SOURCES)[number];
export const INR_SOURCE_DB = {
  referto: 'lab',
  studio: 'studio',
  paziente: 'patient',
} as const satisfies Record<InrSource, string>;
export const INR_SOURCE_LABELS: Record<InrSource, string> = {
  referto: 'Referto del laboratorio',
  studio: 'Misurato in studio',
  paziente: 'Autocontrollo del paziente',
};

/** In che cosa sono scritte le dosi: compresse (anche frazioni) o milligrammi. */
export const ANTICOAGULANT_DOSE_UNITS = ['compresse', 'mg'] as const;
export type AnticoagulantDoseUnit = (typeof ANTICOAGULANT_DOSE_UNITS)[number];
export const ANTICOAGULANT_DOSE_UNIT_DB = {
  compresse: 'tablet',
  mg: 'mg',
} as const satisfies Record<AnticoagulantDoseUnit, string>;
export const ANTICOAGULANT_DOSE_UNIT_LABELS: Record<AnticoagulantDoseUnit, string> = {
  compresse: 'compresse',
  mg: 'mg',
};

/**
 * I codici LOINC dell'INR nel dizionario del Ministero (versione 2.82, D310), per riconoscere fra
 * gli esami del paziente quelli da cui prendere l'INR: plasma (6301-6), sangue (34714-6), plasma o
 * sangue (38875-1), sangue capillare (46418-0) e il rapporto dei tempi (5895-7). Una prova controlla
 * che ci siano nel dizionario con «INR» nella descrizione. Senza codice, vale il nome dell'esame.
 */
export const INR_LOINC_CODES = ['6301-6', '34714-6', '38875-1', '46418-0', '5895-7'] as const;

/** L'esame è un INR: per codice LOINC o, senza codice, per la parola «INR» nel nome. */
export function isInrResult(r: { analyte: string; loincCode?: string | null }): boolean {
  if (r.loincCode) return (INR_LOINC_CODES as readonly string[]).includes(r.loincCode);
  return /\bINR\b/i.test(r.analyte);
}

/**
 * Al più 90 giorni di dosi fra un controllo e il prossimo: un limite tecnico, perché la scheda per
 * il paziente resti leggibile, non un intervallo clinico (D422).
 */
export const ANTICOAGULATION_MAX_DAYS = 90;
/** Una dose come la scrive il medico («1/2», «3/4», «5»): al più 20 caratteri. */
export const ANTICOAGULANT_DOSE_MAX = 20;

/**
 * Valore dell'INR scritto a mano o dal referto: numero positivo con la virgola o il punto, al più
 * due cifre prima e due dopo. È un controllo di forma, non un giudizio sul valore. Restituisce il
 * numero con il punto, o un messaggio.
 */
export function parseInr(text: string): { value: string } | { error: string } {
  const t = text.trim().replace(',', '.');
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t) || Number(t) <= 0)
    return { error: 'INR: un numero positivo, con al più due decimali' };
  return { value: String(Number(t)) };
}

/** I giorni da `from` al giorno prima di `next`, come date ISO. */
export function anticoagulationDays(from: string, next: string): string[] {
  const out: string[] = [];
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`);
  for (let t = day(from); t < day(next); t += 86_400_000)
    out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** Un controllo della TAO come lo scrive il medico, per i controlli formali. */
export interface AnticoagulationCheck {
  on: string;
  nextControlOn: string;
  doses: readonly { on: string; dose: string }[];
  targetLow?: string | null;
  targetHigh?: string | null;
  source: InrSource;
  labResult?: string | null;
}

/**
 * Controlli formali di un controllo della TAO: il prossimo controllo dopo questo e non oltre il
 * limite della scheda; una dose per ogni giorno, nell'ordine, scritta; l'intervallo con i due
 * estremi, il primo minore; il referto solo con l'INR del referto.
 */
export function checkAnticoagulation(c: AnticoagulationCheck): string[] {
  const out: string[] = [];
  if (c.nextControlOn <= c.on) out.push('TAO: il prossimo controllo viene dopo questo');
  const days = c.nextControlOn > c.on ? anticoagulationDays(c.on, c.nextControlOn) : [];
  if (days.length > ANTICOAGULATION_MAX_DAYS)
    out.push(`TAO: al più ${ANTICOAGULATION_MAX_DAYS} giorni di dosi fino al prossimo controllo`);
  else if (
    days.length &&
    (c.doses.length !== days.length || c.doses.some((d, i) => d.on !== days[i]))
  )
    out.push('TAO: serve la dose di ogni giorno fino al prossimo controllo');
  else if (c.doses.some((d) => !d.dose.trim()))
    out.push('TAO: serve la dose di ogni giorno fino al prossimo controllo');
  const low = c.targetLow?.trim() ? parseInr(c.targetLow) : null;
  const high = c.targetHigh?.trim() ? parseInr(c.targetHigh) : null;
  if (!!low !== !!high) out.push('TAO: dell’intervallo servono tutti e due gli estremi');
  else if (low && high) {
    if ('error' in low || 'error' in high)
      out.push('TAO: gli estremi dell’intervallo sono numeri, con al più due decimali');
    else if (Number(low.value) >= Number(high.value))
      out.push('TAO: il primo estremo dell’intervallo è minore del secondo');
  }
  if (c.doses.some((d) => d.dose.includes(';')))
    out.push('TAO: la dose non contiene «;», che separa i giorni');
  if (c.labResult && c.source !== 'referto')
    out.push('TAO: l’esame del referto va con l’INR del referto');
  return out;
}

/**
 * Le dosi in una riga, dal giorno del controllo in avanti, separate da «;»: come le scrive la
 * cartella stampata e come le legge l'importazione (D422).
 */
export function anticoagulantDosesText(doses: readonly { dose: string }[]): string {
  return doses.map((d) => d.dose).join('; ');
}

/** Le dosi di una riga, una per giorno dal giorno del controllo in avanti. */
export function anticoagulantDosesFromText(
  text: string,
  from: string,
): { on: string; dose: string }[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  if (Number.isNaN(start)) return [];
  return text.split(';').map((dose, i) => ({
    on: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
    dose: dose.trim(),
  }));
}
