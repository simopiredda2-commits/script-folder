import {
  type AbbreviationRow,
  type AlphabeticRow,
  type DiagnosisIndex,
  STOP_WORDS,
} from './diagnoses';
import { normalizeSearchText } from './search';

/**
 * Codici ICD-9-CM proposti dalle parole che il medico ha scritto (D366, D446). Non è una diagnosi
 * del programma: si propone un codice solo dove le parole di un nome del catalogo (il titolo, un
 * termine incluso, una voce dell'indice alfabetico del manuale, D455, o una sigla dell'elenco delle
 * sigle, D459) sono tutte nel testo,
 * vicine; nient'altro. Le frasi con una negazione, un dubbio
 * o un familiare non danno codici. Il codice si sceglie fra quelli terminali, con le regole della
 * classificazione: le parole fra parentesi sono facoltative e i titoli «non specificato», «SAI»,
 * «senza menzione di …» valgono quando il testo non dice di più. Il medico conferma, cambia o
 * lascia; il problema nasce solo quando lo salva.
 */

export interface DiagnosisProposal {
  code: string;
  description: string;
  /** I padri, dal più generale. */
  path: { code: string; description: string }[];
  /** Le parole del medico, come sono scritte, e dove sono nel testo. */
  phrase: string;
  start: number;
  end: number;
  /**
   * Il nome che le parole contengono, con il codice: il titolo o un termine incluso del catalogo,
   * una voce dell'indice alfabetico con le voci sopra e i codici come stampati, o una sigla con le
   * parole intere e la sua voce dell'indice (D459).
   */
  name: {
    code: string;
    text: string;
    kind: 'titolo' | 'termine incluso' | 'indice alfabetico' | 'sigla';
  };
}

/** Quante proposte al massimo per un testo. */
export const MAX_PROPOSALS = 20;

/** Le parole seguite da un numero o da un numero romano: «tipo 2» e «tipo II» sono la stessa. */
const QUALIFIERS = new Set(['tipo', 'stadio', 'grado', 'classe']);
const ROMAN: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4', v: '5' };

/** Prima delle parole, nella stessa frase: negazione, dubbio, un familiare, una possibilità. */
const BEFORE = new Set([
  'non',
  'no',
  'nega',
  'negano',
  'negato',
  'negata',
  'negati',
  'negate',
  'negativo',
  'negativa',
  'negativi',
  'negative',
  'esclude',
  'escludono',
  'escludere',
  'escluso',
  'esclusa',
  'esclusi',
  'escluse',
  'assenza',
  'assente',
  'assenti',
  'sospetto',
  'sospetta',
  'sospetti',
  'sospette',
  'dubbio',
  'dubbia',
  'probabile',
  'possibile',
  'eventuale',
  'ipotesi',
  'rischio',
  'screening',
  'prevenzione',
  'familiarita',
  'familiare',
  'familiari',
  'padre',
  'madre',
  'genitore',
  'genitori',
  'fratello',
  'fratelli',
  'sorella',
  'sorelle',
  'figlio',
  'figlia',
  'figli',
  'figlie',
  'nonno',
  'nonna',
  'nonni',
  'zio',
  'zia',
  'zii',
  'cugino',
  'cugina',
  'marito',
  'moglie',
]);

/** Dopo le parole, nella stessa frase: «esclusa», «negativo», «sospetta». */
const AFTER = new Set([
  'escluso',
  'esclusa',
  'esclusi',
  'escluse',
  'negativo',
  'negativa',
  'negativi',
  'negative',
  'assente',
  'assenti',
  'sospetto',
  'sospetta',
  'sospetti',
  'sospette',
  'improbabile',
]);

interface Token {
  word: string;
  start: number;
  end: number;
  stop: boolean;
}

/** Le parole di un testo, con la posizione: «tipo 2» e «tipo II» diventano una parola sola. */
function tokens(text: string): Token[] {
  const raw: Token[] = [];
  for (const m of text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    const word = normalizeSearchText(m[0]);
    if (word) raw.push({ word, start: m.index, end: m.index + m[0].length, stop: false });
  }
  const out: Token[] = [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i]!;
    const next = raw[i + 1];
    const n = next && (/^[1-5]$/.test(next.word) ? next.word : ROMAN[next.word]);
    if (QUALIFIERS.has(t.word) && next && n) {
      out.push({ word: `${t.word}:${n}`, start: t.start, end: next.end, stop: false });
      i++;
    } else out.push({ ...t, stop: STOP_WORDS.has(t.word) });
  }
  return out;
}

const words = (text: string) => tokens(text).filter((t) => !t.stop);

interface Name {
  code: string;
  text: string;
  kind: DiagnosisProposal['name']['kind'];
  required: Set<string>;
  optional: Set<string>;
  /** Termine con «SAI» o «NAS»: è il codice delle parole quando non dicono di più. */
  unspecified: boolean;
  /** Per una voce dell'indice alfabetico: le radici delle parole delle voci sotto, che dicono di più. */
  refine?: ReadonlySet<string>;
  /** Le radici delle parole delle voci sotto la principale: valgono anche al femminile o al plurale. */
  stems?: ReadonlySet<string>;
  /** Per una sigla (D459): come si scrive, in maiuscolo; «bpco» scritto in minuscolo non vale. */
  exact?: string;
}

/**
 * La radice di una parola di almeno sei lettere, senza la vocale finale («urinario», «urinaria»,
 * «urinarie» → «urinari»; «croniche» → «cronic»): le sottovoci dell'indice sono al maschile
 * singolare, il medico le accorda. Le parole più corte restano come sono («parto», «parte»).
 */
export function stem(word: string): string {
  if (word.length < 6) return word;
  if (/[cg]h[ei]$/.test(word)) return word.slice(0, -2);
  return /[aeio]$/.test(word) ? word.slice(0, -1) : word;
}

/** L'inizio di una parola lunga, per riconoscerla in un'altra forma («tensiva», «tensione»). */
const near = (word: string) => (word.length >= 6 ? word.slice(0, 5) : word);

/** La parola è del nome, anche accordata se è di una sottovoce dell'indice. */
const ofName = (name: Name, word: string) =>
  name.required.has(word) || name.optional.has(word) || !!name.stems?.has(stem(word));

/**
 * Le parole di un nome del catalogo. Fra parentesi tonde o quadre sono facoltative; «SAI» e «NAS»
 * non contano. Non contano neppure le parole che dicono soltanto che manca un dettaglio: «senza …»,
 * «non definito se …», «non classificato altrove», «non specificato» in fondo alla prima parte del
 * titolo, e le parti dopo la virgola come «tipo non specificato» o «sede non specificata». Prima di
 * «o non specificato» o di «o SAI» l'ultima parola è facoltativa, come in «tipo II o non
 * specificato» e in «Ipotiroidismo primario o SAI».
 */
export function nameWords(text: string): { required: Set<string>; optional: Set<string> } {
  const optional = new Set<string>();
  const required = new Set<string>();
  const plain = text.replace(/\(([^)]*)\)|\[([^\]]*)\]/g, (_m, a?: string, b?: string) => {
    for (const t of words(a ?? b ?? '')) optional.add(t.word);
    return ' ';
  });
  plain.split(/[,:]/).forEach((part, i) => {
    let seg = normalizeSearchText(part)
      .replace(/\b(?:sai|nas)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/(?:^| )senza\b.*$/, '')
      .replace(/(?:^| )non definit\S* (?:se|come)\b.*$/, '')
      .replace(/(?:^| )non classificat\S* altrove\b.*$/, '')
      .trim();
    if (!seg) return;
    // «tipo non specificato», «episodio di cura non specificato»: dicono che manca un dettaglio.
    if (
      i > 0 &&
      (/^(?:\S+ )?(?:o )?non specificat\S*(?: se .*)?$/.test(seg) ||
        /^(?:(?!con |senza |o )\S+ ){2,3}non specificat\S*(?: se .*)?$/.test(seg))
    )
      return;
    const orUnspecified = /(?:^| )o non specificat\S*(?: se .*)?$/.test(seg) || / o$/.test(seg);
    seg = seg
      .replace(/(?:^| )(?:o )?non specificat\S*(?: se .*)?$/, '')
      .replace(/(?:^| )non specificat\S*(?= )/g, '')
      .replace(/ o$/, '')
      .trim();
    // «X o non specificato», «X o SAI»: l'ultima parola prima di «o» è facoltativa.
    const ws = words(seg).map((t) => t.word);
    const last = orUnspecified ? ws.pop() : undefined;
    if (last) optional.add(last);
    for (const w of ws) required.add(w);
  });
  for (const w of required) optional.delete(w);
  return { required, optional };
}

/**
 * I termini inclusi di una voce: la colonna e la parte «Incl.:» delle note, fino a «Escl.:». Un
 * termine che finisce con i due punti si completa con tutti quelli che lo seguono nell'elenco («…
 * associate a: | ansia | depressione»): da soli non sono termini della voce.
 */
export function includedTerms(includedTerms: string | null, notes: string | null): string[] {
  const lists = [(includedTerms ?? '').split(' | ')];
  const incl =
    /(?:^|\|\s*)Incl\.:\s*(.*?)(?=\s*\|\s*(?:Escl\.|Nota\b|Codificare\b|Utilizzare\b)|$)/.exec(
      notes ?? '',
    );
  if (incl?.[1]) lists.push(incl[1].split(' | '));
  const out: string[] = [];
  for (const list of lists) {
    let head: string | null = null;
    for (const raw of list) {
      const t = raw.trim();
      if (!t) continue;
      if (t.endsWith(':')) {
        head = `${head ?? ''} ${t.slice(0, -1)}`.trim();
        continue;
      }
      out.push(head === null ? t : `${head} ${t}`);
    }
  }
  return out;
}

/**
 * Codici che non si propongono: le cause esterne (E), le complicazioni delle cure (996–999) e i
 * motivi del contatto (V60–V82: visite di controllo, esami, screening), che non sono problemi.
 */
const NOT_PROPOSED = (code: string) =>
  /^E/i.test(code) || /^99[6-9]/.test(code) || /^V(?:6\d|7\d|8[0-2])/i.test(code);

interface Prepared {
  names: Name[];
  /** I nomi per ogni parola obbligatoria. */
  byWord: Map<string, number[]>;
  /** I nomi del catalogo per l'inizio di ogni loro parola (vedi near). */
  byNear: Map<string, number[]>;
  /** Le voci terminali sotto ogni voce, nell'ordine della classificazione. */
  leaves: Map<string, string[]>;
  /** Per ogni codice: la posizione nella classificazione, i padri e le parole del titolo. */
  info: Map<
    string,
    {
      order: number;
      depth: number;
      description: string;
      path: DiagnosisProposal['path'];
      title: { required: Set<string>; optional: Set<string> };
      leaf: boolean;
    }
  >;
}

const PREPARED = new WeakMap<DiagnosisIndex, Prepared>();

function prepare(index: DiagnosisIndex): Prepared {
  const cached = PREPARED.get(index);
  if (cached) return cached;
  const names: Name[] = [];
  const byWord = new Map<string, number[]>();
  const info: Prepared['info'] = new Map();
  const leaves = new Map<string, string[]>();
  for (const e of index.entries) {
    const { code, description } = e.item;
    if (NOT_PROPOSED(code)) continue;
    const title = nameWords(description);
    const leaf = (index.children.get(code) ?? 0) === 0;
    info.set(code, {
      order: e.order,
      depth: e.path.length,
      description,
      path: e.path,
      title,
      leaf,
    });
    if (leaf)
      for (const up of [...e.path.map((p) => p.code), code]) {
        const list = leaves.get(up) ?? [];
        list.push(code);
        leaves.set(up, list);
      }
    const candidates: [string, Name['kind']][] = [
      [description, 'titolo'],
      ...includedTerms(e.item.includedTerms, e.item.notes).map(
        (t) => [t, 'termine incluso'] as [string, Name['kind']],
      ),
    ];
    const head = [...title.required][0];
    for (const [text, kind] of candidates) {
      const w = kind === 'titolo' ? title : nameWords(text);
      if (!w.required.size) continue;
      const unspecified = /\b(?:SAI|NAS)\b/.test(text);
      // Un termine incluso di una parola sola vale con «SAI» o se è la prima parola del titolo:
      // nell'elenco spesso è il seguito di un altro («Dolore», «Infezione»), non un nome a sé.
      const [only] = w.required;
      if (kind !== 'titolo' && w.required.size === 1 && !unspecified && only !== head) continue;
      const id = names.push({ code, text, kind, unspecified, ...w }) - 1;
      for (const r of w.required) {
        const list = byWord.get(r) ?? [];
        list.push(id);
        byWord.set(r, list);
      }
    }
  }
  // Con l'indice alfabetico una parola sola vale come dice l'indice: il nome del catalogo di una
  // parola che l'indice ha come voce principale non conta («Ipertrofia», 527.1, è il titolo di
  // un codice sotto le ghiandole salivari; nell'indice «Ipertrofia» non ha codice).
  const byNear = new Map<string, number[]>();
  names.forEach((n, id) => {
    for (const w of new Set([...n.required, ...n.optional].map(near))) {
      const list = byNear.get(w) ?? [];
      list.push(id);
      byNear.set(w, list);
    }
  });
  const heads = addAlphabetic(index.alphabetic, info, names, byWord, index.abbreviations);
  for (const [w, ids] of byWord) {
    if (!heads.has(w)) continue;
    byWord.set(
      w,
      ids.filter((id) => {
        const n = names[id]!;
        return n.kind === 'indice alfabetico' || n.kind === 'sigla' || n.required.size > 1;
      }),
    );
  }
  const prepared = { names, byWord, byNear, leaves, info };
  PREPARED.set(index, prepared);
  return prepared;
}

/** Quante forme al più per una voce dell'indice alfabetico, con le varianti e le alternative. */
const MAX_FORMS = 16;

/** Le parentesi di una voce, anche una dentro l'altra: le parole facoltative. */
const PARENS = /\((?:[^()]|\([^()]*\))*\)|\[[^\]]*\]/g;

/**
 * Fra le voci dell'indice alfabetico e quelle sotto, nel testo del medico: «diabete con
 * chetoacidosi» per «Diabete › Chetosi, chetoacidosi». Possono esserci, non servono.
 */
const LINKS = [
  'con',
  'dovuto',
  'dovuta',
  'dovuti',
  'dovute',
  'associato',
  'associata',
  'associati',
  'associate',
];

/** «A o B» sono due forme; non «o non …», «o SAI» e «o NAS», che legge nameWords. */
function orForms(text: string): string[] {
  const ws = text.split(/\s+/).filter(Boolean);
  let forms: string[][] = [[]];
  for (let i = 0; i < ws.length; i++) {
    const run = [ws[i]!];
    let j = i;
    while (
      j + 2 < ws.length &&
      /^od?$/i.test(ws[j + 1]!) &&
      !/^(?:non|sai|nas)$/.test(normalizeSearchText(ws[j + 2]!))
    ) {
      run.push(ws[j + 2]!);
      j += 2;
    }
    forms = forms.flatMap((f) => run.map((w) => [...f, w])).slice(0, MAX_FORMS);
    i = j;
  }
  return forms.map((f) => f.join(' '));
}

/**
 * Le forme di una voce dell'indice alfabetico (D455), ognuna da leggere con nameWords. «NIA» (non
 * indicato altrove) non conta, come «SAI». Le forme della stessa parola separate dalla virgola sono
 * alternative («Diabete, diabetico», «Infezione, infetto/a»); le altre parti dopo la virgola sono tutte necessarie
 * («Abrami, malattia di»). Due parole unite da «o» sono alternative («Acuta o subacuta»).
 */
export function indexTermForms(term: string, firstOnly = false): string[] {
  const parens: string[] = [...(term.match(PARENS) ?? [])];
  // «infetto/a», «diarroico/a»: la desinenza dopo la barra è della stessa parola.
  let plain = term
    .replace(PARENS, ' ')
    .replace(/\bNIA\b/g, ' ')
    .replace(/(?<=\p{L})\/\p{L}{1,2}\b/gu, '');
  // Una parentesi che il manuale non chiude: fino in fondo è facoltativa.
  const open = plain.indexOf('(');
  if (open >= 0) {
    parens.push(`(${plain.slice(open + 1).replace(/[()]/g, ' ')})`);
    plain = plain.slice(0, open);
  }
  const parts = plain
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const stem = (x: string) => normalizeSearchText(x).split(' ').filter(Boolean);
  const head = stem(parts[0] ?? '')[0] ?? '';
  const variants =
    parts.length > 1 &&
    head.length >= 4 &&
    parts.slice(1).every((x) => {
      const ws = stem(x);
      return ws.length === 1 && ws[0]!.slice(0, 4) === head.slice(0, 4);
    });
  const out = new Set<string>();
  for (const base of variants ? parts.slice(0, firstOnly ? 1 : undefined) : [parts.join(', ')])
    for (const form of orForms(base)) out.add(`${form} ${parens.join(' ')}`.trim());
  return [...out].slice(0, MAX_FORMS);
}

/**
 * I nomi delle voci dell'indice alfabetico (D455): le parole della voce e di quelle sopra, con le
 * parentesi facoltative. Il codice è il primo stampato, senza quello della manifestazione fra
 * quadre; per una voce senza codice, quello della voce a cui rimanda con «V.» («Abactio - V.
 * aborto, indotto»), se il rimando porta a una voce con il codice. «V. anche» invita a guardare
 * altrove: non dà un sinonimo. Una voce principale vale con la sua prima forma: «Diabete», non
 * «diabetico» da solo. Il codice di una voce non vale se la frase ha una parola necessaria delle
 * voci sotto che il nome non usa: il medico ha detto di più («Dolore lombare»). Le righe delle tabelle dell'ipertensione e delle neoplasie non danno nomi:
 * lì il codice dipende dalla colonna (maligna o benigna, primaria o secondaria…), una scelta che
 * resta al medico. Né i codici che il catalogo non ha o che non si propongono.
 *
 * Le sigle dell'elenco (D459) prendono la voce dell'indice che l'elenco dice, con le parole delle
 * voci sotto che dicono di più: «BPCO con esacerbazione acuta» non è la 496. Una riga dell'elenco
 * vale solo se la voce ha il codice stampato che l'elenco dice e il codice proposto è terminale e
 * ne discende.
 */
function addAlphabetic(
  rows: readonly AlphabeticRow[],
  info: Prepared['info'],
  names: Name[],
  byWord: Map<string, number[]>,
  abbreviations: readonly AbbreviationRow[] = [],
): Set<string> {
  const heads = new Set<string>();
  if (!rows.length) return heads;
  const byId = new Map(rows.map((r) => [r.identifier, r]));
  const children = new Map<string, AlphabeticRow[]>();
  const mains = new Map<string, AlphabeticRow>();
  /** Le voci principali con la stessa parola («Emicrania 346.9», «Emicrania (idiopatica)»). */
  const byHead = new Map<string, AlphabeticRow[]>();
  const head = (term: string) =>
    normalizeSearchText((term.replace(PARENS, ' ').split(',')[0] ?? '').replace(/[()]/g, ' '));
  for (const r of rows) {
    if (r.tableName) continue;
    if (r.parentIdentifier) {
      const list = children.get(r.parentIdentifier) ?? [];
      list.push(r);
      children.set(r.parentIdentifier, list);
    } else {
      const h = head(r.term);
      if (!mains.has(h)) mains.set(h, r);
      byHead.set(h, [...(byHead.get(h) ?? []), r]);
      if (/^\S+$/.test(h)) heads.add(h);
    }
  }
  /** La voce a cui porta un rimando «V. a, b, c», se si trova tutta. */
  const target = (reference: string): AlphabeticRow | undefined => {
    const m = /^(?:V\.|vedi)\s+(?!anche\b)(.+)$/i.exec(reference.trim());
    if (!m) return undefined;
    const [first, ...rest] = m[1]!
      .split(',')
      .map((x) => normalizeSearchText(x.replace(PARENS, ' ')));
    let node = first ? mains.get(first) : undefined;
    for (const part of rest) {
      if (!node || !part) return undefined;
      node = (children.get(node.identifier) ?? []).find(
        (k) => head(k.term) === part || normalizeSearchText(k.term).startsWith(part),
      );
    }
    return node;
  };
  const pathOf = (row: AlphabeticRow) => {
    const path: AlphabeticRow[] = [];
    const visited = new Set<string>();
    for (let r: AlphabeticRow | undefined = row; r && !visited.has(r.identifier);) {
      visited.add(r.identifier);
      path.unshift(r);
      r = r.parentIdentifier ? byId.get(r.parentIdentifier) : undefined;
    }
    return path;
  };
  const pathText = (path: AlphabeticRow[]) =>
    path
      .map((r, i) =>
        i < path.length - 1 ? r.term.replace(PARENS, ' ').replace(/\s+/g, ' ').trim() : r.term,
      )
      .join(' › ');
  const forms = new Map<string, { required: Set<string>; optional: Set<string> }[]>();
  const formsOf = (r: AlphabeticRow, firstOnly: boolean) => {
    const key = `${r.identifier}${firstOnly ? '!' : ''}`;
    let list = forms.get(key);
    if (!list) {
      list = indexTermForms(r.term, firstOnly).map((f) => nameWords(f));
      forms.set(key, list);
    }
    return list;
  };
  // Le parole necessarie delle voci sotto una voce, a ogni livello: se il medico ne scrive una,
  // ha detto di più di quanto dica la voce («Dolore lombare» non è il dolore generalizzato).
  const refines = new Map<string, Set<string>>();
  const refineOf = (row: AlphabeticRow): Set<string> => {
    let set = refines.get(row.identifier);
    if (set) return set;
    set = new Set();
    refines.set(row.identifier, set);
    // Una voce principale ripetuta vale con le voci sotto tutte le sue righe.
    const tops = row.parentIdentifier ? [row] : (byHead.get(head(row.term)) ?? [row]);
    for (const k of tops.flatMap((top) => children.get(top.identifier) ?? [])) {
      for (const f of formsOf(k, false))
        for (const w of f.required) if (!LINKS.includes(w)) set.add(stem(w));
      for (const w of refineOf(k)) set.add(w);
    }
    return set;
  };
  const seen = new Set<string>();
  const add = (row: AlphabeticRow, code: string, text: string) => {
    const path = pathOf(row);
    let combos: { required: Set<string>; optional: Set<string>; stems: Set<string> }[] = [
      { required: new Set(), optional: new Set(path.length > 1 ? LINKS : []), stems: new Set() },
    ];
    path.forEach((r, i) => {
      combos = combos
        .flatMap((c) =>
          formsOf(r, path.length === 1).map((f) => ({
            required: new Set([...c.required, ...f.required]),
            optional: new Set([...c.optional, ...f.optional]),
            stems:
              i === 0
                ? c.stems
                : new Set([...c.stems, ...[...f.required, ...f.optional].map(stem)]),
          })),
        )
        .slice(0, MAX_FORMS);
    });
    const unspecified = /\b(?:SAI|NAS)\b/.test(row.term);
    const refine = refineOf(row);
    for (const { required, optional, stems } of combos) {
      if (!required.size) continue;
      for (const w of required) optional.delete(w);
      const key = `${code}|${[...required].sort().join(' ')}|${[...optional].sort().join(' ')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const id =
        names.push({
          code,
          text,
          kind: 'indice alfabetico',
          unspecified,
          required,
          optional,
          ...(refine.size ? { refine } : {}),
          ...(stems.size ? { stems } : {}),
        }) - 1;
      for (const w of required) {
        const list = byWord.get(w) ?? [];
        list.push(id);
        byWord.set(w, list);
      }
    }
  };
  const firstCode = (codes: string) => /^\S+/.exec(codes)![0];
  for (const row of rows) {
    if (row.tableName) continue;
    if (row.codes) {
      const code = firstCode(row.codes);
      if (info.has(code)) add(row, code, `${pathText(pathOf(row))} ${row.codes}`);
      continue;
    }
    for (const reference of row.reference?.split('; ') ?? []) {
      const to = target(reference);
      if (!to?.codes) continue;
      const code = firstCode(to.codes);
      if (info.has(code))
        add(
          row,
          code,
          `${pathText(pathOf(row))} - ${reference}: ${pathText(pathOf(to))} ${to.codes}`,
        );
    }
  }
  for (const a of abbreviations) {
    const row = byId.get(a.indexIdentifier);
    if (!row?.codes || row.tableName || firstCode(row.codes) !== a.indexCode) continue;
    if (!info.get(a.code)?.leaf || !a.code.startsWith(a.indexCode)) continue;
    const word = normalizeSearchText(a.abbreviation);
    const refine = refineOf(row);
    const id =
      names.push({
        code: a.code,
        text: `${a.abbreviation}, ${a.words}: ${pathText(pathOf(row))} ${row.codes}`,
        kind: 'sigla',
        unspecified: false,
        required: new Set([word]),
        optional: new Set(),
        exact: a.abbreviation,
        ...(refine.size ? { refine } : {}),
      }) - 1;
    byWord.set(word, [...(byWord.get(word) ?? []), id]);
  }
  return heads;
}

/** La frase ha una parola delle voci sotto la voce dell'indice che il nome non usa. */
const refined = (name: Name, ts: Token[]) =>
  !!name.refine &&
  ts.some((t) => !t.stop && name.refine!.has(stem(t.word)) && !ofName(name, t.word));

/**
 * Una voce dell'indice non vale se la parola del medico dopo, con la prima della frase, è nel nome
 * di un altro codice del catalogo: «Depressione maggiore» è la 296.2 («Depressione maggiore,
 * episodio singolo»), non la 311 della voce «Depressione»; «Cefalea tensiva» la 307.81 («Cefalea
 * da tensione»), non la 784.0. Il codice giusto lo sceglie il medico.
 */
function otherCode(p: Prepared, c: Candidate, code: string, ts: Token[]): boolean {
  if (c.name.kind !== 'indice alfabetico') return false;
  let k = c.to + 1;
  while (k < ts.length && ts[k]!.stop) k++;
  const next = ts[k];
  if (!next || ofName(c.name, next.word)) return false;
  const head = near(ts[c.from]!.word);
  const after = near(next.word);
  return (p.byNear.get(head) ?? []).some((id) => {
    const n = p.names[id]!;
    if (n.code.startsWith(code) || code.startsWith(n.code)) return false;
    return [...n.required, ...n.optional].some((w) => near(w) === after);
  });
}

/**
 * Un nome con «SAI» o «NAS» vale quando il testo non dice di più: non se subito dopo c'è una parola
 * che non è del nome («Neoplasia maligna del polmone» non è la neoplasia SAI).
 */
const saysMore = (c: Candidate, ts: Token[]) => {
  const next = ts[c.to + 1];
  return c.name.unspecified && !!next && !next.stop;
};

interface Candidate {
  name: Name;
  from: number;
  to: number;
  coverage: number;
}

/** Le frasi del testo: si separano con la punteggiatura e con «e». Con «?» la frase è un dubbio. */
function clauses(text: string, all: Token[]): { tokens: Token[]; doubt: boolean }[] {
  const out: { tokens: Token[]; doubt: boolean }[] = [];
  let current: Token[] = [];
  const close = (doubt: boolean) => {
    if (current.length) out.push({ tokens: current, doubt });
    current = [];
  };
  for (let i = 0; i < all.length; i++) {
    const t = all[i]!;
    const before = i > 0 ? text.slice(all[i - 1]!.end, t.start) : '';
    if (/[.;:!?\n\r()[\]{},•]/.test(before)) close(before.includes('?'));
    if (t.word === 'e' || t.word === 'ed') {
      close(false);
      continue;
    }
    current.push(t);
  }
  close(/\?/.test(text.slice(all.at(-1)?.end ?? 0)));
  return out;
}

/** Le parole del nome nella frase, vicine: tra l'una e l'altra solo parole del nome o vuote. */
function place(name: Name, ts: Token[]): Candidate | null {
  const at = new Map<string, number>();
  const atStem = new Map<string, number>();
  ts.forEach((t, i) => {
    if (!t.stop && !at.has(t.word)) at.set(t.word, i);
    if (!t.stop && !atStem.has(stem(t.word))) atStem.set(stem(t.word), i);
  });
  const positions: number[] = [];
  for (const r of name.required) {
    const p = at.get(r) ?? (name.stems?.has(stem(r)) ? atStem.get(stem(r)) : undefined);
    if (p === undefined) return null;
    positions.push(p);
  }
  let from = Math.min(...positions);
  let to = Math.max(...positions);
  const fits = (t: Token) => t.stop || ofName(name, t.word);
  for (let i = from; i <= to; i++) if (!fits(ts[i]!)) return null;
  // Le parole facoltative accanto allargano la frase: «ipertensione arteriosa».
  const grow = (dir: -1 | 1) => {
    for (;;) {
      let k = dir < 0 ? from - 1 : to + 1;
      while (k >= 0 && k < ts.length && ts[k]!.stop) k += dir;
      if (k < 0 || k >= ts.length || !ofName(name, ts[k]!.word)) return;
      if (dir < 0) from = k;
      else to = k;
    }
  };
  grow(-1);
  grow(1);
  let coverage = 0;
  for (let i = from; i <= to; i++) if (!ts[i]!.stop) coverage++;
  return { name, from, to, coverage };
}

interface Resolved {
  code: string;
  /** Parole del titolo del codice che il medico non ha scritto (tolte quelle del nome trovato). */
  penalty: number;
  /** Parole della frase che il codice usa. */
  used: number;
}

/**
 * Il codice terminale per il nome trovato: il suo, se non ha sottocodici; altrimenti il sottocodice
 * che non chiede parole che il medico non ha scritto (tolte quelle del nome e del titolo della sua
 * voce), poi quello che usa più parole della frase; a parità, il primo della classificazione.
 */
function resolve(p: Prepared, c: Candidate, ts: Token[]): Resolved | null {
  const span = new Set<string>();
  for (let i = c.from; i <= c.to; i++) if (!ts[i]!.stop) span.add(ts[i]!.word);
  const clause = new Set(ts.filter((t) => !t.stop).map((t) => t.word));
  // Le parole del nome trovato e del titolo della sua voce: il termine incluso vale quel titolo.
  const own = p.info.get(c.name.code);
  if (!own) return null;
  const implied = new Set([
    ...c.name.required,
    ...c.name.optional,
    ...own.title.required,
    ...own.title.optional,
  ]);
  const score = (code: string): Resolved & { order: number } => {
    const l = p.info.get(code)!;
    let penalty = 0;
    for (const w of l.title.required) if (!clause.has(w) && !implied.has(w)) penalty++;
    const used = new Set(span);
    for (const w of [...l.title.required, ...l.title.optional]) if (clause.has(w)) used.add(w);
    return { code, penalty, used: used.size, order: l.order };
  };
  if (own.leaf) {
    const r = score(c.name.code);
    return { code: r.code, penalty: 0, used: r.used };
  }
  let best: (Resolved & { order: number }) | null = null;
  for (const leaf of p.leaves.get(c.name.code) ?? []) {
    const r = score(leaf);
    if (
      !best ||
      r.penalty < best.penalty ||
      (r.penalty === best.penalty && r.used > best.used) ||
      (r.penalty === best.penalty && r.used === best.used && r.order < best.order)
    )
      best = r;
  }
  return best && { code: best.code, penalty: best.penalty, used: best.used };
}

/**
 * I codici proposti per un testo del medico, nell'ordine in cui le parole compaiono. Un codice che
 * chiede parole che il medico non ha scritto non si propone. Fra i nomi trovati nella stessa frase
 * vince quello che usa più parole del medico, poi il termine con «SAI», il nome più lungo, la voce
 * dell'indice alfabetico, il codice terminale trovato direttamente e il più specifico. Un codice
 * compare una volta sola.
 */
export function proposeDiagnoses(index: DiagnosisIndex, text: string): DiagnosisProposal[] {
  const p = prepare(index);
  const all = tokens(text);
  const out: DiagnosisProposal[] = [];
  const seen = new Set<string>();
  for (const { tokens: ts, doubt } of clauses(text, all)) {
    if (doubt) continue;
    const ids = new Set<number>();
    for (const t of ts) if (!t.stop) for (const id of p.byWord.get(t.word) ?? []) ids.add(id);
    const found: { c: Candidate; r: Resolved }[] = [];
    for (const id of ids) {
      const c = place(p.names[id]!, ts);
      // Una sigla vale scritta come nell'elenco, in maiuscolo (D459).
      if (c?.name.exact && text.slice(ts[c.from]!.start, ts[c.from]!.end) !== c.name.exact)
        continue;
      const r = c && resolve(p, c, ts);
      // Un codice che chiede parole che il medico non ha scritto non si propone; neppure quello di
      // una voce dell'indice quando la frase ha parole delle voci sotto che il nome non usa.
      if (
        c &&
        r &&
        r.penalty === 0 &&
        !refined(c.name, ts) &&
        !saysMore(c, ts) &&
        !otherCode(p, c, r.code, ts)
      )
        found.push({ c, r });
    }
    const info = (x: { c: Candidate }) => p.info.get(x.c.name.code)!;
    found.sort(
      (a, b) =>
        b.r.used - a.r.used ||
        Number(b.c.name.unspecified) - Number(a.c.name.unspecified) ||
        b.c.coverage - a.c.coverage ||
        // L'indice alfabetico è la via d'ingresso della classificazione: prima dei titoli che
        // valgono solo sotto il loro padre («Prostatite» sotto la tricomoniasi urogenitale).
        Number(b.c.name.kind === 'indice alfabetico') -
          Number(a.c.name.kind === 'indice alfabetico') ||
        Number(info(b).leaf) - Number(info(a).leaf) ||
        info(b).depth - info(a).depth ||
        info(a).order - info(b).order,
    );
    const taken: [number, number][] = [];
    for (const { c, r } of found) {
      if (taken.some(([f, t]) => c.from <= t && c.to >= f)) continue;
      taken.push([c.from, c.to]);
      // Negazioni, dubbi e familiari nella stessa frase: nessun codice.
      if (ts.slice(0, c.from).some((t) => BEFORE.has(t.word))) continue;
      if (ts.slice(c.to + 1).some((t) => AFTER.has(t.word))) continue;
      if (seen.has(r.code)) continue;
      seen.add(r.code);
      // La frase prende anche le parole accanto che il codice scelto usa («ipertensione maligna»).
      const leaf = p.info.get(r.code)!;
      const uses = (t: Token) =>
        !t.stop && (leaf.title.required.has(t.word) || leaf.title.optional.has(t.word));
      const free = (i: number) => !taken.some(([f, t]) => i >= f && i <= t);
      let { from, to } = c;
      while (to + 1 < ts.length && uses(ts[to + 1]!) && free(to + 1)) to++;
      while (from > 0 && uses(ts[from - 1]!) && free(from - 1)) from--;
      taken[taken.length - 1] = [from, to];
      const start = ts[from]!.start;
      const end = ts[to]!.end;
      out.push({
        code: r.code,
        description: leaf.description,
        path: leaf.path,
        phrase: text.slice(start, end),
        start,
        end,
        name: { code: c.name.code, text: c.name.text, kind: c.name.kind },
      });
      if (out.length >= MAX_PROPOSALS) return out.sort((a, b) => a.start - b.start);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
