import { useId, useState } from 'react';
import {
  GUIDELINE_CARDS_URL,
  type GuidelineBand,
  type GuidelineCard,
  type PressureGuidelineCard,
} from '../lib/guidelines';
import { useApi } from '../lib/useApi';
import { ErrorMessage } from './common';
import { SourceProvenance } from './SourceTable';

/** Chi legge la scheda: per il testo della fascia scelta («questa paziente», «questo paziente»). */
export const patientWords = (female: boolean) => (female ? 'questa paziente' : 'questo paziente');

/**
 * Una scheda di una linea guida (D367, D373, D445): gli intervalli come sono scritti nella fonte,
 * uguali per ogni paziente, nelle tinte di un solo blu che si scuriscono con la fascia. Il valore
 * del paziente non sta sulla scheda e il programma non sceglie la fascia: in giallo solo quella del
 * limite scelto dal medico. «Leggi il passo» mostra il testo della fonte dove si può riprodurre,
 * altrimenti il motivo, e sempre la fonte con la licenza e chi l'ha trascritta.
 */
export function GuidelineCardView({
  card,
  chosen = null,
  female = false,
  showTitle = true,
}: {
  card: GuidelineCard;
  /** La fascia del limite scelto dal medico per il paziente, se c'è. */
  chosen?: string | null;
  female?: boolean;
  /** Senza titolo quando lo porta già chi la contiene (il riquadro apribile dei Parametri). */
  showTitle?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const band = (b: GuidelineBand) => (
    <li key={b.chiave} className={b.chiave === chosen ? 'fascia-scelta' : `tinta-${b.tinta}`}>
      <b>{b.valori}</b>
      <span>
        {b.nome}
        {b.dettaglio && <small>{b.dettaglio}</small>}
        {b.chiave === chosen && (
          <small className="fascia-scelta-testo">Limite scelto per {patientWords(female)}</small>
        )}
      </span>
    </li>
  );
  return (
    <div className="scheda-linea-guida">
      {showTitle && <h4>{card.titolo}</h4>}
      <p className="aiuto">{card.fonte_breve}</p>
      {card.forma === 'obiettivi' && <ul className="fasce-obiettivi">{card.fasce.map(band)}</ul>}
      {card.forma === 'banda' && <ul className="fasce-banda">{card.fasce.map(band)}</ul>}
      {card.forma === 'pressione' && <PressureTable card={card} />}
      {card.note.length > 0 && (
        <ul className="elenco-semplice aiuto">
          {card.note.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="pulsante"
        aria-expanded={open}
        aria-controls={`${id}-passo`}
        onClick={() => setOpen((o) => !o)}
      >
        Leggi il passo
      </button>
      <div id={`${id}-passo`} className="passo-fonte" hidden={!open}>
        {'testo' in card.passo ? (
          <>
            <p className="aiuto">{card.passo.dove}</p>
            <blockquote>
              {card.passo.testo.map((t) => (
                <p key={t}>{t}</p>
              ))}
            </blockquote>
          </>
        ) : (
          <p>
            Passo non riprodotto: {card.passo.motivo}. Si legge nella fonte, dal collegamento qui
            sotto.
          </p>
        )}
        <SourceProvenance p={card} level={showTitle ? 5 : 4} />
      </div>
    </div>
  );
}

/** Le classi della pressione come la tabella della fonte: una colonna per classe. */
function PressureTable({ card }: { card: PressureGuidelineCard }) {
  return (
    <div className="tabella-scorrevole">
      <table className="tabella-pressione">
        <caption className="visivamente-nascosto">{card.titolo}</caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="visivamente-nascosto">Misura</span>
            </th>
            {card.fasce.map((b) => (
              <th key={b.chiave} scope="col" className={`tinta-${b.tinta}`}>
                {b.nome}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Sistolica</th>
            {card.fasce.map((b) => (
              <td key={b.chiave}>{b.sistolica}</td>
            ))}
          </tr>
          <tr className="legame">
            <th scope="row">
              <span className="visivamente-nascosto">Legame fra le due misure</span>
            </th>
            {card.fasce.map((b) => (
              <td key={b.chiave}>{b.legame}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Diastolica</th>
            {card.fasce.map((b) => (
              <td key={b.chiave}>{b.diastolica}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/**
 * Una scheda aperta a richiesta, come le classi del BMI (D383): la pressione accanto ai Parametri
 * (D372), senza colori sul valore del paziente e senza la sua classe.
 */
export function GuidelineCardBox({ chiave }: { chiave: string }) {
  const r = useApi<{ schede: GuidelineCard[] }>(GUIDELINE_CARDS_URL);
  if (!r.data) return <ErrorMessage error={r.error} />;
  const card = r.data.schede.find((c) => c.chiave === chiave);
  if (!card) return null;
  return (
    <details className="riquadro riquadro-fonte">
      <summary>{card.titolo}</summary>
      <p className="aiuto">
        La scheda della fonte, uguale per ogni paziente: il programma non colloca il valore del
        paziente in una classe.
      </p>
      <GuidelineCardView card={card} showTitle={false} />
    </details>
  );
}
