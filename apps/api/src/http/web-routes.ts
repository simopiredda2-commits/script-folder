import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';

/**
 * L'interfaccia costruita (`apps/web/dist`), servita dal servizio in produzione (D406, D407).
 *
 * - La pagina d'ingresso non resta nella memoria del browser (`no-store`): dopo un aggiornamento
 *   una pagina che si ricarica trova la versione nuova.
 * - I file con l'impronta nel nome (`assets/`, dalla costruzione) restano un anno nella memoria
 *   del browser: un file cambiato ha un nome nuovo.
 * - Gli altri file (l'icona, i file del riconoscimento del testo) si controllano a ogni uso con la
 *   loro impronta (`no-cache` ed `ETag`).
 *
 * Si servono solo i file che ci sono all'avvio, letti in memoria: nessun percorso si costruisce
 * dalla richiesta, quindi niente «../». Un indirizzo dell'interfaccia senza file (per esempio
 * `/pazienti/…`) riceve la pagina d'ingresso; un file che non c'è e gli indirizzi del servizio
 * (`/api/…`) restano «non trovati».
 */

/** I tipi dei file della costruzione. Un file con un'altra estensione ferma l'avvio: lo si dice. */
const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.traineddata': 'application/octet-stream',
};

/**
 * Le regole di sicurezza della pagina (D407): niente risorse da fuori (regola 8), niente codice
 * scritto nella pagina, niente cornici di altri siti. `wasm-unsafe-eval` serve al riconoscimento
 * del testo (WebAssembly), `blob:` ai suoi processi e ai documenti aperti nel programma. Le prove
 * nel browser girano con queste regole e cadono a ogni violazione.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * Le intestazioni della pagina d'ingresso, oltre al tipo e alla memoria. Senza
 * `Cross-Origin-Opener-Policy`: con Firefox, aprire da una scheda vuota una pagina che la ha fa
 * cambiare processo al browser, e nelle prove 2 aperture su 30 non finivano più (giri 972 e 973
 * dell'8/12/2026); protegge da finestre di altri siti che aprono la nostra, cosa che il programma
 * non fa, e le cornici restano vietate da `frame-ancestors` e `X-Frame-Options` (D407).
 */
const PAGE_HEADERS: Readonly<Record<string, string>> = {
  'content-security-policy': CONTENT_SECURITY_POLICY,
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

export const IMMUTABLE = 'public, max-age=31536000, immutable';

interface WebFile {
  body: Buffer;
  type: string;
  etag: string;
  cache: string;
}

/** Tutti i file della cartella, con l'indirizzo che li serve («/assets/index-AbC123.js»). */
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : e.isFile() ? [join(dir, e.name)] : [],
  );
}

/** Legge la costruzione dell'interfaccia: i file per indirizzo. */
export function readWebBuild(dir: string): Map<string, WebFile> {
  const files = new Map<string, WebFile>();
  const unknown: string[] = [];
  for (const path of walk(dir)) {
    const url = `/${relative(dir, path).split(sep).join('/')}`;
    const type = TYPES[extname(path).toLowerCase()];
    if (!type) {
      unknown.push(url);
      continue;
    }
    const body = readFileSync(path);
    const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`;
    const cache =
      url === '/index.html' ? 'no-store' : url.startsWith('/assets/') ? IMMUTABLE : 'no-cache';
    files.set(url, { body, type, etag, cache });
  }
  if (unknown.length > 0)
    throw new Error(
      `Interfaccia in ${dir}: file di un tipo che il servizio non conosce: ${unknown.join(', ')}. ` +
        'Si aggiunge il tipo in web-routes.ts.',
    );
  if (!files.has('/index.html'))
    throw new Error(`Interfaccia in ${dir}: manca index.html. È la cartella della costruzione?`);
  return files;
}

function send(reply: FastifyReply, file: WebFile, ifNoneMatch: string | undefined) {
  reply.header('x-content-type-options', 'nosniff').header('cache-control', file.cache);
  if (file.type.startsWith('text/html')) {
    for (const [k, v] of Object.entries(PAGE_HEADERS)) reply.header(k, v);
    return reply.type(file.type).send(file.body);
  }
  reply.header('etag', file.etag);
  if (ifNoneMatch === file.etag) return reply.code(304).send();
  return reply.type(file.type).send(file.body);
}

/** Le rotte dell'interfaccia, dopo tutte le altre: le rotte del servizio hanno la precedenza. */
export function registerWebRoutes(app: FastifyInstance, dir: string) {
  const files = readWebBuild(dir);
  const page = files.get('/index.html')!;
  app.get('/*', { config: { public: true } }, (req, reply) => {
    const path = req.url.split('?')[0]!;
    if (path === '/api' || path.startsWith('/api/')) return reply.callNotFound();
    const file = files.get(path === '/' ? '/index.html' : path);
    if (file) return send(reply, file, req.headers['if-none-match']);
    // Un indirizzo dell'interfaccia (senza punto nell'ultima parte) riceve la pagina d'ingresso;
    // un file che non c'è resta non trovato, anche senza sessione (una pagina aperta da prima di
    // un aggiornamento può chiedere un file che non c'è più).
    const last = path.slice(path.lastIndexOf('/') + 1);
    if (last.includes('.')) return reply.code(404).send({ errore: 'Indirizzo non trovato' });
    return send(reply, page, undefined);
  });
}
