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
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const [fileName, file] of Object.entries(files))
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) });
    },
  };
}
