import { useEffect, useState } from 'react';
import { api } from './api';

/**
 * Le notifiche delle richieste su questo dispositivo, come in Ready! (D461): si accendono dalla
 * pagina «Richieste» e restano nel browser di questo dispositivo. Avvisano quando cresce il numero
 * delle richieste da trattare o per il medico, senza dati dei pazienti. La pagina chiede i numeri
 * ogni minuto, senza tenere aperta la sessione: con la sessione bloccata per inattività le
 * notifiche si fermano fino allo sblocco.
 */
const KEY = 'notifiche-richieste';
const EVERY_MS = 60_000;

const supported = () => typeof window !== 'undefined' && 'Notification' in window;

export type NotificationState = 'non-supportate' | 'bloccate' | 'spente' | 'accese';

export function notificationState(): NotificationState {
  if (!supported()) return 'non-supportate';
  if (Notification.permission === 'denied') return 'bloccate';
  return Notification.permission === 'granted' && localStorage.getItem(KEY) === 'si'
    ? 'accese'
    : 'spente';
}

/** Accende o spegne le notifiche su questo dispositivo; accendendo, il browser chiede il permesso. */
export async function setNotifications(on: boolean): Promise<NotificationState> {
  if (!supported()) return 'non-supportate';
  if (on && (await Notification.requestPermission()) === 'granted') localStorage.setItem(KEY, 'si');
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(KEY));
  return notificationState();
}

/** Lo stato delle notifiche, aggiornato quando cambia in un'altra parte della pagina. */
export function useNotificationState(): NotificationState {
  const [state, setState] = useState(notificationState);
  useEffect(() => {
    const update = () => setState(notificationState());
    window.addEventListener(KEY, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(KEY, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return state;
}

/** Il giro dei numeri per le notifiche, finché sono accese e chi entra gestisce le richieste. */
export function useRequestNotifications(active: boolean, onOpen: () => void) {
  const state = useNotificationState();
  useEffect(() => {
    if (!active || state !== 'accese') return;
    let alive = true;
    let last: number | null = null;
    const tick = async () => {
      try {
        const c = await api<{ da_trattare: number; per_medico: number }>('/api/richieste/conteggi');
        const n = c.da_trattare + c.per_medico;
        if (alive && last !== null && n > last) {
          const note = new Notification('Richieste dei pazienti', {
            body: `${n} da trattare o per il medico`,
            tag: 'richieste',
          });
          note.onclick = () => {
            window.focus();
            onOpen();
            note.close();
          };
        }
        last = n;
      } catch {
        // Sessione bloccata o servizio fermo: si riprova al giro dopo.
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), EVERY_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
    // onOpen cambia a ogni disegno: il giro non ricomincia per questo.
  }, [active, state]);
}
