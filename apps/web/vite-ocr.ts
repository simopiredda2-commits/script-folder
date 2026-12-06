/**
 * I file del riconoscimento del testo dei referti (D370, `ocr/LEGGIMI.md`), serviti dal nostro
 * dominio accanto alla pagina con nomi fissi: il Worker nostro carica quello di Tesseract per nome.
 * Mentre si sviluppa li serve il server di Vite; nella costruzione entrano fra i file della pagina.
 */
import { createReadStream, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

const HERE = import.meta.dirname;
const require = createRequire(join(HERE, 'package.json'));

/** Nome servito → file da cui viene. */
export function ocrFiles(): Record<string, string> {
  const core = dirname(require.resolve('tesseract.js-core/package.json'));
  return {
    'ocr-worker.js': join(HERE, 'ocr', 'ocr-worker.js'),
    'ocr-tesseract.min.js': require.resolve('tesseract.js/dist/worker.min.js'),
    'ocr-core-simd-lstm.wasm.js': join(core, 'tesseract-core-simd-lstm.wasm.js'),
    'ocr-core-lstm.wasm.js': join(core, 'tesseract-core-lstm.wasm.js'),
    'ocr-ita.traineddata': join(HERE, 'ocr', 'ita.traineddata'),
  };
}

/*
 * Gli indirizzi predefiniti di Tesseract puntano a una CDN (jsdelivr). Noi passiamo sempre i
 * percorsi dei nostri file, ma il codice servito non deve nominare CDN (regola 8, prova
 * «nessuna-cdn»): nel Worker di Tesseract gli indirizzi diventano relativi, e il modulo dei valori
 * predefiniti del lato pagina si sostituisce con uno senza indirizzi (e senza il package.json, che
 * li nomina). Una versione nuova che li scrive in un altro modo ferma la costruzione.
 */
const CDN = 'https://cdn.jsdelivr.net/npm/';
const CDN_IN_WORKER = 2;
const BROWSER_DEFAULTS =
  /[\\/]tesseract\.js[\\/]src[\\/]worker[\\/]browser[\\/]defaultOptions\.js$/;
const BROWSER_DEFAULTS_SOURCE = `'use strict';
const defaultOptions = require('../../constants/defaultOptions');
// Il percorso del Worker si passa sempre (D370): nessun indirizzo predefinito.
module.exports = { ...defaultOptions, workerPath: '' };
`;

/** Il contenuto servito di un file del riconoscimento. */
export function ocrSource(name: string, file: string): Buffer {
  const bytes = readFileSync(file);
  if (name !== 'ocr-tesseract.min.js') return bytes;
  const text = bytes.toString('utf8');
  const found = text.split(CDN).length - 1;
  if (found !== CDN_IN_WORKER)
    throw new Error(
      `${name}: attesi ${CDN_IN_WORKER} indirizzi della CDN da togliere, trovati ${found}; controllare la versione di tesseract.js`,
    );
  return Buffer.from(text.replaceAll(CDN, './'), 'utf8');
}

export function ocrAssets(): Plugin {
  const files = ocrFiles();
  let base = '/';
  return {
    name: 'riconoscimento-testo',
    configResolved(config) {
      base = config.base;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0]!;
        const name = path.startsWith(base) ? path.slice(base.length) : '';
        const file = files[name];
        if (!file) return next();
        res.setHeader(
          'Content-Type',
          name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream',
        );
        if (name === 'ocr-tesseract.min.js') res.end(ocrSource(name, file));
        else createReadStream(file).pipe(res);
      });
    },
    load(id) {
      if (BROWSER_DEFAULTS.test(id.split('?')[0]!)) return BROWSER_DEFAULTS_SOURCE;
      return null;
    },
    generateBundle() {
      for (const [fileName, file] of Object.entries(files))
        this.emitFile({ type: 'asset', fileName, source: ocrSource(fileName, file) });
    },
  };
}
