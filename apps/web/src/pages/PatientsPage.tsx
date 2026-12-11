import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { PATIENT_STATUS } from '../components/PatientFacts';
import { query } from '../lib/api';
import { ageText, date, maskedFiscalCode } from '../lib/format';
import { useApi } from '../lib/useApi';
import { useDebounced } from './PrescriptionEditor';

interface PatientRow {
  id: string;
  nome: string;
  cognome: string;
  dataNascita: string;
  codiceFiscale: string;
  stato: string;
}

/** Elenco pazienti con ricerca per nome, cognome, codice fiscale, anno di nascita, telefono. */
export function PatientsPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  // Il testo entra subito nell'indirizzo, a ogni tasto, per tornare alla stessa ricerca; la
  // richiesta al servizio parte dopo una pausa. Nessuna navigazione in ritardo: partita mentre si
  // apre un'altra pagina (React Router naviga con una transizione), riportava all'elenco.
  const search = (value: string) => {
    setText(value);
    setParams(value ? { q: value } : {}, { replace: true });
  };
  const q = useDebounced(text);
  const { data, error, loading } = useApi<{ pazienti: PatientRow[]; archivi?: number }>(
    `/api/pazienti${query({ q })}`,
  );
  // «Nuovo paziente» solo per chi può registrarne in almeno un archivio (registry.write).
  const creatable = useApi<{ archivi: unknown[] }>('/api/pazienti/nuovo');

  return (
    <>
      <PageHeader
        title="Pazienti"
        actions={
          creatable.data && creatable.data.archivi.length > 0 ? (
            <Link
              className="pulsante pulsante-primario"
              to="/pazienti/nuovo"
              data-guida="pazienti-nuovo"
            >
              <Icon name="aggiungi" /> <span>Nuovo paziente</span>
            </Link>
          ) : undefined
        }
      />
      <div role="search" className="ricerca">
        <label htmlFor="cerca-paziente">Cerca un paziente</label>
        <div className="ricerca-campo">
          <Icon name="cerca" />
          <input
            id="cerca-paziente"
            type="search"
            data-guida="pazienti-cerca"
            value={text}
            onChange={(e) => search(e.target.value)}
            placeholder="Cognome, nome, codice fiscale, anno di nascita o telefono"
            autoComplete="off"
          />
        </div>
      </div>
      <ErrorMessage error={error} />
      {loading && !data && <Loading what="pazienti" />}
      {data?.archivi === 0 && (
        <Notice kind="info">
          Non vedi le cartelle di nessun archivio. Le aprono i medici titolari, i sostituti durante
          un’autorizzazione in corso e la segreteria confermata dal titolare; l’amministratore dello
          studio no, a meno che non sia anche medico.
        </Notice>
      )}
      {data && data.archivi !== 0 && (
        <>
          <p role="status" className="tenue">
            {data.pazienti.length === 0
              ? 'Nessun paziente trovato.'
              : data.pazienti.length === 1
                ? '1 paziente'
                : `${data.pazienti.length} pazienti${data.pazienti.length === 100 ? ' (i primi 100: affina la ricerca)' : ''}`}
          </p>
          <ul className="elenco-pazienti" data-guida="pazienti-risultati">
            {data.pazienti.map((p) => (
              <li key={p.id}>
                <Link to={`/pazienti/${p.id}`} className="paziente-riga">
                  <span className="paziente-nome">
                    {p.cognome} {p.nome}
                  </span>
                  <span>
                    {date(p.dataNascita)} · {ageText(p.dataNascita)}
                  </span>
                  <span className="codice">{maskedFiscalCode(p.codiceFiscale)}</span>
                  {/* Lo stato in parole, come nella fascia della cartella (audit D259). */}
                  {p.stato !== 'active' && (
                    <span className="etichetta">{PATIENT_STATUS[p.stato] ?? p.stato}</span>
                  )}
                  <Icon name="apri" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
