import {
  REPORT_PHRASES_SHOWN,
  reporterPhrases,
  type ReportPhrase,
} from '@mmg/domain/report-phrases';
import { useState } from 'react';
import { api } from '../lib/api';
import { readPlacedFile, recordText } from '../lib/report-reading';
import { Icon } from './Icon';

type State =
  | { kind: 'idle' }
  | { kind: 'reading'; step: string }
  | { kind: 'done'; phrases: ReportPhrase[]; words: number; readable: boolean }
  | { kind: 'error'; message: string };

/**
 * Le frasi del refertante (D473, D476), accanto alla scelta sul documento (D472): con il pulsante
 * si legge il testo del documento nel browser, come la lettura del referto (D370), e si mostrano le
 * frasi che contengono le parole scritte da un medico titolare in Strumenti, copiate tali e quali,
 * nell'ordine del documento. Il programma non ha parole sue, non colora, non ordina per importanza
 * e non sceglie la strada.
 */
export function ReporterPhrases({ name, load }: { name: string; load: () => Promise<Blob> }) {
  const [state, setState] = useState<State>({ kind: 'idle' });

  async function search() {
    setState({ kind: 'reading', step: 'Lettura delle parole dello studio…' });
    try {
      const { parole } = await api<{ parole: string[] }>('/api/studio/frasi-refertante');
      if (!parole.length) {
        setState({ kind: 'done', phrases: [], words: 0, readable: true });
        return;
      }
      setState({ kind: 'reading', step: 'Lettura del documento…' });
      const placed = await readPlacedFile(await load(), (step) =>
        setState({ kind: 'reading', step }),
      );
      const text = recordText(placed);
      setState({
        kind: 'done',
        phrases: reporterPhrases(text, parole),
        words: parole.length,
        readable: text.trim().length > 0,
      });
    } catch (e) {
      setState({
        kind: 'error',
        message: e instanceof Error && e.message ? e.message : 'Il documento non si legge.',
      });
    }
  }

  const label = `Frasi del refertante in «${name}»`;
  if (state.kind === 'idle')
    return (
      <div className="frasi-refertante">
        <button
          type="button"
          className="pulsante pulsante-piatto"
          aria-label={label}
          onClick={() => void search()}
        >
          <Icon name="cerca" /> <span>Frasi del refertante</span>
        </button>
      </div>
    );
  if (state.kind === 'reading')
    return (
      <div className="frasi-refertante">
        <p role="status">{state.step}</p>
      </div>
    );
  if (state.kind === 'error')
    return (
      <div className="frasi-refertante">
        <p role="alert">
          <Icon name="avviso" /> {state.message} Il documento si legge aprendolo.
        </p>
      </div>
    );
  const extra = state.phrases.length - REPORT_PHRASES_SHOWN;
  return (
    <section className="frasi-refertante" aria-label={label}>
      <h4>{label}</h4>
      {state.words === 0 ? (
        <p className="tenue">
          Nessuna parola dello studio: le scrive un medico titolare in Strumenti, «Frasi del
          refertante».
        </p>
      ) : !state.readable ? (
        <p className="tenue">Il documento non ha testo leggibile: si legge aprendolo.</p>
      ) : state.phrases.length === 0 ? (
        <p className="tenue">
          Nessuna frase con le parole dello studio. Il documento si legge comunque: il programma
          cerca solo quelle parole.
        </p>
      ) : (
        <>
          <p className="tenue">
            Copiate tali e quali, nell’ordine del documento, con le parole scritte in Strumenti. Il
            programma non sceglie: il documento si legge comunque.
          </p>
          <ol>
            {state.phrases.slice(0, REPORT_PHRASES_SHOWN).map((p, i) => (
              <li key={i}>
                <q>{p.text}</q>{' '}
                <span className="tenue">({p.words.map((w) => `«${w}»`).join(', ')})</span>
              </li>
            ))}
          </ol>
          {extra > 0 && (
            <p className="tenue">
              {extra === 1 ? 'Un’altra frase' : `Altre ${extra} frasi`}: si leggono nel documento.
            </p>
          )}
        </>
      )}
    </section>
  );
}
