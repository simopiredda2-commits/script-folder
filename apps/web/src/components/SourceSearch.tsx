import { useState, type FormEvent, type ReactNode } from 'react';
import { api, asApiError, type ApiError } from '../lib/api';
import { date } from '../lib/format';
import { ErrorMessage, Loading, Notice } from './common';
import { Icon } from './Icon';

/** Le fonti fra cui si sceglie, come le chiama il servizio (D460). */
type SourceGroup = 'atti' | 'aifa' | 'iss';
const GROUPS: [SourceGroup, string][] = [
  ['atti', 'Atti ufficiali e schede del programma'],
  ['aifa', 'Schede tecniche dei farmaci (AIFA)'],
  ['iss', 'Linee guida del Sistema nazionale (ISS)'],
];

/** Un passo trovato, come lo restituisce il servizio. */
export interface SourceResult {
  tipo: 'atto' | 'scheda' | 'linea_guida' | 'scheda_tecnica';
  fonte: string;
  titolo: string;
  dove: string | null;
  testo: string | null;
  motivo: string | null;
  data: string | null;
  etichettaData: string | null;
  collegamenti: { etichetta: string; url: string }[];
  evidenze: { titolo: [number, number][]; testo: [number, number][] };
  nota: string | null;
}

export interface SourceSearchResponse {
  parole: string[];
  nonTrovate: string[];
  gruppi: { fonte: SourceGroup; titolo: string; risultati: SourceResult[]; altri: number }[];
  servizio: string;
  versioni: { titolo: string; etichetta: string; data: string }[];
}

const KIND_LABEL: Record<SourceResult['tipo'], string> = {
  atto: 'Atto ufficiale',
  scheda: 'Scheda del programma',
  linea_guida: 'Linea guida',
  scheda_tecnica: 'Scheda tecnica',
};

/** Il testo con le parole trovate evidenziate, dove sono. */
function Marked({ text, marks }: { text: string; marks: [number, number][] }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of [...marks].sort((a, b) => a[0] - b[0])) {
    if (start < at || end > text.length) continue;
    parts.push(
      text.slice(at, start),
      <mark key={start} className="evidenza">
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

function Passage({ r }: { r: SourceResult }) {
  return (
    <article className="passo-fonte">
      <p className="passo-fonte-testa tenue">
        <span className="etichetta">{KIND_LABEL[r.tipo]}</span> {r.fonte}
      </p>
      <h3 className="passo-fonte-titolo">
        <Marked text={r.titolo} marks={r.evidenze.titolo} />
      </h3>
      {r.dove && <p className="tenue">{r.dove}</p>}
      {r.testo ? (
        <p className="testo-proposte">
          <Marked text={r.testo} marks={r.evidenze.testo} />
        </p>
      ) : (
        r.motivo && (
          <p className="tenue">
            <Icon name="info" /> {r.motivo}
          </p>
        )
      )}
      {r.nota && <p className="tenue">{r.nota}</p>}
      {(r.data || r.collegamenti.length > 0) && (
        <p className="passo-fonte-piede tenue">
          {r.data && (
            <span>
              {r.etichettaData ? `${r.etichettaData} ` : ''}
              {date(r.data)}
            </span>
          )}
          {r.collegamenti.map((c) => (
            <a
              key={c.url}
              href={c.url}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              aria-label={`${c.etichetta}: apri la fonte, si apre in una finestra nuova`}
            >
              {c.etichetta}
            </a>
          ))}
        </p>
      )}
    </article>
  );
}

function Results({ result }: { result: SourceSearchResponse }) {
  return (
    <div className="risultati-fonti">
      <p className="tenue">
        Parole cercate: {result.parole.join(', ') || 'nessuna'}.
        {result.nonTrovate.length > 0 &&
          ` Non sono nelle fonti scelte, e non contano: ${result.nonTrovate.join(', ')}.`}
      </p>
      {result.gruppi.map((g) => (
        <section key={g.fonte} aria-labelledby={`fonti-${g.fonte}`}>
          <h2 id={`fonti-${g.fonte}`}>{g.titolo}</h2>
          {g.risultati.length === 0 ? (
            <p className="tenue">Nessun passo trovato.</p>
          ) : (
            <ol className="elenco-fonti">
              {g.risultati.map((r, i) => (
                <li key={`${r.titolo}-${i}`}>
                  <Passage r={r} />
                </li>
              ))}
            </ol>
          )}
          {g.altri > 0 && (
            <p className="tenue">
              Rispondono altri {g.altri} passi: aggiungi parole alla domanda per restringere la
              ricerca.
            </p>
          )}
        </section>
      ))}
      <p className="tenue">
        Cercato con: {result.servizio}.{' '}
        {result.versioni.length > 0 &&
          `Fonti: ${result.versioni.map((v) => `${v.titolo} (${v.etichetta} ${date(v.data)})`).join('; ')}.`}
      </p>
    </div>
  );
}

/**
 * «Cerca nelle fonti» (D366, D460): le parole della domanda nelle fonti che il programma ha, con la
 * fonte, la data e il collegamento. Il programma non scrive consigli e la domanda non ha dati dei
 * pazienti: con un codice fiscale o con il nome e il cognome di un paziente non parte.
 */
export function SourceSearch() {
  const [question, setQuestion] = useState('');
  const [groups, setGroups] = useState<SourceGroup[]>(GROUPS.map(([g]) => g));
  const [result, setResult] = useState<SourceSearchResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function search(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(
        await api<SourceSearchResponse>('/api/fonti/ricerca', {
          method: 'POST',
          body: { domanda: question, fonti: groups },
        }),
      );
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Notice kind="info">
        Il programma cerca le parole della domanda nelle fonti che ha e mostra i passi trovati, con
        la fonte e la data: non scrive consigli. Il testo si legge solo negli atti ufficiali; delle
        schede tecniche e delle linee guida, la sezione o il titolo e il collegamento. Nella domanda
        non si scrivono dati dei pazienti: con un codice fiscale o con il nome e il cognome di un
        paziente dello studio la ricerca non parte.
      </Notice>
      <form className="modulo" role="search" onSubmit={(e) => void search(e)}>
        <div className="campo">
          <label htmlFor="domanda-fonti">Domanda</label>
          <textarea
            id="domanda-fonti"
            rows={2}
            maxLength={500}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </div>
        <fieldset className="scelta scelta-in-riga">
          <legend>Fonti</legend>
          {GROUPS.map(([g, label]) => (
            <div key={g} className="casella">
              <input
                type="checkbox"
                id={`fonte-${g}`}
                checked={groups.includes(g)}
                onChange={(e) =>
                  setGroups((cur) =>
                    e.target.checked
                      ? GROUPS.map(([x]) => x).filter((x) => x === g || cur.includes(x))
                      : cur.filter((x) => x !== g),
                  )
                }
              />
              <label htmlFor={`fonte-${g}`}>{label}</label>
            </div>
          ))}
        </fieldset>
        <div className="azioni">
          <button
            type="submit"
            className="pulsante pulsante-primario"
            disabled={busy || !question.trim() || groups.length === 0}
          >
            <Icon name="cerca" /> <span>Cerca</span>
          </button>
        </div>
      </form>
      {busy && <Loading what="passi delle fonti" />}
      {error && <ErrorMessage error={error} focus />}
      {result && <Results result={result} />}
    </>
  );
}
