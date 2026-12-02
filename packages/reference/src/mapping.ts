import { z } from 'zod';
import { type DataRecord, type DatasetKind, KINDS, convertCell, type FieldSpec } from './kinds';
import { normalizeHeader } from './text';

/**
 * Mappatura: collega le colonne di un file d'origine ai campi di un tipo di banca dati.
 * Le mappature sono dati (data/mappature.json), non codice: quando una fonte cambia le colonne si
 * aggiorna il file, con una nuova versione.
 */
const mappingSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  titolo: z.string().min(1),
  tipo: z.enum(Object.keys(KINDS) as [DatasetKind, ...DatasetKind[]]),
  /** «sync»: un file in correnti/ di sync. «trascrizione»: un CSV trascritto a mano da un PDF. */
  origine: z.enum(['sync', 'trascrizione']),
  /** Per «sync»: fonte e chiave del file in correnti/<fonte>/<chiave>; «*» vale qualsiasi testo. */
  fonte: z.string().optional(),
  chiave: z.string().optional(),
  /**
   * Per un XLSX: il foglio con i dati, se non è il primo. Lo stesso file può alimentare più tipi,
   * una mappatura per foglio: le tabelle dell'INAIL hanno copertina, introduzione e versioni, poi
   * comuni, ASL e CAP in tre fogli (D318).
   */
  foglio: z.string().min(1).optional(),
  /**
   * Campo → intestazione della colonna; null = da completare. Con «*» l'intestazione vale per
   * qualunque testo in quel punto e gli spazi non contano: solo dove il file mette nel nome della
   * colonna la versione o la spiegazione dei valori («Codice ICD-10-IM, versione Gamma 2.1»,
   * «Codice Terminale 0 = no 1 = si»), con il motivo nella nota della mappatura (D311).
   */
  colonne: z.record(z.string(), z.string().nullable()),
  /** Campo → valore uguale per tutto il file (per esempio la classe di un elenco). */
  costanti: z.record(z.string(), z.string()).default({}),
  /**
   * Campo → espressioni regolari (su tutta la cella) dei valori che nel file vogliono dire
   * «nessun valore»: per esempio «-» al posto di un prezzo. Solo quelli visti nei file veri,
   * con il motivo nella nota della mappatura.
   */
  nessunValore: z.record(z.string(), z.array(z.string().min(1))).default({}),
  /**
   * Campo → lunghezza: un valore di sole cifre più corto riceve gli zeri davanti fino a quella
   * lunghezza. Solo dove il file vero toglie gli zeri (l'AIC della lista di trasparenza AIFA), con
   * il motivo nella nota della mappatura (D202).
   */
  zeriDavanti: z.record(z.string(), z.number().int().positive()).default({}),
  /**
   * Campo → valore della cella → valore da usare: solo dove il file scrive con un numero ciò che il
   * tipo dice a parole (i segni 0, 1 e 2 dell'elenco ICD-10-IM), con il motivo nella nota della
   * mappatura (D311). Un valore che la mappatura non elenca resta com'è, e il controllo del campo
   * lo rifiuta.
   */
  valori: z.record(z.string(), z.record(z.string(), z.string())).default({}),
  /**
   * Campi senza i quali una riga si salta invece di renderla non valida: solo dove il file vero ha
   * righe che non sono dati (la coda vuota o quasi dell'elenco dei registri AIFA), con il motivo
   * nella nota della mappatura (D206). Le righe saltate si contano nel rapporto.
   */
  saltaRigheSenza: z.array(z.string()).default([]),
  /**
   * Campi data che il file può scrivere come data di Excel, cioè il numero dei giorni dal
   * 30/12/1899 in una cella con il formato data (46023 è l'1/1/2026): solo dove il file vero lo fa
   * (le tabelle dell'INAIL, nelle righe delle variazioni, D318), con il motivo nella nota.
   */
  dateExcel: z.array(z.string()).default([]),
  /**
   * Oltre quanti giorni dal download la versione in uso è più vecchia del previsto (A6). Solo
   * dove la fonte dichiara una cadenza regolare; null = nessuna soglia d'età, vale il controllo di
   * ogni notte (D156).
   */
  vecchiaDopoGiorni: z.number().int().positive().nullable(),
  nota: z.string().optional(),
});

const mappingFileSchema = z.object({
  versione: z.string().min(1),
  mappature: z.array(mappingSchema),
});

export type Mapping = z.infer<typeof mappingSchema>;
export interface MappingSet {
  version: string;
  mappings: Mapping[];
}

/** Controlla un file di mappature: campi esistenti, origine coerente, id unici. */
export function parseMappings(data: unknown): MappingSet {
  const parsed = mappingFileSchema.parse(data);
  const ids = new Set<string>();
  for (const m of parsed.mappature) {
    if (ids.has(m.id)) throw new Error(`Mappatura ripetuta: ${m.id}`);
    ids.add(m.id);
    const fields = KINDS[m.tipo].fields as Record<string, FieldSpec>;
    for (const f of [
      ...Object.keys(m.colonne),
      ...Object.keys(m.costanti),
      ...Object.keys(m.nessunValore),
      ...Object.keys(m.zeriDavanti),
      ...Object.keys(m.valori),
      ...m.saltaRigheSenza,
      ...m.dateExcel,
    ]) {
      if (!(f in fields))
        throw new Error(`Mappatura ${m.id}: il tipo ${m.tipo} non ha il campo ${f}`);
    }
    for (const f of m.dateExcel) {
      if (fields[f]!.type !== 'date')
        throw new Error(`Mappatura ${m.id}: il campo ${f} non è una data, non può essere di Excel`);
    }
    for (const [f, patterns] of Object.entries(m.nessunValore)) {
      if (fields[f]!.required)
        throw new Error(`Mappatura ${m.id}: il campo ${f} è obbligatorio, non può mancare`);
      for (const p of patterns) {
        try {
          new RegExp(p, 'u');
        } catch {
          throw new Error(`Mappatura ${m.id}: espressione non valida per ${f}: ${p}`);
        }
      }
    }
    if (m.origine === 'sync' && (!m.fonte || !m.chiave)) {
      throw new Error(`Mappatura ${m.id}: per un file di sync servono fonte e chiave`);
    }
  }
  return { version: parsed.versione, mappings: parsed.mappature };
}

/** Unisce due insiemi: le mappature del secondo sostituiscono quelle con lo stesso id. */
export function overrideMappings(base: MappingSet, extra: MappingSet): MappingSet {
  const byId = new Map(base.mappings.map((m) => [m.id, m]));
  for (const m of extra.mappings) byId.set(m.id, m);
  return { version: `${base.version}+${extra.version}`, mappings: [...byId.values()] };
}

function keyMatches(pattern: string, key: string): boolean {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${pattern.split('*').map(escape).join('.*')}$`).test(key);
}

/**
 * Le mappature di un file di sync: di solito una; più d'una quando il file ha i dati di più tipi in
 * fogli diversi (D318).
 */
export function mappingsForSyncFile(set: MappingSet, source: string, key: string): Mapping[] {
  return set.mappings.filter(
    (m) => m.origine === 'sync' && m.fonte === source && keyMatches(m.chiave!, key),
  );
}

/** La prima mappatura di un file di sync, se c'è: per i file con un solo foglio da leggere. */
export function mappingForSyncFile(
  set: MappingSet,
  source: string,
  key: string,
): Mapping | undefined {
  return mappingsForSyncFile(set, source, key)[0];
}

/** La giornata di una data di Excel (giorni dal 30/12/1899), dal 1/3/1900 in poi; se no null. */
export function excelSerialDate(text: string): string | null {
  if (!/^\d+$/.test(text)) return null;
  const serial = Number(text);
  // Prima del 1/3/1900 Excel conta anche il 29/2/1900, che non esiste: quei numeri non si leggono.
  if (serial < 61 || serial > 2958465) return null;
  return new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000).toISOString().slice(0, 10);
}

/** La mappatura delle trascrizioni di un tipo. */
export function mappingForTranscription(set: MappingSet, kind: string): Mapping | undefined {
  return set.mappings.find((m) => m.origine === 'trascrizione' && m.tipo === kind);
}

/** Campi obbligatori senza colonna né costante: finché ci sono, il file non si importa. */
export function missingFields(m: Mapping): string[] {
  const fields = KINDS[m.tipo].fields as Record<string, FieldSpec>;
  return Object.entries(fields)
    .filter(([f, spec]) => spec.required && !m.colonne[f] && m.costanti[f] === undefined)
    .map(([f]) => f);
}

/** Campi mappati con colonna ancora da completare (anche facoltativi). */
export function pendingColumns(m: Mapping): string[] {
  return Object.entries(m.colonne)
    .filter(([, header]) => header === null)
    .map(([f]) => f);
}

export interface RowProblem {
  /** Numero della riga nel file, da 1. */
  line: number;
  field: string;
  problem: string;
}

export interface Extraction {
  records: DataRecord[];
  problems: RowProblem[];
  /** Intestazioni attese che il file non ha. */
  missingColumns: string[];
  /** Riga dell'intestazione nel file, da 1. */
  headerLine: number | null;
  /** Per campo, quante celle valevano «nessun valore» secondo la mappatura. */
  noValue: Record<string, number>;
  /** Per campo, quante celle hanno ricevuto gli zeri davanti secondo la mappatura (D202). */
  padded: Record<string, number>;
  /** Per campo, quante date di Excel sono diventate giornate secondo la mappatura (D318). */
  excelDates: Record<string, number>;
  /** Righe saltate perché senza uno dei campi di `saltaRigheSenza` (D206). */
  skipped: number;
}

/** Quante righe guardare per trovare l'intestazione (titoli sopra la tabella). */
const HEADER_SEARCH_ROWS = 20;

/**
 * Le celle di un'intestazione che corrispondono a quella della mappatura: uguali, oppure, con «*»,
 * uguali in tutto il resto senza contare gli spazi (D311).
 */
export function matchingColumns(header: string, normalizedCells: readonly string[]): number[] {
  const wanted = normalizeHeader(header);
  const out: number[] = [];
  if (!wanted.includes('*')) {
    normalizedCells.forEach((c, i) => {
      if (c === wanted) out.push(i);
    });
    return out;
  }
  const squash = (s: string) => s.replace(/\s+/g, '');
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${squash(wanted).split('*').map(escape).join('.*')}$`, 'u');
  normalizedCells.forEach((c, i) => {
    if (re.test(squash(c))) out.push(i);
  });
  return out;
}

/** Estrae i record di un file già letto in righe, secondo la mappatura. */
export function extractRecords(m: Mapping, rows: string[][]): Extraction {
  const fields = KINDS[m.tipo].fields as Record<string, FieldSpec>;
  const wanted = Object.entries(m.colonne).filter((e): e is [string, string] => e[1] !== null);
  let best = { line: -1, found: new Map<string, number>(), ambiguous: new Set<string>() };
  for (let i = 0; i < Math.min(rows.length, HEADER_SEARCH_ROWS); i++) {
    const normalized = rows[i]!.map(normalizeHeader);
    const found = new Map<string, number>();
    const ambiguous = new Set<string>();
    for (const [field, header] of wanted) {
      const columns = matchingColumns(header, normalized);
      // Due colonne per la stessa intestazione: non si sceglie a caso (D311).
      if (columns.length > 1) ambiguous.add(field);
      else if (columns.length === 1) found.set(field, columns[0]!);
    }
    if (found.size > best.found.size) best = { line: i, found, ambiguous };
    if (found.size === wanted.length) break;
  }
  if (best.found.size < wanted.length) {
    return {
      records: [],
      problems: [],
      missingColumns: wanted
        .filter(([f]) => !best.found.has(f))
        .map(([f, h]) => (best.ambiguous.has(f) ? `${h} (più colonne la ripetono)` : h)),
      headerLine: best.line >= 0 ? best.line + 1 : null,
      noValue: {},
      padded: {},
      excelDates: {},
      skipped: 0,
    };
  }
  const excelDateFields = new Set(m.dateExcel);
  const empty = Object.fromEntries(
    Object.entries(m.nessunValore).map(([f, ps]) => [
      f,
      ps.map((p) => new RegExp(`^(?:${p})$`, 'u')),
    ]),
  );
  const noValue: Record<string, number> = {};
  const padded: Record<string, number> = {};
  const excelDates: Record<string, number> = {};
  const records: DataRecord[] = [];
  const problems: RowProblem[] = [];
  let skipped = 0;
  for (let i = best.line + 1; i < rows.length; i++) {
    const row = rows[i]!;
    if (!row.some((c) => c.trim() !== '')) continue;
    if (
      m.saltaRigheSenza.some((f) => {
        const idx = best.found.get(f);
        return idx === undefined || (row[idx] ?? '').trim() === '';
      })
    ) {
      skipped++;
      continue;
    }
    const record: DataRecord = {};
    let ok = true;
    for (const [field, spec] of Object.entries(fields)) {
      const idx = best.found.get(field);
      let raw = idx !== undefined ? (row[idx] ?? '') : (m.costanti[field] ?? '');
      if (empty[field]?.some((re) => re.test(raw.trim()))) {
        noValue[field] = (noValue[field] ?? 0) + 1;
        raw = '';
      }
      const translated = m.valori[field]?.[raw.trim()];
      if (translated !== undefined) raw = translated;
      const width = m.zeriDavanti[field];
      if (width && /^\d+$/.test(raw.trim()) && raw.trim().length < width) {
        raw = raw.trim().padStart(width, '0');
        padded[field] = (padded[field] ?? 0) + 1;
      }
      if (excelDateFields.has(field)) {
        const day = excelSerialDate(raw.trim());
        if (day) {
          raw = day;
          excelDates[field] = (excelDates[field] ?? 0) + 1;
        }
      }
      const converted = convertCell(spec, raw);
      if ('problem' in converted) {
        problems.push({ line: i + 1, field, problem: converted.problem });
        ok = false;
      } else record[field] = converted.value;
    }
    if (ok) records.push(record);
  }
  return {
    records,
    problems,
    missingColumns: [],
    headerLine: best.line + 1,
    noValue,
    padded,
    excelDates,
    skipped,
  };
}
