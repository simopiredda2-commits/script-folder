import { useId, useState } from 'react';
import { query } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useDebounced } from '../pages/PrescriptionEditor';
import { ErrorMessage } from './common';
import { Icon } from './Icon';

/** Una voce trovata: il codice, il nome e, se serve, un dettaglio in più. */
export interface CodeItem {
  codice: string;
  nome: string;
  dettaglio?: string;
}

/**
 * Ricerca in un elenco di codici (D309): la classificazione dei dispositivi medici, le procedure
 * ICD-9-CM, la banca dati dei farmaci. Le parole valgono in qualunque ordine; anche il codice.
 * Non suggerisce niente: cerca nell'elenco quello che il medico scrive (regola 3).
 */
export function CodeSearch<T>({
  label,
  fieldLabel,
  hint,
  path,
  items,
  onPick,
}: {
  /** Il testo del pulsante che apre la ricerca. */
  label: string;
  /** L'etichetta del campo di ricerca: dice in che elenco si cerca. */
  fieldLabel: string;
  hint: string;
  /** L'indirizzo del servizio, senza la ricerca. */
  path: string;
  items: (data: T) => CodeItem[];
  onPick: (item: CodeItem) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const q = useDebounced(text).trim();
  const search = useApi<T>(open && q ? `${path}${query({ q })}` : null);
  const hits = search.data ? items(search.data) : [];
  return (
    <div className="ricerca-diagnosi">
      <button
        type="button"
        className="pulsante pulsante-piatto"
        aria-expanded={open}
        aria-controls={`${id}-pannello`}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="cerca" /> <span>{open ? 'Chiudi la ricerca' : label}</span>
      </button>
      {open && (
        <div id={`${id}-pannello`} className="riquadro-interno">
          <div role="search" className="ricerca">
            <label htmlFor={`${id}-q`}>{fieldLabel}</label>
            <div className="ricerca-campo">
              <Icon name="cerca" />
              <input
                id={`${id}-q`}
                type="search"
                autoComplete="off"
                value={text}
                onChange={(e) => setText(e.target.value)}
                // Invio nella ricerca non salva il modulo intorno.
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
              />
            </div>
            <p className="aiuto">{hint}</p>
          </div>
          <ErrorMessage error={search.error} />
          <ul className="risultati" aria-live="polite">
            {hits.map((h) => (
              <li key={h.codice} className="risultato">
                <div>
                  <span className="codice">{h.codice}</span> <strong>{h.nome}</strong>
                  {h.dettaglio && <div className="tenue">{h.dettaglio}</div>}
                </div>
                <button
                  type="button"
                  className="pulsante"
                  onClick={() => {
                    onPick(h);
                    setOpen(false);
                  }}
                >
                  <Icon name="fatto" /> <span>Usa {h.codice}</span>
                </button>
              </li>
            ))}
            {q && search.data && hits.length === 0 && (
              <li className="tenue">Nessuna voce per «{q}».</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
