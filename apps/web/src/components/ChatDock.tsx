import {
  CHAT_ATTACHMENTS_MAX,
  CHAT_GROUP_MEMBERS_MAX,
  CHAT_GROUP_NAME_MAX,
  CHAT_TEXT_MAX,
} from '@mmg/domain/chat';
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MAX_MB, ATTACHMENT_TYPES } from '@mmg/domain/supplies';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { api, asApiError, ApiError } from '../lib/api';
import {
  chime,
  notifyNewMessage,
  setChatNotifications,
  setSound,
  useChatConnection,
  useChatSettings,
  type ChatState,
  type ChatSummary,
} from '../lib/chat';
import { date, fileSize, longDate, studioToday, time } from '../lib/format';
import { patientIdOf, useOpenRecords } from '../lib/openRecords';
import { readAttachment } from './Attachments';
import { ConfirmQuestion, ErrorMessage, Loading } from './common';
import { Icon } from './Icon';
import { PatientPicker, type PickedPatient } from './PatientPicker';

/**
 * La chat interna (D479), in una finestra in basso a destra sopra ogni pagina, come le chat sul
 * desktop: si scrive mentre si lavora alla cartella, alle ricette o all'agenda, e si riduce a un
 * pulsante con il numero dei messaggi non letti. I fumetti di chi scrive e di chi riceve hanno due
 * toni del blu di SCRIPT.
 */

interface Person {
  id: string;
  nome: string;
  ruolo: string;
  studio: string | null;
  collegato: boolean;
}

interface Overview {
  contatti: { studio: Person[]; aft: Person[] };
  ambiti: { studio: boolean; aft: { id: string; nome: string } | null };
}

type PatientView =
  | { apri: 'cartella'; id: string; nome: string; codiceFiscale: string }
  | { apri: 'aft'; nome: string; codiceFiscale: string }
  | { apri: null; nota: string };

interface Message {
  id: string;
  autore: { id: string; nome: string };
  mio: boolean;
  testo: string;
  ora: string;
  modificatoIl: string | null;
  ritirato: boolean;
  modificabileFino: string | null;
  paziente: PatientView | null;
  allegati: { id: string; nome: string; tipo: string; dimensione: number }[];
}

interface Thread {
  conversazione: {
    id: string;
    ambito: 'studio' | 'aft';
    tipo: 'tutti' | 'due' | 'gruppo';
    titolo: string;
    partecipanti: (Person & { io: boolean })[];
    puoScrivere: boolean;
    motivo: string | null;
    puoAggiungere: boolean;
    puoUscire: boolean;
    avvisi: string[];
  };
  messaggi: Message[];
  altri: boolean;
  lettoFino: string | null;
}

type View =
  | { kind: 'elenco' }
  | { kind: 'conversazione'; id: string }
  | { kind: 'nuova' }
  | { kind: 'gruppo' };

const SCOPE_LABELS = { studio: 'Studio', aft: 'AFT' } as const;

/** Il giorno di un istante nel fuso dello studio, come AAAA-MM-GG. */
const dayOf = (iso: string) => studioToday(new Date(iso));

function dayLabel(day: string, today: string): string {
  if (day === today) return 'Oggi';
  const [y, m, d] = today.split('-').map(Number);
  const yesterday = new Date(Date.UTC(y!, m! - 1, d! - 1)).toISOString().slice(0, 10);
  return day === yesterday ? 'Ieri' : longDate(day);
}

function preview(c: ChatSummary): string {
  const u = c.ultimo;
  if (!u) return 'Nessun messaggio';
  const what = u.ritirato
    ? 'Messaggio ritirato'
    : u.testo ||
      (u.allegati > 0
        ? u.allegati === 1
          ? '1 allegato'
          : `${u.allegati} allegati`
        : u.paziente
          ? 'Paziente menzionato'
          : '');
  return c.tipo === 'due' && u.autore !== 'Tu' ? what : `${u.autore}: ${what}`;
}

function Presence({ on }: { on: boolean | null }) {
  if (on === null) return null;
  return (
    <span
      className={on ? 'chat-presenza chat-collegato' : 'chat-presenza'}
      title={on ? 'Collegato' : 'Non collegato'}
    >
      <span className="visivamente-nascosto">{on ? 'collegato' : 'non collegato'}</span>
    </span>
  );
}

export function ChatDock() {
  const { state, pulse, reload } = useChatConnection();
  const settings = useChatSettings();
  const [open, setOpen] = useState(false);
  const [big, setBig] = useState(false);
  const [view, setView] = useState<View>({ kind: 'elenco' });
  const [said, setSaid] = useState('');
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const seen = useRef<Map<string, number> | null>(null);
  const where = useRef({ open, view });
  where.current = { open, view };

  const openConversation = (id: string) => {
    setView({ kind: 'conversazione', id });
    setOpen(true);
  };

  // Un messaggio nuovo da un collega: suono, avviso del sistema operativo se il programma non è in
  // vista, annuncio per il lettore di schermo. Non per la conversazione che si sta guardando.
  useEffect(() => {
    if (!state) return;
    const before = seen.current;
    seen.current = new Map(state.conversazioni.map((c) => [c.id, c.nonLetti]));
    if (!before) return;
    const looking = document.visibilityState === 'visible' && document.hasFocus();
    const fresh = state.conversazioni.filter(
      (c) =>
        c.nonLetti > (before.get(c.id) ?? 0) &&
        !(
          looking &&
          where.current.open &&
          where.current.view.kind === 'conversazione' &&
          where.current.view.id === c.id
        ),
    );
    if (fresh.length === 0) return;
    if (settings.suono) chime();
    if (!looking) for (const c of fresh) notifyNewMessage(c, () => openConversation(c.id));
    const c = fresh[0]!;
    setSaid(
      c.ultimo
        ? `Nuovo messaggio da ${c.ultimo.autore} in «${c.titolo}»`
        : `Nuovo messaggio in «${c.titolo}»`,
    );
  }, [state, settings.suono]);

  // Ridotta con il suo pulsante o con Esc, il fuoco torna al fumetto; aprendo una cartella dalla
  // chat resta alla pagina nuova.
  const backToLauncher = useRef(false);
  const minimize = () => {
    backToLauncher.current = true;
    setOpen(false);
  };

  useEffect(() => {
    if (open) panel.current?.focus();
    else if (backToLauncher.current) launcher.current?.focus();
    backToLauncher.current = false;
  }, [open]);

  if (!state || (!state.ambiti.studio && !state.ambiti.aft)) return null;
  const both = state.ambiti.studio && !!state.ambiti.aft;

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      minimize();
    }
  };

  return (
    <section className="chat-dock" aria-label="Chat">
      {open && (
        <div
          id="chat-pannello"
          ref={panel}
          tabIndex={-1}
          className={big ? 'chat-pannello chat-grande' : 'chat-pannello'}
          onKeyDown={onKey}
        >
          <div className="chat-comandi">
            <Link
              to="/aiuto/chat"
              className="aiuto-pagina"
              aria-label="Aiuto: Chat dello studio e dell’AFT"
              title="Aiuto: Chat dello studio e dell’AFT"
            >
              <span className="aiuto-cerchio" aria-hidden="true">
                ?
              </span>
            </Link>
            <button
              type="button"
              className="pulsante pulsante-piatto chat-icona"
              onClick={() => setBig(!big)}
              aria-label={big ? 'Rimpicciolisci la chat' : 'Ingrandisci la chat'}
              title={big ? 'Rimpicciolisci la chat' : 'Ingrandisci la chat'}
            >
              <Icon name={big ? 'rimpicciolisci' : 'ingrandisci'} />
            </button>
            <button
              type="button"
              className="pulsante pulsante-piatto chat-icona"
              onClick={minimize}
              aria-label="Riduci la chat"
              title="Riduci la chat"
            >
              <Icon name="riduci" />
            </button>
          </div>
          {view.kind === 'elenco' && (
            <ConversationList
              state={state}
              both={both}
              onOpen={openConversation}
              onNew={() => setView({ kind: 'nuova' })}
              onGroup={() => setView({ kind: 'gruppo' })}
              settings={settings}
            />
          )}
          {view.kind === 'conversazione' && (
            <Conversation
              key={view.id}
              id={view.id}
              visible={open}
              unread={state.conversazioni.find((c) => c.id === view.id)?.nonLetti ?? 0}
              pulse={pulse}
              onBack={() => setView({ kind: 'elenco' })}
              onChanged={reload}
              onLeave={() => {
                reload();
                setView({ kind: 'elenco' });
              }}
              onAway={() => setOpen(false)}
            />
          )}
          {view.kind === 'nuova' && (
            <NewDirect
              both={both}
              onBack={() => setView({ kind: 'elenco' })}
              onOpen={(id) => {
                reload();
                openConversation(id);
              }}
            />
          )}
          {view.kind === 'gruppo' && (
            <NewGroup
              state={state}
              onBack={() => setView({ kind: 'elenco' })}
              onOpen={(id) => {
                reload();
                openConversation(id);
              }}
            />
          )}
        </div>
      )}
      {/* Ridotta, la chat è un pulsante tondo con il fumetto e il numero dei non letti. */}
      {!open && (
        <button
          ref={launcher}
          type="button"
          className="pulsante pulsante-primario chat-pulsante"
          aria-label={
            state.nonLetti > 0
              ? `Chat, ${state.nonLetti === 1 ? '1 messaggio non letto' : `${state.nonLetti} messaggi non letti`}`
              : 'Chat'
          }
          title="Chat"
          onClick={() => setOpen(true)}
          data-guida="chat"
        >
          <ChatSymbol />
          {state.nonLetti > 0 && (
            <span className="contatore" aria-hidden="true">
              {state.nonLetti > 99 ? '99+' : state.nonLetti}
            </span>
          )}
        </button>
      )}
      <p className="visivamente-nascosto" aria-live="polite">
        {said}
      </p>
    </section>
  );
}

/**
 * Il simbolo della chat: un fumetto pieno con i tre puntini vuoti, che lasciano vedere il blu del
 * pulsante.
 */
function ChatSymbol() {
  const dot = (x: number) => `M${x - 1.25} 10.5a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0z`;
  return (
    <svg className="chat-simbolo" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fillRule="evenodd"
        d={`M6 4h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-7.5L6 20.5V17a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z${dot(8)}${dot(12)}${dot(16)}`}
      />
    </svg>
  );
}

function Heading({ children, onBack }: { children: ReactNode; onBack?: () => void }) {
  return (
    <div className="chat-testata">
      {onBack && (
        <button
          type="button"
          className="pulsante pulsante-piatto chat-icona"
          onClick={onBack}
          aria-label="Tutte le conversazioni"
          title="Tutte le conversazioni"
        >
          <Icon name="indietro" />
        </button>
      )}
      <h2>{children}</h2>
    </div>
  );
}

function ConversationList({
  state,
  both,
  onOpen,
  onNew,
  onGroup,
  settings,
}: {
  state: ChatState;
  both: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onGroup: () => void;
  settings: ReturnType<typeof useChatSettings>;
}) {
  const today = studioToday();
  return (
    <>
      <Heading>Chat</Heading>
      <div className="chat-corpo">
        <div className="chat-nuove">
          <button type="button" className="pulsante pulsante-piccolo" onClick={onNew}>
            <Icon name="aggiungi" /> <span>Nuova conversazione a due</span>
          </button>
          <button type="button" className="pulsante pulsante-piccolo" onClick={onGroup}>
            <Icon name="aggiungi" /> <span>Nuovo gruppo</span>
          </button>
        </div>
        <ul className="chat-elenco" aria-label="Conversazioni">
          {state.conversazioni.map((c) => (
            <li key={c.id}>
              <button type="button" className="chat-voce" onClick={() => onOpen(c.id)}>
                <span className="chat-voce-titolo">
                  <Presence on={c.collegato} />
                  <strong>{c.titolo}</strong>
                  {both && <span className="chat-ambito">{SCOPE_LABELS[c.ambito]}</span>}
                </span>
                <span className="chat-voce-ora">
                  {c.ultimo
                    ? dayOf(c.aggiornata) === today
                      ? time(c.aggiornata)
                      : date(dayOf(c.aggiornata))
                    : ''}
                </span>
                <span className="chat-voce-testo">{preview(c)}</span>
                {c.nonLetti > 0 && (
                  <span
                    className="contatore"
                    aria-label={c.nonLetti === 1 ? '1 non letto' : `${c.nonLetti} non letti`}
                  >
                    {c.nonLetti}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
        <Settings settings={settings} />
      </div>
    </>
  );
}

function Settings({ settings }: { settings: ReturnType<typeof useChatSettings> }) {
  const n = settings.notifiche;
  return (
    <details className="chat-impostazioni">
      <summary>Suono e notifiche</summary>
      <label className="casella">
        <input
          type="checkbox"
          checked={settings.suono}
          onChange={(e) => setSound(e.target.checked)}
        />{' '}
        Suono dei messaggi nuovi
      </label>
      {n === 'non-supportate' && (
        <p className="tenue">Questo browser non mostra le notifiche del sistema operativo.</p>
      )}
      {n === 'bloccate' && (
        <p className="tenue">
          Le notifiche sono bloccate nelle impostazioni del browser per questo sito: si sbloccano da
          lì.
        </p>
      )}
      {n === 'spente' && (
        <button
          type="button"
          className="pulsante pulsante-piccolo"
          onClick={() => void setChatNotifications(true)}
        >
          <Icon name="info" /> <span>Attiva le notifiche sul PC</span>
        </button>
      )}
      {n === 'accese' && (
        <button
          type="button"
          className="pulsante pulsante-piccolo"
          onClick={() => void setChatNotifications(false)}
        >
          <Icon name="annulla" /> <span>Spegni le notifiche sul PC</span>
        </button>
      )}
      <p className="tenue">
        Valgono per questo computer. L’avviso dice chi ha scritto, non il testo, e compare mentre il
        programma è aperto.
      </p>
    </details>
  );
}

function useOverview() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    let alive = true;
    api<Overview>('/api/chat').then(
      (d) => alive && setData(d),
      (e) => alive && setError(asApiError(e)),
    );
    return () => {
      alive = false;
    };
  }, []);
  return { data, error };
}

function PersonLabel({ p }: { p: Person }) {
  return (
    <span className="chat-persona">
      <Presence on={p.collegato} />
      <span>
        {p.nome}
        <span className="tenue">
          {' '}
          · {p.ruolo}
          {p.studio ? ` · ${p.studio}` : ''}
        </span>
      </span>
    </span>
  );
}

function NewDirect({
  both,
  onBack,
  onOpen,
}: {
  both: boolean;
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  const { data, error } = useOverview();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ApiError | null>(null);
  const start = async (ambito: 'studio' | 'aft', utenteId: string) => {
    setBusy(true);
    setFailed(null);
    try {
      const r = await api<{ id: string }>('/api/chat/diretta', {
        method: 'POST',
        body: { ambito, utenteId },
      });
      onOpen(r.id);
    } catch (e) {
      setFailed(asApiError(e));
      setBusy(false);
    }
  };
  const groups = data
    ? (['studio', 'aft'] as const).filter((s) =>
        s === 'studio' ? data.ambiti.studio : !!data.ambiti.aft,
      )
    : [];
  return (
    <>
      <Heading onBack={onBack}>Nuova conversazione a due</Heading>
      <div className="chat-corpo">
        <ErrorMessage error={error ?? failed} />
        {!data && !error && <Loading what="colleghi" />}
        {groups.map((s) => (
          <div key={s}>
            {both && (
              <h3>{s === 'studio' ? 'Nello studio' : `Nell’AFT ${data!.ambiti.aft!.nome}`}</h3>
            )}
            {data!.contatti[s].length === 0 ? (
              <p className="tenue">Nessun collega con cui scrivere.</p>
            ) : (
              <ul className="chat-elenco" aria-label={s === 'studio' ? 'Studio' : 'AFT'}>
                {data!.contatti[s].map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="chat-voce"
                      disabled={busy}
                      onClick={() => void start(s, p.id)}
                    >
                      <PersonLabel p={p} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function NewGroup({
  state,
  onBack,
  onOpen,
}: {
  state: ChatState;
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  const { data, error } = useOverview();
  const [scope, setScope] = useState<'studio' | 'aft'>(state.ambiti.studio ? 'studio' : 'aft');
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ApiError | null>(null);
  const people = data?.contatti[scope] ?? [];
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setFailed(new ApiError(400, 'Scrivi il nome del gruppo'));
    if (chosen.length === 0) return setFailed(new ApiError(400, 'Scegli almeno un partecipante'));
    setBusy(true);
    setFailed(null);
    try {
      const r = await api<{ id: string }>('/api/chat/gruppi', {
        method: 'POST',
        body: { ambito: scope, nome: name.trim(), partecipanti: chosen },
      });
      onOpen(r.id);
    } catch (err) {
      setFailed(asApiError(err));
      setBusy(false);
    }
  };
  return (
    <>
      <Heading onBack={onBack}>Nuovo gruppo</Heading>
      <form className="chat-corpo chat-modulo" onSubmit={(e) => void submit(e)}>
        <ErrorMessage error={error ?? failed} />
        {state.ambiti.studio && !!state.ambiti.aft && (
          <fieldset>
            <legend>Dove</legend>
            {(['studio', 'aft'] as const).map((s) => (
              <label key={s} className="casella">
                <input
                  type="radio"
                  name="chat-ambito"
                  checked={scope === s}
                  onChange={() => {
                    setScope(s);
                    setChosen([]);
                  }}
                />{' '}
                {s === 'studio' ? 'Nello studio' : `Nell’AFT ${state.ambiti.aft!.nome}`}
              </label>
            ))}
          </fieldset>
        )}
        <label htmlFor="chat-nome-gruppo">Nome del gruppo</label>
        <input
          id="chat-nome-gruppo"
          value={name}
          maxLength={CHAT_GROUP_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
        />
        {!data && !error && <Loading what="colleghi" />}
        {data && (
          <fieldset>
            <legend>Partecipanti</legend>
            {people.length === 0 && <p className="tenue">Nessun collega da aggiungere.</p>}
            {people.map((p) => (
              <label key={p.id} className="casella">
                <input
                  type="checkbox"
                  checked={chosen.includes(p.id)}
                  disabled={!chosen.includes(p.id) && chosen.length >= CHAT_GROUP_MEMBERS_MAX - 1}
                  onChange={(e) =>
                    setChosen(
                      e.target.checked ? [...chosen, p.id] : chosen.filter((x) => x !== p.id),
                    )
                  }
                />{' '}
                <PersonLabel p={p} />
              </label>
            ))}
          </fieldset>
        )}
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
            <Icon name="fatto" /> <span>Crea il gruppo</span>
          </button>
        </div>
      </form>
    </>
  );
}

type Draft = { nome: string; tipo: string; contenuto: string; dimensione: number };

function Conversation({
  id,
  visible,
  unread,
  pulse,
  onBack,
  onChanged,
  onLeave,
  onAway,
}: {
  id: string;
  visible: boolean;
  unread: number;
  pulse: { conversazione: string | null; n: number };
  onBack: () => void;
  onChanged: () => void;
  onLeave: () => void;
  onAway: () => void;
}) {
  const navigate = useNavigate();
  const [thread, setThread] = useState<Thread | null>(null);
  const [older, setOlder] = useState<Message[]>([]);
  const [moreOlder, setMoreOlder] = useState<boolean | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [failed, setFailed] = useState<ApiError | null>(null);
  const [editing, setEditing] = useState<{ id: string; testo: string } | null>(null);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [shown, setShown] = useState(() => document.visibilityState === 'visible');

  const load = async (passive: boolean) => {
    try {
      const t = await api<Thread>(`/api/chat/${id}/${passive ? 'aggiornamento' : 'messaggi'}`);
      setThread(t);
      setError(null);
    } catch (e) {
      setError(asApiError(e));
    }
  };

  useEffect(() => {
    void load(false);
  }, [id]);

  useEffect(() => {
    if (pulse.n > 0 && (pulse.conversazione === null || pulse.conversazione === id))
      void load(true);
  }, [pulse.n]);

  useEffect(() => {
    const update = () => setShown(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  const messages = thread
    ? [...older.filter((m) => !thread.messaggi.some((x) => x.id === m.id)), ...thread.messaggi]
    : [];
  const last = messages.at(-1);

  // Letto fino all'ultimo messaggio, quando la finestra è aperta e la pagina in vista.
  useEffect(() => {
    if (!visible || !shown || !last || unread === 0) return;
    api(`/api/chat/${id}/letto`, { method: 'POST', body: { fino: last.ora } }).then(
      onChanged,
      () => undefined,
    );
  }, [visible, shown, last?.id, unread]);

  // I pulsanti «Modifica» e «Ritira» spariscono allo scadere dei 2 minuti.
  const editable = messages.some((m) => m.modificabileFino);
  useEffect(() => {
    if (!editable) return;
    const t = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(t);
  }, [editable]);

  // In fondo all'arrivo di un messaggio, se si era già in fondo.
  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [last?.id, thread]);

  const onScroll = () => {
    const el = list.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const earlier = async () => {
    const first = messages[0];
    if (!first) return;
    try {
      const t = await api<Thread>(
        `/api/chat/${id}/messaggi?prima=${encodeURIComponent(first.ora)}`,
      );
      stick.current = false;
      setOlder([...t.messaggi, ...older]);
      setMoreOlder(t.altri);
    } catch (e) {
      setFailed(asApiError(e));
    }
  };

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setFailed(null);
    try {
      await fn();
      await load(false);
      onChanged();
      return true;
    } catch (e) {
      setFailed(asApiError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (error)
    return (
      <>
        <Heading onBack={onBack}>Conversazione</Heading>
        <div className="chat-corpo">
          <ErrorMessage error={error} />
        </div>
      </>
    );
  if (!thread)
    return (
      <>
        <Heading onBack={onBack}>Conversazione</Heading>
        <div className="chat-corpo">
          <Loading what="messaggi" />
        </div>
      </>
    );

  const c = thread.conversazione;
  const others = c.partecipanti.filter((p) => !p.io);
  const other = c.tipo === 'due' ? others[0] : undefined;
  const today = studioToday();
  const hasMore = moreOlder ?? thread.altri;

  const openPatient = (p: PatientView) => {
    if (p.apri === 'cartella') void navigate(`/pazienti/${p.id}`);
    else if (p.apri === 'aft')
      void navigate('/strumenti?sezione=aft', { state: { codiceFiscale: p.codiceFiscale } });
    onAway();
  };

  let lastDay = '';
  let lastAuthor = '';
  return (
    <>
      <Heading onBack={onBack}>{c.titolo}</Heading>
      <div className="chat-dettagli">
        {other ? (
          <p className="tenue">
            <PersonLabel p={other} />
          </p>
        ) : (
          <details>
            <summary>
              {c.partecipanti.length} partecipanti, {others.filter((p) => p.collegato).length + 1}{' '}
              collegati
            </summary>
            <ul className="chat-partecipanti">
              {c.partecipanti.map((p) => (
                <li key={p.id}>
                  <PersonLabel p={p} />
                  {p.io && <span className="tenue"> (tu)</span>}
                </li>
              ))}
            </ul>
            {(c.puoAggiungere || c.puoUscire) && (
              <div className="chat-nuove">
                {c.puoAggiungere && (
                  <button
                    type="button"
                    className="pulsante pulsante-piccolo"
                    onClick={() => setAdding(!adding)}
                    aria-expanded={adding}
                  >
                    <Icon name="aggiungi" /> <span>Aggiungi partecipante</span>
                  </button>
                )}
                {c.puoUscire && (
                  <button
                    type="button"
                    className="pulsante pulsante-piatto pulsante-piccolo"
                    onClick={() => setLeaving(true)}
                  >
                    <Icon name="esci" /> <span>Esci dal gruppo</span>
                  </button>
                )}
              </div>
            )}
          </details>
        )}
        {adding && (
          <AddMember
            thread={thread}
            busy={busy}
            onAdd={(utenteId) =>
              void act(() =>
                api(`/api/chat/${id}/partecipanti`, { method: 'POST', body: { utenteId } }),
              ).then((ok) => ok && setAdding(false))
            }
          />
        )}
        {leaving && (
          <ConfirmQuestion
            label="Uscire dal gruppo"
            yes="Sì, esci dal gruppo"
            busy={busy}
            onYes={() =>
              void act(() => api(`/api/chat/${id}/esci`, { method: 'POST' })).then(
                (ok) => ok && onLeave(),
              )
            }
            onBack={() => setLeaving(false)}
          >
            Uscendo non vedi più i messaggi del gruppo; ti può riaggiungere chi ne fa parte.
          </ConfirmQuestion>
        )}
      </div>
      <div className="chat-corpo chat-filo" ref={list} onScroll={onScroll}>
        <p className="chat-avviso-durata tenue">{c.avvisi[0]}</p>
        {c.avvisi.slice(1).map((a) => (
          <p key={a} className="chat-avviso">
            <Icon name="avviso" /> <span>{a}</span>
          </p>
        ))}
        {hasMore && (
          <button
            type="button"
            className="pulsante pulsante-piatto pulsante-piccolo chat-precedenti"
            onClick={() => void earlier()}
          >
            <Icon name="storico" /> <span>Messaggi precedenti</span>
          </button>
        )}
        {messages.length === 0 && <p className="tenue">Ancora nessun messaggio.</p>}
        <div role="log" aria-label={`Messaggi di ${c.titolo}`}>
          <ol className="chat-messaggi">
            {messages.map((m) => {
              const day = dayOf(m.ora);
              const newDay = day !== lastDay;
              const showAuthor =
                !m.mio && c.tipo !== 'due' && (newDay || m.autore.id !== lastAuthor);
              lastDay = day;
              lastAuthor = m.autore.id;
              const canChange =
                m.mio && !!m.modificabileFino && new Date(m.modificabileFino).getTime() > now;
              return (
                <li key={m.id} className={m.mio ? 'chat-riga chat-mio' : 'chat-riga chat-altrui'}>
                  {newDay && <p className="chat-giorno">{dayLabel(day, today)}</p>}
                  <div className="chat-fumetto">
                    {showAuthor && <p className="chat-autore">{m.autore.nome}</p>}
                    {!showAuthor && (
                      <span className="visivamente-nascosto">{m.mio ? 'Tu' : m.autore.nome}: </span>
                    )}
                    {editing?.id === m.id ? (
                      <EditForm
                        text={editing.testo}
                        busy={busy}
                        allowEmpty={m.allegati.length > 0}
                        onChange={(t) => setEditing({ id: m.id, testo: t })}
                        onSave={() =>
                          void act(() =>
                            api(`/api/chat/messaggi/${m.id}`, {
                              method: 'PATCH',
                              body: { testo: editing.testo },
                            }),
                          ).then((ok) => ok && setEditing(null))
                        }
                        onCancel={() => setEditing(null)}
                      />
                    ) : m.ritirato ? (
                      <p className="chat-ritirato">Messaggio ritirato</p>
                    ) : (
                      m.testo && <p className="chat-testo">{m.testo}</p>
                    )}
                    {m.paziente && (
                      <div className="chat-paziente">
                        <Icon name="pazienti" />
                        {m.paziente.apri === null ? (
                          <span className="tenue">{m.paziente.nota}</span>
                        ) : (
                          <>
                            <span>{m.paziente.nome}</span>
                            <button
                              type="button"
                              className="pulsante pulsante-piatto pulsante-piccolo"
                              onClick={() => openPatient(m.paziente!)}
                            >
                              <Icon name="apri" />{' '}
                              <span>
                                {m.paziente.apri === 'cartella'
                                  ? 'Apri la cartella'
                                  : 'Consulta nell’AFT'}
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    {m.allegati.length > 0 && (
                      <ul className="chat-allegati" aria-label="Allegati">
                        {m.allegati.map((a) => (
                          <li key={a.id}>
                            <a
                              href={`/api/chat/allegati/${a.id}`}
                              target="_blank"
                              rel="noopener"
                              aria-label={`Apri ${a.nome}`}
                            >
                              <Icon name="apri" /> <span>{a.nome}</span>
                            </a>{' '}
                            <span className="tenue">{fileSize(a.dimensione)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="chat-ora">
                      {time(m.ora)}
                      {m.modificatoIl && !m.ritirato && ' · modificato'}
                    </p>
                    {canChange && editing?.id !== m.id && withdrawing !== m.id && (
                      <div className="chat-azioni-messaggio">
                        {!m.ritirato && (
                          <button
                            type="button"
                            className="pulsante pulsante-piatto pulsante-piccolo"
                            onClick={() => setEditing({ id: m.id, testo: m.testo })}
                          >
                            <Icon name="firma" /> <span>Modifica</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="pulsante pulsante-piatto pulsante-piccolo"
                          onClick={() => setWithdrawing(m.id)}
                        >
                          <Icon name="annulla" /> <span>Ritira</span>
                        </button>
                      </div>
                    )}
                    {withdrawing === m.id && (
                      <ConfirmQuestion
                        label="Ritirare il messaggio"
                        yes="Sì, ritira"
                        busy={busy}
                        onYes={() =>
                          void act(() =>
                            api(`/api/chat/messaggi/${m.id}/ritira`, { method: 'POST' }),
                          ).then(() => setWithdrawing(null))
                        }
                        onBack={() => setWithdrawing(null)}
                      >
                        Testo, allegati e paziente menzionato si cancellano; chi legge vede che il
                        messaggio è stato ritirato.
                      </ConfirmQuestion>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      <ErrorMessage error={failed} />
      {c.puoScrivere ? (
        <Composer
          thread={thread}
          onSent={() => {
            stick.current = true;
            void load(false);
            onChanged();
          }}
        />
      ) : (
        <p className="chat-chiusa tenue">
          {c.motivo ?? 'In questa conversazione non si scrive più.'}
        </p>
      )}
    </>
  );
}

function EditForm({
  text,
  busy,
  allowEmpty,
  onChange,
  onSave,
  onCancel,
}: {
  text: string;
  busy: boolean;
  allowEmpty: boolean;
  onChange: (t: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="chat-modifica">
      <label className="visivamente-nascosto" htmlFor="chat-modifica">
        Testo del messaggio
      </label>
      <textarea
        id="chat-modifica"
        value={text}
        maxLength={CHAT_TEXT_MAX}
        rows={3}
        autoFocus
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      <div className="azioni">
        <button
          type="button"
          className="pulsante pulsante-primario pulsante-piccolo"
          disabled={busy || (!allowEmpty && !text.trim())}
          onClick={onSave}
        >
          <Icon name="fatto" /> <span>Salva</span>
        </button>
        <button
          type="button"
          className="pulsante pulsante-piatto pulsante-piccolo"
          onClick={onCancel}
        >
          <Icon name="annulla" /> <span>Annulla</span>
        </button>
      </div>
    </div>
  );
}

function AddMember({
  thread,
  busy,
  onAdd,
}: {
  thread: Thread;
  busy: boolean;
  onAdd: (utenteId: string) => void;
}) {
  const { data, error } = useOverview();
  const [chosen, setChosen] = useState('');
  const inside = new Set(thread.conversazione.partecipanti.map((p) => p.id));
  const people = (data?.contatti[thread.conversazione.ambito] ?? []).filter(
    (p) => !inside.has(p.id),
  );
  return (
    <div className="chat-aggiungi">
      <ErrorMessage error={error} />
      {!data && !error && <Loading what="colleghi" />}
      {data && people.length === 0 && <p className="tenue">Nessun altro collega da aggiungere.</p>}
      {people.length > 0 && (
        <>
          <label htmlFor="chat-nuovo-partecipante">Collega da aggiungere</label>
          <select
            id="chat-nuovo-partecipante"
            value={chosen}
            onChange={(e) => setChosen(e.target.value)}
          >
            <option value="">Scegli</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome} · {p.ruolo}
                {p.studio ? ` · ${p.studio}` : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="pulsante pulsante-piccolo"
            disabled={busy || !chosen}
            onClick={() => onAdd(chosen)}
          >
            <Icon name="fatto" /> <span>Aggiungi</span>
          </button>
        </>
      )}
    </div>
  );
}

function Composer({ thread, onSent }: { thread: Thread; onSent: () => void }) {
  const location = useLocation();
  const { records } = useOpenRecords();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Draft[]>([]);
  const [patient, setPatient] = useState<{ id: string; nome: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<PickedPatient | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const openId = patientIdOf(location.pathname);
  const openRecord = openId ? records.find((r) => r.id === openId) : undefined;

  const addFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setError(null);
    const chosen = Array.from(list);
    if (files.length + chosen.length > CHAT_ATTACHMENTS_MAX)
      return setError(
        new ApiError(400, `Un messaggio porta al più ${CHAT_ATTACHMENTS_MAX} allegati`),
      );
    const total = [...files.map((f) => f.dimensione), ...chosen.map((f) => f.size)].reduce(
      (a, b) => a + b,
      0,
    );
    if (total > ATTACHMENT_MAX_BYTES)
      return setError(
        new ApiError(
          400,
          `Gli allegati di un messaggio insieme non superano ${ATTACHMENT_MAX_MB} MB`,
        ),
      );
    try {
      const read = await Promise.all(
        chosen.map(async (f) => ({ ...(await readAttachment(f)), dimensione: f.size })),
      );
      setFiles([...files, ...read]);
    } catch (e) {
      setError(asApiError(e));
    }
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || (!text.trim() && files.length === 0 && !patient)) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/chat/${thread.conversazione.id}/messaggi`, {
        method: 'POST',
        body: {
          testo: text.trim(),
          ...(patient ? { pazienteId: patient.id } : {}),
          allegati: files.map(({ nome, tipo, contenuto }) => ({ nome, tipo, contenuto })),
        },
      });
      setText('');
      setFiles([]);
      setPatient(null);
      setPicked(null);
      setPicking(false);
      onSent();
      area.current?.focus();
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="chat-scrivi" onSubmit={(e) => void send(e)}>
      <ErrorMessage error={error} />
      {(files.length > 0 || patient) && (
        <ul className="chat-bozza" aria-label="Nel messaggio">
          {patient && (
            <li>
              <Icon name="pazienti" /> <span>{patient.nome}</span>
              <button
                type="button"
                className="pulsante pulsante-piatto pulsante-piccolo"
                onClick={() => {
                  setPatient(null);
                  setPicked(null);
                }}
                aria-label={`Togli ${patient.nome} dal messaggio`}
              >
                <Icon name="annulla" /> <span>Togli</span>
              </button>
            </li>
          )}
          {files.map((f, i) => (
            <li key={`${f.nome}-${i}`}>
              <Icon name="allegato" /> <span>{f.nome}</span>{' '}
              <span className="tenue">{fileSize(f.dimensione)}</span>
              <button
                type="button"
                className="pulsante pulsante-piatto pulsante-piccolo"
                onClick={() => setFiles(files.filter((_, j) => j !== i))}
                aria-label={`Togli ${f.nome} dal messaggio`}
              >
                <Icon name="annulla" /> <span>Togli</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* Un solo pulsante «Menziona un paziente»: il paziente della cartella aperta è il primo
          della scelta, non un secondo pulsante con la stessa parola (D479). Sta sopra il riquadro
          della ricerca, che scorre entro la sua altezza: così resta sempre intero. */}
      {picking && openRecord && (
        <p className="chat-cartella-aperta">
          <span>Cartella aperta:</span>
          <button
            type="button"
            className="pulsante pulsante-piccolo"
            title="Menziona il paziente della cartella aperta"
            onClick={() => {
              setPatient({
                id: openRecord.id,
                nome: `${openRecord.lastName} ${openRecord.firstName}`,
              });
              setPicking(false);
            }}
          >
            <Icon name="pazienti" />{' '}
            <span>
              {openRecord.lastName} {openRecord.firstName}
            </span>
          </button>
        </p>
      )}
      {picking && (
        <div className="chat-scegli-paziente">
          <PatientPicker
            id="chat-paziente"
            value={picked}
            onChange={(p) => {
              setPicked(p);
              if (p) {
                setPatient({ id: p.id, nome: `${p.cognome} ${p.nome}` });
                setPicking(false);
              }
            }}
          />
        </div>
      )}
      <label className="visivamente-nascosto" htmlFor="chat-testo">
        Messaggio
      </label>
      <textarea
        id="chat-testo"
        ref={area}
        value={text}
        rows={2}
        maxLength={CHAT_TEXT_MAX}
        placeholder="Scrivi un messaggio"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <div className="chat-strumenti">
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          accept={ATTACHMENT_TYPES.join(',')}
          onChange={(e) => {
            void addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="pulsante pulsante-piatto pulsante-piccolo"
          onClick={() => fileInput.current?.click()}
          disabled={files.length >= CHAT_ATTACHMENTS_MAX}
        >
          <Icon name="allegato" /> <span>Allega file</span>
        </button>
        {!patient && (
          <button
            type="button"
            className="pulsante pulsante-piatto pulsante-piccolo"
            onClick={() => setPicking(!picking)}
            aria-expanded={picking}
          >
            <Icon name="pazienti" /> <span>Menziona un paziente</span>
          </button>
        )}
        <button
          type="submit"
          className="pulsante pulsante-primario chat-invia"
          disabled={busy || (!text.trim() && files.length === 0 && !patient)}
        >
          <Icon name="invia" /> <span>Invia</span>
        </button>
      </div>
    </form>
  );
}
