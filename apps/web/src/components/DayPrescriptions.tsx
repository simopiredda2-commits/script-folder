import { useEffect, useId } from 'react';
import { Link, useSearchParams } from 'react-router';
import { query } from '../lib/api';
import { longDate, plural, PRESCRIPTION_KIND, studioToday, time } from '../lib/format';
import { useApi } from '../lib/useApi';
import { ErrorMessage, Loading } from './common';

/**
 * «Farmaci prescritti nel giorno» (D356), nella pagina «Ricette», sotto le confermate: la proposta
 * di Simone del 5/12/2026, al posto di una voce nuova nel menu. Contano solo le ricette prescritte
 * davvero (inviate o stampate su carta, anche già archiviate) e quelle fatte con un altro
 * programma. Il giorno e il paziente stanno nell'indirizzo: la data «Ultima ricetta» di un farmaco
 * porta qui con il suo paziente e il suo giorno.
 */

export interface DayResponse {
  il: string;
  paziente: DayPatient | null;
  pazienti: { paziente: DayPatient; ricette: DayPrescription[] }[];
  totali: { pazienti: number; ricette: number; confezioni: number; senzaQuantita: number };
}

interface DayPatient {
  id: string;
  nome: string;
  cognome: string;
  codiceFiscale: string;
}

interface DayPrescription {
  id: string;
  tipo: string | null;
  stato: 'sent' | 'paper' | 'altro_programma';
  ora: string | null;
  nre: string | null;
  medico: string | null;
  programma: string | null;
  farmaci: { farmaco: string; confezioni: number | null }[];
}

/** Il giorno prima o dopo, AAAA-MM-GG: a mezzogiorno UTC, lontano dal cambio dell'ora legale. */
export function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** La sezione della pagina «Ricette» per un giorno e, se c'è, per un paziente solo. */
export function dayHref(day: string, patientId?: string): string {
  return `/ricette${query({ il: day, paziente: patientId })}#nel-giorno`;
}

/** «1 paziente · 3 ricette · 6 confezioni», e i farmaci senza quantità se ce ne sono. */
export function dayTotals(t: DayResponse['totali']): string {
  if (t.ricette === 0) return 'nessun farmaco prescritto';
  const unknown = t.senzaQuantita
    ? ` (${plural(t.senzaQuantita, 'farmaco', 'farmaci')} senza quantità)`
    : '';
  return [
    plural(t.pazienti, 'paziente', 'pazienti'),
    plural(t.ricette, 'ricetta', 'ricette'),
    `${plural(t.confezioni, 'confezione', 'confezioni')}${unknown}`,
  ].join(' · ');
}

/** I totali del giorno, contati sulle ricette mostrate. */
export function totalsOf(groups: DayResponse['pazienti']): DayResponse['totali'] {
  const drugs = groups.flatMap((g) => g.ricette.flatMap((r) => r.farmaci));
  return {
    pazienti: groups.length,
    ricette: groups.reduce((n, g) => n + g.ricette.length, 0),
    confezioni: drugs.reduce((n, d) => n + (d.confezioni ?? 0), 0),
    senzaQuantita: drugs.filter((d) => d.confezioni === null).length,
  };
}

const VALID_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function DayPrescriptions({ reloadKey = 0 }: { reloadKey?: number }) {
  const [params, setParams] = useSearchParams();
  const today = studioToday();
  const asked = params.get('il');
  const day = asked && VALID_DAY.test(asked) ? asked : today;
  const patientId = params.get('paziente') ?? undefined;
  const list = useApi<DayResponse>(
    `/api/ricette/del-giorno${query({ il: day, paziente: patientId })}`,
  );
  const { reload } = list;
  useEffect(() => {
    if (reloadKey) reload();
  }, [reloadKey, reload]);
  const field = useId();
  // Il giorno di oggi resta fuori dall'indirizzo: «Ricette» dal menu è sempre oggi, per tutti.
  const go = (next: { il?: string; paziente?: string | null }) => {
    const il = next.il ?? day;
    const paziente = next.paziente === undefined ? patientId : next.paziente;
    const p = new URLSearchParams();
    if (il !== today) p.set('il', il);
    if (paziente) p.set('paziente', paziente);
    void setParams(p, { replace: true, preventScrollReset: true });
  };
  const data = list.data;
  // Una risposta senza i dati attesi non fa cadere la pagina: la sezione dice che non c'è niente.
  const groups = Array.isArray(data?.pazienti) ? data.pazienti : [];
  const only = data?.paziente;
  return (
    <>
      <div className="filtri-giorno" role="group" aria-label="Giorno delle ricette">
        <div className="campo campo-stretto">
          <label htmlFor={field}>Giorno</label>
          <input
            id={field}
            type="date"
            value={day}
            max={today}
            onChange={(e) => {
              if (VALID_DAY.test(e.target.value)) go({ il: e.target.value });
            }}
          />
        </div>
        <button type="button" className="pulsante" onClick={() => go({ il: shiftDay(day, -1) })}>
          Giorno prima
        </button>
        {day < today && (
          <>
            <button type="button" className="pulsante" onClick={() => go({ il: shiftDay(day, 1) })}>
              Giorno dopo
            </button>
            <button type="button" className="pulsante" onClick={() => go({ il: today })}>
              Oggi
            </button>
          </>
        )}
      </div>
      {patientId && (
        <p className="filtro-paziente">
          Solo <strong>{only ? `${only.nome} ${only.cognome}` : 'il paziente scelto'}</strong>
          {' · '}
          <button type="button" className="pulsante" onClick={() => go({ paziente: null })}>
            Tutti i pazienti
          </button>
        </p>
      )}
      {list.loading && !data ? (
        <Loading what="farmaci del giorno" />
      ) : !data ? (
        <ErrorMessage error={list.error} />
      ) : (
        <>
          <p aria-live="polite">
            <strong>{longDate(data.il ?? day)}</strong>: {dayTotals(totalsOf(groups))}.
          </p>
          {groups.length > 0 && (
            <ul className="elenco-del-giorno">
              {groups.map((g) => (
                <li key={g.paziente.id} className="riquadro">
                  <h3>
                    <Link to={`/pazienti/${g.paziente.id}`}>
                      {g.paziente.nome} {g.paziente.cognome}
                    </Link>
                  </h3>
                  <ul>
                    {g.ricette.map((r) => (
                      <li key={r.id} className="ricetta-del-giorno">
                        <p>
                          {r.stato === 'altro_programma' ? (
                            <strong>
                              Con un altro programma{r.programma ? ` (${r.programma})` : ''}
                            </strong>
                          ) : (
                            <>
                              <strong>{PRESCRIPTION_KIND[r.tipo ?? ''] ?? r.tipo}</strong>
                              {' · '}
                              {r.stato === 'sent' ? 'inviata' : 'stampata su carta'}
                              {r.ora && <> alle {time(r.ora)}</>}
                            </>
                          )}
                          {r.nre && (
                            <>
                              {' · NRE '}
                              <span className="codice">{r.nre}</span>
                            </>
                          )}
                          {r.medico && <span className="tenue"> · {r.medico}</span>}
                        </p>
                        <ul className="elenco-semplice">
                          {r.farmaci.map((f, i) => (
                            <li key={i}>
                              {f.farmaco} ×{' '}
                              {f.confezioni ?? <span className="tenue">quantità non indicata</span>}
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
