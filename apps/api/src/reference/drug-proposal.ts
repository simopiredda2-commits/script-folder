import type { DrugInfo } from './lookup';

/**
 * Il farmaco di una terapia scritto senza codice AIC, come arriva da una cartella stampata da un
 * altro programma (D379, punto 6; D387): si propone dalla lista dell'AIFA in vigore, per nome e
 * confezione, e il medico lo conferma. Il confronto è solo sul testo, senza nessuna scelta clinica
 * (regola 3): le parole del nome prima del primo numero (o dell'asterisco, come nelle liste di
 * classe dell'AIFA: «NORVASC*28 cpr 5 mg») e i numeri della confezione (dosaggio, quantità,
 * volume). Senza la conferma del medico il farmaco resta scritto com'è.
 */

/** Il farmaco scritto, ridotto a ciò che si confronta. */
export interface WrittenDrug {
  /** Le parole del nome prima dei numeri, in maiuscolo e senza punteggiatura. */
  name: string;
  /** I numeri della confezione in un modo solo: «1,5» e «1.5» sono «1.5», «1.000» è «1000». */
  numbers: string[];
}

export interface DrugProposals {
  /** Il farmaco proposto: l'unico con il nome e tutti i numeri della confezione scritta. */
  proposta: DrugInfo | null;
  /** Gli altri con lo stesso nome, i più vicini prima; fra questi il medico può scegliere. */
  altre: DrugInfo[];
}

/** Quanti farmaci si mostrano oltre alla proposta. */
export const OTHER_PROPOSALS = 5;

const words = (s: string) =>
  s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Un numero scritto in un modo solo. */
export function canonicalNumber(raw: string): string {
  // «1.000» e «10.000.000» sono migliaia, come le scrive l'AIFA («1.000 UI»); «1,5» e «1.5»
  // decimali, e così «0.125»; «1.000,5» tutti e due.
  const plain = /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(raw)
    ? raw.replace(/\./g, '').replace(',', '.')
    : raw.replace(',', '.');
  const n = Number(plain);
  return Number.isFinite(n) ? String(n) : plain;
}

const numbersIn = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map(canonicalNumber);

/** Nome e numeri del farmaco scritto. */
export function writtenDrug(text: string): WrittenDrug {
  const t = text.trim();
  // Il nome finisce al primo asterisco o alla prima parola che comincia con una cifra.
  const cut = t.search(/\*|(?:^|[\s(])\d/);
  const head = cut < 0 ? t : t.slice(0, cut);
  return { name: words(head), numbers: numbersIn(cut < 0 ? '' : t.slice(cut)) };
}

/** Il nome del farmaco della lista e il nome scritto sono lo stesso, o l'uno comincia con l'altro. */
function sameName(listed: string, written: string): boolean {
  if (!listed || !written) return false;
  return listed === written || listed.startsWith(`${written} `) || written.startsWith(`${listed} `);
}

interface Scored {
  drug: DrugInfo;
  /** Tutti i numeri scritti ci sono. */
  full: boolean;
  /** Quanti numeri scritti ci sono. */
  found: number;
  /** Quanti numeri della confezione non sono scritti. */
  extra: number;
  /** Il nome è proprio quello scritto. */
  exact: boolean;
}

function score(w: WrittenDrug, d: DrugInfo): Scored {
  const own = numbersIn(`${d.name ?? ''} ${d.pack ?? ''}`);
  const left = [...own];
  let found = 0;
  for (const n of w.numbers) {
    const i = left.indexOf(n);
    if (i >= 0) {
      found += 1;
      left.splice(i, 1);
    }
  }
  return {
    drug: d,
    full: w.numbers.length > 0 && found === w.numbers.length,
    found,
    extra: left.length,
    exact: words(d.name ?? '') === w.name,
  };
}

const suspended = (s: Scored) => s.drug.adminState === 'Sospesa';

const order = (a: Scored, b: Scored) =>
  Number(b.full) - Number(a.full) ||
  b.found - a.found ||
  a.extra - b.extra ||
  Number(b.exact) - Number(a.exact) ||
  // Una confezione sospesa dall'AIFA dopo quelle autorizzate (D205).
  Number(suspended(a)) - Number(suspended(b)) ||
  (a.drug.name ?? '').localeCompare(b.drug.name ?? '') ||
  a.drug.aic.localeCompare(b.drug.aic);

const tie = (a: Scored, b: Scored) =>
  a.full === b.full &&
  a.found === b.found &&
  a.extra === b.extra &&
  a.exact === b.exact &&
  suspended(a) === suspended(b);

/**
 * I farmaci della lista con lo stesso nome, in ordine di vicinanza; senza nessuno con quel nome,
 * quelli con quel principio attivo (un farmaco scritto per principio attivo). La proposta c'è solo
 * se uno solo ha il nome e tutti i numeri scritti, senza un altro alla pari: altrimenti si mostrano
 * i farmaci vicini e il medico sceglie, o prende il farmaco dal catalogo.
 */
export function rankProposals(w: WrittenDrug, candidates: readonly DrugInfo[]): DrugProposals {
  if (!w.name) return { proposta: null, altre: [] };
  const unique = [...new Map(candidates.map((d) => [d.aic, d])).values()];
  let pool = unique.filter((d) => sameName(words(d.name ?? ''), w.name));
  if (!pool.length) pool = unique.filter((d) => sameName(words(d.activeIngredient ?? ''), w.name));
  const ranked = pool.map((d) => score(w, d)).sort(order);
  const [first, second] = ranked;
  const proposed = first && first.full && !(second && tie(first, second)) ? first : null;
  return {
    proposta: proposed?.drug ?? null,
    altre: ranked
      .filter((s) => s !== proposed)
      .slice(0, OTHER_PROPOSALS)
      .map((s) => s.drug),
  };
}
