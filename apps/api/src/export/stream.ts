import { createHash, type Hash } from 'node:crypto';
import type { Database } from '../db/client';
import { CSV_README, CSV_SEPARATOR, INDEX_COLUMNS, toCsv } from './csv';
import {
  exportFileContent,
  FILE_SECTIONS,
  type ExportDocument,
  type ExportedFile,
  type FileSectionName,
} from './export';
import { ZipWriter } from './zip-stream';

/**
 * L'esportazione scritta a pezzi (D441). Il documento arriva da buildExport senza il contenuto
 * dei file; qui il contenuto si legge un file per volta, mentre si scrive. Così il servizio non
 * tiene mai in memoria tutti gli allegati, né un testo solo con tutto l'archivio: un testo di
 * JavaScript non supera circa 512 MB, e l'esportazione con i file di un archivio vero sì.
 *
 * Il JSON ha gli stessi byte di JSON.stringify del documento con il contenuto (la prova lo
 * confronta): le impronte delle sezioni dei file si calcolano mentre si scrive, e stanno in fondo.
 * Lo ZIP ha i CSV, esportazione.json (gli stessi dati, senza il contenuto dei file) e i file.
 */

type Row = Record<string, unknown>;

const encoder = new TextEncoder();

/** Pezzi di circa 1 MiB verso la rete. */
const CHUNK_CHARS = 1 << 20;

const isFileSection = (key: string): key is FileSectionName => key in FILE_SECTIONS;

const base64 = (bytes: Uint8Array) =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');

/** Un elenco in JSON, elemento per elemento, come lo scrive JSON.stringify. */
function* jsonList(items: readonly unknown[]): Generator<string> {
  yield '[';
  for (let i = 0; i < items.length; i++)
    yield i ? `,${JSON.stringify(items[i])}` : JSON.stringify(items[i]);
  yield ']';
}

/** Un elenco di file, con il contenuto letto uno per volta se `load`; l'impronta in `hash`. */
async function* fileList(
  db: Database,
  section: FileSectionName,
  items: readonly { id: string; contenuto_base64: string | null }[],
  load: boolean,
  hash: Hash,
): AsyncGenerator<string> {
  hash.update('[');
  yield '[';
  for (let i = 0; i < items.length; i++) {
    const f = items[i]!;
    let item: unknown = f;
    if (load) {
      const content = await exportFileContent(db, section, f.id);
      item = { ...f, contenuto_base64: content ? base64(content) : null };
    }
    const text = i ? `,${JSON.stringify(item)}` : JSON.stringify(item);
    hash.update(text);
    yield text;
  }
  hash.update(']');
  yield ']';
}

/**
 * Il documento in JSON, a pezzi di testo. Con `contents` i file hanno il contenuto in base64 (il
 * JSON da scaricare); senza, il contenuto resta vuoto (esportazione.json dello ZIP).
 */
export async function* exportJsonText(
  db: Database,
  doc: ExportDocument,
  contents: boolean,
): AsyncGenerator<string> {
  const impronte: Record<string, string> = { ...doc.impronte };
  let first = true;
  yield '{';
  for (const [key, value] of Object.entries(doc) as [string, unknown][]) {
    if (value === undefined) continue;
    yield `${first ? '' : ','}${JSON.stringify(key)}:`;
    first = false;
    if (key === 'impronte') yield JSON.stringify(impronte);
    else if (key === 'tabelle') {
      let firstTable = true;
      yield '{';
      for (const [name, rows] of Object.entries(doc.tabelle)) {
        yield `${firstTable ? '' : ','}${JSON.stringify(name)}:`;
        firstTable = false;
        yield* jsonList(rows);
      }
      yield '}';
    } else if (key === 'storico_modifiche' || key === 'registro_accessi')
      yield* jsonList(value as unknown[]);
    else if (isFileSection(key)) {
      // I PDF del Profilo ci sono sempre; gli altri file solo «con i file» (D380).
      const load = contents && (key === 'documenti_profilo' || doc.allegati_con_i_file);
      const hash = createHash('sha256');
      yield* fileList(db, key, doc[key], load, hash);
      const digest = hash.digest('hex');
      if (key in impronte) impronte[key] = digest;
    } else yield JSON.stringify(value);
  }
  yield '}';
}

/** I pezzi di testo in pezzi di byte di circa 1 MiB. */
async function* utf8(text: AsyncIterable<string>): AsyncGenerator<Uint8Array> {
  let parts: string[] = [];
  let size = 0;
  for await (const piece of text) {
    parts.push(piece);
    size += piece.length;
    if (size >= CHUNK_CHARS) {
      yield encoder.encode(parts.join(''));
      parts = [];
      size = 0;
    }
  }
  if (parts.length) yield encoder.encode(parts.join(''));
}

/** L'esportazione in JSON, con il contenuto dei file, a pezzi di byte. */
export function exportJsonBytes(db: Database, doc: ExportDocument): AsyncGenerator<Uint8Array> {
  return utf8(exportJsonText(db, doc, true));
}

export interface ZipExportOptions {
  /** Le estensioni ZIP64 anche quando non servono: solo per le prove. */
  zip64?: boolean;
}

/** L'esportazione in ZIP: CSV, esportazione.json e i file, una voce per volta. */
export async function* exportZipBytes(
  db: Database,
  doc: ExportDocument,
  options: ZipExportOptions = {},
): AsyncGenerator<Uint8Array> {
  const zip = new ZipWriter(new Date(doc.generato_il), options.zip64);
  const manifest: { file: string; righe: number; sha256: string }[] = [];
  function* add(name: string, data: Uint8Array | Uint8Array[], compress: boolean, righe = 0) {
    const hash = createHash('sha256');
    for (const piece of Array.isArray(data) ? data : [data]) hash.update(piece);
    manifest.push({ file: name, righe, sha256: hash.digest('hex') });
    yield* zip.entry({ name, data, compress });
  }
  const csv = (columns: string[], rows: Row[]) => encoder.encode(toCsv(columns, rows));

  const sections: [string, Row[]][] = [
    ...Object.entries(doc.tabelle),
    ['storico_modifiche', doc.storico_modifiche],
    ['registro_accessi', doc.registro_accessi],
  ];
  for (const [name, rows] of sections) {
    const columns = doc.colonne[name] ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
    yield* add(`${name}.csv`, csv(columns, rows), true, rows.length);
  }

  // Gli stessi dati in JSON, senza il contenuto dei file: li rilegge l'importazione (D441).
  const json: Uint8Array[] = [];
  for await (const piece of utf8(exportJsonText(db, doc, false))) json.push(piece);
  yield* add('esportazione.json', json, false);

  // I file di una sezione nella sua cartella, così come sono arrivati, e il suo indice; senza i
  // file (D380) l'indice resta, con la colonna «file» vuota.
  async function* files(section: FileSectionName, dir: string, list: ExportedFile[]) {
    const index: Row[] = [];
    for (const f of list) {
      const row: Row = {
        id: f.id,
        nome: f.nome,
        tipo: f.tipo,
        dimensione: f.dimensione,
        sha256: f.sha256,
      };
      const content = doc.allegati_con_i_file ? await exportFileContent(db, section, f.id) : null;
      if (content) {
        row.file = `${dir}/${f.id}-${f.nome.replace(/[^\p{L}\p{N}._-]+/gu, '_')}`;
        yield* add(row.file as string, content, false);
      }
      index.push(row);
    }
    yield* add(`${dir}.csv`, csv(INDEX_COLUMNS, index), true, index.length);
  }

  yield* files('allegati', 'allegati', doc.allegati);
  // I PDF del Profilo Sanitario Sintetico (con il CDA dentro e firmati), sempre.
  const pssIndex: Row[] = [];
  for (const d of doc.documenti_profilo) {
    const content = await exportFileContent(db, 'documenti_profilo', d.id);
    const file = `profilo-sanitario/${d.documento}-${d.tipo === 'signed_pdf' ? 'firmato' : 'da-firmare'}.pdf`;
    if (content) yield* add(file, content, false);
    pssIndex.push({
      id: d.id,
      documento: d.documento,
      tipo: d.tipo,
      sha256: d.sha256,
      file: content ? file : null,
    });
  }
  yield* add(
    'profilo-sanitario.csv',
    csv(['id', 'documento', 'tipo', 'sha256', 'file'], pssIndex),
    true,
    pssIndex.length,
  );
  yield* files('letture_referti', 'letture-referti', doc.letture_referti);
  yield* files('scansioni_telefono', 'scansioni-telefono', doc.scansioni_telefono);
  yield* files('scansioni_scanner', 'scansioni-scanner', doc.scansioni_scanner);

  yield* zip.entry({ name: 'LEGGIMI.txt', data: encoder.encode(CSV_README), compress: true });
  const about = {
    formato: `${doc.formato}-csv`,
    versione: doc.versione,
    generato_il: doc.generato_il,
    studio: doc.studio,
    archivio: doc.archivio,
    medico: doc.medico,
    // Con i file degli allegati e delle letture dei referti, o solo l'elenco (D380).
    allegati_con_i_file: doc.allegati_con_i_file,
    separatore: CSV_SEPARATOR,
    file: manifest,
  };
  yield* zip.entry({
    name: 'manifest.json',
    data: encoder.encode(`${JSON.stringify(about, null, 2)}\n`),
    compress: true,
  });
  yield* zip.end();
}
