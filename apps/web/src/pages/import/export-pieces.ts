import { api, ApiError } from '../../lib/api';
import { fileBase64 } from '../../lib/report-reading';
import { storedEntry, zipEntries, ZipUnreadable, type ZipItem } from './zip-entries';

/**
 * La nostra esportazione con i file degli allegati, oltre il tetto di un file da importare (D394,
 * punto 6; D398), o in ZIP, di qualsiasi dimensione (D441). Qui, nel browser, si separano i dati
 * dai file: i dati vanno al servizio come un file solo, senza il contenuto dei file, senza lo
 * storico e senza il registro degli accessi dello studio d'origine, che l'importazione non
 * legge; i file degli allegati delle voci vanno dopo l'importazione, uno per volta, e il servizio
 * li confronta con l'impronta dell'elenco. Gli altri file non si importano
 * (docs/importazione.md).
 */
export interface ExportPieces {
  /** I dati, senza il contenuto dei file. */
  data: Blob;
  /** Il contenuto in base64 di un file degli allegati, per identificativo nell'esportazione. */
  files: PieceFiles;
}

/** Il contenuto in base64 di un allegato dell'esportazione; null se non c'è. */
export type PieceFiles = (id: string) => Promise<string | null>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Le sezioni dell'esportazione con il contenuto dei file (docs/esportazione.md). */
const FILE_SECTIONS = ['allegati', 'letture_referti', 'documenti_profilo'];

/**
 * Un testo di JavaScript arriva a circa 512 MB: un JSON più grande non si legge nel browser.
 * Il tetto resta sotto, con margine; oltre, serve l'esportazione in ZIP.
 */
export const JSON_READABLE_BYTES = 400 * 1024 * 1024;

const isExport = (doc: unknown): doc is Record<string, unknown> =>
  isObject(doc) && doc.formato === 'mmg-esportazione';

/**
 * Toglie dal documento ciò che non va al servizio: il contenuto dei file (gli allegati restano
 * nella mappa) e lo storico e il registro dello studio d'origine, che restano nel file scelto.
 */
function lean(doc: Record<string, unknown>, keep?: Map<string, string>): Blob {
  for (const section of FILE_SECTIONS) {
    const list = doc[section];
    if (!Array.isArray(list)) continue;
    for (const f of list) {
      if (!isObject(f)) continue;
      if (keep && section === 'allegati' && typeof f.id === 'string') {
        if (typeof f.contenuto_base64 === 'string') keep.set(f.id, f.contenuto_base64);
      }
      f.contenuto_base64 = null;
    }
  }
  if (Array.isArray(doc.storico_modifiche)) doc.storico_modifiche = [];
  if (Array.isArray(doc.registro_accessi)) doc.registro_accessi = [];
  return new Blob([JSON.stringify(doc)], { type: 'application/json' });
}

/** Se il file è la nostra esportazione in JSON, i dati e i file separati; altrimenti null. */
export async function exportPieces(file: Blob): Promise<ExportPieces | null> {
  // TextDecoder toglie il BOM, se c'è.
  const head = new TextDecoder().decode(await file.slice(0, 256).arrayBuffer());
  if (!/^\s*\{\s*"formato"\s*:\s*"mmg-esportazione"/.test(head)) return null;
  if (file.size > JSON_READABLE_BYTES)
    throw new Error(
      'Un’esportazione in JSON così grande non si legge nel browser: nel programma d’origine scarica l’esportazione in ZIP, che si importa a pezzi.',
    );
  let doc: unknown;
  try {
    doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()));
  } catch {
    throw new Error('L’esportazione non si legge: controlla che il file sia completo.');
  }
  if (!isExport(doc)) return null;
  const files = new Map<string, string>();
  const data = lean(doc, files);
  return { data, files: (id) => Promise.resolve(files.get(id) ?? null) };
}

/** I file degli allegati nello ZIP, per identificativo: `allegati/<id>-<nome>`. */
function attachmentItems(items: Map<string, ZipItem>): Map<string, ZipItem> {
  const byId = new Map<string, ZipItem>();
  for (const [name, item] of items) {
    const found = /^allegati\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/.exec(
      name,
    );
    if (found) byId.set(found[1]!, item);
  }
  return byId;
}

/**
 * Se il file è la nostra esportazione in ZIP (D441), i dati da esportazione.json e i file degli
 * allegati dalla loro cartella, letti un pezzo per volta dal file scelto; altrimenti null.
 */
export async function zipExportPieces(file: Blob): Promise<ExportPieces | null> {
  const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (magic[0] !== 0x50 || magic[1] !== 0x4b || magic[2] !== 3 || magic[3] !== 4) return null;
  let items: Map<string, ZipItem> | null;
  try {
    items = await zipEntries(file);
  } catch (e) {
    // Uno ZIP che non si legge qui lo legge (o lo rifiuta) il servizio, come prima.
    if (e instanceof ZipUnreadable) return null;
    throw e;
  }
  if (!items) return null;
  const json = items.get('esportazione.json');
  if (!json) {
    if (items.has('manifest.json') && items.has('allegati.csv') && items.has('LEGGIMI.txt'))
      throw new Error(
        'È un’esportazione in ZIP di una versione precedente, senza i dati in JSON: nel programma d’origine scarica di nuovo l’esportazione.',
      );
    return null;
  }
  if (json.size > JSON_READABLE_BYTES)
    throw new Error(
      'I dati dell’esportazione sono troppo grandi per il browser: un archivio così grande non si importa da questa pagina.',
    );
  let doc: unknown;
  try {
    const bytes = await (await storedEntry(file, json)).arrayBuffer();
    doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error(
      'I dati dell’esportazione in ZIP non si leggono: controlla che il file sia completo.',
    );
  }
  if (!isExport(doc)) return null;
  const attachments = attachmentItems(items);
  return {
    data: lean(doc),
    files: async (id) => {
      const item = attachments.get(id);
      return item ? fileBase64(await storedEntry(file, item)) : null;
    },
  };
}

/** I file degli allegati mandati dopo i dati, uno per volta (D398). */
export interface PiecesProgress {
  fatti: number;
  totale: number;
  inCorso: boolean;
  errori: { nome: string; errore: string }[];
}

/**
 * I file degli allegati dopo i dati (D398): uno per richiesta, dal file scelto; un file che non
 * entra non ferma gli altri. Se l'elenco del servizio non c'è più (409), ci si ferma.
 */
export async function sendPieces(
  batchId: string,
  list: { allegato: string; nome: string }[],
  files: PieceFiles | null,
  onProgress: (p: PiecesProgress) => void,
): Promise<PiecesProgress> {
  const state: PiecesProgress = { fatti: 0, totale: list.length, inCorso: true, errori: [] };
  const show = () => onProgress({ ...state, errori: [...state.errori] });
  show();
  for (const item of list) {
    try {
      const contenuto = files ? await files(item.allegato) : null;
      if (!contenuto) throw new ApiError(400, 'Il file non è nell’esportazione scelta.');
      await api(`/api/importazioni/${batchId}/allegati`, {
        method: 'POST',
        body: { allegato: item.allegato, contenuto },
      });
      state.fatti++;
    } catch (e) {
      const err =
        e instanceof ApiError
          ? e
          : e instanceof ZipUnreadable
            ? new ApiError(400, e.message)
            : new ApiError(0, 'Servizio non raggiungibile');
      state.errori.push({ nome: item.nome, errore: err.message });
      if (err.status === 409) break;
    } finally {
      show();
    }
  }
  state.inCorso = false;
  show();
  return state;
}
