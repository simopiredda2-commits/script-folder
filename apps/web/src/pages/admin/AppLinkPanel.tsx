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
    <AppLinkForm key={JSON.stringify(current.data)} data={current.data} reload={current.reload} />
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
