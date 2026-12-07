import { useState, type ReactNode } from 'react';
import { query } from '../lib/api';
import type { LinkedProblem } from '../lib/clinical';
import { date } from '../lib/format';
import { useApi } from '../lib/useApi';
import { ErrorMessage, Loading } from './common';
import { EmphasisText } from './Emphasis';
import { Icon } from './Icon';

/** Una riga della cronologia, come la manda il servizio. */
export interface ChronologyItem {
  id: string;
  data: string;
  tipo: string;
  /** Il tipo in una parola, dal servizio (D314). */
  etichetta: string;
  titolo: string;
  testo: string | null;
  annullata: boolean;
  autore: string | null;
  /** I problemi a cui la voce si riferisce (D315). */
  problemi: LinkedProblem[];
  /** L'allegato di una voce (D376): l'indirizzo per aprirlo, solo a chi lo apre. */
  apri?: string | null;
}

interface ChronologyFilters {
  problemi: (LinkedProblem & { stato: string })[];
  diagnosi: { chiave: string; codice: string; classificazione: string; descrizione: string }[];
}

const TYPES = [
  ['tutto', 'Tutto'],
  ['visite', 'Visite'],
  ['ricette', 'Ricette'],
  ['esami', 'Esami'],
] as const;

/** L'ordine della cronologia (D315): per data, nei due versi, o a gruppi. */
const ORDERS = [
  ['recenti', 'Per data, dalla più recente'],
  ['vecchie', 'Per data, dalla più vecchia'],
  ['tipo', 'Per tipo'],
  ['problema', 'Per problema'],
  ['diagnosi', 'Per diagnosi'],
] as const;
type Order = (typeof ORDERS)[number][0];

const NO_PROBLEM = 'Senza problema collegato';
const NO_DIAGNOSIS = 'Senza diagnosi codificata';

const problemName = (p: LinkedProblem) => `${p.descrizione}${p.codice ? ` (${p.codice})` : ''}`;

/** I gruppi della cronologia per l'ordine scelto, ognuno dalla voce più recente. */
function groups(
  items: ChronologyItem[],
  order: Order,
): { name: string | null; items: ChronologyItem[] }[] {
  if (order === 'recenti') return [{ name: null, items }];
  if (order === 'vecchie') return [{ name: null, items: [...items].reverse() }];
  const byKey = new Map<string, ChronologyItem[]>();
  const add = (key: string, v: ChronologyItem) => byKey.set(key, [...(byKey.get(key) ?? []), v]);
  for (const v of items) {
    if (order === 'tipo') add(v.etichetta, v);
    else if (order === 'problema') {
      if (!v.problemi.length) add(NO_PROBLEM, v);
      for (const p of v.problemi) add(problemName(p), v);
    } else {
      const codes = [
        ...new Set(
          v.problemi.filter((p) => p.codice).map((p) => `${p.codice} (${p.classificazione})`),
        ),
      ];
      if (!codes.length) add(NO_DIAGNOSIS, v);
      for (const c of codes) add(c, v);
    }
  }
  // Le voci senza problema o senza diagnosi in fondo; gli altri gruppi in ordine di nome.
  const last = (name: string) => name === NO_PROBLEM || name === NO_DIAGNOSIS;
  return [...byKey.entries()]
    .sort(([a], [b]) => Number(last(a)) - Number(last(b)) || a.localeCompare(b, 'it'))
    .map(([name, list]) => ({ name, items: list }));
}

/**
 * La cronologia della cartella (D315, requisito lombardo F3.2): il tipo, il periodo, il problema e
 * la diagnosi; per data nei due versi, o a gruppi per tipo, problema o diagnosi. Ogni voce dice i
 * problemi a cui si riferisce. Il problema scelto si può passare dall'indirizzo (`?problema=`).
 */
export function ChronologySection({
  patientId,
  initialProblem,
  action,
  notices,
}: {
  patientId: string;
  initialProblem?: string | null;
  /** Il pulsante di una riga, se c'è (per esempio «Rinnova» sulle ricette). */
  action?: (item: ChronologyItem) => ReactNode;
  /** Gli avvisi delle azioni, sopra l'elenco. */
  notices?: ReactNode;
}) {
  const [tipo, setTipo] = useState<(typeof TYPES)[number][0]>('tutto');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [problem, setProblem] = useState(initialProblem ?? '');
  const [diagnosis, setDiagnosis] = useState('');
  const [order, setOrder] = useState<Order>('recenti');
  const wrongPeriod = Boolean(from && to && from > to);
  const timeline = useApi<{ cronologia: ChronologyItem[]; filtri: ChronologyFilters }>(
    wrongPeriod
      ? null
      : `/api/pazienti/${patientId}/cronologia${query({
          tipo,
          dal: from,
          al: to,
          problema: problem,
          diagnosi: diagnosis,
        })}`,
  );
  // Le scelte dei filtri restano quelle dell'ultima risposta mentre arriva la nuova.
  const [filters, setFilters] = useState<ChronologyFilters | null>(null);
  if (timeline.data && timeline.data.filtri !== filters) setFilters(timeline.data.filtri);
  const filtered = Boolean(from || to || problem || diagnosis);
  const reset = () => {
    setFrom('');
    setTo('');
    setProblem('');
    setDiagnosis('');
  };
  const items = timeline.data?.cronologia ?? [];
  const row = (v: ChronologyItem) => (
    <li key={`${v.tipo}-${v.id}`} className={v.annullata ? 'annullata' : undefined}>
      <span className="cronologia-data">{date(v.data)}</span>
      <span className="etichetta">{v.etichetta}</span>
      <span>
        <strong>{v.titolo}</strong>
        {v.testo && (
          <span>
            {' · '}
            <EmphasisText text={v.testo} inline />
          </span>
        )}
        {v.annullata && <span> {v.tipo === 'attachment' ? '(tolto)' : '(annullata)'}</span>}

        {v.autore && <span className="tenue"> · {v.autore}</span>}
        {v.problemi.length > 0 && v.tipo !== 'problem' && (
          <span className="tenue"> · Riguarda: {v.problemi.map(problemName).join('; ')}</span>
        )}
      </span>
      {v.apri && !v.annullata && (
        <a
          className="pulsante pulsante-piatto pulsante-piccolo"
          href={v.apri}
          target="_blank"
          rel="noopener"
          aria-label={`Apri ${v.titolo}`}
        >
          <Icon name="apri" /> <span>Apri</span>
        </a>
      )}
      {action?.(v)}
    </li>
  );
  return (
    <section className="riquadro" aria-labelledby="titolo-cronologia">
      <h2 id="titolo-cronologia">
        <Icon name="storico" /> Cronologia
      </h2>
      <div className="schede" role="group" aria-label="Tipo di voce nella cronologia">
        {TYPES.map(([k, label]) => (
          <button
            key={k}
            type="button"
            className="scheda"
            aria-pressed={tipo === k}
            onClick={() => setTipo(k)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="filtri-cronologia" role="group" aria-label="Filtri della cronologia">
        <div className="campo campo-stretto">
          <label htmlFor="cronologia-dal">Dal</label>
          <input
            id="cronologia-dal"
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="campo campo-stretto">
          <label htmlFor="cronologia-al">Al</label>
          <input
            id="cronologia-al"
            type="date"
            value={to}
            min={from || undefined}
            aria-invalid={wrongPeriod || undefined}
            aria-describedby={wrongPeriod ? 'cronologia-periodo' : undefined}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <div className="campo">
          <label htmlFor="cronologia-problema">Problema</label>
          <select
            id="cronologia-problema"
            value={problem}
            onChange={(e) => setProblem(e.target.value)}
          >
            <option value="">Tutti</option>
            {(filters?.problemi ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {problemName(p)}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="cronologia-diagnosi">Diagnosi</label>
          <select
            id="cronologia-diagnosi"
            value={diagnosis}
            onChange={(e) => setDiagnosis(e.target.value)}
          >
            <option value="">Tutte</option>
            {(filters?.diagnosi ?? []).map((d) => (
              <option key={d.chiave} value={d.chiave}>
                {d.codice} {d.descrizione} ({d.classificazione})
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="cronologia-ordine">Ordina</label>
          <select
            id="cronologia-ordine"
            value={order}
            onChange={(e) => setOrder(e.target.value as Order)}
          >
            {ORDERS.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {filtered && (
          <button type="button" className="pulsante pulsante-piatto" onClick={reset}>
            <Icon name="annulla" /> <span>Togli i filtri</span>
          </button>
        )}
      </div>
      {wrongPeriod && (
        <p id="cronologia-periodo" className="messaggio messaggio-errore" role="alert">
          <Icon name="avviso" /> <span>Periodo: «dal» viene dopo «al».</span>
        </p>
      )}
      {timeline.error?.status === 403 ? (
        <p className="tenue">Cronologia clinica: non visibile con il tuo ruolo.</p>
      ) : (
        <ErrorMessage error={timeline.error} />
      )}
      {notices}
      {timeline.loading && !timeline.data && <Loading what="voci" />}
      {timeline.data &&
        (items.length === 0 ? (
          <p className="tenue" aria-live="polite">
            {filtered ? 'Nessuna voce con questi filtri.' : 'Nessuna voce.'}
          </p>
        ) : (
          <div aria-live="polite">
            {groups(items, order).map((g) =>
              g.name === null ? (
                <ol key="tutte" className="cronologia">
                  {g.items.map(row)}
                </ol>
              ) : (
                <section key={g.name} aria-label={g.name}>
                  <h3 className="cronologia-gruppo">
                    {g.name} <span className="tenue">({g.items.length})</span>
                  </h3>
                  <ol className="cronologia">{g.items.map(row)}</ol>
                </section>
              ),
            )}
          </div>
        ))}
    </section>
  );
}
