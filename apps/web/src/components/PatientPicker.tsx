import { useState, type FormEvent } from 'react';
import { api, asApiError, type ApiError } from '../lib/api';
import { date } from '../lib/format';
import { ErrorMessage } from './common';
import { Icon } from './Icon';

export interface PickedPatient {
  id: string;
  nome: string;
  cognome: string;
  dataNascita: string;
}

/**
 * Cerca un paziente per cognome, nome o codice fiscale e lo sceglie (D440): l'anagrafica, senza
 * aprire la cartella. Il servizio controlla poi che chi sceglie gestisca il suo archivio.
 */
export function PatientPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: PickedPatient | null;
  onChange: (p: PickedPatient | null) => void;
}) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PickedPatient[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  async function search(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    try {
      const r = await api<{ pazienti: PickedPatient[] }>(
        `/api/pazienti?q=${encodeURIComponent(q.trim())}`,
      );
      setFound(r.pazienti);
    } catch (err) {
      setError(asApiError(err));
    }
  }

  if (value)
    return (
      <div className="paziente-scelto">
        <span>
          <strong>
            {value.cognome} {value.nome}
          </strong>
          , nato/a il {date(value.dataNascita)}
        </span>
        <button type="button" className="pulsante" onClick={() => onChange(null)}>
          <Icon name="annulla" /> <span>Cambia paziente</span>
        </button>
      </div>
    );
  return (
    <div className="cerca-paziente">
      <div className="campi-in-riga">
        <div className="campo">
          <label htmlFor={id}>Cerca il paziente: cognome, nome o codice fiscale</label>
          <input
            id={id}
            value={q}
            maxLength={100}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              // Dentro un altro modulo: Invio cerca, non manda il modulo.
              if (e.key === 'Enter') {
                e.preventDefault();
                if (q.trim()) void search();
              }
            }}
          />
        </div>
        <div className="azioni">
          <button
            type="button"
            className="pulsante"
            disabled={!q.trim()}
            onClick={() => void search()}
          >
            <Icon name="cerca" /> <span>Cerca</span>
          </button>
        </div>
      </div>
      <ErrorMessage error={error} />
      {found && found.length === 0 && <p className="tenue">Nessun paziente trovato.</p>}
      {found && found.length > 0 && (
        <ul className="elenco-semplice">
          {found.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="pulsante pulsante-piatto"
                onClick={() => onChange(p)}
              >
                <Icon name="apri" />{' '}
                <span>
                  {p.cognome} {p.nome}, nato/a il {date(p.dataNascita)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
