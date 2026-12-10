/**
 * Esportazione in CSV, chiesta da Simone alla prima fermata (D32): un archivio ZIP con un file
 * per tabella, apribile in un foglio di calcolo. Separatore «;» e UTF-8 con BOM, come si
 * aspetta un foglio di calcolo in italiano; virgolette secondo la RFC 4180. Lo ZIP si scrive una
 * voce per volta, con i dati anche in JSON e i file degli allegati (D441, `stream.ts`).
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

export const CSV_README = `Esportazione completa dei dati dell'archivio, in CSV.

Un file per tabella, con la prima riga di intestazione (nomi delle colonne del database).
Separatore: punto e virgola. Codifica: UTF-8 con BOM. Righe terminate da CRLF.
Valori con punto e virgola, virgolette o a capo tra virgolette doppie (RFC 4180).
Cella vuota = nessun valore. Valori composti (per esempio i dettagli del registro) in JSON.
Un testo che comincia con = + - @ ha un apostrofo davanti, perché il foglio di calcolo non lo
prenda per una formula; nell'esportazione in JSON il testo è com'è.
Date come AAAA-MM-GG; istanti come li scrive il database, in UTC.

esportazione.json ha gli stessi dati nel formato dell'esportazione in JSON, con le impronte,
ma senza il contenuto dei file (contenuto_base64 vuoto): i file sono nelle cartelle qui sotto,
e l'impronta di ognuno è nel suo elenco. È il file che l'importazione del programma rilegge,
insieme ai file degli allegati, anche per un archivio grande. Nell'archivio non è compresso.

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
Oltre 4 GiB o 65.535 file l'archivio usa le estensioni ZIP64, che i programmi di oggi leggono.
Il significato delle tabelle e delle colonne è in docs/modello-dati.md e docs/esportazione.md.
`;

/** Colonne degli indici dei file (allegati, letture dei referti, scansioni). */
export const INDEX_COLUMNS = ['id', 'nome', 'tipo', 'dimensione', 'sha256', 'file'];
