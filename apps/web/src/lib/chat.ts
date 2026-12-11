import { useEffect, useRef, useState } from 'react';
import { api } from './api';

/**
 * La chat interna (D479): lo stato per il contatore e per l'elenco, gli avvisi in tempo reale dal
 * servizio (un flusso di eventi del nostro dominio, senza servizi esterni) e, dove il flusso non
 * c'è, lo stato chiesto a intervalli. Le chiamate automatiche non contano come attività: con la
 * sessione bloccata per inattività la chat si ferma fino allo sblocco.
 */
export interface ChatSummary {
  id: string;
  ambito: 'studio' | 'aft';
  tipo: 'tutti' | 'due' | 'gruppo';
  titolo: string;
  nonLetti: number;
  collegato: boolean | null;
  aggiornata: string;
  ultimo: {
    autore: string;
    testo: string;
    ritirato: boolean;
    allegati: number;
    paziente: boolean;
  } | null;
}

export interface ChatState {
  nonLetti: number;
  conversazioni: ChatSummary[];
  ambiti: { studio: boolean; aft: { id: string; nome: string } | null };
  tempoReale: boolean;
}

/** Una risposta del servizio che ha la forma dello stato della chat. */
function isChatState(s: unknown): s is ChatState {
  const c = s as Partial<ChatState> | null;
  return (
    !!c &&
    typeof c === 'object' &&
    typeof c.nonLetti === 'number' &&
    Array.isArray(c.conversazioni) &&
    !!c.ambiti &&
    typeof c.ambiti === 'object'
  );
}

/** Senza il flusso degli avvisi, lo stato si chiede ogni 5 secondi. */
const POLL_MS = 5_000;
/** Chi non può usare la chat (l'amministratore) la ricontrolla ogni 5 minuti. */
const IDLE_MS = 300_000;

export function useChatConnection() {
  const [state, setState] = useState<ChatState | null>(null);
  /** Cresce a ogni avviso o giro: la conversazione aperta si rilegge. */
  const [pulse, setPulse] = useState<{ conversazione: string | null; n: number }>({
    conversazione: null,
    n: 0,
  });
  const reload = useRef<() => void>(() => undefined);

  useEffect(() => {
    let alive = true;
    let source: EventSource | null = null;
    let timer: number | undefined;
    let busy = false;
    const bump = (conversazione: string | null) => setPulse((p) => ({ conversazione, n: p.n + 1 }));
    // «errore»: sessione bloccata o servizio fermo, si riprova al giro dopo; «assente»: una risposta
    // che non è lo stato della chat, e la chat non si mostra.
    const load = async (): Promise<ChatState | 'errore' | 'assente'> => {
      if (busy) return 'errore';
      busy = true;
      try {
        const s = await api<unknown>('/api/chat/stato');
        if (!isChatState(s)) {
          if (alive) setState(null);
          return 'assente';
        }
        if (alive) setState(s);
        return s;
      } catch {
        return 'errore';
      } finally {
        busy = false;
      }
    };
    const poll = (ms: number) => {
      window.clearInterval(timer);
      timer = window.setInterval(() => {
        void load();
        bump(null);
      }, ms);
    };
    reload.current = () => void load();
    void load().then((s) => {
      if (!alive) return;
      if (s === 'errore') return poll(POLL_MS);
      if (s === 'assente' || (!s.ambiti.studio && !s.ambiti.aft)) return poll(IDLE_MS);
      if (!s.tempoReale || typeof EventSource === 'undefined') return poll(POLL_MS);
      source = new EventSource('/api/chat/eventi');
      source.addEventListener('chat', (e) => {
        const d = JSON.parse((e as MessageEvent<string>).data) as { conversazione: string };
        void load();
        bump(d.conversazione);
      });
      // Sessione bloccata o scaduta: il flusso si chiude, e lo stato chiesto a intervalli porta
      // la pagina allo sblocco.
      source.addEventListener('fine', () => {
        source?.close();
        source = null;
        poll(POLL_MS);
      });
      source.onerror = () => {
        if (source?.readyState === EventSource.CLOSED) {
          source = null;
          poll(POLL_MS);
        }
      };
    });
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      source?.close();
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  return { state, pulse, reload: () => reload.current() };
}

/** Le impostazioni di questo dispositivo, nel browser, come le notifiche delle richieste (D461). */
const SOUND_KEY = 'chat-suono';
const NOTIFY_KEY = 'chat-notifiche';
const CHANGED = 'chat-impostazioni';

export function soundOn(): boolean {
  return localStorage.getItem(SOUND_KEY) !== 'no';
}

export function setSound(on: boolean) {
  if (on) localStorage.removeItem(SOUND_KEY);
  else localStorage.setItem(SOUND_KEY, 'no');
  window.dispatchEvent(new Event(CHANGED));
}

export type ChatNotifications = 'non-supportate' | 'bloccate' | 'spente' | 'accese';

const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

export function chatNotifications(): ChatNotifications {
  if (!notificationsSupported()) return 'non-supportate';
  if (Notification.permission === 'denied') return 'bloccate';
  return Notification.permission === 'granted' && localStorage.getItem(NOTIFY_KEY) === 'si'
    ? 'accese'
    : 'spente';
}

/** Accende o spegne le notifiche sul PC; accendendo, il browser chiede il permesso. */
export async function setChatNotifications(on: boolean): Promise<ChatNotifications> {
  if (!notificationsSupported()) return 'non-supportate';
  if (on && (await Notification.requestPermission()) === 'granted')
    localStorage.setItem(NOTIFY_KEY, 'si');
  else localStorage.removeItem(NOTIFY_KEY);
  window.dispatchEvent(new Event(CHANGED));
  return chatNotifications();
}

/** Le impostazioni, aggiornate quando cambiano in un'altra parte della pagina o in un'altra scheda. */
export function useChatSettings() {
  const read = () => ({ suono: soundOn(), notifiche: chatNotifications() });
  const [settings, setSettings] = useState(read);
  useEffect(() => {
    const update = () => setSettings(read());
    window.addEventListener(CHANGED, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(CHANGED, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return settings;
}

let audio: AudioContext | null = null;

/** Due note brevi, fatte dal browser: nessun file da scaricare, nessun servizio esterno. */
export function chime() {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    [660, 880].forEach((f, i) => {
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const at = t + i * 0.12;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
      o.connect(g).connect(audio!.destination);
      o.start(at);
      o.stop(at + 0.2);
    });
  } catch {
    // Il browser non suona: resta il contatore.
  }
}

/**
 * La notifica del sistema operativo, mentre il programma è aperto ma non in vista: chi scrive e
 * dove, mai il testo, che può parlare di un paziente.
 */
export function notifyNewMessage(summary: ChatSummary, onOpen: () => void) {
  if (chatNotifications() !== 'accese') return;
  const who = summary.ultimo?.autore;
  const note = new Notification('Chat', {
    body: who
      ? `Nuovo messaggio da ${who} in «${summary.titolo}»`
      : `Nuovo messaggio in «${summary.titolo}»`,
    tag: `chat-${summary.id}`,
  });
  note.onclick = () => {
    window.focus();
    onOpen();
    note.close();
  };
}
