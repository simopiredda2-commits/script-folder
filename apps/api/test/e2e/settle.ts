/**
 * La pagina ferma, per le prove nel browser e per le schermate: nessuna richiesta da mezzo secondo,
 * i caratteri pronti, due fotogrammi.
 *
 * Le parti che arrivano dopo un caricamento spostano la pagina: le impostazioni e le medicazioni
 * avanzate sopra «Apri i riepiloghi» e «Apri la distinta» nell'Archivio, il promemoria e i «già
 * prescritti» sopra «Nuova ricetta da capo». Un clic in quel momento preme su un elemento e
 * rilascia su un altro: Playwright controlla il bersaglio solo alla pressione, e il clic va perso
 * senza errore. È la causa delle tre prove cadute con WebKit sulle prove su GitHub del 21/11/2026
 * (giri 405, 408 e 411); il meccanismo è riprodotto in Chromium, WebKit e Firefox (D242). Lo
 * stesso dopo un cambio di misura della finestra: la prova aspetta anche lì (caduta della #137).
 *
 * Il mezzo secondo senza richieste si conta qui, sulle richieste che la pagina vede, e non con la
 * «rete ferma» di Playwright (waitForLoadState('networkidle')). Quella, se una richiesta parte e
 * finisce quando la rete era già ferma e poi Playwright la ricalcola (un evento di caricamento,
 * una cornice aggiunta o tolta), non torna più, anche senza nessuna richiesta aperta. Con Firefox,
 * su un caricamento lento dell'interfaccia, la prova dell'accesso ha aspettato 30 secondi e le
 * prove dopo sono cadute tutte (giro 684 sul ramo della #59, D312).
 */
import type { Page, Request } from 'playwright';

/** Il tempo senza richieste che fa dire «pagina ferma», come la «rete ferma» di Playwright. */
const QUIET_MS = 500;

/** Le richieste di ogni pagina ancora senza risposta, e da quando la pagina non ne ha. */
const traffic = new WeakMap<Page, { open: Set<Request>; quietSince: number }>();

/**
 * Il flusso degli avvisi della chat interna (D479) resta aperto finché la pagina vive: non è un
 * caricamento, come una connessione WebSocket, e non conta. Le richieste che i suoi avvisi fanno
 * partire contano come le altre. Si riconosce dal tipo che dà il browser o, se un motore non lo
 * dà, da quello che chiede: soltanto un flusso di eventi (prova dell'interfaccia dell'11/12/2026,
 * ferma 20 secondi sull'accesso).
 */
function eventStream(r: Request): boolean {
  return r.resourceType() === 'eventsource' || r.headers().accept === 'text/event-stream';
}

/** La richiesta è della cornice principale (quelle di un service worker non hanno cornice). */
function inMainFrame(p: Page, r: Request): boolean {
  try {
    return r.frame() === p.mainFrame();
  } catch {
    return false;
  }
}

/**
 * Prepara una pagina: conta le sue richieste e, dopo goto e reload, aspetta la pagina ferma.
 * Va chiamata subito dopo newPage, prima di ogni caricamento.
 */
export function settling(p: Page): Page {
  const seen = { open: new Set<Request>(), quietSince: Date.now() };
  traffic.set(p, seen);
  // L'ordine delle richieste, e quella del documento più recente della pagina.
  const order = new WeakMap<Request, number>();
  let count = 0;
  let documentAt = -1;
  // L'indirizzo del documento chiesto e non ancora arrivato.
  let arriving: string | null = null;
  const withoutHash = (url: string) => url.split('#', 1)[0] ?? url;
  p.on('request', (r) => {
    if (eventStream(r)) return;
    order.set(r, count);
    if (r.isNavigationRequest() && inMainFrame(p, r)) {
      documentAt = count;
      arriving = withoutHash(r.url());
    }
    count += 1;
    seen.open.add(r);
  });
  // Finché il documento nuovo non arriva, la pagina di prima resta viva e può ancora chiedere:
  // dopo «Firma e invia» riprende gli elenchi delle ricette, e se intanto la prova cambia pagina
  // quelle richieste partono dopo la richiesta del documento nuovo. Chromium le interrompe
  // all'arrivo del documento senza dirlo (caduta della #79). Il confine fra le richieste dei due
  // documenti è quindi l'arrivo del documento nuovo; un cambio d'indirizzo dentro la pagina
  // (history.pushState) non lo sposta.
  p.on('framenavigated', (f) => {
    if (f === p.mainFrame() && arriving !== null && withoutHash(f.url()) === arriving) {
      documentAt = count;
      arriving = null;
    }
  });
  const closed = (r: Request) => {
    if (seen.open.delete(r) && seen.open.size === 0) seen.quietSince = Date.now();
  };
  p.on('requestfinished', closed);
  p.on('requestfailed', closed);
  // Con un documento nuovo le richieste del documento di prima non contano più, come per la «rete
  // ferma» di Playwright: Chromium non dice che il cambio di pagina le ha interrotte (WebKit e
  // Firefox sì), e la pagina sembrerebbe non fermarsi mai (prova del promemoria, D312).
  p.on('domcontentloaded', () => {
    let dropped = false;
    for (const r of seen.open) {
      if ((order.get(r) ?? 0) < documentAt) dropped = seen.open.delete(r) || dropped;
    }
    if (dropped && seen.open.size === 0) seen.quietSince = Date.now();
  });
  const goto = p.goto.bind(p);
  const reload = p.reload.bind(p);
  const setViewportSize = p.setViewportSize.bind(p);
  p.goto = async (url, options) => {
    const response = await goto(url, options);
    await settle(p);
    return response;
  };
  p.reload = async (options) => {
    const response = await reload(options);
    await settle(p);
    return response;
  };
  // Un cambio di misura ridisegna la pagina, e la pagina ridisegnata può chiedere caratteri e dati:
  // un clic subito dopo può premere su un pulsante e rilasciare su un altro, come dopo un
  // caricamento (caduta con WebKit della #137). Due fotogrammi, perché le richieste partano, poi la
  // pagina ferma.
  p.setViewportSize = async (size) => {
    await setViewportSize(size);
    await twoFrames(p);
    await settle(p);
  };
  return p;
}

/** Due fotogrammi della pagina: dopo, il disegno e quello che parte da lì sono fatti. */
function twoFrames(p: Page): Promise<void> {
  return p.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
}

/**
 * Aspetta la pagina ferma: il caricamento finito, mezzo secondo senza richieste aperte, i
 * caratteri pronti e due fotogrammi. Se la pagina non si ferma entro `within` millisecondi,
 * l'errore dice quali richieste sono rimaste aperte (caduta 574 su main, D304).
 */
export async function settle(p: Page, within = 20_000): Promise<void> {
  const seen = traffic.get(p);
  if (!seen)
    throw new Error('La pagina non è stata preparata con settling: le richieste non sono contate');
  const deadline = Date.now() + within;
  await p.waitForLoadState('load', { timeout: within });
  while (seen.open.size > 0 || Date.now() - seen.quietSince < QUIET_MS) {
    if (Date.now() >= deadline) {
      const open = [...seen.open].map((r) => `${r.method()} ${r.url()}`);
      throw new Error(
        `La pagina non si è fermata in ${(within / 1000).toLocaleString('it-IT')} secondi: ` +
          `richieste ancora aperte: ${open.join(', ') || 'nessuna'}`,
      );
    }
    await new Promise((ok) => setTimeout(ok, 50));
  }
  await p.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}
