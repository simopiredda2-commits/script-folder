import type { LineContext, RuleContext } from './context';
import { evaluateRule } from './rules';
import {
  loadRulesets,
  rulesetAt,
  type RegionalRuleset,
  type Rule,
  type RuleId,
  type Ruleset,
} from './ruleset';

/**
 * Le regole che dicono quali prestazioni stanno sulla stessa ricetta specialistica: al più otto
 * della stessa branca (R25), branche diverse su ricette distinte (R27), i cicli di medicina fisica
 * e riabilitazione (R28, con R29 dentro).
 */
const GROUPING: readonly RuleId[] = ['R25', 'R27', 'R28'];

export interface SplitInput {
  /** Data della ricetta: valgono le regole in vigore quel giorno. */
  date: string;
  /** La regione dello studio, per le aggiunte del suo pacchetto (D296). */
  region?: string | null;
  /** Le righe da mettere in ricetta, nell'ordine scelto dal medico. */
  lines: readonly LineContext[];
  /**
   * Le righe già sulla ricetta in corso: restano lì, e le righe nuove le raggiungono solo se le
   * regole lo permettono. Vuoto: la prima ricetta è nuova anche lei.
   */
  current?: readonly LineContext[];
  /** Catalogo delle prestazioni in uso alla data: senza, le branche non si conoscono. */
  serviceCatalog?: RuleContext['serviceCatalog'];
}

/**
 * Divide le prestazioni di una ricetta specialistica del SSN sulle ricette che servono (D375):
 * ogni riga va nella prima ricetta dove le regole in vigore non la fermano, o in una nuova. Le
 * regole decidono con i loro valori: qui non si ripetono i loro conti. Senza il catalogo le
 * branche non si conoscono e tutto resta su una ricetta, come nei controlli prima dell'invio.
 * Una riga che da sola non sta su una ricetta (più di otto della stessa prestazione) resta da
 * sola: i controlli lo diranno.
 *
 * Con righe in corso, la prima ricetta del risultato è quella in corso: contiene solo le righe
 * nuove che la raggiungono, e può restare vuota. Senza, tutte le ricette del risultato sono nuove.
 */
export function splitSpecialistLines(
  input: SplitInput,
  rulesets: Ruleset[] = loadRulesets(),
  regional?: RegionalRuleset[],
): LineContext[][] {
  const ruleset = rulesetAt(input.date, rulesets, input.region ?? null, regional);
  const byId = Object.fromEntries(ruleset.rules.map((r) => [r.id, r])) as Record<RuleId, Rule>;
  const rules = ruleset.rules.filter((r) => GROUPING.includes(r.id));
  const current = input.current ?? [];
  // Come nei controlli prima dell'invio: fermano i blocchi e gli avvisi che chiedono un motivo.
  const fits = (lines: readonly LineContext[]) => {
    const c = groupContext(input, lines);
    return rules.every((r) =>
      evaluateRule(r, c, byId).every((i) => i.severity !== 'block' && i.severity !== 'warn'),
    );
  };
  const groups: LineContext[][] = [[]];
  for (const line of input.lines) {
    const found = groups.find((g, i) => fits([...(i === 0 ? current : []), ...g, line]));
    if (found) found.push(line);
    else groups.push([line]);
  }
  // Senza righe in corso, la prima ricetta è nuova: se è rimasta vuota non c'è.
  return current.length === 0 && groups[0]!.length === 0 ? groups.slice(1) : groups;
}

/** Una ricetta con le sole righe da provare: le regole sulle branche non guardano altro. */
function groupContext(input: SplitInput, lines: readonly LineContext[]): RuleContext {
  return {
    date: input.date,
    region: input.region ?? null,
    prescription: {
      id: 'divisione',
      kind: 'specialist_ssn',
      exemptionCode: null,
      priority: null,
      accessType: null,
      diagnosticQuestion: null,
      reminderChannel: null,
      reminderContact: null,
      lines: [...lines],
    },
    patient: {
      fiscalCode: '',
      email: null,
      phone: null,
      reminderChannel: null,
      reminderContact: null,
      reminderChannelChosenOn: null,
    },
    exemptions: [],
    delegations: [],
    plans: [],
    sentLines: [],
    drugFacts: () => undefined,
    ...(input.serviceCatalog ? { serviceCatalog: input.serviceCatalog } : {}),
    confirmedAifaNotes: new Set(),
    reasons: {},
  };
}
