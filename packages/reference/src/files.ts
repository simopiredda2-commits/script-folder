import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { z } from 'zod';
import { readCsv } from './csv';
import { DATASET_KINDS, type DatasetKind } from './kinds';
import { readXlsx } from './xlsx';

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Righe di un file tabellare, secondo l'estensione. Per un XLSX, il foglio indicato o il primo
 * (D318); un CSV non ha fogli.
 */
export function readTable(bytes: Uint8Array, fileName: string, sheet?: string): string[][] {
  const ext = extname(fileName).toLowerCase();
  if (ext === '.csv' || ext === '.txt') {
    if (sheet) throw new Error(`un file ${ext} non ha fogli: «${sheet}» non si può leggere`);
    return readCsv(bytes).rows;
  }
  if (ext === '.xlsx') return readXlsx(bytes, sheet ? { sheet } : {}).rows;
  throw new Error(`formato non importabile: ${ext || 'senza estensione'}`);
}

// --------------------------------------------------------------------------- stato di sync

/**
 * Una voce di stato.json, come la scrive sync/banche_dati.py (elabora_file). I campi in alto
 * descrivono la versione in uso; «in_attesa» una versione nuova che aspetta la verifica a mano.
 */
const syncEntrySchema = z
  .object({
    fonte: z.string(),
    chiave: z.string(),
    url: z.string().optional(),
    nome_originale: z.string().optional(),
    sha256: z.string().optional(),
    byte: z.number().optional(),
    scaricato_il: z.string().optional(),
    /** Ultimo controllo riuscito alla fonte (anche se il file non era cambiato). */
    controllato_il: z.string().optional(),
    righe: z.number().nullable().optional(),
    colonne: z.number().nullable().optional(),
    intestazione: z.array(z.string()).nullable().optional(),
    corrente: z.string().optional(),
    in_attesa: z.record(z.string(), z.unknown()).optional(),
  })
  .loose();

const syncStateSchema = z.object({
  versione: z.number(),
  file: z.record(z.string(), syncEntrySchema),
});

export type SyncEntry = z.infer<typeof syncEntrySchema>;

/** Legge stato.json nella cartella dei dati di sync. */
export function readSyncState(dir: string): SyncEntry[] {
  const raw: unknown = JSON.parse(readFileSync(join(dir, 'stato.json'), 'utf-8'));
  return Object.values(syncStateSchema.parse(raw).file);
}

/** Esiti di un file nel rapporto di sync (Contesto.esito in sync/banche_dati.py). */
export const SYNC_OUTCOMES = [
  'invariato',
  'nuovo',
  'aggiornato',
  'da_verificare',
  'errore',
  'registrato',
] as const;

const syncReportSchema = z.object({
  versione: z.literal(1),
  banche_dati: z.string(),
  /** Identificativo del giro: distingue il rapporto di questo giro da quello del precedente. */
  giro: z.string(),
  iniziato_il: z.string(),
  finito_il: z.string(),
  /** Le fonti elaborate in quel giro (tutte, o quelle di --solo). */
  fonti: z.array(z.string()),
  righe: z.array(
    z.object({
      fonte: z.string(),
      nome: z.string(),
      esito: z.enum(SYNC_OUTCOMES),
      note: z.array(z.string()),
      righe: z.number().nullable(),
    }),
  ),
});

export type SyncReport = z.infer<typeof syncReportSchema>;

/** Legge ultimo-rapporto.json, il rapporto dell'ultimo giro di sync; null se non c'è. */
export function readSyncReport(dir: string): SyncReport | null {
  let text: string;
  try {
    text = readFileSync(join(dir, 'ultimo-rapporto.json'), 'utf-8');
  } catch {
    return null;
  }
  return syncReportSchema.parse(JSON.parse(text));
}

// --------------------------------------------------------------------------- trascrizioni

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * Scheda di una trascrizione: chi ha copiato i dati da un PDF, chi li ha controllati, da quale
 * file (con la sua impronta) e da quando valgono. I PDF non si estraggono da soli (A8).
 */
const transcriptionSchema = z
  .object({
    tipo: z.enum(DATASET_KINDS as [DatasetKind, ...DatasetKind[]]),
    /** Versioni successive della stessa tabella (per esempio due determine sul catalogo). */
    serie: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .optional(),
    /** File d'origine scaricato da sync; tutti e tre, oppure nessuno (atto non scaricabile). */
    fonte: z.string().nullable(),
    chiave: z.string().nullable(),
    sha256_origine: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable(),
    /**
     * Gli altri file d'origine, quando la trascrizione ne unisce più d'uno (per esempio l'allegato 4
     * e l'allegato 4D del DPCM LEA): ognuno con la sua impronta, controllata come la prima (D327).
     */
    altre_origini: z
      .array(
        z
          .object({
            fonte: z.string().min(1),
            chiave: z.string().min(1),
            sha256_origine: z.string().regex(/^[0-9a-f]{64}$/),
          })
          .strict(),
      )
      .min(1)
      .optional(),
    atto: z.string().min(1),
    in_vigore_dal: isoDate,
    trascritto_da: z.string().min(1),
    trascritto_il: isoDate,
    /**
     * Chi ha controllato la trascrizione. Null finché nessuno l'ha controllata: la scheda resta
     * «da controllare» e non entra in uso (A8, D159).
     */
    controllato_da: z.string().min(1).nullable(),
    /**
     * Il CSV elenca solo le voci che l'atto aggiunge e toglie, con la colonna «operazione»: la
     * versione intera si ricostruisce dalla versione della serie in vigore il giorno prima (D157).
     */
    solo_modifiche: z.boolean().default(false),
    /**
     * Dove vale l'atto, se non in tutta Italia: la regione dello studio, l'ASL del medico titolare
     * dell'archivio (per esempio un accordo integrativo regionale o un accordo aziendale, D232).
     * Si confrontano senza maiuscole, spazi e segni.
     */
    ambito: z
      .object({ regione: z.string().min(1).optional(), asl: z.string().min(1).optional() })
      .strict()
      .refine((a) => a.regione !== undefined || a.asl !== undefined, {
        message: 'un ambito dice la regione, l’ASL o tutte e due',
      })
      .optional(),
    nota: z.string().optional(),
  })
  .refine((t) => !t.solo_modifiche || t.serie !== undefined, {
    message: 'una trascrizione con solo_modifiche deve dire la serie che modifica',
  })
  .refine(
    (t) =>
      [t.fonte, t.chiave, t.sha256_origine].every((x) => x === null) ||
      [t.fonte, t.chiave, t.sha256_origine].every((x) => x !== null),
    { message: 'fonte, chiave e sha256_origine vanno indicati tutti e tre, oppure nessuno' },
  )
  .refine((t) => t.altre_origini === undefined || t.fonte !== null, {
    message: 'altre_origini vale solo con il primo file d’origine (fonte, chiave e sha256_origine)',
  });

/** I file d'origine di una trascrizione scaricati da sync: il primo, poi gli altri (D327). */
export function originsOf(t: Transcription): { fonte: string; chiave: string; sha256: string }[] {
  if (t.fonte === null || t.chiave === null || t.sha256_origine === null) return [];
  return [
    { fonte: t.fonte, chiave: t.chiave, sha256: t.sha256_origine },
    ...(t.altre_origini ?? []).map((o) => ({
      fonte: o.fonte,
      chiave: o.chiave,
      sha256: o.sha256_origine,
    })),
  ];
}

export type Transcription = z.infer<typeof transcriptionSchema>;

/** Dove vale una versione: la regione, l'ASL, o tutte e due null per tutta Italia (D232). */
export interface DatasetScope {
  region: string | null;
  asl: string | null;
}

/** Senza maiuscole, spazi e segni: «ASL TO3», «Asl To 3» e «ASL-TO3» sono la stessa ASL. */
export const scopeKey = (v: string | null | undefined) =>
  (v ?? '')
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toUpperCase();

/** Lo stesso ambito: stessa regione e stessa ASL, confrontate come dice scopeKey. */
export const sameScope = (a: DatasetScope, b: DatasetScope) =>
  scopeKey(a.region) === scopeKey(b.region) && scopeKey(a.asl) === scopeKey(b.asl);

/** L'ambito a parole, per i rapporti d'importazione. */
export const scopeText = (s: DatasetScope) =>
  s.region || s.asl
    ? [s.region && `regione ${s.region}`, s.asl && `ASL ${s.asl}`].filter(Boolean).join(', ')
    : 'tutta Italia';

export interface TranscriptionFile {
  /** Percorso della scheda JSON, relativo alla cartella delle trascrizioni. */
  path: string;
  sheet: Transcription;
  csvPath: string;
}

/**
 * Nome dell'elenco dei documenti letti e senza dati per il programma, in una cartella delle
 * trascrizioni: non è una scheda e non ha un CSV accanto (D327).
 */
export const READ_WITHOUT_DATA_FILE = 'letti-senza-dati.json';

/**
 * Un PDF scaricato da sync che una persona ha letto e che non ha dati per il programma (per esempio
 * l'allegato del DPCM LEA sull'assistenza termale): con l'impronta della versione letta, perché una
 * versione nuova va riletta (D327).
 */
const readWithoutDataSchema = z
  .object({
    documenti: z
      .array(
        z
          .object({
            fonte: z.string().min(1),
            chiave: z.string().min(1),
            sha256_origine: z.string().regex(/^[0-9a-f]{64}$/),
            /** Che documento è, a parole. */
            documento: z.string().min(1),
            /** Perché il programma non ne usa i dati. */
            motivo: z.string().min(1),
            letto_da: z.string().min(1),
            letto_il: isoDate,
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
  .refine(
    (l) => new Set(l.documenti.map((d) => `${d.fonte}/${d.chiave}`)).size === l.documenti.length,
    { message: 'lo stesso documento (fonte e chiave) è nell’elenco più di una volta' },
  );

export type ReadWithoutData = z.infer<typeof readWithoutDataSchema>['documenti'][number];

/**
 * Il problema di una scheda come si legge nel rapporto: il campo e il motivo, o solo il motivo
 * quando riguarda la scheda intera (per esempio due campi che vanno insieme).
 */
function problemOf(error: z.ZodError): string {
  return error.issues
    .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
    .join('; ');
}

/** Gli elenchi dei documenti letti e senza dati, nella cartella e nelle sottocartelle (D327). */
export function findReadWithoutData(dir: string): {
  found: (ReadWithoutData & { path: string })[];
  invalid: { path: string; problem: string }[];
} {
  const found: (ReadWithoutData & { path: string })[] = [];
  const invalid: { path: string; problem: string }[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name === READ_WITHOUT_DATA_FILE) {
        const rel = relative(dir, p);
        let raw: unknown;
        try {
          raw = JSON.parse(readFileSync(p, 'utf-8'));
        } catch {
          invalid.push({ path: rel, problem: 'non è un JSON valido' });
          continue;
        }
        const parsed = readWithoutDataSchema.safeParse(raw);
        if (parsed.success) found.push(...parsed.data.documenti.map((x) => ({ ...x, path: rel })));
        else
          invalid.push({
            path: rel,
            problem: problemOf(parsed.error),
          });
      }
    }
  };
  walk(dir);
  return { found, invalid };
}

/** Trova le schede (.json) con il loro CSV accanto, nella cartella e nelle sottocartelle. */
export function findTranscriptions(dir: string): {
  found: TranscriptionFile[];
  invalid: { path: string; problem: string }[];
} {
  const found: TranscriptionFile[] = [];
  const invalid: { path: string; problem: string }[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.json') && name !== READ_WITHOUT_DATA_FILE) {
        const rel = relative(dir, p);
        const csvPath = p.slice(0, -'.json'.length) + '.csv';
        try {
          statSync(csvPath);
        } catch {
          invalid.push({ path: rel, problem: 'manca il CSV con lo stesso nome' });
          continue;
        }
        const parsed = transcriptionSchema.safeParse(JSON.parse(readFileSync(p, 'utf-8')));
        if (parsed.success) found.push({ path: rel, sheet: parsed.data, csvPath });
        else
          invalid.push({
            path: rel,
            problem: problemOf(parsed.error),
          });
      }
    }
  };
  walk(dir);
  return { found, invalid };
}
