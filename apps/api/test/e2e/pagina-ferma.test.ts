/**
 * L'attesa della pagina ferma delle prove nel browser (settle.ts, D312): mezzo secondo senza
 * richieste, contato sulle richieste che la pagina vede, anche quando la «rete ferma» di
 * Playwright non torna più. Motore scelto con E2E_BROWSER, come la prova dell'interfaccia.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, firefox, webkit, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { settle, settling } from './settle';

const ENGINES = { chromium, webkit, firefox };
const ENGINE = process.env.E2E_BROWSER ?? 'chromium';
if (!Object.hasOwn(ENGINES, ENGINE)) {
  throw new Error(`E2E_BROWSER=${ENGINE}: motore sconosciuto (${Object.keys(ENGINES).join(', ')})`);
}
const engine = ENGINES[ENGINE as keyof typeof ENGINES];

describe('pagina ferma nelle prove nel browser', { timeout: 30_000 }, () => {
  let server: Server;
  let browser: Browser;
  let base: string;
  /** Quando il server ha finito di rispondere a ogni indirizzo. */
  const answered = new Map<string, number>();

  beforeAll(async () => {
    server = createServer((rq, rs) => {
      const url = new URL(rq.url ?? '/', 'http://x');
      if (url.pathname === '/') {
        rs.setHeader('content-type', 'text/html; charset=utf-8');
        rs.end('<!doctype html><html lang="it"><body><p>Pagina di prova</p></body></html>');
      } else if (url.pathname === '/risposta') {
        // Risponde dopo i millisecondi chiesti.
        setTimeout(
          () => rs.end('ok', () => answered.set(rq.url ?? '', Date.now())),
          Number(url.searchParams.get('ms')),
        );
      } else if (url.pathname === '/lenta') {
        // La pagina di prova, dopo i millisecondi chiesti: il documento nuovo tarda ad arrivare.
        setTimeout(
          () => {
            rs.setHeader('content-type', 'text/html; charset=utf-8');
            rs.end('<!doctype html><html lang="it"><body><p>Pagina lenta</p></body></html>');
          },
          Number(url.searchParams.get('ms')),
        );
      } else if (url.pathname === '/flusso') {
        // Un flusso di eventi, come gli avvisi della chat (D479): resta aperto.
        rs.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        rs.write('event: pronto\ndata: {}\n\n');
      } else if (url.pathname === '/mai') {
        // Non risponde: la richiesta resta aperta finché il server non chiude.
      } else {
        rs.statusCode = 404;
        rs.end();
      }
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    browser = await engine.launch();
    expect(browser.browserType().name()).toBe(ENGINE);
  });

  afterAll(async () => {
    await browser?.close();
    server?.closeAllConnections();
    await new Promise((ok) => (server ? server.close(ok) : ok(null)));
  });

  async function loaded(): Promise<Page> {
    const p = settling(await browser.newPage());
    await p.goto(base);
    return p;
  }

  it('aspetta mezzo secondo dopo l’ultima risposta', async () => {
    const p = await loaded();
    await Promise.all([
      p.waitForRequest((r) => r.url().endsWith('/risposta?ms=300')),
      p.evaluate(() => {
        void fetch('/risposta?ms=300')
          .then((r) => r.text())
          .then(() => document.body.setAttribute('data-risposta', 'arrivata'));
      }),
    ]);
    await settle(p, 5000);
    const ended = answered.get('/risposta?ms=300');
    expect(ended).toBeDefined();
    expect(Date.now() - ended!).toBeGreaterThanOrEqual(500);
    await expect(p.locator('body').getAttribute('data-risposta')).resolves.toBe('arrivata');
    await p.close();
  });

  it('si ferma anche quando la «rete ferma» di Playwright non torna più (giro 684)', async () => {
    const p = await loaded();
    // Una richiesta che parte e finisce a rete già ferma, poi una cornice aggiunta e tolta, che fa
    // ricalcolare la rete ferma a Playwright: da qui waitForLoadState('networkidle') non torna più,
    // con Chromium e con Firefox, anche senza richieste aperte.
    await p.evaluate(async () => {
      await (await fetch('/risposta?ms=50')).text();
      const frame = document.createElement('iframe');
      document.body.append(frame);
      await new Promise((ok) => setTimeout(ok, 50));
      frame.remove();
    });
    const start = Date.now();
    await settle(p, 5000);
    expect(Date.now() - start).toBeLessThan(3000);
    await p.close();
  });

  it('non conta il flusso degli avvisi della chat, aperto finché la pagina vive (D479)', async () => {
    const p = await loaded();
    await Promise.all([
      p.waitForRequest((r) => r.url().endsWith('/flusso')),
      p.evaluate(() => {
        const s = new EventSource('/flusso');
        s.addEventListener('pronto', () => document.body.setAttribute('data-flusso', 'aperto'));
      }),
    ]);
    await p.locator('body[data-flusso="aperto"]').waitFor();
    const start = Date.now();
    await settle(p, 5000);
    expect(Date.now() - start).toBeLessThan(3000);
    await p.close();
  });

  it('dice quali richieste sono rimaste aperte', async () => {
    const p = await loaded();
    await Promise.all([
      p.waitForRequest((r) => r.url().endsWith('/mai')),
      p.evaluate(() => {
        void fetch('/mai').catch(() => undefined);
      }),
    ]);
    await expect(settle(p, 1500)).rejects.toThrow(
      /^La pagina non si è fermata in 1,5 secondi: richieste ancora aperte: GET http:\/\/127\.0\.0\.1:\d+\/mai$/,
    );
    await p.close();
  });

  it('dopo un cambio di pagina non conta le richieste della pagina di prima', async () => {
    // Chromium non dice che il cambio di pagina ha interrotto la richiesta (WebKit e Firefox sì):
    // contata, la terrebbe aperta per sempre (prova del promemoria, D312).
    const p = await loaded();
    await Promise.all([
      p.waitForRequest((r) => r.url().endsWith('/mai')),
      p.evaluate(() => {
        void fetch('/mai').catch(() => undefined);
      }),
    ]);
    const start = Date.now();
    await p.goto(`${base}/?altra`);
    expect(Date.now() - start).toBeLessThan(5000);
    // Una richiesta della pagina nuova invece conta.
    await Promise.all([
      p.waitForRequest((r) => r.url().endsWith('/mai?nuova')),
      p.evaluate(() => {
        void fetch('/mai?nuova').catch(() => undefined);
      }),
    ]);
    await expect(settle(p, 1500)).rejects.toThrow(
      /richieste ancora aperte: GET [^,]+\/mai\?nuova$/,
    );
    await p.close();
  });

  it('non conta le richieste che la pagina di prima fa mentre la nuova arriva (caduta della #79)', async () => {
    // La pagina di prima resta viva finché il documento nuovo non arriva, e chiede ancora: dopo
    // «Firma e invia» riprende gli elenchi delle ricette. Con Chromium le richieste interrotte
    // dall'arrivo del documento restano senza risposta e senza errore; partite dopo la richiesta
    // del documento nuovo, la prova le contava aperte per sempre.
    const p = await loaded();
    let navigation = false;
    let afterNavigation = 0;
    p.on('request', (r) => {
      if (r.isNavigationRequest()) navigation = true;
      else if (navigation && r.url().includes('prima=1')) afterNavigation += 1;
    });
    await p.evaluate(() => {
      // Richieste brevi e continue, poche aperte alla volta (il browser ne tiene sei per server).
      setInterval(() => void fetch('/risposta?ms=50&prima=1').catch(() => undefined), 20);
    });
    const start = Date.now();
    await p.goto(`${base}/lenta?ms=500`);
    expect(Date.now() - start).toBeLessThan(5000);
    if (ENGINE === 'chromium') expect(afterNavigation).toBeGreaterThan(0);
    await p.close();
  });

  it('dopo un cambio di misura della finestra aspetta la pagina ferma (caduta della #137)', async () => {
    // La pagina ridisegnata chiede dati: un clic subito dopo premeva su un pulsante e rilasciava
    // su un altro, e la riga della ricetta non arrivava (WebKit).
    const p = await loaded();
    await p.setViewportSize({ width: 800, height: 600 });
    await p.evaluate(() => {
      matchMedia('(min-width: 1000px)').addEventListener('change', (e) => {
        if (!e.matches) return;
        void fetch('/risposta?ms=300&misura=1')
          .then((r) => r.text())
          .then(() => document.body.setAttribute('data-misura', 'arrivata'));
      });
    });
    await p.setViewportSize({ width: 1280, height: 900 });
    const ended = answered.get('/risposta?ms=300&misura=1');
    expect(ended).toBeDefined();
    expect(Date.now() - ended!).toBeGreaterThanOrEqual(500);
    await expect(p.locator('body').getAttribute('data-misura')).resolves.toBe('arrivata');
    await p.close();
  });

  it('vuole una pagina preparata', async () => {
    const p = await browser.newPage();
    await expect(settle(p)).rejects.toThrow(/non è stata preparata con settling/);
    await p.close();
  });
});
