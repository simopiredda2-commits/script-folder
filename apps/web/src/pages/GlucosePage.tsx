import {
  checkGlucoseDiary,
  GLUCOSE_DAY_FORMATS,
  GLUCOSE_DEVICE_MAX,
  GLUCOSE_GRID_MOMENTS,
  GLUCOSE_MAX_READINGS,
  GLUCOSE_MOMENT_LABELS,
  GLUCOSE_MOMENTS,
  GLUCOSE_SOURCE_LABELS,
  GLUCOSE_SOURCES,
  GLUCOSE_UNITS,
  glucoseFromTable,
  glucoseTableWidth,
  guessGlucoseColumns,
  guessGlucoseDayFormat,
  type GlucoseDayFormat,
  type GlucoseMoment,
  type GlucoseReading,
  type GlucoseSource,
  type GlucoseUnit,
} from '@mmg/domain/glucose';
import { Fragment, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { TrendChart } from '../components/TrendChart';
import { api, ApiError } from '../lib/api';
import {
  comma,
  glucoseOf,
  useCatalog,
  type EntryList,
  type GlucoseDiaryDetail,
} from '../lib/clinical';
import { date, studioToday } from '../lib/format';
import { useApi } from '../lib/useApi';
import { EntryItem } from './ClinicalEntriesPage';
import { monthsBefore } from './MeasurementsPage';
import { PatientBanner, type Patient, type Summary } from './RecordPage';

type Reading = GlucoseDiaryDetail['valori'][number];

const DAY_MS = 86_400_000;
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => isoOf(utc(d) + n * DAY_MS);
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Al più 31 giorni nella griglia: un mese di diario per volta, non un limite clinico (D424). */
const GRID_MAX_DAYS = 31;

/** I periodi dei valori registrati, contati all'indietro dall'ultimo valore. */
interface Period {
  key: string;
  label: string;
  from: (last: string) => string;
}
const PERIODS: Period[] = [
  { key: '2s', label: 'Ultime 2 settimane', from: (last) => addDays(last, -13) },
  { key: '1m', label: 'Ultimo mese', from: (last) => monthsBefore(last, 1) },
  { key: '3m', label: 'Ultimi 3 mesi', from: (last) => monthsBefore(last, 3) },
  { key: 'tutti', label: 'Tutti i valori', from: () => '' },
];

/** La lettera della colonna, come nel foglio di calcolo: A, B, …, Z, AA. */
const letter = (i: number): string =>
  (i >= 26 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

/** Un foglio del file del glucometro, come lo legge il servizio (D424). */
interface FileSheet {
  nome: string;
  righe: string[][];
  /** Il numero di ogni riga nel file. */
  numeri: number[];
}

/**
 * Le glicemie del paziente (D385, D424): i valori del suo glucometro, dal diario, letti sul
 * glucometro o dal file che il programma del glucometro esporta. La pagina li mostra come sono:
 * nessun colore per valore, nessuna soglia, nessuna media (regola 3).
 */
export function GlucosePage() {
  const { id } = useParams<{ id: string }>();
  const record = useApi<{ paziente: Patient; riepilogo: Summary | null }>(`/api/pazienti/${id}`);
  const catalog = useCatalog();
  const list = useApi<EntryList>(`/api/pazienti/${id}/voci?tipo=glicemie&annullate=si`);
  if (record.loading && !record.data) return <Loading what="dati della cartella" />;
  if (!record.data) return <ErrorMessage error={record.error} />;
  const p = record.data.paziente;
  const entries = list.data?.voci ?? [];
  const readings = entries
    .filter((e) => e.stato === 'attiva')
    .flatMap((e) => glucoseOf(e)?.valori ?? []);
  const refresh = () => {
    list.reload();
    record.reload();
  };

  return (
    <>
      <PageHeader
        title="Glicemie del paziente"
        trail={
          <>
            <Link to={`/pazienti/${id}`}>
              {p.firstName} {p.lastName}
            </Link>{' '}
            <span aria-hidden="true">/</span> <span>Glicemie del paziente</span>
          </>
        }
        actions={
          <Link className="pulsante" to={`/pazienti/${id}/parametri`}>
            <Icon name="esami" /> <span>Parametri</span>
          </Link>
        }
      />
      <PatientBanner patient={p} summary={record.data.riepilogo} />
      <p className="aiuto">
        I valori che il paziente ha misurato con il suo glucometro: dal suo diario, letti sul
        glucometro o dal file che esporta il programma del glucometro. Il programma li mostra come
        sono, senza giudizi e senza medie.
      </p>
      {list.loading && !list.data && <Loading what="glicemie" />}
      {list.error?.status === 403 ? (
        <p className="tenue">Le glicemie non sono visibili con il tuo ruolo.</p>
      ) : (
        <ErrorMessage error={list.error} />
      )}
      {readings.length > 0 && <Readings readings={readings} />}
      {list.data?.puoScrivere && <GlucoseForm patientId={id!} onSaved={refresh} />}
      {list.data && (
        <section className="riquadro" aria-labelledby="titolo-gruppi-glicemie">
          <h2 id="titolo-gruppi-glicemie">Gruppi registrati</h2>
          {entries.length === 0 ? (
            <p className="tenue">Nessuna glicemia registrata.</p>
          ) : (
            <ul className="voci">
              {entries.map((e) => (
                <EntryItem
                  key={e.id}
                  entry={e}
                  patientId={id!}
                  catalog={catalog.data}
                  canWrite={list.data!.puoScrivere}
                  onChanged={refresh}
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

/** Ordine dei valori: giorno, ora, momento della giornata. */
const byTime = (a: Reading, b: Reading) =>
  a.giorno.localeCompare(b.giorno) ||
  (a.ora ?? '').localeCompare(b.ora ?? '') ||
  GLUCOSE_MOMENTS.indexOf(a.momento) - GLUCOSE_MOMENTS.indexOf(b.momento);

/** I valori registrati: il grafico per unità e la tabella dei giorni per momento. */
function Readings({ readings }: { readings: Reading[] }) {
  const [moment, setMoment] = useState<GlucoseMoment | ''>('');
  const [period, setPeriod] = useState(PERIODS[0]!.key);
  const last = readings.reduce((m, r) => (r.giorno > m ? r.giorno : m), '');
  const from = (PERIODS.find((x) => x.key === period) ?? PERIODS[0]!).from(last);
  const shown = readings
    .filter((r) => (!from || r.giorno >= from) && (!moment || r.momento === moment))
    .sort(byTime);
  const units = GLUCOSE_UNITS.filter((u) => shown.some((r) => r.unita === u));
  const present = GLUCOSE_MOMENTS.filter((m) => readings.some((r) => r.momento === m));
  const columns = GLUCOSE_MOMENTS.filter((m) => shown.some((r) => r.momento === m));
  const cells = new Map<string, Reading[]>();
  for (const r of shown) {
    const k = `${r.giorno}|${r.momento}`;
    cells.set(k, [...(cells.get(k) ?? []), r]);
  }
  const days = [...new Set(shown.map((r) => r.giorno))].reverse();
  const prefix = 'glicemie-valori';

  return (
    <section className="riquadro" aria-labelledby={`${prefix}-titolo`}>
      <h2 id={`${prefix}-titolo`}>Valori registrati</h2>
      <div className="campi-in-riga">
        <div className="campo">
          <label htmlFor={`${prefix}-momento`}>Momento della giornata</label>
          <select
            id={`${prefix}-momento`}
            value={moment}
            onChange={(e) => setMoment(e.target.value as GlucoseMoment | '')}
          >
            <option value="">Tutti i momenti</option>
            {present.map((m) => (
              <option key={m} value={m}>
                {GLUCOSE_MOMENT_LABELS[m]}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor={`${prefix}-periodo`}>Periodo</label>
          <select
            id={`${prefix}-periodo`}
            value={period}
            aria-describedby={`${prefix}-periodo-aiuto`}
            onChange={(e) => setPeriod(e.target.value)}
          >
            {PERIODS.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </select>
          <p className="aiuto" id={`${prefix}-periodo-aiuto`}>
            Contato all’indietro dall’ultimo valore registrato, del {date(last)}.
          </p>
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="tenue">Nessun valore nel periodo e nel momento scelti.</p>
      ) : (
        <>
          {units.map((u) => {
            const points = shown
              .filter((r) => r.unita === u)
              .map((r) => ({ data: r.giorno, valore: Number(r.valore) }));
            return (
              <TrendChart
                key={u}
                title={
                  moment ? `Glicemie: ${GLUCOSE_MOMENT_LABELS[moment].toLowerCase()}` : 'Glicemie'
                }
                unit={u}
                lines={new Set(points.map((x) => x.data)).size === points.length}
                series={[{ name: 'Glicemia', tone: 'serie-1', marker: 'cerchio', points }]}
              />
            );
          })}
          <div className="tabella-scorrevole">
            <table className="tabella">
              <caption>
                Valori dal giorno più recente{units.length === 1 ? `, in ${units[0]}` : ''}; l’ora
                quando c’è
              </caption>
              <thead>
                <tr>
                  <th scope="col">Giorno</th>
                  {columns.map((m) => (
                    <th key={m} scope="col">
                      {GLUCOSE_MOMENT_LABELS[m]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d}>
                    <th scope="row">{date(d)}</th>
                    {columns.map((m) => (
                      <td key={m}>
                        {(cells.get(`${d}|${m}`) ?? []).map((r, i) => (
                          <Fragment key={i}>
                            {i > 0 && <br />}
                            {r.ora && <span className="tenue">{r.ora} </span>}
                            {comma(r.valore)}
                            {units.length > 1 ? ` ${r.unita}` : ''}
                          </Fragment>
                        ))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/** Il file scelto, in base64 per il servizio, che lo legge e ricontrolla tipo e dimensione. */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : '';
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new ApiError(0, `«${file.name}» non si legge`));
    reader.readAsDataURL(file);
  });
}

/** Le glicemie nuove: dal diario o dal glucometro nella griglia, o dal file del glucometro. */
function GlucoseForm({ patientId, onSaved }: { patientId: string; onSaved: () => void }) {
  const today = studioToday();
  const prefix = 'glicemie-nuove';
  const [source, setSource] = useState<GlucoseSource | ''>('');
  const [device, setDevice] = useState('');
  const [unit, setUnit] = useState<GlucoseUnit>('mg/dL');
  const [day, setDay] = useState(today);
  const [first, setFirst] = useState(addDays(today, -6));
  const [count, setCount] = useState('7');
  const [cells, setCells] = useState<Record<string, string>>({});
  const [file, setFile] = useState<{ name: string; sheets: FileSheet[]; notes: string[] } | null>(
    null,
  );
  const [fileBusy, setFileBusy] = useState(false);
  const [sheet, setSheet] = useState(0);
  const [dayColumn, setDayColumn] = useState(0);
  const [timeColumn, setTimeColumn] = useState<number | 'giorno' | null>(null);
  const [valueColumn, setValueColumn] = useState(0);
  const [dayFormat, setDayFormat] = useState<GlucoseDayFormat>(GLUCOSE_DAY_FORMATS[0]);
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState<number | null>(null);

  const n = Math.min(GRID_MAX_DAYS, Math.max(1, Math.trunc(Number(count)) || 1));
  const gridDays = ISO_DAY.test(first)
    ? Array.from({ length: n }, (_, i) => addDays(first, i))
    : [];
  const rows = file?.sheets[sheet]?.righe ?? [];
  const width = glucoseTableWidth(rows);
  const result = useMemo(
    () =>
      file && rows.length
        ? glucoseFromTable(
            rows,
            {
              dayColumn,
              timeColumn,
              valueColumn,
              dayFormat,
              unit,
              from: fromDay || null,
              to: toDay || null,
            },
            file.sheets[sheet]?.numeri,
          )
        : null,
    [file, rows, sheet, dayColumn, timeColumn, valueColumn, dayFormat, unit, fromDay, toDay],
  );
  const readings: GlucoseReading[] =
    source === 'file'
      ? (result?.readings ?? [])
      : gridDays.flatMap((d) =>
          GLUCOSE_GRID_MOMENTS.flatMap((m) => {
            const value = (cells[`${d}|${m}`] ?? '').trim();
            return value ? [{ on: d, at: null, moment: m, value, unit }] : [];
          }),
        );
  const issues = readings.length ? checkGlucoseDiary({ on: day, readings }) : [];

  /** Il foglio scelto, con le colonne e il formato del giorno proposti. */
  function chooseSheet(sheets: FileSheet[], i: number) {
    const r = sheets[i]?.righe ?? [];
    const guess = guessGlucoseColumns(r);
    const dayCol = guess.day ?? 0;
    setSheet(i);
    setDayColumn(dayCol);
    setTimeColumn(guess.time);
    setValueColumn(guess.value ?? Math.min(1, Math.max(0, glucoseTableWidth(r) - 1)));
    setDayFormat(guessGlucoseDayFormat(r, dayCol));
  }

  async function chooseFile(e: ChangeEvent<HTMLInputElement>) {
    const chosen = e.target.files?.[0];
    if (!chosen) return;
    setFileBusy(true);
    setError(null);
    setFile(null);
    setSaved(null);
    try {
      const read = await api<{ fogli: FileSheet[]; note: string[] }>(
        `/api/pazienti/${patientId}/glicemie/file`,
        {
          method: 'POST',
          body: { nome: chosen.name.slice(0, 200), contenuto: await readBase64(chosen) },
        },
      );
      setFile({ name: chosen.name, sheets: read.fogli, notes: read.note });
      chooseSheet(read.fogli, 0);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setFileBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      await api<{ id: string }>(`/api/pazienti/${patientId}/voci`, {
        method: 'POST',
        body: {
          tipo: 'glicemie',
          data: day,
          fonte: source,
          ...(device.trim() ? { glucometro: device.trim() } : {}),
          valori: readings.map((r) => ({
            giorno: r.on,
            ora: r.at,
            momento: r.moment,
            valore: r.value,
            unita: r.unit,
          })),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      setSaved(readings.length);
      setCells({});
      setFile(null);
      setFromDay('');
      setToDay('');
      setNote('');
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  const columnOptions = Array.from({ length: width }, (_, i) => (
    <option key={i} value={i}>
      {letter(i)}
      {rows[0]?.[i] ? `: ${rows[0][i].slice(0, 40)}` : ''}
    </option>
  ));

  return (
    <form
      className="riquadro"
      aria-labelledby={`${prefix}-titolo`}
      onSubmit={(e) => void submit(e)}
    >
      <h2 id={`${prefix}-titolo`}>Nuove glicemie del paziente</h2>
      <fieldset disabled={busy}>
        <legend className="visivamente-nascosto">Glicemie da registrare</legend>
        <fieldset className="campo">
          <legend>Da dove vengono</legend>
          {GLUCOSE_SOURCES.map((s) => (
            <div key={s} className="casella">
              <input
                type="radio"
                id={`${prefix}-fonte-${s}`}
                name={`${prefix}-fonte`}
                required
                checked={source === s}
                onChange={() => setSource(s)}
              />
              <label htmlFor={`${prefix}-fonte-${s}`}>{GLUCOSE_SOURCE_LABELS[s]}</label>
            </div>
          ))}
        </fieldset>
        <div className="campi-in-riga">
          <div className="campo campo-stretto">
            <label htmlFor={`${prefix}-data`}>Data</label>
            <input
              id={`${prefix}-data`}
              type="date"
              required
              max={today}
              value={day}
              aria-describedby={`${prefix}-data-aiuto`}
              onChange={(e) => setDay(e.target.value)}
            />
          </div>
          <fieldset className="campo">
            <legend>Unità</legend>
            {GLUCOSE_UNITS.map((u) => (
              <div key={u} className="casella">
                <input
                  type="radio"
                  id={`${prefix}-unita-${u.replace('/', '-')}`}
                  name={`${prefix}-unita`}
                  checked={unit === u}
                  onChange={() => setUnit(u)}
                />
                <label htmlFor={`${prefix}-unita-${u.replace('/', '-')}`}>{u}</label>
              </div>
            ))}
          </fieldset>
        </div>
        <p className="aiuto" id={`${prefix}-data-aiuto`}>
          Il giorno in cui registri i valori: sono di quel giorno o dei giorni prima, al più{' '}
          {GLUCOSE_MAX_READINGS} per volta.
        </p>
        <div className="campo">
          <label htmlFor={`${prefix}-glucometro`}>Glucometro (facoltativo)</label>
          <input
            id={`${prefix}-glucometro`}
            autoComplete="off"
            maxLength={GLUCOSE_DEVICE_MAX}
            value={device}
            onChange={(e) => setDevice(e.target.value)}
          />
        </div>
        {source === 'file' ? (
          <div className="campo">
            <label htmlFor={`${prefix}-file`}>File da leggere</label>
            <input
              id={`${prefix}-file`}
              type="file"
              accept=".csv,.txt,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              aria-describedby={`${prefix}-file-aiuto`}
              disabled={fileBusy}
              onChange={(e) => void chooseFile(e)}
            />
            <p className="aiuto" id={`${prefix}-file-aiuto`}>
              Il file in CSV o in XLSX che esporta il programma del glucometro. Il programma legge
              il giorno, l’ora e il valore dalle colonne che scegli; il momento della giornata non
              si ricava dall’ora e resta «{GLUCOSE_MOMENT_LABELS.non_indicato}».
            </p>
            {fileBusy && <Loading what="file del glucometro" />}
          </div>
        ) : (
          <GlucoseGrid
            prefix={prefix}
            days={gridDays}
            first={first}
            count={count}
            day={day}
            cells={cells}
            onFirst={setFirst}
            onCount={setCount}
            onCell={(k, v) => setCells((c) => ({ ...c, [k]: v }))}
          />
        )}
        {source === 'file' && file && (
          <fieldset className="campo">
            <legend>
              File <strong>{file.name}</strong>
            </legend>
            {file.notes.map((x) => (
              <p key={x} className="aiuto">
                {x}
              </p>
            ))}
            {file.sheets.length > 1 && (
              <div className="campo">
                <label htmlFor={`${prefix}-foglio`}>Foglio</label>
                <select
                  id={`${prefix}-foglio`}
                  value={sheet}
                  onChange={(e) => chooseSheet(file.sheets, Number(e.target.value))}
                >
                  {file.sheets.map((s, i) => (
                    <option key={i} value={i}>
                      {s.nome}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="campi-in-riga">
              <div className="campo">
                <label htmlFor={`${prefix}-col-giorno`}>Colonna del giorno</label>
                <select
                  id={`${prefix}-col-giorno`}
                  value={dayColumn}
                  onChange={(e) => {
                    setDayColumn(Number(e.target.value));
                    setDayFormat(guessGlucoseDayFormat(rows, Number(e.target.value)));
                  }}
                >
                  {columnOptions}
                </select>
              </div>
              <div className="campo">
                <label htmlFor={`${prefix}-formato`}>Il giorno è scritto</label>
                <select
                  id={`${prefix}-formato`}
                  value={dayFormat}
                  onChange={(e) => setDayFormat(e.target.value as GlucoseDayFormat)}
                >
                  {GLUCOSE_DAY_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo">
                <label htmlFor={`${prefix}-col-ora`}>Ora</label>
                <select
                  id={`${prefix}-col-ora`}
                  value={timeColumn === null ? '' : String(timeColumn)}
                  onChange={(e) =>
                    setTimeColumn(
                      e.target.value === ''
                        ? null
                        : e.target.value === 'giorno'
                          ? 'giorno'
                          : Number(e.target.value),
                    )
                  }
                >
                  <option value="">Nel file non c’è</option>
                  <option value="giorno">Nella colonna del giorno</option>
                  {columnOptions}
                </select>
              </div>
              <div className="campo">
                <label htmlFor={`${prefix}-col-valore`}>Colonna del valore</label>
                <select
                  id={`${prefix}-col-valore`}
                  value={valueColumn}
                  onChange={(e) => setValueColumn(Number(e.target.value))}
                >
                  {columnOptions}
                </select>
              </div>
            </div>
            <fieldset className="campo">
              <legend>Solo i valori del periodo (facoltativo)</legend>
              <div className="campi-in-riga">
                <div className="campo campo-stretto">
                  <label htmlFor={`${prefix}-dal`}>Dal</label>
                  <input
                    id={`${prefix}-dal`}
                    type="date"
                    max={toDay || day || undefined}
                    value={fromDay}
                    onChange={(e) => setFromDay(e.target.value)}
                  />
                </div>
                <div className="campo campo-stretto">
                  <label htmlFor={`${prefix}-al`}>Al</label>
                  <input
                    id={`${prefix}-al`}
                    type="date"
                    min={fromDay || undefined}
                    max={day || undefined}
                    value={toDay}
                    onChange={(e) => setToDay(e.target.value)}
                  />
                </div>
              </div>
            </fieldset>
            {result && (
              <>
                <p role="status">
                  Valori letti: <strong>{result.readings.length}</strong>
                  {result.outside ? ` · fuori dal periodo: ${result.outside}` : ''}
                  {result.repeated ? ` · righe ripetute: ${result.repeated}` : ''}
                  {result.skipped ? ` · righe saltate: ${result.skipped}` : ''}
                </p>
                {result.firstProblem && (
                  <p className="aiuto">
                    Prima riga saltata che sembrava un valore: riga {result.firstProblem.row},{' '}
                    {result.firstProblem.reason}.
                  </p>
                )}
                {result.readings.length > 0 && (
                  <div className="tabella-scorrevole">
                    <table className="tabella">
                      <caption>I primi valori letti, per controllare le colonne</caption>
                      <thead>
                        <tr>
                          <th scope="col">Giorno</th>
                          <th scope="col">Ora</th>
                          <th scope="col">Valore ({unit})</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.readings.slice(0, 10).map((r, i) => (
                          <tr key={i}>
                            <th scope="row">{date(r.on)}</th>
                            <td>{r.at ?? ''}</td>
                            <td>{comma(r.value)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </fieldset>
        )}
        <div className="campo">
          <label htmlFor={`${prefix}-note`}>Note (facoltative)</label>
          <textarea
            id={`${prefix}-note`}
            rows={2}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        {issues.length > 0 && (
          <Notice kind="avviso">
            <ul>
              {issues.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </Notice>
        )}
        <div className="azioni">
          <button
            type="submit"
            className="pulsante pulsante-primario"
            disabled={!readings.length || issues.length > 0}
          >
            <Icon name="fatto" />{' '}
            <span>
              Registra {readings.length === 1 ? 'il valore' : `i ${readings.length} valori`}
            </span>
          </button>
        </div>
      </fieldset>
      <ErrorMessage error={error} />
      {saved !== null && (
        <Notice kind="fatto">
          <p>{saved === 1 ? 'Glicemia registrata.' : `${saved} glicemie registrate.`}</p>
        </Notice>
      )}
    </form>
  );
}

/** La griglia del diario: un giorno per riga, un momento della giornata per colonna. */
function GlucoseGrid({
  prefix,
  days,
  first,
  count,
  day,
  cells,
  onFirst,
  onCount,
  onCell,
}: {
  prefix: string;
  days: string[];
  first: string;
  count: string;
  day: string;
  cells: Record<string, string>;
  onFirst: (v: string) => void;
  onCount: (v: string) => void;
  onCell: (key: string, value: string) => void;
}) {
  return (
    <>
      <div className="campi-in-riga">
        <div className="campo campo-stretto">
          <label htmlFor={`${prefix}-primo`}>Dal giorno</label>
          <input
            id={`${prefix}-primo`}
            type="date"
            required
            max={day || undefined}
            value={first}
            onChange={(e) => onFirst(e.target.value)}
          />
        </div>
        <div className="campo campo-stretto">
          <label htmlFor={`${prefix}-giorni`}>Giorni</label>
          <input
            id={`${prefix}-giorni`}
            type="number"
            min={1}
            max={GRID_MAX_DAYS}
            required
            value={count}
            onChange={(e) => onCount(e.target.value)}
          />
        </div>
      </div>
      {days.length > 0 && (
        <div className="tabella-scorrevole">
          <table className="tabella tabella-glicemie">
            <caption>
              Valori del diario: si scrivono solo quelli misurati, le caselle vuote non si
              registrano
            </caption>
            <thead>
              <tr>
                <th scope="col">Giorno</th>
                {GLUCOSE_GRID_MOMENTS.map((m) => (
                  <th key={m} scope="col">
                    {GLUCOSE_MOMENT_LABELS[m]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d}>
                  <th scope="row">{date(d)}</th>
                  {GLUCOSE_GRID_MOMENTS.map((m) => (
                    <td key={m}>
                      <input
                        aria-label={`${date(d)}, ${GLUCOSE_MOMENT_LABELS[m].toLowerCase()}`}
                        inputMode="decimal"
                        autoComplete="off"
                        maxLength={6}
                        value={cells[`${d}|${m}`] ?? ''}
                        onChange={(e) => onCell(`${d}|${m}`, e.target.value)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
