import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { ProblemChoice } from '../components/ProblemChoice';
import { MEASURE_RANGE_IDS, MeasureExpectedRanges } from '../components/ExpectedRange';
import { GuidelineCardBox } from '../components/GuidelineCard';
import { SourceTableBox } from '../components/SourceTable';
import { TrendChart, type TrendSeries } from '../components/TrendChart';
import { api, ApiError } from '../lib/api';
import {
  limitsText,
  useCatalog,
  type EntryList,
  type MeasureSetting,
  type Series,
} from '../lib/clinical';
import { date, studioToday } from '../lib/format';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import { PatientBanner, type Patient, type Summary } from './RecordPage';

const SYSTOLIC = 'Pressione sistolica';
const DIASTOLIC = 'Pressione diastolica';

interface Group {
  key: string;
  title: string;
  unit: string;
  series: TrendSeries[];
  /** Le serie del servizio, per la tabella. */
  raw: Series[];
}

/** La pressione in un solo grafico (stessa unità, due serie); gli altri parametri uno ciascuno. */
function groups(series: Series[]): Group[] {
  const toTrend = (s: Series, name: string, i: 0 | 1): TrendSeries => ({
    name,
    tone: i === 0 ? 'serie-1' : 'serie-2',
    marker: i === 0 ? 'cerchio' : 'quadrato',
    points: s.valori.map((v) => ({ data: v.data, valore: Number(v.valore) })),
  });
  const out: Group[] = [];
  const sys = series.find((s) => s.parametro === SYSTOLIC && s.unita === 'mmHg');
  const dia = series.find((s) => s.parametro === DIASTOLIC && s.unita === 'mmHg');
  if (sys || dia) {
    const raw = [sys, dia].filter((s): s is Series => !!s);
    out.push({
      key: 'pressione',
      title: 'Pressione arteriosa',
      unit: 'mmHg',
      series: [
        ...(sys ? [toTrend(sys, 'Sistolica', 0)] : []),
        ...(dia ? [toTrend(dia, 'Diastolica', sys ? 1 : 0)] : []),
      ],
      raw,
    });
  }
  // Lo stesso parametro in unità diverse (grammi e chili, D312): un grafico per unità, e il titolo
  // dice quale.
  const repeated = (p: string) => series.filter((s) => s.parametro === p).length > 1;
  for (const s of series) {
    if (s === sys || s === dia) continue;
    const title = repeated(s.parametro) ? `${s.parametro} (${s.unita})` : s.parametro;
    out.push({
      key: `${s.parametro}\u0000${s.unita}`,
      title,
      unit: s.unita,
      series: [toTrend(s, s.parametro, 0)],
      raw: [s],
    });
  }
  return out;
}

/** I periodi del grafico (D312): dal più ampio al più stretto. */
const PERIODS = [
  { key: 'tutto', label: 'Tutto', months: null },
  { key: '5a', label: 'Ultimi 5 anni', months: 60 },
  { key: '2a', label: 'Ultimi 2 anni', months: 24 },
  { key: '1a', label: 'Ultimo anno', months: 12 },
  { key: '6m', label: 'Ultimi 6 mesi', months: 6 },
  { key: '3m', label: 'Ultimi 3 mesi', months: 3 },
] as const;
type PeriodKey = (typeof PERIODS)[number]['key'];

/** Lo stesso giorno di n mesi prima (l'ultimo del mese, se quel giorno non c'è). */
export function monthsBefore(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) - n;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(Math.min(d, last))}`;
}

/** Il gruppo con i soli valori dal giorno dato in poi; null se nel periodo non ne resta nessuno. */
function fromDay(g: Group, from: string | null): Group | null {
  if (!from) return g;
  const raw = g.raw
    .map((s) => ({ ...s, valori: s.valori.filter((v) => v.data >= from) }))
    .filter((s) => s.valori.length > 0);
  if (!raw.length) return null;
  const series = g.series
    .map((t) => ({ ...t, points: t.points.filter((p) => p.data >= from) }))
    .filter((t) => t.points.length > 0);
  return { ...g, raw, series };
}

const decimal = (v: string) => v.replace('.', ',');

/**
 * Parametri e misure (tappa 9): pressione, frequenza cardiaca e respiratoria, peso, altezza, BMI,
 * glicemia, saturazione, scritti insieme per la stessa visita; andamento nel tempo in grafico e in
 * tabella, con la scelta del periodo e dei parametri (D312). Unità e limiti contro l'errore di
 * battitura li sceglie lo studio. Nessun giudizio sui valori e nessun calcolo (regola 3, R12): il BMI
 * si scrive come misurato.
 */
export function MeasurementsPage() {
  const { id } = useParams<{ id: string }>();
  const record = useApi<{ paziente: Patient; riepilogo: Summary | null }>(`/api/pazienti/${id}`);
  // Unità e limiti dei parametri scelti dallo studio (D312).
  const settings = useApi<{ parametri: MeasureSetting[] }>('/api/studio/parametri');
  const data = useApi<{ parametri: Series[]; puoScrivere: boolean }>(
    `/api/pazienti/${id}/parametri`,
  );
  // Periodo e parametri da mostrare: ricordati nella scheda del browser, per tutti i pazienti.
  const [period, setPeriod] = usePersistentState<PeriodKey>('grafici-parametri-periodo', 'tutto');
  const [hidden, setHidden] = usePersistentState<string[]>('grafici-parametri-nascosti', []);
  if (record.loading && !record.data) return <Loading what="dati della cartella" />;
  if (!record.data) return <ErrorMessage error={record.error} />;
  const p = record.data.paziente;
  const all = groups(data.data?.parametri ?? []);
  const months = PERIODS.find((x) => x.key === period)?.months ?? null;
  const from = months === null ? null : monthsBefore(studioToday(), months);
  const charts = all
    .filter((g) => !hidden.includes(g.key))
    .map((g) => fromDay(g, from))
    .filter((g): g is Group => g !== null);

  return (
    <>
      <PageHeader
        title="Parametri"
        trail={
          <>
            <Link to={`/pazienti/${id}`}>
              {p.firstName} {p.lastName}
            </Link>{' '}
            <span aria-hidden="true">/</span> <span>Parametri</span>
          </>
        }
        actions={
          <Link className="pulsante" to={`/pazienti/${id}/voci`}>
            <Icon name="storico" /> <span>Voci cliniche</span>
          </Link>
        }
      />
      <PatientBanner patient={p} summary={record.data.riepilogo} />
      {data.data?.puoScrivere && settings.data && (
        <MeasurementsForm
          patientId={id!}
          settings={settings.data.parametri}
          onSaved={() => {
            data.reload();
            record.reload();
          }}
        />
      )}
      <ErrorMessage error={settings.error} />
      {/* Chi non scrive i parametri le legge qui, aperte a richiesta; chi li scrive le ha sotto i
          campi (D470). Le classi del BMI (D383) e della pressione dell'ESH (D445), uguali per tutti. */}
      {data.data && !data.data.puoScrivere && (
        <>
          <SourceTableBox chiave="bmi-oms" />
          <GuidelineCardBox chiave="pressione-esh-2023" />
        </>
      )}
      <section className="riquadro" aria-labelledby="titolo-andamento">
        <h2 id="titolo-andamento">Andamento nel tempo</h2>
        {data.loading && !data.data && <Loading what="parametri" />}
        {data.error?.status === 403 ? (
          <p className="tenue">Parametri: non visibili con il tuo ruolo.</p>
        ) : (
          <ErrorMessage error={data.error} />
        )}
        {data.data && all.length === 0 && <p className="tenue">Nessun parametro registrato.</p>}
        {all.length > 0 && (
          <div className="filtri-grafici">
            <div className="campo campo-periodo">
              <label htmlFor="grafici-periodo">Periodo</label>
              <select
                id="grafici-periodo"
                value={period}
                onChange={(e) => setPeriod(e.target.value as PeriodKey)}
              >
                {PERIODS.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
            </div>
            <fieldset>
              <legend>Parametri da mostrare</legend>
              {all.map((g, i) => (
                <div className="casella" key={g.key}>
                  <input
                    id={`grafico-parametro-${i}`}
                    type="checkbox"
                    checked={!hidden.includes(g.key)}
                    onChange={(e) =>
                      setHidden((h) =>
                        e.target.checked ? h.filter((k) => k !== g.key) : [...h, g.key],
                      )
                    }
                  />
                  <label htmlFor={`grafico-parametro-${i}`}>{g.title}</label>
                </div>
              ))}
            </fieldset>
          </div>
        )}
        {all.length > 0 && charts.length === 0 && (
          <p className="tenue">
            Nessun valore fra i parametri scelti
            {from ? ` dal ${date(from)}` : ''}.
          </p>
        )}
        <div className="griglia-grafici">
          {charts.map((g) => (
            <div key={g.key} className="grafico-con-tabella">
              <TrendChart title={g.title} unit={g.unit} series={g.series} />
              <ValuesTable group={g} />
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

/** La tabella con gli stessi valori del grafico: dal più recente. */
function ValuesTable({ group }: { group: Group }) {
  const dates = [...new Set(group.raw.flatMap((s) => s.valori.map((v) => v.data)))]
    .sort()
    .reverse();
  const names = group.series.map((s) => s.name);
  return (
    <div className="tabella-scorrevole">
      <table className="tabella">
        <caption>
          {group.title}: valori ({group.unit})
        </caption>
        <thead>
          <tr>
            <th scope="col">Data</th>
            {names.map((n) => (
              <th scope="col" key={n}>
                {group.raw.length > 1 ? n : 'Valore'}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dates.map((d) => (
            <tr key={d}>
              <th scope="row">{date(d)}</th>
              {group.raw.map((s) => (
                <td key={s.parametro} className="numero">
                  {s.valori
                    .filter((v) => v.data === d)
                    .map((v) => decimal(v.valore))
                    .join(' · ') || '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MeasurementsForm({
  patientId,
  settings,
  onSaved,
}: {
  patientId: string;
  /** I parametri con l'unità proposta e i limiti dello studio (D312). */
  settings: MeasureSetting[];
  onSaved: () => void;
}) {
  // I problemi del paziente, per collegare i parametri della visita (D315).
  const problems = useApi<EntryList>(`/api/pazienti/${patientId}/voci?tipo=problema&annullate=no`);
  const catalog = useCatalog();
  const today = studioToday();
  // Ricordati per paziente finché non si registrano, come la ricetta (D68, D129).
  const key = `bozza-parametri-${patientId}`;
  const [day, setDay, resetDay] = usePersistentState(`${key}-data`, today);
  const [values, setValues, resetValues] = usePersistentState<Record<string, string>>(key, {});
  const [units, setUnits, resetUnits] = usePersistentState<Record<string, string>>(
    `${key}-unita`,
    {},
  );
  const [reserved, setReserved, resetReserved] = usePersistentState(`${key}-riservati`, false);
  const [linked, setLinked, resetLinked] = usePersistentState<string[]>(`${key}-problemi`, []);
  const problemList = problems.data?.voci ?? [];
  const chosen = linked.filter((x) => problemList.some((p) => p.id === x));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<number | null>(null);
  // L'unità scelta per questa visita, se è ancora fra quelle del parametro; se no, quella proposta.
  const unitOf = (m: MeasureSetting) => {
    const u = units[m.chiave];
    return u && m.unitaPossibili.includes(u) ? u : m.unita;
  };
  const anyLimits = settings.some((m) => limitsText(m) !== null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const misure = settings
      .filter((m) => values[m.chiave]?.trim())
      .map((m) => ({ parametro: m.chiave, valore: values[m.chiave]!.trim(), unita: unitOf(m) }));
    if (misure.length === 0) {
      setError(new ApiError(400, 'Scrivi almeno un valore'));
      return;
    }
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await api(`/api/pazienti/${patientId}/parametri`, {
        method: 'POST',
        body: {
          data: day,
          misure,
          ...(reserved ? { riservata: true } : {}),
          ...(chosen.length ? { problemi: chosen } : {}),
        },
      });
      resetValues();
      resetUnits();
      resetReserved();
      resetLinked();
      resetDay();
      setDone(misure.length);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="riquadro"
      onSubmit={(e) => void submit(e)}
      aria-labelledby="titolo-nuovi-parametri"
    >
      <h2 id="titolo-nuovi-parametri">
        <Icon name="aggiungi" /> Nuovi parametri
      </h2>
      <fieldset disabled={busy}>
        <legend className="visivamente-nascosto">Parametri della stessa visita</legend>
        <div className="campi-in-riga">
          <div className="campo campo-stretto">
            <label htmlFor="parametri-data">Data</label>
            <input
              id="parametri-data"
              type="date"
              required
              max={today}
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          </div>
        </div>
        <div className="campi-in-riga">
          {settings.map((m) => {
            const unit = unitOf(m);
            const limits = limitsText(m);
            const more = m.unitaPossibili.length > 1;
            // I limiti dello studio e, sotto i campi, la tabella della fonte (D470).
            const range = MEASURE_RANGE_IDS[m.chiave as keyof typeof MEASURE_RANGE_IDS];
            const hint =
              [limits ? `parametro-${m.chiave}-limiti` : null, range ?? null]
                .filter(Boolean)
                .join(' ') || undefined;
            return (
              <div className={`campo ${more ? 'campo-con-unita' : 'campo-stretto'}`} key={m.chiave}>
                <label htmlFor={`parametro-${m.chiave}`}>
                  {m.nome} <span className="tenue">({unit})</span>
                </label>
                <div className={more ? 'valore-con-unita' : undefined}>
                  <input
                    id={`parametro-${m.chiave}`}
                    inputMode="decimal"
                    autoComplete="off"
                    aria-describedby={hint}
                    value={values[m.chiave] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [m.chiave]: e.target.value }))}
                  />
                  {more && (
                    <select
                      aria-label={`${m.nome}: unità`}
                      value={unit}
                      onChange={(e) => setUnits((u) => ({ ...u, [m.chiave]: e.target.value }))}
                    >
                      {m.unitaPossibili.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {limits && (
                  <p className="aiuto" id={hint}>
                    Limiti dello studio: {limits}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        <p className="aiuto">
          Scrivi solo i valori misurati, con la virgola o il punto. Il BMI si scrive come valore: il
          programma non lo calcola.
          {anyLimits &&
            ' Un valore fuori dai limiti dello studio non si registra: è un controllo contro gli errori di battitura, non un giudizio sul valore.'}
        </p>
        <MeasureExpectedRanges keys={settings.map((m) => m.chiave)} />
        {problemList.length > 0 && (
          <ProblemChoice
            idPrefix="parametri-problema"
            problems={problemList}
            catalog={catalog.data}
            value={chosen}
            onChange={setLinked}
          />
        )}
        <div className="casella">
          <input
            id="parametri-riservati"
            type="checkbox"
            checked={reserved}
            onChange={(e) => setReserved(e.target.checked)}
          />
          <label htmlFor="parametri-riservati">Riservati: li vede solo il medico</label>
        </div>
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario">
            <Icon name="fatto" /> <span>Registra</span>
          </button>
        </div>
      </fieldset>
      <ErrorMessage error={error} />
      {done !== null && (
        <Notice kind="fatto">
          {done === 1 ? 'Registrato 1 parametro.' : `Registrati ${done} parametri.`}
        </Notice>
      )}
    </form>
  );
}
