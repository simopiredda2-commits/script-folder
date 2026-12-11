import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { SourceProvenance, SourceTableView } from '../components/SourceTable';
import { TrendChart } from '../components/TrendChart';
import { api, ApiError } from '../lib/api';
import type { EntryList } from '../lib/clinical';
import { date, studioToday } from '../lib/format';
import { points, type Scale, type ScaleEntryDetail, type ScaleSummary } from '../lib/scales';
import { useApi } from '../lib/useApi';
import { PatientBanner, type Patient, type Summary } from './RecordPage';

/**
 * Scale e punteggi (D383, D390): i moduli delle scale del catalogo, come quelli di carta. Il medico
 * sceglie le risposte e scrive il totale: il programma non somma, non sceglie risposte dai dati
 * della cartella e non dà fasce né consigli. Accanto al modulo, la tabella e le note della fonte,
 * uguali per ogni paziente; sotto, i totali scritti nel tempo. Una scala compilata è un esame
 * obiettivo: si annulla, si allega e si stampa come le altre voci.
 */
export function ScalesPage() {
  const { id } = useParams<{ id: string }>();
  const record = useApi<{ paziente: Patient; riepilogo: Summary | null }>(`/api/pazienti/${id}`);
  const catalog = useApi<{ scale: ScaleSummary[] }>('/api/scale');
  const entries = useApi<EntryList>(`/api/pazienti/${id}/voci?tipo=esame_obiettivo&annullate=no`);
  const [chosen, setChosen] = useState('');
  const scale = useApi<{ scala: Scale }>(chosen ? `/api/scale/${chosen}` : null);
  if (record.loading && !record.data) return <Loading what="dati della cartella" />;
  if (!record.data) return <ErrorMessage error={record.error} />;
  const p = record.data.paziente;
  // La scala caricata, solo se è quella scelta: cambiando scelta, la vecchia non si mostra.
  const loaded = scale.data?.scala;
  const s = loaded && `${loaded.chiave}/${loaded.versione}` === chosen ? loaded : null;

  return (
    <>
      <PageHeader
        title="Scale e punteggi"
        trail={
          <>
            <Link to={`/pazienti/${id}`}>
              {p.firstName} {p.lastName}
            </Link>{' '}
            <span aria-hidden="true">/</span> <span>Scale e punteggi</span>
          </>
        }
        actions={
          <Link className="pulsante" to={`/pazienti/${id}/voci`}>
            <Icon name="storico" /> <span>Voci cliniche</span>
          </Link>
        }
      />
      <PatientBanner patient={p} summary={record.data.riepilogo} />
      <section className="riquadro" aria-labelledby="titolo-scelta-scala">
        <h2 id="titolo-scelta-scala">Scala</h2>
        <p className="aiuto">
          Il modulo è quello della fonte: scegli una risposta per ogni voce e scrivi il totale. Il
          programma non somma le risposte e non dà un giudizio sul totale.
        </p>
        {catalog.data ? (
          <div className="campo">
            <label htmlFor="scala-scelta">Scala da compilare</label>
            <select id="scala-scelta" value={chosen} onChange={(e) => setChosen(e.target.value)}>
              <option value="">Scegli una scala</option>
              {catalog.data.scale.map((x) => (
                <option key={`${x.chiave}/${x.versione}`} value={`${x.chiave}/${x.versione}`}>
                  {x.nome} – {x.titolo}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <ErrorMessage error={catalog.error} />
        )}
      </section>
      {chosen && scale.loading && !s && <Loading what="scala" />}
      <ErrorMessage error={scale.error} />
      {s && (
        <div className="griglia-scala">
          {entries.data?.puoScrivere ? (
            <ScaleForm
              key={`${s.chiave}/${s.versione}`}
              patientId={id!}
              scale={s}
              onSaved={() => entries.reload()}
            />
          ) : (
            <section className="riquadro">
              <h2>{s.nome}</h2>
              <p className="tenue">Con il tuo ruolo la scala si legge ma non si compila.</p>
            </section>
          )}
          <ScaleSource scale={s} />
        </div>
      )}
      {s && <ScaleHistory patientId={id!} scale={s} list={entries.data} error={entries.error} />}
    </>
  );
}

function ScaleForm({
  patientId,
  scale,
  onSaved,
}: {
  patientId: string;
  scale: Scale;
  onSaved: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [total, setTotal] = useState('');
  const [day, setDay] = useState(studioToday());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState(false);
  const today = studioToday();
  const prefix = `scala-${scale.chiave}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const missing = scale.voci.filter((v) => !answers[v.chiave]);
    if (missing.length) {
      setError(new ApiError(400, `Manca la risposta a «${missing[0]!.testo}»`));
      return;
    }
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      await api(`/api/pazienti/${patientId}/voci`, {
        method: 'POST',
        body: {
          tipo: 'esame_obiettivo',
          data: day,
          punteggio: total.trim(),
          modulo: { chiave: scale.chiave, versione: scale.versione, risposte: answers },
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      setAnswers({});
      setTotal('');
      setNote('');
      setDay(studioToday());
      setDone(true);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="riquadro modulo-scala"
      aria-labelledby={`${prefix}-titolo`}
      onSubmit={(e) => void submit(e)}
    >
      <h2 id={`${prefix}-titolo`}>{scale.nome}</h2>
      <p className="tenue">{scale.titolo}</p>
      {scale.istruzioni && <p>{scale.istruzioni}</p>}
      <fieldset disabled={busy}>
        <legend className="visivamente-nascosto">Risposte e totale</legend>
        <div className="campo campo-stretto">
          <label htmlFor={`${prefix}-data`}>Data</label>
          <input
            id={`${prefix}-data`}
            type="date"
            required
            max={today}
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </div>
        {scale.voci.map((v, i) => (
          <fieldset key={v.chiave} className="voce-scala">
            <legend>
              {v.sigla ? <span className="codice">{v.sigla}</span> : `${i + 1}.`} {v.testo}
            </legend>
            {v.dettaglio && <p className="aiuto">{v.dettaglio}</p>}
            {v.opzioni.map((o) => (
              <div key={o.chiave} className="casella">
                <input
                  type="radio"
                  id={`${prefix}-${v.chiave}-${o.chiave}`}
                  name={`${prefix}-${v.chiave}`}
                  required
                  checked={answers[v.chiave] === o.chiave}
                  onChange={() => setAnswers((a) => ({ ...a, [v.chiave]: o.chiave }))}
                />
                <label htmlFor={`${prefix}-${v.chiave}-${o.chiave}`}>
                  {o.testo} <span className="tenue">({points(o.punti)})</span>
                </label>
              </div>
            ))}
          </fieldset>
        ))}
        <div className="campo campo-stretto">
          <label htmlFor={`${prefix}-totale`}>
            Totale{' '}
            <span className="tenue">
              (da {scale.minimo} a {scale.massimo})
            </span>
          </label>
          <input
            id={`${prefix}-totale`}
            inputMode="numeric"
            autoComplete="off"
            required
            pattern="[0-9]{1,3}"
            aria-describedby={`${prefix}-totale-aiuto`}
            value={total}
            onChange={(e) => setTotal(e.target.value)}
          />
          <p className="aiuto" id={`${prefix}-totale-aiuto`}>
            Il totale lo scrivi tu, come sul modulo di carta: il programma non lo calcola.
          </p>
        </div>
        <div className="campo">
          <label htmlFor={`${prefix}-note`}>Note</label>
          <textarea
            id={`${prefix}-note`}
            rows={3}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario">
            <Icon name="fatto" /> <span>Registra</span>
          </button>
        </div>
      </fieldset>
      <ErrorMessage error={error} />
      {done && <Notice kind="fatto">Scala registrata tra le voci cliniche.</Notice>}
    </form>
  );
}

/** La tabella e le note della fonte, uguali per ogni paziente, e da dove viene il testo. */
function ScaleSource({ scale }: { scale: Scale }) {
  return (
    <section className="riquadro" aria-labelledby="titolo-fonte-scala">
      <h2 id="titolo-fonte-scala">Dalla fonte</h2>
      {scale.tabella_fonte && <SourceTableView table={scale.tabella_fonte} />}
      {scale.note_fonte.length > 0 && (
        <ul className="elenco-semplice">
          {scale.note_fonte.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {scale.dello_studio ? (
        <div className="fonte-scala">
          <h3>Scala dello studio</h3>
          <p>Fonte indicata dallo studio: {scale.dello_studio.fonte}.</p>
          <p className="aiuto">
            Aggiunta da {scale.scritto_da} il {date(scale.scritto_il)}.{' '}
            {scale.dello_studio.dichiarazione}
          </p>
        </div>
      ) : (
        <SourceProvenance p={scale} />
      )}
    </section>
  );
}

/** I totali scritti dal medico per questa scala, in tabella e nel tempo, di ogni versione. */
function ScaleHistory({
  patientId,
  scale,
  list,
  error,
}: {
  patientId: string;
  scale: Scale;
  list: EntryList | null;
  error: ApiError | null;
}) {
  if (!list) return <ErrorMessage error={error} />;
  const rows = list.voci
    .map((e) => ({ e, d: e.dettaglio as unknown as ScaleEntryDetail | null }))
    .filter(({ d }) => d?.modulo?.chiave === scale.chiave)
    .sort((a, b) => b.e.data.localeCompare(a.e.data));
  const numeric = rows.filter(({ d }) => /^\d+$/.test(d!.punteggio ?? ''));
  return (
    <section className="riquadro" aria-labelledby="titolo-totali-scala">
      <h2 id="titolo-totali-scala">Totali nel tempo: {scale.nome}</h2>
      {rows.length === 0 ? (
        <p className="tenue">Nessuna scala compilata per questo paziente.</p>
      ) : (
        <>
          {numeric.length > 1 && (
            <TrendChart
              title={`${scale.nome}: totale`}
              unit="punti"
              series={[
                {
                  name: 'Totale',
                  tone: 'serie-1',
                  marker: 'cerchio',
                  // Dal più vecchio: l'ultimo punto, con l'etichetta, è il totale più recente.
                  points: [...numeric].reverse().map(({ e, d }) => ({
                    data: e.data,
                    valore: Number(d!.punteggio),
                  })),
                },
              ]}
            />
          )}
          <div className="tabella-scorrevole">
            <table className="tabella">
              <caption>Totali scritti dal medico</caption>
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">Totale</th>
                  <th scope="col">Versione della scala</th>
                  <th scope="col">Autore</th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ e, d }) => (
                  <tr key={e.id}>
                    <th scope="row">{date(e.data)}</th>
                    <td>{d!.punteggio}</td>
                    <td>{d!.modulo!.versione}</td>
                    <td>{e.autore}</td>
                    <td>{e.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="aiuto">
            Le risposte di ogni scala sono nel testo della voce, tra le{' '}
            <Link to={`/pazienti/${patientId}/voci`}>voci cliniche</Link>, dove si annulla e si
            allega.
          </p>
        </>
      )}
    </section>
  );
}
