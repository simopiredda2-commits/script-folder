import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { TrendChart } from '../components/TrendChart';
import { api, ApiError } from '../lib/api';
import {
  anticoagulationOf,
  comma,
  nameOf,
  useCatalog,
  type AnticoagulationDetail,
  type Catalog,
  type Entry,
  type EntryList,
} from '../lib/clinical';
import { date, studioToday } from '../lib/format';
import { useApi } from '../lib/useApi';
import { EntryItem } from './ClinicalEntriesPage';
import { PatientBanner, type Patient, type Summary } from './RecordPage';

/** Da dove prendere i dati di un controllo nuovo, dal servizio (D422). */
interface Sources {
  /** Gli esami dell'INR del paziente, dal più recente. */
  esami: { id: string; data: string; esame: string; valore: string; unita: string | null }[];
  /** Le terapie del paziente, quelle in corso per prime. */
  terapie: { id: string; farmaco: string; inCorso: boolean }[];
  puoScrivere: boolean;
}

/** I giorni della settimana dal lunedì, come lo schema che il medico scrive. */
const WEEK = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
const DAY_MS = 86_400_000;
/** Al più 90 giorni di dosi: il limite della scheda, non un intervallo clinico (D422). */
const MAX_DAYS = 90;
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => isoOf(utc(d) + n * DAY_MS);
/** Il giorno della settimana, dal lunedì (0) alla domenica (6). */
const weekIndex = (d: string) => (new Date(utc(d)).getUTCDay() + 6) % 7;
/** I giorni dal controllo al giorno prima del prossimo; uno in più del limite, per dirlo. */
function daysBetween(from: string, next: string): string[] {
  if (Number.isNaN(utc(from)) || Number.isNaN(utc(next))) return [];
  const out: string[] = [];
  for (let t = utc(from); t < utc(next) && out.length <= MAX_DAYS; t += DAY_MS) out.push(isoOf(t));
  return out;
}

/**
 * Terapia anticoagulante orale (D385, D422): i controlli scritti dal medico, l'andamento dell'INR e
 * il controllo nuovo. Il programma non propone la dose (regola 3): non c'è una dose per difetto,
 * non somma, non dice se l'INR è dentro o fuori dall'intervallo, niente colori né avvisi. Gli aiuti
 * per scrivere partono solo dai pulsanti del medico.
 */
export function AnticoagulationPage() {
  const { id } = useParams<{ id: string }>();
  const record = useApi<{ paziente: Patient; riepilogo: Summary | null }>(`/api/pazienti/${id}`);
  const catalog = useCatalog();
  const list = useApi<EntryList>(`/api/pazienti/${id}/voci?tipo=tao&annullate=si`);
  const sources = useApi<Sources>(`/api/pazienti/${id}/tao`);
  if (record.loading && !record.data) return <Loading what="dati della cartella" />;
  if (!record.data) return <ErrorMessage error={record.error} />;
  const p = record.data.paziente;
  const entries = list.data?.voci ?? [];
  const controls = entries
    .filter((e) => e.stato === 'attiva')
    .flatMap((e) => {
      const c = anticoagulationOf(e);
      return c ? [{ e, c }] : [];
    });
  const last = controls[0] ?? null;
  const refresh = () => {
    list.reload();
    sources.reload();
    record.reload();
  };
  const sheet = (entryId: string) => `/api/pazienti/${id}/voci/${entryId}/scheda-tao`;

  return (
    <>
      <PageHeader
        title="Terapia anticoagulante (TAO)"
        trail={
          <>
            <Link to={`/pazienti/${id}`}>
              {p.firstName} {p.lastName}
            </Link>{' '}
            <span aria-hidden="true">/</span> <span>Terapia anticoagulante</span>
          </>
        }
        actions={
          <Link className="pulsante" to={`/pazienti/${id}/esami`}>
            <Icon name="esami" /> <span>Risultati degli esami</span>
          </Link>
        }
      />
      <PatientBanner patient={p} summary={record.data.riepilogo} />
      <p className="aiuto">
        Il programma non propone la dose: le dosi, l’intervallo e il prossimo controllo li scrivi
        tu. L’INR si prende da un referto fra gli esami del paziente o si scrive.
      </p>
      {list.loading && !list.data && <Loading what="controlli" />}
      {list.error?.status === 403 ? (
        <p className="tenue">I controlli della TAO non sono visibili con il tuo ruolo.</p>
      ) : (
        <ErrorMessage error={list.error} />
      )}
      {last && <LastControl entry={last.e} control={last.c} catalog={catalog.data} sheet={sheet} />}
      {controls.length > 1 && (
        <section className="riquadro" aria-labelledby="titolo-andamento-inr">
          <h2 id="titolo-andamento-inr">Andamento dell’INR</h2>
          <TrendChart
            title="INR"
            unit=""
            series={[
              {
                name: 'INR',
                tone: 'serie-1',
                marker: 'cerchio',
                // Dal più vecchio: l'ultimo punto, con l'etichetta, è il controllo più recente.
                points: [...controls]
                  .reverse()
                  .map(({ e, c }) => ({ data: e.data, valore: Number(c.inr) })),
              },
            ]}
          />
        </section>
      )}
      {sources.data?.puoScrivere && list.data && (
        <ControlForm
          patientId={id!}
          sources={sources.data}
          catalog={catalog.data}
          last={last?.c ?? null}
          sheet={sheet}
          onSaved={refresh}
        />
      )}
      <ErrorMessage error={sources.error?.status === 403 ? null : sources.error} />
      {list.data && (
        <section className="riquadro" aria-labelledby="titolo-controlli-tao">
          <h2 id="titolo-controlli-tao">Controlli registrati</h2>
          {entries.length === 0 ? (
            <p className="tenue">Nessun controllo registrato.</p>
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
                  extra={
                    e.stato === 'attiva' && (
                      <p className="collegamento-solo">
                        <a href={sheet(e.id)} target="_blank" rel="noreferrer">
                          Scheda per il paziente (PDF)
                        </a>
                      </p>
                    )
                  }
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

/** L'ultimo controllo: quello che il medico ha scritto, con le dosi giorno per giorno. */
function LastControl({
  entry,
  control: c,
  catalog,
  sheet,
}: {
  entry: Entry;
  control: AnticoagulationDetail;
  catalog: Catalog | null;
  sheet: (entryId: string) => string;
}) {
  const unit = nameOf(catalog?.unitaDoseTao, c.unitaDose);
  return (
    <section className="riquadro" aria-labelledby="titolo-ultimo-controllo">
      <h2 id="titolo-ultimo-controllo">Ultimo controllo, del {date(entry.data)}</h2>
      <dl className="dati-in-riga">
        <div>
          <dt>Farmaco</dt>
          <dd>{c.farmaco}</dd>
        </div>
        <div>
          <dt>INR</dt>
          <dd>
            {comma(c.inr)}{' '}
            <span className="tenue">({nameOf(catalog?.fontiInr, c.fonteInr).toLowerCase()})</span>
          </dd>
        </div>
        {c.intervalloDa && c.intervalloA && (
          <div>
            <dt>Intervallo terapeutico</dt>
            <dd>
              da {comma(c.intervalloDa)} a {comma(c.intervalloA)}
            </dd>
          </div>
        )}
        <div>
          <dt>Prossimo controllo</dt>
          <dd>{date(c.prossimoControllo)}</dd>
        </div>
      </dl>
      <div className="tabella-scorrevole">
        <table className="tabella">
          <caption>Dosi scritte dal medico{unit ? `, in ${unit}` : ''}</caption>
          <thead>
            <tr>
              <th scope="col">Giorno</th>
              <th scope="col">Dose</th>
            </tr>
          </thead>
          <tbody>
            {c.dosi.map((d) => (
              <tr key={d.giorno}>
                <th scope="row">
                  {WEEK[weekIndex(d.giorno)]} {date(d.giorno)}
                </th>
                <td>{d.dose}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {entry.note && <p>Indicazioni: {entry.note}</p>}
      <p>
        <a className="pulsante" href={sheet(entry.id)} target="_blank" rel="noreferrer">
          <Icon name="stampa" /> <span>Scheda per il paziente (PDF)</span>
        </a>
      </p>
    </section>
  );
}

/** Il controllo nuovo: tutto scritto dal medico; gli aiuti partono solo dai suoi pulsanti. */
function ControlForm({
  patientId,
  sources,
  catalog,
  last,
  sheet,
  onSaved,
}: {
  patientId: string;
  sources: Sources;
  catalog: Catalog | null;
  last: AnticoagulationDetail | null;
  sheet: (entryId: string) => string;
  onSaved: () => void;
}) {
  const today = studioToday();
  const [day, setDay] = useState(today);
  const [therapyId, setTherapyId] = useState('');
  const [drug, setDrug] = useState('');
  const [source, setSource] = useState('');
  const [labId, setLabId] = useState('');
  const [inr, setInr] = useState('');
  const [low, setLow] = useState('');
  const [high, setHigh] = useState('');
  const [unit, setUnit] = useState('');
  const [next, setNext] = useState('');
  // Le dosi per giorno: restano scritte se cambiano i giorni, e si mandano solo quelle del periodo.
  const [doses, setDoses] = useState<Record<string, string>>({});
  const [week, setWeek] = useState<string[]>(() => WEEK.map(() => ''));
  const [note, setNote] = useState('');
  const [reminder, setReminder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const days = next > day ? daysBetween(day, next) : [];
  const tooMany = days.length > MAX_DAYS;
  const prefix = 'tao-nuovo';

  /** Lo schema della settimana scritto dal medico, ripetuto nei giorni del periodo. */
  function repeatWeek() {
    setDoses((d) => {
      const out = { ...d };
      for (const x of days) {
        const dose = week[weekIndex(x)]!.trim();
        if (dose) out[x] = dose;
      }
      return out;
    });
  }

  /**
   * Dall'ultimo controllo, su richiesta del medico: il farmaco, l'intervallo, le unità e le dosi,
   * giorno della settimana per giorno della settimana (l'ultima scritta per ogni giorno).
   */
  function copyLast() {
    if (!last) return;
    if (last.terapia && sources.terapie.some((t) => t.id === last.terapia)) {
      setTherapyId(last.terapia);
      setDrug('');
    } else {
      setTherapyId('');
      setDrug(last.farmaco);
    }
    setLow(comma(last.intervalloDa));
    setHigh(comma(last.intervalloA));
    setUnit(last.unitaDose);
    const byWeekday = WEEK.map(() => '');
    for (const d of last.dosi) byWeekday[weekIndex(d.giorno)] = d.dose;
    setWeek(byWeekday);
  }

  function chooseLab(examId: string) {
    setLabId(examId);
    const exam = sources.esami.find((x) => x.id === examId);
    if (exam) setInr(comma(exam.valore));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSavedId(null);
    try {
      const saved = await api<{ id: string }>(`/api/pazienti/${patientId}/voci`, {
        method: 'POST',
        body: {
          tipo: 'tao',
          data: day,
          ...(therapyId ? { terapia: therapyId } : { farmaco: drug.trim() }),
          inr: inr.trim(),
          fonteInr: source,
          ...(source === 'referto' && labId ? { esame: labId } : {}),
          ...(low.trim() ? { intervalloDa: low.trim() } : {}),
          ...(high.trim() ? { intervalloA: high.trim() } : {}),
          unitaDose: unit,
          dosi: days.map((x) => ({ giorno: x, dose: (doses[x] ?? '').trim() })),
          prossimoControllo: next,
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(reminder ? { promemoria: next } : {}),
        },
      });
      setSavedId(saved.id);
      setLabId('');
      setInr('');
      setSource('');
      setNext('');
      setDoses({});
      setNote('');
      setReminder(false);
      setDay(studioToday());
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
      aria-labelledby={`${prefix}-titolo`}
      onSubmit={(e) => void submit(e)}
    >
      <h2 id={`${prefix}-titolo`}>Controllo nuovo</h2>
      {last && (
        <p>
          <button type="button" className="pulsante" onClick={copyLast}>
            <Icon name="ripeti" /> <span>Copia dall’ultimo controllo</span>
          </button>{' '}
          <span className="aiuto">
            Il farmaco, l’intervallo, le unità e lo schema della settimana; l’INR e il prossimo
            controllo no.
          </span>
        </p>
      )}
      <fieldset disabled={busy}>
        <legend className="visivamente-nascosto">Dati del controllo</legend>
        <div className="campo campo-stretto">
          <label htmlFor={`${prefix}-data`}>Data del controllo</label>
          <input
            id={`${prefix}-data`}
            type="date"
            required
            max={today}
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </div>
        <div className="campo">
          <label htmlFor={`${prefix}-terapia`}>Farmaco</label>
          <select
            id={`${prefix}-terapia`}
            value={therapyId}
            onChange={(e) => setTherapyId(e.target.value)}
          >
            <option value="">Scrivo il nome</option>
            {sources.terapie.map((t) => (
              <option key={t.id} value={t.id}>
                {t.farmaco}
                {t.inCorso ? '' : ' (non in corso)'}
              </option>
            ))}
          </select>
        </div>
        {!therapyId && (
          <div className="campo">
            <label htmlFor={`${prefix}-farmaco`}>Nome del farmaco</label>
            <input
              id={`${prefix}-farmaco`}
              required
              maxLength={200}
              value={drug}
              onChange={(e) => setDrug(e.target.value)}
            />
          </div>
        )}
        <fieldset className="campo">
          <legend>Da dove viene l’INR</legend>
          {(catalog?.fontiInr ?? []).map((f) => (
            <div key={f.chiave} className="casella">
              <input
                type="radio"
                id={`${prefix}-fonte-${f.chiave}`}
                name={`${prefix}-fonte`}
                required
                checked={source === f.chiave}
                onChange={() => {
                  setSource(f.chiave);
                  if (f.chiave !== 'referto') setLabId('');
                }}
              />
              <label htmlFor={`${prefix}-fonte-${f.chiave}`}>{f.nome}</label>
            </div>
          ))}
        </fieldset>
        {source === 'referto' && (
          <div className="campo">
            <label htmlFor={`${prefix}-esame`}>Esame del referto</label>
            <select
              id={`${prefix}-esame`}
              value={labId}
              aria-describedby={`${prefix}-esame-aiuto`}
              onChange={(e) => chooseLab(e.target.value)}
            >
              <option value="">Nessuno: scrivo l’INR</option>
              {sources.esami.map((x) => (
                <option key={x.id} value={x.id}>
                  {date(x.data)} · {x.esame}: {comma(x.valore)}
                </option>
              ))}
            </select>
            <p className="aiuto" id={`${prefix}-esame-aiuto`}>
              {sources.esami.length
                ? 'Gli esami dell’INR fra i risultati del paziente: scelto l’esame, l’INR è quello del referto.'
                : 'Fra i risultati del paziente non ci sono esami dell’INR: l’INR si scrive.'}
            </p>
          </div>
        )}
        <div className="campo campo-stretto">
          <label htmlFor={`${prefix}-inr`}>INR</label>
          <input
            id={`${prefix}-inr`}
            inputMode="decimal"
            autoComplete="off"
            required
            pattern="[0-9]{1,2}([.,][0-9]{1,2})?"
            readOnly={Boolean(labId)}
            value={inr}
            onChange={(e) => setInr(e.target.value)}
          />
        </div>
        <fieldset className="campo">
          <legend>Intervallo terapeutico (facoltativo)</legend>
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={`${prefix}-da`}>Da</label>
              <input
                id={`${prefix}-da`}
                inputMode="decimal"
                autoComplete="off"
                pattern="[0-9]{1,2}([.,][0-9]{1,2})?"
                value={low}
                onChange={(e) => setLow(e.target.value)}
              />
            </div>
            <div className="campo campo-stretto">
              <label htmlFor={`${prefix}-a`}>A</label>
              <input
                id={`${prefix}-a`}
                inputMode="decimal"
                autoComplete="off"
                pattern="[0-9]{1,2}([.,][0-9]{1,2})?"
                value={high}
                onChange={(e) => setHigh(e.target.value)}
              />
            </div>
          </div>
        </fieldset>
        <fieldset className="campo">
          <legend>Dosi in</legend>
          {(catalog?.unitaDoseTao ?? []).map((u) => (
            <div key={u.chiave} className="casella">
              <input
                type="radio"
                id={`${prefix}-unita-${u.chiave}`}
                name={`${prefix}-unita`}
                required
                checked={unit === u.chiave}
                onChange={() => setUnit(u.chiave)}
              />
              <label htmlFor={`${prefix}-unita-${u.chiave}`}>{u.nome}</label>
            </div>
          ))}
        </fieldset>
        <div className="campo campo-stretto">
          <label htmlFor={`${prefix}-prossimo`}>Prossimo controllo</label>
          <input
            id={`${prefix}-prossimo`}
            type="date"
            required
            min={day ? addDays(day, 1) : undefined}
            max={day ? addDays(day, MAX_DAYS) : undefined}
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </div>
        <fieldset className="campo">
          <legend>Schema della settimana (facoltativo)</legend>
          <p className="aiuto">
            Se le dosi si ripetono di settimana in settimana, scrivile qui e ripetile nei giorni del
            periodo; poi si cambiano giorno per giorno.
          </p>
          <div className="campi-in-riga">
            {WEEK.map((w, i) => (
              <div key={w} className="campo campo-stretto">
                <label htmlFor={`${prefix}-settimana-${i}`}>{w}</label>
                <input
                  id={`${prefix}-settimana-${i}`}
                  autoComplete="off"
                  maxLength={20}
                  value={week[i]}
                  onChange={(e) => setWeek((x) => x.map((v, j) => (j === i ? e.target.value : v)))}
                />
              </div>
            ))}
          </div>
          <button
            type="button"
            className="pulsante"
            disabled={!days.length || tooMany}
            onClick={repeatWeek}
          >
            <span>Ripeti lo schema della settimana</span>
          </button>
        </fieldset>
        {tooMany && (
          <Notice kind="avviso">
            Al più {MAX_DAYS} giorni di dosi fino al prossimo controllo: la scheda per il paziente
            resta leggibile.
          </Notice>
        )}
        {days.length > 0 && !tooMany && (
          <div className="tabella-scorrevole">
            <table className="tabella">
              <caption>Dose di ogni giorno fino al prossimo controllo</caption>
              <thead>
                <tr>
                  <th scope="col">Giorno</th>
                  <th scope="col">Dose</th>
                </tr>
              </thead>
              <tbody>
                {days.map((x) => (
                  <tr key={x}>
                    <th scope="row">
                      <label htmlFor={`${prefix}-dose-${x}`}>
                        {WEEK[weekIndex(x)]} {date(x)}
                      </label>
                    </th>
                    <td>
                      <input
                        id={`${prefix}-dose-${x}`}
                        autoComplete="off"
                        required
                        maxLength={20}
                        value={doses[x] ?? ''}
                        onChange={(e) => setDoses((d) => ({ ...d, [x]: e.target.value }))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="campo">
          <label htmlFor={`${prefix}-note`}>Indicazioni per il paziente</label>
          <textarea
            id={`${prefix}-note`}
            rows={3}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <div className="casella">
          <input
            type="checkbox"
            id={`${prefix}-promemoria`}
            checked={reminder}
            onChange={(e) => setReminder(e.target.checked)}
          />
          <label htmlFor={`${prefix}-promemoria`}>
            Promemoria il giorno del prossimo controllo
          </label>
        </div>
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario" disabled={tooMany}>
            <Icon name="fatto" /> <span>Registra il controllo</span>
          </button>
        </div>
      </fieldset>
      <ErrorMessage error={error} />
      {savedId && (
        <Notice kind="fatto">
          <p>Controllo registrato.</p>
          <p className="collegamento-solo">
            <a href={sheet(savedId)} target="_blank" rel="noreferrer">
              Scheda per il paziente (PDF)
            </a>
          </p>
        </Notice>
      )}
    </form>
  );
}
