import { jpegPdf, type JpegPage } from '@mmg/domain/jpeg-pdf';
import { SCANNER_COLORS, SCANNER_DPI, SCANNER_SIDES } from '@mmg/domain/supplies';

/**
 * Il PC simulato della dimostrazione (D433). Nella dimostrazione il programma per lo scanner non
 * c'è: questo modulo fa la sua parte, con uno scanner simulato. Si abbina con il codice chiesto in
 * Strumenti, sezione «Scanner dei PC», e poi parla con il servizio come il programma vero: le
 * stesse richieste, la credenziale nell'intestazione, il PDF o il perché non è riuscita.
 *
 * Una differenza sola, voluta: il servizio della dimostrazione risponde a una richiesta alla volta
 * (D223), e una domanda che resta aperta fermerebbe l'interfaccia. Il PC simulato fa domande che
 * non aspettano (`secondi: 0`): ogni 20 secondi, per restare collegato, e subito quando dagli
 * «Allegati» parte una richiesta di scansione (`scanRequested`, dal ponte).
 *
 * Le pagine sono disegnate qui, con la scritta «Documento di prova»: niente dati di persone.
 */

/** Ogni quanto il PC simulato si fa sentire: il servizio lo dice collegato per 70 secondi. */
const HEARTBEAT_MS = 20_000;
/** Ogni quanto manda di nuovo l'elenco degli scanner, come il programma vero. */
const LIST_EVERY_MS = 5 * 60_000;

/** Lo scanner simulato: offre tutte le scelte. */
export const SIMULATED_SCANNER = {
  id: 'dimostrazione:1',
  nome: 'Scanner simulato',
  driver: 'simulato',
  lati: [...SCANNER_SIDES],
  colori: [...SCANNER_COLORS],
  dpi: [...SCANNER_DPI],
  note: true,
};

/** Il PC come lo vede il servizio. */
const IDENTITY = {
  computer: 'PC-DIMOSTRAZIONE',
  sistema: 'Browser (dimostrazione)',
  versione: 'dimostrazione',
};

/** Quante pagine dà lo scanner simulato: un foglio sul vetro, due nell'alimentatore, fronte e retro. */
export const pagesFor = (side: string) =>
  side === 'vetro' ? 1 : side === 'alimentatore' ? 2 : side === 'fronte-retro' ? 4 : 0;

export interface SimulatedPcState {
  stato: 'non-abbinato' | 'abbinamento' | 'abbinato' | 'tolto';
  /** Il codice appena creato in Strumenti, da usare con il pulsante del riquadro. */
  codice?: string;
  /** Quando è arrivato il codice: il riquadro si apre. */
  codiceDel?: number;
  studio?: string;
  nome?: string;
  /** L'esito dell'ultima richiesta, come lo direbbe il programma. */
  ultima?: string;
  /** Che cosa non è andato, da dire nel riquadro. */
  problema?: string;
}

interface DeviceRequest {
  id: string;
  scanner: string;
  lato: string;
  colori: string;
  dpi: number;
  pagineMassime: number;
}

let state: SimulatedPcState = { stato: 'non-abbinato' };
let credential: string | null = null;
let listSentAt = 0;
let timer: number | null = null;
let busy = false;
let again = false;
const listeners = new Set<(s: SimulatedPcState) => void>();

const set = (next: SimulatedPcState) => {
  state = next;
  for (const l of listeners) l(state);
};

export const simulatedPcState = () => state;

/** Il riquadro segue lo stato del PC simulato. */
export function watchSimulatedPc(listener: (s: SimulatedPcState) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

interface Answer {
  status: number;
  json: Record<string, unknown>;
}

/** Una richiesta al servizio, come la fa il programma: con la credenziale, senza sessione. */
async function call(path: string, body: object): Promise<Answer> {
  const r = await fetch(`/api/programma-scanner/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(credential ? { authorization: `Bearer ${credential}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const json = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: r.status, json };
}

const reason = (a: Answer) =>
  typeof a.json.errore === 'string' ? a.json.errore : `risposta ${a.status} del servizio`;

/** Dal ponte: l'amministratore ha creato un codice in Strumenti, sezione «Scanner dei PC». */
export function pairingCodeCreated(codice: string) {
  set({ ...state, codice, codiceDel: Date.now(), problema: undefined });
}

/**
 * L'abbinamento con il codice di Strumenti: controllato, poi usato una volta sola. Già abbinato,
 * il PC simulato non si abbina di nuovo, come il programma vero.
 */
export async function pairSimulatedPc() {
  const codice = state.codice;
  if (!codice || credential || state.stato === 'abbinamento') return;
  set({ stato: 'abbinamento', codice });
  try {
    const check = await call('abbinamento/verifica', { codice });
    if (check.status !== 200) {
      set({ stato: 'non-abbinato', problema: `${reason(check)}.` });
      return;
    }
    const paired = await call('abbinamento', { codice, ...IDENTITY });
    if (paired.status !== 201 || typeof paired.json.credenziale !== 'string') {
      set({ stato: 'non-abbinato', problema: `${reason(paired)}.` });
      return;
    }
    credential = paired.json.credenziale;
    listSentAt = 0;
    set({ stato: 'abbinato', studio: String(paired.json.studio), nome: String(paired.json.nome) });
    timer = window.setInterval(() => void contact(), HEARTBEAT_MS);
    await contact();
  } catch {
    // «Ricomincia da capo»: il servizio è fermo e la pagina riparte.
    stop();
  }
}

/** Dal ponte: dagli «Allegati» è partita una richiesta, il PC simulato la prende subito. */
export function scanRequested() {
  if (credential) void contact();
}

function stop() {
  if (timer !== null) window.clearInterval(timer);
  timer = null;
  credential = null;
}

/** L'abbinamento tolto dallo studio: il PC simulato lo dimentica, come il programma vero. */
function forget() {
  stop();
  set({
    stato: 'tolto',
    problema:
      'L’abbinamento è stato tolto dallo studio: per riprovare, crea un codice nuovo in Strumenti.',
  });
}

/** Una domanda al servizio alla volta; una sveglia durante la domanda ne fa un'altra dopo. */
async function contact() {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  try {
    do {
      again = false;
      await ask();
    } while (again && credential);
  } catch {
    stop();
  } finally {
    busy = false;
  }
}

async function ask() {
  if (!credential) return;
  const list = Date.now() - listSentAt >= LIST_EVERY_MS;
  const answer = await call('attesa', {
    secondi: 0,
    ...(list ? { scanner: [SIMULATED_SCANNER] } : {}),
  });
  if (answer.status === 401) return forget();
  if (answer.status !== 200) {
    set({ ...state, problema: `Il servizio non ha risposto: ${reason(answer)}.` });
    return;
  }
  if (list) listSentAt = Date.now();
  if (state.problema) set({ ...state, problema: undefined });
  const request = answer.json.richiesta as DeviceRequest | null;
  if (!request) return;
  await serve(request);
  // Dopo una richiesta se ne guarda subito un'altra, come il programma vero.
  again = true;
}

async function serve(request: DeviceRequest) {
  const pages = pagesFor(request.lato);
  const problem =
    request.scanner !== SIMULATED_SCANNER.id
      ? { codice: 'scanner', messaggio: 'lo scanner chiesto non è collegato a questo PC' }
      : pages === 0
        ? { codice: 'scelta', messaggio: 'lo scanner non offre il lato chiesto' }
        : null;
  if (problem) {
    const failed = await call(`richieste/${request.id}/errore`, {
      codice: problem.codice,
      messaggio: `${problem.messaggio[0]!.toUpperCase()}${problem.messaggio.slice(1)}.`,
    });
    if (failed.status === 401) return forget();
    set({ ...state, ultima: `non riuscita: ${problem.messaggio}.` });
    return;
  }
  const drawn: JpegPage[] = [];
  for (let n = 1; n <= pages; n++) drawn.push(await drawPage(n, pages, request));
  const sent = await call(`richieste/${request.id}/documento`, {
    contenuto: toBase64(jpegPdf(drawn)),
  });
  if (sent.status === 401) return forget();
  set({
    ...state,
    ultima:
      sent.status === 201
        ? `${pages} ${pages === 1 ? 'pagina mandata' : 'pagine mandate'} alla cartella.`
        : `non mandata: ${reason(sent)}.`,
  });
}

const SIDE_NAMES: Record<string, string> = {
  vetro: 'vetro',
  alimentatore: 'alimentatore',
  'fronte-retro': 'alimentatore, fronte e retro',
};
const COLOR_NAMES: Record<string, string> = {
  colori: 'a colori',
  grigi: 'in scala di grigi',
  'bianco-e-nero': 'in bianco e nero',
};

/**
 * Una pagina del documento di prova, larga come un A4 a 150 punti per pollice: la risoluzione
 * chiesta si scrive sulla pagina, ma non si usa, per non riempire la memoria del browser.
 */
async function drawPage(n: number, total: number, request: DeviceRequest): Promise<JpegPage> {
  const width = 1240;
  const height = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fbfaf5';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#1b1b1b';
  ctx.font = '700 64px "IBM Plex Sans", sans-serif';
  ctx.fillText('Documento di prova', 120, 220);
  ctx.font = '400 40px "IBM Plex Sans", sans-serif';
  const side = request.lato === 'fronte-retro' ? (n % 2 === 1 ? ' (fronte)' : ' (retro)') : '';
  const lines = [
    'Scanner simulato della dimostrazione',
    `Pagina ${n} di ${total}${side}`,
    `Lato: ${SIDE_NAMES[request.lato] ?? request.lato}`,
    `Scansione ${COLOR_NAMES[request.colori] ?? request.colori}, ${request.dpi} punti per pollice`,
    'Dati inventati: nessuna persona vera.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, 120, 340 + i * 70));
  // Un timbro rosso e righe di testo finto: si vede se la pagina è a colori, grigia o in bianco e nero.
  ctx.strokeStyle = '#c0392b';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(width - 300, height - 360, 150, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#c0392b';
  ctx.font = '700 44px "IBM Plex Sans", sans-serif';
  ctx.fillText('PROVA', width - 375, height - 345);
  ctx.fillStyle = '#9aa0a6';
  for (let y = 800; y < height - 600; y += 60)
    ctx.fillRect(120, y, width - 240 - ((y / 60) % 3) * 140, 18);
  if (request.colori !== 'colori') {
    const image = ctx.getImageData(0, 0, width, height);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
      const v = request.colori === 'bianco-e-nero' ? (gray < 160 ? 0 : 255) : gray;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(image, 0, 0);
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.8),
  );
  if (!blob) throw new Error('Pagina non disegnata');
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width, height };
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
