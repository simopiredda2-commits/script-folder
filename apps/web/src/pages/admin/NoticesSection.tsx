import { useState, type FormEvent } from 'react';
import { ErrorMessage, Loading, ResultNotice } from '../../components/common';
import { Icon } from '../../components/Icon';
import { api, ApiError } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { usePersistentState } from '../../lib/storage';
import { useApi } from '../../lib/useApi';

interface Version {
  id: string;
  titolo: string;
  testo: string;
  autore: string;
  il: string;
}

export interface StudioNotice {
  tipo: 'studio' | 'fascicolo' | 'aft';
  nome: string;
  aiuto: string;
  attuale: Version | null;
  stampabile: boolean;
  versioniPrecedenti: Version[];
}

/** Limiti tecnici, come nel servizio. */
const TITLE_MAX = 200;
const TEXT_MAX = 30000;

const failure = (e: unknown) =>
  e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile');

/**
 * Informative per i pazienti (D317, requisito lombardo F2.1): i testi che lo studio consegna al
 * paziente e che il paziente firma, uno per l'informativa dello studio, uno per il Fascicolo e uno
 * per la condivisione nell'AFT. Il testo è dello studio: il programma non ne scrive, e senza testo
 * la stampa non c'è. Ogni salvataggio è una versione; quelle di prima restano, con chi e quando.
 * Le scrivono i medici titolari e l'amministratore; gli altri le leggono.
 */
export function NoticesSection() {
  const notices = useApi<{ informative: StudioNotice[]; puoScrivere: boolean }>(
    '/api/studio/informative',
  );
  if (notices.loading && !notices.data) return <Loading what="informative" />;
  if (!notices.data) return <ErrorMessage error={notices.error} />;
  return (
    <>
      <p className="aiuto">
        I testi che lo studio consegna al paziente da firmare, dalla pagina Privacy della cartella:
        lì si stampano con il nome del paziente, insieme al modulo di ogni consenso. Il testo lo
        scrive lo studio; il programma non ne propone. Ogni salvataggio è una versione nuova, e il
        modulo di un consenso dice quale versione era in vigore quando è stato registrato.
      </p>
      {notices.data.informative.map((n) => (
        <NoticePanel
          key={n.tipo}
          notice={n}
          canWrite={notices.data!.puoScrivere}
          onSaved={notices.reload}
        />
      ))}
    </>
  );
}

function NoticePanel({
  notice,
  canWrite,
  onSaved,
}: {
  notice: StudioNotice;
  canWrite: boolean;
  onSaved: () => void;
}) {
  const current = notice.attuale;
  const [draft, setDraft, resetDraft] = usePersistentState<{
    titolo: string;
    testo: string;
    versione: string | null;
  } | null>(`bozza-informativa-${notice.tipo}`, null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState(false);
  const id = `informativa-${notice.tipo}`;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api(`/api/studio/informative/${notice.tipo}`, { method: 'PUT', body: draft });
      resetDraft();
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="riquadro informativa" aria-labelledby={`${id}-titolo`}>
      <h2 id={`${id}-titolo`}>{notice.nome}</h2>
      <p className="aiuto">{notice.aiuto}</p>
      {!draft && (
        <>
          {notice.stampabile ? (
            <>
              <h3>{current!.titolo}</h3>
              <p className="testo-informativa">{current!.testo}</p>
              <p className="tenue">
                Scritta da {current!.autore} il {dateTime(current!.il)}
              </p>
            </>
          ) : (
            <p className="tenue">
              {current
                ? `Tolta da ${current.autore} il ${dateTime(current.il)}: non si stampa.`
                : 'Non ancora scritta: finché lo studio non la scrive, non si stampa.'}
            </p>
          )}
          {saved && <ResultNotice>Informativa salvata: è la versione in vigore.</ResultNotice>}
          {canWrite && (
            <div className="azioni">
              <button
                type="button"
                className="pulsante"
                onClick={() => {
                  setSaved(false);
                  setDraft({
                    titolo: current?.titolo || notice.nome,
                    testo: current?.testo ?? '',
                    versione: current?.id ?? null,
                  });
                }}
              >
                <Icon name="firma" />{' '}
                <span>{notice.stampabile ? 'Modifica il testo' : 'Scrivi il testo'}</span>
                <span className="visivamente-nascosto"> di {notice.nome}</span>
              </button>
            </div>
          )}
        </>
      )}
      {draft && (
        <form onSubmit={(e) => void save(e)}>
          <fieldset disabled={busy}>
            <legend className="visivamente-nascosto">{notice.nome}</legend>
            <div className="campo">
              <label htmlFor={`${id}-campo-titolo`}>Titolo</label>
              <input
                id={`${id}-campo-titolo`}
                type="text"
                maxLength={TITLE_MAX}
                value={draft.titolo}
                onChange={(e) => setDraft({ ...draft, titolo: e.target.value })}
              />
            </div>
            <div className="campo">
              <label htmlFor={`${id}-campo-testo`}>Testo</label>
              <textarea
                id={`${id}-campo-testo`}
                rows={14}
                maxLength={TEXT_MAX}
                value={draft.testo}
                aria-describedby={`${id}-campo-testo-aiuto`}
                onChange={(e) => setDraft({ ...draft, testo: e.target.value })}
              />
              <p className="aiuto" id={`${id}-campo-testo-aiuto`}>
                Il testo dello studio, così come va stampato. Una riga vuota separa i paragrafi;
                dentro un paragrafo gli a capo restano. Un testo vuoto toglie l’informativa: le
                versioni di prima restano.
              </p>
            </div>
            <div className="azioni">
              <button type="submit" className="pulsante pulsante-primario">
                <Icon name="fatto" /> <span>Salva la versione nuova</span>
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
      {notice.versioniPrecedenti.length > 0 && (
        <details className="versioni-nota">
          <summary>Versioni precedenti ({notice.versioniPrecedenti.length})</summary>
          <ol>
            {notice.versioniPrecedenti.map((v) => (
              <li key={v.id}>
                <p className="tenue">
                  {v.autore}, {dateTime(v.il)}
                </p>
                {v.testo.trim() ? (
                  <>
                    <p>
                      <strong>{v.titolo}</strong>
                    </p>
                    <p className="testo-informativa">{v.testo}</p>
                  </>
                ) : (
                  <p className="tenue">Informativa tolta.</p>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
