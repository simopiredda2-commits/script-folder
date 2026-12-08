/**
 * Costruisce la dimostrazione da pubblicare come artifact (D221).
 *
 *   pnpm --filter @mmg/demo build
 *
 * 1. Vite costruisce pagina e Worker in dist/.
 * 2. prepara-database.ts scrive il database di partenza (migrazioni e banche dati d'esempio).
 * 3. In dist/artifact/: pagina.html, il contenuto della pagina con stili e codice incorporati
 *    (l'artifact aggiunge da sé html, head e body), i file da pubblicare accanto, file.json con
 *    l'elenco e i tipi, e index.html, la pagina intera per provarla in locale.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { basename, dirname, join } from 'node:path';

const HERE = join(import.meta.dirname, '..');
/** Il dizionario LOINC intero, come lo legge il servizio (dictionaries.ts). */
const LOINC_FILE = 'packages/integrations/fse-ufficiale/loinc/2.16.840.1.113883.6.1.csv';
const DIST = join(HERE, 'dist');
const OUT = join(DIST, 'artifact');
const require = createRequire(import.meta.url);
const PGLITE = dirname(require.resolve('@electric-sql/pglite'));

// Con DIMOSTRAZIONE_LEGGIBILE=1 il codice non si minifica: per leggere gli errori.
const readable = process.env.DIMOSTRAZIONE_LEGGIBILE === '1';
execFileSync(
  join(HERE, 'node_modules', '.bin', 'vite'),
  ['build', ...(readable ? ['--minify', 'false'] : [])],
  { cwd: HERE, stdio: 'inherit' },
);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const databaseFile = join(DIST, 'database.tar.gz');
execFileSync(
  join(HERE, '..', '..', 'node_modules', '.bin', 'tsx'),
  [join(HERE, 'scripts', 'prepara-database.ts'), databaseFile],
  { cwd: HERE, stdio: 'inherit' },
);
for (const name of ['pglite.wasm', 'initdb.wasm'])
  copyFileSync(join(PGLITE, name), join(OUT, name));
// L'artifact serve solo tipi noti: i dati binari vanno come testo in base64 (server.ts li
// ricostruisce). I dati di PGlite si comprimono prima; il database è già compresso.
writeFileSync(
  join(OUT, 'pglite-dati.txt'),
  gzipSync(readFileSync(join(PGLITE, 'pglite.data')), { level: 9 }).toString('base64'),
);
// Il database va in parti: l'artifact accetta file di testo fino a 16 MB (D256), e con il catalogo
// regionale (D260) il database li supera. database.txt elenca le parti, che unite nell'ordine
// ridanno il testo in base64 intero (server.ts).
const PART = 12_000_000;
const encoded = readFileSync(databaseFile).toString('base64');
const databaseParts: string[] = [];
for (let i = 0; i * PART < encoded.length; i++) {
  const name = `database-${i + 1}.txt`;
  writeFileSync(join(OUT, name), encoded.slice(i * PART, (i + 1) * PART));
  databaseParts.push(name);
}
writeFileSync(join(OUT, 'database.txt'), `${databaseParts.join('\n')}\n`);
// Il dizionario LOINC del Ministero (D310), quasi 7 MB: compresso e a parte, non nel codice della
// pagina. server.ts lo scarica all'avvio e lo mette nel disco in memoria, dove il servizio lo legge.
writeFileSync(
  join(OUT, 'loinc.txt'),
  gzipSync(readFileSync(join(HERE, '..', '..', LOINC_FILE)), { level: 9 }).toString('base64'),
);

const html = readFileSync(join(DIST, 'index.html'), 'utf8');
const pick = (re: RegExp, what: string) => {
  const m = re.exec(html);
  if (!m) throw new Error(`Nella pagina di Vite manca ${what}`);
  return m[1]!;
};
const title = pick(/<title>([\s\S]*?)<\/title>/, 'il titolo');
/** La descrizione per la ricerca di claude.ai, che la guida delle pagine vuole dopo il titolo. */
const search = pick(
  /<meta\s+name="claude:search"\s+content="([^"]+)"/,
  'la descrizione per la ricerca',
);
const script = pick(/<script type="module" crossorigin src="\.\/([^"]+)"><\/script>/, 'il codice');
const style = pick(/<link rel="stylesheet" crossorigin href="\.\/([^"]+)">/, 'lo stile');
const body = pick(/<body>([\s\S]*?)<\/body>/, 'il corpo')
  .replace(/<script[\s\S]*?<\/script>/g, '')
  .trim();

/**
 * L'artifact non accetta file di testo con caratteri di controllo o con il carattere di
 * sostituzione U+FFFD: nelle librerie stanno dentro stringhe di dati (pdf.js, pdf-lib, la
 * decodifica UTF-8), scritti in chiaro dal minificatore. In JavaScript «\\x1b» e «\\ufffd» valgono
 * gli stessi caratteri. Se il carattere è già preceduto da una barra rovesciata che lo rende un
 * escape, si aggiunge solo il codice dopo quella barra.
 */
const SPECIAL = new RegExp(String.raw`(\\*)([\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd])`, 'g');
function escapeControls(code: string): string {
  return code.replace(SPECIAL, (_m, slashes: string, c: string) => {
    const n = c.charCodeAt(0);
    const escape = n > 0xff ? `u${n.toString(16)}` : `x${n.toString(16).padStart(2, '0')}`;
    return slashes.length % 2 ? `${slashes}${escape}` : `${slashes}\\${escape}`;
  });
}

// Il codice va dentro <script>: nessuna sequenza che chiuda il tag prima del tempo.
const js = escapeControls(readFileSync(join(DIST, script), 'utf8')).replaceAll(
  '</script',
  '<\\/script',
);
if (js.includes('<!--'))
  throw new Error('Il codice contiene «<!--»: va trattato prima di incorporarlo');
const css = readFileSync(join(DIST, style), 'utf8').replaceAll('</style', '<\\/style');

/** I file che il codice chiama accanto alla pagina: il Worker del servizio e quello di pdf.js. */
const referenced = [
  ...js.matchAll(/new URL\(\s*[`"']([^`"'/]+\.m?js)[`"']\s*,\s*import\.meta\.url\s*\)/g),
].map((m) => m[1]!);
if (referenced.length < 2)
  throw new Error(
    `Attesi il Worker del servizio e quello di pdf.js, trovati: ${referenced.join(', ')}`,
  );
for (const name of referenced)
  writeFileSync(join(OUT, name), escapeControls(readFileSync(join(DIST, name), 'utf8')));

// Il riconoscimento del testo dei referti (D370): il Worker, Tesseract e il motore con le
// istruzioni SIMD, che hanno i browser di oggi (l'altro motore resta fuori: la dimostrazione è
// vicina ai 64 MB di una pubblicazione); il modello in base64 compresso, come i dati di PGlite.
const OCR_FILES = ['ocr-worker.js', 'ocr-tesseract.min.js', 'ocr-core-simd-lstm.wasm.js'];
for (const name of OCR_FILES)
  writeFileSync(join(OUT, name), escapeControls(readFileSync(join(DIST, name), 'utf8')));
writeFileSync(
  join(OUT, 'ocr-ita.traineddata.txt'),
  gzipSync(readFileSync(join(DIST, 'ocr-ita.traineddata')), { level: 9 }).toString('base64'),
);

const page = `<title>${title}</title>
<meta name="claude:search" content="${search}">
<style>
${css}
</style>
${body}
<script type="module">
${js}
</script>
`;
writeFileSync(join(OUT, 'pagina.html'), page);
writeFileSync(
  join(OUT, 'index.html'),
  `<!doctype html>\n<html lang="it">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n</head>\n<body>\n${page}</body>\n</html>\n`,
);

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain',
};
const files = [
  ...referenced,
  ...OCR_FILES,
  'ocr-ita.traineddata.txt',
  'pglite.wasm',
  'initdb.wasm',
  'pglite-dati.txt',
  'loinc.txt',
  'database.txt',
  ...databaseParts,
].map((name) => ({
  name,
  type: TYPES[name.slice(name.lastIndexOf('.'))]!,
  bytes: statSync(join(OUT, name)).size,
}));
writeFileSync(join(OUT, 'file.json'), `${JSON.stringify(files, null, 2)}\n`);
// L'artifact accetta al massimo 16 MB per la pagina e per ogni file di testo (D256): il database va
// in parti (D260), e qui ci si ferma prima di pubblicare un file più grande.
const LIMIT = 16_000_000;
const tooBig = [
  ...files.filter((f) => f.type.startsWith('text/') && f.bytes > LIMIT).map((f) => f.name),
  ...(Buffer.byteLength(page) > LIMIT ? ['pagina.html'] : []),
];
if (tooBig.length) throw new Error(`Oltre i 16 MB che l'artifact accetta: ${tooBig.join(', ')}`);
const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`;
console.log(`\nPagina: ${mb(page.length)} · ${basename(OUT)}/`);
for (const f of files) console.log(`  ${f.name.padEnd(36)} ${f.type.padEnd(26)} ${mb(f.bytes)}`);
// Una pubblicazione dell'artifact porta al massimo 64 MB: oltre, si pubblica in più volte allo
// stesso indirizzo, o solo i file cambiati (D261).
const total = page.length + files.reduce((n, f) => n + f.bytes, 0);
console.log(
  `In tutto: ${mb(total)}${total > 64_000_000 ? ' (oltre i 64 MB di una pubblicazione)' : ''}`,
);
