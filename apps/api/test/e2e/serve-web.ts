import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { extname, join, resolve } from 'node:path';

/** Build di apps/web e piccolo server che la serve e passa /api al servizio (prove e schermate). */
const WEB = resolve(import.meta.dirname, '..', '..', '..', 'web');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  // Il Worker di pdf.js, per la lettura dei referti (D370): un modulo vuole un tipo JavaScript.
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

/**
 * Serve dist/ e passa /api al servizio, come farà il dominio dello studio. Una richiesta al
 * servizio che non riesce, o che il browser abbandona, si chiude con un errore detto: non resta
 * aperta. Una richiesta aperta tiene la pagina «in caricamento» e la prova aspetta per sempre
 * (caduta 574 su main, D304).
 */
export function serveWeb(dist: string, apiPort: number): Promise<Server> {
  const server = createServer((req, res) => {
    if (req.url?.startsWith('/api/')) {
      const upstream = request(
        {
          host: '127.0.0.1',
          port: apiPort,
          path: req.url,
          method: req.method,
          headers: req.headers,
          // Una connessione nuova per ogni richiesta: niente connessioni tenute aperte da riusare,
          // che il servizio può chiudere nel momento in cui la prova le riprende.
          agent: false,
        },
        (r) => {
          res.writeHead(r.statusCode ?? 502, r.headers);
          r.pipe(res);
        },
      );
      upstream.on('error', (err) => {
        console.error(
          `Richiesta al servizio non riuscita: ${req.method} ${req.url}: ${err.message}`,
        );
        if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Servizio non raggiungibile: ${err.message}`);
      });
      // Il browser chiude prima della risposta: si chiude anche la richiesta al servizio.
      res.on('close', () => {
        if (!res.writableFinished) upstream.destroy();
      });
      req.pipe(upstream);
      return;
    }
    const path = join(dist, decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
    const file =
      path.startsWith(dist) && existsSync(path) && statSync(path).isFile()
        ? path
        : join(dist, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

/**
 * Build dell'interfaccia in una cartella, come in produzione; restituisce la cartella. Vitest
 * imposta NODE_ENV=test, e con quello Vite costruiva React in modalità di sviluppo, con StrictMode
 * che raddoppia gli effetti e un React più lento: con WebKit sotto carico il testo appena scritto
 * nel primo campo di una scheda delle voci cliniche si perdeva (giri 965, 971 e 974 dell'8/12/2026).
 */
export function buildWeb(outDir: string): string {
  execFileSync(
    join(WEB, 'node_modules', '.bin', 'vite'),
    ['build', '--outDir', outDir, '--emptyOutDir'],
    {
      cwd: WEB,
      stdio: 'pipe',
      env: { ...process.env, NODE_ENV: 'production' },
    },
  );
  // Il controllo: React di sviluppo ha i suoi avvisi nel codice, quello di produzione no.
  const assets = join(outDir, 'assets');
  const dev = readdirSync(assets).filter(
    (f) => f.endsWith('.js') && readFileSync(join(assets, f), 'utf8').includes('unique "key" prop'),
  );
  if (dev.length > 0)
    throw new Error(
      `Interfaccia costruita in modalità di sviluppo, non come in produzione: ${dev.join(', ')}`,
    );
  return outDir;
}
