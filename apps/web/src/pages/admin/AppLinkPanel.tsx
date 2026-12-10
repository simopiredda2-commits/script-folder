import { APPOINTMENT_DURATIONS } from '@mmg/domain/agenda';
import { useState, type FormEvent } from 'react';
import { ErrorMessage, Notice } from '../../components/common';
import { Icon } from '../../components/Icon';
import { api, asApiError, type ApiError } from '../../lib/api';
import { useApi } from '../../lib/useApi';

interface AppLink {
  attivo: boolean;
  indirizzo: string | null;
  chiaveSalvata: boolean;
  elenco: {
    inviatoIl: string;
    righe: number | null;
    scartati: number | null;
    errore: string | null;
  } | null;
  archivi: { id: string; nome: string; incluso: boolean }[];
  puoModificare: boolean;
}

type Outcome = { kind: 'fatto' | 'errore'; text: string };

const when = (iso: string) =>
  new Date(iso).toLocaleString('it-IT', {
    timeZone: 'Europe/Rome',
    dateStyle: 'short',
    timeStyle: 'short',
  });

/**
 * Il collegamento con l'app dello studio per prenotazioni e richieste (Ready!, D449, D451). Lo
 * imposta l'amministratore: indirizzo e chiave che l'app dà allo studio. La chiave si scrive solo
 * per cambiarla e non si rivede. Chi manda l'elenco lo sceglie il titolare di ogni archivio, in
 * Strumenti › Elenchi.
 */
export function AppLinkPanel() {
  const current = useApi<AppLink>('/api/studio/app');
  if (!current.data) return <ErrorMessage error={current.error} />;
  return (
    <>
      <AppLinkForm key={JSON.stringify(current.data)} data={current.data} reload={current.reload} />
      {current.data.attivo && <AppCalendarPanel canEdit={current.data.puoModificare} />}
    </>
  );
}

interface AppCalendar {
  orari: { giorno: number; dalle: string; alle: string }[];
  tipi: { motivo: 'visita' | 'referti'; durata: number; prenotabile: boolean }[];
}

const DAYS = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
const KIND_LABEL = { visita: 'Visita', referti: 'Referti' } as const;

/**
 * Versione completa (D451): le fasce in cui i pazienti prenotano nell'app e la durata di ogni tipo
 * di appuntamento, lette dall'app e scritte lì dall'amministratore.
 */
function AppCalendarPanel({ canEdit }: { canEdit: boolean }) {
  const current = useApi<AppCalendar>('/api/studio/app/calendario');
  if (!current.data) return <ErrorMessage error={current.error} />;
  return (
    <AppCalendarForm key={JSON.stringify(current.data)} data={current.data} canEdit={canEdit} />
  );
}

function AppCalendarForm({ data, canEdit }: { data: AppCalendar; canEdit: boolean }) {
  const [orari, setOrari] = useState(data.orari);
  const [tipi, setTipi] = useState(data.tipi);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState(false);
  const hour = (i: number, patch: Partial<AppCalendar['orari'][number]>) =>
    setOrari(orari.map((o, k) => (k === i ? { ...o, ...patch } : o)));
  const kind = (i: number, patch: Partial<AppCalendar['tipi'][number]>) =>
    setTipi(tipi.map((t, k) => (k === i ? { ...t, ...patch } : t)));

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const saved = await api<AppCalendar>('/api/studio/app/calendario', {
        method: 'PUT',
        body: { orari, tipi },
      });
      setOrari(saved.orari);
      setTipi(saved.tipi);
      setDone(true);
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="riquadro"
      onSubmit={(e) => void save(e)}
      aria-labelledby="titolo-calendario-app"
    >
      <h2 id="titolo-calendario-app">
        <Icon name="agenda" /> Calendario dell’app
      </h2>
      <p>
        Le fasce in cui i pazienti prenotano nell’app e la durata di ogni tipo di appuntamento. Si
        leggono dall’app; salvate qui, valgono subito nell’app.
      </p>
      <fieldset disabled={busy || !canEdit}>
        <legend>Fasce di prenotazione</legend>
        {orari.length === 0 && <p>Nessuna fascia: i pazienti non prenotano nell’app.</p>}
        {orari.map((o, i) => (
          <div className="riga-campi" key={i}>
            <div className="campo">
              <label htmlFor={`fascia-giorno-${i}`}>Giorno</label>
              <select
                id={`fascia-giorno-${i}`}
                value={o.giorno}
                onChange={(e) => hour(i, { giorno: Number(e.target.value) })}
              >
                {DAYS.map((d, j) => (
                  <option key={d} value={j + 1}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="campo">
              <label htmlFor={`fascia-dalle-${i}`}>Dalle</label>
              <input
                id={`fascia-dalle-${i}`}
                type="time"
                value={o.dalle}
                onChange={(e) => hour(i, { dalle: e.target.value })}
              />
            </div>
            <div className="campo">
              <label htmlFor={`fascia-alle-${i}`}>Alle</label>
              <input
                id={`fascia-alle-${i}`}
                type="time"
                value={o.alle}
                onChange={(e) => hour(i, { alle: e.target.value })}
              />
            </div>
            <button
              type="button"
              onClick={() => setOrari(orari.filter((_, k) => k !== i))}
              aria-label={`Togli la fascia di ${DAYS[o.giorno - 1]} ${o.dalle}–${o.alle}`}
            >
              <Icon name="annulla" /> <span>Togli</span>
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={orari.length >= 21}
          onClick={() => setOrari([...orari, { giorno: 1, dalle: '09:00', alle: '12:00' }])}
        >
          <Icon name="aggiungi" /> <span>Aggiungi una fascia</span>
        </button>
      </fieldset>
      <fieldset disabled={busy || !canEdit}>
        <legend>Tipi di appuntamento</legend>
        {tipi.map((t, i) => (
          <div className="riga-campi" key={t.motivo}>
            <div className="campo">
              <label htmlFor={`tipo-durata-${t.motivo}`}>{KIND_LABEL[t.motivo]}: minuti</label>
              <select
                id={`tipo-durata-${t.motivo}`}
                value={t.durata}
                onChange={(e) => kind(i, { durata: Number(e.target.value) })}
              >
                {APPOINTMENT_DURATIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="casella">
              <input
                id={`tipo-prenotabile-${t.motivo}`}
                type="checkbox"
                checked={t.prenotabile}
                onChange={(e) => kind(i, { prenotabile: e.target.checked })}
              />
              <label htmlFor={`tipo-prenotabile-${t.motivo}`}>Il paziente lo prenota da sé</label>
            </div>
          </div>
        ))}
      </fieldset>
      <ErrorMessage error={error} />
      {done && <Notice kind="fatto">Impostazioni salvate nell’app.</Notice>}
      {canEdit && (
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
            <Icon name="fatto" /> <span>Salva nell’app</span>
          </button>
        </div>
      )}
    </form>
  );
}

function AppLinkForm({ data, reload }: { data: AppLink; reload: () => void }) {
  const [attivo, setAttivo] = useState(data.attivo);
  const [indirizzo, setIndirizzo] = useState(data.indirizzo ?? '');
  const [chiave, setChiave] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const readOnly = !data.puoModificare;
  const included = data.archivi.filter((a) => a.incluso);

  async function run(action: () => Promise<Outcome | null>) {
    setBusy(true);
    setError(null);
    setOutcome(null);
    try {
      const o = await action();
      setOutcome(o);
      if (o?.kind === 'fatto') reload();
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api('/api/studio/app', {
        method: 'PUT',
        body: { attivo, indirizzo: indirizzo || null, ...(chiave ? { chiave } : {}) },
      });
      return { kind: 'fatto', text: 'Collegamento con l’app salvato.' };
    });
  };

  const test = () =>
    run(async () => {
      const r = await api<{ riuscita: boolean; versione?: string; errore?: string }>(
        '/api/studio/app/prova',
        { method: 'POST' },
      );
      return r.riuscita
        ? { kind: 'fatto', text: `L’app risponde (versione ${r.versione}).` }
        : { kind: 'errore', text: r.errore ?? 'L’app non risponde.' };
    });

  const send = () =>
    run(async () => {
      const r = await api<{
        righe: number;
        ricevuti: number;
        scartati: { motivo: string; righe: number }[];
      }>('/api/studio/app/elenco', { method: 'POST' });
      const rejected = r.scartati.map((x) => `${x.motivo} (${x.righe})`).join('; ');
      return {
        kind: 'fatto',
        text:
          `Elenco mandato: ${r.ricevuti} assistiti su ${r.righe} ricevuti dall’app.` +
          (rejected ? ` Scartati: ${rejected}.` : ''),
      };
    });

  return (
    <form className="riquadro" onSubmit={save} aria-labelledby="titolo-app-studio">
      <h2 id="titolo-app-studio">
        <Icon name="lucchetto" /> App dello studio per prenotazioni e richieste
      </h2>
      <p>
        La cartella chiama l’app con chiamate firmate; l’app non chiama mai la cartella. All’app va
        l’elenco degli assistiti in carico degli archivi i cui titolari lo hanno scelto: codice
        fiscale, cognome, nome, posta elettronica e cellulare. L’elenco parte quando cambia e ogni
        notte; ogni invio resta nel registro degli accessi, senza i dati dei pazienti.
      </p>
      <fieldset disabled={busy || readOnly}>
        <legend>Collegamento</legend>
        <div className="campo">
          <label htmlFor="app-indirizzo">Indirizzo dell’app</label>
          <input
            id="app-indirizzo"
            type="url"
            value={indirizzo}
            placeholder="https://"
            onChange={(e) => setIndirizzo(e.target.value)}
          />
        </div>
        <div className="campo">
          <label htmlFor="app-chiave">Chiave dello studio</label>
          <input
            id="app-chiave"
            type="password"
            autoComplete="off"
            value={chiave}
            onChange={(e) => setChiave(e.target.value)}
            aria-describedby="app-chiave-aiuto"
          />
        </div>
        <p className="aiuto" id="app-chiave-aiuto">
          {data.chiaveSalvata
            ? 'Una chiave è già salvata, cifrata: si scrive qui solo per cambiarla.'
            : 'La chiave che l’app mostra una volta, quando si collega lo studio.'}
        </p>
        <div className="casella">
          <input
            id="app-attivo"
            type="checkbox"
            checked={attivo}
            onChange={(e) => setAttivo(e.target.checked)}
          />
          <label htmlFor="app-attivo">Collegamento acceso</label>
        </div>
      </fieldset>
      <p>
        {included.length
          ? `Archivi che mandano l’elenco: ${included.map((a) => a.nome).join(', ')}.`
          : 'Nessun archivio manda l’elenco: lo sceglie ogni titolare in Strumenti › Elenchi.'}
      </p>
      {data.elenco && (
        <p>
          Ultimo elenco: {when(data.elenco.inviatoIl)}
          {data.elenco.errore
            ? `, non arrivato: ${data.elenco.errore}.`
            : `, ${data.elenco.righe ?? 0} assistiti ricevuti` +
              (data.elenco.scartati ? `, ${data.elenco.scartati} scartati.` : '.')}
        </p>
      )}
      <ErrorMessage error={error} />
      {outcome && <Notice kind={outcome.kind}>{outcome.text}</Notice>}
      {!readOnly && (
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
            <Icon name="fatto" /> <span>Salva il collegamento</span>
          </button>
          <button
            type="button"
            disabled={busy || !data.indirizzo || !data.chiaveSalvata}
            onClick={() => void test()}
          >
            <Icon name="ripeti" /> <span>Prova il collegamento</span>
          </button>
          <button
            type="button"
            disabled={busy || !data.attivo || !included.length}
            onClick={() => void send()}
          >
            <Icon name="ripeti" /> <span>Manda l’elenco adesso</span>
          </button>
        </div>
      )}
    </form>
  );
}
