import { api, ApiError } from '../../lib/api';

/**
 * La nostra esportazione con i file degli allegati, oltre il tetto di un file da importare (D394,
 * punto 6; D398). Qui, nel browser, si tolgono dai dati i file di allegati, letture dei referti e
 * Profili: i dati vanno al servizio come un file solo, i file degli allegati delle voci dopo
 * l'importazione, uno per volta, e il servizio li confronta con l'impronta dell'elenco. Gli altri
 * file non si importano (docs/importazione.md).
 */
export interface ExportPieces {
  /** I dati, senza il contenuto dei file. */
  data: Blob;
  /** Il contenuto in base64 dei file degli allegati, per identificativo nell'esportazione. */
  files: Map<string, string>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Le sezioni dell'esportazione con il contenuto dei file (docs/esportazione.md). */
const FILE_SECTIONS = ['allegati', 'letture_referti', 'documenti_profilo'];

/** Se il file è la nostra esportazione, i dati e i file separati; altrimenti null. */
export async function exportPieces(file: Blob): Promise<ExportPieces | null> {
  // TextDecoder toglie il BOM, se c'è.
  const head = new TextDecoder().decode(await file.slice(0, 256).arrayBuffer());
  if (!/^\s*\{\s*"formato"\s*:\s*"mmg-esportazione"/.test(head)) return null;
  let doc: unknown;
  try {
    doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()));
  } catch {
    throw new Error('L’esportazione non si legge: controlla che il file sia completo.');
  }
  if (!isObject(doc)) return null;
  const files = new Map<string, string>();
  for (const section of FILE_SECTIONS) {
    const list = doc[section];
    if (!Array.isArray(list)) continue;
    for (const f of list) {
      if (!isObject(f) || typeof f.contenuto_base64 !== 'string') continue;
      if (section === 'allegati' && typeof f.id === 'string') files.set(f.id, f.contenuto_base64);
      f.contenuto_base64 = null;
    }
  }
  return { data: new Blob([JSON.stringify(doc)], { type: 'application/json' }), files };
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
  files: Map<string, string> | null,
  onProgress: (p: PiecesProgress) => void,
): Promise<PiecesProgress> {
  const state: PiecesProgress = { fatti: 0, totale: list.length, inCorso: true, errori: [] };
  const show = () => onProgress({ ...state, errori: [...state.errori] });
  show();
  for (const item of list) {
    try {
      const contenuto = files?.get(item.allegato);
      if (!contenuto) throw new ApiError(400, 'Il file non è nell’esportazione scelta.');
      await api(`/api/importazioni/${batchId}/allegati`, {
        method: 'POST',
        body: { allegato: item.allegato, contenuto },
      });
      state.fatti++;
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile');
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
