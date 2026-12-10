import { checkFiscalCode, fiscalCodeFacts } from '@mmg/domain';
import type {
  LineContext,
  MaternityServiceEntry,
  RuleContext,
  SentLineContext,
  ShortageFacts,
} from './context';
import { addDays, addMonths, daysBetween, italian } from './dates';
import {
  classifyMaternityCode,
  maternityExemptionsOf,
  maternityPeriodStart,
  maternityRecipient,
  maternitySpecialistOnly,
  type MaternityCode,
} from './maternity';
import { codedItems, value, type Rule, type RuleId } from './ruleset';

/**
 * Le regole di prescrizione R1–R17 dei requisiti, R18 (D154), lo stato del paziente R19–R20 (D199),
 * i farmaci carenti R21 (D202), la confezione sospesa R22 (D210), gli stupefacenti R23 (D272), la nota
 * del nomenclatore R24 e le prestazioni della stessa branca R25 (D276), la nota AIFA abolita o fuori
 * dall'elenco delle note AIFA R26 (D326), le branche diverse su ricette distinte R27 e i cicli di
 * medicina fisica e riabilitazione R28 e R29 (D327), l'esenzione per la tutela della maternità R32
 * (D425), come controlli formali (regola 3: nessun
 * suggerimento diagnostico o terapeutico). Nessun numero è scritto qui: i valori vengono dal file dei
 * dati (packages/rules/data/), e una regola di lint lo controlla.
 */

export interface Issue {
  ruleId: RuleId;
  /** block: ferma l'invio; warn: serve un motivo; info: solo informazione. */
  severity: 'block' | 'warn' | 'info';
  message: string;
  lineId?: string;
  /** Che cosa serve al medico per procedere. */
  needs?: 'reason' | 'aifa_confirmation';
  /** Da dove viene la regola: lo aggiunge il motore dai dati (titolo della prima fonte). */
  source?: string;
  /** Che cosa fare per poter procedere, quando la regola blocca. */
  remedy?: string;
}

type Evaluator = (rule: Rule, ctx: RuleContext, all: Readonly<Record<RuleId, Rule>>) => Issue[];

const severityOf = (rule: Rule): Issue['severity'] =>
  rule.behavior === 'block' ? 'block' : rule.behavior === 'warn' ? 'warn' : 'info';

const isSsnPharma = (ctx: RuleContext) => ctx.prescription.kind === 'pharma_ssn';
/** Codici confrontati senza punti né spazi: 89.7 e 897 sono lo stesso codice. */
const compactCode = (code: string) => code.replace(/[\s.]/g, '').toUpperCase();
const lineLabel = (l: LineContext) => l.drugName ?? l.drugAic ?? l.serviceCode ?? 'riga';
/** Codici del nomenclatore confrontati senza spazi né maiuscole, con i punti (R17). */
const sameCode = (a: string, b: string) =>
  a.replace(/\s+/g, '').toUpperCase() === b.replace(/\s+/g, '').toUpperCase();

/** Principio attivo confrontato senza maiuscole né spazi in più: i file di altri programmi variano. */
const ingredientKey = (v: string | null) => v?.trim().toLowerCase().replace(/\s+/g, ' ') || null;

/**
 * Le ricette fatte con altri programmi (D176) contano in R6 e R11 dalle versioni delle regole che
 * lo dicono (D181); prima no, così i controlli di allora restano verificabili.
 */
const countsOtherPrograms = (rule: Rule) => value(rule, 'countOtherPrograms') === 1;

/** «fatta con un altro programma», con il nome se il file lo diceva. */
const otherProgramLabel = (s: SentLineContext) =>
  s.otherProgram?.name
    ? `fatta con un altro programma (${s.otherProgram.name})`
    : 'fatta con un altro programma';

/** La ricetta fatta con un altro programma è dello stesso farmaco della riga: AIC o principio attivo. */
const sameDrugAs = (line: Pick<LineContext, 'drugAic' | 'activeIngredient'>, s: SentLineContext) =>
  (line.drugAic !== null && s.drugAic === line.drugAic) ||
  (ingredientKey(line.activeIngredient) !== null &&
    ingredientKey(s.activeIngredient) === ingredientKey(line.activeIngredient));

/**
 * Le ricette che il contatore (R11) conta per una terapia fino a quel giorno: le sue e, dalle
 * versioni delle regole che lo dicono, quelle fatte con un altro programma per lo stesso farmaco.
 * `last` è la più recente che dice quante confezioni.
 */
export function counterLines(
  rule: Rule | undefined,
  drug: Pick<LineContext, 'drugAic' | 'activeIngredient'>,
  therapyId: string,
  sentLines: readonly SentLineContext[],
  date: string,
): { before: SentLineContext[]; last: SentLineContext | undefined } {
  const before = sentLines.filter(
    (s) =>
      s.sentOn <= date &&
      (s.otherProgram
        ? !!rule && countsOtherPrograms(rule) && sameDrugAs(drug, s)
        : s.therapyId === therapyId),
  );
  const last = before
    .filter((s) => s.quantity !== null)
    .sort((a, b) => b.sentOn.localeCompare(a.sentOn))[0];
  return { before, last };
}

/** Quanti giorni copre una ricetta e fino a quale giorno compreso (R11). */
export function coverageOf(
  last: Pick<SentLineContext, 'sentOn' | 'quantity'>,
  unitsPerPack: number,
  unitsPerDay: number,
): { coverageDays: number; until: string } {
  const coverageDays = (unitsPerPack * (last.quantity ?? 0)) / unitsPerDay;
  return { coverageDays, until: addDays(last.sentOn, Math.ceil(coverageDays) - 1) };
}

/**
 * Fin quando bastano le confezioni già prescritte di una terapia cronica (D376, D389): il conto del
 * contatore (R11), fuori dalla ricetta. Solo il conto, senza suggerire niente; null quando il
 * contatore non lo sa dire (unità al giorno o per confezione mancanti, nessuna ricetta contata).
 */
export function packsCoverage(input: {
  date: string;
  /** La regola R11 in vigore, per sapere se contano le ricette fatte con altri programmi. */
  rule: Rule | undefined;
  therapy: {
    id: string;
    kind: string;
    unitsPerDay: number | null;
    drugAic: string | null;
    activeIngredient: string | null;
  };
  unitsPerPack: number | undefined;
  sentLines: readonly SentLineContext[];
}): { lastOn: string; quantity: number; until: string; otherProgram: boolean } | null {
  const t = input.therapy;
  if (t.kind !== 'chronic' || !t.unitsPerDay || !input.unitsPerPack) return null;
  const { last } = counterLines(input.rule, t, t.id, input.sentLines, input.date);
  if (!last) return null;
  const { until } = coverageOf(last, input.unitsPerPack, t.unitsPerDay);
  return {
    lastOn: last.sentOn,
    quantity: last.quantity!,
    until,
    otherProgram: !!last.otherProgram,
  };
}

function validExemption(ctx: RuleContext, code: string | null) {
  if (!code) return undefined;
  return ctx.exemptions.find(
    (e) =>
      e.code === code && e.validFrom <= ctx.date && (e.validTo === null || ctx.date <= e.validTo),
  );
}

function planFor(ctx: RuleContext, line: LineContext) {
  const candidates = ctx.plans.filter(
    (p) =>
      p.id === line.therapy?.therapeuticPlanId ||
      (line.drugAic !== null && p.drugAic === line.drugAic) ||
      (line.activeIngredient !== null && p.activeIngredient === line.activeIngredient),
  );
  const valid = candidates.find((p) => p.grantedOn <= ctx.date && ctx.date <= p.expiresOn);
  const expired = candidates
    .filter((p) => p.expiresOn < ctx.date)
    .sort((a, b) => b.expiresOn.localeCompare(a.expiresOn))[0];
  return { valid, expired };
}

/** Testi confrontati senza spazi ai lati e senza maiuscole: l'AIFA scrive «Film sublinguale ». */
const upper = (s: string | null | undefined) => (s ?? '').trim().toUpperCase();
const inList = (list: readonly string[], v: string | null | undefined) =>
  !!upper(v) && list.some((x) => upper(x) === upper(v));
const startsWithAny = (prefixes: readonly string[], v: string | null | undefined) =>
  !!upper(v) && prefixes.some((p) => upper(v).startsWith(upper(p)));

/**
 * Esenzione per una malattia cronica o rara, quelle dei regolamenti del decreto legislativo n.
 * 124/1998, art. 5, comma 1, lettere a) e b) (DL 347/2001, art. 9, commi 1 e 1-bis): codici che
 * cominciano con una cifra (malattie croniche) o con R e una lettera (malattie rare), come in D190.
 * Valida per il paziente alla data della ricetta.
 */
function pathologyExemption(ctx: RuleContext): boolean {
  const code = ctx.prescription.exemptionCode;
  return /^(\d|R[A-Z])/.test(upper(code)) && !!validExemption(ctx, code);
}

/** Giorni di terapia della riga: confezioni per unità della confezione, diviso le unità al giorno. */
function therapyDays(ctx: RuleContext, line: LineContext): number | null {
  const unitsPerPack = ctx.drugFacts(line.drugAic)?.unitsPerPack;
  const perDay = line.therapy?.unitsPerDay;
  return unitsPerPack && perDay ? (line.quantity * unitsPerPack) / perDay : null;
}

const DAYS_MISSING = 'giorni di terapia calcolabili (unità per confezione e posologia)';

/** Che cosa manca perché le righe stiano nei giorni di terapia della regola (vuoto = ci stanno). */
function daysMissing(rule: Rule, ctx: RuleContext, lines: readonly LineContext[]): string[] {
  const maxDays = value(rule, 'maxTherapyDays');
  return lines.flatMap((line) => {
    const days = therapyDays(ctx, line);
    if (maxDays === null || days === null) return [DAYS_MISSING];
    return days > maxDays ? [`non più di ${maxDays} giorni di terapia`] : [];
  });
}

/** R4: perché una riga non può arrivare al limite alzato (vuoto = può). */
function chronicRaiseMissing(rule: Rule, ctx: RuleContext, line: LineContext): string[] {
  const missing: string[] = [];
  const t = line.therapy;
  const minMonths = value(rule, 'minTreatmentMonths');
  if (!t || t.kind !== 'chronic') missing.push('terapia cronica');
  if (t && !t.multiPrescription)
    missing.push('opzione «Multiprescrizione» nella scheda della terapia');
  if (!pathologyExemption(ctx))
    missing.push('esenzione per una malattia cronica o rara valida in ricetta');
  if (minMonths === null || !t || addMonths(t.startOn, minMonths) > ctx.date) {
    missing.push(`trattamento da almeno ${minMonths ?? '?'} mesi`);
  }
  return [...missing, ...daysMissing(rule, ctx, [line])];
}

/**
 * R3: la riga può arrivare a sei pezzi (DL 347/2001, art. 9, comma 3): medicinale somministrato
 * solo per fleboclisi (forma «per infusione» senza altre vie), antibiotico in confezione monodose
 * da iniettare o infondere, interferone con l'esenzione dell'epatite cronica. Forme, codici ATC ed
 * esenzioni stanno negli elenchi della regola; senza i dati dell'anagrafica AIFA la riga non sale.
 */
function sixPiecesLine(rule: Rule, ctx: RuleContext, line: LineContext): boolean {
  const f = ctx.drugFacts(line.drugAic);
  if (!f) return false;
  if (inList(listOf(rule, 'infusionOnlyForms'), f.form)) return true;
  const parenteral = listOf(rule, 'parenteralFormWords').some(
    (w) => !!f.form && upper(f.form).includes(upper(w)),
  );
  if (
    startsWithAny(listOf(rule, 'antibioticAtc'), f.atc) &&
    parenteral &&
    f.containersPerPack !== undefined &&
    f.containersPerPack === value(rule, 'singleDoseContainers')
  )
    return true;
  const code = upper(ctx.prescription.exemptionCode);
  return (
    startsWithAny(listOf(rule, 'interferonAtc'), f.atc) &&
    listOf(rule, 'chronicHepatitisExemptions').some(
      (c) => code === upper(c) || code.startsWith(`${upper(c)}.`),
    ) &&
    !!validExemption(ctx, ctx.prescription.exemptionCode)
  );
}

/** Il codice della terapia del dolore nell'esenzione della ricetta (R23, nota STUP). */
const painTherapyCode = (r23: Rule, ctx: RuleContext) =>
  listOf(r23, 'painTherapyExemptions').some(
    (c) => upper(c) === upper(ctx.prescription.exemptionCode),
  );

/**
 * La sostanza dell'allegato III-bis del DPR 309/1990 nel principio attivo della riga (R23, D403),
 * o null. Si confronta la prima parola di ogni principio attivo: «OSSICODONE CLORIDRATO/NALOXONE
 * CLORIDRATO» ha l'ossicodone; «APOMORFINA» e «REMIFENTANIL» non hanno la morfina e il fentanil.
 * Il sufentanil solo «per somministrazione ad uso sublinguale», dalla forma farmaceutica.
 */
function annexSubstance(r23: Rule, ctx: RuleContext, line: LineContext): string | null {
  const names = upper(line.activeIngredient)
    .split('/')
    .map((p) => p.trim().split(/\s+/)[0] ?? '');
  const found = names.find((n) => inList(listOf(r23, 'annexIIIbisSubstances'), n));
  if (!found) return null;
  if (
    inList(listOf(r23, 'sublingualOnlySubstances'), found) &&
    !inList(listOf(r23, 'sublingualForms'), ctx.drugFacts(line.drugAic)?.form)
  )
    return null;
  return found;
}

/** Il farmaco è dell'allegato III-bis: negli elenchi del 2020 o per sostanza (R23, D403). */
const annexLine = (r23: Rule, ctx: RuleContext, line: LineContext) =>
  listOf(r23, 'annexIIIbisAics').includes(line.drugAic ?? '') ||
  annexSubstance(r23, ctx, line) !== null;

/** Una scelta del medico vale alla data: iniziata, non cessata, non scaduta (D199). */
const choiceInForce = (
  c: { chosenOn: string; expiresOn: string | null; endedOn: string | null },
  date: string,
) =>
  c.chosenOn <= date &&
  (c.endedOn === null || c.endedOn > date) &&
  (c.expiresOn === null || date <= c.expiresOn);

/** La data più recente fra quelle date, o null. */
const latestDate = (dates: (string | null)[]) =>
  dates.filter((d): d is string => d !== null).sort((a, b) => b.localeCompare(a))[0] ?? null;

/**
 * La fonte nazionale del termine della ricetta specialistica, dalla versione 2026-12-03.3 (D328): il
 * decreto sulle tariffe, art. 5, comma 4. È il titolo con cui comincia la fonte nei dati della regola.
 */
const SPECIALIST_TERM_SOURCE = 'Decreto del Ministro della salute 7 agosto 2026';

/**
 * R1 per la ricetta specialistica. Con i giorni della regione (D260): primo accesso o altra
 * tipologia di accesso (successivo o diretto), con la fonte della regione, la prima delle sue
 * aggiunte (D296) o, nelle versioni fino alla 2026-11-25.2, quella fra le nazionali che comincia
 * con «Regione». Senza, il termine nazionale, uguale per ogni accesso, con la sua fonte (D328).
 * Per le prestazioni da prenotare il termine è quello della prenotazione, e la ricetta prenotata
 * in tempo vale fino all'erogazione.
 */
function specialistValidity(
  rule: Rule,
  ctx: RuleContext,
  first: number,
  other: number,
  source: string | undefined,
): Issue {
  const booking =
    'se la prestazione si prenota è il termine per prenotare, e la ricetta prenotata in tempo vale fino all’erogazione';
  const type = ctx.prescription.accessType;
  if (first === other) {
    const until = addDays(ctx.date, first - 1);
    return {
      ruleId: 'R1',
      severity: severityOf(rule),
      source,
      message: `La ricetta vale ${first} giorni, fino al ${italian(until)} compreso; ${booking}`,
    };
  }
  if (type === null)
    return {
      ruleId: 'R1',
      severity: severityOf(rule),
      source,
      message: `La ricetta vale ${first} giorni per il primo accesso e ${other} per gli altri accessi; ${booking}`,
    };
  const days = type === 'first' ? first : other;
  const until = addDays(ctx.date, days - 1);
  const label = type === 'first' ? 'Primo accesso' : 'Altra tipologia di accesso';
  return {
    ruleId: 'R1',
    severity: severityOf(rule),
    source,
    message: `${label}: la ricetta vale ${days} giorni, fino al ${italian(until)} compreso; ${booking}`,
  };
}

/**
 * Il nome di una branca senza maiuscole né spazi in più: l'allegato 4 del DPCM LEA scrive «Medicina
 * fisica e riabilitazione», il catalogo della regione può scrivere «Medicina Fisica E Riabilitazione».
 */
const branchKey = (branch: string) => branch.trim().toLowerCase().replace(/\s+/g, ' ');

/** Una riga della ricetta specialistica con la sua voce nel catalogo in uso (R25, R27, R28; D327). */
interface BranchLine {
  line: LineContext;
  /** Le branche della voce, come le scrive il catalogo. */
  branches: readonly string[];
  /** Visita della categoria «Altre»: appartiene alla branca delle altre prestazioni della ricetta. */
  other: boolean;
  /** Ciclo di medicina fisica e riabilitazione: si conta a parte (R28). */
  rehabCycle: boolean;
}

/**
 * Le righe della ricetta specialistica con la voce nel catalogo in uso e le sue branche (D327). Le
 * altre, e tutte senza il catalogo, le controlla il servizio che riceve la ricetta.
 */
function branchLines(
  ctx: RuleContext,
  otherBranches: readonly string[],
  cycleBranches: readonly string[],
): BranchLine[] {
  const catalog = ctx.serviceCatalog;
  if (ctx.prescription.kind !== 'specialist_ssn' || !catalog) return [];
  const other = new Set(otherBranches.map(branchKey));
  const cycle = new Set(cycleBranches.map(branchKey));
  return ctx.prescription.lines.flatMap((line): BranchLine[] => {
    const entry = line.serviceCode ? catalog(line.serviceCode) : null;
    const branches = entry?.branches ?? [];
    if (!entry || branches.length === 0) return [];
    const keys = branches.map(branchKey);
    return [
      {
        line,
        branches,
        other: keys.some((k) => other.has(k)),
        rehabCycle: entry.cycle === true && keys.some((k) => cycle.has(k)),
      },
    ];
  });
}

/**
 * Le branche comuni a tutte le righe, come le scrive la prima riga che non è una visita «Altre»: le
 * visite «Altre» vanno con qualunque branca. Vuoto se le righe non hanno una branca comune; le
 * branche della prima riga se la ricetta ha solo visite «Altre».
 */
function commonBranches(lines: readonly BranchLine[]): readonly string[] {
  const fixed = lines.filter((l) => !l.other);
  const [first, ...rest] = fixed;
  if (!first) return lines[0]?.branches ?? [];
  return first.branches.filter((b) =>
    rest.every((l) => l.branches.some((x) => branchKey(x) === branchKey(b))),
  );
}

/** Le branche tra virgolette, «A» o «B». */
const quoted = (branches: readonly string[]) => branches.map((b) => `«${b}»`).join(' o ');

const evaluators: Record<RuleId, Evaluator> = {
  R1: (rule, ctx) => {
    if (ctx.prescription.kind === 'specialist_ssn') {
      const first = value(rule, 'specialistFirstAccessDays');
      const other = value(rule, 'specialistOtherAccessDays');
      if (first !== null && other !== null) {
        const regional =
          rule.regional?.sources[0] ?? rule.sources.find((s) => s.title.startsWith('Regione'));
        return [specialistValidity(rule, ctx, first, other, regional?.title)];
      }
      // Senza i giorni della regione, il termine nazionale (D328); prima della 2026-12-03.3 non
      // c'era, e valevano i giorni della ricetta SSN.
      const max = value(rule, 'specialistMaxDays');
      if (max !== null) {
        const national = rule.sources.find((s) => s.title.startsWith(SPECIALIST_TERM_SOURCE));
        return [specialistValidity(rule, ctx, max, max, national?.title)];
      }
    }
    // La ricetta dei presidi ha il suo termine dalla 2026-12-04.1 (D345): finché nessuna fonte lo
    // dice resta vuoto, e la regola tace; le versioni di prima davano i giorni dei farmaci.
    const devices = ctx.prescription.kind === 'devices' && 'devicesValidityDays' in rule.values;
    const days = value(rule, devices ? 'devicesValidityDays' : 'validityDays');
    if (ctx.prescription.kind === 'white' || days === null) return [];
    // Conteggio inclusivo: il giorno di compilazione è il primo (come nell'esempio di R11).
    const until = addDays(ctx.date, days - 1);
    return [
      {
        ruleId: 'R1',
        severity: severityOf(rule),
        message: `La ricetta vale ${days} giorni: fino al ${italian(until)} compreso`,
      },
    ];
  },

  R2: (rule, ctx, all) => {
    if (!isSsnPharma(ctx)) return [];
    const base = value(rule, 'maxPacks');
    if (base === null) return [];
    const lines = ctx.prescription.lines;
    const total = lines.reduce((n, l) => n + l.quantity, 0);
    if (total <= base) return [];
    // Le regole che alzano il limite di R2 (D402). R30 e R31 non ci sono nelle versioni di prima.
    const raise = (id: RuleId) => {
      const r = all[id] as Rule | undefined;
      return r?.status === 'active' ? r : undefined;
    };
    const split = (max: number) => `Dividi in ${Math.ceil(total / max)} ricette`;
    const block = (r: Rule, message: string): Issue[] => [
      { ruleId: r.id, severity: severityOf(r), message },
    ];
    // R3: sei pezzi per fleboclisi, antibiotici monodose da iniettare, interferone per l'epatite.
    const r3 = raise('R3');
    const r3Max = r3 ? value(r3, 'maxPacks') : null;
    if (r3 && r3Max !== null && lines.every((l) => sixPiecesLine(r3, ctx, l))) {
      return total <= r3Max
        ? []
        : block(
            r3,
            `${total} confezioni: anche per antibiotici monodose da iniettare, interferone per l'epatite cronica e medicinali per fleboclisi il limite è ${r3Max}. ${split(r3Max)}`,
          );
    }
    const missing: string[] = [];
    // R30: analgesici oppiacei dell'allegato III-bis per la terapia del dolore, con il codice TDL.
    const r30 = raise('R30');
    const r23 = all.R23 as Rule | undefined;
    if (r30 && r23 && painTherapyCode(r23, ctx) && lines.every((l) => annexLine(r23, ctx, l))) {
      const maxMedicines = value(r30, 'maxMedicines');
      const medicines = new Set(lines.map((l) => l.drugAic ?? l.drugName ?? l.id)).size;
      if (maxMedicines !== null && medicines > maxMedicines)
        return block(
          r30,
          `${medicines} medicinali: per la terapia del dolore la ricetta ne comprende al più ${maxMedicines} diversi, o uno stesso medicinale con due dosaggi`,
        );
      const r30Missing = daysMissing(r30, ctx, lines);
      if (r30Missing.length === 0) return [];
      if (!r30Missing.includes(DAYS_MISSING))
        return block(
          r30,
          `${total} confezioni: per la terapia del dolore la ricetta copre al più ${value(r30, 'maxTherapyDays')} giorni di terapia`,
        );
      missing.push(`Per arrivare oltre (R30) manca: ${[...new Set(r30Missing)].join('; ')}`);
    }
    // R4: sei pezzi per le terapie croniche degli esenti, già in corso da sei mesi.
    const r4 = raise('R4');
    const r4Max = r4 ? value(r4, 'maxPacks') : null;
    const r4Missing =
      r4 && r4Max !== null
        ? lines.flatMap((l) => chronicRaiseMissing(r4, ctx, l))
        : ['valori della regola'];
    if (r4 && r4Max !== null && r4Missing.length === 0) {
      return total <= r4Max
        ? []
        : block(
            r4,
            `${total} confezioni: anche per le terapie croniche il limite è ${r4Max}. ${split(r4Max)}`,
          );
    }
    // R31: tre pezzi per i medicinali delle malattie croniche e rare esenti, fino a 60 giorni.
    const r31 = raise('R31');
    const r31Max = r31 ? value(r31, 'maxPacks') : null;
    if (r31 && r31Max !== null && total <= r31Max) {
      const r31Missing = [
        ...(pathologyExemption(ctx)
          ? []
          : ['esenzione per una malattia cronica o rara valida in ricetta']),
        ...daysMissing(r31, ctx, lines),
      ];
      if (r31Missing.length === 0) return [];
      missing.push(`Per arrivare a ${r31Max} (R31) manca: ${[...new Set(r31Missing)].join('; ')}`);
    }
    missing.push(`Per arrivare oltre (R4) manca: ${[...new Set(r4Missing)].join('; ')}`);
    return block(
      rule,
      `${total} confezioni: il limite è ${base}. ${split(base)}. ${missing.join('. ')}`,
    );
  },

  // R3, R4, R30 e R31 alzano il limite di R2: si valutano dentro R2.
  R3: () => [],
  R4: () => [],
  R30: () => [],
  R31: () => [],

  R5: (rule, ctx) => {
    const warnDays = value(rule, 'expiryWarningDays');
    const issues: Issue[] = [];
    for (const line of ctx.prescription.lines) {
      const facts = ctx.drugFacts(line.drugAic);
      const requires = facts?.requiresPlan ?? (line.therapy?.therapeuticPlanId ? true : undefined);
      if (!requires) continue;
      const { valid, expired } = planFor(ctx, line);
      if (!valid) {
        if (ctx.prescription.kind === 'pharma_ssn') {
          issues.push({
            ruleId: 'R5',
            severity: severityOf(rule),
            lineId: line.id,
            message: expired
              ? `${lineLabel(line)}: il piano terapeutico è scaduto il ${italian(expired.expiresOn)}`
              : `${lineLabel(line)}: serve un piano terapeutico valido alla data, che non c'è in cartella`,
          });
        }
        continue;
      }
      if (warnDays !== null && daysBetween(ctx.date, valid.expiresOn) <= warnDays) {
        issues.push({
          ruleId: 'R5',
          severity: 'info',
          lineId: line.id,
          message: `${lineLabel(line)}: il piano terapeutico scade il ${italian(valid.expiresOn)}`,
        });
      }
    }
    return issues;
  },

  R6: (rule, ctx) => {
    const issues: Issue[] = [];
    const withOthers = countsOtherPrograms(rule);
    for (const line of ctx.prescription.lines) {
      const { valid } = planFor(ctx, line);
      if (!valid || valid.packsAuthorized === null) continue;
      const inPlan = ctx.sentLines.filter(
        (s) =>
          s.sentOn >= valid.grantedOn &&
          s.sentOn <= valid.expiresOn &&
          (s.otherProgram
            ? withOthers && sameDrugAs(line, s)
            : (line.therapy && s.therapyId === line.therapy.id) ||
              (line.drugAic !== null && s.drugAic === line.drugAic) ||
              (line.activeIngredient !== null && s.activeIngredient === line.activeIngredient)),
      );
      const counted = inPlan.filter((s) => s.quantity !== null);
      const used = counted.reduce((n, s) => n + s.quantity!, 0);
      const fromOthers = counted.filter((s) => s.otherProgram).reduce((n, s) => n + s.quantity!, 0);
      const residual = valid.packsAuthorized - used;
      if (line.quantity > residual) {
        const others = fromOthers > 0 ? `, di cui ${fromOthers} con un altro programma` : '';
        issues.push({
          ruleId: 'R6',
          severity: severityOf(rule),
          lineId: line.id,
          message: `${lineLabel(line)}: il piano autorizza ${valid.packsAuthorized} confezioni, già prescritte ${used}${others}; residuo ${Math.max(residual, 0)}`,
        });
      }
      for (const s of inPlan.filter((x) => x.quantity === null)) {
        issues.push({
          ruleId: 'R6',
          severity: 'info',
          lineId: line.id,
          message: `${lineLabel(line)}: la ricetta del ${italian(s.sentOn)} ${otherProgramLabel(s)} non dice quante confezioni: il residuo del piano non la conta`,
        });
      }
    }
    return issues;
  },

  R7: (rule, ctx) => {
    if (ctx.prescription.kind !== 'pharma_ssn') return [];
    return ctx.prescription.lines.flatMap((line): Issue[] => {
      const note = line.aifaNote ?? ctx.drugFacts(line.drugAic)?.aifaNote ?? null;
      if (!note || ctx.confirmedAifaNotes.has(line.id)) return [];
      return [
        {
          ruleId: 'R7',
          severity: severityOf(rule),
          lineId: line.id,
          needs: 'aifa_confirmation',
          message: `${lineLabel(line)}: Nota AIFA ${note}. Conferma che il paziente rientra nelle condizioni della nota`,
        },
      ];
    });
  },

  R8: (rule, ctx) => {
    if (ctx.prescription.kind !== 'pharma_ssn') return [];
    return ctx.prescription.lines.flatMap((line): Issue[] => {
      const facts = ctx.drugFacts(line.drugAic);
      if (!facts) {
        return [
          {
            ruleId: 'R8',
            severity: 'info',
            lineId: line.id,
            message: `${lineLabel(line)}: farmaco non presente nella banca dati; classe, regime di fornitura, nota e piano non sono verificabili`,
          },
        ];
      }
      if (facts.reimbursableSsn === false) {
        return [
          {
            ruleId: 'R8',
            severity: severityOf(rule),
            lineId: line.id,
            message: `${lineLabel(line)}: non è a carico del SSN; si prescrive su ricetta bianca`,
          },
        ];
      }
      if (facts.mmgPrescribable === false) {
        return [
          {
            ruleId: 'R8',
            severity: severityOf(rule),
            lineId: line.id,
            message: `${lineLabel(line)}: non è prescrivibile dal medico di medicina generale su ricetta SSN`,
          },
        ];
      }
      // Regime di fornitura dell'anagrafica AIFA che non si vende al pubblico (D402): uso
      // ospedaliero e uso dello specialista (decreto legislativo n. 219/2006, artt. 92 e 94).
      if (inList(listOf(rule, 'notSoldToPublicRegimes'), facts.supplyRegime)) {
        return [
          {
            ruleId: 'R8',
            severity: severityOf(rule),
            lineId: line.id,
            message: `${lineLabel(line)}: secondo l'anagrafica AIFA è tra i «${facts.supplyRegime!.trim().replace(/^Medicinali/, 'medicinali')}»: non si vende al pubblico e non si prescrive con la ricetta farmaceutica`,
          },
        ];
      }
      // Fuori dagli elenchi di classe A e H in vigore (per esempio classe C o senza obbligo di
      // prescrizione): la classe non si deduce dall'assenza (D59), quindi si informa e non si blocca,
      // come per il farmaco che la banca dati non ha (D42, D261).
      if (facts.listedClass === null) {
        return [
          {
            ruleId: 'R8',
            severity: 'info',
            lineId: line.id,
            message: `${lineLabel(line)}: non è negli elenchi AIFA dei farmaci di classe A e H in vigore; la banca dati non dice se è a carico del SSN. Se non lo è, si prescrive su ricetta bianca`,
          },
        ];
      }
      return [];
    });
  },

  R9: (rule, ctx, all) => {
    const code = ctx.prescription.exemptionCode;
    if (!code || ctx.prescription.kind === 'white') return [];
    // Il codice della terapia del dolore non è un'esenzione del paziente: lo controlla la R23
    // (specifiche del Sistema TS, «Nota STUP»; D272).
    const r23 = all.R23 as Rule | undefined;
    if (
      r23?.status === 'active' &&
      isSsnPharma(ctx) &&
      listOf(r23, 'painTherapyExemptions').some(
        (c) => c.toUpperCase() === code.trim().toUpperCase(),
      )
    )
      return [];
    // Neanche i codici della tutela della maternità: non si registrano fra le esenzioni del
    // paziente, li controlla la R32 (DPCM LEA, art. 59; D425).
    if (maternityCodeOf(all, ctx)) return [];
    if (ctx.exemptionExists?.(code) === false) {
      return [
        {
          ruleId: 'R9',
          severity: severityOf(rule),
          message: `Esenzione ${code}: non esiste nel catalogo delle esenzioni`,
        },
      ];
    }
    if (validExemption(ctx, code)) return [];
    const registered = ctx.exemptions.filter((e) => e.code === code);
    const last = registered.sort((a, b) => (b.validTo ?? '').localeCompare(a.validTo ?? ''))[0];
    return [
      {
        ruleId: 'R9',
        severity: severityOf(rule),
        message:
          last?.validTo && last.validTo < ctx.date
            ? `Esenzione ${code}: scaduta il ${italian(last.validTo)}`
            : last
              ? `Esenzione ${code}: non ancora valida alla data`
              : `Esenzione ${code}: non è registrata per il paziente`,
      },
    ];
  },

  R10: (rule, ctx) => {
    const issues: Issue[] = [];
    const block = (message: string, lineId?: string) =>
      issues.push({
        ruleId: 'R10',
        severity: severityOf(rule),
        message,
        ...(lineId ? { lineId } : {}),
      });
    if (!checkFiscalCode(ctx.patient.fiscalCode).valid) {
      block('Codice fiscale del paziente non valido nel formato');
    }
    if (ctx.prescription.lines.length === 0) block('La ricetta non ha righe');
    for (const line of ctx.prescription.lines) {
      if (!Number.isInteger(line.quantity) || line.quantity < 1)
        block(`${lineLabel(line)}: quantità non valida`, line.id);
      const isService = ctx.prescription.kind === 'specialist_ssn';
      if (isService && !line.serviceCode)
        block(`${lineLabel(line)}: manca il codice della prestazione`, line.id);
      // Dalla versione che lo dice: anche il codice del nomenclatore (codProdPrest), obbligatorio
      // per la specialistica; se la riga non lo porta, quello della voce del catalogo in uso.
      if (isService && line.serviceCode && value(rule, 'requireNationalServiceCode') === 1) {
        const entry = ctx.serviceCatalog?.(line.serviceCode) ?? null;
        const written = line.serviceNationalCode?.trim() || null;
        if (!written && !entry?.nationalCode) {
          block(`${lineLabel(line)}: manca il codice del nomenclatore (codice DM)`, line.id);
        } else if (
          written &&
          entry?.nationalCode &&
          compactCode(written) !== compactCode(entry.nationalCode)
        ) {
          block(
            `${lineLabel(line)}: il codice del nomenclatore ${written} non corrisponde a quello del catalogo in uso (${entry.nationalCode})`,
            line.id,
          );
        }
      }
      // Dalla versione che lo dice (D276): le sedute solo sulle prestazioni a ciclo e non oltre il
      // massimo del catalogo, un ciclo per riga (specifiche del Sistema TS, prescrizione,
      // 08/07/2026, pp. 42–43). Senza la voce nel catalogo in uso le controlla il servizio che
      // riceve la ricetta.
      if (isService && line.serviceCode && value(rule, 'checkCycleSessions') === 1) {
        const entry = ctx.serviceCatalog?.(line.serviceCode) ?? null;
        const sessions = line.sessions ?? null;
        if (entry?.cycle) {
          if (line.quantity !== 1) {
            block(
              `${lineLabel(line)}: prestazione a ciclo: quantità 1, e una riga per ogni ciclo`,
              line.id,
            );
          }
          const max = entry.sessions ?? null;
          if (sessions !== null && (!Number.isInteger(sessions) || sessions < 1)) {
            block(`${lineLabel(line)}: numero di sedute non valido`, line.id);
          } else if (sessions !== null && max !== null && sessions > max) {
            block(
              `${lineLabel(line)}: ${sessions} sedute, oltre le ${max} del ciclo nel catalogo`,
              line.id,
            );
          }
        } else if (entry && sessions !== null) {
          block(
            `${lineLabel(line)}: le sedute si indicano solo per le prestazioni a ciclo`,
            line.id,
          );
        }
      }
      if (!isService && !line.drugAic && !line.drugName) block('Riga senza farmaco', line.id);
    }
    return issues;
  },

  R11: (rule, ctx) => {
    const threshold = value(rule, 'coverageThreshold');
    if (threshold === null) return [];
    const issues: Issue[] = [];
    for (const line of ctx.prescription.lines) {
      const t = line.therapy;
      const unitsPerPack = ctx.drugFacts(line.drugAic)?.unitsPerPack;
      if (!t || t.kind !== 'chronic' || !t.unitsPerDay || !unitsPerPack) continue;
      const { before, last } = counterLines(rule, line, t.id, ctx.sentLines, ctx.date);
      // Una ricetta fatta con un altro programma più recente, senza il numero di confezioni: non
      // si sa che cosa copre, e lo si dice.
      for (const s of before.filter(
        (x) => x.quantity === null && (!last || x.sentOn > last.sentOn),
      )) {
        issues.push({
          ruleId: 'R11',
          severity: 'info',
          lineId: line.id,
          message: `${lineLabel(line)}: la ricetta del ${italian(s.sentOn)} ${otherProgramLabel(s)} non dice quante confezioni: il contatore non la conta`,
        });
      }
      if (!last) continue;
      const { coverageDays, until } = coverageOf(last, unitsPerPack, t.unitsPerDay);
      const elapsed = daysBetween(last.sentOn, ctx.date);
      if (elapsed >= coverageDays * threshold) continue;
      const reason = ctx.reasons.R11?.trim();
      // «Avvisa»: serve un motivo per procedere. «Informa» (scelta della seconda fermata): solo
      // l'informazione; un motivo scritto resta comunque registrato.
      const asksReason = severityOf(rule) === 'warn' && !reason;
      const made = last.otherProgram ? `, ${otherProgramLabel(last)},` : '';
      const coverage = `la ricetta del ${italian(last.sentOn)}${made} copre fino al ${italian(until)} compreso`;
      issues.push({
        ruleId: 'R11',
        severity: asksReason ? 'warn' : 'info',
        lineId: line.id,
        ...(asksReason ? { needs: 'reason' as const } : {}),
        message: asksReason
          ? `${lineLabel(line)}: ${coverage}. Serve un motivo per procedere`
          : reason
            ? `${lineLabel(line)}: ${coverage}; motivo registrato: ${reason}`
            : `${lineLabel(line)}: ${coverage}`,
      });
    }
    return issues;
  },

  // R12 è fuori perimetro (requisiti): nessun giudizio automatico su dosi, interazioni, allergie.
  R12: () => [],

  R13: (rule, ctx) => {
    if (ctx.prescription.kind !== 'pharma_ssn') return [];
    // Dalla versione che ha i codici delle linee guida del Sistema TS, la motivazione è il codice
    // (codMotivazione, Prescrizione1 nella ricetta rossa); il testo resta facoltativo (D273).
    const reasons = codedItems(rule.lists?.substitutionReasons).map((r) => r.code);
    return ctx.prescription.lines.flatMap((line): Issue[] => {
      const issues: Issue[] = [];
      const issue = (message: string) =>
        issues.push({ ruleId: 'R13', severity: severityOf(rule), lineId: line.id, message });
      const code = line.notSubstitutableCode?.trim() ?? '';
      if (line.notSubstitutable && reasons.length > 0) {
        if (!code) {
          issue(
            `${lineLabel(line)}: la clausola di non sostituibilità richiede il codice della motivazione (${reasons.join(', ')}), dalle linee guida del Sistema TS`,
          );
        } else if (!reasons.includes(code)) {
          issue(
            `${lineLabel(line)}: il codice della motivazione «${code}» non è fra quelli delle linee guida del Sistema TS (${reasons.join(', ')})`,
          );
        }
        if (line.byActiveIngredient || !line.drugAic?.trim()) {
          issue(
            `${lineLabel(line)}: la non sostituibilità vale per un farmaco indicato con il nome e il codice AIC, non per una prescrizione per principio attivo`,
          );
        }
      } else if (line.notSubstitutable && !line.notSubstitutableReason?.trim()) {
        issue(
          `${lineLabel(line)}: la clausola di non sostituibilità richiede una sintetica motivazione`,
        );
      }
      if (!line.activeIngredient?.trim()) {
        issue(`${lineLabel(line)}: in ricetta va indicato il principio attivo`);
      }
      return issues;
    });
  },

  R14: (rule, ctx) => {
    const p = ctx.prescription;
    if (p.kind !== 'specialist_ssn') return [];
    const issues: Issue[] = [];
    const block = (message: string) =>
      issues.push({ ruleId: 'R14', severity: severityOf(rule), message });
    if (!p.accessType)
      block('Manca il tipo di accesso (primo accesso o altra tipologia di accesso)');
    if (p.accessType === 'first' && !p.priority)
      block('Primo accesso: manca la classe di priorità (U, B, D, P)');
    if (!p.diagnosticQuestion?.trim()) block('Manca il quesito diagnostico');
    return issues;
  },

  R15: (rule, ctx) => {
    const channel = ctx.prescription.reminderChannel;
    if (!channel || channel === 'paper') return [];
    const issues: Issue[] = [];
    if (!ctx.prescription.reminderContact?.trim()) {
      issues.push({
        ruleId: 'R15',
        severity: severityOf(rule),
        message:
          'Promemoria su un canale diverso dalla carta senza recapito: il promemoria non arriverebbe al paziente',
        remedy:
          'Indica il recapito del paziente per questo canale, oppure consegna il promemoria cartaceo',
      });
    }
    if (ctx.patient.reminderChannel !== channel || !ctx.patient.reminderChannelChosenOn) {
      issues.push({
        ruleId: 'R15',
        severity: severityOf(rule),
        message:
          'Il paziente non ha registrato la scelta di questo canale: un canale diverso dalla carta si usa solo su sua richiesta',
        remedy:
          'Registra la scelta del paziente (canale, recapito e data) nei «Dati amministrativi» della cartella, in «Canale del promemoria», oppure consegna il promemoria cartaceo',
      });
    }
    return issues;
  },

  R16: (rule, ctx) => {
    const contact = ctx.prescription.reminderContact?.trim().toLowerCase();
    if (!contact) return [];
    const own = [ctx.patient.email, ctx.patient.phone, ctx.patient.reminderContact]
      .filter((x): x is string => !!x)
      .map((x) => x.trim().toLowerCase());
    if (own.includes(contact)) return [];
    const delegate = ctx.delegations.some(
      (d) =>
        !d.revokedOn &&
        d.validFrom <= ctx.date &&
        (d.validTo === null || ctx.date <= d.validTo) &&
        [d.email, d.phone].some((x) => x?.trim().toLowerCase() === contact),
    );
    return delegate
      ? []
      : [
          {
            ruleId: 'R16',
            severity: severityOf(rule),
            message:
              'Il recapito indicato non è del paziente né di un delegato registrato: la ricetta e l’NRE sono dati sanitari del paziente',
            remedy:
              'Usa un recapito del paziente, oppure registra la delega in cartella prima di inviare a un’altra persona',
          },
        ];
  },

  R18: (rule, ctx) => {
    const p = ctx.prescription;
    const catalog = ctx.serviceCatalog;
    if (p.kind !== 'specialist_ssn' || !catalog) return [];
    const reason = ctx.reasons.R18?.trim();
    const asksReason = severityOf(rule) === 'warn' && !reason;
    return p.lines
      .filter((l) => l.serviceCode && catalog(l.serviceCode) === null)
      .map((l) => ({
        ruleId: 'R18' as const,
        severity: asksReason ? ('warn' as const) : ('info' as const),
        lineId: l.id,
        ...(asksReason ? { needs: 'reason' as const } : {}),
        message: asksReason
          ? `${lineLabel(l)}: codice non presente nel catalogo regionale in uso. Se è un codice nuovo, il servizio che riceve la ricetta lo controlla sul catalogo aggiornato della Regione e rifiuta la ricetta se non lo trova. Serve un motivo per procedere`
          : `${lineLabel(l)}: codice non presente nel catalogo regionale in uso; motivo registrato: ${reason}`,
      }));
  },

  R17: (rule, ctx, all) => {
    const p = ctx.prescription;
    if (p.kind !== 'specialist_ssn' || !p.exemptionCode) return [];
    // I codici della tutela della maternità li controlla la R32, con l'allegato 10 (D425).
    if (maternityCodeOf(all, ctx)) return [];
    const code = p.exemptionCode.trim();
    // Dalla versione che lo dice (D338): le voci dell'allegato 8 del DPCM LEA senza codice e con le
    // condizioni, le malattie della condizione con le voci della condizione (013.250 → 013) e le
    // malattie rare, che non hanno un elenco.
    const annex = value(rule, 'annexEntries') === 1;
    const entries =
      ctx.exemptionServices?.(code) ??
      (annex && /^\d/.test(code) && code.includes('.')
        ? ctx.exemptionServices?.(code.slice(0, code.indexOf('.')))
        : undefined);
    if (!entries) {
      return [
        {
          ruleId: 'R17',
          severity: 'info',
          message:
            annex && /^R[A-Z]/i.test(code)
              ? `Esenzione ${code}: per le malattie rare l’esente ha diritto alle prestazioni efficaci e appropriate per il trattamento e il monitoraggio della malattia (DM 279/2001, art. 6, comma 1), senza un elenco, quindi il programma non le controlla; la ricetta in esenzione non può portare altre prestazioni`
              : `Esenzione ${code}: il programma non ha l’elenco delle prestazioni di questa esenzione, quindi non le controlla; la ricetta in esenzione non può portare prestazioni che l’esenzione non copre`,
        },
      ];
    }
    const notCovered = (l: LineContext): Issue => ({
      ruleId: 'R17',
      severity: severityOf(rule),
      lineId: l.id,
      message: `${lineLabel(l)}: non è tra le prestazioni dell'esenzione ${code}. Spostala su una ricetta senza esenzione o usa un'altra esenzione valida`,
    });
    if (!annex) {
      const services = new Set(entries.flatMap((e) => (e.serviceCode ? [e.serviceCode] : [])));
      return p.lines.filter((l) => !l.serviceCode || !services.has(l.serviceCode)).map(notCovered);
    }
    const issues: Issue[] = [];
    for (const l of p.lines) {
      const entry = l.serviceCode ? (ctx.serviceCatalog?.(l.serviceCode) ?? null) : null;
      // L'allegato scrive i codici del nomenclatore: quello della riga o della voce del catalogo,
      // altrimenti il codice scritto. I punti restano: 897.75 del catalogo non è 89.77.5.
      const key = l.serviceNationalCode?.trim() || entry?.nationalCode?.trim() || l.serviceCode;
      if (!key) {
        issues.push(notCovered(l));
        continue;
      }
      const listed = entries.filter(
        (e) => e.kind === 'prestazione' && e.serviceCode && sameCode(e.serviceCode, key),
      );
      if (listed.some((e) => !e.condition)) continue;
      // Visita di controllo: i codici 89.01 del nomenclatore (le visite successive alla prima) o
      // le visite che il catalogo descrive «DI CONTROLLO»; senza la descrizione non si sa.
      const visit = /^89\.01(?:\.|$)/.test(key.trim())
        ? true
        : entry?.description
          ? /^VISITA\b.*\bDI CONTROLLO\b/i.test(entry.description)
          : null;
      const visits = entries.filter((e) => e.kind === 'visita_controllo');
      if (visit && visits.some((e) => !e.condition)) continue;
      const quoted = (texts: (string | null)[]) =>
        `«${[...new Set(texts.map((t) => (t ?? '').trim().replace(/:$/, '')))].join('» o «')}»`;
      const parts: string[] = [];
      if (listed.length)
        parts.push(
          `l’esenzione ${code} la comprende solo ${quoted(listed.map((e) => e.condition))}`,
        );
      if (visits.length && visit)
        parts.push(
          `l’esenzione ${code} comprende la visita di controllo solo ${quoted(visits.map((e) => e.condition))}`,
        );
      if (visits.length && visit === null)
        parts.push(
          `l’esenzione ${code} comprende la visita di controllo, e il programma non sa se questa lo è`,
        );
      const texts = entries.filter((e) => e.kind === 'testo');
      if (texts.length)
        parts.push(
          `l’esenzione ${code} comprende anche ${quoted(
            texts.map((e) =>
              e.condition
                ? `${e.condition.trim().replace(/:$/, '')}: ${e.description}`
                : e.description,
            ),
          )}, scritto senza codice`,
        );
      issues.push(
        parts.length
          ? {
              ruleId: 'R17',
              severity: 'info',
              lineId: l.id,
              message: `${lineLabel(l)}: ${parts.join('; ')}. Il programma non può verificarlo`,
            }
          : notCovered(l),
      );
    }
    return issues;
  },

  // Prestazione con una condizione di erogabilità (DPCM LEA, allegato 4D): in ricetta il numero
  // della nota, come vuole la legenda dell'allegato 4 (D276). L'indicazione di appropriatezza chiede
  // solo il quesito diagnostico, che controlla R14. Una nota che non è quella del codice ferma.
  R24: (rule, ctx) => {
    const p = ctx.prescription;
    const notes = ctx.serviceNotes;
    if (p.kind !== 'specialist_ssn' || !notes) return [];
    const issues: Issue[] = [];
    for (const l of p.lines) {
      const national =
        l.serviceNationalCode?.trim() ||
        (l.serviceCode ? ctx.serviceCatalog?.(l.serviceCode)?.nationalCode : null) ||
        null;
      if (!national) continue;
      const note = notes(national);
      const written = l.serviceNote?.trim() || null;
      const push = (message: string, remedy: string) =>
        issues.push({ ruleId: 'R24', severity: severityOf(rule), lineId: l.id, message, remedy });
      if (note?.kind === 'condizione' && !written) {
        push(
          `${lineLabel(l)}: prestazione con condizione di erogabilità (nota ${note.note}): in ricetta va il numero della nota`,
          `Indica la nota ${note.note} se ricorre la condizione; se non ricorre, la prestazione non è erogabile dal SSN`,
        );
      } else if (written && note && written !== note.note) {
        push(
          `${lineLabel(l)}: la nota ${written} non è quella della prestazione nel nomenclatore (nota ${note.note})`,
          `Indica la nota ${note.note}, quella del codice ${national}`,
        );
      } else if (written && !note) {
        push(
          `${lineLabel(l)}: la prestazione ${national} non ha note nel nomenclatore: la nota ${written} non va in ricetta`,
          'Togli la nota dalla riga',
        );
      }
    }
    return issues;
  },

  // Al più otto prestazioni della stessa branca sulla stessa ricetta (legge 8/1990, come la richiama
  // la legenda dell'allegato 4 del DPCM LEA; D276): si contano le quantità. Dalla versione che lo dice,
  // con la legge letta (D327): le visite «Altre» contano nella branca delle altre prestazioni, una
  // voce in più branche in quella comune alle altre righe, e i cicli di medicina fisica e
  // riabilitazione, che la legge mette fra le eccezioni, si contano a parte (R28). Prima una voce in
  // più branche non si contava, perché poteva contare nell'una o nell'altra.
  R25: (rule, ctx) => {
    const max = value(rule, 'maxSameBranch');
    const p = ctx.prescription;
    const catalog = ctx.serviceCatalog;
    if (max === null || p.kind !== 'specialist_ssn' || !catalog) return [];
    const issue = (branch: string, n: number): Issue => ({
      ruleId: 'R25',
      severity: severityOf(rule),
      message: `${n} prestazioni della branca ${branch} sulla stessa ricetta: al più ${max}`,
      remedy: `Dividi le prestazioni su più ricette, al più ${max} della stessa branca su ognuna`,
    });
    const lines = rule.lists?.otherBranches
      ? branchLines(ctx, listOf(rule, 'otherBranches'), listOf(rule, 'cycleBranches')).filter(
          (l) => !l.rehabCycle,
        )
      : null;
    const common = lines ? commonBranches(lines) : [];
    if (lines && common.length > 0) {
      const n = lines.reduce((sum, l) => sum + l.line.quantity, 0);
      return n > max ? [issue(quoted(common), n)] : [];
    }
    // Branche diverse, o una versione di prima: si contano per branca le righe di una branca sola.
    // Con branche diverse la ricetta va divisa (R27), e il conto dice dove le prestazioni sono troppe.
    const single = lines
      ? lines
          .filter((l) => !l.other && l.branches.length === 1)
          .map((l) => ({ branch: l.branches[0]!, quantity: l.line.quantity }))
      : p.lines.flatMap((l) => {
          const branches = l.serviceCode ? (catalog(l.serviceCode)?.branches ?? []) : [];
          return branches.length === 1 ? [{ branch: branches[0]!, quantity: l.quantity }] : [];
        });
    const byBranch = new Map<string, number>();
    for (const { branch, quantity } of single) {
      byBranch.set(branch, (byBranch.get(branch) ?? 0) + quantity);
    }
    return [...byBranch]
      .filter(([, n]) => n > max)
      .map(([branch, n]) => issue(quoted([branch]), n));
  },

  // Prestazioni di branche specialistiche diverse su ricette distinte (legge 8/1990, art. 1, comma 3;
  // D327). Le visite della categoria «Altre» vanno con le prestazioni della branca a cui si
  // riferiscono (legenda dell'allegato 4 del DPCM LEA), e una voce in più branche può stare con
  // ognuna: la ricetta va divisa solo se nessuna branca è comune a tutte le righe.
  R27: (rule, ctx) => {
    const lines = branchLines(ctx, listOf(rule, 'otherBranches'), []);
    if (lines.length === 0 || commonBranches(lines).length > 0) return [];
    const groups = new Map<string, readonly string[]>();
    for (const l of lines.filter((x) => !x.other)) {
      groups.set(l.branches.map(branchKey).join('|'), l.branches);
    }
    const other = listOf(rule, 'otherBranches')[0];
    return [
      {
        ruleId: 'R27',
        severity: severityOf(rule),
        message: `Prestazioni di branche diverse sulla stessa ricetta (${[...groups.values()].map(quoted).join(', ')}): vanno su ricette distinte`,
        remedy: other
          ? `Dividi le prestazioni su più ricette, una per branca; le visite della categoria «${other}» vanno con le prestazioni della branca a cui si riferiscono`
          : 'Dividi le prestazioni su più ricette, una per branca',
      },
    ];
  },

  // Al più tre cicli di medicina fisica e riabilitazione su ogni ricetta (legge 8/1990, art. 1,
  // comma 3; D327): le prestazioni a ciclo della branca, un ciclo per riga (R10). Fino a sei per le
  // condizioni del decreto del Ministro della sanità del 20/10/1998 (R29): il programma non le
  // conosce, e chiede al medico la condizione come motivo. Oltre, la ricetta si ferma.
  R28: (rule, ctx, all) => {
    const max = value(rule, 'maxCycles');
    if (max === null) return [];
    const cycles = branchLines(ctx, [], listOf(rule, 'cycleBranches'))
      .filter((l) => l.rehabCycle)
      .reduce((n, l) => n + l.line.quantity, 0);
    if (cycles <= max) return [];
    const r29 = all.R29 as Rule | undefined;
    const raised = r29?.status === 'active' ? value(r29, 'maxCycles') : null;
    const what = `${cycles} cicli di medicina fisica e riabilitazione sulla stessa ricetta`;
    if (r29 && raised !== null && cycles <= raised) {
      const reason = ctx.reasons.R29?.trim();
      const asksReason = severityOf(r29) === 'warn' && !reason;
      const text = `${what}: oltre ${max} solo per le condizioni del decreto del 20/10/1998, fino a ${raised}`;
      return [
        {
          ruleId: 'R29',
          severity: asksReason ? 'warn' : 'info',
          source: r29.sources[0]?.title,
          ...(asksReason ? { needs: 'reason' as const } : {}),
          message: asksReason
            ? `${text}. Serve un motivo per procedere: la condizione del decreto`
            : reason
              ? `${text}; motivo registrato: ${reason}`
              : text,
        },
      ];
    }
    return [
      {
        ruleId: 'R28',
        severity: severityOf(rule),
        message:
          raised !== null
            ? `${what}: al più ${max}, o ${raised} per le condizioni del decreto del 20/10/1998`
            : `${what}: al più ${max}`,
        remedy: 'Dividi i cicli su più ricette',
      },
    ];
  },

  // R29 alza il limite di R28: si valuta dentro R28.
  R29: () => [],

  // Paziente deceduto nella cartella: la ricetta non si fa (D199).
  R19: (rule, ctx) => {
    if (ctx.patient.status !== 'deceased') return [];
    const on = ctx.patient.deceasedOn;
    return [
      {
        ruleId: 'R19',
        severity: severityOf(rule),
        message: on
          ? `Il paziente risulta deceduto il ${italian(on)}: la ricetta non si fa`
          : 'Il paziente risulta deceduto: la ricetta non si fa',
        remedy: 'Se lo stato è sbagliato, correggilo nei «Dati amministrativi» della cartella',
      },
    ];
  },

  // Paziente revocato, o temporaneo senza una scelta in corso: avviso con un motivo (D199). Il
  // temporaneo con la scelta che vale non dà avvisi.
  R20: (rule, ctx) => {
    const status = ctx.patient.status;
    if (status !== 'revoked' && status !== 'temporary') return [];
    const choices = ctx.choices ?? [];
    if (status === 'temporary' && choices.some((c) => choiceInForce(c, ctx.date))) return [];
    let what: string;
    if (status === 'revoked') {
      const ended = latestDate(
        choices.map((c) => (c.endedOn && c.endedOn <= ctx.date ? c.endedOn : null)),
      );
      what = ended
        ? `Paziente revocato: la scelta del medico è cessata il ${italian(ended)}`
        : 'Paziente revocato: non è più in carico';
    } else {
      const expired = latestDate(
        choices.map((c) => (c.expiresOn && c.expiresOn < ctx.date ? c.expiresOn : null)),
      );
      what = expired
        ? `Paziente temporaneo: la scelta è scaduta il ${italian(expired)}`
        : 'Paziente temporaneo senza una scelta in corso';
    }
    const reason = ctx.reasons.R20?.trim();
    const asksReason = severityOf(rule) === 'warn' && !reason;
    return [
      {
        ruleId: 'R20',
        severity: asksReason ? 'warn' : 'info',
        ...(asksReason ? { needs: 'reason' as const } : {}),
        message: asksReason
          ? `${what}. Serve un motivo per procedere`
          : reason
            ? `${what}; motivo registrato: ${reason}`
            : what,
      },
    ];
  },

  // Farmaco nell'elenco AIFA dei farmaci carenti: solo informazione, con le parole dell'elenco
  // (D202). Vale per ogni ricetta con il farmaco, anche bianca: la carenza non dipende dal SSN.
  R21: (rule, ctx) =>
    ctx.prescription.lines.flatMap((line): Issue[] => {
      const shortage = ctx.drugFacts(line.drugAic)?.shortage;
      if (!shortage) return [];
      return [
        {
          ruleId: 'R21',
          severity: severityOf(rule),
          lineId: line.id,
          message: `${lineLabel(line)}: ${shortageText(shortage, ctx.date)}`,
        },
      ];
    }),

  // Confezione «Sospesa» nell'anagrafica AIFA delle confezioni in vigore alla data della ricetta:
  // solo informazione, con le parole dell'anagrafica (scelta di Simone del 20/11/2026, D210). Come
  // la R21 vale per ogni ricetta con il farmaco, anche bianca: lo stato non dipende dal SSN.
  R22: (rule, ctx) =>
    ctx.prescription.lines.flatMap((line): Issue[] =>
      ctx.drugFacts(line.drugAic)?.suspended === true
        ? [
            {
              ruleId: 'R22',
              severity: severityOf(rule),
              lineId: line.id,
              message: `${lineLabel(line)}: confezione sospesa secondo l’anagrafica AIFA delle confezioni`,
            },
          ]
        : [],
    ),

  // Stupefacenti sulla ricetta farmaceutica del SSN (D272). Fonti: specifiche del Sistema TS,
  // prescrizione, 8/7/2026, «Nota STUP»; circolare MEF e Ministero della Salute del 14/05/2020,
  // con i suoi elenchi di codici AIC. Sul ricettario ministeriale a ricalco (DM 10/3/2006), non
  // con la ricetta del SSN: l'elenco «TAB MED SEZ A», il metadone e ogni confezione a ricalco
  // nell'anagrafica AIFA che non sia prescritta per la terapia del dolore. L'elenco «ALLEGATO
  // III-BIS» va con la ricetta del SSN solo con il codice TDL nell'esenzione, con la posologia e
  // con il telefono del medico nelle note.
  R23: (rule, ctx) => {
    if (!isSsnPharma(ctx)) return [];
    const sectionA = new Set(listOf(rule, 'sectionAAics'));
    const annexList = new Set(listOf(rule, 'annexIIIbisAics'));
    const tdl = listOf(rule, 'painTherapyExemptions');
    const padOnly = listOf(rule, 'padOnlyIngredients');
    const painTherapy = painTherapyCode(rule, ctx);
    const codes = tdl.join(' o ');
    const pad =
      'si prescrive sul ricettario ministeriale a ricalco (DM 10/3/2006), non con la ricetta del SSN';
    return ctx.prescription.lines.flatMap((line): Issue[] => {
      const aic = line.drugAic ?? '';
      const padRegime = ctx.drugFacts(line.drugAic)?.ministerialPad === true;
      // Dell'allegato III-bis per gli elenchi del 2020 o per la sostanza (D403). Per la sostanza
      // conta solo a ricalco o con il codice della terapia del dolore: senza, una confezione che
      // non è a ricalco va con la ricetta del SSN (sezioni B–E) e la regola tace.
      const substance = annexSubstance(rule, ctx, line);
      const inAnnex = annexList.has(aic) || (substance !== null && (padRegime || painTherapy));
      if (!inAnnex && !sectionA.has(aic) && !padRegime) return [];
      const issue = (message: string, severity = severityOf(rule)): Issue => ({
        ruleId: 'R23',
        severity,
        lineId: line.id,
        message: `${lineLabel(line)}: ${message}`,
      });
      const ingredient = (line.activeIngredient ?? '').toUpperCase();
      const padIngredient = padOnly.find((x) => ingredient.includes(x.toUpperCase()));
      if (padIngredient) return [issue(`a base di ${padIngredient.toLowerCase()}: ${pad}`)];
      if (sectionA.has(aic) && !inAnnex)
        return [
          issue(
            `nell'elenco degli stupefacenti della sezione A esclusi dalla ricetta dematerializzata: ${pad}`,
          ),
        ];
      const out: Issue[] = [];
      if (!painTherapy)
        return [
          issue(
            inAnnex
              ? `farmaco dell'allegato III-bis: con la ricetta del SSN solo per la terapia del dolore, con il codice ${codes} nell'esenzione; altrimenti ${pad.replace(', non con la ricetta del SSN', '')}`
              : `stupefacente della sezione A (ricetta ministeriale a ricalco secondo l'anagrafica AIFA): ${pad}; con la ricetta del SSN vanno solo i farmaci dell'allegato III-bis per la terapia del dolore, con il codice ${codes} nell'esenzione`,
          ),
        ];
      if (!inAnnex) {
        // Confezione a ricalco fuori dagli elenchi del 2020 e senza una sostanza dell'allegato
        // III-bis (D403): con il codice TDL la ricetta del SSN non vale. Senza l'elenco delle
        // sostanze (versioni prima della 2026-12-08.1) o senza il principio attivo la sostanza non
        // si legge: si informa, e lo controlla il Sistema TS (circolare, punto 2).
        if (listOf(rule, 'annexIIIbisSubstances').length && line.activeIngredient?.trim())
          return [
            issue(
              `confezione a ricalco senza le sostanze dell'allegato III-bis del DPR 309/1990: ${pad}, anche per la terapia del dolore`,
            ),
          ];
        out.push(
          issue(
            "confezione a ricalco che non è negli elenchi del Ministero del 2020: con il codice della terapia del dolore la ricetta del SSN vale solo se il farmaco è dell'allegato III-bis; lo controlla il Sistema TS",
            'info',
          ),
        );
      }
      if (!line.posologyText?.trim())
        out.push(
          issue(
            'per la terapia del dolore la ricetta riporta posologia e modalità di somministrazione (nota STUP): scrivile nella riga',
          ),
        );
      if (ctx.doctorPhone !== undefined && !ctx.doctorPhone?.trim())
        out.push(
          issue(
            'per la terapia del dolore la ricetta riporta il telefono del medico (nota STUP): scrivilo nei dati del medico o dello studio',
          ),
        );
      return out;
    });
  },

  // Nota AIFA che l'elenco delle note AIFA dice abolita, o che l'elenco non ha (D326): solo
  // informazione. Gli elenchi sono copiati nei dati delle regole, con la data in cui sono stati
  // letti, e la nota della banca dati può venire da un file più vecchio dell'elenco. La nota si
  // confronta senza «Nota», senza spazi e senza zeri davanti: «Nota 01» è la nota 1, «N01» resta N01.
  R26: (rule, ctx) => {
    if (!isSsnPharma(ctx)) return [];
    const inForce = new Set(listOf(rule, 'notesInForce').map(noteKey));
    const abolished = new Set(listOf(rule, 'abolishedNotes').map(noteKey));
    if (!inForce.size) return [];
    return ctx.prescription.lines.flatMap((line): Issue[] => {
      const written = line.aifaNote ?? ctx.drugFacts(line.drugAic)?.aifaNote ?? null;
      return (written ?? '')
        .split(NOTE_SEPARATORS)
        .map((n) => n.trim())
        .filter((n) => noteKey(n) !== '' && !inForce.has(noteKey(n)))
        .map((n) => ({
          ruleId: 'R26',
          severity: severityOf(rule),
          lineId: line.id,
          message: abolished.has(noteKey(n))
            ? `${lineLabel(line)}: la nota AIFA ${n} è abolita secondo l’elenco delle note AIFA: controlla la nota della riga`
            : `${lineLabel(line)}: la nota AIFA ${n} non è nell’elenco delle note AIFA: controlla la nota della riga`,
        }));
    });
  },

  R33: (rule, ctx) => {
    // La ricetta bianca elettronica come la vogliono le specifiche del Sistema TS del 12/11/2026
    // (D447): i dati obbligatori del medico, i farmaci che ammette, la ripetibilità.
    if (ctx.prescription.kind !== 'white') return [];
    const severity = severityOf(rule);
    const issues: Issue[] = [];
    const missing = ctx.whiteDoctor?.missing ?? [];
    if (missing.length > 0)
      issues.push({
        ruleId: 'R33',
        severity,
        message: `Il Sistema TS vuole nella ricetta bianca dati del medico che mancano: ${missing.join('; ')}`,
        remedy:
          'Il medico li scrive in «Recapiti di studio», nei dati per la ricetta bianca; l’indirizzo e il telefono dello studio li scrive l’amministratore in Strumenti › Studio',
      });
    const drugs = ctx.prescription.lines.filter((l) => l.drugAic || l.drugName);
    const regimeOf = (l: LineContext) => {
      const r = ctx.drugFacts(l.drugAic)?.supplyRegime?.trim();
      return r && r !== 'N.D.' ? r : null;
    };
    // Senza obbligo di prescrizione (SOP e OTC) e con obbligo non vanno sulla stessa ricetta (NOTA 2).
    const free = listOf(rule, 'noPrescriptionRegimes');
    const withObligation = drugs.some((l) => {
      const r = regimeOf(l);
      return r !== null && !inList(free, r);
    });
    for (const line of drugs) {
      const facts = ctx.drugFacts(line.drugAic);
      const regime = regimeOf(line);
      const block = (message: string, remedy?: string) =>
        issues.push({
          ruleId: 'R33',
          severity,
          lineId: line.id,
          message,
          ...(remedy ? { remedy } : {}),
        });
      if (!regime) {
        issues.push({
          ruleId: 'R33',
          severity: 'info',
          lineId: line.id,
          message: `${lineLabel(line)}: la banca dati non dice il regime di fornitura; se il farmaco va sulla ricetta bianca, e se la ricetta è ripetibile, non è verificabile`,
        });
        continue;
      }
      if (facts?.ministerialPad) {
        block(
          `${lineLabel(line)}: stupefacente della sezione A della tabella dei medicinali; si prescrive sulla ricetta ministeriale a ricalco, non sulla ricetta bianca elettronica`,
        );
        continue;
      }
      if (inList(listOf(rule, 'notSoldToPublicRegimes'), regime)) {
        block(
          `${lineLabel(line)}: secondo l'anagrafica AIFA è tra i «${regime.replace(/^Medicinali/, 'medicinali')}»: non si vende al pubblico e non va sulla ricetta bianca`,
        );
        continue;
      }
      if (inList(free, regime) && withObligation)
        block(
          `${lineLabel(line)}: non è soggetto a prescrizione medica (SOP o OTC) e non va sulla stessa ricetta dei farmaci con obbligo di prescrizione`,
          'Fai due ricette: una con i farmaci senza obbligo di prescrizione, una con gli altri',
        );
      // Dalla 2026-12-10.2 il medico di medicina generale non li prescrive mai sulla ricetta
      // bianca, anche con una specializzazione clinica (D448); prima bastava la specializzazione.
      if (inList(listOf(rule, 'limitativeRegimesNotForGp'), regime))
        block(
          `${lineLabel(line)}: a prescrizione limitativa, la prescrivono i centri ospedalieri o gli specialisti; il medico di medicina generale non la prescrive sulla ricetta bianca, anche con una specializzazione clinica`,
        );
      else if (
        inList(listOf(rule, 'limitativeRegimes'), regime) &&
        ctx.whiteDoctor &&
        !ctx.whiteDoctor.clinicalSpecialization
      )
        block(
          `${lineLabel(line)}: a prescrizione limitativa, la prescrivono i centri ospedalieri o gli specialisti; nella ricetta bianca va la specializzazione clinica del medico, che manca`,
          'Il medico specialista la scrive in «Recapiti di studio», nei dati per la ricetta bianca',
        );
      const repeats = line.repeatCount ?? 0;
      if (repeats <= 0 && line.validityMonths == null) continue;
      if (inList(listOf(rule, 'nonRepeatableRegimes'), regime)) {
        block(
          `${lineLabel(line)}: è a ricetta non ripetibile («${regime.replace(/^Medicinali/, 'medicinali')}»): ripetizioni e validità in mesi non si indicano`,
          'Togli dalla riga le ripetizioni e la validità in mesi',
        );
        continue;
      }
      if (repeats <= 0) continue;
      const max = value(rule, 'maxRepeats');
      if (max !== null && repeats > max)
        block(
          `${lineLabel(line)}: la vendita si ripete al massimo ${max} volte, anche quando il medico allunga la validità`,
        );
      if (line.quantity > 1)
        block(
          `${lineLabel(line)}: con più di una confezione la ricetta non è ripetibile (decreto legislativo n. 219/2006, art. 88, comma 3)`,
          'Scrivi una confezione, oppure togli il numero delle ripetizioni',
        );
    }
    return issues;
  },

  R32: (rule, ctx) => {
    const p = ctx.prescription;
    if (p.kind !== 'specialist_ssn' || !p.exemptionCode) return [];
    const found = classifyMaternityCode(maternityExemptionsOf(rule), p.exemptionCode);
    if (!found) return [];
    const issues: Issue[] = [];
    const { code } = found;
    const named = `${code} (${found.label})`;
    const reason = ctx.reasons.R32?.trim();
    const block = (message: string, lineId?: string, remedy?: string) =>
      issues.push({
        ruleId: 'R32',
        severity: severityOf(rule),
        ...(lineId ? { lineId } : {}),
        message,
        ...(remedy ? { remedy } : {}),
      });
    const info = (message: string, lineId?: string) =>
      issues.push({ ruleId: 'R32', severity: 'info', ...(lineId ? { lineId } : {}), message });
    // Quello che il programma non può decidere chiede un motivo, come R18; con il motivo resta
    // l'informazione.
    const ask = (message: string, lineId?: string) =>
      issues.push({
        ruleId: 'R32',
        severity: reason ? 'info' : 'warn',
        ...(lineId ? { lineId } : {}),
        ...(reason ? {} : { needs: 'reason' as const }),
        message: reason
          ? `${message}; motivo registrato: ${reason}`
          : `${message}. Serve un motivo per procedere`,
      });
    if (found.kind === 'week' && found.week === null) {
      block(
        `Esenzione ${code}: il codice della gravidanza fisiologica è ${found.prefix} seguito dalla settimana di gravidanza in due cifre`,
        undefined,
        `Scrivi la settimana in cui si esegue la prestazione, per esempio ${found.prefix}08`,
      );
      return issues;
    }
    const sex = fiscalCodeFacts(ctx.patient.fiscalCode)?.sex ?? null;
    if ((found.kind === 'week' || found.kind === 'risk') && sex === 'M')
      ask(`Esenzione ${named}: il codice fiscale del paziente è di un uomo`);
    if (found.kind === 'partner' && sex === 'F')
      ask(`Esenzione ${named}: il codice fiscale del paziente è di una donna`);
    // Le indicazioni della regione per le prestazioni fatte dopo la loro fase (D425).
    const late = codedItems(rule.lists?.earlierPhaseExemptions);
    const lateNote = late.length
      ? ` Nella regione: ${late.map((i) => `il codice ${i.code} ${i.label}`).join('; ')}`
      : '';
    if (found.kind === 'risk') {
      info(
        `Esenzione ${named}: comprende le prestazioni necessarie e appropriate per le condizioni patologiche con rischio materno o fetale e, con la minaccia d’aborto, quelle per il monitoraggio della gravidanza, con la diagnosi o il sospetto diagnostico nella ricetta; nelle condizioni dell’allegato 10C, quelle per la diagnosi prenatale prescritte dallo specialista (DPCM LEA, art. 59, commi 4–7). Il programma non può verificarlo.${late.some((i) => sameCode(i.code, code)) ? lateNote : ''}`,
      );
      return issues;
    }
    const keyOf = (l: LineContext) => {
      const entry = l.serviceCode ? (ctx.serviceCatalog?.(l.serviceCode) ?? null) : null;
      return l.serviceNationalCode?.trim() || entry?.nationalCode?.trim() || l.serviceCode;
    };
    const listed = (key: string, items: string[]) =>
      codedItems(items).some((i) => sameCode(i.code, key));
    if (found.kind === 'partner') {
      // Le prestazioni del padre vengono dalle aggiunte della regione, scritte sul nomenclatore in
      // uso: fuori elenco serve un motivo, perché il programma non può dire se la regione le esenta.
      const services = codedItems(listOf(rule, 'partnerServices'));
      if (services.length)
        info(
          `Esenzione ${named}: nella regione comprende ${services.map((s) => `${s.code} ${s.label}`).join('; ')}`,
        );
      for (const l of p.lines) {
        const key = keyOf(l);
        if (!services.length || (key && services.some((s) => sameCode(s.code, key)))) continue;
        ask(`${lineLabel(l)}: non è fra le prestazioni dell’esenzione ${named}`, l.id);
      }
      return issues;
    }
    const entries = ctx.maternityServices;
    if (!entries?.length) {
      info(
        `Esenzione ${named}: il programma non ha l’allegato 10 del DPCM LEA in uso, quindi non controlla le prestazioni`,
      );
      return issues;
    }
    const annex = found.kind === 'preconception' ? '10A' : '10B';
    const services = entries.filter(
      (e) => e.annex === annex && e.entryType === 'prestazione' && e.code,
    );
    const quoted = (texts: string[]) => `«${[...new Set(texts)].join('» o «')}»`;
    const riskCodes = maternityExemptionsOf(rule).risk.map((r) => r.code);
    // Gli inizi delle fasi dell'allegato 10B: la fase della settimana è l'ultima cominciata.
    const starts = entries
      .map((e) => maternityPeriodStart(e))
      .filter((n): n is number => n !== null);
    const lastStart = starts.length ? Math.max(...starts) : null;
    const week = found.kind === 'week' ? found.week : null;
    const phase = week === null ? null : Math.max(0, ...starts.filter((n) => n <= week));
    if (week !== null && lastStart !== null && week > lastStart)
      info(
        `Esenzione ${named}: la settimana ${week} è dopo l’inizio dell’ultima fase dell’allegato 10B (${lastStart} settimane): controlla il codice`,
      );
    for (const l of p.lines) {
      const key = keyOf(l);
      if (!key) continue;
      const same = services.filter((e) => sameCode(e.code!, key));
      if (found.kind === 'preconception') {
        preconceptionLine(l, same, sex, named, ask, info);
        continue;
      }
      // Le visite periodiche ostetrico-ginecologiche e il training prenatale sono comunque esenti
      // nella gravidanza (art. 59, comma 1).
      if (listed(key, listOf(rule, 'alwaysExemptServices'))) continue;
      if (listed(key, listOf(rule, 'psychologicalInterviewServices'))) {
        info(
          `${lineLabel(l)}: è esente un colloquio psicologico clinico con finalità diagnostiche, se dalle visite ostetrico-ginecologiche periodiche, dai corsi di accompagnamento alla nascita o nel puerperio emerge il sospetto di un disagio psicologico. Il programma non può verificarlo`,
          l.id,
        );
        continue;
      }
      if (!same.length) {
        block(
          `${lineLabel(l)}: non è fra le prestazioni dell’allegato 10B per il controllo della gravidanza fisiologica`,
          l.id,
          riskCodes.length
            ? `Per le condizioni patologiche con rischio materno o fetale e per la minaccia d’aborto l’esenzione è ${riskCodes.join(' o ')}, con la diagnosi o il sospetto diagnostico nel quesito; altrimenti sposta la prestazione su una ricetta senza esenzione`
            : 'Sposta la prestazione su una ricetta senza esenzione o usa un’altra esenzione valida',
        );
        continue;
      }
      weekLine(l, same, found, phase ?? 0, lateNote, block, info, quoted);
    }
    return issues;
  },
};

/** Il codice della tutela della maternità della ricetta specialistica, se la R32 è attiva (D425). */
function maternityCodeOf(
  all: Readonly<Record<RuleId, Rule>>,
  ctx: RuleContext,
): MaternityCode | null {
  const r32 = all.R32 as Rule | undefined;
  const code = ctx.prescription.exemptionCode;
  if (!r32 || !code || ctx.prescription.kind !== 'specialist_ssn') return null;
  return classifyMaternityCode(maternityExemptionsOf(r32), code);
}

/**
 * Una riga della ricetta con il codice preconcezionale: le prestazioni dell'allegato 10A, per la
 * donna, per l'uomo o per la coppia; quelle con un limite o «su prescrizione dello specialista».
 */
function preconceptionLine(
  l: LineContext,
  same: MaternityServiceEntry[],
  sex: 'F' | 'M' | null,
  named: string,
  ask: (message: string, lineId?: string) => void,
  info: (message: string, lineId?: string) => void,
) {
  if (!same.length) {
    ask(
      `${lineLabel(l)}: non è fra le prestazioni dell’allegato 10A; con ${named} sono esenti anche le prestazioni per i rischi procreativi da una condizione patologica o da un rischio genetico, prescritte dallo specialista`,
      l.id,
    );
    return;
  }
  const forPatient = same.filter((e) => {
    const recipient = maternityRecipient(e);
    return !sex || !recipient || recipient === sex;
  });
  if (!forPatient.length) {
    ask(
      `${lineLabel(l)}: nell’allegato 10A è fra le prestazioni ${same.map((e) => (maternityRecipient(e) === 'F' ? 'per la donna' : 'per l’uomo')).join(' e ')}, e il codice fiscale del paziente è di ${sex === 'F' ? 'una donna' : 'un uomo'}`,
      l.id,
    );
    return;
  }
  // I limiti della voce: la condizione, il gruppo che comincia con «In caso», la nota.
  const limits = (e: MaternityServiceEntry) =>
    [e.condition, /^in caso\b/i.test(e.group ?? '') ? e.group : null, e.note]
      .map((t) => t?.trim())
      .filter((t): t is string => !!t);
  if (forPatient.some((e) => !limits(e).length && !maternitySpecialistOnly(e))) return;
  const specialist = forPatient.map(maternitySpecialistOnly);
  if (specialist.every(Boolean)) {
    ask(
      `${lineLabel(l)}: l’allegato 10A la prevede «${specialist[0]}»: in questi casi la prescrizione dello specialista è obbligatoria`,
      l.id,
    );
    return;
  }
  info(
    `${lineLabel(l)}: l’allegato 10A la comprende solo «${[...new Set(forPatient.flatMap(limits))].join('» o «')}». Il programma non può verificarlo`,
    l.id,
  );
}

/**
 * Una riga della ricetta con il codice della settimana: le prestazioni delle fasi dell'allegato 10B
 * che cominciano entro la settimana (chi si presenta dopo ha anche quelle delle fasi precedenti,
 * quando appropriate); una fase che comincia dopo ferma la ricetta.
 */
function weekLine(
  l: LineContext,
  same: MaternityServiceEntry[],
  found: Extract<MaternityCode, { kind: 'week' }>,
  phase: number,
  lateNote: string,
  block: (message: string, lineId?: string, remedy?: string) => void,
  info: (message: string, lineId?: string) => void,
  quoted: (texts: string[]) => string,
) {
  const week = found.week!;
  const starts = same.map((e) => ({ e, start: maternityPeriodStart(e) }));
  const inTime = starts.filter((s) => s.start !== null && s.start <= week);
  if (!inTime.length && starts.every((s) => s.start !== null)) {
    const first = Math.min(...starts.map((s) => s.start!));
    block(
      `${lineLabel(l)}: nell’allegato 10B è prevista da ${first} settimane, e il codice ${found.code} dice la settimana ${week}`,
      l.id,
      `Scrivi nel codice la settimana di gravidanza in cui si esegue la prestazione (${found.prefix} e la settimana in due cifre), o toglila dalla ricetta`,
    );
    return;
  }
  if (!inTime.length) {
    info(
      `${lineLabel(l)}: il programma non legge la fase dell’allegato 10B di questa prestazione, quindi non la controlla`,
      l.id,
    );
    return;
  }
  const notes: string[] = [];
  const latest = Math.max(...inTime.map((s) => s.start!));
  if (latest < phase)
    notes.push(
      `è prevista da ${latest} settimane, in una fase prima della settimana ${week}: per le donne che si presentano dopo sono esenti anche le prestazioni delle fasi precedenti, quando appropriate`,
    );
  if (inTime.every((s) => s.e.condition?.trim()))
    notes.push(quoted(inTime.map((s) => s.e.condition!.trim())));
  if (!notes.length) return;
  info(
    `${lineLabel(l)}: nell’allegato 10B ${notes.join('; ')}. Il programma non può verificarlo.${latest < phase ? lateNote : ''}`,
    l.id,
  );
}

/** Un elenco della regola, dai dati (D272): vuoto se la versione non lo ha. */
const listOf = (rule: Rule, key: string): string[] => rule.lists?.[key] ?? [];

/** Più note nello stesso campo, come le scrivono alcuni file: «13, 79», «4/48», «13 - 79». */
const NOTE_SEPARATORS = /[,;/]|\s+-\s+|\s+e\s+/i;

/** Il numero di una nota AIFA da confrontare con l'elenco: «Nota 01» diventa «1», «n01» «N01». */
function noteKey(note: string): string {
  const key = note
    .toUpperCase()
    .replace(/\bNOTA\b/g, '')
    .replace(/\s+/g, '');
  return /^\d+$/.test(key) ? String(Number(key)) : key;
}

/**
 * La carenza in parole, alla data: «carente dal …» se è cominciata, «carenza prevista dal …» se
 * comincia dopo; motivo, fine presunta ed equivalente come li dice l'elenco AIFA (D202).
 */
export function shortageText(s: ShortageFacts, date: string): string {
  const when = !s.since
    ? 'nell’elenco AIFA dei farmaci carenti'
    : s.since <= date
      ? `nell’elenco AIFA dei farmaci carenti dal ${italian(s.since)}`
      : `nell’elenco AIFA dei farmaci carenti, carenza prevista dal ${italian(s.since)}`;
  const parts = [`${when}${s.reason ? ` (${s.reason})` : ''}`];
  if (s.expectedEnd) parts.push(`fine presunta ${italian(s.expectedEnd)}`);
  if (s.equivalentAvailable !== null) {
    parts.push(`equivalente secondo l’elenco: ${s.equivalentAvailable ? 'sì' : 'no'}`);
  }
  return parts.join('; ');
}

export function evaluateRule(
  rule: Rule,
  ctx: RuleContext,
  all: Readonly<Record<RuleId, Rule>>,
): Issue[] {
  if (rule.status !== 'active') return [];
  return evaluators[rule.id](rule, ctx, all);
}
