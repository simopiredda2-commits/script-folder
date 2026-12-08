/**
 * Visore dei documenti della dimostrazione (D221). Nell'artifact non si aprono schede nuove: i
 * collegamenti a /api/… (PDF, CSV, rapporti) e i PDF che l'interfaccia apre con window.open si
 * mostrano qui, in un riquadro della pagina. I PDF li disegna pdf.js.
 *
 * I file si scaricano con la capacità «downloads» di claude.ai (D409): chi guarda conferma il
 * salvataggio. Un collegamento «Scarica» salva il file; un documento nel visore ha il pulsante
 * «Scarica». Dove la capacità non c'è (fuori da claude.ai, o in una vista che non salva), o per un
 * tipo di file che claude.ai non salva (gli XML), il file si mostra nel visore, come prima.
 */
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { holdFocusIn } from './modal';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

let lastFocus: Element | null = null;
/** Rimette raggiungibile la pagina dietro il visore. */
let release: () => void = () => undefined;

const NOTE =
  'Nella dimostrazione il documento si apre qui: nel programma vero si apre in una scheda nuova, da stampare o salvare.';
const NOTE_SAVE =
  'Nella dimostrazione il documento si apre qui; «Scarica» lo salva, con la conferma di claude.ai. Nel programma vero si apre in una scheda nuova, da stampare o salvare.';

/** Il salvataggio di claude.ai (contratto 0.2.107): `save` si risolve solo se chi guarda accetta. */
interface Downloads {
  save(request: { filename: string; data: Blob }): Promise<{ status: 'saved' | 'delivered' }>;
}

/** La capacità, quando claude.ai la dà; null finché non risponde, e se non c'è. */
let downloads: Downloads | null = null;

/** Le estensioni che claude.ai salva (contratto 0.2.107). Gli XML e gli ODT no. */
const SAVABLE = new Set(
  (
    'gif png jpg jpeg webp mp4 webm mov txt json md docx pptx epub csv ttf html svg pdf xlsx zip ' +
    'fig ics mp3 m4a tif tiff otf woff2 psd ai sketch'
  ).split(' '),
);

const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';

/** Le estensioni per i file senza nome, dal loro tipo. */
const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'text/csv': 'csv',
  'application/json': 'json',
  'text/html': 'html',
  'text/plain': 'txt',
  'application/zip': 'zip',
  'application/xml': 'xml',
  'text/xml': 'xml',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

/** Il nome del file: quello che dà il servizio, se no quello del collegamento o del titolo. */
function nameOf(res: Response | null, blob: Blob, fallback: string): string {
  const disposition = res?.headers.get('content-disposition') ?? '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim());
    } catch {
      /* il nome non si legge: si usa l'altro */
    }
  }
  const plain =
    /filename="([^"]+)"/i.exec(disposition)?.[1] ?? /filename=([^;]+)/i.exec(disposition)?.[1];
  if (plain?.trim()) return plain.trim();
  if (extensionOf(fallback)) return fallback;
  const extension = EXTENSIONS[blob.type.split(';')[0]!.trim()];
  // «Promemoria (PDF)» diventa «promemoria.pdf».
  const base =
    fallback
      .replace(/\s*\((?:PDF|CSV|HTML|XML|ZIP)\)\s*$/i, '')
      .trim()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '') || 'documento';
  return extension ? `${base.toLowerCase()}.${extension}` : base.toLowerCase();
}

/** Avviso breve in fondo alla pagina, letto anche dal lettore di schermo. */
function notify(text: string) {
  // Con il visore aperto il resto della pagina è inerte (modal.ts): l'avviso va nel visore.
  const host = document.getElementById('dimo-visore') ?? document.body;
  let box = document.getElementById('dimo-avviso-file');
  if (!box) {
    box = document.createElement('p');
    box.id = 'dimo-avviso-file';
    box.className = 'dimo-avviso-file';
    box.setAttribute('role', 'status');
  }
  const status = box;
  if (status.parentElement !== host) {
    status.textContent = '';
    host.append(status);
  }
  // Il testo arriva quando la regione è già nella pagina: così il lettore di schermo lo legge. Poi
  // sparisce da solo, se nel frattempo non è arrivato un altro avviso.
  setTimeout(() => {
    status.textContent = text;
    setTimeout(() => {
      if (status.textContent === text) status.textContent = '';
    }, 8000);
  }, 100);
}

/**
 * Offre il file a claude.ai. «mostra»: il salvataggio qui non c'è, il file va nel visore. Chi
 * rifiuta non si richiede di nuovo (contratto: mai riprovare da soli).
 */
async function offer(blob: Blob, name: string): Promise<'salvato' | 'rifiutato' | 'mostra'> {
  if (!downloads || !SAVABLE.has(extensionOf(name))) return 'mostra';
  try {
    const r = await downloads.save({ filename: name, data: blob });
    if (r.status === 'saved') notify(`File salvato: ${name}.`);
    return 'salvato';
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'declined') return 'rifiutato';
    if (code === 'rate_limited') {
      notify('C’è già una richiesta di salvataggio aperta: riprova tra poco.');
      return 'rifiutato';
    }
    if (code === 'host_unavailable') {
      downloads = null;
      notify(
        'Qui i file non si salvano: per salvarli apri la dimostrazione in un browser o sul computer.',
      );
      return 'mostra';
    }
    // Il file troppo grande, o un tipo che qui non si salva: si mostra, senza toccare gli altri.
    if (code === 'too_large' || code === 'rejected_extension' || code === 'extension_not_enabled')
      return 'mostra';
    // Il salvataggio non si usa in questa vista: da qui in poi i file vanno nel visore.
    downloads = null;
    return 'mostra';
  }
}

/**
 * Chiede la capacità a claude.ai: la risposta arriva dopo, anche dopo un minuto, o mai. Una
 * risposta inattesa, o un errore, non ferma la dimostrazione: i file restano nel visore.
 */
function connectDownloads() {
  const claude = (window as { claude?: { use?: (name: string) => unknown } }).claude;
  const use = claude?.use;
  if (typeof use !== 'function') return;
  void Promise.resolve()
    .then(() => use.call(claude, 'downloads'))
    .then(
      (ns) => {
        if (ns && typeof (ns as Partial<Downloads>).save === 'function')
          downloads = ns as Downloads;
      },
      () => undefined,
    );
}

export function closeViewer() {
  const open = document.getElementById('dimo-visore');
  if (!open) return;
  open.remove();
  release();
  release = () => undefined;
  if (lastFocus instanceof HTMLElement) lastFocus.focus();
}

function frame(title: string, note = NOTE): HTMLElement {
  closeViewer();
  lastFocus = document.activeElement;
  const overlay = document.createElement('div');
  overlay.id = 'dimo-visore';
  overlay.className = 'dimo-visore';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'dimo-visore-titolo');
  overlay.innerHTML = `
    <div class="dimo-visore-riquadro">
      <div class="dimo-visore-testata">
        <h2 id="dimo-visore-titolo"></h2>
        <button type="button" class="dimo-visore-chiudi">Chiudi</button>
      </div>
      <p class="dimo-visore-nota"></p>
      <div class="dimo-visore-corpo" tabindex="0"></div>
    </div>`;
  overlay.querySelector('h2')!.textContent = title;
  overlay.querySelector('.dimo-visore-nota')!.textContent = note;
  overlay.querySelector('button')!.addEventListener('click', closeViewer);
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeViewer();
  });
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeViewer();
  });
  document.body.append(overlay);
  release = holdFocusIn(overlay);
  overlay.querySelector<HTMLButtonElement>('.dimo-visore-chiudi')!.focus();
  return overlay.querySelector<HTMLElement>('.dimo-visore-corpo')!;
}

const kb = (n: number) => (n < 1024 ? `${n} byte` : `${Math.round(n / 1024)} KB`);

/**
 * Filigrana su ogni pagina: i documenti della dimostrazione hanno numeri inventati (NRE,
 * protocolli) e non valgono nulla, ma somigliano a quelli veri. Si vede a colpo d'occhio.
 */
function watermark(context: CanvasRenderingContext2D, width: number, height: number) {
  const size = Math.round(width / 22);
  context.save();
  context.translate(width / 2, height / 2);
  context.rotate(-Math.atan2(height, width));
  context.font = `700 ${size}px sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = 'rgba(190, 30, 45, 0.28)';
  const step = size * 4;
  for (let y = -height; y <= height; y += step)
    context.fillText('DIMOSTRAZIONE – DOCUMENTO NON VALIDO', 0, y);
  context.restore();
}

async function renderPdf(body: HTMLElement, bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes }).promise;
  const width = Math.min(body.clientWidth || 800, 900) - 24;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const scale = width / base.width;
    const ratio = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: scale * ratio });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `Pagina ${i} di ${doc.numPages}`);
    body.append(canvas);
    const context = canvas.getContext('2d')!;
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    watermark(context, canvas.width, canvas.height);
  }
}

/** Il pulsante «Scarica» nella testata del visore, se il file si può salvare da qui. */
function saveButton(body: HTMLElement, blob: Blob, name: string) {
  if (!downloads || !SAVABLE.has(extensionOf(name))) return;
  const overlay = body.closest('#dimo-visore')!;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dimo-visore-scarica';
  button.textContent = 'Scarica';
  button.setAttribute('aria-label', `Scarica ${name}`);
  button.addEventListener('click', () => {
    void offer(blob, name).then((outcome) => {
      if (outcome !== 'mostra') return;
      // Il salvataggio qui non c'è più: il pulsante si toglie, il documento resta. Il fuoco va su
      // «Chiudi», dentro il visore.
      overlay.querySelector<HTMLElement>('.dimo-visore-chiudi')?.focus();
      button.remove();
      overlay.querySelector('.dimo-visore-nota')!.textContent = NOTE;
    });
  });
  overlay.querySelector('.dimo-visore-chiudi')!.before(button);
  overlay.querySelector('.dimo-visore-nota')!.textContent = NOTE_SAVE;
}

async function show(blob: Blob, title: string, name = title) {
  const body = frame(title);
  saveButton(body, blob, nameOf(null, blob, name));
  const type = blob.type.split(';')[0]!.trim();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdf = type === 'application/pdf' || (bytes[0] === 0x25 && bytes[1] === 0x50);
  try {
    if (pdf) await renderPdf(body, bytes);
    else if (/^text\/|json|csv|xml/.test(type)) {
      const text = new TextDecoder().decode(bytes);
      const pre = document.createElement('pre');
      pre.textContent =
        type === 'text/html'
          ? (new DOMParser().parseFromString(text, 'text/html').body.textContent ?? '').trim()
          : text;
      body.append(pre);
    } else {
      const p = document.createElement('p');
      p.textContent = `File di tipo ${type || 'sconosciuto'} (${kb(bytes.length)}): nella dimostrazione non si apre.`;
      body.append(p);
    }
  } catch (err) {
    const p = document.createElement('p');
    p.className = 'dimo-visore-errore';
    p.textContent = `Il documento non si è aperto: ${err instanceof Error ? err.message : String(err)}`;
    body.append(p);
  }
}

/**
 * Un file del servizio: con «save» (un collegamento «Scarica») si salva con la conferma di
 * claude.ai; se qui non si salva, o se non si chiede di salvarlo, si mostra nel visore.
 */
async function openFromService(path: string, title: string, save = false, fallbackName = title) {
  const res = await fetch(path);
  if (!res.ok) {
    let message = `Errore ${res.status}`;
    try {
      message = ((await res.json()) as { errore?: string }).errore ?? message;
    } catch {
      /* il corpo non è JSON */
    }
    const body = frame(title);
    const p = document.createElement('p');
    p.className = 'dimo-visore-errore';
    p.textContent = message;
    body.append(p);
    return;
  }
  const blob = await res.blob();
  const name = nameOf(res, blob, fallbackName);
  if (save && (await offer(blob, name)) !== 'mostra') return;
  await show(blob, title, name);
}

/**
 * Un documento del servizio nel visore. Se non arriva (il servizio nel browser non risponde), il
 * visore lo dice, invece di lasciare un errore non gestito e nessun riquadro (D232).
 */
function openDocument(load: () => Promise<void>, title: string) {
  load().catch((err: unknown) => {
    const body = frame(title);
    const p = document.createElement('p');
    p.className = 'dimo-visore-errore';
    p.textContent = `Il documento non si è aperto: ${err instanceof Error ? err.message : String(err)}`;
    body.append(p);
  });
}

const serviceUrl = (href: string) => {
  const url = new URL(href, document.baseURI);
  return url.origin === location.origin && url.pathname.startsWith('/api/') ? url : null;
};

export function installDocumentViewer() {
  connectDownloads();
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute('href') ?? '';
      const title = a.textContent?.trim() || 'Documento';
      const save = a.hasAttribute('download');
      // Un file fatto dalla pagina (saveFile): nella cornice il browser non lo scaricherebbe.
      if (save && href.startsWith('blob:')) {
        e.preventDefault();
        const name = a.getAttribute('download') || title;
        openDocument(async () => {
          const blob = await (await fetch(href)).blob();
          if ((await offer(blob, name)) === 'mostra') await show(blob, title, name);
        }, title);
        return;
      }
      const url = serviceUrl(href);
      if (!url) return;
      e.preventDefault();
      openDocument(
        () =>
          openFromService(
            `${url.pathname}${url.search}`,
            title,
            save,
            a.getAttribute('download') || title,
          ),
        title,
      );
    },
    true,
  );
  const original = window.open.bind(window);
  window.open = (url?: string | URL, target?: string, features?: string) => {
    // Una scheda vuota da riempire dopo (Fascicolo regionale, D220): nella cornice non serve, e
    // la pagina offre il collegamento, che si apre qui.
    if (!url) return null;
    const href = String(url);
    if (href.startsWith('blob:')) {
      openDocument(async () => show(await (await fetch(href)).blob(), 'Documento'), 'Documento');
      return null;
    }
    const api = serviceUrl(href);
    if (api) {
      openDocument(() => openFromService(`${api.pathname}${api.search}`, 'Documento'), 'Documento');
      return null;
    }
    return original(url, target, features);
  };
}

/**
 * Una pagina HTML dei simulatori (SPID, CIE, Fascicolo) nel visore: nel programma vero è un'altra
 * pagina del browser. I moduli e i collegamenti tornano a `navigate`, che li gira al servizio.
 */
export function showPage(html: string, base: URL, navigate: (url: URL) => void) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const body = frame(
    doc.title || 'Pagina simulata',
    'Nella dimostrazione questa pagina simulata si apre qui: nel programma vero è la pagina del servizio regionale, nel browser.',
  );
  doc.querySelectorAll('script').forEach((el) => el.remove());
  const page = document.createElement('div');
  page.className = 'dimo-visore-pagina';
  page.append(...Array.from(doc.body.childNodes).map((n) => document.importNode(n, true)));
  body.append(page);
  page.addEventListener('submit', (e) => {
    const form = e.target as HTMLFormElement;
    e.preventDefault();
    const action = new URL(form.getAttribute('action') ?? base.href, base);
    const data = new FormData(form);
    const submitter = e.submitter;
    if (submitter instanceof HTMLButtonElement && submitter.name)
      data.append(submitter.name, submitter.value);
    for (const [k, v] of data) if (typeof v === 'string') action.searchParams.append(k, v);
    navigate(action);
  });
  page.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a) return;
    e.preventDefault();
    navigate(new URL(a.getAttribute('href')!, base));
  });
}
