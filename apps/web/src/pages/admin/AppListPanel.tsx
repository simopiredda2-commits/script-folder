import { useState } from 'react';
import { ErrorMessage } from '../../components/common';
import { Icon } from '../../components/Icon';
import { api, apiFile, ApiError, saveFile } from '../../lib/api';
import { useApi } from '../../lib/useApi';

interface Archives {
  archivi: { id: string; nome: string; automatico: boolean }[];
  /** Il collegamento con l'app è acceso: il titolare può mandare l'elenco da sé. */
  collegamento: boolean;
}

/**
 * L'elenco degli assistiti per l'app dello studio (Ready!, scambio 1, D449, D451): un CSV che
 * l'importazione dell'app legge già. Lo scarica il titolare dell'archivio; chi non può non vede
 * il riquadro.
 */
export function AppListPanel() {
  const { data, reload } = useApi<Archives>('/api/app-studio/archivi');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  if (!data?.archivi.length) return null;

  async function download(id: string) {
    setBusy(true);
    setError(null);
    try {
      const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
      saveFile(await apiFile(`/api/archivi/${id}/elenco-app`), `elenco-app-${day}.csv`);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Elenco non scaricato'));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(id: string, on: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/archivi/${id}/elenco-app/automatico`, {
        method: 'PUT',
        body: { attivo: on },
      });
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Scelta non salvata'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="riquadro" aria-labelledby="titolo-elenco-app">
      <h2 id="titolo-elenco-app">
        <Icon name="archivio" /> Elenco per l’app dello studio
      </h2>
      <p>
        Gli assistiti in carico, con codice fiscale, cognome, nome, posta elettronica e cellulare,
        in un file CSV che l’app delle prenotazioni e delle richieste importa così com’è. Il file
        non resta nel programma: dopo il caricamento nell’app va cancellato. Nel registro degli
        accessi restano chi l’ha scaricato, quando e quante righe.
        {data.collegamento &&
          ' Con il collegamento acceso l’elenco può partire da sé: dopo un cambio e ogni notte, solo per gli archivi scelti dal titolare; togliendo la scelta, l’elenco esce anche dall’app.'}
      </p>
      <ErrorMessage error={error} />
      <ul className="elenco-semplice">
        {data.archivi.map((a) => (
          <li key={a.id}>
            <button type="button" disabled={busy} onClick={() => void download(a.id)}>
              <Icon name="archivio" /> <span>Scarica l’elenco di {a.nome}</span>
            </button>
            {data.collegamento && (
              <div className="casella">
                <input
                  id={`elenco-automatico-${a.id}`}
                  type="checkbox"
                  checked={a.automatico}
                  disabled={busy}
                  onChange={(e) => void toggle(a.id, e.target.checked)}
                />
                <label htmlFor={`elenco-automatico-${a.id}`}>
                  Mandare l’elenco di {a.nome} all’app, ogni notte e dopo un cambio
                </label>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
