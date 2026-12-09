import { sniffAttachmentType } from '@mmg/domain';
import { z } from 'zod';
import { HttpError } from '../http/errors';
import { MAX_FILE_BYTES } from '../import/limits';
import { readImportFile } from '../import/read';
import { FileRejected } from '../import/table';

/**
 * Il file che esporta il glucometro (D424), come arriva dal browser: il nome e il contenuto in
 * base64, al più quanto un file dell'importazione.
 */
export const glucoseFileBody = z
  .object({
    nome: z.string().trim().min(1).max(200),
    contenuto: z
      .string()
      .max(Math.ceil((MAX_FILE_BYTES * 4) / 3) + 4)
      .regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Il file non è in base64'),
  })
  .strict();

/** Corpo massimo della richiesta: il file in base64 e il resto. */
export const GLUCOSE_FILE_BODY_LIMIT = Math.ceil((MAX_FILE_BYTES * 4) / 3) + 64 * 1024;

const ONLY_TABLES =
  'Il file del glucometro si legge in CSV o in XLSX: dal programma del glucometro si esportano i valori in uno di questi formati.';

/** Un foglio del file: le righe con almeno una cella, come testi, e il loro numero nel file. */
export interface GlucoseFileSheet {
  nome: string;
  righe: string[][];
  numeri: number[];
}

/**
 * Le tabelle del file del glucometro: CSV o XLSX, letti dal lettore dell'importazione, con l'ora
 * nelle celle che hanno data e ora. Qui non si scrive niente: le colonne le sceglie il medico nella
 * pagina, e i valori entrano con la voce delle glicemie, con i suoi controlli.
 */
export function readGlucoseFile(body: z.infer<typeof glucoseFileBody>): {
  fogli: GlucoseFileSheet[];
  note: string[];
} {
  if (body.contenuto.length % 4 !== 0) throw new HttpError(400, 'Il file non è in base64');
  const bytes = Buffer.from(body.contenuto, 'base64');
  // Un PDF, un'immagine, un JSON o un XML: il messaggio del glucometro, non quello
  // dell'importazione, che parla delle sue strade.
  const head = bytes.subarray(0, 64).toString('utf8').trim();
  if (bytes.length > 0 && (sniffAttachmentType(bytes) || /^[{[<]/.test(head)))
    throw new HttpError(400, ONLY_TABLES);
  let file;
  try {
    file = readImportFile(bytes, { times: true });
  } catch (e) {
    if (e instanceof FileRejected) throw new HttpError(e.statusCode, e.message);
    throw e;
  }
  if (file.format !== 'csv' && file.format !== 'xlsx') throw new HttpError(400, ONLY_TABLES);
  const fogli = file.tables
    .map((t) => ({
      nome: t.name,
      righe: t.records.map((r) => r.cells),
      numeri: t.records.map((r) => r.line),
    }))
    .filter((f) => f.righe.length > 0);
  if (!fogli.length) throw new HttpError(400, 'Il file non ha righe da leggere');
  return { fogli, note: file.notes };
}
