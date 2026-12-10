import { PATIENT_REQUEST_KIND_LABEL, PATIENT_REQUEST_STATUS_LABEL } from '@mmg/domain/agenda';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ErrorMessage, Loading, PageHeader, ResultNotice } from '../components/common';
import { Icon } from '../components/Icon';
import { PatientPicker, type PickedPatient } from '../components/PatientPicker';
import { api, asApiError, type ApiError } from '../lib/api';
import { ageText, dateTime } from '../lib/format';
import { useApi } from '../lib/useApi';
import type { BookingHandoff } from './AgendaPage';

type Kind = keyof typeof PATIENT_REQUEST_KIND_LABEL;
type Status = keyof typeof PATIENT_REQUEST_STATUS_LABEL;

interface PatientRequest {
  id: string;
  paziente: PickedPatient;
  tipo: Kind;
  testo: string | null;
  stato: Status;
  esito: string | null;
  registrataIl: string;
  registrataDa: string | null;
  gestitaDa: string | null;
  gestitaIl: string | null;
  appuntamento: { id: string; inizio: string; stato: string } | null;
}

/** Registra una richiesta arrivata allo studio: al telefono, di persona, per posta (D440). */
function NewRequest({ onAdded }: { onAdded: (text: string) => void }) {
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [kind, setKind] = useState<Kind>('therapy_repeat');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!patient) return;
    setBusy(true);
    setError(null);
    try {
      await api('/api/richieste', {
        method: 'POST',
        body: { pazienteId: patient.id, tipo: kind, testo: text.trim() },
      });
      onAdded(`Richiesta di ${patient.cognome} ${patient.nome} registrata.`);
      setPatient(null);
      setText('');
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="titolo-nuova-richiesta" className="riquadro">
      <h2 id="titolo-nuova-richiesta">
        <Icon name="aggiungi" /> Registra una richiesta
      </h2>
      <form className="modulo" onSubmit={(e) => void submit(e)}>
        <PatientPicker id="richiesta-paziente" value={patient} onChange={setPatient} />
        <div className="campo">
          <label htmlFor="richiesta-tipo">Che cosa chiede</label>
          <select
            id="richiesta-tipo"
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind)}
          >
            {(Object.keys(PATIENT_REQUEST_KIND_LABEL) as Kind[]).map((k) => (
              <option key={k} value={k}>
                {PATIENT_REQUEST_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="richiesta-testo">Richiesta, con le parole del paziente</label>
          <textarea
            id="richiesta-testo"
            rows={3}
            required
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className="azioni">
          <button
            type="submit"
            className="pulsante pulsante-primario"
            disabled={busy || !patient || !text.trim()}
          >
            <Icon name="fatto" /> <span>Registra la richiesta</span>
          </button>
        </div>
        <ErrorMessage error={error} focus />
      </form>
    </section>
  );
}

/** Una richiesta, con le azioni che la portano avanti (D440). */
function RequestRow({ r, onChanged }: { r: PatientRequest; onChanged: (text: string) => void }) {
  const navigate = useNavigate();
  const [closing, setClosing] = useState<'done' | 'rejected' | null>(null);
  const [outcome, setOutcome] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const who = `${r.paziente.cognome} ${r.paziente.nome}`;
  const open = r.stato === 'open' || r.stato === 'in_progress';

  async function setStatus(stato: Status, esito?: string | null) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/richieste/${r.id}/stato`, {
        method: 'POST',
        body: { stato, ...(esito !== undefined ? { esito } : {}) },
      });
      setClosing(null);
      onChanged(`Richiesta di ${who}: ${PATIENT_REQUEST_STATUS_LABEL[stato].toLowerCase()}.`);
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const book = () => {
    const prenota: BookingHandoff = { paziente: r.paziente, richiestaId: r.id };
    void navigate('/agenda', { state: { prenota } });
  };

  return (
    <li className="richiesta">
      <div className="richiesta-testa">
        <Link to={`/pazienti/${r.paziente.id}`}>{who}</Link>
        <span className="tenue"> · {ageText(r.paziente.dataNascita)}</span>
        <span className="etichetta">{PATIENT_REQUEST_KIND_LABEL[r.tipo]}</span>
        <span className={open ? 'etichetta etichetta-evidenza' : 'etichetta'}>
          {PATIENT_REQUEST_STATUS_LABEL[r.stato]}
        </span>
      </div>
      {r.testo && <p className="richiesta-testo">{r.testo}</p>}
      <p className="tenue">
        Registrata il {dateTime(r.registrataIl)}
        {r.registrataDa ? ` da ${r.registrataDa}` : ', arrivata da fuori dello studio'}
        {r.gestitaDa && `; ${r.stato === 'in_progress' ? 'presa' : 'gestita'} da ${r.gestitaDa}`}
        {r.gestitaIl && ` il ${dateTime(r.gestitaIl)}`}.
      </p>
      {r.esito && (
        <p>
          <strong>Esito:</strong> {r.esito}
        </p>
      )}
      {open && (
        <div className="agenda-azioni richiesta-azioni">
          {r.tipo === 'appointment' && (
            <button type="button" className="pulsante pulsante-primario" onClick={book}>
              <Icon name="agenda" /> <span>Prenota nell’agenda</span>
            </button>
          )}
          {r.tipo === 'therapy_repeat' && (
            <Link to={`/pazienti/${r.paziente.id}`} className="pulsante">
              <Icon name="ripeti" /> <span>Apri la cartella per le ripetizioni</span>
            </Link>
          )}
          {r.stato === 'open' && (
            <button
              type="button"
              className="pulsante"
              disabled={busy}
              onClick={() => void setStatus('in_progress')}
            >
              <Icon name="firma" /> <span>Prendi in carico</span>
            </button>
          )}
          <button
            type="button"
            className="pulsante"
            aria-expanded={closing === 'done'}
            onClick={() => setClosing(closing === 'done' ? null : 'done')}
          >
            <Icon name="fatto" /> <span>Fatta</span>
          </button>
          <button
            type="button"
            className="pulsante"
            aria-expanded={closing === 'rejected'}
            onClick={() => setClosing(closing === 'rejected' ? null : 'rejected')}
          >
            <Icon name="blocco" /> <span>Non si fa</span>
          </button>
        </div>
      )}
      {!open && !r.appuntamento && (
        <div className="agenda-azioni richiesta-azioni">
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() => void setStatus('open')}
          >
            <Icon name="ripeti" /> <span>Riapri</span>
          </button>
        </div>
      )}
      {closing && (
        <form
          className="modulo"
          aria-label={closing === 'done' ? 'La richiesta è fatta' : 'La richiesta non si fa'}
          onSubmit={(e) => {
            e.preventDefault();
            void setStatus(closing, outcome.trim() || null);
          }}
        >
          <div className="campo">
            <label htmlFor={`esito-${r.id}`}>
              {closing === 'done'
                ? 'Esito (facoltativo)'
                : 'Perché non si fa: lo si dice al paziente (obbligatorio)'}
            </label>
            <input
              id={`esito-${r.id}`}
              value={outcome}
              maxLength={2000}
              required={closing === 'rejected'}
              onChange={(e) => setOutcome(e.target.value)}
            />
          </div>
          <div className="azioni">
            <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
              <Icon name="fatto" />{' '}
              <span>{closing === 'done' ? 'Segna come fatta' : 'Segna che non si fa'}</span>
            </button>
            <button type="button" className="pulsante" onClick={() => setClosing(null)}>
              <Icon name="annulla" /> <span>Torna indietro</span>
            </button>
          </div>
        </form>
      )}
      <ErrorMessage error={error} focus />
    </li>
  );
}

/**
 * Richieste dei pazienti (requisiti, «Oggi» e modello dei dati; D440): ripetizioni di terapie,
 * certificati, appuntamenti. Le registra la segreteria o il medico; con Ready! arriveranno anche
 * da fuori dello studio. Quelle di appuntamento si prenotano dall'agenda.
 */
export function RequestsPage() {
  const [all, setAll] = useState(false);
  const list = useApi<{ richieste: PatientRequest[] }>(`/api/richieste${all ? '?tutte=1' : ''}`);
  const [done, setDone] = useState<string | null>(null);
  const changed = (text: string) => {
    setDone(text);
    list.reload();
  };

  return (
    <>
      <PageHeader
        title="Richieste dei pazienti"
        actions={
          <Link to="/agenda" className="pulsante">
            <Icon name="agenda" /> <span>Agenda</span>
          </Link>
        }
      />
      {done && <ResultNotice>{done}</ResultNotice>}
      <div className="griglia-oggi">
        <section aria-labelledby="titolo-richieste" className="riquadro">
          <h2 id="titolo-richieste">
            <Icon name="elenco" /> {all ? 'Tutte le richieste' : 'Da fare'}
          </h2>
          <div className="casella">
            <input
              id="richieste-tutte"
              type="checkbox"
              checked={all}
              onChange={(e) => setAll(e.target.checked)}
            />
            <label htmlFor="richieste-tutte">Anche le richieste chiuse, le ultime 200</label>
          </div>
          <ErrorMessage error={list.error} />
          {!list.data ? (
            !list.error && <Loading what="richieste" />
          ) : list.data.richieste.length === 0 ? (
            <p>{all ? 'Nessuna richiesta.' : 'Nessuna richiesta da fare.'}</p>
          ) : (
            <ol className="richieste">
              {list.data.richieste.map((r) => (
                <RequestRow key={`${r.id}-${r.stato}`} r={r} onChanged={changed} />
              ))}
            </ol>
          )}
        </section>
        <NewRequest onAdded={changed} />
      </div>
    </>
  );
}
