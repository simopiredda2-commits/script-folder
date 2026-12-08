import { PROGRAM_VERSION } from '@mmg/domain/release';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { api, onRequestsInFlight, requestsInFlight } from './api';
import { readStored, writeStored } from './storage';

/**
 * Aggiornamenti del programma (D406). Il programma è in cloud: la versione nuova vale dal primo
 * caricamento della pagina. Una pagina aperta durante l'aggiornamento resta alla versione con cui
 * è stata caricata: chiede al servizio la versione, e se non è più la sua lo dice e si aggiorna
 * da sola quando non c'è lavoro in corso. La richiesta non conta come attività (D406): una pagina
 * lasciata aperta si blocca lo stesso per inattività.
 */

/** La versione di questa pagina: quella con cui è stata costruita. */
export const PAGE_VERSION = PROGRAM_VERSION;

/** Ogni quanto la pagina chiede al servizio la versione e gli avvisi. */
export const STATUS_EVERY_MS = 5 * 60_000;

/** Dopo quanto senza attività la pagina si aggiorna da sola, se non vi si è scritto niente. */
export const IDLE_RELOAD_MS = 60_000;

/** Ogni quanto la pagina guarda se è il momento di aggiornarsi. */
const CHECK_EVERY_MS = 5_000;

/** Un avviso di SCRIPT: una manutenzione programmata o un cambiamento in arrivo. */
export interface ServiceNoticeView {
  id: string;
  tipo: 'manutenzione' | 'cambiamento';
  testo: string;
  inizio: string;
  fine: string | null;
}

/** Le «Novità» di un rilascio, come le manda il servizio. */
export interface ReleaseNotesView {
  versione: string;
  data: string;
  voci: string[];
}

export interface ServiceStatus {
  versione: string;
  avvisi: ServiceNoticeView[];
}

/**
 * La versione del servizio e gli avvisi: alla prima disegnata, ogni cinque minuti e quando la
 * pagina torna in vista. `first` dice se la versione nuova è arrivata con la prima risposta, cioè
 * appena aperta la pagina.
 */
export function useServiceStatus(): { status: ServiceStatus | null; first: boolean } {
  const [state, setState] = useState<{ status: ServiceStatus | null; first: boolean }>({
    status: null,
    first: true,
  });
  useEffect(() => {
    let alive = true;
    let answered = false;
    const ask = () => {
      api<ServiceStatus>('/api/servizio')
        .then((status) => {
          if (!alive) return;
          setState({ status, first: !answered });
          answered = true;
        })
        // Senza risposta resta quello che si sapeva: un'altra prova fra cinque minuti.
        .catch(() => undefined);
    };
    ask();
    const timer = setInterval(ask, STATUS_EVERY_MS);
    const visible = () => {
      if (document.visibilityState === 'visible') ask();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  return state;
}

/** Che cosa la pagina sa quando decide se aggiornarsi da sola. */
export interface ReloadFacts {
  /** Chiamate al servizio in corso: un invio, un salvataggio, un file. */
  inFlight: number;
  /** Si è scritto in un campo di questa pagina da quando è stata aperta. */
  typed: boolean;
  /** La pagina non è in vista (un'altra scheda, il computer bloccato). */
  hidden: boolean;
  /** Da quanto nessuno usa la pagina (tastiera, clic, tocco, rotella). */
  idleMs: number;
  /** La versione nuova è arrivata appena aperta la pagina. */
  justOpened: boolean;
  /** Si è cambiata pagina da quando è arrivata la versione nuova. */
  pageChanged: boolean;
}

/**
 * Quando la pagina si aggiorna da sola: mai con una chiamata in corso; al cambio di pagina sempre,
 * perché la pagina lasciata non tiene più quello che vi era scritto (le bozze che restano sono
 * nella memoria della scheda, che il ricaricamento non tocca); altrimenti solo se nella pagina non
 * si è scritto niente, e la pagina è nascosta, appena aperta o ferma da un minuto.
 */
export function shouldReloadNow(f: ReloadFacts): boolean {
  if (f.inFlight > 0) return false;
  if (f.pageChanged) return true;
  if (f.typed) return false;
  return f.hidden || f.justOpened || f.idleMs >= IDLE_RELOAD_MS;
}

/** I campi in cui si scrive: un cambiamento lì può essere lavoro non salvato. */
function isField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  );
}

const ACTIVITY_EVENTS = ['keydown', 'pointerdown', 'touchstart', 'wheel'] as const;

/** La versione per cui la scheda si è già ricaricata da sola (memoria della scheda). */
const TRIED_KEY = 'aggiornamento-tentato';

/**
 * Aggiorna la pagina da sola quando il servizio ha una versione diversa (`target`) e il momento è
 * quello giusto (`shouldReloadNow`). Da sola una volta sola per versione: se dopo il
 * ricaricamento la pagina è ancora quella vecchia (una copia rimasta in memoria nel browser),
 * resta l'avviso con «Aggiorna ora», invece di ricaricare senza fine. Restituisce se nella pagina
 * si è scritto, per dirlo nell'avviso, e l'aggiornamento chiesto da chi usa la pagina.
 */
export function useUpdateReload(
  target: string | null,
  justOpened: boolean,
  reload: () => void = () => window.location.reload(),
): { typed: boolean; reloadNow: () => void } {
  const available = target !== null && target !== PAGE_VERSION;
  const location = useLocation();
  const page = `${location.pathname}${location.search}`;
  const [typed, setTyped] = useState(false);
  const typedRef = useRef(false);
  const lastActivity = useRef(Date.now());
  const pageAtUpdate = useRef<string | null>(null);
  const done = useRef(false);

  const reloadNow = useCallback(() => {
    if (done.current) return;
    done.current = true;
    reload();
  }, [reload]);

  // Si è scritto in un campo: fino al cambio di pagina la pagina non si aggiorna da sola.
  useEffect(() => {
    let later: ReturnType<typeof setTimeout> | undefined;
    const wrote = (e: Event) => {
      if (!isField(e.target) || typedRef.current) return;
      typedRef.current = true;
      // Lo stato cambia dopo l'evento, non durante. Questo ascoltatore viene prima di React: un
      // cambio di stato qui fa disegnare a React, prima che legga il campo, anche gli
      // aggiornamenti in attesa (la risposta di una chiamata appena arrivata); il campo torna al
      // valore che React conosce e il testo appena scritto si perde (giro 990 dell'8/12/2026).
      later = setTimeout(() => {
        if (typedRef.current) setTyped(true);
      }, 0);
    };
    const active = () => {
      lastActivity.current = Date.now();
    };
    document.addEventListener('input', wrote, true);
    document.addEventListener('change', wrote, true);
    for (const e of ACTIVITY_EVENTS)
      window.addEventListener(e, active, { capture: true, passive: true });
    return () => {
      clearTimeout(later);
      document.removeEventListener('input', wrote, true);
      document.removeEventListener('change', wrote, true);
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, active, { capture: true });
    };
  }, []);

  // Una pagina nuova comincia senza niente di scritto.
  useEffect(() => {
    typedRef.current = false;
    setTyped(false);
  }, [page]);

  useEffect(() => {
    if (!available || readStored<string | null>(TRIED_KEY, null) === target) return;
    if (pageAtUpdate.current === null) pageAtUpdate.current = page;
    const check = () => {
      if (done.current) return;
      if (
        shouldReloadNow({
          inFlight: requestsInFlight(),
          typed: typedRef.current,
          hidden: document.visibilityState === 'hidden',
          idleMs: Date.now() - lastActivity.current,
          justOpened,
          pageChanged: pageAtUpdate.current !== page,
        })
      ) {
        writeStored(TRIED_KEY, target);
        reloadNow();
      }
    };
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    const off = onRequestsInFlight((n) => {
      if (n === 0) check();
    });
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      off();
      document.removeEventListener('visibilitychange', check);
    };
  }, [available, target, justOpened, page, reloadNow]);

  return { typed, reloadNow };
}
