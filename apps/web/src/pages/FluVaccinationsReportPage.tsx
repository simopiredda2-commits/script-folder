import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { ErrorMessage, Loading, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import type { InfluenzaCatalog } from '../lib/clinical';
import { date, plural } from '../lib/format';
import { useSession } from '../lib/session';
import { useApi } from '../lib/useApi';

interface Vaccinated {
  voce: string;
  paziente: string;
  data: string;
  cognome: string;
  nome: string;
  codiceFiscale: string;
  dataNascita: string;
  eta: number;
  vaccino: string;
  aic: string | null;
  lotto: string | null;
  categoria: string | null;
  descrizioneCategoria: string | null;
  categoriaMancante: boolean;
}

interface FluList {
  stagione: string;
  catalogo: string;
  atti: string[];
  inizio: string | null;
  registrazione: string | null;
  elenco: {
    contenuto: string;
    canale: string;
    compenso: string;
    fonte: string;
    atto: string;
    categoriaFinoAAnni: number | null;
    entroIl: string | null;
  } | null;
  vaccinati: Vaccinated[];
  senzaStagione: {
    voce: string;
    paziente: string;
    data: string;
    cognome: string;
    nome: string;
    vaccino: string;
  }[];
  categorieMancanti: number;
  /** Chi guarda non vede le vaccinazioni riservate (la segreteria). */
  soloNonRiservate: boolean;
  formati: { id: string; titolo: string; fonte: string }[];
}

/**
 * Vaccinati contro l'influenza di una stagione (D354): le vaccinazioni con la stagione scritta,
 * dell'archivio in cui era il paziente quando è stato vaccinato, con la data di nascita e la
 * categoria scelta dal medico. Che cosa chiede l'accordo della regione (contenuto, scadenza,
 * compenso) viene dal catalogo, non dalla pagina. CSV nei formati dei dati. Lo leggono il titolare
 * e la segreteria. Stagione e archivio restano nell'indirizzo.
 */
export function FluVaccinationsReportPage() {
  const { state } = useSession();
  const ownsArchive = state.status === 'ready' && !!state.me.archivio;
  const archives = useApi<{ archivi: { id: string; nome: string }[] }>(
    '/api/vaccinazioni-antinfluenzali/archivi',
  );
  const catalog = useApi<InfluenzaCatalog>('/api/antinfluenzale/catalogo');
  const [params, setParams] = useSearchParams();
  const [format, setFormat] = useState('elenco-vaccinati');
  const seasons = catalog.data?.stagioni.map((s) => s.stagione) ?? [];
  const stagione = seasons.includes(params.get('stagione') ?? '')
    ? params.get('stagione')!
    : (seasons[0] ?? null);
  const list = archives.data?.archivi ?? [];
  const mine = state.status === 'ready' ? state.me.archivio?.id : undefined;
  const own =
    list.find((a) => a.id === params.get('archivio')) ??
    list.find((a) => a.id === mine) ??
    list[0] ??
    null;
  const r = useApi<FluList>(
    own && stagione
      ? `/api/archivi/${own.id}/vaccinazioni-antinfluenzali?stagione=${stagione}`
      : null,
  );

  if ((archives.loading && !archives.data) || (catalog.loading && !catalog.data))
    return <Loading what="archivi" />;
  if (archives.data && !own) return <Navigate to="/" replace />;
  if (!own || !catalog.data) return <ErrorMessage error={archives.error ?? catalog.error} />;

  const go = (season: string, archive = own.id) =>
    setParams(
      { stagione: season, ...(list.length > 1 ? { archivio: archive } : {}) },
      { replace: true },
    );
  const x = r.data;

  return (
    <>
      <PageHeader
        title="Vaccinazioni antinfluenzali"
        trail={
          ownsArchive ? (
            <>
              <Link to="/archivio?sezione=antinfluenzale">Archivio</Link>{' '}
              <span aria-hidden="true">/</span> <span>Vaccinazioni antinfluenzali</span>
            </>
          ) : undefined
        }
      />
      <section className="riquadro" aria-labelledby="titolo-stagione-influenza">
        <h2 id="titolo-stagione-influenza">Stagione</h2>
        <div className="campi-in-riga">
          {list.length > 1 && (
            <div className="campo">
              <label htmlFor="influenza-archivio">Archivio</label>
              <select
                id="influenza-archivio"
                value={own.id}
                onChange={(e) => stagione && go(stagione, e.target.value)}
              >
                {list.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="campo campo-stretto">
            <label htmlFor="influenza-stagione">Stagione</label>
            <select
              id="influenza-stagione"
              value={stagione ?? ''}
              onChange={(e) => go(e.target.value)}
            >
              {seasons.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="aiuto">
          Nell’elenco entrano le vaccinazioni con la stagione antinfluenzale scritta nella voce,
          dell’archivio in cui era il paziente quando è stato vaccinato. La categoria la sceglie il
          medico nella voce; per correggerla si annulla la voce e se ne scrive una nuova.
        </p>
      </section>

      {r.loading && !x && <Loading what="vaccinazioni" />}
      <ErrorMessage error={r.error} />
      {x && (
        <>
          <p role="status">
            Stagione {x.stagione}: {plural(x.vaccinati.length, 'vaccinato', 'vaccinati')}
            {x.categorieMancanti > 0
              ? `, ${plural(x.categorieMancanti, 'categoria da scegliere', 'categorie da scegliere')}`
              : ''}
            .
          </p>
          {x.elenco && (
            <section className="riquadro" aria-labelledby="titolo-elenco-regione">
              <h2 id="titolo-elenco-regione">Che cosa chiede l’accordo</h2>
              <p>
                {x.elenco.entroIl ? <strong>Entro il {date(x.elenco.entroIl)}. </strong> : null}
                {x.elenco.contenuto} ({x.elenco.fonte})
              </p>
              <p className="aiuto">
                {x.elenco.canale}. {x.elenco.compenso}
              </p>
              {x.registrazione && (
                <p className="aiuto">
                  {x.inizio ? `Inizio della campagna per i medici: ${date(x.inizio)}. ` : ''}
                  {x.registrazione}
                </p>
              )}
            </section>
          )}
          <section className="riquadro" aria-labelledby="titolo-vaccinati">
            <h2 id="titolo-vaccinati">Vaccinati della stagione</h2>
            {x.vaccinati.length === 0 ? (
              <p className="tenue">Nessuna vaccinazione con questa stagione.</p>
            ) : (
              <div className="tabella-scorrevole">
                <table className="tabella tabella-rendicontazione">
                  <caption>Vaccinati della stagione {x.stagione}, per cognome</caption>
                  <thead>
                    <tr>
                      <th scope="col">Assistito</th>
                      <th scope="col">Data di nascita</th>
                      <th scope="col">Vaccinato il</th>
                      <th scope="col" className="numero">
                        Età
                      </th>
                      <th scope="col">Vaccino e lotto</th>
                      <th scope="col">Categoria</th>
                    </tr>
                  </thead>
                  <tbody>
                    {x.vaccinati.map((v) => (
                      <tr key={v.voce}>
                        <td>
                          <Link to={`/pazienti/${v.paziente}/voci?tipo=vaccinazione`}>
                            {v.cognome} {v.nome}
                          </Link>
                          <div className="codice tenue">{v.codiceFiscale}</div>
                        </td>
                        <td>{date(v.dataNascita)}</td>
                        <td>{date(v.data)}</td>
                        <td className="numero">{v.eta}</td>
                        <td>
                          {v.vaccino}
                          {v.lotto ? <div className="codice tenue">lotto {v.lotto}</div> : null}
                        </td>
                        <td>
                          {v.categoria ? (
                            <>
                              <span className="codice">{v.categoria}</span>
                              {v.descrizioneCategoria ? (
                                <div className="tenue">{v.descrizioneCategoria}</div>
                              ) : null}
                            </>
                          ) : v.categoriaMancante ? (
                            <span className="esito-avviso">
                              <Icon name="avviso" /> Da scegliere: l’accordo la chiede a quest’età
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {x.soloNonRiservate && (
              <p className="aiuto">
                Le vaccinazioni segnate come riservate qui non ci sono: le vede solo il medico, che
                manda l’elenco.
              </p>
            )}
            <div className="campi-in-riga">
              <div className="campo">
                <label htmlFor="influenza-formato">Formato del CSV</label>
                <select
                  id="influenza-formato"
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
                href={`/api/archivi/${own.id}/vaccinazioni-antinfluenzali/esportazione?stagione=${x.stagione}&formato=${format}`}
                download
              >
                <Icon name="archivio" /> <span>Scarica l’elenco in CSV</span>
              </a>
            </div>
            <p className="aiuto">
              {x.formati.find((f) => f.id === format)?.fonte}. Ogni scaricamento resta nel registro
              degli accessi, paziente per paziente. Categorie: {x.atti.join('; ')} (versione{' '}
              {x.catalogo}).
            </p>
          </section>
          {x.senzaStagione.length > 0 && (
            <section className="riquadro" aria-labelledby="titolo-senza-stagione">
              <h2 id="titolo-senza-stagione">
                <Icon name="avviso" /> Vaccini antinfluenzali senza la stagione
              </h2>
              <p>
                Queste vaccinazioni hanno un vaccino antinfluenzale (ATC J07BB) nei mesi della
                stagione, ma senza la stagione scritta: nell’elenco non ci sono.
              </p>
              <ul className="elenco-semplice">
                {x.senzaStagione.map((v) => (
                  <li key={v.voce}>
                    <Link to={`/pazienti/${v.paziente}/voci?tipo=vaccinazione`}>
                      {v.cognome} {v.nome}
                    </Link>
                    , {date(v.data)}: {v.vaccino}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}
