/**
 * Traccia della pagina per le prove nel browser. Gli ultimi eventi restano in memoria nella
 * pagina: fuoco, scrittura, clic, invii, richieste al servizio, cambi d'indirizzo, campi e moduli
 * aggiunti o tolti, valori che il codice della pagina mette nei campi, scritture nella memoria del
 * browser. Si leggono solo quando una prova cade, e la prova li stampa. Certe cadute delle prove su
 * GitHub non si rifanno qui, nemmeno con la macchina carica: il testo scritto in un campo che non
 * arriva alla pagina (giri 974, 976 e 977 dell'8/12/2026), o che la pagina non ricorda (giro 980).
 * La traccia dice che cosa è successo nella pagina in quel momento. Con quella del giro 990 si è
 * trovata la causa del testo perso: il controllo della versione (`apps/web/src/lib/update.ts`)
 * cambiava il suo stato durante l'evento, prima che React leggesse il campo.
 */
import type { Frame, Page } from 'playwright';

/**
 * Da passare a `addInitScript`: gira nella pagina, e in ogni cornice, prima del suo codice. Non usa
 * nulla di questo modulo, perché Playwright la copia nella pagina come testo.
 */
export function pageTrace() {
  // Gli ultimi eventi, non tutta la prova.
  const kept = 400;
  const w = window as unknown as { traccia: string[] };
  w.traccia = [];
  const push = (x: string) => {
    w.traccia.push(`${Math.round(performance.now())} ${x}`);
    if (w.traccia.length > kept) w.traccia.shift();
  };
  const name = (e: EventTarget | null) =>
    e instanceof HTMLElement
      ? `${e.tagName}#${e.id}:${(e.textContent ?? '').trim().slice(0, 24)}`
      : (e?.constructor.name ?? 'nessuno');
  const value = (e: EventTarget | null) =>
    e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement ? ` v=${e.value}` : '';
  for (const type of ['focusin', 'focusout', 'beforeinput', 'input', 'change', 'click', 'submit'])
    document.addEventListener(
      type,
      (e) => push(`${type} ${name(e.target)}${type.includes('input') ? value(e.target) : ''}`),
      true,
    );
  const wrap =
    (f: typeof fetch): typeof fetch =>
    async (...a: Parameters<typeof fetch>) => {
      const url = String(a[0] instanceof Request ? a[0].url : a[0]);
      push(`richiesta ${url}`);
      try {
        const r = await f(...a);
        push(`risposta ${r.status} ${url}`);
        return r;
      } catch (err) {
        push(`richiesta non riuscita ${url}`);
        throw err;
      }
    };
  // La dimostrazione mette la sua fetch al posto di quella del browser (apps/demo/src/bridge.ts):
  // si avvolge anche quella, così la traccia vede le richieste al servizio nel browser.
  let current = wrap(window.fetch.bind(window));
  Object.defineProperty(window, 'fetch', {
    configurable: true,
    get: () => current,
    set: (f: typeof fetch) => {
      current = wrap(f);
    },
  });
  for (const method of ['pushState', 'replaceState'] as const) {
    const before = history[method].bind(history);
    history[method] = (...a: Parameters<History['pushState']>) => {
      push(`${method} ${String(a[2])}`);
      before(...a);
    };
  }
  // I valori che il codice della pagina mette nei campi già nella pagina: React lo fa quando lo
  // stato cambia. Un testo scritto e poi rimesso com'era si vede qui. I campi appena creati, non
  // ancora nella pagina, no: sarebbero troppi.
  for (const proto of [HTMLInputElement.prototype, HTMLTextAreaElement.prototype]) {
    const d = Object.getOwnPropertyDescriptor(proto, 'value');
    // Il setter di prima, preso dal descrittore come funzione: si chiama con il campo come `this`.
    const set =
      d && (Reflect.get(d, 'set') as ((this: HTMLInputElement, v: string) => void) | undefined);
    if (!d || !set) continue;
    Object.defineProperty(proto, 'value', {
      ...d,
      set(this: HTMLInputElement, v: string) {
        if (this.isConnected) push(`valore messo ${name(this)} = ${String(v).slice(0, 40)}`);
        set.call(this, v);
      },
    });
  }
  // Le scritture nella memoria del browser (sessionStorage, localStorage): una bozza che non torna
  // si vede qui, scritta, tolta o mai scritta (giro 980).
  const storage = Storage.prototype;
  // Le funzioni di prima, prese dal descrittore: si chiamano con la memoria come `this`.
  const original = (k: string) =>
    Object.getOwnPropertyDescriptor(storage, k)?.value as (this: Storage, ...a: string[]) => void;
  const setItem = original('setItem');
  const removeItem = original('removeItem');
  const clear = original('clear');
  storage.setItem = function (this: Storage, key: string, value: string) {
    push(`memoria scritta ${key} = ${String(value).slice(0, 40)}`);
    setItem.call(this, key, value);
  };
  storage.removeItem = function (this: Storage, key: string) {
    push(`memoria tolta ${key}`);
    removeItem.call(this, key);
  };
  storage.clear = function (this: Storage) {
    push('memoria svuotata');
    clear.call(this);
  };
  const watch = (n: Node, what: string) => {
    if (!(n instanceof HTMLElement)) return;
    const fields = n.matches('input, textarea, form')
      ? [n]
      : Array.from(n.querySelectorAll('input, textarea, form'));
    for (const field of fields.slice(0, 5)) push(`${what} ${field.tagName}#${field.id}`);
  };
  document.addEventListener('DOMContentLoaded', () => {
    new MutationObserver((changes) => {
      for (const c of changes) {
        for (const n of c.removedNodes) watch(n, 'tolto');
        for (const n of c.addedNodes) watch(n, 'aggiunto');
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

/** La traccia di una pagina o di una cornice, con l'elemento che ha il fuoco in quel momento. */
export async function readTrace(target: Page | Frame): Promise<string> {
  try {
    const lines = await target.evaluate(() => {
      const active = document.activeElement;
      const field =
        active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
          ? ` v=${active.value}`
          : '';
      return [
        ...((window as unknown as { traccia?: string[] }).traccia ?? []),
        `fuoco adesso: ${active?.tagName}#${active?.id}${field}`,
      ];
    });
    return lines.join('\n');
  } catch {
    return '(traccia non letta: la pagina è chiusa o non risponde)';
  }
}
