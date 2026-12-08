import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CONTENT_SECURITY_POLICY,
  IMMUTABLE,
  readWebBuild,
  registerWebRoutes,
} from '../src/http/web-routes';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * L'interfaccia costruita servita dal servizio in produzione (D406, D407): la pagina d'ingresso
 * senza memoria del browser e con le regole di sicurezza, i file con l'impronta con memoria lunga,
 * gli altri controllati con l'impronta; solo i file che c'erano all'avvio.
 */
const PAGE =
  '<!doctype html><html lang="it"><head><script type="module" src="/assets/index-AbC123.js"></script></head><body><div id="root"></div></body></html>';

function makeBuild(extra: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'mmg-interfaccia-'));
  mkdirSync(join(dir, 'assets'));
  const files: Record<string, string> = {
    'index.html': PAGE,
    'assets/index-AbC123.js': 'console.log("programma");',
    'assets/index-DeF456.css': 'body{margin:0}',
    'favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    'ocr-ita.traineddata': 'modello',
    ...extra,
  };
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  return dir;
}

describe('interfaccia servita dal servizio (D407)', () => {
  let dir: string;
  const app = Fastify();
  beforeAll(async () => {
    dir = makeBuild();
    app.get('/api/salute', () => ({ stato: 'ok' }));
    registerWebRoutes(app, dir);
    app.setNotFoundHandler((_req, reply) =>
      reply.status(404).send({ errore: 'Indirizzo non trovato' }),
    );
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const get = (url: string, headers: Record<string, string> = {}) =>
    app.inject({ method: 'GET', url, headers });

  it('la pagina d’ingresso: senza memoria del browser, con le regole di sicurezza', async () => {
    for (const url of ['/', '/index.html', '/pazienti/123/terapie?vista=tutte', '/novita']) {
      const r = await get(url);
      expect(r.statusCode, url).toBe(200);
      expect(r.body).toBe(PAGE);
      expect(r.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
      expect(r.headers['x-frame-options']).toBe('DENY');
      expect(r.headers['referrer-policy']).toBe('no-referrer');
      expect(r.headers['x-content-type-options']).toBe('nosniff');
    }
    // Niente risorse da fuori (regola 8) e niente codice scritto nella pagina.
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/unsafe-inline|https?:/);
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
  });

  it('i file con l’impronta nel nome: un anno di memoria; gli altri: controllati con l’impronta', async () => {
    const js = await get('/assets/index-AbC123.js');
    expect(js.statusCode).toBe(200);
    expect(js.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(js.headers['cache-control']).toBe(IMMUTABLE);
    expect((await get('/assets/index-DeF456.css')).headers['content-type']).toBe(
      'text/css; charset=utf-8',
    );
    const icon = await get('/favicon.svg');
    expect(icon.headers['cache-control']).toBe('no-cache');
    expect(icon.headers['content-type']).toBe('image/svg+xml');
    const etag = icon.headers.etag as string;
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    const again = await get('/favicon.svg', { 'if-none-match': etag });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe('');
    expect((await get('/ocr-ita.traineddata')).headers['content-type']).toBe(
      'application/octet-stream',
    );
  });

  it('un file che non c’è, «../» e gli indirizzi del servizio restano non trovati', async () => {
    for (const url of [
      '/assets/index-Vecchio.js',
      '/favicon.ico',
      '/../package.json',
      '/assets/..%2f..%2fpackage.json',
      '/%2e%2e/%2e%2e/etc/passwd.txt',
      '/api/nessuna-rotta',
      '/api',
    ]) {
      const r = await get(url);
      expect(r.statusCode, url).toBe(404);
      expect(r.json(), url).toEqual({ errore: 'Indirizzo non trovato' });
    }
    // Un indirizzo senza punto nell'ultima parte riceve la pagina, mai un file fuori dalla cartella.
    expect((await get('/%2e%2e/%2e%2e/etc/passwd')).body).toBe(PAGE);
    // Le rotte del servizio hanno la precedenza.
    expect((await get('/api/salute')).json()).toEqual({ stato: 'ok' });
  });

  it('un file di un tipo che il servizio non conosce, o senza index.html, ferma l’avvio', () => {
    const odd = makeBuild({ 'assets/mappa-AbC123.map': '{}' });
    expect(() => readWebBuild(odd)).toThrow(/\/assets\/mappa-AbC123\.map/);
    rmSync(odd, { recursive: true, force: true });
    const empty = mkdtempSync(join(tmpdir(), 'mmg-interfaccia-'));
    expect(() => readWebBuild(empty)).toThrow(/manca index\.html/);
    rmSync(empty, { recursive: true, force: true });
  });
});

describe('le risposte del servizio non restano nella memoria del browser (D407)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let dir: string;
  beforeAll(async () => {
    t = await createTestDatabase();
    dir = makeBuild();
    s = await createScenario(t.db, {}, { webDir: dir });
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  it('dati del servizio, errori e pagina: no-store; i file dell’interfaccia con le loro regole', async () => {
    const cookie = await login(s, 'titolare');
    const me = await s.app.inject({ method: 'GET', url: '/api/io', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.headers['cache-control']).toBe('no-store');
    expect(me.headers['x-content-type-options']).toBe('nosniff');
    const denied = await s.app.inject({ method: 'GET', url: '/api/io' });
    expect(denied.statusCode).toBe(401);
    expect(denied.headers['cache-control']).toBe('no-store');
    // Un indirizzo del servizio che non c'è: senza sessione «Accesso necessario», come sempre.
    const missing = await s.app.inject({
      method: 'GET',
      url: '/api/nessuna-rotta',
      headers: { cookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ errore: 'Indirizzo non trovato' });
    expect(missing.headers['cache-control']).toBe('no-store');
    // Un file dell'interfaccia che non c'è più, chiesto senza sessione: non trovato.
    const old = await s.app.inject({ method: 'GET', url: '/assets/index-Vecchio.js' });
    expect(old.statusCode).toBe(404);
    const page = await s.app.inject({ method: 'GET', url: '/oggi' });
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
    const js = await s.app.inject({ method: 'GET', url: '/assets/index-AbC123.js' });
    expect(js.headers['cache-control']).toBe(IMMUTABLE);
  });
});
