import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import { dateTime } from '../lib/format';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import { ErrorMessage, Loading, ResultNotice } from './common';
import { EmphasisArea, EmphasisText } from './Emphasis';
import { Icon } from './Icon';

interface NoteVersion {
  id: string;
  testo: string;
  autore: string;
  il: string;
}

interface NoteResponse {
  nota: NoteVersion | null;
  versioniPrecedenti: NoteVersion[];
  puoScrivere: boolean;
}

/** Quanto è lunga la nota, al massimo: come nel servizio. */
const NOTE_MAX = 20000;

/**
 * La nota del paziente (D315, requisito lombardo F6.1.1): un testo unico, con l'evidenza, che il
 * medico aggiorna. Ogni salvataggio è una versione; quelle di prima restano, con chi e quando.
 * Chi non legge il diario non la vede. Quello che si sta scrivendo resta ricordato nella scheda
 * del browser, come le altre bozze (D68), con la versione da cui è partito: se nel frattempo
 * qualcuno l'ha cambiata, il salvataggio si ferma e lo dice.
 *
 * La nota sta in cima alla cartella e si carica per conto suo: finché non arriva, la sezione lo
 * dice, come le altre (D340). A chi non legge il diario il servizio risponde di no, e la sezione
 * sparisce: le sezioni sotto salgono. Così chi la usa, e la prova della dimostrazione, sanno che la
 * pagina non è ancora ferma (giro 982 con WebKit: il clic su «Ripeti» della segreteria è finito
 * nel vuoto, perché la nota è sparita fra la pressione e il rilascio).
 */
export function PatientNoteSection({ patientId }: { patientId: string }) {
  const note = useApi<NoteResponse>(`/api/pazienti/${patientId}/nota`);
  const [draft, setDraft, resetDraft] = usePersistentState<{
    testo: string;
    versione: string | null;
  } | null>(`bozza-nota-${patientId}`, null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState(false);
  if (note.error?.status === 403) return null;
  const current = note.data?.nota ?? null;
  const text = current?.testo ?? '';

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api(`/api/pazienti/${patientId}/nota`, { method: 'PUT', body: draft });
      resetDraft();
      setSaved(true);
      note.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="riquadro nota-paziente" aria-labelledby="titolo-nota">
      <h2 id="titolo-nota">
        <Icon name="ricette" /> Nota sul paziente
      </h2>
      <ErrorMessage error={note.error} />
      {note.loading && !note.data && <Loading />}
      {note.data && !draft && (
        <>
          {text ? <EmphasisText text={text} /> : <p className="tenue">Nessuna nota.</p>}
          {current && (
            <p className="tenue">
              {text ? 'Scritta' : 'Tolta'} da {current.autore} il {dateTime(current.il)}
            </p>
          )}
          {saved && <ResultNotice>Nota salvata.</ResultNotice>}
          {note.data.puoScrivere && (
            <div className="azioni">
              <button
                type="button"
                className="pulsante"
                onClick={() => {
                  setSaved(false);
                  setDraft({ testo: text, versione: current?.id ?? null });
                }}
              >
                <Icon name="firma" /> <span>{text ? 'Modifica la nota' : 'Scrivi la nota'}</span>
              </button>
            </div>
          )}
        </>
      )}
      {draft && (
        <form onSubmit={(e) => void save(e)}>
          <fieldset disabled={busy}>
            <legend className="visivamente-nascosto">Nota sul paziente</legend>
            <EmphasisArea
              id="nota-paziente-testo"
              label="Nota"
              rows={6}
              maxLength={NOTE_MAX}
              value={draft.testo}
              onChange={(testo) => setDraft({ ...draft, testo })}
              help="Un testo vuoto toglie la nota; le versioni di prima restano."
            />
            <div className="azioni">
              <button type="submit" className="pulsante pulsante-primario">
                <Icon name="fatto" /> <span>Salva la nota</span>
              </button>
              <button
                type="button"
                className="pulsante pulsante-piatto"
                onClick={() => {
                  setError(null);
                  resetDraft();
                }}
              >
                <Icon name="annulla" /> <span>Lascia com’era</span>
              </button>
            </div>
          </fieldset>
          <ErrorMessage error={error} focus />
        </form>
      )}
      {note.data && note.data.versioniPrecedenti.length > 0 && (
        <details className="versioni-nota">
          <summary>Versioni precedenti ({note.data.versioniPrecedenti.length})</summary>
          <ol>
            {note.data.versioniPrecedenti.map((v) => (
              <li key={v.id}>
                <p className="tenue">
                  {v.autore}, {dateTime(v.il)}
                </p>
                {v.testo ? <EmphasisText text={v.testo} /> : <p className="tenue">Nota tolta.</p>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
