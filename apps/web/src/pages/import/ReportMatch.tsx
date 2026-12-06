import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ErrorMessage, Notice } from '../../components/common';
import { Icon } from '../../components/Icon';
import type { ReadReport } from '../../components/ReportReader';
import { api, ApiError } from '../../lib/api';
import { date } from '../../lib/format';
import { handOffReport } from '../../lib/report-handoff';
import { READING_METHOD_LABELS } from '../../lib/report-reading';
import { useApi } from '../../lib/useApi';

interface Found {
  id: string;
  nome: string;
  cognome: string;
  dataNascita: string;
  codiceFiscale: string;
}

/**
 * Un referto di laboratorio letto nel browser dall'importazione (D370): il paziente si trova dal
 * codice fiscale del referto, o si cerca; i valori si controllano e si registrano nella sua pagina
 * degli esami, dove il file si allega. Qui non si scrive nulla nella cartella.
 */
export function ReportMatch({ report }: { report: ReadReport }) {
  const navigate = useNavigate();
  const { file, reading } = report;
  const cf = reading.codiceFiscale;
  const byCf = useApi<{ pazienti: Found[] }>(
    cf ? `/api/pazienti?q=${encodeURIComponent(cf)}` : null,
  );
  const matches = byCf.data?.pazienti.filter((p) => p.codiceFiscale === cf) ?? [];
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const open = (p: Found) => {
    handOffReport(p.id, report);
    void navigate(`/pazienti/${p.id}/esami`);
  };

  async function search(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const r = await api<{ pazienti: Found[] }>(`/api/pazienti?q=${encodeURIComponent(q.trim())}`);
      setFound(r.pazienti);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    }
  }

  const patient = (p: Found) => (
    <li key={p.id}>
      {p.cognome} {p.nome}, nato/a il {date(p.dataNascita)},{' '}
      <span className="codice">{p.codiceFiscale}</span>{' '}
      <button type="button" className="pulsante" onClick={() => open(p)}>
        <Icon name="apri" /> <span>Apri i suoi esami con i valori letti</span>
      </button>
    </li>
  );

  return (
    <div className="riquadro" aria-live="polite">
      <h4>Referto di laboratorio letto</h4>
      <dl className="dati">
        <dt>File</dt>
        <dd>{file.name}</dd>
        <dt>Letto</dt>
        <dd>{READING_METHOD_LABELS[reading.metodo]}</dd>
        <dt>Esami</dt>
        <dd>{reading.righe.length}</dd>
        <dt>Data del referto</dt>
        <dd>{reading.dataReferto ? date(reading.dataReferto) : 'non trovata'}</dd>
        <dt>Laboratorio</dt>
        <dd>{reading.laboratorio ?? 'non trovato'}</dd>
        <dt>Codice fiscale</dt>
        <dd>{cf ? <span className="codice">{cf}</span> : 'non trovato'}</dd>
      </dl>
      {reading.avvisi.length > 0 && (
        <Notice kind="avviso">
          <ul>
            {reading.avvisi.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Notice>
      )}
      <ErrorMessage error={byCf.error} />
      {matches.length > 0 ? (
        <ul className="elenco-semplice">{matches.map(patient)}</ul>
      ) : (
        (!cf || byCf.data) && (
          <Notice kind="info">
            {cf
              ? 'Nessun paziente dell’archivio ha il codice fiscale del referto: cerca il paziente.'
              : 'Cerca il paziente del referto.'}
          </Notice>
        )
      )}
      <form className="modulo" onSubmit={(e) => void search(e)}>
        <div className="campi-in-riga">
          <div className="campo">
            <label htmlFor="referto-cerca-paziente">
              Cerca il paziente: cognome, nome o codice fiscale
            </label>
            <input
              id="referto-cerca-paziente"
              value={q}
              maxLength={100}
              required
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
        <div className="azioni">
          <button type="submit" className="pulsante">
            <Icon name="cerca" /> <span>Cerca</span>
          </button>
        </div>
      </form>
      <ErrorMessage error={error} />
      {found && found.length === 0 && <p className="tenue">Nessun paziente trovato.</p>}
      {found && found.length > 0 && <ul className="elenco-semplice">{found.map(patient)}</ul>}
      <p className="aiuto">
        I valori si controllano e si registrano nella pagina degli esami del paziente, dove il file
        si allega. Il codice fiscale del referto si confronta lì con quello del paziente.
      </p>
    </div>
  );
}
