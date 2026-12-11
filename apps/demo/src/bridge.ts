/**
 * Lato pagina del ponte (D221): avvia il Worker del servizio e gira al servizio ogni chiamata a
 * /api/… dell'interfaccia, che resta quella di sempre. Nessuna richiesta esce dal browser.
 */
import type {
  AftHints,
  ChatHints,
  RegistryHints,
  DemoUser,
  FromWorker,
  InterruptedHints,
  RequestHints,
  ToWorker,
  WireRequest,
  WireResponse,
} from './protocol';
import { DATABASE_START } from './protocol';
import { pairingCodeCreated, scanRequested } from './scanner-pc';

export interface Ready {
  users: DemoUser[];
  registry: RegistryHints;
  aft: AftHints;
  chat: ChatHints;
  interrupted: InterruptedHints;
  requests: RequestHints;
  password: string;
  ms: number;
}

type Pending = { resolve: (r: WireResponse) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, Pending>();
type CodeMessage = Extract<FromWorker, { type: 'code' }>;
let codeWaiter: ((c: Omit<CodeMessage, 'type'>) => void) | null = null;

/** Al Worker del servizio. Dopo `stopService` non c'è più: chi chiama controlla prima `worker`. */
const send = (message: ToWorker, transfer: Transferable[] = []) => {
  if (!worker) throw new Error('Servizio fermato');
  worker.postMessage(message, transfer);
};

/**
 * Senza notizie dal servizio per tanto, durante l'avvio, si riparte una volta da capo (D358). Vale
 * dopo lo scaricamento, che su una rete lenta può durare: da lì il lavoro è tutto nel browser. Con
 * WebKit, dopo «Ricomincia da capo», il database si è fermato senza errori e la pagina restava su
 * «Avvio il database nel browser…» per sempre.
 */
export const START_STALL_MS = 60_000;

export interface StartOptions {
  stallMs?: number;
  /** Per le prove: un Worker finto al posto di quello del servizio. */
  createWorker?: (url: string) => Worker;
}

const serviceWorker = (url: string) => new Worker(url, { type: 'module', name: 'servizio' });

/** Avvia il servizio; `onProgress` riceve le fasi da mostrare. */
export function startService(
  workerUrl: string,
  onProgress: (message: string) => void,
  { stallMs = START_STALL_MS, createWorker = serviceWorker }: StartOptions = {},
): Promise<Ready> {
  const base = new URL('.', new URL(workerUrl, document.baseURI)).href;
  return new Promise((resolve, reject) => {
    let attempts = 0;
    let started = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = (err: Error) => {
      clearTimeout(timer);
      if (!started) reject(err);
    };
    const launch = () => {
      attempts++;
      clearTimeout(timer);
      let own: Worker;
      try {
        own = worker = createWorker(workerUrl);
      } catch (err) {
        fail(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      let watching = false;
      // Fermo il servizio, o fermato da «Ricomincia da capo» (allora `worker` non è più questo).
      const stalled = () => {
        if (own !== worker) return;
        own.terminate();
        if (attempts < 2) {
          onProgress('Il database non ha risposto: riparto da capo…');
          launch();
        } else
          fail(
            new Error(
              `il servizio è rimasto senza notizie per ${Math.round(stallMs / 1000)} secondi durante l'avvio, due volte`,
            ),
          );
      };
      own.onerror = (e) => {
        if (own === worker) fail(new Error(e.message || 'Il Worker del servizio non è partito'));
      };
      own.onmessage = (event: MessageEvent<FromWorker>) => {
        if (own !== worker) return;
        const m = event.data;
        if (m.type === 'progress') {
          onProgress(m.message);
          // Ogni fase dopo l'avvio del database rimette il conto da capo.
          if (m.message === DATABASE_START) watching = true;
          if (watching && !started) {
            clearTimeout(timer);
            timer = setTimeout(stalled, stallMs);
          }
        } else if (m.type === 'ready') {
          clearTimeout(timer);
          started = true;
          resolve({
            users: m.users,
            registry: m.registry,
            aft: m.aft,
            chat: m.chat,
            interrupted: m.interrupted,
            requests: m.requests,
            password: m.password,
            ms: m.ms,
          });
        } else if (m.type === 'failed') fail(new Error(m.message));
        else if (m.type === 'response') {
          pending.get(m.id)?.resolve(m.response);
          pending.delete(m.id);
        } else if (m.type === 'request-failed') {
          pending.get(m.id)?.reject(new Error(m.message));
          pending.delete(m.id);
        } else if (m.type === 'code') {
          codeWaiter?.({ code: m.code, loggedIn: m.loggedIn, sessionSince: m.sessionSince });
          codeWaiter = null;
        }
      };
      send({ type: 'start', base });
    };
    launch();
  });
}

/**
 * Ferma il servizio prima di «Ricomincia da capo» (D358): il database vecchio, circa 60 MB, non resta
 * in memoria mentre parte quello nuovo.
 */
export function stopService() {
  worker?.terminate();
  worker = null;
  for (const p of pending.values()) p.reject(new Error('Servizio fermato'));
  pending.clear();
}

/** L'evento che il riquadro ascolta per rileggere subito il codice. */
export const ACCESS_CHANGED = 'dimostrazione-accesso';

/** L'evento della scansione dal telefono (D418), con il codice appena chiesto. */
export const PHONE_SCAN = 'dimostrazione-scansione-telefono';
const PHONE_SCAN_PATH = /^\/api\/pazienti\/[^/]+\/allegati-voce\/telefono$/;
/** Lo scanner del PC (D433): il codice creato in Strumenti e la richiesta dagli «Allegati». */
const PC_PAIRING_PATH = '/api/amministrazione/scanner';
const PC_SCAN_PATH = /^\/api\/pazienti\/[^/]+\/allegati-voce\/scanner$/;

/**
 * Il codice del secondo fattore di chi sta entrando, se si conosce. Dopo «Ricomincia da capo» il
 * servizio è fermo e la pagina sta per ripartire: nessuna risposta, e nessun errore dal giro di ogni
 * secondo del riquadro (con WebKit `worker` era già nullo, giro 888).
 */
export function secondFactorCode(): Promise<Omit<CodeMessage, 'type'>> {
  return new Promise((resolve) => {
    if (!worker) return;
    codeWaiter = resolve;
    send({ type: 'code' });
  });
}

const originalFetch = window.fetch.bind(window);

/** Una chiamata al servizio: è una chiamata /api/ dello stesso indirizzo? */
function serviceUrl(input: RequestInfo | URL): URL | null {
  const raw = input instanceof Request ? input.url : String(input);
  const url = new URL(raw, document.baseURI);
  return url.origin === location.origin && url.pathname.startsWith('/api/') ? url : null;
}

export async function callService(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const body =
    request.method === 'GET' || request.method === 'HEAD' ? null : await request.arrayBuffer();
  const wire: WireRequest = {
    method: request.method,
    url: `${url.pathname}${url.search}`,
    headers,
    body: body && body.byteLength ? body : null,
  };
  const response = await new Promise<WireResponse>((resolve, reject) => {
    // Fermato da «Ricomincia da capo»: rifiutata come le chiamate in corso (`stopService`).
    if (!worker) {
      reject(new Error('Servizio fermato'));
      return;
    }
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    send({ type: 'request', id, request: wire }, wire.body ? [wire.body] : []);
  });
  // Dopo un accesso o un'uscita il codice del riquadro cambia subito: senza aspettare il giro di
  // ogni secondo, che mostrava ancora il codice di chi era entrato prima (suggerimento S5, D259).
  if (url.pathname.startsWith('/api/accesso') || url.pathname === '/api/uscita')
    queueMicrotask(() => window.dispatchEvent(new Event(ACCESS_CHANGED)));
  // Il codice della scansione dal telefono appena chiesto (D418): il riquadro apre qui la pagina
  // del telefono, che nella dimostrazione il telefono non raggiunge.
  if (request.method === 'POST' && response.status === 201 && PHONE_SCAN_PATH.test(url.pathname)) {
    const { codice } = JSON.parse(new TextDecoder().decode(response.body)) as { codice: string };
    queueMicrotask(() => window.dispatchEvent(new CustomEvent(PHONE_SCAN, { detail: codice })));
  }
  // Lo scanner del PC (D433): il PC simulato riceve il codice appena creato, per il pulsante del
  // riquadro, e prende subito la richiesta partita dagli «Allegati».
  if (request.method === 'POST' && response.status === 201 && url.pathname === PC_PAIRING_PATH) {
    const { codice } = JSON.parse(new TextDecoder().decode(response.body)) as { codice: string };
    queueMicrotask(() => pairingCodeCreated(codice));
  }
  if (request.method === 'POST' && response.status === 201 && PC_SCAN_PATH.test(url.pathname))
    queueMicrotask(scanRequested);
  const nullBody = [101, 204, 205, 304].includes(response.status);
  return new Response(nullBody ? null : response.body, {
    status: response.status,
    headers: response.headers,
  });
}

/** Da qui in poi fetch('/api/…') va al servizio nel Worker. */
export function installFetch() {
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = serviceUrl(input);
    if (!url) return originalFetch(input, init);
    const request = new Request(input instanceof Request ? input : url.href, init);
    return callService(request);
  };
}
