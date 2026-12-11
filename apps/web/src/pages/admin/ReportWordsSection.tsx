import { REPORT_WORDS_LIMITS } from '@mmg/domain/report-phrases';
import { useState, type FormEvent } from 'react';
import { ErrorMessage, Loading, ResultNotice } from '../../components/common';
import { Icon } from '../../components/Icon';
import { api, ApiError } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { useApi } from '../../lib/useApi';

interface ReportWords {
  parole: string[];
  il: string | null;
  da: string | null;
  puoScrivere: boolean;
}

/**
 * Le parole delle frasi del refertante (D473, D476). Le scrive un medico titolare, una per riga; il
 * programma non ne propone. Accanto alla scelta sul referto (D472) il programma mostra le frasi che
 * le contengono, copiate tali e quali.
 */
export function ReportWordsSection() {
  const words = useApi<ReportWords>('/api/studio/frasi-refertante');
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (words.loading && !words.data) return <Loading what="parole delle frasi del refertante" />;
  if (!words.data) return <ErrorMessage error={words.error} />;
  const { parole, il, da, puoScrivere } = words.data;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (text === null) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await api<{ parole: string[] }>('/api/studio/frasi-refertante', {
        method: 'PUT',
        body: { parole: text.split('\n') },
      });
      setText(null);
      setDone(
        saved.parole.length
          ? `Parole salvate: ${saved.parole.length}.`
          : 'Parole tolte: accanto alla scelta sui referti non si cercano frasi.',
      );
      words.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="aiuto">
        Le parole e le espressioni che il programma cerca nel testo dei referti, per esempio quelle
        con cui il refertante chiede l’intervento del medico. Accanto alla scelta «Da analizzare dal
        medico» o «Chiudi con i dati in cartella», il pulsante «Frasi del refertante» mostra le
        frasi del documento che le contengono, copiate tali e quali e nell’ordine del documento. Il
        programma non ha parole sue e non sceglie: le parole le scrive un medico titolare, e il
        documento si legge comunque. Una parola si cerca all’inizio delle parole del testo, senza
        maiuscole e senza accenti: «approfond» trova anche «approfondimento».
      </p>
      {done && <ResultNotice>{done}</ResultNotice>}
      <section className="riquadro" aria-labelledby="frasi-parole">
        <h2 id="frasi-parole">Parole dello studio</h2>
        {parole.length === 0 ? (
          <p className="tenue">
            Nessuna parola: accanto alla scelta sui referti non si cercano frasi.
          </p>
        ) : (
          <ul className="elenco-semplice" aria-label="Parole dello studio">
            {parole.map((w) => (
              <li key={w}>«{w}»</li>
            ))}
          </ul>
        )}
        {da && il && (
          <p className="tenue">
            Scritte da {da}, {dateTime(il)}.
          </p>
        )}
        {puoScrivere && text === null && (
          <div className="azioni">
            <button
              type="button"
              className="pulsante"
              onClick={() => {
                setDone(null);
                setText(parole.join('\n'));
              }}
            >
              <Icon name="aggiungi" /> <span>Cambia le parole</span>
            </button>
          </div>
        )}
        {!puoScrivere && (
          <p className="aiuto">
            Le parole delle frasi del refertante le scrivono i medici titolari.
          </p>
        )}
      </section>
      {text !== null && (
        <form className="riquadro" onSubmit={(e) => void save(e)} aria-labelledby="frasi-modifica">
          <h2 id="frasi-modifica">Cambia le parole</h2>
          <div className="campo">
            <label htmlFor="frasi-testo">Una parola o un’espressione per riga</label>
            <textarea
              id="frasi-testo"
              rows={10}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <p className="aiuto">
              Al più {REPORT_WORDS_LIMITS.words} righe, di {REPORT_WORDS_LIMITS.length} caratteri al
              più e almeno 3 lettere o cifre; le righe vuote e i doppioni si tolgono da sé.
            </p>
          </div>
          <ErrorMessage error={error} />
          <div className="azioni">
            <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
              <Icon name="fatto" /> <span>Salva le parole</span>
            </button>
            <button
              type="button"
              className="pulsante pulsante-piatto"
              disabled={busy}
              onClick={() => {
                setText(null);
                setError(null);
              }}
            >
              <Icon name="annulla" /> <span>Annulla</span>
            </button>
          </div>
        </form>
      )}
    </>
  );
}
