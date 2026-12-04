import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { ErrorMessage, Loading, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { date, money, plural } from '../lib/format';
import { useSession } from '../lib/session';
import { useApi } from '../lib/useApi';
import { lastMonth, monthName, parseMonth } from './PpipReportPage';

interface Visit {
  voce: string;
  paziente: string;
  data: string;
  inizio: string;
  fine: string;
  cognome: string;
  nome: string;
  codiceFiscale: string | null;
  assistenza: string | null;
  nomeAssistenza: string | null;
  voci: string;
  importo: number | null;
  catalogo: string;
}

interface CareGroup {
  codice: string | null;
  nome: string;
  accessi: number;
  importo: number | null;
  riepilogo: { entroIl: string | null; contenuto: string; fonte: string } | null;
  pazienti: {
    paziente: string;
    cognome: string;
    nome: string;
    codiceFiscale: string | null;
    accessi: number;
  }[];
}

interface Summary {
  mese: string;
  catalogo: string;
  atti: string[];
  accessi: Visit[];
  perAssistenza: CareGroup[];
  totale: number | null;
  formati: { id: string; titolo: string; fonte: string }[];
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Accessi a domicilio del mese (D353): le note del diario con il contatto «A domicilio» di un
 * archivio, per assistenza, con il numero degli accessi di ogni paziente e la scadenza del
 * riepilogo che dice il catalogo delle cure domiciliari. CSV nei formati dei dati. Lo leggono il
 * titolare e la segreteria. Mese e archivio restano nell'indirizzo.
 */
export function HomeVisitsReportPage() {
  const { state } = useSession();
  const ownsArchive = state.status === 'ready' && !!state.me.archivio;
  const archives = useApi<{ archivi: { id: string; nome: string }[] }>(
    '/api/accessi-domiciliari/archivi',
  );
  const [params, setParams] = useSearchParams();
  const mese = MONTH.test(params.get('mese') ?? '') ? params.get('mese')! : lastMonth();
  const [monthInput, setMonthInput] = useState(mese);
  const [monthError, setMonthError] = useState<string | null>(null);
  const [format, setFormat] = useState('acn-riepilogo');
  const list = archives.data?.archivi ?? [];
  const mine = state.status === 'ready' ? state.me.archivio?.id : undefined;
  const own =
    list.find((a) => a.id === params.get('archivio')) ??
    list.find((a) => a.id === mine) ??
    list[0] ??
    null;
  const r = useApi<Summary>(own ? `/api/archivi/${own.id}/accessi-domiciliari?mese=${mese}` : null);

  if (archives.loading && !archives.data) return <Loading what="archivi" />;
  if (archives.data && !own) return <Navigate to="/" replace />;
  if (!own) return <ErrorMessage error={archives.error} />;

  const go = (month: string, archive = own.id) =>
    setParams(
      { mese: month, ...(list.length > 1 ? { archivio: archive } : {}) },
      { replace: true },
    );
  const x = r.data;

  return (
    <>
      <PageHeader
        title="Accessi a domicilio"
        trail={
          ownsArchive ? (
            <>
              <Link to="/archivio?sezione=domicili">Archivio</Link>{' '}
              <span aria-hidden="true">/</span> <span>Accessi a domicilio</span>
            </>
          ) : undefined
        }
      />
      <form
        className="riquadro"
        aria-labelledby="titolo-mese-domicili"
        onSubmit={(e) => {
          e.preventDefault();
          const month = parseMonth(monthInput);
          setMonthError(month ? null : 'Scrivi il mese come MM/AAAA, per esempio 10/2026.');
          if (month) {
            setMonthInput(month);
            go(month);
          }
        }}
      >
        <h2 id="titolo-mese-domicili">Mese degli accessi</h2>
        {list.length > 1 && (
          <div className="campo">
            <label htmlFor="domicili-archivio">Archivio</label>
            <select
              id="domicili-archivio"
              value={own.id}
              onChange={(e) => go(mese, e.target.value)}
            >
              {list.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="campi-in-riga">
          <div className="campo campo-stretto">
            <label htmlFor="domicili-mese">Mese</label>
            <input
              id="domicili-mese"
              type="month"
              required
              placeholder="MM/AAAA"
              aria-invalid={monthError ? true : undefined}
              aria-describedby={monthError ? 'domicili-mese-errore' : undefined}
              value={monthInput}
              onChange={(e) => setMonthInput(e.target.value)}
            />
            {monthError && (
              <p id="domicili-mese-errore" className="errore-campo">
                {monthError}
              </p>
            )}
          </div>
        </div>
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario">
            <Icon name="cerca" /> <span>Mostra gli accessi</span>
          </button>
        </div>
        <p className="aiuto">
          Gli accessi sono le note del diario con il contatto «A domicilio», con l’ora di inizio e
          di fine e, se il paziente è in un programma di assistenza, l’assistenza e le voci da
          rendicontare. Per l’assistenza domiciliare integrata e programmata il medico manda al
          Distretto, entro il giorno 10 del mese dopo, cognome e nome dell’assistito e numero degli
          accessi (ACN della medicina generale 2022-2024, allegati 8 e 9, art. 6). Le note annullate
          non contano; per correggere un accesso si annulla la nota e se ne scrive una nuova.
        </p>
      </form>

      {r.loading && !x && <Loading what="accessi" />}
      <ErrorMessage error={r.error} />
      {x && (
        <>
          <p role="status">
            Accessi di {monthName(x.mese)}: {plural(x.accessi.length, 'accesso', 'accessi')}
            {x.totale !== null && x.accessi.length > 0 ? `, ${money(x.totale)}` : ''}.
          </p>
          {x.perAssistenza.map((g) => (
            <section
              key={g.codice ?? '-'}
              className="riquadro"
              aria-labelledby={`titolo-assistenza-${g.codice ?? 'altro'}`}
            >
              <h2 id={`titolo-assistenza-${g.codice ?? 'altro'}`}>
                {g.nome}
                {g.codice ? ` (${g.codice})` : ''}
              </h2>
              <p>
                {plural(g.accessi, 'accesso', 'accessi')},{' '}
                {plural(g.pazienti.length, 'assistito', 'assistiti')}
                {g.importo !== null && g.codice ? `, ${money(g.importo)}` : ''}
                {g.importo === null ? ', importo da completare' : ''}.
              </p>
              {g.riepilogo && (
                <p className="aiuto">
                  {g.riepilogo.entroIl ? `Entro il ${date(g.riepilogo.entroIl)}: ` : ''}
                  {g.riepilogo.contenuto} ({g.riepilogo.fonte}).
                </p>
              )}
              <div className="tabella-scorrevole">
                <table className="tabella tabella-rendicontazione">
                  <caption>
                    {g.nome}: assistiti e accessi di {monthName(x.mese)}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Assistito</th>
                      <th scope="col">Codice fiscale</th>
                      <th scope="col" className="numero">
                        Accessi
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.pazienti.map((p) => (
                      <tr key={p.paziente}>
                        <td>
                          <Link to={`/pazienti/${p.paziente}/voci?tipo=diario`}>
                            {p.cognome} {p.nome}
                          </Link>
                        </td>
                        <td className="codice">{p.codiceFiscale ?? '—'}</td>
                        <td className="numero">{p.accessi}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          <section className="riquadro" aria-labelledby="titolo-accessi-mese">
            <h2 id="titolo-accessi-mese">Accessi del mese</h2>
            {x.accessi.length === 0 ? (
              <p className="tenue">Nessun accesso a domicilio registrato nel mese.</p>
            ) : (
              <div className="tabella-scorrevole">
                <table className="tabella tabella-rendicontazione">
                  <caption>Accessi di {monthName(x.mese)}, uno per riga</caption>
                  <thead>
                    <tr>
                      <th scope="col">Data</th>
                      <th scope="col">Ore</th>
                      <th scope="col">Assistito</th>
                      <th scope="col">Assistenza</th>
                      <th scope="col">Voci</th>
                      <th scope="col" className="numero">
                        Importo
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {x.accessi.map((v) => (
                      <tr key={v.voce}>
                        <td>{date(v.data)}</td>
                        <td>
                          {v.inizio}–{v.fine}
                        </td>
                        <td>
                          {v.cognome} {v.nome}
                        </td>
                        <td>{v.assistenza ?? '—'}</td>
                        <td className="codice">{v.voci || '—'}</td>
                        <td className="numero">
                          {v.importo === null ? 'da completare' : money(v.importo)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="campi-in-riga">
              <div className="campo">
                <label htmlFor="domicili-formato">Formato del CSV</label>
                <select
                  id="domicili-formato"
                  value={format}
                  onChange={(e) => setFormat(e.target.value)}
                >
                  {x.formati.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.titolo}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="azioni">
              <a
                className="pulsante"
                href={`/api/archivi/${own.id}/accessi-domiciliari/esportazione?mese=${x.mese}&formato=${format}`}
                download
              >
                <Icon name="archivio" /> <span>Scarica il riepilogo in CSV</span>
              </a>
            </div>
            <p className="aiuto">
              {x.formati.find((f) => f.id === format)?.fonte}. Il CSV non ha il testo delle note.
              Ogni scaricamento resta nel registro degli accessi, paziente per paziente. Voci e
              compensi: {x.atti.join('; ')} (versione {x.catalogo}).
            </p>
          </section>
        </>
      )}
    </>
  );
}
