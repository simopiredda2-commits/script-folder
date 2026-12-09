import type { MaternityServiceEntry } from './context';
import {
  codedItems,
  loadRulesets,
  rulesetAt,
  type CodedItem,
  type RegionalRuleset,
  type Rule,
  type Ruleset,
} from './ruleset';

/**
 * La tutela della maternità sulla ricetta specialistica (R32, D425): i codici di esenzione della
 * regione dello studio, dai dati della regola, e i periodi dell'allegato 10 del DPCM LEA. I codici
 * stanno nelle aggiunte della regione: il Ministero dice che «possono subire variazioni in ambito
 * regionale» (regola 9).
 */
export interface MaternityExemptions {
  /** In funzione preconcezionale: le prestazioni dell'allegato 10A. */
  preconception: CodedItem[];
  /** Gravidanza fisiologica: il codice è il prefisso e la settimana di gravidanza in due cifre. */
  pregnancyWeek: CodedItem[];
  /** Gravidanza a rischio: condizioni patologiche, minaccia d'aborto, diagnosi prenatale. */
  risk: CodedItem[];
  /** Codici del partner della donna, con le sole prestazioni dell'elenco `partnerServices`. */
  partner: CodedItem[];
}

/** Il codice scritto nella ricetta, letto con i codici della regione. */
export type MaternityCode =
  | { kind: 'preconception'; code: string; label: string }
  | { kind: 'risk'; code: string; label: string }
  | { kind: 'partner'; code: string; label: string }
  | {
      kind: 'week';
      code: string;
      label: string;
      prefix: string;
      /** La settimana; null se dopo il prefisso non ci sono due cifre da 01 in su. */
      week: number | null;
    };

const NONE: MaternityExemptions = { preconception: [], pregnancyWeek: [], risk: [], partner: [] };

/** I codici della regola R32, dai suoi elenchi; nessuno se la regola non è attiva. */
export function maternityExemptionsOf(
  rule: Pick<Rule, 'status' | 'lists'> | undefined,
): MaternityExemptions {
  if (!rule || rule.status !== 'active') return NONE;
  return {
    preconception: codedItems(rule.lists?.preconceptionExemptions),
    pregnancyWeek: codedItems(rule.lists?.pregnancyWeekExemptions),
    risk: codedItems(rule.lists?.riskPregnancyExemptions),
    partner: codedItems(rule.lists?.partnerExemptions),
  };
}

/**
 * I codici della tutela della maternità della regola R32 in vigore alla data, con le aggiunte della
 * regione dello studio: la ricetta specialistica li offre accanto alle esenzioni del paziente.
 */
export function maternityExemptions(
  date: string,
  region: string | null,
  rulesets: Ruleset[] = loadRulesets(),
  regional?: RegionalRuleset[],
): MaternityExemptions {
  return maternityExemptionsOf(
    rulesetAt(date, rulesets, region, regional).rules.find((r) => r.id === 'R32'),
  );
}

/**
 * Che cosa dice il codice di esenzione: uno dei codici della regione, o il prefisso della
 * gravidanza fisiologica con la settimana. Null se non è un codice della tutela della maternità.
 */
export function classifyMaternityCode(
  exemptions: MaternityExemptions,
  raw: string,
): MaternityCode | null {
  const code = raw.trim().toUpperCase();
  if (!code) return null;
  const exact = (items: CodedItem[]) => items.find((i) => i.code.toUpperCase() === code);
  for (const kind of ['preconception', 'risk', 'partner'] as const) {
    const found = exact(exemptions[kind]);
    if (found) return { kind, code, label: found.label };
  }
  for (const item of exemptions.pregnancyWeek) {
    const prefix = item.code.toUpperCase();
    if (!code.startsWith(prefix)) continue;
    const rest = code.slice(prefix.length);
    // Il prefisso da solo o seguito da cifre: la settimana, giusta o da correggere.
    if (rest !== '' && !/^\d+$/.test(rest)) continue;
    const week = /^\d{2}$/.test(rest) && Number(rest) >= 1 ? Number(rest) : null;
    return { kind: 'week', code, label: item.label, prefix: item.code, week };
  }
  return null;
}

/**
 * La settimana da cui comincia il periodo di una voce dell'allegato 10B: dal gruppo («da 14
 * settimane + 0gg. a 18 settimane + 6gg.») o 1 per il primo periodo («entro 13 settimane»). Null
 * per le altre voci e se il testo non lo dice.
 */
export function maternityPeriodStart(
  e: Pick<MaternityServiceEntry, 'annex' | 'subsection' | 'group'>,
): number | null {
  if (e.annex !== '10B') return null;
  const from = /\bda\s+(\d+)\s*settiman/i.exec(e.group ?? '');
  if (from) return Number(from[1]);
  if (!e.group && /\bentro\s+\d+\s*settiman/i.test(e.subsection ?? '')) return 1;
  return null;
}

/** Per chi è una voce dell'allegato 10A: la donna, l'uomo, o null (la coppia). */
export function maternityRecipient(
  e: Pick<MaternityServiceEntry, 'section' | 'subsection'>,
): 'F' | 'M' | null {
  const text = `${e.section} ${e.subsection ?? ''}`;
  if (/\bper la donna\b/i.test(text)) return 'F';
  if (/\bper l[’']uomo\b/i.test(text)) return 'M';
  return null;
}

/** «su prescrizione dello specialista …», se la voce lo dice nella sottosezione o nel gruppo. */
export function maternitySpecialistOnly(
  e: Pick<MaternityServiceEntry, 'subsection' | 'group'>,
): string | null {
  const found = /su prescrizione dell[oa]\s[^:]+/i.exec(`${e.subsection ?? ''} ${e.group ?? ''}`);
  return found ? found[0].trim() : null;
}
