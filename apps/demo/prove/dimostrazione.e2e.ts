/**
 * Prove della dimostrazione nel browser (D221, D223), sulla pagina costruita (`dist/artifact`).
 *
 *   pnpm --filter @mmg/demo build
 *   pnpm --filter @mmg/demo test:browser            # Chromium
 *   DEMO_BROWSER=webkit pnpm --filter @mmg/demo test:browser
 *
 * La pagina gira dentro un iframe con sandbox, come nell'artifact di claude.ai: senza finestre del
 * browser (conferme, stampa) e senza schede nuove. I file si salvano con la capacità «downloads» di
 * claude.ai, che qui è finta (D409). Le prove usano l'interfaccia come chi prova la dimostrazione:
 * il codice del secondo fattore si legge nel riquadro, i PDF si aprono nel visore. Tutto inventato
 * (regola 1), nessun sito esterno (regola 7).
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import { generatePatients } from '@mmg/fixtures';
import { buildPssCda } from '@mmg/integrations';
import { REGIONAL_PACKAGES, regionalPackageKey } from '@mmg/regions';
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Frame,
  type Locator,
  type Page,
  type Request as PageRequest,
} from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_REGION } from '../../api/src/db/demo-seed';
import { raoSources, raoTablesFor } from '../../api/src/rao/tables';
import { sampleInput } from '../../../packages/integrations/test/helpers/pss-esempio';
import { printedRecord, recordPdf } from '../../api/test/helpers/cartella-stampata';
import { pageTrace, readTrace } from '../../api/test/e2e/traccia';

/**
 * Le parole dell'anagrafe regionale della regione dello studio dimostrativo, dal suo pacchetto
 * (D302): le scritte delle pagine e del riquadro si costruiscono con queste.
 */
const registryNames = REGIONAL_PACKAGES.find((p) => p.key === regionalPackageKey(DEMO_REGION))!
  .integrations!.registry!.names;
const registryHints = `${registryNames.name} simulata`;
const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/**
 * Il giorno dello studio (Europe/Rome), AAAA-MM-GG, spostato di `offset` giorni, come `studioDate`
 * del servizio. Con `toISOString` sarebbe il giorno in UTC: fra la mezzanotte di Roma e quella di
 * Greenwich è ancora ieri (CI del 5/12/2026, giro 885).
 */
const studioDay = (offset = 0) => {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
  return new Date(Date.parse(`${today}T12:00:00Z`) + offset * 86_400_000)
    .toISOString()
    .slice(0, 10);
};

const ROOT = resolve(import.meta.dirname, '..', 'dist', 'artifact');
const ENGINES = { chromium, firefox, webkit };
const ENGINE = process.env.DEMO_BROWSER ?? 'chromium';
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf-8');
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TARGET = 44;
const PASSWORD = 'dimostrazione';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * La cornice dell'artifact: niente `allow-modals` (conferme e stampa), `allow-popups` (schede
 * nuove), `allow-downloads` (i file si salvano con la capacità di claude.ai, D409),
 * `allow-top-navigation`.
 */
const FRAME_PAGE =
  '<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Cornice di prova</title></head>' +
  '<body style="margin:0"><iframe title="Dimostrazione" sandbox="allow-scripts allow-same-origin allow-forms" ' +
  'src="/index.html" style="border:0;display:block;width:100vw;height:100vh"></iframe></body></html>';

/** Che cosa segna nella pagina la capacità «downloads» finta. */
type SaveLog = {
  salvataggi: { nome: string; byte: number; inizio: string }[];
  richiesteSalvataggio: number;
  modoSalvataggio?: 'salva' | 'rifiuta' | 'non disponibile';
};

/**
 * La capacità «downloads» di claude.ai, finta (D409): nella cornice di prova `window.claude` non
 * c'è. Da passare a `addInitScript`, come la traccia: non usa nulla di questo modulo. Ogni
 * richiesta di salvataggio si conta; un file salvato finisce in `window.salvataggi`, con il nome, i
 * byte e l'inizio. `window.modoSalvataggio` dice che cosa fa chi guarda: salva (per difetto),
 * rifiuta, o «non disponibile», come una vista di claude.ai dove i file non si salvano.
 */
function fakeDownloads() {
  const w = window as unknown as SaveLog & { claude?: unknown };
  w.salvataggi = [];
  w.richiesteSalvataggio = 0;
  const failure = (code: string) => Object.assign(new Error(code), { code });
  w.claude = {
    use: (name: string) =>
      Promise.resolve(
        name === 'downloads'
          ? {
              save: async ({ filename, data }: { filename: string; data: Blob }) => {
                w.richiesteSalvataggio++;
                if (w.modoSalvataggio === 'rifiuta') throw failure('declined');
                if (w.modoSalvataggio === 'non disponibile') throw failure('unavailable');
                const start = new TextDecoder().decode(await data.slice(0, 300).arrayBuffer());
                w.salvataggi.push({ nome: filename, byte: data.size, inizio: start });
                return { status: 'saved' };
              },
            }
          : null,
      ),
  };
}

/**
 * Un PDF piccolo e valido, con una pagina e un tratto: il visore lo deve disegnare davvero. Un
 * file che comincia con «%PDF» e basta il visore non lo apre (D232).
 */
function tinyPdf(): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 120] /Contents 4 0 R >>',
  ];
  const content = '2 w 20 20 m 180 100 l S';
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  offsets.push(pdf.length);
  pdf += `4 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`;
  const xref = pdf.length;
  pdf += `xref\n0 5\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** Dopo `presses` volte Tab il fuoco è ancora dentro il riquadro modale (WCAG 2.4.3, D232). */
async function focusStaysIn(frame: Frame, selector: string, presses = 6) {
  for (let i = 0; i < presses; i++) {
    await frame.page().keyboard.press('Tab');
    const inside = await frame.evaluate((sel) => !!document.activeElement?.closest(sel), selector);
    expect(inside, `Tab ${i + 1}: il fuoco è uscito da ${selector}`).toBe(true);
  }
}

/**
 * Se l'elemento sta nell'angolo in basso a destra della pagina: a meno di 32 px dal bordo destro e
 * di 120 px dal fondo, dove resta il posto per il pulsante ridotto del riquadro (D479).
 */
function cornerGap(target: Locator) {
  return target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { right: innerWidth - r.right < 32, bottom: innerHeight - r.bottom < 120 };
  });
}

function serve(): Promise<Server> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/cornice.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(FRAME_PAGE);
      return;
    }
    let file = join(ROOT, decodeURIComponent(url.pathname));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
      res.writeHead(404);
      res.end();
      return;
    }
    // Una pagina sola: gli indirizzi dell'interfaccia tornano alla pagina.
    if (!existsSync(file) || !statSync(file).isFile()) file = join(ROOT, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

describe(`dimostrazione nel browser (${ENGINE})`, { timeout: 120_000 }, () => {
  let server: Server;
  let browser: Browser;
  let page: Page;
  let f: Frame;
  /** Errori della pagina, della console e risposte 5xx del servizio, in tutto il giro. */
  const problems: string[] = [];
  const lastCode = new Map<string, string>();
  let startMs = 0;

  beforeAll(async () => {
    if (!existsSync(join(ROOT, 'index.html')))
      throw new Error('Manca la dimostrazione costruita: pnpm --filter @mmg/demo build');
    if (!Object.hasOwn(ENGINES, ENGINE))
      throw new Error(`DEMO_BROWSER=${ENGINE}: motore sconosciuto`);
    server = await serve();
    browser = await ENGINES[ENGINE as keyof typeof ENGINES].launch();
    expect(browser.browserType().name()).toBe(ENGINE);
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'it-IT',
    });
    page = await context.newPage();
    // La traccia degli eventi, anche nella cornice: si stampa solo se una prova cade (traccia.ts).
    await page.addInitScript(pageTrace);
    // Il salvataggio dei file di claude.ai, finto: la cornice di prova non lo dà (D409).
    await page.addInitScript(fakeDownloads);
    page.on('pageerror', (e) => problems.push(`errore della pagina: ${e.message}`));
    // Nessun messaggio d'errore è atteso, nemmeno quelli del browser sulle finestre bloccate:
    // nella cornice la dimostrazione non prova ad aprirle (dialogs.ts).
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(`console: ${m.text().slice(0, 300)}`);
    });
    const port = (server.address() as AddressInfo).port;
    // Le richieste dell'avvio, con l'esito: se la dimostrazione non parte, dicono fin dove è
    // arrivato il caricamento.
    const startRequests: string[] = [];
    const label = (r: PageRequest) =>
      r
        .url()
        .replace(/^https?:\/\/[^/]+/, '')
        .slice(0, 80);
    const waiting = new Set<PageRequest>();
    const started = (r: PageRequest) => waiting.add(r);
    const finished = (r: PageRequest) => {
      waiting.delete(r);
      startRequests.push(`${label(r)} ok`);
    };
    const failed = (r: PageRequest) => {
      waiting.delete(r);
      startRequests.push(`${label(r)} fallita (${r.failure()?.errorText ?? '?'})`);
    };
    page.on('request', started);
    page.on('requestfinished', finished);
    page.on('requestfailed', failed);
    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${port}/cornice.html`);
    f = page.frames().find((x) => x.parentFrame() === page.mainFrame())!;
    // Se non parte, la prova dice che cosa mostra la pagina e fin dove è arrivato il caricamento:
    // il primo avvio con WebKit è caduto una volta su main dicendo solo che l'attesa era scaduta,
    // mentre di solito dura 9–15 s (prove su GitHub del 4/12/2026; D349).
    await f
      .getByLabel('Nome utente', { exact: true })
      .waitFor({ timeout: 90_000 })
      .catch(async (err: unknown) => {
        const shown = await f
          .locator('body')
          .innerText()
          .catch(() => '(pagina non leggibile)');
        throw new Error(
          `La dimostrazione non è partita in 90 s. La pagina mostra: «${shown.replace(/\s+/g, ' ').slice(0, 400)}». Richieste dell'avvio finite (${startRequests.length}), le ultime: ${startRequests.slice(-8).join(' | ') || 'nessuna'}. In attesa: ${[...waiting].map(label).join(' | ') || 'nessuna'}. Problemi: ${problems.join(' | ') || 'nessuno'}`,
          { cause: err },
        );
      });
    page.off('request', started);
    page.off('requestfinished', finished);
    page.off('requestfailed', failed);
    startMs = Date.now() - t0;
    // Le chiamate al servizio che finiscono con un errore del servizio (5xx) o senza risposta
    // (rifiutate) sono un problema. Le ultime chiamate restano scritte, con l'esito e il tempo:
    // dicono che cosa è successo quando un'attesa scade (giro 737).
    await f.evaluate(() => {
      const w = window as Window & {
        __errori?: string[];
        __chiamate?: Call[];
        __inCorso?: number;
        __ultima?: number;
      };
      type Call = { at: number; what: string };
      w.__errori = [];
      w.__chiamate = [];
      // Le chiamate in corso e quando è finita l'ultima: la pagina ferma per il servizio (quiet).
      w.__inCorso = 0;
      w.__ultima = performance.now();
      const original = window.fetch.bind(window);
      window.fetch = async (...args: Parameters<typeof fetch>) => {
        const url = args[0] instanceof Request ? args[0].url : String(args[0]);
        const method = (args[0] instanceof Request ? args[0].method : args[1]?.method) ?? 'GET';
        const path = new URL(url, location.href).pathname;
        const at = performance.now();
        const note = (outcome: string) => {
          w.__inCorso = (w.__inCorso ?? 1) - 1;
          w.__ultima = performance.now();
          const ms = Math.round(performance.now() - at);
          w.__chiamate!.push({ at, what: `${method} ${path}: ${outcome} in ${ms} ms` });
          if (w.__chiamate!.length > 60) w.__chiamate!.shift();
        };
        let res: Response;
        w.__inCorso = (w.__inCorso ?? 0) + 1;
        try {
          res = await original(...args);
        } catch (err) {
          const why = err instanceof Error ? err.message : String(err);
          note(`rifiutata (${why})`);
          w.__errori!.push(`rifiutata ${method} ${path}: ${why}`);
          throw err;
        }
        note(String(res.status));
        if (res.status >= 500)
          w.__errori!.push(`${res.status} ${url} ${(await res.clone().text()).slice(0, 200)}`);
        return res;
      };
    });
  }, 180_000);

  // Quando una prova cade, la traccia della cornice della dimostrazione (traccia.ts).
  beforeEach((ctx) => {
    ctx.onTestFailed(async () => {
      if (f) console.log(`Traccia della dimostrazione, «${ctx.task.name}»:\n${await readTrace(f)}`);
    });
  });

  // Una prova caduta a metà può lasciare aperti il visore o una conferma: coprirebbero le prove
  // seguenti, che cadrebbero tutte per lei. Si chiudono, senza nascondere la prima caduta.
  afterEach(async () => {
    if (!f) return;
    for (const close of [
      f.locator('#dimo-visore').getByRole('button', { name: 'Chiudi' }),
      f.locator('#dimo-conferma').getByRole('button', { name: 'Annulla' }),
    ])
      if (await close.count()) await close.click();
  });

  afterAll(async () => {
    await browser?.close();
    await new Promise((ok) => (server ? server.close(ok) : ok(null)));
  });

  /**
   * La pagina ferma prima di un clic (D295): nessuna sezione ancora in caricamento, nessun
   * controllo delle regole in corso e, nel riquadro dato, le righe della ricetta già arrivate.
   * Nella pagina Ricette ogni sezione e le righe di ogni ricetta si caricano per conto loro, e le
   * ricette in bozza o da firmare fanno da sé il controllo delle regole: finendo, mostrano problemi
   * e versione. In tutti e due i casi le sezioni sotto scendono. Con WebKit il clic su «Stampa la
   * ricetta rossa» è finito una volta nel vuoto (D295), e poi quello su «È arrivata» (D296). Le
   * righe dicono che si stanno caricando dalla D340: prima la ricetta restava vuota, senza segno, e
   * il suo controllo partiva solo dopo, così l'attesa poteva finire mentre la pagina si allungava
   * ancora (caduta della ricetta rossa con WebKit sulla #84).
   */
  async function settled(item?: Locator) {
    await f
      .locator('main .stato-caricamento')
      .first()
      .waitFor({ state: 'detached', timeout: 30_000 });
    await f
      .locator('main .stato-controllo', { hasText: /^Controllo in corso/ })
      .first()
      .waitFor({ state: 'detached', timeout: 30_000 });
    if (item) await item.locator('.elenco-semplice li').first().waitFor({ timeout: 30_000 });
  }

  /**
   * La pagina ferma anche per il servizio (giro 985): nessuna chiamata in corso, nessuna finita
   * negli ultimi 300 ms, poi due fotogrammi. Ogni risposta fa ridisegnare la pagina: con WebKit
   * «amlodipina», scritto nella ricerca 1 ms dopo l'arrivo delle posologie dello studio, è stato
   * rimesso vuoto dal codice della pagina 2 ms dopo (nella traccia, «valore messo … = »), quando
   * l'attesa degli stati di caricamento era già finita.
   */
  async function quiet() {
    await f.waitForFunction(
      () => {
        const w = window as Window & { __inCorso?: number; __ultima?: number };
        return w.__inCorso === 0 && performance.now() - (w.__ultima ?? 0) >= 300;
      },
      undefined,
      { timeout: 30_000, polling: 50 },
    );
    await f.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
  }

  /**
   * «Salva e chiudi» salva, poi chiude il modulo, che sta sopra l'elenco: chiuso il modulo, le
   * schede dell'elenco salgono al suo posto. La prova aspetta il modulo chiuso e la pagina ferma
   * prima del clic seguente (D341). Prima cliccava subito: il clic partiva mentre il salvataggio era
   * ancora in corso, e se il modulo spariva fra la pressione e il rilascio, il clic finiva nel vuoto
   * (caduta della scheda della malattia professionale con Firefox sulla #85).
   */
  async function saveAndClose(form: Locator) {
    await form.getByRole('button', { name: 'Salva e chiudi' }).click();
    await form.waitFor({ state: 'detached', timeout: 30_000 });
    await settled();
  }

  /**
   * Che cosa mostra la pagina quando un'attesa scade (giro 737): indirizzo, chi è entrato, il
   * pulsante premuto, i messaggi e le chiamate al servizio partite dal momento `since` (di
   * `performance.now()` nella pagina), con l'esito e il tempo.
   */
  async function pageState(since: number, button: RegExp) {
    return f.evaluate(
      async ({ since, button }) => {
        type Call = { at: number; what: string };
        const calls = ((window as Window & { __chiamate?: Call[] }).__chiamate ?? [])
          .filter((c) => c.at >= since)
          .map((c) => c.what);
        const me = (await fetch('/api/io')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)) as { nome: string; ruoli: { codice: string }[] } | null;
        const pressed = [...document.querySelectorAll('main button')].find((b) =>
          new RegExp(button).test(b.textContent?.trim() ?? ''),
        ) as HTMLButtonElement | undefined;
        const notes = [...document.querySelectorAll('.messaggio')].map((m) =>
          (m.textContent ?? '').trim().slice(0, 160),
        );
        return [
          `pagina: ${location.pathname}`,
          `utente: ${me ? `${me.nome} (${me.ruoli.map((r) => r.codice).join(', ')})` : 'nessuno'}`,
          `pulsante: ${pressed ? `«${pressed.textContent?.trim()}»${pressed.disabled ? ', spento' : ''}` : 'non c’è'}`,
          `messaggi: ${notes.join(' | ') || 'nessuno'}`,
          `chiamate dopo il clic: ${calls.join('; ') || 'nessuna'}`,
        ].join('\n');
      },
      { since, button: button.source },
    );
  }

  /** Un cambio di pagina dell'interfaccia, senza ricaricare (ricaricare riparte da capo). */
  const go = (path: string) =>
    f.evaluate((p) => {
      history.pushState({}, '', p);
      dispatchEvent(new PopStateEvent('popstate'));
    }, path);

  /**
   * La ricetta da capo nella pagina di un paziente (D68, D400): si passa dall'elenco dei pazienti,
   * così la pagina della ricetta si monta di nuovo e legge la ricetta ricordata di quel paziente;
   * con il titolo in vista si sa se c'è da ricominciare.
   */
  async function freshPrescription(id: string, page: 'ricetta' | 'specialistica') {
    const title = f.getByRole('heading', {
      level: 1,
      name: page === 'ricetta' ? 'Nuova ricetta' : 'Ricetta specialistica',
    });
    await go('/pazienti');
    await title.waitFor({ state: 'detached' });
    await go(`/pazienti/${id}/${page}`);
    await title.waitFor();
    const restart = f.getByRole('button', { name: /Nuova ricetta da capo|Ricomincia/ });
    if (await restart.count()) await restart.click();
    await restart.waitFor({ state: 'detached' });
    // La ricerca si scrive a pagina ferma, con gli elenchi della ricetta letti (giro 977) e senza
    // chiamate al servizio in corso o appena finite (giro 985).
    await settled();
    await quiet();
  }

  /**
   * Apre il riquadro della dimostrazione in uno stato noto (D241). Dopo un accesso il riquadro si
   * riduce da sé, entro un secondo: se è ancora aperto lo si riduce, poi lo si apre a mano, e
   * aperto a mano non si richiude da sé mentre lo si legge.
   *
   * Ridotto, il riquadro è un pulsante in fondo alla pagina, nel piede: mentre le sezioni della
   * pagina arrivano, scende con loro. Se scende fra la pressione e il rilascio, il clic non arriva
   * (D242): è successo con WebKit nella CI subito dopo un accesso, mentre «Oggi» finiva di caricarsi
   * (giro 748). Si clicca a pulsante fermo e, se il riquadro non si apre, si clicca di nuovo.
   */
  async function openPanel() {
    const opener = f.locator('button.dimo-apri');
    const panel = f.locator('#dimostrazione');
    if (!(await opener.count()))
      await panel
        .getByRole('button', { name: 'Riduci il riquadro della dimostrazione' })
        .click({ timeout: 5_000 })
        // Se intanto si è ridotto da sé, il pulsante non c'è più: va bene lo stesso.
        .catch(() => undefined);
    for (let attempt = 1; ; attempt++) {
      await still(opener);
      await opener.click();
      // Aperto, il riquadro prende il posto del pulsante: se il pulsante resta, il clic non è arrivato.
      const opened = await opener.waitFor({ state: 'detached', timeout: 5_000 }).then(
        () => true,
        () => false,
      );
      if (opened) break;
      if (attempt === 3)
        throw new Error('Il riquadro della dimostrazione non si apre: tre clic non sono arrivati');
    }
    await panel.getByRole('heading', { level: 2, name: 'Dimostrazione' }).waitFor();
    return panel;
  }

  /** Aspetta che l'elemento resti fermo per 300 ms, al massimo 5 secondi; poi si va avanti comunque. */
  async function still(item: Locator) {
    let last = '';
    let since = Date.now();
    for (const end = Date.now() + 5_000; Date.now() < end;) {
      const box = JSON.stringify(await item.boundingBox({ timeout: 1_000 }).catch(() => null));
      if (box !== last) [last, since] = [box, Date.now()];
      else if (Date.now() - since >= 300) return;
      await page.waitForTimeout(50);
    }
  }

  /**
   * Il codice del secondo fattore nel riquadro aperto, per questo utente e diverso da quello che ha
   * già usato (lo stesso codice non vale due volte).
   */
  async function codeFor(username: string) {
    await openPanel();
    const line = f.locator('#dimostrazione p', { hasText: `Codice per ${username}:` });
    for (let i = 0; i < 80; i++) {
      if (await line.count()) {
        const code = (await line.locator('.dimo-codice').innerText()).replace(/\s/g, '');
        if (/^\d{6}$/.test(code) && code !== lastCode.get(username)) {
          lastCode.set(username, code);
          return code;
        }
      }
      await page.waitForTimeout(500);
    }
    throw new Error(`Nessun codice nuovo per ${username}`);
  }

  /**
   * Legge nel riquadro della dimostrazione, che dopo l'accesso si riduce da sé: lo apre, legge, e lo
   * riduce di nuovo, perché aperto copre la pagina.
   */
  async function fromPanel<T>(read: (panel: Locator) => Promise<T>): Promise<T> {
    const panel = await openPanel();
    const value = await read(panel);
    await panel.getByRole('button', { name: 'Riduci il riquadro della dimostrazione' }).click();
    await f.locator('button.dimo-apri').waitFor();
    return value;
  }

  /** L'accesso; `typed` è il nome utente come lo scrive chi prova, anche con le maiuscole. */
  async function login(username: string, typed = username) {
    // «Esci» sta nel menu che si apre col clic sul nome, in alto a destra (D244).
    const userMenu = f.locator('.utente-apri');
    if (await userMenu.count()) {
      // Il riquadro aperto da sé (telefono, scanner del PC) copre il nome: prima si riduce.
      const reduce = f.getByRole('button', { name: 'Riduci il riquadro della dimostrazione' });
      if (await reduce.count()) await reduce.click();
      await userMenu.click();
      await f.getByRole('button', { name: 'Esci', exact: true }).click();
      await f.getByLabel('Nome utente', { exact: true }).waitFor();
    }
    // Dopo l'accesso il programma torna alla pagina di prima: si riparte da «Oggi».
    await go('/');
    await f.getByLabel('Nome utente', { exact: true }).fill(typed);
    await f.getByLabel('Password').fill(PASSWORD);
    await f.getByLabel('Postazione').fill('Ambulatorio');
    await f.getByRole('button', { name: 'Continua' }).click();
    await f.getByLabel('Codice a 6 cifre').waitFor();
    await f.getByLabel('Codice a 6 cifre').fill(await codeFor(username));
    await f.getByLabel('Codice a 6 cifre').press('Enter');
    await f.getByRole('heading', { level: 1, name: 'Oggi' }).waitFor({ timeout: 30_000 });
  }

  const viewer = () => f.locator('#dimo-visore');

  /** I file salvati con la capacità finta e le richieste di salvataggio (D409). */
  const saveLog = () =>
    f.evaluate(() => {
      const w = window as unknown as SaveLog;
      return { salvati: w.salvataggi, richieste: w.richiesteSalvataggio };
    });
  const saveMode = (mode: SaveLog['modoSalvataggio']) =>
    f.evaluate((m) => {
      (window as unknown as SaveLog).modoSalvataggio = m;
    }, mode);
  /** Il file che il clic fa salvare. */
  async function savedBy(click: () => Promise<void>) {
    const before = (await saveLog()).salvati.length;
    await click();
    await f.waitForFunction((n) => (window as unknown as SaveLog).salvataggi.length > n, before, {
      timeout: 30_000,
    });
    return (await saveLog()).salvati.at(-1)!;
  }
  async function closeViewer() {
    await viewer().getByRole('button', { name: 'Chiudi' }).click();
    await viewer().waitFor({ state: 'detached' });
  }

  /** Un paziente del medico per nome e cognome, dall'elenco del servizio. */
  async function patientOf(name: string) {
    return f.evaluate(async (wanted) => {
      const list = (await (await fetch('/api/pazienti')).json()) as {
        pazienti: { id: string; nome: string; cognome: string }[];
      };
      return list.pazienti.find((p) => `${p.nome} ${p.cognome}` === wanted) ?? null;
    }, name);
  }

  async function patientId(name: string) {
    return (await patientOf(name))?.id ?? null;
  }

  /** I due cambi di medico che l'anagrafe simulata ha mandato (D227, D229): uno da spostare, uno no. */
  async function doctorChanges() {
    const [, moving, kept, colleague] =
      /la scelta di (.+) e di (.+) per la collega (.+): il cambio di medico/.exec(
        await fromPanel((p) => p.getByRole('region', { name: registryHints }).innerText()),
      )!;
    return { moving: moving!, kept: kept!, colleague: colleague! };
  }

  /** I cambi di medico ancora da decidere e in arrivo, per l'utente entrato, dal servizio. */
  async function pendingChanges() {
    return f.evaluate(async () => {
      type Change = { paziente: { nome: string; cognome: string } };
      const r = (await (await fetch('/api/anagrafe/cambi-medico')).json()) as {
        daDecidere: Change[];
        inArrivo: Change[];
      };
      const names = (l: Change[]) => l.map((c) => `${c.paziente.nome} ${c.paziente.cognome}`);
      return { daDecidere: names(r.daDecidere), inArrivo: names(r.inArrivo) };
    });
  }

  /** Il paziente dell'altro studio dell'AFT e il suo codice fiscale, dal riquadro. */
  async function aftPatient() {
    return fromPanel(async (p) => {
      const region = p.getByRole('region', { name: 'AFT', exact: true });
      const text = await region.innerText();
      const [, name] = /si consulta la scheda di (.+), che ha/.exec(text)!;
      return { name: name!, fiscalCode: (await region.locator('code').innerText()).trim() };
    });
  }

  /** Nessuna violazione WCAG 2.2 A e AA trovata da axe-core, nel documento della dimostrazione. */
  async function expectAccessible(where: string) {
    await f.addScriptTag({ content: AXE });
    const violations = await f.evaluate(async (tags) => {
      const axe = (
        window as unknown as {
          axe: {
            run: (
              c: unknown,
              o: unknown,
            ) => Promise<{
              violations: { id: string; help: string; nodes: { target: string[] }[] }[];
            }>;
          };
        }
      ).axe;
      const r = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
      return r.violations.map(
        (v) => `${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      );
    }, WCAG_TAGS);
    expect(violations, where).toEqual([]);
  }

  /**
   * Il pulsante ridotto della dimostrazione sta dentro il piede, a destra, e non copre né le
   * scritte del piede né il contenuto sopra (richiesta di Simone del 23/11/2026): sul computer,
   * sul tablet in orizzontale e in verticale, con la pagina in fondo.
   */
  async function expectPillClear(where: string) {
    const reduce = f
      .locator('#dimostrazione')
      .getByRole('button', { name: 'Riduci il riquadro della dimostrazione' });
    if (await reduce.count()) await reduce.click();
    await f.locator('button.dimo-apri').waitFor();
    // Il pulsante dice di chi è il codice (suggerimento S5 dell'audit, D259).
    await f
      .locator('button.dimo-apri')
      .getByText(/^codice per medico: \d{3} \d{3}$/)
      .waitFor();
    for (const v of [
      { width: 1280, height: 900 },
      { width: 1024, height: 768 },
      { width: 820, height: 1180 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize(v);
      // Con la pagina in alto e a metà il pulsante non copre comandi del programma: dove la pagina
      // scorre, non le sta sopra (audit D259, «Aggiungi» coperto a 768×1024).
      for (const at of [0, 0.5]) {
        const under = await f.evaluate(async (at) => {
          const doc = document.scrollingElement!;
          scrollTo(0, (doc.scrollHeight - innerHeight) * at);
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const pill = document.querySelector('button.dimo-apri')!.getBoundingClientRect();
          // Di ogni comando conta la parte che si vede, tagliata dai riquadri che scorrono e dallo
          // schermo: un campo nascosto in fondo a un riquadro che scorre non è coperto (CI del
          // 24/11/2026, la scelta del promemoria sotto «In ricetta» a 1024×768).
          const seen = (e: Element) => {
            const r = e.getBoundingClientRect();
            let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
            for (
              let p = e.parentElement;
              p && p !== document.documentElement;
              p = p.parentElement
            ) {
              const s = getComputedStyle(p);
              if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
              const c = p.getBoundingClientRect();
              left = Math.max(left, c.left);
              top = Math.max(top, c.top);
              right = Math.min(right, c.right);
              bottom = Math.min(bottom, c.bottom);
            }
            return {
              left: Math.max(left, 0),
              top: Math.max(top, 0),
              right: Math.min(right, innerWidth),
              bottom: Math.min(bottom, innerHeight),
            };
          };
          return [...document.querySelectorAll('#root a, #root button, #root input, #root select')]
            .filter((e) => {
              const r = seen(e);
              return (
                r.right > r.left &&
                r.bottom > r.top &&
                r.left < pill.right &&
                r.right > pill.left &&
                r.top < pill.bottom &&
                r.bottom > pill.top
              );
            })
            .map((e) => (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 40));
        }, at);
        expect(under, `${where} a ${v.width}×${v.height}, pagina a ${at * 100}%`).toEqual([]);
      }
      const measure = () =>
        f.evaluate(async () => {
          scrollTo(0, document.scrollingElement!.scrollHeight);
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const pill = document.querySelector('button.dimo-apri')!.getBoundingClientRect();
          const footer = document.querySelector('.app-footer')!.getBoundingClientRect();
          const covered = [...document.querySelectorAll('.app-footer > *')]
            .map((e) => e.getBoundingClientRect())
            .filter(
              (r) =>
                r.left < pill.right &&
                r.right > pill.left &&
                r.top < pill.bottom &&
                r.bottom > pill.top,
            ).length;
          return {
            inside: pill.top >= footer.top - 0.5 && pill.bottom <= footer.bottom + 0.5,
            covered,
          };
        });
      // Dopo il cambio di misura la cornice può impaginare in ritardo (WebKit nella CI, 24/11/2026,
      // verde nell'altro giro dello stesso codice): si misura finché la pagina è ferma, al massimo
      // 5 secondi. Un pulsante davvero fuori dal piede resta fuori e la prova resta rossa.
      let m = await measure();
      for (const end = Date.now() + 5000; (!m.inside || m.covered > 0) && Date.now() < end;) {
        await page.waitForTimeout(200);
        m = await measure();
      }
      const at = `${where} a ${v.width}×${v.height}`;
      expect(m.inside, `${at}: il pulsante esce dal piede e copre il contenuto`).toBe(true);
      expect(m.covered, `${at}: il pulsante copre le scritte del piede`).toBe(0);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  /** Bersagli di almeno 44×44 px nelle parti della dimostrazione (riquadro, visore, conferma). */
  async function expectDemoTargets(selector: string, where: string) {
    const small = await f.evaluate(
      ({ selector, min }) => {
        const out: string[] = [];
        for (const root of document.querySelectorAll(selector))
          for (const el of root.querySelectorAll('a, button, input, select, textarea')) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (
              el.tagName === 'A' &&
              el.parentElement?.closest('p') &&
              getComputedStyle(el).display === 'inline'
            )
              continue;
            if (r.width < min - 0.5 || r.height < min - 0.5)
              out.push(
                `${el.tagName.toLowerCase()} «${(el.textContent ?? '').trim().slice(0, 30)}» ${Math.round(r.width)}×${Math.round(r.height)}`,
              );
          }
        return out;
      },
      { selector, min: MIN_TARGET },
    );
    expect(small, where).toEqual([]);
  }

  it('avvio: il programma parte nella cornice, con utenti e l’anagrafe simulata nel riquadro', async () => {
    expect(startMs).toBeLessThan(90_000);
    const panel = f.locator('#dimostrazione');
    for (const u of [
      'medico',
      'segreteria',
      'sostituto',
      'amministratore',
      'collega',
      'medico.aft',
    ])
      await panel.getByRole('cell', { name: u, exact: true }).waitFor();
    await panel
      .getByRole('region', { name: 'AFT', exact: true })
      .getByText(/che ha dato il consenso: codice fiscale/)
      .waitFor();
    const registrySim = panel.getByRole('region', { name: registryHints });
    await registrySim.getByText(/un nuovo assistito, .+, da registrare\./).waitFor();
    await expectAccessible('pagina di accesso con il riquadro');
    await expectDemoTargets('#dimostrazione', 'riquadro della dimostrazione');
  });

  it('anagrafe regionale: in Oggi le variazioni; il nuovo assistito si registra, l’ASL si conferma', async () => {
    const hints = f.locator('#dimostrazione').getByRole('region', { name: registryHints });
    const text = await hints.innerText();
    const newPatient = text.match(/un nuovo assistito, (.+), da registrare/)![1]!;
    const registry = text.match(/un’ASL diversa per (.+), da confermare/)![1]!;
    const deceased = text.match(/il decesso di (.+), da confermare/)![1]!;
    const exemption = text.match(/un’esenzione nuova per (.+);/)![1]!;
    const revoked = text.match(/la revoca di (.+);/)![1]!;
    await login('medico');
    // La revoca annunciata c'è davvero: il paziente era in carico e ora è revocato (audit 28).
    expect(
      await f.evaluate(async (wanted) => {
        const list = (await (await fetch('/api/pazienti')).json()) as {
          pazienti: { nome: string; cognome: string; stato: string }[];
        };
        return list.pazienti.find((p) => `${p.nome} ${p.cognome}` === wanted)?.stato ?? null;
      }, revoked),
    ).toBe('revoked');

    const changes = f.getByRole('region', { name: `Variazioni ${registryNames.from}` });
    await changes
      .getByText(`${capitalized(registryNames.the)} segnala il decesso di ${deceased}`, {
        exact: false,
      })
      .waitFor();
    await changes.getByRole('link', { name: exemption }).first().waitFor();
    await changes
      .getByText(/ – Esenzione 013 .*\(nuova, /)
      .first()
      .waitFor();

    const news = f.getByRole('region', { name: `Nuovi assistiti ${registryNames.in}` });
    await news.getByRole('button', { name: `Registra ${newPatient}` }).click();
    await news.getByText(`${newPatient}: registrato con i dati ${registryNames.of}.`).waitFor();

    // L'anagrafica diversa: l'ASL dell'anagrafe si usa con un clic, dai dati amministrativi.
    // Una sezione alla volta (D244): «#anagrafe» apre quella dell'anagrafe regionale.
    await go(`/pazienti/${await patientId(registry)}/amministrazione#anagrafe`);
    const section = f.getByRole('region', { name: `${registryNames.name}, anagrafe regionale` });
    await section
      .getByRole('heading', { name: `Anagrafica diversa ${registryNames.in}, da confermare` })
      .waitFor();
    await section
      .getByRole('button', { name: `Usa il dato ${registryNames.of}: ASL di assistenza` })
      .click();
    await section.getByText(`ASL di assistenza: ora c’è il dato ${registryNames.of}.`).waitFor();
    // Un controllo a mano: nulla di nuovo nell'anagrafe.
    await section.getByRole('button', { name: `Aggiorna ${registryNames.from}` }).click();
    await section.getByText(`Aggiornato ${registryNames.from}`, { exact: false }).waitFor();
  });

  it('Oggi: lo scadenzario del medico, i presidi e le esenzioni in scadenza (D314)', async () => {
    await go('/');
    const deadlines = f.getByRole('region', { name: 'Scadenzario' });
    const weight = deadlines
      .locator('.agenda-voce')
      .filter({ hasText: 'Ricontrollare il peso dopo la dieta' });
    await weight.locator('.agenda-ora', { hasText: 'Oggi' }).waitFor();
    // Quello di tre giorni fa, non ancora fatto, c'è ancora.
    await deadlines
      .locator('.agenda-voce')
      .filter({ hasText: 'da richiamare per l’esito degli esami' })
      .waitFor();
    await weight.getByRole('button', { name: /^Fatto ?il promemoria di / }).click();
    await weight.waitFor({ state: 'detached' });
    // I presidi: uno finito da rinnovare, uno vicino alla fine; l'esenzione che scade.
    await f
      .getByText(/Strisce reattive dimostrative per la glicemia, finito il .+, da rinnovare/)
      .waitFor();
    await f.getByText(/Lancette pungidito dimostrative, finisce il /).waitFor();
    await f
      .getByRole('heading', { name: 'Esenzioni in scadenza' })
      .locator('xpath=following-sibling::ul[1]')
      .getByText(/DEMO.*scade il /)
      .waitFor();
  });

  it('dati amministrativi: genitori, tutori e familiari, con chi rappresenta il paziente (D316)', async () => {
    // Da Oggi, all'esenzione che scade: quel paziente ha un amministratore di sostegno con la
    // rappresentanza in ambito sanitario, nella fascia con il telefono.
    await go('/');
    await f
      .getByRole('heading', { name: 'Esenzioni in scadenza' })
      .locator('xpath=following-sibling::ul[1]')
      .locator('li', { hasText: /DEMO/ })
      .getByRole('link')
      .first()
      .click();
    const pill = f.getByText(
      'Rappresentante: Laura Esempio (amministratore di sostegno) · 000 0000032',
    );
    await pill.waitFor();
    // La pillola non si taglia: il telefono, in fondo, si legge per intero.
    expect(await pill.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const id = /\/pazienti\/([^/]+)/.exec(await f.evaluate(() => location.pathname))![1]!;
    await go(`/pazienti/${id}/amministrazione#familiari`);
    const section = f.getByRole('region', { name: 'Genitori, tutori e familiari' });
    const ads = section.locator('.familiare', {
      hasText: 'Laura Esempio (amministratore di sostegno)',
    });
    await ads.getByText('Rappresenta il paziente').waitFor();
    await ads.getByText(/L\. 219\/2017, art\. 3, c\. 4/).waitFor();
    await ads.getByText('Provvedimento: Decreto di nomina dimostrativo').waitFor();
  });

  it('privacy: l’informativa dello studio e il modulo del consenso, nel visore (D317)', async () => {
    const id = (await patients())[0]!.id;
    await go(`/pazienti/${id}/privacy`);
    const notices = f.getByRole('list', { name: 'Informative da consegnare' });
    // I testi d'esempio della dimostrazione; quella sull'AFT non è scritta.
    await notices.getByText(/«Informativa dello studio \(esempio\)», versione del/).waitFor();
    await notices.getByText(/non ancora scritta dallo studio/).waitFor();
    await notices.getByRole('button', { name: /Stampa\s*Informativa dello studio/ }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();
    // Un consenso registrato, poi il suo modulo.
    await f
      .getByLabel('Consenso', { exact: true })
      .selectOption({ label: 'Fascicolo: consultazione per finalità di cura' });
    await f.getByRole('button', { name: 'Registra il consenso' }).click();
    await f.getByText('Consenso registrato.').waitFor();
    await f
      .getByRole('table', { name: 'Consensi del Fascicolo in vigore' })
      .getByRole('button', {
        name: /Stampa il modulo\s*Fascicolo: consultazione per finalità di cura/,
      })
      .click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();
  });

  it('cartella: la nota del paziente, l’evidenza nel diario, la cronologia per problema (D315)', async () => {
    // Dal promemoria della telefonata, in Oggi, alle voci del paziente.
    await go('/');
    const call = f
      .getByRole('region', { name: 'Scadenzario' })
      .locator('.agenda-voce')
      .filter({ hasText: 'da richiamare per l’esito degli esami' });
    // Il testo breve di Oggi ha l'evidenza del diario.
    await call.locator('mark.evidenza', { hasText: 'da richiamare' }).waitFor();
    await call.getByRole('link').first().click();
    const entry = f.locator('.voce').filter({ hasText: 'Telefonata dimostrativa' });
    await entry.locator('mark.evidenza', { hasText: 'da richiamare' }).waitFor();
    await entry.locator('strong', { hasText: 'esami' }).waitFor();
    await entry.locator('.problemi-collegati').waitFor();
    const id = /\/pazienti\/([^/]+)\//.exec(await f.evaluate(() => location.pathname))![1]!;
    // La nota del paziente, con l'evidenza e la versione di prima.
    await go(`/pazienti/${id}`);
    const note = f.getByRole('region', { name: 'Nota sul paziente' });
    await note.locator('mark.evidenza', { hasText: 'dopo le 18' }).waitFor();
    await note.getByText('Versioni precedenti (1)').waitFor();
    // La cronologia a gruppi per problema: la telefonata sta sotto il suo problema.
    const chronology = f.getByRole('region', { name: 'Cronologia' });
    await chronology.getByLabel('Ordina').selectOption('problema');
    const groups = chronology.locator('section').filter({ hasText: 'Telefonata dimostrativa' });
    await groups.first().waitFor();
    const names = await groups.locator('h3').allInnerTexts();
    expect(names.some((n) => !n.startsWith('Senza problema collegato'))).toBe(true);
  });

  it('ricetta: accesso regionale con SPID simulato, firma e invio, promemoria su A5 nel visore', async () => {
    await go('/profilo/credenziali');
    await f.getByRole('button', { name: 'Entra con SPID o CIE' }).click();
    await viewer().locator('button[value="spid"]').click();
    await viewer().waitFor({ state: 'detached' });
    await f
      .getByText(/Attivo fino a/)
      .first()
      .waitFor();
    const ts = f.getByRole('region', { name: 'Sistema TS' });
    await ts.getByRole('button', { name: 'Chiedi il codice' }).click();
    await ts.getByText(/Ambiente di prova/).waitFor();
    await ts.getByRole('button', { name: 'Attiva' }).click();
    await f.getByText('Codice di sessione attivo.').waitFor();

    await go('/ricette');
    await f.getByRole('button', { name: 'Firma e invia' }).first().click();
    await f
      .getByText(/Ricetta inviata per/)
      .first()
      .waitFor({ timeout: 30_000 });
    await f
      .getByText(/^Carta A5 orizzontale\./)
      .first()
      .waitFor();
    await f.getByRole('link', { name: 'Promemoria (PDF)' }).first().click();
    const canvas = viewer().locator('canvas').first();
    await canvas.waitFor({ timeout: 30_000 });
    const ratio = await canvas.evaluate((c: HTMLCanvasElement) => c.width / c.height);
    expect(ratio).toBeCloseTo(210 / 148, 1);
    await expectAccessible('promemoria nel visore');
    await expectDemoTargets('#dimo-visore', 'visore');
    // «Scarica» nel visore salva il PDF, con la conferma di claude.ai (D409).
    const pdf = await savedBy(() =>
      viewer()
        .getByRole('button', { name: /^Scarica / })
        .click(),
    );
    expect(pdf.nome).toMatch(/\.pdf$/);
    expect(pdf.inizio.startsWith('%PDF')).toBe(true);
    await viewer().getByText(`File salvato: ${pdf.nome}.`).waitFor();
    await closeViewer();
  });

  it('certificato di malattia: controllato, inviato, copia per il lavoratore nel visore', async () => {
    // Un adulto in età da lavoro.
    const id = (await patients()).find(
      (p) => p.dataNascita >= '1966-01-01' && p.dataNascita <= '1996-12-31',
    )!.id;
    await go(`/pazienti/${id}/certificati`);
    await f.getByRole('heading', { level: 1, name: 'Certificati di malattia' }).waitFor();
    await f.getByRole('button', { name: 'Nuovo certificato' }).click();
    const end = studioDay(2);
    await f.getByLabel('Prognosi a tutto il').fill(end);
    await f.getByLabel('Codice ICD-9-CM').fill('487.1');
    await f.getByLabel('Diagnosi', { exact: true }).fill('Sindrome influenzale (dimostrazione)');
    await f.getByRole('button', { name: 'Salva e controlla' }).click();
    await f.getByText('Nessun problema nei controlli: si può inviare.').waitFor();
    await f.getByRole('button', { name: 'Firma e invia all’INPS' }).click();
    const card = f.locator('.scheda-certificato').filter({ hasText: 'Inviato' }).first();
    await card.getByText(/protocollo SIM\d+/).waitFor({ timeout: 30_000 });
    await card.getByRole('link', { name: 'Copia per il lavoratore (PDF)' }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();
  });

  it('certificato di infortunio (D318, D319): controllato con le tabelle dell’INAIL, file per l’INAIL, copia nel visore, invio dal programma', async () => {
    // Un adulto in età da lavoro: nato in un comune immaginario, che le tabelle d'esempio hanno.
    const id = (await patients()).find(
      (p) => p.dataNascita >= '1966-01-01' && p.dataNascita <= '1996-12-31',
    )!.id;
    await go(`/pazienti/${id}/infortuni`);
    await f
      .getByRole('heading', { level: 1, name: 'Certificati di infortunio sul lavoro' })
      .waitFor();
    await f.getByRole('button', { name: 'Nuovo certificato di infortunio' }).click();
    const form = f.getByRole('form', { name: /^Certificato \d+ · primo$/ });
    await form.waitFor();
    const identifier = /^Certificato (\d+)/.exec(
      (await form.getByRole('heading', { level: 2 }).innerText()).trim(),
    )![1]!;
    const today = studioDay();
    const pick = async (scope: typeof form, label: string, text: string, town: string) => {
      const search = scope.getByLabel(`${label}: nome del comune`);
      if (!(await search.count())) {
        await scope.getByRole('button', { name: `Cambia ${label.toLowerCase()}` }).click();
      }
      await scope.getByLabel(`${label}: nome del comune`).fill(text);
      await scope.getByRole('button', { name: `Usa ${town}` }).click();
    };
    await pick(form, 'Comune della visita', 'torin', 'TORINO');
    const event = form.getByRole('group', { name: 'Evento, come dichiarato dal lavoratore' });
    await event.getByLabel('Data dell’evento').fill(today);
    await event.getByLabel('Luogo dell’evento', { exact: true }).fill('Magazzino (dimostrazione)');
    await pick(event, 'Comune dell’evento', 'torin', 'TORINO');
    await event.getByLabel('Cause e circostanze').fill('Caduta da una scala (dimostrazione)');
    const health = form.getByRole('group', { name: 'Dati sanitari' });
    await health.getByLabel('Esame obiettivo').fill('Tumefazione della caviglia (dimostrazione)');
    await health.getByLabel('Diagnosi').fill('Distorsione della caviglia (dimostrazione)');
    await health.getByLabel('Periodo').check();
    await health.getByLabel('Fine della prognosi').fill(today);
    const worker = form.getByRole('group', { name: 'Lavoratore', exact: true });
    await worker.getByText(/^COMUNE IMMAGINARIO \d+$/).waitFor();
    await worker.getByLabel('Cittadinanza: nome o codice').fill('ital');
    await worker.getByRole('button', { name: 'Usa ITALIANA' }).click();
    // La residenza a Torino, con il CAP e l'ASL delle tabelle d'esempio.
    const residence = worker.getByRole('group', { name: 'Residenza', exact: true });
    await pick(residence, 'Comune di residenza', 'torin', 'TORINO');
    // I CAP del comune arrivano dopo la scelta: il campo diventa una scelta fra quelli del comune.
    await expect
      .poll(() => residence.getByLabel('CAP').evaluate((el) => el.tagName))
      .toBe('SELECT');
    await residence.getByLabel('CAP').selectOption('10121');
    await expect.poll(() => residence.getByLabel('ASL').inputValue()).toBe('TO301');
    await residence.getByLabel('Via o piazza').fill('Via della Dimostrazione');
    await residence.getByLabel('Numero civico').fill('1');
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    await form
      .getByText('Salvato. Nessun problema nei controlli: si può mettere nel file per l’INAIL.')
      .waitFor({ timeout: 30_000 });
    await saveAndClose(form);
    // La scheda per identificativo: lo stato cambia, l'identificativo resta.
    const card = f.locator('.scheda-certificato').filter({
      has: f.getByRole('heading', { name: new RegExp(`identificativo ${identifier}$`) }),
    });
    await card.getByRole('button', { name: 'Prepara il file per l’INAIL' }).click();
    await card.getByText('Nel file per l’INAIL', { exact: true }).waitFor({ timeout: 30_000 });
    // La copia per il lavoratore, nel visore.
    await card.getByRole('link', { name: 'Copia per il lavoratore (PDF)' }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();

    // L'invio dal programma (D319): la sessione con l'INAIL del simulatore, il profilo, poi il
    // certificato riaperto parte dal programma e torna con il protocollo.
    const panel = f.getByRole('region', { name: 'Invio dal programma all’INAIL' });
    await panel.getByRole('button', { name: 'Chiedi il codice per l’INAIL' }).click();
    await expect
      .poll(() => panel.getByLabel('Codice ricevuto per email').inputValue(), { timeout: 30_000 })
      .not.toBe('');
    await panel.getByRole('button', { name: 'Apri la sessione' }).click();
    await panel.getByText('Sessione aperta').waitFor({ timeout: 30_000 });
    await panel.getByLabel(/convenzionato con il Servizio sanitario$/).check();
    await card.getByRole('button', { name: 'Riapri per correggere' }).click();
    await card.getByText('Bozza', { exact: true }).waitFor({ timeout: 30_000 });
    await card.getByRole('button', { name: 'Invia all’INAIL' }).click();
    await card
      .getByText(/^Inviato all’INAIL: protocollo E\.INAIL\.99999\./)
      .waitFor({ timeout: 30_000 });
    await card.getByText('Inviato', { exact: true }).waitFor();
  });

  it('certificato di malattia professionale (D320): elenco dell’art. 139 da controllare, scheda nel visore, numero dell’INAIL e denuncia', async () => {
    // Un adulto in età da lavoro, come per l'infortunio.
    const id = (await patients()).find(
      (p) => p.dataNascita >= '1966-01-01' && p.dataNascita <= '1996-12-31',
    )!.id;
    await go(`/pazienti/${id}/malattie-professionali`);
    await f
      .getByRole('heading', { level: 1, name: 'Certificati di malattia professionale' })
      .waitFor();
    await f.getByRole('button', { name: 'Nuovo certificato di malattia professionale' }).click();
    const form = f.getByRole('form', { name: 'Certificato di malattia professionale · primo' });
    await form.waitFor();
    const today = studioDay();
    const day = today.split('-').reverse().join('/');
    const pick = async (scope: typeof form, label: string, text: string, town: string) => {
      const search = scope.getByLabel(`${label}: nome del comune`);
      if (!(await search.count())) {
        await scope.getByRole('button', { name: `Cambia ${label.toLowerCase()}` }).click();
      }
      await scope.getByLabel(`${label}: nome del comune`).fill(text);
      await scope.getByRole('button', { name: `Usa ${town}` }).click();
    };
    await pick(form, 'Comune del rilascio', 'torin', 'TORINO');
    const worker = form.getByRole('group', { name: 'Lavoratore', exact: true });
    await worker.getByText(/^COMUNE IMMAGINARIO \d+$/).waitFor();
    await worker.getByLabel('Cittadinanza: nome o codice').fill('ital');
    await worker.getByRole('button', { name: 'Usa ITALIANA' }).click();
    const residence = worker.getByRole('group', { name: 'Residenza', exact: true });
    await pick(residence, 'Comune di residenza', 'torin', 'TORINO');
    await expect
      .poll(() => residence.getByLabel('CAP').evaluate((el) => el.tagName))
      .toBe('SELECT');
    await residence.getByLabel('CAP').selectOption('10121');
    await expect.poll(() => residence.getByLabel('ASL').inputValue()).toBe('TO301');
    await residence.getByLabel('Via o piazza').fill('Via della Dimostrazione');
    await residence.getByLabel('Numero civico').fill('1');

    const job = form.getByRole('group', { name: 'Ultimo o attuale datore di lavoro' });
    await job.getByLabel('Cognome e nome o ragione sociale').fill('Officina (dimostrazione)');
    await job.getByLabel('Dal').fill('2001-03-01');
    await pick(job, 'Comune della sede', 'torin', 'TORINO');
    await job.getByLabel('Settore lavorativo').selectOption('industria');
    await job.getByLabel('Sotto-settore').fill('Fabbricazione di prodotti in metallo');
    await job.getByLabel('Attività lavorativa o mansione').fill('Saldatore');

    // L'elenco dell'art. 139 c'è anche se nessuno l'ha ancora controllato: è la copia della
    // dimostrazione (D236, D320).
    const disease = form.getByRole('group', { name: 'Malattia professionale' });
    await disease.getByLabel('Cerca nell’elenco dell’art. 139').fill('rumore');
    await disease.getByRole('button', { name: 'Cerca' }).click();
    await disease
      .getByRole('listitem')
      .filter({ hasText: 'IPOACUSIA PERCETTIVA BILATERALE' })
      .getByRole('button', { name: 'Aggiungi al certificato' })
      .click({ timeout: 30_000 });
    await expect
      .poll(() =>
        disease
          .getByRole('group', { name: /^Malattia 1 · Lista I/ })
          .getByLabel('Codice identificativo')
          .inputValue(),
      )
      .toBe('I.2.01.');
    await form.getByLabel('Senza prognosi').check();
    await form
      .getByLabel('Esame obiettivo, con particolare riferimento alla malattia')
      .fill('Deficit percettivo bilaterale (dimostrazione)');
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    await form
      .getByText(
        'Salvato. Nessun problema nei controlli: si può compilare sul servizio online dell’INAIL con la scheda.',
      )
      .waitFor({ timeout: 30_000 });
    await saveAndClose(form);

    const card = f
      .locator('.scheda-certificato')
      .filter({ has: f.getByRole('heading', { name: `Primo · rilascio del ${day}` }) })
      .filter({ hasText: 'IPOACUSIA PERCETTIVA BILATERALE' });
    // La scheda per il servizio online, nel visore.
    await card.getByRole('link', { name: 'Scheda per il servizio dell’INAIL (PDF)' }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();

    // Il numero dato dal servizio online, poi la denuncia all'ASL e all'Ispettorato.
    await card.getByLabel('Numero del certificato').fill('MP-DIMOSTRAZIONE-1');
    await card.getByLabel('Inviato il').fill(today);
    await card.getByRole('button', { name: 'Segna il numero' }).click();
    await card
      .getByText('Registrato: il certificato è inviato all’INAIL e non si modifica più.')
      .waitFor({ timeout: 30_000 });
    const art139 = card.getByRole('group', {
      name: 'Denuncia dell’art. 139 all’ASL e all’Ispettorato del lavoro',
    });
    await art139.getByLabel('Inviata il').fill(today);
    await art139.getByLabel('A chi').fill('ASL e Ispettorato (dimostrazione)');
    await art139.getByRole('button', { name: 'Registra la denuncia' }).click();
    await card.getByText('Denuncia registrata.').waitFor({ timeout: 30_000 });
  });

  it('Mod. 500 dell’INAIL (D321): il modulo ufficiale compilato, nel visore e nella cartella', async () => {
    const id = (await patients()).find(
      (p) => p.dataNascita >= '1966-01-01' && p.dataNascita <= '1996-12-31',
    )!.id;
    await go(`/pazienti/${id}/certificati-modelli`);
    await f.getByRole('heading', { level: 1, name: 'Altri certificati' }).waitFor();
    await f.getByLabel('Modello').selectOption('mod-500-medico');
    // Date nel passato, contate da oggi: il modulo non accetta date dopo il rilascio.
    const ago = (days: number) => studioDay(-days);
    await f
      .getByRole('group', { name: /^Prestazione/ })
      .getByLabel('Prestazione una tantum')
      .check();
    await f.getByLabel('Infortunio avvenuto il').fill(ago(120));
    await f.getByLabel('Data della prima visita').fill(ago(120));
    await f
      .getByLabel('Struttura dove è stata effettuata la prima visita')
      .fill('Pronto soccorso (dimostrazione)');
    await f.getByLabel('Data della guarigione clinica').fill(ago(10));
    await f
      .getByLabel('Esame obiettivo e diagnosi')
      .fill('Esame obiettivo e diagnosi (dimostrazione)');
    await f
      .getByLabel('Descrizione dei postumi invalidanti conseguenti all’evento')
      .fill('Postumi (dimostrazione)');
    await f
      .getByLabel('Valutazione medico legale dei postumi (%)')
      .fill('10 per cento (dimostrazione)');
    await f
      .getByRole('group', { name: /^Sono presenti esiti di altre lesioni/ })
      .getByLabel('NO', { exact: true })
      .check();
    await f
      .getByRole('group', { name: /^Invalidità riconosciute/ })
      .getByLabel('NO', { exact: true })
      .check();
    // Il PDF ufficiale dell'INAIL, compilato, nel visore.
    await f.getByRole('button', { name: 'Anteprima (PDF)' }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();
    await f.getByRole('button', { name: 'Rilascia il certificato' }).click();
    await f
      .getByText('Certificato rilasciato: è nella cartella, da stampare e firmare.')
      .waitFor({ timeout: 30_000 });
    const item = f.locator('.voce').filter({ hasText: 'Mod. 500' }).first();
    await item.getByText('Modello ufficiale, sul modulo dell’ente').waitFor();
    await item.getByRole('link', { name: /PDF/ }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();
  });

  // Dopo le credenziali dei servizi (accesso regionale e codice del Sistema TS): il certificato si
  // rimanda all'INPS.
  it('invii senza risposta: la ricetta arrivata con il promemoria; il certificato non arrivato, rimandato', async () => {
    const name = await fromPanel(async (p) => {
      const text = await p.getByRole('region', { name: 'Invii senza risposta' }).innerText();
      return /certificato di malattia di (.+), firmati da/.exec(text)![1]!;
    });
    // In Oggi il conto, che porta alla coda nella pagina Ricette: due ricette, una per la ricetta
    // rossa (D270).
    await go('/');
    await f.getByRole('link', { name: /^Invii senza risposta\s*2$/ }).click();
    const section = f.getByRole('region', { name: 'Invii senza risposta' });
    const group = section.locator('li.riquadro', {
      has: f.getByRole('link', { name, exact: true }),
    });
    const form = group.getByRole('form', { name: 'La ricetta è arrivata' });
    // Se il modulo non compare, l'errore dice che cosa mostra la sezione, che cosa risponde il
    // servizio e che ora è nella pagina (D234): con WebKit una volta non è comparso, senza dire
    // perché (D239). Nella #37 la sezione non c'era proprio: ora l'errore dice anche dove è la
    // pagina e che cosa mostra, per capire se il clic in Oggi non ha portato alla pagina Ricette
    // (D262).
    await form.waitFor({ timeout: 30_000 }).catch(async (err: unknown) => {
      const shown = await section
        .innerText({ timeout: 2_000 })
        .catch(() => '(sezione non trovata)');
      const answer = await f
        .evaluate(async () => {
          const res = await fetch('/api/ricette/senza-risposta');
          return `${res.status} ${await res.text()}`;
        })
        .catch((e: unknown) => String(e));
      const now = await f.evaluate(() => new Date().toISOString()).catch(() => '?');
      const where = await f.evaluate(() => location.pathname + location.hash).catch(() => '?');
      const page = await f
        .locator('main')
        .innerText({ timeout: 2_000 })
        .then((text) => text.slice(0, 600))
        .catch(() => '(pagina senza contenuto)');
      throw new Error(
        `Il modulo «La ricetta è arrivata» non è comparso per ${name}. Ora nella pagina: ${now}, indirizzo ${where}.\nLa sezione mostra:\n${shown}\nLa pagina mostra:\n${page}\nIl servizio risponde:\n${answer}`,
        { cause: err },
      );
    });
    await settled(group);
    await form.getByLabel(/Numero di ricetta/).fill('DIMO00000000001');
    await form.getByLabel(/Codice di autenticazione/).fill('DIMOAUT01');
    await settled(group);
    await form.getByRole('button', { name: /È arrivata/ }).click();
    // L'esito non si cambia dopo: si conferma prima di segnarlo (D239). Se la conferma non
    // compare, l'errore dice che cosa mostra il riquadro: un errore del modulo, o i campi vuoti
    // (D296).
    const confirm = group.getByRole('group', { name: 'Conferma dell’esito' });
    await confirm.waitFor({ timeout: 30_000 }).catch(async (err: unknown) => {
      const shown = await group.innerText({ timeout: 2_000 }).catch(() => '(riquadro non trovato)');
      const fields = await form
        .locator('input')
        .evaluateAll((inputs) => inputs.map((i) => `«${(i as HTMLInputElement).value}»`).join(', '))
        .catch(() => '(modulo non trovato)');
      throw new Error(
        `La conferma dell’esito non è comparsa per ${name}. Il riquadro mostra:\n${shown}\nI campi del modulo: ${fields}`,
        { cause: err },
      );
    });
    await confirm.getByRole('button', { name: 'Sì, confermo' }).click();
    await section.getByText('Ricetta segnata come arrivata. NRE DIMO00000000001').waitFor();
    await section.getByRole('link', { name: 'Promemoria (PDF)' }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();

    // Il certificato da Oggi (D324): il conto porta all'elenco, il nome alla cartella.
    await go('/');
    await f
      .getByRole('link', { name: /^Certificati di malattia da inviare all’INPS\s*\d+$/ })
      .click();
    await f
      .getByRole('listitem')
      .filter({ hasText: 'invio senza risposta' })
      .getByRole('link', { name, exact: true })
      .click();
    await f.getByRole('heading', { level: 1, name: 'Certificati di malattia' }).waitFor();
    await f.getByRole('button', { name: 'Non è arrivato: torna da inviare' }).click();
    await f
      .getByRole('group', { name: 'Conferma dell’esito' })
      .getByRole('button', { name: 'Sì, confermo' })
      .click();
    await f.getByText('Certificato di nuovo da inviare: si può rimandare all’INPS.').waitFor();
    const failed = f.locator('.scheda-certificato').filter({ hasText: /Non arrivato all’INPS/ });
    // Non arrivato: si può rimandare o, se la trasmissione resta impossibile, rilasciare su carta
    // (D325), con il motivo che parte dall'esito segnato.
    const paper = failed.getByRole('group', {
      name: 'Su carta, se la trasmissione non è possibile',
    });
    await expect(paper.getByLabel('Perché su carta').inputValue()).resolves.toMatch(
      /Non arrivato all’INPS/,
    );
    await failed.getByRole('button', { name: 'Riprova l’invio' }).click();
    const sent = f.locator('.scheda-certificato').filter({ hasText: 'Inviato' }).first();
    await sent.getByText(/protocollo SIM\d+/).waitFor({ timeout: 30_000 });
  });

  it('ricetta rossa (D270): dalla ricetta rimasta «in invio» al PDF sul modulo, poi in DPCM fino a «Accolta»', async () => {
    const name = await fromPanel(async (p) => {
      const text = await p.getByRole('region', { name: 'Invii senza risposta' }).innerText();
      return /Anche una ricetta di (.+) è rimasta/.exec(text)![1]!;
    });
    await go('/ricette#senza-risposta');
    const section = f.getByRole('region', { name: 'Invii senza risposta' });
    const group = section.locator('li.riquadro', {
      has: f.getByRole('link', { name, exact: true }),
    });
    await settled(group);
    await group.getByRole('button', { name: 'Stampa la ricetta rossa' }).click();
    // Se il modulo non si apre, l'errore dice che cosa mostra il riquadro (D295).
    const poligrafico = group.getByLabel(/Numero del modulo nella stampante/);
    await poligrafico.waitFor({ timeout: 30_000 }).catch(async (err: unknown) => {
      const shown = await group.innerText({ timeout: 2_000 }).catch(() => '(riquadro non trovato)');
      throw new Error(
        `Il modulo della ricetta rossa non si è aperto per ${name}.\nIl riquadro mostra:\n${shown}`,
        {
          cause: err,
        },
      );
    });
    await poligrafico.fill('010260000000101');
    // Anche qui la pagina ferma prima del clic (D295, D340). Se la ricetta rossa non risulta pronta,
    // l'errore dice che cosa c'è nella pagina e quali chiamate sono partite dopo il clic: con WebKit
    // è caduta una volta sulla #84 dicendo solo che l'attesa era scaduta.
    await settled(group);
    const clickedAt = await f.evaluate(() => performance.now());
    await group.getByRole('button', { name: 'Prepara la ricetta rossa' }).click();
    await group
      .getByText(/Ricetta rossa pronta sul modulo/)
      .waitFor({ timeout: 30_000 })
      .catch(async (err: unknown) => {
        throw new Error(
          `La ricetta rossa di ${name} non risulta pronta:\n${await pageState(clickedAt, /^Prepara la ricetta rossa/)}`,
          { cause: err },
        );
      });
    await expectAccessible('ricetta rossa pronta');
    await group.getByRole('link', { name: 'Stampa sul modulo (PDF)' }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();
    // La ricetta rossa si segue nella sua sezione: parte da sola; «Invia adesso» non aspetta il
    // giro della coda. Il servizio simulato risponde «in attesa» alla prima lettura dell'esito.
    const red = f.getByRole('region', { name: 'Ricette rosse in DPCM' });
    const item = red.locator('li.riquadro', { has: f.getByRole('link', { name, exact: true }) });
    await item.waitFor({ timeout: 30_000 });
    // Se non parte, l'errore dice che cosa mostra la sezione e che cosa risponde il servizio.
    const explain = async (err: unknown) => {
      const shown = await red.innerText({ timeout: 2_000 }).catch(() => '(sezione non trovata)');
      const answer = await f
        .evaluate(async () => {
          const res = await fetch('/api/ricette-rosse');
          return `${res.status} ${await res.text()}`;
        })
        .catch((e: unknown) => String(e));
      throw new Error(
        `La ricetta rossa di ${name} non è partita.\nLa sezione mostra:\n${shown}\nIl servizio risponde:\n${answer}`,
        { cause: err },
      );
    };
    // La parola dello stato, accanto al simbolo: la ricerca esatta ignora lo spazio fra i due.
    const sentOrAccepted = item
      .getByText('Mandata', { exact: true })
      .or(item.getByText('Accolta', { exact: true }));
    // Ogni «Invia adesso» legge l'esito una volta: la prima lettura dice «in attesa», la seconda
    // «accolta». Dopo il clic si aspetta la risposta: il pulsante torna attivo, o sparisce quando
    // non c'è più niente in corso.
    const sendNow = red.getByRole('button', { name: 'Invia adesso' });
    const accepted = item.getByText('Accolta', { exact: true });
    for (let i = 0; i < 6; i += 1) {
      await sentOrAccepted.first().waitFor({ timeout: 30_000 }).catch(explain);
      if ((await accepted.count()) || !(await sendNow.count())) break;
      // Il giro della coda legge l'esito anche da solo: se arriva fra il controllo qui sopra e il
      // clic, la ricetta è accolta e il pulsante sparisce, perché non c'è più niente da mandare.
      // Non è un errore: si ricontrolla (caduta con WebKit sull’unione della #51, D304).
      const clicked = await sendNow.click({ timeout: 10_000 }).then(
        () => true,
        async (err: unknown) => {
          if ((await accepted.count()) || !(await sendNow.count())) return false;
          throw err;
        },
      );
      if (!clicked) continue;
      await f.waitForFunction(
        () => {
          const b = [...document.querySelectorAll('button')].find((x) =>
            x.textContent?.includes('Invia adesso'),
          );
          return !b || !b.disabled;
        },
        undefined,
        { timeout: 30_000 },
      );
    }
    await accepted.waitFor({ timeout: 30_000 }).catch(explain);
    await item.getByText('010260000000101').waitFor();
    await expectAccessible('ricette rosse in DPCM');
  });

  /** Una lettura dal servizio, come la fa l'interfaccia: con la sessione di chi è entrato. */
  const read = (path: string) =>
    f.evaluate(async (p) => {
      const res = await fetch(p);
      return res.ok ? ((await res.json()) as unknown) : null;
    }, path);

  /** I pazienti che l'utente vede, nell'ordine dell'elenco. */
  const patients = async () =>
    ((await read('/api/pazienti')) as { pazienti: { id: string; dataNascita: string }[] }).pazienti;

  /** Il primo paziente per cui la lettura di `path(id)` soddisfa `test`. */
  async function firstPatient(path: (id: string) => string, test: (body: unknown) => boolean) {
    for (const p of await patients()) if (test(await read(path(p.id)))) return p.id;
    return null;
  }

  it('nuova ricetta dalla banca dati: amlodipina, controlli, firma e invio', async () => {
    const id = await firstPatient(
      (id) => `/api/pazienti/${id}/terapie`,
      (t) => t !== null && !JSON.stringify(t).toLowerCase().includes('amlodipina'),
    );
    expect(id).not.toBeNull();
    await freshPrescription(id!, 'ricetta');
    await f.getByLabel('Farmaco, principio attivo, codice AIC o ATC').fill('amlodipina');
    const result = f
      .locator('.risultato')
      .filter({ hasText: /AMLODIPINA/i })
      .first();
    // Scheda tecnica e foglio illustrativo dell'AIFA (D391), dall'anagrafica intera, senza «Referer».
    for (const [name, ts] of [
      [/^scheda tecnica \(RCP\) di /, 'RCP'],
      [/^foglio illustrativo di /, 'FI'],
    ] as const) {
      const link = result.getByRole('link', { name });
      expect(await link.getAttribute('href')).toMatch(
        new RegExp(`^https://api\\.aifa\\.gov\\.it/.+/farmaci/\\d+/stampati\\?ts=${ts}$`),
      );
      expect(await link.getAttribute('rel')).toContain('noreferrer');
      expect(await link.getAttribute('referrerpolicy')).toBe('no-referrer');
    }
    await result.getByRole('button', { name: 'Aggiungi' }).click();
    // La riga è chiusa: nome e sintesi; i campi si aprono col clic (D242). La pagina sta in una
    // schermata: non scorre.
    const line = f.locator('.riga-ricetta').first();
    const opener = line.locator('.riga-ricetta-apri');
    await line.getByText('1 confezione · posologia non indicata').waitFor();
    expect(await opener.getAttribute('aria-expanded')).toBe('false');
    await opener.click();
    await line.getByLabel('Posologia').fill('1 compressa al giorno');
    await opener.click();
    await line.getByText('1 confezione · 1 compressa al giorno').waitFor();
    expect(
      await f.evaluate(() => document.scrollingElement!.scrollHeight <= innerHeight),
      'la pagina della ricetta scorre',
    ).toBe(true);
    await expectAccessible('nuova ricetta con la riga chiusa');
    await expectPillClear('nuova ricetta');
    await f.getByRole('button', { name: 'Salva in bozza' }).click();
    await f.getByRole('heading', { name: 'Controlli prima dell’invio' }).waitFor();
    await f.getByRole('button', { name: 'Firma e invia' }).click();
    await f
      .getByText(/Ricetta inviata/)
      .first()
      .waitFor({ timeout: 30_000 });
  });

  it('farmaci di classe A e H: la ricerca trova il ramipril; i farmaci prescritti hanno l’ultima ricetta già inviata (D256)', async () => {
    type Prescribed = { farmaci?: { ultimaPrescrizione: { altroProgramma: boolean } | null }[] };
    const id = await firstPatient(
      (id) => `/api/pazienti/${id}/farmaci-prescritti`,
      (b) =>
        !!(b as Prescribed | null)?.farmaci?.some(
          (d) => d.ultimaPrescrizione && !d.ultimaPrescrizione.altroProgramma,
        ),
    );
    expect(id, 'nessun paziente con una ricetta già inviata').not.toBeNull();
    await freshPrescription(id!, 'ricetta');
    // L'ultima ricetta, con la data, nella riga del farmaco prescritto (D245, D249).
    await f.locator('.farmaco-ultima-data').first().waitFor();
    // Un farmaco di classe A che le 13 confezioni d'esempio non avevano. Con Chromium la ricerca
    // scritta mentre la ricetta finiva di caricarsi non aveva dato risultati (giro 966
    // dell'8/12/2026): si aspetta la pagina ferma e si controlla il campo.
    await settled();
    const search = f.getByLabel('Farmaco, principio attivo, codice AIC o ATC');
    await search.fill('ramipril');
    expect(await search.inputValue()).toBe('ramipril');
    await f
      .locator('.risultato')
      .filter({ hasText: /RAMIPRIL/i })
      .first()
      .waitFor();
    expect(
      await f
        .locator('.risultato')
        .filter({ hasText: /RAMIPRIL/i })
        .count(),
    ).toBeGreaterThan(1);
  });

  it('anagrafica AIFA intera (D261): l’alprazolam di classe C ferma la ricetta SSN con la R8; l’ibuprofene da banco', async () => {
    // Il riquadro dice che la banca dati è l'anagrafica intera, con due esempi da cercare.
    const hint = await fromPanel((panel) =>
      panel.getByRole('region', { name: 'Per entrare' }).innerText(),
    );
    expect(hint).toMatch(
      /La banca dati è l’anagrafica AIFA intera: anche classe C, come l’alprazolam/,
    );
    expect(hint).toMatch(/come l’ibuprofene da banco/);
    const id = (await patients())[0]!.id;
    await freshPrescription(id, 'ricetta');
    const search = f.getByLabel('Farmaco, principio attivo, codice AIC o ATC');
    // Classe C con obbligo di ricetta: nelle liste A e H non c'è, e lo dice il regime dell'anagrafica.
    await search.fill('alprazolam');
    const found = f.locator('.risultato').filter({ hasText: /ALPRAZOLAM/i });
    await found.first().waitFor();
    expect(await found.count()).toBeGreaterThan(1);
    expect(await found.filter({ hasText: /\bclasse [AH]\b/ }).count()).toBe(0);
    await found
      .first()
      .getByText(/Medicinali soggetti a prescrizione medica/)
      .waitFor();
    await found.first().getByRole('button', { name: 'Aggiungi' }).click();
    // La riga cresce quando arrivano scheda tecnica e foglio illustrativo (D391), e «Firma e invia»
    // scende con lei: si clicca a riga ferma, perché un clic fra pressione e rilascio si perde
    // (D242). Nella CI 950 con Firefox il clic si è perso così (D400).
    await f.locator('.riga-ricetta').first().getByText('Sul sito dell’AIFA:').waitFor();
    // Il passo unico si ferma: l'informazione della R8 chiede di guardare, non blocca (D59, D256).
    await f.getByRole('button', { name: 'Firma e invia' }).click();
    await f
      .getByText(
        /: non è negli elenchi AIFA dei farmaci di classe A e H in vigore; la banca dati non dice se è a carico del SSN\. Se non lo è, si prescrive su ricetta bianca/,
      )
      .first()
      .waitFor({ timeout: 30_000 });
    await f.getByRole('button', { name: 'Ho visto i controlli: firma e invia' }).waitFor();
    // Senza obbligo di prescrizione, da banco: il regime con le parole dell'anagrafica AIFA.
    await go(`/banche-dati`);
    await f.getByLabel('Nome commerciale, principio attivo, codice AIC o ATC').fill('ibuprofene');
    await f
      .locator('.risultato')
      .filter({ hasText: 'Medicinali non soggetti a prescrizione medica, da banco.' })
      .first()
      .waitFor();
  });

  it('voci cliniche e Profilo sanitario: preparato, validato, firmato e pubblicato; PDF nel visore', async () => {
    const id = (await patients())[0]!.id;
    await go(`/pazienti/${id}/voci`);
    await f.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();
    // Con l'elenco ICD-10-IM d'esempio in uso la classificazione si sceglie (D311): qui ICD-9-CM,
    // detta esplicitamente perché dal 2027 il programma propone ICD-10-IM.
    const classification = f.getByRole('group', { name: 'Classificazione del codice' });
    await classification.getByLabel('ICD-9-CM', { exact: true }).check();
    await f.getByLabel('Descrizione').fill('Ipertensione arteriosa (dimostrazione)');
    await f.getByLabel('Codice ICD-9-CM').fill('401.9');
    await f.getByLabel(/Patologia cronica/).check();
    await f.getByRole('button', { name: 'Registra', exact: true }).click();
    await f.getByText('Voce registrata.').waitFor();
    // Dopo «Registra» la pagina ricarica la cartella: il problema nuovo entra nella testata, che può
    // andare a capo e spostare il modulo sotto il clic che segue (caduta con WebKit del 5/12/2026).
    // Si prosegue quando è nella testata e nell'elenco.
    const added = 'Ipertensione arteriosa (dimostrazione)';
    await f.locator('.testata-avvisi .pillola-problema', { hasText: added }).waitFor();
    await f.locator('.voce').filter({ hasText: added }).waitFor();
    // Lo stesso in ICD-10-IM: la ricerca nell'elenco d'esempio e i codici ICD-9-CM della tabella.
    await classification.getByLabel('ICD-10-IM', { exact: true }).check();
    await f.getByLabel('Descrizione').fill('Ipertensione in ICD-10-IM (dimostrazione)');
    await f.getByRole('button', { name: 'Cerca il codice per descrizione' }).click();
    await f.getByLabel('Elenco ICD-10-IM: parole della diagnosi o codice').fill('ipertensione');
    await f.getByRole('button', { name: 'Usa I10' }).click({ timeout: 30_000 });
    await f.getByRole('button', { name: 'Usa 401.9' }).click({ timeout: 30_000 });
    await f.getByRole('button', { name: 'Registra', exact: true }).click();
    await f
      .locator('.voce')
      .filter({ hasText: '(ICD-10-IM I10, ICD-9-CM 401.9)' })
      .waitFor({ timeout: 30_000 });
    // Il dizionario LOINC del Ministero arriva a parte all'avvio (D310): la ricerca lo trova.
    await f.getByRole('button', { name: 'Esami di laboratorio', exact: true }).click();
    await f.getByRole('button', { name: 'Cerca l’esame nel dizionario LOINC' }).click();
    await f
      .getByLabel('Dizionario LOINC del Ministero: parole in inglese o codice')
      .fill('glucose bld');
    await f.getByRole('button', { name: 'Usa 2339-0', exact: true }).waitFor({ timeout: 30_000 });

    await go(`/pazienti/${id}/profilo-sanitario`);
    await f.getByRole('heading', { level: 1, name: 'Profilo sanitario sintetico' }).waitFor();
    await f.getByRole('button', { name: 'Prepara il Profilo dalla cartella' }).click();
    await f.getByText('Bozza preparata dalla cartella.').waitFor();
    await f.getByLabel('Ho controllato il contenuto del Profilo, voce per voce').check();
    await f.getByRole('button', { name: 'Valida con il Gateway' }).click();
    await f.getByText('Validato dal Gateway. Ora puoi firmarlo e pubblicarlo.').waitFor({
      timeout: 30_000,
    });
    await f.getByRole('button', { name: 'Firma e pubblica' }).click();
    await f.getByText('Profilo firmato e pubblicato nel Fascicolo.').waitFor({ timeout: 30_000 });
    await f.getByRole('link', { name: 'PDF firmato della versione 1' }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();
  });

  it('specialistica e seguito: visita dal catalogo inviata, poi l’esecuzione con il referto nel visore', async () => {
    // Il catalogo regionale vero del pacchetto, con gli atti che lo modificano, da controllare (D260).
    const hint = await fromPanel((panel) =>
      panel.getByRole('region', { name: 'Visite ed esami da prescrivere' }).innerText(),
    );
    expect(hint).toMatch(/catalogo regionale delle prestazioni della regione dello studio/);
    expect(hint).toMatch(/prima\s+che una persona abbia controllato la trascrizione/);
    const id = (await patients())[1]!.id;
    await freshPrescription(id, 'specialistica');
    // Il pacchetto di prova di esami del sangue, composto dal catalogo vero (D279).
    await f
      .locator('#pacchetto-studio option', {
        hasText: 'Esami del sangue (pacchetto di prova) (7 prestazioni)',
      })
      .waitFor({ state: 'attached' });
    await f.getByLabel('Prestazione, branca o codice').fill('cardiologica controllo ecg');
    await f
      .locator('.risultato')
      .filter({ hasText: 'VISITA CARDIOLOGICA DI CONTROLLO CON ECG' })
      .first()
      .waitFor();
    // La prima visita cardiologica: la tabella RAO della regione dello studio, se ne ha una, al
    // posto di quella di AGENAS (D285). Il medico sceglie la condizione, il programma mette la
    // classe e scrive il quesito vuoto.
    await f.getByLabel('Prestazione, branca o codice').fill('prima visita cardiologica con ecg');
    await f
      .locator('.risultato')
      .filter({ hasText: 'PRIMA VISITA CARDIOLOGICA CON ECG' })
      .first()
      .getByRole('button', { name: 'Aggiungi' })
      .click();
    expect(await f.getByLabel('Quesito diagnostico').inputValue()).toBe('');
    const condition = f.getByLabel('Condizione clinica (RAO)');
    await condition.locator('option', { hasText: 'Bradiaritmie asintomatiche' }).waitFor({
      state: 'attached',
    });
    await condition.selectOption({ label: 'Bradiaritmie asintomatiche' });
    expect(await f.getByLabel('B – breve').isChecked()).toBe(true);
    expect(await f.getByLabel('Quesito diagnostico').inputValue()).toBe(
      'Bradiaritmie asintomatiche',
    );
    const [rao] = raoTablesFor(
      raoSources(),
      { nationalCode: '89.7A.3', description: 'PRIMA VISITA CARDIOLOGICA CON ECG' },
      { region: DEMO_REGION, includeUnchecked: true },
    );
    await f
      .getByText(`${rao!.source.titolo_breve}, tabella ${rao!.table.id}`, { exact: false })
      .waitFor();
    // Il medico cambia la classe: si può, e la pagina lo dice.
    await f.getByLabel('D – differibile').check();
    await f.getByText(/non è quella della condizione scelta/).waitFor();
    await f.getByLabel('B – breve').check();
    // Ricetta del medico in un passo (D255): «Firma e invia» salva, controlla e invia.
    await f.getByRole('button', { name: 'Firma e invia' }).click();
    await f
      .getByText(/Ricetta inviata/)
      .first()
      .waitFor({ timeout: 30_000 });

    await go(`/pazienti/${id}/seguito`);
    await f.getByRole('heading', { level: 1, name: 'Seguito delle prestazioni' }).waitFor();
    await f
      .getByRole('button', { name: /Registra (l’esecuzione|una seduta)/ })
      .first()
      .click();
    await f.getByLabel('Struttura').fill('Struttura dimostrativa');
    await f.getByLabel('Esito').fill('Esito dimostrativo, paziente inventato.');
    await f.getByLabel(/Referto \(PDF o immagine/).setInputFiles({
      name: 'referto-dimostrativo.pdf',
      mimeType: 'application/pdf',
      buffer: tinyPdf(),
    });
    await f.getByRole('button', { name: 'Registra', exact: true }).click();
    await f.getByText('Esecuzione registrata.').waitFor();
    await f
      .getByRole('link', { name: /Referto/ })
      .first()
      .click();
    // Il referto si vede davvero: una pagina disegnata, nessun errore del visore (D232).
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    expect(
      await viewer()
        .getByText(/non si è aperto/)
        .count(),
    ).toBe(0);
    // Il fuoco resta nel visore: il resto della pagina non si raggiunge con Tab.
    await focusStaysIn(f, '#dimo-visore');
    await closeViewer();
  });

  it('referti da confermare (D371): da Oggi la lettura preparata dalla segreteria, il file nel visore, la conferma', async () => {
    await go('/');
    await f.getByRole('link', { name: /^Referti da confermare\s*\d+$/ }).click();
    await f.getByRole('heading', { level: 3, name: 'Referti da confermare' }).waitFor();
    await f
      .getByRole('listitem')
      .filter({ hasText: 'Laboratorio dimostrativo' })
      .first()
      .getByRole('link')
      .click();
    await f
      .getByRole('heading', { level: 2, name: 'Lettura del referto da confermare' })
      .waitFor({ timeout: 30_000 });
    await f.getByText(/Lettura preparata da .+, dal testo del PDF/).waitFor();
    await f.getByText('Il codice fiscale del referto è quello del paziente.').waitFor();
    // Il file preparato si vede nel visore, come gli altri referti (D232).
    await f.getByRole('link', { name: 'Apri il file «referto-dimostrativo.pdf»' }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    expect(
      await viewer()
        .getByText(/non si è aperto/)
        .count(),
    ).toBe(0);
    await closeViewer();
    await f.getByRole('button', { name: 'Conferma e registra' }).click();
    await f
      .getByText('Registrati 3 esami, con il file del referto allegato: la lettura è confermata.')
      .waitFor();
    await f.getByRole('cell', { name: /^104 mg\/dl/ }).waitFor();
  });

  it('prestazioni aggiuntive: registrata in cartella, con il compenso del catalogo', async () => {
    const id = (await patients())[0]!.id;
    await go(`/pazienti/${id}/prestazioni-aggiuntive`);
    await f.getByRole('heading', { level: 1, name: 'Prestazioni aggiuntive' }).waitFor();
    const today = studioDay();
    await f.getByLabel('Data dell’esecuzione').fill(today);
    const select = f.getByLabel('Prestazione', { exact: true });
    await select.selectOption({ index: 1 });
    // Il compenso della voce scelta, come lo dice il catalogo (D232).
    const option = await select.locator('option:checked').innerText();
    const [, compenso] = /(\d+,\d{2})\s*€/.exec(option) ?? [];
    expect(compenso, option).toBeTruthy();
    const auth = f.getByLabel(/^Estremi dell’autorizzazione/);
    if (await auth.evaluate((el) => (el as HTMLInputElement).required))
      await auth.fill('Autorizzazione dimostrativa n. 1');
    await f.getByRole('button', { name: 'Registra la prestazione' }).click();
    await f.getByText('Prestazione registrata.').waitFor();
    const registered = f.getByRole('heading', { name: 'Prestazioni registrate' }).locator('..');
    await registered
      .getByText(new RegExp(`^${compenso}\\s*€$`))
      .first()
      .waitFor();
  });

  it('presidi: la voce più lunga dell’allegato 2 si sceglie dal nomenclatore e si registra intera (D236)', async () => {
    const hint = await fromPanel((panel) =>
      panel.getByRole('region', { name: 'Presidi' }).innerText(),
    );
    expect(hint).toMatch(/prima che una persona abbia controllato la trascrizione/);
    const id = (await patients())[0]!.id;
    await go(`/pazienti/${id}/presidi`);
    await f.getByRole('heading', { level: 1, name: 'Presidi e assistenza integrativa' }).waitFor();
    await f.getByLabel('Categoria').selectOption('monouso');
    const select = f.getByLabel('Dal nomenclatore (allegato 2)');
    // Prima che si contino, le voci devono essere arrivate dal servizio (D239).
    await select.locator('option', { hasText: '· 09.30.24.063' }).waitFor({ state: 'attached' });
    // 87 voci in 21 gruppi, più la voce «scrivi a mano».
    expect(await select.locator('optgroup').count()).toBe(21);
    expect(await select.locator('option').count()).toBe(88);
    const option = select.locator('option', { hasText: '· 09.30.24.063' });
    await select.selectOption(await option.getAttribute('value'));
    const product = f.getByLabel('Prodotto', { exact: true });
    const chosen = await product.inputValue();
    expect(chosen).toMatch(/^mutanda pannolone \(tipo pull-on \)/);
    expect(chosen).toHaveLength(401);
    expect(await f.getByLabel('Codice del nomenclatore').inputValue()).toBe('09.30.24.063');
    // La quantità dell'allegato, con l'intestazione della sua colonna (D237).
    expect(await f.getByText(/^Quantità nel nomenclatore/).innerText()).toBe(
      'Quantità nel nomenclatore: 120 («quantità massima erogabile»). Il fabbisogno lo decide il medico.',
    );
    await f.getByLabel('Fabbisogno al mese').fill('120');
    await f.getByLabel('Unità').fill('pezzi');
    await f.getByRole('button', { name: /Registra la prescrizione/ }).click();
    await f.getByText('Prescrizione registrata.').waitFor();
    // Nell'elenco il prodotto intero, con il codice.
    await f.getByRole('region', { name: 'Prescrizioni' }).getByText(chosen).first().waitFor();
  });

  it('medicazioni avanzate: il titolare sceglie l’alginato; poi si prescrive solo lì, con lo specialista (D237)', async () => {
    // Una sezione alla volta (D244): le medicazioni avanzate dal loro indirizzo.
    await go('/archivio?sezione=medicazioni');
    const section = f.getByRole('region', { name: 'Medicazioni avanzate' });
    await section.getByLabel(/cm 15 x 15 .* 04\.49\.03\.103/).check();
    await section.getByRole('button', { name: 'Salva le medicazioni avanzate' }).click();
    await section.getByText('Medicazioni avanzate salvate: 1.').waitFor();

    const id = (await patients())[0]!.id;
    await go(`/pazienti/${id}/presidi`);
    await f.getByRole('heading', { level: 1, name: 'Presidi e assistenza integrativa' }).waitFor();
    await f.getByLabel('Categoria').selectOption('monouso');
    const monouso = f.getByLabel('Dal nomenclatore (allegato 2)');
    await monouso.locator('option', { hasText: '· 09.30.24.063' }).waitFor({ state: 'attached' });
    // L'alginato 15 x 15 non è più fra i monouso: 86 voci, più «scrivi a mano».
    expect(await monouso.locator('option').count()).toBe(87);
    expect(await monouso.locator('option', { hasText: '· 04.49.03.103' }).count()).toBe(0);
    await f.getByLabel('Categoria').selectOption('medicazione_avanzata');
    const advanced = f.getByLabel('Dal nomenclatore (allegato 2)');
    await advanced.locator('option', { hasText: '· 04.49.03.103' }).waitFor({ state: 'attached' });
    expect(await advanced.locator('option').count()).toBe(2);
    await advanced.selectOption(
      await advanced.locator('option', { hasText: '· 04.49.03.103' }).getAttribute('value'),
    );
    await f.getByLabel('Fabbisogno al mese').fill('10');
    await f.getByLabel('Unità').fill('pezzi');
    // La regola delle medicazioni avanzate: la prima prescrizione dello specialista è obbligatoria.
    for (const label of ['Prima prescrizione: specialista', 'Prima prescrizione: data'])
      expect(await f.getByLabel(label).getAttribute('required'), label).not.toBeNull();
    const month = studioDay(-30);
    await f.getByLabel('Prima prescrizione: specialista').fill('Dr. Vulnologo di prova');
    await f.getByLabel('Prima prescrizione: data').fill(month);
    await f.getByRole('button', { name: /Registra la prescrizione/ }).click();
    await f.getByText('Prescrizione registrata.').waitFor();
  });

  it('la segreteria prepara la ripetizione; il medico la trova da firmare e la manda', async () => {
    await login('segreteria');
    // Una caduta a metà non lascia la segreteria alle prove che seguono, che vogliono il medico:
    // sul giro 722 con Firefox ne sono cadute altre tre per questo (D304).
    let doctorAgain = false;
    try {
      await repeatAsSecretaryThenSign(() => {
        doctorAgain = true;
      });
    } finally {
      if (!doctorAgain) await login('medico');
    }
  });

  async function repeatAsSecretaryThenSign(onDoctor: () => void) {
    const id = await firstPatient(
      (id) => `/api/pazienti/${id}/terapie`,
      (j) =>
        ((j as { terapie?: { status: string }[] } | null)?.terapie ?? []).some(
          (t) => t.status === 'active',
        ),
    );
    await go(`/pazienti/${id}`);
    // La pagina ferma prima del clic (D242, D295): la cartella carica le sue sezioni per conto
    // loro, e un clic su «Ripeti» mentre la pagina si sposta può finire nel vuoto. Ferma anche per
    // il servizio (giro 1108): con Firefox, dopo la sola attesa degli stati di caricamento, il clic
    // è finito fuori dal pulsante, senza chiamate e con il fuoco sul corpo della pagina.
    await settled();
    const pick = f.getByLabel(/^Seleziona .+ da ripetere$/).first();
    await pick.check();
    await quiet();
    const clickedAt = await f.evaluate(() => performance.now());
    await f.getByRole('button', { name: /Ripeti 1 terapia/ }).click();
    // Il servizio che rifiuta la ripetizione ferma subito la prova, con il suo errore; un clic
    // che non arriva la fa aspettare e cadere come sul giro 722. Se l'attesa scade, la prova dice
    // che cosa c'è nella pagina e quali chiamate sono partite dopo il clic (giro 737).
    const done = f.getByText(/coda «da firmare» del medico/);
    const refused = f.locator('main .messaggio-errore');
    try {
      await done.or(refused).first().waitFor();
    } catch (err) {
      throw new Error(
        `Dopo «Ripeti» né la coda né un errore:\n${await pageState(clickedAt, /^Ripeti\b/)}`,
        { cause: err },
      );
    }
    if (await refused.count())
      throw new Error(`Ripetizione rifiutata: ${await refused.first().innerText()}`);
    // Chi ha preparato e per chi: il medico firma proprio questa ricetta, non la prima della coda.
    const { secretary, name } = await f.evaluate(async (pid) => {
      const me = (await (await fetch('/api/io')).json()) as { nome: string };
      const p = (await (await fetch(`/api/pazienti/${pid}`)).json()) as {
        paziente: { firstName: string; lastName: string };
      };
      return { secretary: me.nome, name: `${p.paziente.firstName} ${p.paziente.lastName}` };
    }, id);
    // La segreteria la vede fra le ricette in attesa, in sola lettura (D242): firma e invio sono
    // del medico.
    await go('/ricette');
    await f.getByText(/Qui sotto le ricette in attesa/).waitFor();
    await f
      .locator('li.riquadro', { has: f.getByRole('link', { name, exact: true }) })
      .locator('li.ricetta-in-coda', { hasText: `preparata da ${secretary}` })
      .getByText('In attesa della firma del medico.')
      .first()
      .waitFor();
    expect(await f.getByRole('button', { name: 'Firma e invia' }).count()).toBe(0);
    await expectAccessible('ricette in attesa viste dalla segreteria');
    await login('medico');
    onDoctor();
    await go('/ricette');
    const group = f.locator('li.riquadro', { has: f.getByRole('link', { name, exact: true }) });
    const queued = group.locator('li.ricetta-in-coda', { hasText: `preparata da ${secretary}` });
    // Il controllo prima della firma: le regole in vigore portano le aggiunte della regione dello
    // studio (D296), perché nel disco virtuale ci sono anche i dati delle regole del pacchetto.
    await queued
      .getByText(
        /Regole di prescrizione, versione \d{4}-\d{2}-\d{2}\.\d+\+[a-z-]+@\d{4}-\d{2}-\d{2}\.\d+/,
      )
      .first()
      .waitFor({ timeout: 30_000 });
    await queued.getByRole('button', { name: 'Firma e invia' }).click();
    await f
      .getByText(new RegExp(`^Ricetta inviata per ${name}\\.`))
      .first()
      .waitFor({ timeout: 30_000 });
  }

  it('Fascicolo regionale: la scheda nuova non si apre, il collegamento porta al visore', async () => {
    const id = (await patients())[0]!.id;
    await go(`/pazienti/${id}/fascicolo-regionale`);
    await f.getByRole('heading', { level: 1, name: 'Fascicolo regionale' }).waitFor();
    await f.getByRole('button', { name: 'Apri il Fascicolo' }).click();
    await f.getByRole('link', { name: 'Apri il Fascicolo' }).click();
    await viewer()
      .getByText(/Qui si aprirebbe il Fascicolo dell’assistito/)
      .waitFor();
    await closeViewer();
  });

  it('schema orario: la stampa non parte e la pagina lo dice', async () => {
    const id = (await patients())[0]!.id;
    await go(`/pazienti/${id}/schema-orario`);
    await f.getByRole('button', { name: 'Stampa' }).click();
    await f
      .locator('#dimo-avviso')
      .getByText(/la stampa non parte/)
      .waitFor();
    await expectDemoTargets('#dimo-avviso', 'avviso della stampa');
  });

  it('riepiloghi: «Scarica in CSV» salva il file, con la conferma di claude.ai (D409)', async () => {
    await go('/archivio/riepiloghi');
    const csv = await savedBy(() => f.getByRole('link', { name: 'Scarica in CSV' }).click());
    expect(csv.nome).toMatch(/\.csv$/);
    expect(csv.inizio).toMatch(/Data;|Data,|Tipo/);
    await f.locator('#dimo-avviso-file').getByText(`File salvato: ${csv.nome}.`).waitFor();
    expect(await viewer().count()).toBe(0);
  });

  it('governo clinico: le schede con i conteggi e il CSV per l’ASL, salvato (D361, D409)', async () => {
    await go('/archivio/governo-clinico');
    await f
      .getByRole('region', { name: 'Completezza della cartella' })
      .getByRole('img', { name: /^Valore / })
      .first()
      .waitFor({ timeout: 30_000 });
    const csv = await savedBy(() =>
      f.getByRole('link', { name: 'Scarica il CSV per l’ASL' }).click(),
    );
    expect(csv.nome).toMatch(/\.csv$/);
    expect(csv.inizio).toMatch(/archivio;al;area;indicatore/);
  });

  it('contatti per il SIAP: il contatto proposto dagli atti di oggi si conferma con il numero del giorno (D291)', async () => {
    await go('/archivio/contatti-siap');
    await f.getByRole('heading', { level: 1, name: 'Contatti per il SIAP' }).waitFor();
    await f.getByRole('button', { name: 'Conferma', exact: true }).first().click();
    await f.getByText(/confermato: numero \d+ del giorno\./).waitFor({ timeout: 30_000 });
  });

  it('importazione: file, anteprima, prova senza scrivere, importazione', async () => {
    // Pazienti inventati (D12): codici fiscali con la X, che nessun comune ha.
    const nuovi = generatePatients({ seed: 'importazione-della-dimostrazione', count: 2 });
    const csv = [
      'Codice fiscale;Cognome;Nome;Sesso;Data di nascita',
      ...nuovi.map((p) => [p.fiscalCode, p.lastName, p.firstName, p.sex, p.birthDate].join(';')),
    ].join('\r\n');
    await go('/strumenti?sezione=importazione');
    await f.getByRole('heading', { level: 2, name: 'Importazione da altri programmi' }).waitFor();
    await f.getByLabel('File da importare').setInputFiles({
      name: 'pazienti-inventati.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf-8'),
    });
    await f.getByRole('button', { name: 'Carica e leggi il file' }).click();
    await f.getByRole('heading', { level: 4, name: 'File letto' }).waitFor();
    await f.getByRole('button', { name: 'Avanti: dove vanno i dati' }).click();
    await f.getByRole('button', { name: 'Avanti: colonne e campi' }).click();
    await f.getByRole('button', { name: 'Mostra l’anteprima' }).click();
    await f.getByText(nuovi[0]!.lastName).first().waitFor();
    await f.getByRole('button', { name: 'Avanti: prova senza scrivere' }).click();
    await f.getByRole('button', { name: 'Fai la prova (non scrive nulla)' }).click();
    await f.getByText('Prova finita: nessun dato è stato scritto.').waitFor();
    await f.getByRole('button', { name: 'Avanti: importa' }).click();
    await f.getByLabel('Ho controllato la prova: importa i dati nel mio archivio').check();
    await f.getByRole('button', { name: 'Importa', exact: true }).click();
    await f.getByText('Importazione finita.').waitFor({ timeout: 30_000 });
    expect(await patientId(`${nuovi[0]!.firstName} ${nuovi[0]!.lastName}`)).not.toBeNull();
  });

  it(
    'referto letto da una scansione: motore e modello arrivano come file della dimostrazione (D370)',
    {
      timeout: 300_000,
    },
    async () => {
      // Una scansione inventata: la pagina disegnata dal browser e fotografata, senza codice fiscale.
      const shooter = await page.context().newPage();
      await shooter.setViewportSize({ width: 1000, height: 500 });
      await shooter.setContent(
        `<!doctype html><html lang="it"><head><meta charset="utf-8"><style>
      body { font-family: sans-serif; font-size: 22px; margin: 60px; color: #000; background: #fff; }
      th, td { text-align: left; padding: 8px 40px 8px 0; }
    </style></head><body><p>Laboratorio di prova Delta srl</p><table>
    <tr><th>Esame</th><th>Risultato</th><th>Unità</th><th>Valori di riferimento</th></tr>
    <tr><td>Glucosio</td><td>92</td><td>mg/dl</td><td>70 - 99</td></tr></table></body></html>`,
      );
      const png = await shooter.screenshot({ type: 'png' });
      await shooter.close();
      const id = await f.evaluate(async () => {
        const list = (await (await fetch('/api/pazienti')).json()) as {
          pazienti: { id: string }[];
        };
        return list.pazienti[0]!.id;
      });
      await go(`/pazienti/${id}/esami`);
      await f.getByRole('heading', { level: 1, name: 'Risultati degli esami' }).waitFor();
      await f.getByLabel('Leggi il referto dal file').setInputFiles({
        name: 'scansione-inventata.png',
        mimeType: 'image/png',
        buffer: png,
      });
      await f.getByText('Letto dalla scansione').waitFor({ timeout: 240_000 });
      const row = f.getByRole('group', { name: /^Esame 1( |$)/ });
      const value = (label: string) => row.getByLabel(label, { exact: true }).inputValue();
      expect(await value('Valore')).toBe('92');
      expect(await value('Min.')).toBe('70');
      expect(await value('Max.')).toBe('99');
      // Senza codice fiscale sul referto, il medico dice di aver controllato il paziente.
      await f.getByLabel('Ho controllato sul referto: è di questo paziente').check();
      await f.getByRole('button', { name: 'Registra il referto' }).click();
      await f.getByText('Registrato 1 esame, con il file del referto allegato.').waitFor();
    },
  );

  it('importazione di un Profilo Sanitario Sintetico in CDA2 (D322)', async () => {
    // Il Profilo che scrive il programma, con un paziente inventato (D12).
    const [nuovo] = generatePatients({ seed: 'profilo-della-dimostrazione', count: 1 });
    const profilo = buildPssCda(
      sampleInput({
        patient: {
          ...sampleInput().patient,
          fiscalCode: nuovo!.fiscalCode,
          firstName: nuovo!.firstName,
          lastName: nuovo!.lastName,
          sex: nuovo!.sex,
          birthDate: nuovo!.birthDate,
        },
      }),
    );
    await go('/strumenti?sezione=importazione');
    await f.getByRole('heading', { level: 2, name: 'Importazione da altri programmi' }).waitFor();
    // Dopo l'importazione di prima la pagina resta all'esito: se ne comincia una nuova.
    const again = f.getByRole('button', { name: 'Nuova importazione' });
    if (await again.isVisible()) await again.click();
    await f.getByLabel('File da importare').setInputFiles({
      name: 'profilo-sanitario-sintetico.xml',
      mimeType: 'application/xml',
      buffer: Buffer.from(profilo, 'utf-8'),
    });
    await f.getByRole('button', { name: 'Carica e leggi il file' }).click();
    await f.getByRole('heading', { level: 4, name: 'File letto' }).waitFor();
    await f
      .getByRole('definition')
      .filter({ hasText: 'Profilo Sanitario Sintetico in CDA2' })
      .waitFor();
    await f.getByRole('button', { name: 'Avanti: dove vanno i dati' }).click();
    await f.getByRole('button', { name: 'Avanti: colonne e campi' }).click();
    // Tipo di terapia e confezioni non sono nel Profilo: li sceglie il medico.
    const terapie = f.getByRole('region', { name: 'Foglio «Terapie» → Farmaci in terapia' });
    await terapie.getByLabel('Da dove arriva «Tipo di terapia»').selectOption('costante');
    await terapie
      .getByLabel('Valore di «Tipo di terapia» per tutte le righe')
      .selectOption({ label: 'Cronica' });
    await terapie.getByLabel('Da dove arriva «Confezioni per ricetta»').selectOption('costante');
    await terapie.getByLabel('Valore di «Confezioni per ricetta» per tutte le righe').fill('1');
    await f.getByRole('button', { name: 'Mostra l’anteprima' }).click();
    await f.getByRole('button', { name: 'Avanti: prova senza scrivere' }).click();
    await f.getByRole('button', { name: 'Fai la prova (non scrive nulla)' }).click();
    await f.getByText('Prova finita: nessun dato è stato scritto.').waitFor({ timeout: 30_000 });
    await f.getByRole('button', { name: 'Avanti: importa' }).click();
    await f.getByLabel('Ho controllato la prova: importa i dati nel mio archivio').check();
    await f.getByRole('button', { name: 'Importa', exact: true }).click();
    await f.getByText('Importazione finita.').waitFor({ timeout: 30_000 });
    expect(await patientId(`${nuovo!.firstName} ${nuovo!.lastName}`)).not.toBeNull();
  });

  it('cartella stampata in PDF (D386): letta dal servizio nel browser, con le sezioni come fogli', async () => {
    // Una cartella inventata stampata da un altro programma, in PDF con il testo (D12).
    const pdf = await recordPdf(
      printedRecord({
        nominativo: 'INVENTATA PAOLA',
        nascita: '01/02/1960',
        luogo: 'Comune di Prova',
        codiceFiscale: 'NVNPLA60B41X101Z',
      }),
    );
    await go('/strumenti?sezione=importazione');
    await f.getByRole('heading', { level: 2, name: 'Importazione da altri programmi' }).waitFor();
    const again = f.getByRole('button', { name: 'Nuova importazione' });
    if (await again.isVisible()) await again.click();
    await f.getByLabel('File da importare').setInputFiles({
      name: 'cartella-stampata.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(pdf),
    });
    await f.getByRole('button', { name: 'Carica e leggi il file' }).click();
    await f.getByRole('heading', { level: 4, name: 'File letto' }).waitFor({ timeout: 60_000 });
    await f.getByRole('definition').filter({ hasText: 'Cartella stampata in PDF' }).waitFor();
    await f
      .getByRole('definition')
      .filter({ hasText: 'PIANI TERAPEUTICI: 1 righe' })
      .filter({ hasText: 'ESAMI DI LABORATORIO: 3 righe' })
      .waitFor();
    // Non è un referto: si può portare negli esami solo se il medico lo dice.
    await f
      .getByRole('button', {
        name: 'È un referto di laboratorio: portalo negli esami del paziente',
      })
      .waitFor();
  });

  it('cambio di medico dentro lo studio: in Oggi «Sposta», e il paziente passa alla collega', async () => {
    const { moving, colleague } = await doctorChanges();
    await login('medico');
    const changes = f.getByRole('region', { name: 'Cambi di medico nello studio' });
    await changes
      .getByRole('button', { name: `Sposta ${moving} nell’archivio di ${colleague}` })
      .click();
    // Lo spostamento non si annulla: prima la domanda (audit D259).
    await changes.getByRole('button', { name: 'Sì, sposta' }).click();
    await changes.getByText(`${moving}: spostato nell’archivio di ${colleague}.`).waitFor();
    expect(await patientId(moving)).toBeNull();
    // La collega lo trova nel suo archivio.
    await login('collega');
    const id = await patientId(moving);
    expect(id).not.toBeNull();
    // Una prestazione aggiuntiva di ieri è del medico di prima: va nella sua distinta. Oggi, il
    // giorno dello spostamento, si sceglie (D240).
    await go(`/pazienti/${id!}/prestazioni-aggiuntive`);
    const day = f.getByLabel('Data dell’esecuzione');
    await day.waitFor();
    const today = await day.inputValue();
    const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000)
      .toISOString()
      .slice(0, 10);
    await day.fill(yesterday);
    await f
      .getByText(/Va nella distinta dell’archivio «.+»: il .+ il paziente era nel suo archivio/)
      .waitFor();
    await day.fill(today);
    await f.getByRole('group', { name: /In quale distinta va\?/ }).waitFor();
  });

  it('cambio di medico: «Non spostare», e il paziente resta nell’archivio senza riproporsi', async () => {
    const { kept } = await doctorChanges();
    // La collega scelta lo vede in arrivo, finché il medico non decide.
    await login('collega');
    expect((await pendingChanges()).inArrivo).toContain(kept);
    await login('medico');
    const changes = f.getByRole('region', { name: 'Cambi di medico nello studio' });
    await changes.getByRole('button', { name: `Non spostare ${kept}` }).click();
    await changes.getByRole('button', { name: 'Sì, non spostare' }).click();
    await changes
      .getByText(
        `${kept}: resta nel tuo archivio. Non si ripropone finché ${registryNames.the} non manda una scelta nuova.`,
      )
      .waitFor();
    expect(await patientId(kept)).not.toBeNull();
    expect((await pendingChanges()).daDecidere).not.toContain(kept);
    // Non si ripropone né al medico, dopo un nuovo accesso, né alla collega.
    await login('medico');
    expect((await pendingChanges()).daDecidere).not.toContain(kept);
    await login('collega');
    expect((await pendingChanges()).inArrivo).not.toContain(kept);
    expect(await patientId(kept)).toBeNull();
  });

  it('AFT: la scheda del paziente dell’altro studio, con il motivo; la consultazione nel registro del suo medico', async () => {
    const { fiscalCode } = await aftPatient();
    await login('medico');
    await go('/strumenti?sezione=aft');
    await f.getByLabel('Codice fiscale del paziente').fill(fiscalCode);
    await f.getByLabel('Motivo dell’accesso').fill('Visita nell’ambulatorio serale dell’AFT');
    await f.getByRole('button', { name: 'Mostra la scheda' }).click();
    await f.getByText('Penicillina').first().waitFor();
    await f.getByText('Ipertensione arteriosa essenziale').first().waitFor();
    await expectAccessible('scheda di un paziente dell’AFT');
    // Il medico curante, nell'altro studio, vede chi ha consultato, quando e perché.
    await login('medico.aft');
    await go('/strumenti?sezione=aft');
    const log = f.getByRole('region', { name: 'Consultazioni dei colleghi sui miei pazienti' });
    await log.getByText('Visita nell’ambulatorio serale dell’AFT').waitFor();
    await log
      .getByText(/Marchi/)
      .first()
      .waitFor();
  });

  it('AFT: l’attività svolta per il paziente dell’altro studio arriva al suo medico, nell’elenco e nella cronologia', async () => {
    const { name, fiscalCode } = await aftPatient();
    await login('medico');
    await go('/strumenti?sezione=aft');
    await f.getByLabel('Codice fiscale del paziente').fill(fiscalCode);
    await f.getByLabel('Motivo dell’accesso').fill('Controllo della pressione nell’AFT');
    await f.getByRole('button', { name: 'Mostra la scheda' }).click();
    const form = f.getByRole('form', { name: 'Registra l’attività svolta' });
    await form.getByLabel('Tipologia').selectOption({ label: 'Visita in ambulatorio' });
    await form.getByLabel('Esito').fill('Pressione nei limiti, terapia invariata');
    await form
      .getByLabel('Note per il medico curante (facoltative)')
      .fill('Da rivedere fra un mese');
    await form.getByRole('button', { name: 'Registra l’attività' }).click();
    await form
      .getByText('Attività registrata: il medico curante la vede nella cronologia.')
      .waitFor();
    // Il medico curante, nell'altro studio: nell'elenco delle attività dei colleghi…
    await login('medico.aft');
    await go('/strumenti?sezione=aft');
    const row = f
      .getByRole('region', { name: 'Attività dei colleghi sui miei pazienti' })
      .getByRole('row')
      .filter({ hasText: 'Pressione nei limiti, terapia invariata' });
    await row.waitFor();
    const p = (await patientOf(name))!;
    const cells = await row.innerText();
    expect(cells).toContain(`${p.cognome} ${p.nome}`);
    expect(cells).toMatch(/Marchi/);
    expect(cells).toContain('Visita in ambulatorio');
    expect(cells).toContain('Da rivedere fra un mese');
    // … e nella cronologia della cartella, con il nome della collega.
    await go(`/pazienti/${p.id}`);
    const item = f
      .getByRole('region', { name: 'Cronologia' })
      .getByRole('listitem')
      .filter({ hasText: 'Collega dell’AFT: Visita in ambulatorio' });
    await item.waitFor();
    expect(await item.innerText()).toContain('Pressione nei limiti, terapia invariata');
    expect(await item.innerText()).toMatch(/Marchi/);
  });

  it('AFT al contrario: la Dott.ssa Marchi condivide e registra il consenso di una paziente; il medico dell’altro studio la consulta, e lei lo vede nel registro', async () => {
    await login('medico');
    // Una paziente in carico della Dott.ssa Marchi, dal suo elenco.
    const p = await f.evaluate(async () => {
      const list = (await (await fetch('/api/pazienti')).json()) as {
        pazienti: {
          id: string;
          nome: string;
          cognome: string;
          codiceFiscale: string;
          stato: string;
        }[];
      };
      return list.pazienti.find((x) => x.stato === 'active')!;
    });
    // Condivide con i medici dell'AFT (nella dimostrazione, per difetto, no).
    await go('/strumenti?sezione=aft');
    const share = f.getByLabel(
      'Condivido con i medici dell’AFT la scheda dei miei pazienti che hanno dato il consenso',
    );
    await share.check();
    await expect
      .poll(() =>
        f.evaluate(async () => {
          const o = (await (await fetch('/api/aft')).json()) as { aft: { condivido: boolean } };
          return o.aft.condivido;
        }),
      )
      .toBe(true);
    // Il consenso della paziente, nella sua cartella.
    await go(`/pazienti/${p.id}/privacy`);
    await f.getByLabel('Consenso', { exact: true }).selectOption({
      label: 'Condivisione della scheda sanitaria con i medici dell’AFT (senza le voci riservate)',
    });
    await f.getByLabel('Dà il consenso').check();
    await f.getByRole('button', { name: 'Registra il consenso' }).click();
    await f.getByText('Consenso registrato.').waitFor();
    // Il medico dell'altro studio consulta la scheda, con il motivo.
    await login('medico.aft');
    await go('/strumenti?sezione=aft');
    await f.getByLabel('Codice fiscale del paziente').fill(p.codiceFiscale);
    await f.getByLabel('Motivo dell’accesso').fill('Visita in continuità assistenziale nell’AFT');
    await f.getByRole('button', { name: 'Mostra la scheda' }).click();
    await f.getByText(/Scheda condivisa con il consenso del paziente/).waitFor();
    await f.getByText(`${p.cognome} ${p.nome}`).first().waitFor();
    // La Dott.ssa Marchi vede chi ha consultato, quando e perché.
    await login('medico');
    await go('/strumenti?sezione=aft');
    const log = f.getByRole('region', { name: 'Consultazioni dei colleghi sui miei pazienti' });
    await log.getByText('Visita in continuità assistenziale nell’AFT').waitFor();
    await log
      .getByText(/Rinaldi/)
      .first()
      .waitFor();
  });

  it('strumenti: l’amministratore salva lo studio e crea un utente; il medico lo conferma nella pagina', async () => {
    await login('amministratore');
    await go('/strumenti?sezione=studio');
    await f.getByRole('heading', { level: 2, name: 'Dati e impostazioni dello studio' }).waitFor();
    await settled();
    await f.getByLabel('Telefono').fill('000 0000009');
    await f.getByRole('button', { name: 'Salva i dati dello studio' }).click();
    await f.getByText('Dati e impostazioni dello studio salvati.').waitFor();

    await go('/strumenti?sezione=stampa');
    // La sezione si carica dopo il cambio di pagina: con WebKit la postazione scritta durante il
    // caricamento non era stata aggiunta (giro 968 dell'8/12/2026). Si aspetta la pagina ferma e si
    // controlla il campo prima del clic.
    const station = f.getByLabel('Nome della postazione');
    await station.waitFor();
    await settled();
    await station.fill('Ambulatorio della dimostrazione');
    expect(await station.inputValue()).toBe('Ambulatorio della dimostrazione');
    await f.getByRole('button', { name: 'Aggiungi la postazione' }).click();
    await f
      .getByRole('table', { name: 'Postazioni attive' })
      .getByRole('cell', { name: 'Ambulatorio della dimostrazione', exact: true })
      .first()
      .waitFor();

    await go('/strumenti?sezione=utenti');
    const form = f.getByRole('form', { name: 'Nuovo utente' });
    await form.getByLabel('Nome utente', { exact: true }).fill('segreteria.prova');
    await form.getByLabel('Nome mostrato').fill('Segreteria di prova');
    await form.getByLabel('Segreteria', { exact: true }).check();
    await form.getByRole('button', { name: 'Crea l’utente' }).click();
    await f.getByText('Utente creato: Segreteria di prova.').waitFor();

    await go('/strumenti?sezione=servizio');
    await f.getByRole('heading', { level: 2, name: 'Stato del servizio' }).waitFor();

    // Il medico titolare conferma: la domanda, che nella cornice non si apre, è nella pagina.
    await login('medico');
    await go('/strumenti?sezione=conferme');
    const row = f
      .getByRole('table', { name: 'Utenti in attesa della conferma di un medico titolare' })
      .getByRole('row')
      .filter({ hasText: 'segreteria.prova' });
    await row.getByRole('button', { name: 'Conferma Segreteria di prova' }).click();
    const dialog = f.getByRole('alertdialog', { name: 'Conferma' });
    await dialog.waitFor();
    await focusStaysIn(f, '#dimo-conferma');
    await expectAccessible('conferma nella pagina');
    await expectDemoTargets('#dimo-conferma', 'conferma nella pagina');
    await dialog.getByRole('button', { name: 'Conferma' }).click();
    await f.getByText('Password temporanea di Segreteria di prova').waitFor();
  });

  it('il nome utente scritto con le maiuscole: il riquadro dà il codice di quell’utente (D232)', async () => {
    // Prima l'accesso con il nome com'è, quando il riquadro impara il segreto dell'app; poi con le
    // maiuscole, e il codice c'è ancora. Così la prova non dipende da quelle di prima.
    await login('medico');
    await login('medico', 'Medico');
    // Il codice si annuncia quando cambia; il conto alla rovescia di ogni secondo no. Si legge con
    // il riquadro aperto: ridotto, non ci sarebbe niente da leggere (D239).
    const live = (await fromPanel((p) => p.locator('[aria-live]').allInnerTexts())).join(' ');
    expect(live).toMatch(/Codice per medico:/);
    expect(live).not.toMatch(/Cambia fra/);
  });

  it('scale e punteggi (D390): il catalogo letto nel browser, il modulo con la fonte, il BMI', async () => {
    const [p] = await patients();
    await go(`/pazienti/${p!.id}/scale`);
    await f.getByLabel('Scala da compilare').selectOption('has-bled/veneto-dgr-1374-2016');
    const form = f.getByRole('form', { name: 'HAS-BLED' });
    await form.waitFor();
    await f.getByRole('heading', { name: 'Dalla fonte' }).waitFor();
    const items = form.locator('fieldset.voce-scala');
    await expect(items.count()).resolves.toBe(7);
    for (let i = 0; i < 7; i++) await items.nth(i).getByRole('radio').first().check();
    await form.getByLabel(/^Totale/).fill('0');
    await form.getByRole('button', { name: 'Registra', exact: true }).click();
    await f.getByText('Scala registrata tra le voci cliniche.').waitFor();
    await f
      .getByRole('table', { name: 'Totali scritti dal medico' })
      .getByRole('cell', { name: 'veneto-dgr-1374-2016', exact: true })
      .first()
      .waitFor();
    // Nei parametri, accanto al BMI scritto dal medico, le classi del BMI della fonte.
    await go(`/pazienti/${p!.id}/parametri`);
    await f.getByRole('table', { name: /Classificazione degli adulti secondo il BMI/ }).waitFor();
  });

  it('un documento del servizio che non arriva: il visore lo dice, senza errori non gestiti (D232)', async () => {
    const before = problems.length;
    // Il servizio nel browser che non risponde, solo per questo indirizzo; poi si rimette com'era.
    await f.evaluate(() => {
      const w = window as Window & { __fetchDiPrima?: typeof fetch };
      const original = window.fetch.bind(window);
      w.__fetchDiPrima = original;
      window.fetch = (input, init) =>
        (input instanceof Request ? input.url : String(input)).includes('/api/documento-assente')
          ? Promise.reject(new TypeError('il servizio non risponde'))
          : original(input, init);
      const a = document.createElement('a');
      a.id = 'dimo-prova-documento';
      a.href = '/api/documento-assente';
      a.textContent = 'Documento di prova';
      document.body.append(a);
    });
    try {
      await f.locator('#dimo-prova-documento').click();
      await viewer()
        .getByText('Il documento non si è aperto: il servizio non risponde')
        .waitFor({ timeout: 10_000 });
      await closeViewer();
    } finally {
      await f.evaluate(() => {
        const w = window as Window & { __fetchDiPrima?: typeof fetch };
        if (w.__fetchDiPrima) window.fetch = w.__fetchDiPrima;
        document.getElementById('dimo-prova-documento')?.remove();
      });
    }
    expect(problems.slice(before)).toEqual([]);
  });

  // Dopo questa prova la pagina non chiede più la capacità: i file vanno nel visore fino a
  // «Ricomincia da capo», che ricarica la pagina. Per questo viene per ultima.
  it('file (D409): chi rifiuta il salvataggio resta dov’è; dove claude.ai non salva, il file va nel visore', async () => {
    await go('/archivio/riepiloghi');
    const link = f.getByRole('link', { name: 'Scarica in CSV' });
    try {
      // Chi rifiuta non vede altro: nessun visore, e la richiesta non si ripete (contratto 0.2.107).
      await saveMode('rifiuta');
      const before = await saveLog();
      await link.click();
      await f.waitForFunction(
        (n) => (window as unknown as SaveLog).richiesteSalvataggio > n,
        before.richieste,
      );
      await f.evaluate(() => new Promise((ok) => setTimeout(ok, 300)));
      expect(await viewer().count()).toBe(0);
      const after = await saveLog();
      expect(after.richieste).toBe(before.richieste + 1);
      expect(after.salvati.length).toBe(before.salvati.length);
      // Una vista di claude.ai che non salva: il file si apre nel visore, senza «Scarica».
      await saveMode('non disponibile');
      await link.click();
      await viewer()
        .getByText(/Data;|Data,|Tipo/)
        .first()
        .waitFor({ timeout: 30_000 });
      expect(
        await viewer()
          .getByRole('button', { name: /^Scarica/ })
          .count(),
      ).toBe(0);
      await closeViewer();
      // Da qui il file va nel visore senza chiedere di nuovo il salvataggio.
      const last = await saveLog();
      await link.click();
      await viewer()
        .getByText(/Data;|Data,|Tipo/)
        .first()
        .waitFor({ timeout: 30_000 });
      expect((await saveLog()).richieste).toBe(last.richieste);
      await closeViewer();
    } finally {
      await saveMode('salva');
    }
  });

  it('scansione dal telefono (D418): il codice QR; la pagina del telefono si prova dal riquadro', async () => {
    await login('medico');
    type Therapies = { terapie: { id: string; status: string }[] } | null;
    const open = (body: unknown) => (body as Therapies)?.terapie.find((t) => t.status !== 'ended');
    const id = await firstPatient(
      (p) => `/api/pazienti/${p}/terapie`,
      (b) => !!open(b),
    );
    const therapy = open(await read(`/api/pazienti/${id}/terapie`))!;
    await go(`/pazienti/${id}/terapie/${therapy.id}`);
    const attachments = f.getByRole('region', { name: 'Allegati', exact: true });
    await attachments.getByRole('button', { name: 'Scansiona con il telefono' }).click();
    await attachments
      .getByRole('img', { name: 'Codice QR per la scansione dal telefono' })
      .waitFor();
    // Il riquadro si apre da sé: il telefono non raggiunge la dimostrazione, la pagina si prova qui.
    const panel = f.locator('#dimostrazione');
    await panel.getByRole('button', { name: 'Apri qui la pagina del telefono' }).click();
    await f.getByRole('heading', { level: 1, name: 'Scansione dal telefono' }).waitFor();
    // Una foto inventata: una pagina disegnata dal browser e fotografata, come nella prova del
    // referto. Non un'immagine scritta a mano: Firefox segnala come errore un PNG rovinato.
    const shooter = await page.context().newPage();
    await shooter.setViewportSize({ width: 600, height: 400 });
    await shooter.setContent(
      `<!doctype html><html lang="it"><head><meta charset="utf-8"><style>
      body { font-family: sans-serif; font-size: 22px; margin: 60px; color: #000; background: #fff; }
    </style></head><body><p>Laboratorio di prova Delta srl</p><p>Referto inventato</p></body></html>`,
    );
    const png = await shooter.screenshot({ type: 'png' });
    await shooter.close();
    await f
      .getByLabel('Scegli dalle foto')
      .setInputFiles({ name: 'pagina.png', mimeType: 'image/png', buffer: png });
    await f.getByRole('img', { name: 'Pagina 1' }).waitFor();
    await f.getByRole('button', { name: 'Manda al computer (1 pagina)' }).click();
    await f.getByText(/Documento mandato al computer: 1 pagina\./).waitFor();
    await panel.getByRole('button', { name: 'Torna al computer' }).click();
    await attachments.getByText('Documento arrivato dal telefono').waitFor({ timeout: 30_000 });
    await attachments.getByLabel('Nome dell’allegato').fill('Scansione dimostrativa.pdf');
    await attachments.getByRole('button', { name: 'Da analizzare dal medico' }).click();
    await attachments
      .getByText('Allegato aggiunto, da analizzare dal medico: Scansione dimostrativa.pdf')
      .waitFor();
    await expectAccessible('allegato dalla scansione nella dimostrazione');
  });

  it('scanner del PC (D433): il codice in Strumenti, il PC simulato abbinato dal riquadro, la scansione dagli allegati', async () => {
    // L'amministratore crea il codice; il riquadro si apre da sé, con il pulsante del PC simulato.
    await login('amministratore');
    await go('/strumenti?sezione=scanner');
    await f.getByRole('heading', { level: 2, name: 'Scanner dei PC' }).waitFor();
    await settled();
    await f.getByLabel('Nome del PC').fill('PC della segreteria');
    await f.getByRole('button', { name: 'Crea il codice di abbinamento' }).click();
    await f.getByLabel('Testo da incollare nel programma').waitFor();
    const panel = f.locator('#dimostrazione');
    await panel.getByRole('button', { name: 'Abbina il PC simulato' }).click();
    await panel
      .getByText(/PC simulato abbinato allo studio .* come «PC della segreteria»/)
      .waitFor();

    // Il medico chiede la scansione negli allegati di una terapia: due fogli nell'alimentatore.
    await login('medico');
    type Therapies = { terapie: { id: string; status: string }[] } | null;
    const open = (body: unknown) => (body as Therapies)?.terapie.find((t) => t.status !== 'ended');
    const id = await firstPatient(
      (p) => `/api/pazienti/${p}/terapie`,
      (b) => !!open(b),
    );
    const therapy = open(await read(`/api/pazienti/${id}/terapie`))!;
    await go(`/pazienti/${id}/terapie/${therapy.id}`);
    const attachments = f.getByRole('region', { name: 'Allegati', exact: true });
    await attachments.getByRole('button', { name: 'Scansiona con lo scanner' }).click();
    await attachments.getByLabel('PC', { exact: true }).waitFor();
    await attachments.getByLabel('Lato').selectOption('alimentatore');
    await attachments.getByLabel('Colori').selectOption('grigi');
    await attachments.getByRole('button', { name: 'Scansiona', exact: true }).click();
    await attachments.getByText('Documento arrivato dallo scanner').waitFor({ timeout: 30_000 });
    await attachments.getByText(/: 2 pagine,/).waitFor();
    // Nel riquadro, ridotto dopo l'accesso, il PC simulato dice com'è andata.
    const reduced = f.locator('.dimo-apri');
    if (await reduced.count()) await reduced.click();
    await panel.getByText('Ultima richiesta: 2 pagine mandate alla cartella.').waitFor();
    await attachments.getByLabel('Nome dell’allegato').fill('Scansione dallo scanner.pdf');
    await attachments.getByRole('button', { name: 'Chiudi con i dati in cartella' }).click();
    await attachments
      .getByText('Allegato aggiunto, chiuso con i dati in cartella: Scansione dallo scanner.pdf')
      .waitFor();
    await expectAccessible('allegato dallo scanner del PC nella dimostrazione');
  });

  it('esportazione completa: il JSON e lo ZIP escono a pezzi anche dal servizio nel browser (D441)', async () => {
    await login('medico');
    const read = await f.evaluate(async () => {
      const get = async (url: string) => {
        const r = await fetch(url);
        return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) };
      };
      const json = await get('/api/esportazione?formato=json&allegati=senza-file');
      const zip = await get('/api/esportazione?formato=csv&allegati=senza-file');
      const doc = JSON.parse(new TextDecoder().decode(json.bytes)) as { formato?: string };
      const names = new TextDecoder('latin1').decode(zip.bytes);
      return {
        json: json.status,
        formato: doc.formato,
        zip: zip.status,
        pk: zip.bytes[0] === 0x50 && zip.bytes[1] === 0x4b,
        dati: names.includes('esportazione.json'),
        leggimi: names.includes('LEGGIMI.txt'),
      };
    });
    expect(read).toMatchObject({ json: 200, zip: 200, pk: true, dati: true, leggimi: true });
    expect(read.formato).toBeTruthy();
  });

  it('richieste dall’app dello studio (D461, D462, D464): come in Ready!, la proposta dell’IA, il referto negli esami, l’impegnativa', async () => {
    await login('medico');
    await go('/richieste');
    await f.getByRole('heading', { level: 1, name: 'Richieste dei pazienti' }).waitFor();
    const card = (text: string) => f.locator('.richiesta-scheda').filter({ hasText: text });
    const detail = f.locator('.richiesta-dettaglio');
    // «Le solite medicine», scritta dalla figlia: in scadenza, con la risposta alla domanda.
    const usual = card('le solite medicine');
    await usual.getByText('Scritta da Chiara, la figlia').waitFor();
    await usual.getByText('Il paziente ha risposto').waitFor();
    await usual.getByText(/In scadenza: rest/).waitFor();
    // Due farmaci nominati, uno con una lettera in meno: l'IA li propone tutti e due.
    await card('mi servono le ricette di').locator('.richiesta-apri').click();
    await detail.getByRole('button', { name: 'Prepara con l’IA' }).click();
    const proposal = detail.getByRole('form', { name: 'Ricette da preparare' });
    await proposal.getByRole('button', { name: 'Prepara le ricette per il medico' }).waitFor();
    expect(await proposal.getByRole('checkbox', { checked: true }).count()).toBe(2);
    await expectAccessible('richieste, proposta dell’IA');
    await proposal.getByRole('button', { name: 'Prepara le ricette per il medico' }).click();
    await f
      .getByText(/ricett[ae] preparat[ae] per il medico, che le convalida con la firma/)
      .waitFor();
    // Il referto allegato all'impegnativa: letto nel browser, i valori negli esami. Prima nessuno
    // ha scelto che cosa resta da fare: la scheda lo ricorda (D472).
    // Le frasi del refertante (D473): le parole le scrive il titolare in Strumenti, il programma
    // non ne ha di sue; accanto alla scelta, le frasi del referto che le contengono, tali e quali.
    await go('/strumenti?sezione=frasi');
    await f.getByText(/Nessuna parola: accanto alla scelta/).waitFor();
    await f.getByRole('button', { name: 'Cambia le parole' }).click();
    await f.getByLabel('Una parola o un’espressione per riga').fill('si consiglia\nglicemia');
    await f.getByRole('button', { name: 'Salva le parole' }).click();
    await f.getByText('Parole salvate: 2.').waitFor();
    await go('/richieste');
    await card('Allego gli esami del sangue').getByText('Allegati senza la scelta').waitFor();
    await card('Allego gli esami del sangue').locator('.richiesta-apri').click();
    await detail
      .getByRole('button', { name: 'Frasi del refertante in «esami-del-sangue.pdf»' })
      .click();
    const phrases = detail.getByRole('region', {
      name: 'Frasi del refertante in «esami-del-sangue.pdf»',
    });
    await phrases.getByRole('listitem').first().waitFor({ timeout: 30_000 });
    expect(await phrases.getByRole('listitem').allTextContents()).toEqual([
      'Note del refertante: glicemia a digiuno sopra i valori di riferimento. («glicemia»)',
      'Si consiglia di ripetere la glicemia a digiuno e di valutare il profilo lipidico con il medico curante. («si consiglia», «glicemia»)',
    ]);
    await expectAccessible('frasi del refertante accanto alla scelta');
    await detail.getByRole('button', { name: 'Prepara con l’IA' }).click();
    await detail.getByRole('button', { name: 'Leggi il referto: esami-del-sangue.pdf' }).click();
    await f.getByText(/Il referto è l’allegato di una richiesta del paziente/).waitFor({
      timeout: 30_000,
    });
    // Sotto i campi di ogni esame l'intervallo previsto (D470): quello del referto e, per
    // emoglobina, glucosio, lipidi e ALT, le schede delle linee guida, uguali per ogni paziente;
    // l'intervallo di riferimento resta quello del laboratorio (D478).
    const range = (n: number) =>
      f
        .getByRole('group', { name: new RegExp(`^Esame ${n}(\\s|$)`) })
        .locator('.intervallo-previsto');
    await range(4).getByText('70–99 mg/dl').waitFor();
    await range(4).getByRole('heading', { level: 4, name: 'Valori nella diagnosi' }).waitFor();
    await range(1)
      .getByRole('heading', { level: 4, name: 'Anemia negli uomini dai 15 ai 65 anni' })
      .waitFor();
    await range(1)
      .getByText(/dipende dal metodo e dal laboratorio/)
      .waitFor();
    await range(2)
      .getByText(/non c’è una scheda di una linea guida/)
      .waitFor();
    await range(10)
      .getByRole('heading', { level: 4, name: 'ALT elevata nella linea guida europea del 2024' })
      .waitFor();
    await range(9).getByText('max. 130 mg/dl').waitFor();
    await range(9)
      .getByRole('heading', { level: 4, name: 'Obiettivi dell’LDL per classe di rischio' })
      .waitFor();
    await expectAccessible('referto dall’app, intervallo previsto');
    await f.getByRole('button', { name: 'Registra il referto' }).click();
    await f.getByText(/^Registrati 10 esami/).waitFor();
    await f.getByRole('cell', { name: /^104 mg\/dl/ }).waitFor();
    await f.getByRole('cell', { name: /^218 mg\/dl/ }).waitFor();
    await f.getByRole('link', { name: 'Torna alla richiesta' }).click();
    await detail.getByText('Allego gli esami del sangue', { exact: false }).waitFor();
    // L'ha letto il medico: l'allegato è visto e i valori sono in cartella; si chiude con i dati
    // in cartella, e la scheda non lo ricorda più (D472).
    await detail.getByText(/· visto da .+ il /).waitFor();
    await detail.getByText(/· nella cartella, fra i referti/).waitFor();
    await detail.getByRole('button', { name: 'Chiudi con i dati in cartella' }).click();
    await detail.getByText(/^\s*Chiuso con i dati in cartella \(/).waitFor();
    expect(
      await card('Allego gli esami del sangue').getByText('Allegati senza la scelta').count(),
    ).toBe(0);
    // «Per ripeterli»: gli esami prescritti l'ultima volta, nella ricetta specialistica (D464).
    await detail.getByRole('button', { name: 'Prepara con l’IA' }).click();
    const services = detail.getByRole('form', { name: 'Visite ed esami da prescrivere di nuovo' });
    await services.getByRole('button', { name: 'Metti nella ricetta specialistica' }).waitFor();
    expect(await services.getByRole('checkbox', { checked: true }).count()).toBe(2);
    await services.getByRole('checkbox', { name: /GLUCOSIO/ }).waitFor();
    await expectAccessible('richieste, impegnativa proposta dall’IA');
    await services.getByRole('button', { name: 'Metti nella ricetta specialistica' }).click();
    await f.getByText(/^Messe in questa ricetta 2 voci/).waitFor();
    await f.getByText(/Le voci vengono da una richiesta del paziente/).waitFor();
    await f.getByRole('link', { name: 'Torna alla richiesta' }).click();
    await detail.getByText(/Messe nella ricetta specialistica con l’IA/).waitFor();
  });

  it('istruzioni del programma (D465): il «?» della pagina, il capitolo, la visita guidata, il PDF', async () => {
    await login('segreteria');
    await go('/pazienti');
    await f.getByRole('link', { name: 'Aiuto: Pazienti' }).click();
    await f.getByRole('heading', { level: 1, name: 'Pazienti' }).waitFor();
    await f.getByText(/La ricerca dei pazienti per cognome/).waitFor();
    await expectAccessible('aiuto, capitolo dei pazienti');
    // La visita sulla pagina vera: la cornice, il testo scritto nel campo, avanti e chiusura.
    await f.getByRole('button', { name: 'Mostrami come si fa' }).click();
    const panel = f.getByRole('dialog', { name: 'Visita guidata: Pazienti' });
    await panel.getByText('Passo 1 di 3').waitFor();
    await f.locator('.guida-cornice').waitFor();
    await expect
      .poll(() => f.getByLabel('Cerca un paziente').inputValue(), { timeout: 10_000 })
      .toBe('Berti');
    await expectAccessible('aiuto, visita guidata');
    await panel.getByRole('button', { name: 'Avanti' }).click();
    await panel.getByText('Passo 2 di 3').waitFor();
    await panel.getByRole('button', { name: 'Chiudi la visita' }).click();
    await panel.waitFor({ state: 'detached' });
    // Il PDF dagli stessi testi, nel visore (nella dimostrazione senza le schermate).
    await go('/aiuto');
    await f.getByRole('button', { name: 'Scarica le istruzioni in PDF' }).click();
    await viewer().locator('canvas').first().waitFor({ timeout: 30_000 });
    await closeViewer();
  });

  it('chat interna (D479): il fumetto in basso a destra, la finestra sopra la pagina, la collega che risponde, il paziente dell’AFT', async () => {
    const fiscalCode = await fromPanel((panel) =>
      panel.getByRole('region', { name: 'AFT', exact: true }).locator('code').innerText(),
    );
    const hint = await fromPanel((panel) =>
      panel.getByRole('region', { name: 'Chat dello studio' }).innerText(),
    );
    expect(hint).toMatch(/risponde dopo qualche secondo/);
    await login('medico');
    const reduce = f.getByRole('button', { name: 'Riduci il riquadro della dimostrazione' });
    if (await reduce.count()) await reduce.click();
    const dock = f.locator('.chat-dock');
    await dock.getByRole('button', { name: 'Chat, 2 messaggi non letti' }).click();
    await dock.getByRole('heading', { level: 2, name: 'Chat' }).waitFor();
    // La finestra sta sopra la pagina, che resta, in basso a destra come nel programma: non a metà
    // pagina accanto al pulsante del riquadro (immagine d'esempio dell'11/12/2026).
    await f.getByRole('heading', { level: 1, name: 'Oggi' }).waitFor();
    expect(await cornerGap(dock.locator('#chat-pannello'))).toEqual({ right: true, bottom: true });
    // Si apre piccola, al più 20 × 28 rem; la freccia la ingrandisce e la riporta piccola
    // (richiesta di Simone dell'11/12/2026). Le misure in rem: il carattere di base è 17 px.
    const size = () =>
      dock.locator('#chat-pannello').evaluate((el) => {
        const r = el.getBoundingClientRect();
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        return { width: Math.round(r.width / rem), height: Math.round(r.height / rem) };
      });
    const small = await size();
    expect(small.width).toBeLessThanOrEqual(20);
    expect(small.height).toBeLessThanOrEqual(28);
    await dock.getByRole('button', { name: 'Ingrandisci la chat' }).click();
    const large = await size();
    expect(large.width).toBeGreaterThan(small.width + 6);
    expect(large.height).toBeGreaterThan(small.height + 6);
    await dock.getByRole('button', { name: 'Rimpicciolisci la chat' }).click();
    expect(await size()).toEqual(small);
    await expectAccessible('chat: elenco delle conversazioni');
    await dock.getByRole('button', { name: /^collegato Dott\.ssa Sara Galli/ }).click();
    const log = dock.getByRole('log', { name: 'Messaggi di Dott.ssa Sara Galli' });
    await log.getByText('Sì, ci sono io. Mandami l’elenco quando puoi.').waitFor();
    // Nella finestra piccola un nome che non sta finisce con i puntini, non tagliato a metà.
    const title = dock.getByRole('heading', { level: 2, name: 'Dott.ssa Sara Galli' });
    expect(
      await title.evaluate((h) => {
        const css = getComputedStyle(h);
        const dots = css.display === 'block' && css.textOverflow === 'ellipsis';
        return h.scrollWidth <= h.clientWidth || dots;
      }),
    ).toBe(true);
    // Con la scelta del paziente aperta nella finestra piccola il filo tiene qualche riga e il
    // modulo per scrivere sta dentro la finestra, e scorre: il bordo non taglia «Invia», e la
    // scelta non si restringe fino a nascondere il campo di ricerca. Il caso più alto: con una
    // cartella aperta sotto la chat, il suo paziente è il primo della scelta.
    const first = await f.evaluate(async () => {
      const list = (await (await fetch('/api/pazienti')).json()) as {
        pazienti: { id: string; nome: string; cognome: string }[];
      };
      return list.pazienti[0]!;
    });
    await go(`/pazienti/${first.id}`);
    const write = dock.locator('form.chat-scrivi');
    await write.getByRole('button', { name: 'Menziona un paziente' }).click();
    await write
      .locator('.chat-cartella-aperta')
      .getByRole('button', { name: `${first.cognome} ${first.nome}` })
      .waitFor();
    await write.locator('.chat-scegli-paziente').waitFor();
    const fit = await dock.locator('#chat-pannello').evaluate((panel) => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const box = (s: string) => panel.querySelector(s)!.getBoundingClientRect();
      const picker = panel.querySelector('.chat-scegli-paziente')!;
      return {
        thread: box('.chat-filo').height / rem,
        inside: box('form.chat-scrivi').bottom <= panel.getBoundingClientRect().bottom + 1,
        pickerWhole: picker.scrollHeight <= picker.clientHeight + 1,
      };
    });
    expect(fit).toEqual({ thread: expect.any(Number) as number, inside: true, pickerWhole: true });
    expect(fit.thread).toBeGreaterThanOrEqual(4.5);
    await write.getByRole('button', { name: 'Menziona un paziente' }).click();
    await dock.getByLabel('Messaggio').fill('Ti mando l’elenco entro le 12.');
    await dock.getByLabel('Messaggio').press('Enter');
    const mine = log.getByRole('listitem').filter({ hasText: 'Ti mando l’elenco entro le 12.' });
    await mine.getByRole('button', { name: 'Modifica' }).waitFor();
    // La collega simulata risponde dopo qualche secondo: la pagina chiede lo stato a intervalli.
    await log.getByText('Ricevuto, grazie.').waitFor({ timeout: 30_000 });
    await expectAccessible('chat: conversazione a due');
    // Nell'AFT il paziente menzionato con il consenso si consulta dal messaggio.
    await dock.getByRole('button', { name: 'Tutte le conversazioni' }).click();
    await dock.getByRole('button', { name: /^non collegato Dott\. Luca Rinaldi/ }).click();
    await dock.getByRole('button', { name: /Consulta nell’AFT/ }).click();
    await expect
      .poll(() => f.getByLabel('Codice fiscale del paziente').inputValue(), { timeout: 10_000 })
      .toBe(fiscalCode);
    // Aprendo la consultazione la chat si riduce al fumetto, in basso a destra.
    await dock.getByRole('button', { name: 'Chat' }).waitFor();
    expect(await cornerGap(dock.getByRole('button', { name: 'Chat' }))).toEqual({
      right: true,
      bottom: true,
    });
  });

  it('in tutto il giro nessun errore della pagina e del servizio', async () => {
    const serviceErrors = await f.evaluate(
      () => (window as Window & { __errori?: string[] }).__errori ?? [],
    );
    expect([...problems, ...serviceErrors]).toEqual([]);
  });

  it('«Ricomincia da capo» da una pagina interna: la dimostrazione riparte (D232)', async () => {
    const before = problems.length;
    await go('/archivio/riepiloghi');
    await openPanel();
    await f.getByRole('button', { name: 'Ricomincia da capo' }).click();
    // Se non riparte, la prova dice che cosa mostra la pagina, con il tempo del primo avvio per
    // confronto: con WebKit è caduta una volta su main dicendo solo che l'attesa era scaduta (prove
    // su GitHub del 21/11/2026, giro 353; D234).
    await f
      .getByLabel('Nome utente', { exact: true })
      .waitFor({ timeout: 90_000 })
      .catch(async (err: unknown) => {
        const shown = await f
          .locator('body')
          .innerText()
          .catch(() => '(pagina non leggibile)');
        throw new Error(
          `La dimostrazione non è ripartita in 90 s (il primo avvio: ${startMs} ms). La pagina mostra: «${shown.replace(/\s+/g, ' ').slice(0, 400)}». Problemi: ${problems.slice(before).join(' | ') || 'nessuno'}`,
          { cause: err },
        );
      });
    expect(await f.getByText('La dimostrazione non è partita in questo browser.').count()).toBe(0);
    expect(problems.slice(before)).toEqual([]);
  });
});
