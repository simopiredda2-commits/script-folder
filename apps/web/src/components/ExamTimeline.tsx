import { labNumber, labPosition } from '@mmg/domain/clinical';
import {
  cardMatchesExam,
  limitLines,
  limitPosition,
  normalizeUnit,
  sameUnit,
} from '@mmg/domain/lab-cards';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { api, ApiError } from '../lib/api';
import { date, dateTime } from '../lib/format';
import {
  GUIDELINE_CARDS_URL,
  LAB_METHOD_NOTE,
  type ExamGuidelineCard,
  type GuidelineCard,
  type LabLimit,
} from '../lib/guidelines';
import { useApi } from '../lib/useApi';
import { labRange } from '../pages/ClinicalEntriesPage';
import { ErrorMessage, Notice } from './common';
import { GuidelineCardView, patientWords } from './GuidelineCard';
import { LabFlag, LimitFlag } from './LabFlag';
import { TrendChart, type TrendLimit } from './TrendChart';

/** Un risultato di un referto, come lo manda il servizio con i risultati degli esami. */
export interface ExamResult {
  id: string;
  data: string;
  esame: string;
  valore: string;
  unita: string | null;
  minimo: string | null;
  massimo: string | null;
  intervallo: string | null;
  codiceLoinc?: string | null;
}

/** Un esame nel tempo: stesso nome e stessa unità, i referti in ordine di data. */
interface ExamGroup {
  key: string;
  esame: string;
  unita: string | null;
  codiceLoinc: string | null;
  rows: ExamResult[];
  cards: ExamGuidelineCard[];
}

/**
 * Gli esami con almeno un valore numerico, uno per nome e unità: con un'altra unità i valori non
 * stanno sullo stesso grafico. A ogni esame le schede delle linee guida che gli vanno (D445).
 */
export function groupExams(rows: ExamResult[], cards: GuidelineCard[]): ExamGroup[] {
  const byKey = new Map<string, ExamResult[]>();
  for (const r of [...rows].sort((a, b) => a.data.localeCompare(b.data))) {
    const key = `${r.esame}\u0000${normalizeUnit(r.unita)}`;
    byKey.set(key, [...(byKey.get(key) ?? []), r]);
  }
  return [...byKey.entries()]
    .filter(([, rs]) => rs.some((r) => labNumber(r.valore) !== null))
    .map(([key, rs]) => {
      const last = rs[rs.length - 1]!;
      const codiceLoinc = [...rs].reverse().find((r) => r.codiceLoinc)?.codiceLoinc ?? null;
      const identity = { esame: last.esame, unita: last.unita, codiceLoinc };
      return {
        key,
        esame: last.esame,
        unita: last.unita,
        codiceLoinc,
        rows: rs,
        cards: cards.filter(
          (c): c is ExamGuidelineCard =>
            c.forma !== 'pressione' && cardMatchesExam(c.esami, identity),
        ),
      };
    })
    .sort(
      (a, b) =>
        a.esame.localeCompare(b.esame, 'it') || (a.unita ?? '').localeCompare(b.unita ?? '', 'it'),
    );
}

/** I limiti scelti dal medico per le schede dell'esame, con la stessa unità dei valori. */
const groupLimits = (g: ExamGroup, limits: LabLimit[]) =>
  limits.filter(
    (l) => g.cards.some((c) => c.chiave === l.scheda) && sameUnit(l.unita, g.unita ?? ''),
  );

/** Il valore e i suoi segni: fuori dall'intervallo del referto (D369), fuori dal limite scelto. */
function ValueFlags({ row, limits }: { row: ExamResult; limits: LabLimit[] }) {
  const position = labPosition(row.valore, row);
  return (
    <>
      {position && <LabFlag position={position} />}
      {limits.map((l) => {
        const p = limitPosition(row.valore, row.unita, l);
        return p ? <LimitFlag key={l.id} position={p} limit={l.testo} /> : null;
      })}
    </>
  );
}

const outside = (row: ExamResult, limits: LabLimit[]) =>
  labPosition(row.valore, row) !== null ||
  limits.some((l) => limitPosition(row.valore, row.unita, l) !== null);

/** Il grafico piccolo della scheda dell'esame: solo l'andamento; i valori sono nel riquadro. */
function Sparkline({ group, lines }: { group: ExamGroup; lines: number[] }) {
  const points = group.rows.flatMap((r) => {
    const v = labNumber(r.valore);
    return v === null ? [] : [{ data: r.data, v, out: labPosition(r.valore, r) !== null }];
  });
  if (points.length === 0) return null;
  const W = 240;
  const H = 56;
  const P = 7;
  const all = [...points.map((p) => p.v), ...lines];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (lo === hi) [lo, hi] = [lo - 1, hi + 1];
  const t = (d: string) => Date.parse(`${d}T12:00:00Z`);
  const [t0, t1] = [t(points[0]!.data), t(points[points.length - 1]!.data)];
  const x = (d: string) => (t1 === t0 ? W / 2 : P + ((t(d) - t0) / (t1 - t0)) * (W - 2 * P));
  const y = (v: number) => P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P);
  return (
    <svg className="esame-andamento" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {lines.map((l) => (
        <line key={l} x1={0} x2={W} y1={y(l)} y2={y(l)} className="linea-limite" />
      ))}
      {points.length > 1 && (
        <polyline
          points={points.map((p) => `${x(p.data)},${y(p.v)}`).join(' ')}
          className="linea serie-1"
        />
      )}
      {points.map((p, i) => {
        const [cx, cy] = [x(p.data), y(p.v)];
        return p.out ? (
          <path
            key={i}
            d={`M${cx} ${cy - 5} L${cx + 5} ${cy} L${cx} ${cy + 5} L${cx - 5} ${cy} Z`}
            className="punto fuori"
          />
        ) : (
          <circle key={i} cx={cx} cy={cy} r={3.5} className="punto serie-1" />
        );
      })}
    </svg>
  );
}

/**
 * Gli esami nel tempo (D367, D368, D445): una scheda per esame con l'ultimo valore e l'andamento;
 * un clic apre il grafico, i valori dei referti e la scheda della linea guida, uguale per ogni
 * paziente. Il colore degli avvisi vuol dire fuori dall'intervallo del referto di quel giorno, o
 * fuori dal limite scelto dal medico; il programma non sceglie limiti e non colloca il valore sulla
 * scheda (D369). Il limite, facoltativo, lo sceglie il medico (D374).
 */
export function ExamTimeline({
  patientId,
  rows,
  limits,
  female,
  canChoose,
  onChanged,
}: {
  patientId: string;
  rows: ExamResult[];
  limits: LabLimit[];
  female: boolean;
  canChoose: boolean;
  onChanged: () => void;
}) {
  const cards = useApi<{ schede: GuidelineCard[] }>(GUIDELINE_CARDS_URL);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [focusPanel, setFocusPanel] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    if (!focusPanel) return;
    heading.current?.focus();
    setFocusPanel(false);
  }, [focusPanel]);
  const groups = groupExams(rows, cards.data?.schede ?? []);
  if (groups.length === 0) return null;
  const opened = groups.find((g) => g.key === openKey) ?? null;
  const anyLimit = limits.length > 0;
  return (
    <section className="riquadro" aria-labelledby={`${id}-titolo`}>
      <h2 id={`${id}-titolo`}>Esami nel tempo</h2>
      <Notice kind="info">
        Valore, unità, data e intervallo vengono dal referto. Il colore degli avvisi vuol dire fuori
        dall’intervallo del referto di quel giorno, o fuori dal limite scelto dal medico: mai un
        limite scelto dal programma. Un esame si apre con il grafico, i valori e, se c’è, la scheda
        della linea guida.
      </Notice>
      <ErrorMessage error={cards.error} />
      <div className="schede-esami">
        {groups.map((g) => {
          const last = g.rows[g.rows.length - 1]!;
          const isOpen = g.key === openKey;
          const gl = groupLimits(g, limits);
          const range = labRange(last);
          return (
            <button
              key={g.key}
              type="button"
              className={isOpen ? 'esame-scheda aperta' : 'esame-scheda'}
              aria-expanded={isOpen}
              aria-controls={`${id}-aperto`}
              onClick={() => {
                setOpenKey(isOpen ? null : g.key);
                setFocusPanel(!isOpen);
              }}
            >
              {/* Gli spazi fra le parti: il nome del pulsante si legge a parole staccate. */}
              <span className="esame-nome">{g.esame}</span>{' '}
              <span className="esame-valore">
                <b>{last.valore}</b>
                {last.unita && (
                  <>
                    {' '}
                    <span className="esame-unita">{last.unita}</span>
                  </>
                )}
              </span>{' '}
              <span className="esame-info">
                {date(last.data)}
                {range && ` · ${range}`}
              </span>{' '}
              <span className="esame-segni">
                <ValueFlags row={last} limits={gl} />
              </span>
              <Sparkline group={g} lines={gl.flatMap(limitLines)} />
              {cards.data && (
                <span className="esame-piede">
                  {' '}
                  {g.cards.length > 0
                    ? 'Con la scheda della linea guida'
                    : 'Vale l’intervallo del referto'}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <ul className="esame-legenda" aria-label="Legenda dei grafici">
        <li>
          <svg viewBox="0 0 22 14" aria-hidden="true">
            <circle cx="11" cy="7" r="4" className="punto serie-1" />
          </svg>
          nell’intervallo del referto
        </li>
        <li>
          <svg viewBox="0 0 22 14" aria-hidden="true">
            <path d="M11 1.5 16.5 7 11 12.5 5.5 7z" className="punto fuori" />
          </svg>
          fuori dall’intervallo del referto
        </li>
        {anyLimit && (
          <li>
            <svg viewBox="0 0 22 14" aria-hidden="true">
              <line x1="1" x2="21" y1="7" y2="7" className="linea-limite" />
            </svg>
            limite scelto dal medico
          </li>
        )}
      </ul>
      <div id={`${id}-aperto`} className="esame-aperto" hidden={!opened}>
        {opened && (
          <ExamPanel
            group={opened}
            limits={groupLimits(opened, limits)}
            allLimits={limits}
            cardsLoaded={cards.data !== null}
            patientId={patientId}
            female={female}
            canChoose={canChoose}
            onChanged={onChanged}
            headingRef={heading}
          />
        )}
      </div>
    </section>
  );
}

function ExamPanel({
  group,
  limits,
  allLimits,
  cardsLoaded,
  patientId,
  female,
  canChoose,
  onChanged,
  headingRef,
}: {
  group: ExamGroup;
  limits: LabLimit[];
  allLimits: LabLimit[];
  cardsLoaded: boolean;
  patientId: string;
  female: boolean;
  canChoose: boolean;
  onChanged: () => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const points = group.rows.flatMap((r) => {
    const v = labNumber(r.valore);
    return v === null
      ? []
      : [{ data: r.data, valore: v, fuori: labPosition(r.valore, r) !== null }];
  });
  // Le linee del limite; l'etichetta sulla più alta, una sola anche per «tra 49 e 58».
  const lines: TrendLimit[] = limits.flatMap((l) => {
    const values = limitLines(l);
    const top = Math.max(...values);
    return values.map((v) => ({
      valore: v,
      etichetta: v === top ? `limite scelto ${l.testo}` : undefined,
    }));
  });
  return (
    <>
      <h3 ref={headingRef} tabIndex={-1}>
        {group.esame}
        {group.codiceLoinc && <span className="codice esame-loinc">LOINC {group.codiceLoinc}</span>}
      </h3>
      <div className="esame-aperto-griglia">
        <div>
          <TrendChart
            title={group.esame}
            unit={group.unita ?? ''}
            series={[{ name: group.esame, tone: 'serie-1', marker: 'cerchio', points }]}
            limits={lines}
          />
          <div className="tabella-scorrevole">
            <table className="tabella">
              <caption className="visivamente-nascosto">Valori dei referti: {group.esame}</caption>
              <thead>
                <tr>
                  <th scope="col">Referto del</th>
                  <th scope="col">Valore{group.unita ? `, ${group.unita}` : ''}</th>
                  <th scope="col">Intervallo del referto</th>
                </tr>
              </thead>
              <tbody>
                {[...group.rows].reverse().map((r) => (
                  <tr key={r.id}>
                    <td>{date(r.data)}</td>
                    <td>
                      <span className="esame-valore-riga">
                        <span className={outside(r, limits) ? 'numero esame-fuori' : 'numero'}>
                          {r.valore}
                        </span>
                        <ValueFlags row={r} limits={limits} />
                      </span>
                    </td>
                    <td>{labRange(r) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          {cardsLoaded && group.cards.length === 0 && (
            <Notice kind="info">
              Per questo esame non c’è una scheda di una linea guida: vale l’intervallo del referto.
            </Notice>
          )}
          {group.cards.length > 0 && <Notice kind="info">{LAB_METHOD_NOTE}</Notice>}
          {group.cards.map((c) => {
            const limit = allLimits.find((l) => l.scheda === c.chiave) ?? null;
            return (
              <div key={c.chiave}>
                <GuidelineCardView
                  card={c}
                  chosen={limit && limit.versione === c.versione ? limit.fascia : null}
                  female={female}
                />
                <LimitChoice
                  patientId={patientId}
                  card={c}
                  limit={limit}
                  female={female}
                  canChoose={canChoose}
                  onChanged={onChanged}
                />
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

/**
 * Il limite per il paziente (D369, punto 2; D374): facoltativo, lo sceglie il medico fra quelli
 * della scheda, con un pulsante, e resta con chi l'ha scelto e quando. Chi non scrive in cartella
 * legge la scelta, senza il modulo.
 */
function LimitChoice({
  patientId,
  card,
  limit,
  female,
  canChoose,
  onChanged,
}: {
  patientId: string;
  card: ExamGuidelineCard;
  limit: LabLimit | null;
  female: boolean;
  canChoose: boolean;
  onChanged: () => void;
}) {
  const current = limit ? (limit.versione === card.versione ? limit.fascia : null) : '';
  const [selected, setSelected] = useState<string | null>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const name = useId();
  useEffect(() => setSelected(current), [current]);
  const options = card.fasce.filter((b) => b.limite);
  if (options.length === 0) return null;
  const who = patientWords(female);
  async function save() {
    if (selected === null || selected === current) return;
    setBusy(true);
    setError(null);
    try {
      if (selected === '')
        await api(`/api/pazienti/${patientId}/limiti-esami/${card.chiave}/togli`, {
          method: 'POST',
        });
      else
        await api(`/api/pazienti/${patientId}/limiti-esami`, {
          method: 'POST',
          body: { scheda: card.chiave, versione: card.versione, fascia: selected },
        });
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="limite-scelto">
      {canChoose && (
        <fieldset className="limite-scelta" disabled={busy}>
          <legend>Limite per {who}</legend>
          <label>
            <input
              type="radio"
              name={name}
              value=""
              checked={selected === ''}
              onChange={() => setSelected('')}
            />
            Nessun limite: solo l’intervallo del referto
          </label>
          {options.map((b) => (
            <label key={b.chiave}>
              <input
                type="radio"
                name={name}
                value={b.chiave}
                checked={selected === b.chiave}
                onChange={() => setSelected(b.chiave)}
              />
              {b.limite!.testo} · {b.limite!.nome}
            </label>
          ))}
          <button
            type="button"
            className="pulsante pulsante-primario"
            disabled={busy || selected === null || selected === current}
            onClick={() => void save()}
          >
            Salva il limite
          </button>
        </fieldset>
      )}
      <p className="aiuto">
        {limit
          ? `Scelto da ${limit.sceltoDa} il ${dateTime(limit.sceltoIl)}: ${limit.testo}, ${limit.fonte}, ${limit.nome}.`
          : `Nessun limite scelto per ${who}.`}
      </p>
      {limit && limit.versione !== card.versione && (
        <Notice kind="avviso">
          La scheda è cambiata dopo la scelta: il limite resta quello scelto, finché il medico non
          lo sceglie di nuovo sulla scheda di oggi.
        </Notice>
      )}
      {canChoose && (
        <p className="aiuto">
          La classe di rischio o la terapia le stabilisce il medico: il programma non le calcola e
          non propone il limite.
        </p>
      )}
      <ErrorMessage error={error} focus />
    </div>
  );
}
