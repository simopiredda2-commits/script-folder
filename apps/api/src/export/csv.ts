import { createHash } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import type { ExportDocument } from './export';

/**
 * Esportazione in CSV, chiesta da Simone alla prima fermata (D32): un archivio ZIP con un file
 * per tabella, apribile in un foglio di calcolo. Separatore «;» e UTF-8 con BOM, come si
 * aspetta un foglio di calcolo in italiano; virgolette secondo la RFC 4180.
 */
export const CSV_SEPARATOR = ';';
const BOM = '﻿';

type Row = Record<string, unknown>;

/**
 * Testi che un foglio di calcolo prenderebbe per una formula (OWASP, «CSV injection»): ora nella
 * cartella entrano anche testi da file di altri programmi. Nel CSV ricevono un apostrofo davanti;
 * nel JSON restano come sono (D172).
 */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (value instanceof Date) text = value.toISOString();
  else if (typeof value === 'string') text = FORMULA_START.test(value) ? `'${value}` : value;
  else if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    text = String(value);
  } else text = JSON.stringify(value);
  return /[";\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(columns: string[], rows: Row[]): string {
  const lines = [columns.map(cell).join(CSV_SEPARATOR)];
  for (const r of rows) lines.push(columns.map((c) => cell(r[c])).join(CSV_SEPARATOR));
  return `${BOM}${lines.join('\r\n')}\r\n`;
}

const README = `Esportazione completa dei dati dell'archivio, in CSV.

Un file per tabella, con la prima riga di intestazione (nomi delle colonne del database).
Separatore: punto e virgola. Codifica: UTF-8 con BOM. Righe terminate da CRLF.
Valori con punto e virgola, virgolette o a capo tra virgolette doppie (RFC 4180).
Cella vuota = nessun valore. Valori composti (per esempio i dettagli del registro) in JSON.
Un testo che comincia con = + - @ ha un apostrofo davanti, perché il foglio di calcolo non lo
prenda per una formula; nell'esportazione in JSON il testo è com'è.
Date come AAAA-MM-GG; istanti come li scrive il database, in UTC.

allegati.csv elenca i documenti allegati alle voci (referti, terapie, farmaci, visite ed
esami), anche quelli tolti (tabella attachment); i file sono nella cartella allegati/, così
come sono arrivati (PDF o immagini), con la dimensione e l'impronta SHA-256 di ciascuno.

Se l'esportazione è stata fatta «Senza i file: solo l'elenco» (manifest.json,
allegati_con_i_file: false), le cartelle allegati/, letture-referti/, scansioni-telefono/ e
scansioni-scanner/ non ci sono: gli indici
restano, con la colonna file vuota, e l'impronta dice quale file manca.

profilo-sanitario.csv elenca i PDF del Profilo Sanitario Sintetico (con il documento CDA2
dentro, da firmare e firmati); i file sono nella cartella profilo-sanitario/.

letture-referti.csv elenca i file delle letture dei referti preparate per il medico, in attesa
o scartate (tabella lab_reading); i file sono nella cartella letture-referti/. Dopo la
conferma il file è un allegato del referto, nella cartella allegati/.

scansioni-telefono.csv elenca i PDF arrivati dal telefono e non ancora confermati né scartati
(tabella phone_scan); i file sono nella cartella scansioni-telefono/. Dopo la conferma il file
è un allegato della voce, nella cartella allegati/.

scansioni-scanner.csv elenca i PDF arrivati dallo scanner di un PC dello studio e non ancora
confermati né scartati (tabella scanner_scan); i file sono nella cartella scansioni-scanner/.
Dopo la conferma il file è un allegato della voce, nella cartella allegati/.

manifest.json elenca i file con il numero di righe e l'impronta SHA-256 di ciascuno.
Il significato delle tabelle e delle colonne è in docs/modello-dati.md e docs/esportazione.md.
`;

const INDEX_COLUMNS = ['id', 'nome', 'tipo', 'dimensione', 'sha256', 'file'];

/** I file di una sezione nella sua cartella, e il suo indice; senza il contenuto, solo l'indice. */
function fileIndex(
  list: ExportDocument['allegati'],
  dir: string,
  files: Record<string, Uint8Array>,
  manifest: { file: string; righe: number; sha256: string }[],
): Row[] {
  return list.map((a) => {
    if (a.contenuto_base64 === null)
      return { id: a.id, nome: a.nome, tipo: a.tipo, dimensione: a.dimensione, sha256: a.sha256 };
    const bytes = Buffer.from(a.contenuto_base64, 'base64');
    const file = `${dir}/${a.id}-${a.nome.replace(/[^\p{L}\p{N}._-]+/gu, '_')}`;
    files[file] = new Uint8Array(bytes);
    manifest.push({ file, righe: 0, sha256: createHash('sha256').update(bytes).digest('hex') });
    return {
      id: a.id,
      nome: a.nome,
      tipo: a.tipo,
      dimensione: a.dimensione,
      sha256: a.sha256,
      file,
    };
  });
}

/** Archivio ZIP con i CSV di tutte le sezioni dell'esportazione. */
export function buildCsvZip(doc: ExportDocument): Uint8Array {
  const sections: [string, Row[]][] = [
    ...Object.entries(doc.tabelle),
    ['storico_modifiche', doc.storico_modifiche],
    ['registro_accessi', doc.registro_accessi],
  ];
  const files: Record<string, Uint8Array> = {};
  const manifest: { file: string; righe: number; sha256: string }[] = [];
  for (const [name, rows] of sections) {
    const columns = doc.colonne[name] ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const bytes = strToU8(toCsv(columns, rows));
    const file = `${name}.csv`;
    files[file] = bytes;
    manifest.push({
      file,
      righe: rows.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  // I file degli allegati, così come sono arrivati; un indice in allegati.csv. Senza i file (D380)
  // l'indice resta, con la colonna «file» vuota.
  const index = fileIndex(doc.allegati, 'allegati', files, manifest);
  const indexBytes = strToU8(toCsv(INDEX_COLUMNS, index));
  files['allegati.csv'] = indexBytes;
  manifest.push({
    file: 'allegati.csv',
    righe: index.length,
    sha256: createHash('sha256').update(indexBytes).digest('hex'),
  });
  // I PDF del Profilo Sanitario Sintetico (con il CDA dentro e firmati); indice in un CSV.
  const pssIndex: Row[] = [];
  for (const d of doc.documenti_profilo) {
    const bytes = Buffer.from(d.contenuto_base64, 'base64');
    const file = `profilo-sanitario/${d.documento}-${d.tipo === 'signed_pdf' ? 'firmato' : 'da-firmare'}.pdf`;
    files[file] = new Uint8Array(bytes);
    pssIndex.push({ id: d.id, documento: d.documento, tipo: d.tipo, sha256: d.sha256, file });
    manifest.push({ file, righe: 0, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  const pssIndexBytes = strToU8(toCsv(['id', 'documento', 'tipo', 'sha256', 'file'], pssIndex));
  files['profilo-sanitario.csv'] = pssIndexBytes;
  manifest.push({
    file: 'profilo-sanitario.csv',
    righe: pssIndex.length,
    sha256: createHash('sha256').update(pssIndexBytes).digest('hex'),
  });
  // I file delle letture dei referti in attesa o scartate (D371); indice in un CSV.
  const readingIndex = fileIndex(doc.letture_referti, 'letture-referti', files, manifest);
  const readingIndexBytes = strToU8(toCsv(INDEX_COLUMNS, readingIndex));
  files['letture-referti.csv'] = readingIndexBytes;
  manifest.push({
    file: 'letture-referti.csv',
    righe: readingIndex.length,
    sha256: createHash('sha256').update(readingIndexBytes).digest('hex'),
  });
  // I PDF arrivati dal telefono e in attesa di conferma (D418); indice in un CSV.
  const scanIndex = fileIndex(doc.scansioni_telefono, 'scansioni-telefono', files, manifest);
  const scanIndexBytes = strToU8(toCsv(INDEX_COLUMNS, scanIndex));
  files['scansioni-telefono.csv'] = scanIndexBytes;
  manifest.push({
    file: 'scansioni-telefono.csv',
    righe: scanIndex.length,
    sha256: createHash('sha256').update(scanIndexBytes).digest('hex'),
  });
  // I PDF arrivati dallo scanner di un PC e in attesa di conferma (D433); indice in un CSV.
  const desktopIndex = fileIndex(doc.scansioni_scanner, 'scansioni-scanner', files, manifest);
  const desktopIndexBytes = strToU8(toCsv(INDEX_COLUMNS, desktopIndex));
  files['scansioni-scanner.csv'] = desktopIndexBytes;
  manifest.push({
    file: 'scansioni-scanner.csv',
    righe: desktopIndex.length,
    sha256: createHash('sha256').update(desktopIndexBytes).digest('hex'),
  });
  files['LEGGIMI.txt'] = strToU8(README);
  files['manifest.json'] = strToU8(
    `${JSON.stringify(
      {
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
      },
      null,
      2,
    )}\n`,
  );
  return zipSync(files, { level: 6 });
}
