import type { Catalog, Entry } from '../lib/clinical';
import { nameOf } from '../lib/clinical';

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** Gli stati di un problema che non è più in corso (D313): nella scelta vengono dopo. */
const ENDED_PROBLEM = ['risolto', 'non_attivo'];

/**
 * I problemi del paziente da collegare a una voce (D315), con le caselle: quelli in corso prima,
 * poi gli altri, con lo stato. Il problema è collegato se la casella è scelta.
 */
export function ProblemChoice({
  idPrefix,
  problems,
  catalog,
  value,
  onChange,
}: {
  idPrefix: string;
  problems: Entry[];
  catalog: Catalog | null;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const state = (e: Entry) => (typeof e.dettaglio?.stato === 'string' ? e.dettaglio.stato : '');
  const sorted = [...problems].sort(
    (a, b) => Number(ENDED_PROBLEM.includes(state(a))) - Number(ENDED_PROBLEM.includes(state(b))),
  );
  return (
    <fieldset className="scelta-problemi">
      <legend>Riguarda i problemi</legend>
      {sorted.map((e) => {
        const code = typeof e.dettaglio?.codice === 'string' ? e.dettaglio.codice : '';
        const st = state(e);
        return (
          <div className="casella" key={e.id}>
            <input
              id={`${idPrefix}-${e.id}`}
              type="checkbox"
              checked={value.includes(e.id)}
              onChange={(ev) =>
                onChange(ev.target.checked ? [...value, e.id] : value.filter((x) => x !== e.id))
              }
            />
            <label htmlFor={`${idPrefix}-${e.id}`}>
              {text(e.dettaglio?.descrizione)}
              {code && ` (${code})`}
              {st && st !== 'attivo' && `, ${nameOf(catalog?.statiProblema, st).toLowerCase()}`}
            </label>
          </div>
        );
      })}
    </fieldset>
  );
}
