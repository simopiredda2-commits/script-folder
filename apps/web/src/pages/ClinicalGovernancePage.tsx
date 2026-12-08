import { Link, Navigate, useSearchParams } from 'react-router';
import { ErrorMessage, Loading, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { date, plural, studioToday } from '../lib/format';
import { useSession } from '../lib/session';
import { useApi } from '../lib/useApi';

type StatusKind = 'ok' | 'info' | 'warn' | 'err';

interface Indicator {
  id: string;
  titolo: string;
  codici: string | null;
  tipo: 'processo' | 'risultato' | 'conteggio' | 'qualita' | 'rendicontazione';
  cheCosaMisura: string;
  chiSiConta: string;
  suQualiAssistiti: string;
  periodo: string;
  fonte: string;
  autore: string;
  nota: string | null;
  daCompletare: string | null;
  formato: 'percentuale' | 'prevalenza';
  scala: number;
  soglie: { valore: number; etichetta: string }[];
  fasce: { finoA: number; testo: string; compenso: string | null }[];
  numeratore: number | null;
  denominatore: number | null;
  valore: number | null;
  stato: { tipo: StatusKind; testo: string } | null;
  aft: { mediana: number | null; insieme: number | null; medici: number } | null;
  /** I punti dell'indicatore, nelle aree con il punteggio (D365). */
  punti: { ottenuti: number; possibili: number; soglia: number } | null;
}

interface Score {
  totale: number;
  massimo: number;
  stato: { tipo: StatusKind; testo: string } | null;
  fasce: { da: number; a: number; individuali: string | null; gruppo: string | null }[];
  nomeGruppo: string | null;
  gruppo: {
    nome: string;
    media: number | null;
    medici: number;
    fascia: { da: number; a: number } | null;
  } | null;
}

interface Report {
  archivio: { id: string; nome: string };
  al: string;
  stagione: string;
  catalogo: string;
  assistiti: number;
  senzaScelta: number;
  aft: { nome: string; condivido: boolean; medici: number } | null;
  aree: {
    id: string;
    titolo: string;
    fonte: string;
    nota: string | null;
    indicatori: Indicator[];
    periodo: {
      dal: string;
      al: string;
      testo: string;
      gruppo: string;
      mediaAft: boolean;
      fonte: string;
    } | null;
    punteggio: Score | null;
    /** La scheda per paziente dell'area (D410): l'anno in corso e quando si manda. */
    scheda: { titolo: string; periodo: string; entroIl: string } | null;
  }[];
  scadenze: {
    id: string;
    titolo: string;
    entroIl: string | null;
    conteggio: string;
    fonte: string;
    avviso: boolean;
  }[];
}

const KIND: Record<Indicator['tipo'], string> = {
  processo: 'processo',
  risultato: 'risultato',
  conteggio: 'conteggio',
  qualita: 'qualità dei dati',
  rendicontazione: 'rendicontazione',
};

const STATUS: Record<StatusKind, { word: string; icon: 'fatto' | 'info' | 'avviso'; css: string }> =
  {
    ok: { word: 'Raggiunto', icon: 'fatto', css: 'esito-fatto' },
    info: { word: 'Informazione', icon: 'info', css: 'esito-info' },
    warn: { word: 'Attenzione', icon: 'avviso', css: 'esito-avviso' },
    err: { word: 'Da sistemare', icon: 'avviso', css: 'esito-errore' },
  };

const NB = ' ';
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** Le quote in percentuale intere; le prevalenze con un decimale. */
const pct = (v: number, formato: Indicator['formato']) =>
  `${formato === 'prevalenza' ? v.toFixed(1).replace('.', ',') : Math.round(v)}${NB}%`;

function Status({ s }: { s: { tipo: StatusKind; testo: string } }) {
  const k = STATUS[s.tipo];
  return (
    <span className={`governo-stato ${k.css}`}>
      <Icon name={k.icon} />
      <span>
        <span className="visivamente-nascosto">{k.word}: </span>
        {s.testo}
      </span>
    </span>
  );
}

/** La barra: il valore dell'archivio, le soglie della fonte e la mediana dell'AFT. */
function Bar({ i }: { i: Indicator }) {
  const at = (v: number) => `${Math.max(0, Math.min(100, (v / i.scala) * 100))}%`;
  const median = i.aft?.mediana ?? null;
  const label =
    `Valore ${pct(i.valore!, i.formato)}` +
    (median !== null ? `, mediana dell’AFT ${pct(median, i.formato)}` : '') +
    (i.soglie.length ? `, soglie: ${i.soglie.map((s) => s.etichetta).join(', ')}` : '');
  return (
    <>
      <div className="governo-barra" role="img" aria-label={label}>
        <span className="governo-riempimento" style={{ width: at(i.valore!) }} />
        {i.soglie.map((s) => (
          <span key={s.valore} className="governo-soglia" style={{ left: at(s.valore) }} />
        ))}
        {median !== null && <span className="governo-mediana" style={{ left: at(median) }} />}
      </div>
      {(i.soglie.length > 0 || i.scala !== 100) && (
        <p className="governo-scala" aria-hidden="true">
          {i.soglie.map((s) => s.etichetta).join(' · ')}
          {i.scala !== 100 ? `${i.soglie.length ? ' · ' : ''}scala da 0 a ${i.scala}${NB}%` : ''}
        </p>
      )}
    </>
  );
}

function HowCounted({ i, catalog }: { i: Indicator; catalog: string }) {
  return (
    <details className="governo-come">
      <summary>Come si conta</summary>
      <dl className="governo-definizione">
        <dt>Che cosa misura</dt>
        <dd>{i.cheCosaMisura}</dd>
        <dt>Chi si conta</dt>
        <dd>{i.chiSiConta}</dd>
        <dt>Su quali assistiti</dt>
        <dd>{i.suQualiAssistiti}</dd>
        <dt>Periodo</dt>
        <dd>{i.periodo}</dd>
        <dt>Fonte</dt>
        <dd>{i.fonte}</dd>
        <dt>Chi l’ha scritto</dt>
        <dd>{i.autore}</dd>
        <dt>Versione</dt>
        <dd className="codice">{catalog}</dd>
        {i.fasce.length > 0 && (
          <>
            <dt>Fasce</dt>
            <dd>
              {i.fasce.map((f) => `${f.testo}${f.compenso ? `: ${f.compenso}` : ''}`).join('; ')}
            </dd>
          </>
        )}
      </dl>
      {i.nota && <p className="tenue">{i.nota}</p>}
    </details>
  );
}

function IndicatorRow({ i, catalog }: { i: Indicator; catalog: string }) {
  const head = (
    <div className="governo-testa">
      <h3 className="governo-nome">
        {i.titolo}
        {i.codici && (
          <>
            {' '}
            <code className="codice">{i.codici}</code>
          </>
        )}
      </h3>
      {i.valore !== null ? (
        <span className="governo-valore">{pct(i.valore, i.formato)}</span>
      ) : (
        <span className="pillola">{KIND[i.tipo]}</span>
      )}
    </div>
  );
  if (i.daCompletare)
    return (
      <div className="governo-indicatore">
        {head}
        <p>
          <Status s={{ tipo: 'info', testo: `Da completare: ${i.daCompletare}` }} />
        </p>
        <HowCounted i={i} catalog={catalog} />
      </div>
    );
  const facts = [
    `${thousands(i.numeratore ?? 0)} su ${thousands(i.denominatore ?? 0)}`,
    i.aft?.mediana != null ? `mediana dell’AFT ${pct(i.aft.mediana, i.formato)}` : null,
    i.aft?.insieme != null ? `AFT nell’insieme ${pct(i.aft.insieme, i.formato)}` : null,
    i.punti
      ? `${i.punti.ottenuti} ${i.punti.ottenuti === 1 ? 'punto' : 'punti'} su ${i.punti.possibili}`
      : null,
  ].filter(Boolean);
  return (
    <div className="governo-indicatore">
      {head}
      <p className="governo-fatti">
        {facts.join(' · ')}
        {i.valore === null ? ' · nessun assistito da contare' : ''}
      </p>
      {i.valore !== null && <Bar i={i} />}
      {i.stato && (
        <p>
          <Status s={i.stato} />
        </p>
      )}
      <HowCounted i={i} catalog={catalog} />
    </div>
  );
}

const decimal = (n: number) => n.toFixed(1).replace('.', ',');

/**
 * Il punteggio di un'area che lo prevede (D365): il totale, la fascia, le fasce con gli importi
 * come li stampa la fonte (il programma non calcola euro) e la media del gruppo, se il periodo la
 * prevede e i medici che condividono sono almeno tre.
 */
function ScoreBox({ p, mediaAft }: { p: Score; mediaAft: boolean }) {
  const group = p.nomeGruppo ?? 'gruppo';
  const band = (da: number) => (p.gruppo?.fascia?.da === da ? ' (fascia della media)' : '');
  const g = p.gruppo;
  const groupLine = !mediaAft
    ? `Punteggio di gruppo (${group}): la media dei medici che ne fanno parte; il programma non ne conosce la composizione.`
    : !g
      ? `Punteggio di gruppo (${group}): la media si vede condividendo i conteggi.`
      : g.media === null
        ? `Punteggio di gruppo (${group}): servono almeno tre medici che condividono, con assistiti da contare (oggi ${g.medici}).`
        : `Punteggio di gruppo (${group}), ${g.nome}: media di ${g.medici} medici ${decimal(g.media)} punti, ${
            g.fascia ? `fascia da ${g.fascia.da} a ${g.fascia.a}` : 'nessuna fascia'
          }.`;
  return (
    <div className="governo-punteggio">
      <div className="governo-testa">
        <h3 className="governo-nome">Punteggio</h3>
        <span className="governo-valore">
          {thousands(p.totale)}
          {NB}su{NB}
          {thousands(p.massimo)}
        </span>
      </div>
      {p.stato && (
        <p>
          <Status s={p.stato} />
        </p>
      )}
      <table className="tabella governo-fasce">
        <caption>Fasce e importi come nella fonte</caption>
        <thead>
          <tr>
            <th scope="col">Punti</th>
            <th scope="col">Individuali</th>
            <th scope="col">{group.charAt(0).toUpperCase() + group.slice(1)}</th>
          </tr>
        </thead>
        <tbody>
          {p.fasce.map((f) => {
            const mine = p.totale >= f.da && p.totale <= f.a;
            return (
              <tr key={f.da} className={mine ? 'governo-fascia-mia' : undefined}>
                <td>
                  da {f.da} a {f.a}
                  {mine ? ' (la fascia del punteggio)' : ''}
                  {band(f.da)}
                </td>
                <td>{f.individuali ?? '—'}</td>
                <td>{f.gruppo ?? '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="governo-fatti">{groupLine}</p>
    </div>
  );
}

/**
 * I quattro numeri in cima, come nella bozza scelta (D360, proposta A), in forma generale: il nucleo
 * non nomina gli indicatori di una regione (D288), così i numeri vengono dagli stati del catalogo.
 */
function Figures({ r }: { r: Report }) {
  const all = r.aree.flatMap((a) => a.indicatori);
  const alerts = all.filter((i) => i.stato?.tipo === 'warn' || i.stato?.tipo === 'err');
  const open = all.filter((i) => i.daCompletare);
  const next = r.scadenze.find((d) => d.entroIl && d.entroIl >= r.al);
  const titles = (list: Indicator[]) => list.map((i) => i.titolo).join('; ');
  return (
    <div className="governo-cifre">
      <div>
        <b>{r.assistiti.toLocaleString('it-IT')}</b>
        <span className="governo-cifra-testo">
          {r.assistiti === 1 ? 'assistito in carico' : 'assistiti in carico'} al {date(r.al)}
        </span>
      </div>
      <div>
        <b>{alerts.length}</b>
        <span className="governo-cifra-testo">
          {alerts.length === 1 ? 'indicatore con un avviso' : 'indicatori con un avviso'}
        </span>
        {alerts.length > 0 && <Status s={{ tipo: 'warn', testo: titles(alerts) }} />}
      </div>
      <div>
        <b>{open.length}</b>
        <span className="governo-cifra-testo">
          {open.length === 1 ? 'indicatore da completare' : 'indicatori da completare'}
        </span>
        {open.length > 0 && <Status s={{ tipo: 'info', testo: titles(open) }} />}
      </div>
      {next && (
        <div>
          <b>{date(next.entroIl)}</b>
          <span className="governo-cifra-testo">prossima scadenza: {next.titolo}</span>
          {next.avviso && <Status s={{ tipo: 'warn', testo: 'Da sistemare prima dell’invio' }} />}
        </div>
      )}
    </div>
  );
}

function AftLine({ r }: { r: Report }) {
  if (!r.aft)
    return <p className="tenue">Il titolare non è in un’AFT nel programma: niente confronto.</p>;
  if (!r.aft.condivido)
    return (
      <p className="tenue">
        {r.aft.nome}: il confronto con l’AFT si vede condividendo i conteggi, nella pagina dell’AFT.
      </p>
    );
  return (
    <p className="tenue">
      {r.aft.nome}: {plural(r.aft.medici, 'medico condivide', 'medici condividono')} i conteggi
      {r.aft.medici < 3 ? '; il confronto si vede da tre medici.' : '.'}
    </p>
  );
}

/**
 * Governo clinico (D360, D361): per l'archivio e il giorno scelti, gli indicatori del catalogo
 * della regione in schede per area, con il valore, le soglie della fonte, la mediana dell'AFT se il
 * titolare condivide i conteggi, e le scadenze della rendicontazione. Solo numeri: nessun elenco
 * di pazienti. Lo leggono il titolare e la segreteria; archivio e giorno restano nell'indirizzo.
 */
export function ClinicalGovernancePage() {
  const { state } = useSession();
  const ownsArchive = state.status === 'ready' && !!state.me.archivio;
  const archives = useApi<{ archivi: { id: string; nome: string }[] }>(
    '/api/governo-clinico/archivi',
  );
  const [params, setParams] = useSearchParams();
  const list = archives.data?.archivi ?? [];
  const mine = state.status === 'ready' ? state.me.archivio?.id : undefined;
  const own =
    list.find((a) => a.id === params.get('archivio')) ??
    list.find((a) => a.id === mine) ??
    list[0] ??
    null;
  const al = /^\d{4}-\d{2}-\d{2}$/.test(params.get('al') ?? '') ? params.get('al')! : '';
  const query = al ? `?al=${al}` : '';
  const r = useApi<Report>(own ? `/api/archivi/${own.id}/governo-clinico${query}` : null);

  if (archives.loading && !archives.data) return <Loading what="archivi" />;
  if (archives.data && !own) return <Navigate to="/" replace />;
  if (!own) return <ErrorMessage error={archives.error} />;

  const go = (next: { archivio?: string; al?: string }) => {
    const archive = next.archivio ?? own.id;
    const day = next.al ?? al;
    setParams(
      { ...(list.length > 1 ? { archivio: archive } : {}), ...(day ? { al: day } : {}) },
      { replace: true },
    );
  };
  const x = r.data;

  return (
    <>
      <PageHeader
        title="Governo clinico"
        trail={
          ownsArchive ? (
            <>
              <Link to="/archivio?sezione=governo">Archivio</Link> <span aria-hidden="true">/</span>{' '}
              <span>Governo clinico</span>
            </>
          ) : undefined
        }
      />
      <section className="riquadro" aria-labelledby="titolo-governo-periodo">
        <h2 id="titolo-governo-periodo">Archivio e giorno</h2>
        <div className="campi-in-riga">
          {list.length > 1 && (
            <div className="campo">
              <label htmlFor="governo-archivio">Archivio</label>
              <select
                id="governo-archivio"
                value={own.id}
                onChange={(e) => go({ archivio: e.target.value })}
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
            <label htmlFor="governo-al">Situazione al</label>
            <input
              id="governo-al"
              type="date"
              value={al || x?.al || ''}
              max={studioToday()}
              onChange={(e) => e.target.value && go({ al: e.target.value })}
            />
          </div>
        </div>
        <div className="azioni">
          <a
            className="pulsante"
            href={`/api/archivi/${own.id}/governo-clinico/esportazione${query}`}
            download
          >
            <Icon name="archivio" /> <span>Scarica il CSV per l’ASL</span>
          </a>
        </div>
        <p className="aiuto">
          Il CSV ha una riga per indicatore, con i numeri, la fonte e la versione del catalogo:
          nessun nome di paziente.
        </p>
      </section>

      {r.loading && !x && <Loading what="conteggi" />}
      <ErrorMessage error={r.error} />
      {x && (
        <>
          <p role="status">
            Al {date(x.al)}: {plural(x.assistiti, 'assistito in carico', 'assistiti in carico')}{' '}
            nell’archivio {x.archivio.nome}.
            {x.senzaScelta > 0 &&
              ` ${plural(x.senzaScelta, 'paziente', 'pazienti')} dell’archivio senza una scelta in corso (revocati o senza scelta registrata) non ${x.senzaScelta === 1 ? 'entra' : 'entrano'} nei conteggi.`}
          </p>
          <AftLine r={x} />
          <Figures r={x} />
          <p className="governo-legenda" aria-label="Come leggere le barre">
            <span>
              <i className="governo-legenda-valore" />
              valore dell’archivio
            </span>
            <span>
              <i className="governo-legenda-mediana" />
              mediana dei medici dell’AFT
            </span>
            <span>
              <i className="governo-legenda-soglia" />
              soglia o obiettivo della fonte
            </span>
          </p>
          <div className="governo-griglia">
            {x.aree.map((area) => (
              <section
                key={area.id}
                className="riquadro governo-area"
                aria-labelledby={`governo-area-${area.id}`}
              >
                <h2 id={`governo-area-${area.id}`}>{area.titolo}</h2>
                <p className="governo-fonte">{area.fonte}</p>
                {area.periodo && (
                  <p className="governo-fatti">
                    Periodo {area.periodo.testo}; gruppo: {area.periodo.gruppo} (
                    {area.periodo.fonte}).
                  </p>
                )}
                {area.punteggio && (
                  <ScoreBox p={area.punteggio} mediaAft={area.periodo?.mediaAft ?? false} />
                )}
                {area.scheda && (
                  <p className="governo-fatti">
                    <Link
                      to={`/archivio/governo-clinico/scheda/${area.id}${list.length > 1 ? `?archivio=${own.id}` : ''}`}
                    >
                      {area.scheda.titolo}
                    </Link>
                    : anno {area.scheda.periodo}, da mandare entro il {date(area.scheda.entroIl)}.
                  </p>
                )}
                {area.indicatori.length ? (
                  area.indicatori.map((i) => <IndicatorRow key={i.id} i={i} catalog={x.catalogo} />)
                ) : (
                  <p className="tenue">
                    Per la stagione {x.stagione} il catalogo non ha indicatori.
                  </p>
                )}
                {area.nota && <p className="governo-nota">{area.nota}</p>}
              </section>
            ))}
            <section className="riquadro governo-area" aria-labelledby="governo-scadenze">
              <h2 id="governo-scadenze">Scadenze della rendicontazione</h2>
              <p className="governo-fonte">Invii di atti già registrati, con i conteggi.</p>
              <ul className="governo-scadenze">
                {x.scadenze.map((d) => (
                  <li key={d.id}>
                    <span className="governo-quando">
                      {d.entroIl ? date(d.entroIl) : 'da completare'}
                    </span>
                    <span>
                      <strong>{d.titolo}</strong>
                      <small>
                        {d.conteggio}
                        {d.entroIl && d.entroIl < x.al ? ' · scadenza passata' : ''}
                      </small>
                      <small>{d.fonte}</small>
                    </span>
                    {d.avviso && (
                      <Status s={{ tipo: 'warn', testo: 'Da sistemare prima dell’invio' }} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <p className="aiuto">
            Solo conteggi: nessun elenco di pazienti. Gli indicatori vengono da atti pubblici o, per
            la completezza della cartella, dal programma; misurano, non suggeriscono diagnosi né
            terapie. Catalogo {x.catalogo}.
          </p>
        </>
      )}
    </>
  );
}
