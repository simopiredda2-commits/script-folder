import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { ConfirmQuestion, ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { api, ApiError } from '../lib/api';
import { date, dateTime, plural } from '../lib/format';
import { useSession } from '../lib/session';
import { useApi } from '../lib/useApi';

type Which = 'corrente' | 'precedente';

interface Column {
  id: string;
  tipo: string;
  titolo: string;
  colonna: string;
  nota: string | null;
  aMano: boolean;
  lunghezza: number | null;
}

interface Value {
  valore: string | null;
  unita: string | null;
  data: string | null;
}

interface SheetPatient {
  paziente: string;
  cognome: string;
  nome: string;
  codiceFiscale: string;
  nascita: string;
  valori: Record<string, Value>;
  mancanti: string[];
  inviato: { il: string; protocollo: string | null } | null;
}

interface Sending {
  id: string;
  esito: 'sending' | 'accepted' | 'rejected' | 'unreachable' | 'no_answer';
  protocollo: string | null;
  messaggio: string | null;
  pazienti: number;
  ambiente: string;
  inviatoDa: string;
  iniziatoIl: string;
  finitoIl: string | null;
}

export interface Sheet {
  area: string;
  titolo: string;
  fonte: string;
  nota: string | null;
  catalogo: string;
  periodo: { dal: string; al: string; testo: string; gruppo: string; quale: Which };
  entroIl: string;
  al: string;
  testata: (Column & { valore: string | null })[];
  campi: Column[];
  pazienti: SheetPatient[];
  invii: Sending[];
  soloNonRiservate: boolean;
  puoInviare: boolean;
  invio: { portale: string; ambiente: string; attivo: boolean; credenziali: string } | null;
}

const OUTCOME: Record<Sending['esito'], string> = {
  sending: 'In corso',
  accepted: 'Accolta dal portale',
  rejected: 'Rifiutata dal portale',
  unreachable: 'Portale non raggiungibile',
  no_answer: 'Senza risposta: non si sa se è arrivata',
};

const failure = (err: unknown) =>
  err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile');

/**
 * Scheda per paziente del governo clinico (D410): oggi quella della gestione integrata del diabete
 * (allegato A1). Una riga per paziente con l'ultimo valore dell'anno della scheda e il giorno, i
 * dati che mancano segnati, i campi a mano; il medico titolare sceglie i pazienti e manda la
 * scheda al portale con le credenziali del progetto. Il programma riporta e non giudica i valori.
 */
export function IntegratedCareSheetPage() {
  const { area = '' } = useParams();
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
  const which: Which = params.get('periodo') === 'precedente' ? 'precedente' : 'corrente';
  const base = own ? `/api/archivi/${own.id}/governo-clinico/schede/${area}` : null;
  const s = useApi<Sheet>(base ? `${base}?periodo=${which}` : null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  // Solo quello che si scrive nella testata: il resto viene dalla scheda caricata, così una
  // scheda ricaricata (dopo un campo salvato o un invio) non cancella quello che si sta scrivendo.
  const [header, setHeader] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [sendError, setSendError] = useState<ApiError | null>(null);
  const result = useRef<HTMLDivElement>(null);
  const x = s.data;

  const loadedHeader = useMemo(
    () =>
      Object.fromEntries(
        (x?.testata ?? []).filter((h) => h.aMano).map((h) => [h.id, h.valore ?? '']),
      ),
    [x],
  );

  // Una scheda ricaricata tiene scelti solo i pazienti che ci sono ancora.
  useEffect(() => {
    if (!x) return;
    setChosen((old) => new Set(x.pazienti.map((p) => p.paziente).filter((id) => old.has(id))));
  }, [x]);

  if (archives.loading && !archives.data) return <Loading what="archivi" />;
  if (archives.data && !own) return <Navigate to="/" replace />;
  if (!own || !base) return <ErrorMessage error={archives.error} />;

  const go = (next: { archivio?: string; periodo?: Which }) => {
    setSent(null);
    setSendError(null);
    setConfirming(false);
    setChosen(new Set());
    setHeader({});
    setParams(
      {
        ...(list.length > 1 ? { archivio: next.archivio ?? own.id } : {}),
        ...((next.periodo ?? which) === 'precedente' ? { periodo: 'precedente' } : {}),
      },
      { replace: true },
    );
  };
  const toggle = (id: string) =>
    setChosen((old) => {
      const n = new Set(old);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const notSent = x?.pazienti.filter((p) => !p.inviato).map((p) => p.paziente) ?? [];
  const canSend = !!x?.puoInviare && !!x.invio?.attivo;

  async function send() {
    setBusy(true);
    setSent(null);
    setSendError(null);
    setConfirming(false);
    try {
      const r = await api<{
        esito: Sending['esito'];
        protocollo: string | null;
        pazienti: number;
        messaggio: string | null;
      }>(`${base}/invii`, {
        method: 'POST',
        body: { periodo: which, pazienti: [...chosen], testata: { ...loadedHeader, ...header } },
      });
      setSent(
        r.esito === 'accepted'
          ? `Scheda inviata: ${plural(r.pazienti, 'paziente', 'pazienti')}, protocollo ${r.protocollo}.`
          : `Scheda non accolta: ${OUTCOME[r.esito].toLowerCase()}${r.messaggio ? ` (${r.messaggio})` : ''}.`,
      );
      if (r.esito === 'accepted') setChosen(new Set());
    } catch (err) {
      setSendError(failure(err));
    } finally {
      setBusy(false);
      s.reload();
      result.current?.focus();
    }
  }

  return (
    <>
      <PageHeader
        title={x?.titolo ?? 'Scheda dei pazienti'}
        trail={
          ownsArchive ? (
            <>
              <Link to="/archivio?sezione=governo">Archivio</Link> <span aria-hidden="true">/</span>{' '}
              <Link to="/archivio/governo-clinico">Governo clinico</Link>{' '}
              <span aria-hidden="true">/</span> <span>Scheda dei pazienti</span>
            </>
          ) : (
            <Link to="/archivio/governo-clinico">Governo clinico</Link>
          )
        }
      />
      <section className="riquadro" aria-labelledby="titolo-scheda-periodo">
        <h2 id="titolo-scheda-periodo">Archivio e anno</h2>
        <div className="campi-in-riga">
          {list.length > 1 && (
            <div className="campo">
              <label htmlFor="scheda-archivio">Archivio</label>
              <select
                id="scheda-archivio"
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
          <div className="campo">
            <label htmlFor="scheda-periodo">Anno della scheda</label>
            <select
              id="scheda-periodo"
              value={which}
              onChange={(e) => go({ periodo: e.target.value as Which })}
            >
              <option value="corrente">Quello in corso</option>
              <option value="precedente">Quello prima</option>
            </select>
          </div>
        </div>
        <div className="azioni">
          <a className="pulsante" href={`${base}/esportazione?periodo=${which}`} download>
            <Icon name="archivio" /> <span>Scarica il CSV della scheda</span>
          </a>
        </div>
        {x && (
          <>
            <p className="governo-fatti">
              Anno {x.periodo.testo}; gruppo: {x.periodo.gruppo}. Si manda entro il{' '}
              {date(x.entroIl)}. Valori fino al {date(x.al)}.
            </p>
            <p className="governo-fonte">{x.fonte}</p>
            {x.nota && <p className="aiuto">{x.nota}</p>}
          </>
        )}
      </section>

      {s.loading && !x && <Loading what="dati della scheda" />}
      <ErrorMessage error={s.error} />
      {x && (
        <>
          {x.soloNonRiservate && (
            <Notice kind="info">
              Le voci riservate non si vedono: i pazienti e i valori che dipendono da quelle voci li
              vede solo il medico.
            </Notice>
          )}
          <section className="riquadro" aria-labelledby="titolo-scheda-testata">
            <h2 id="titolo-scheda-testata">Testata</h2>
            <div className="campi-in-riga">
              {x.testata.map((h) =>
                h.aMano ? (
                  <div className="campo" key={h.id}>
                    <label htmlFor={`scheda-testata-${h.id}`}>{h.titolo}</label>
                    <input
                      id={`scheda-testata-${h.id}`}
                      maxLength={h.lunghezza ?? undefined}
                      value={header[h.id] ?? loadedHeader[h.id] ?? ''}
                      onChange={(e) => setHeader((o) => ({ ...o, [h.id]: e.target.value }))}
                    />
                  </div>
                ) : (
                  <p className="campo" key={h.id}>
                    <span className="etichetta">{h.titolo}</span> {h.valore ?? '—'}
                  </p>
                ),
              )}
            </div>
            <p className="aiuto">
              Il medico e il numero degli assistiti li scrive il programma; gli altri campi restano
              per gli invii dopo.
            </p>
          </section>

          <section className="riquadro" aria-labelledby="titolo-scheda-pazienti">
            <h2 id="titolo-scheda-pazienti">
              Pazienti: {plural(x.pazienti.length, 'paziente', 'pazienti')}
            </h2>
            {x.pazienti.length === 0 ? (
              <p className="tenue">Nessun paziente in gestione integrata in questo anno.</p>
            ) : (
              <div className="tabella-scorrevole">
                <table className="tabella tabella-scheda">
                  <thead>
                    <tr>
                      {x.puoInviare && <th scope="col">Scelto</th>}
                      <th scope="col">Paziente</th>
                      {x.campi.map((c) => (
                        <th scope="col" key={c.id} title={c.nota ?? undefined}>
                          {c.titolo}
                        </th>
                      ))}
                      <th scope="col">Inviata</th>
                    </tr>
                  </thead>
                  <tbody>
                    {x.pazienti.map((p) => (
                      <tr key={p.paziente}>
                        {x.puoInviare && (
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Scegli ${p.cognome} ${p.nome}`}
                              checked={chosen.has(p.paziente)}
                              onChange={() => toggle(p.paziente)}
                            />
                          </td>
                        )}
                        <th scope="row">
                          <Link to={`/pazienti/${p.paziente}`}>
                            {p.cognome} {p.nome}
                          </Link>
                          <br />
                          <span className="codice">{p.codiceFiscale}</span>
                        </th>
                        {x.campi.map((c) =>
                          c.aMano ? (
                            <td key={c.id}>
                              <ManualValue
                                base={base}
                                patient={p}
                                column={c}
                                onSaved={() => s.reload()}
                              />
                            </td>
                          ) : (
                            <td key={c.id}>
                              <CellValue v={p.valori[c.id]} />
                            </td>
                          ),
                        )}
                        <td>
                          {p.inviato ? (
                            <>
                              <Icon name="fatto" /> {date(p.inviato.il)}
                              {p.inviato.protocollo && (
                                <>
                                  <br />
                                  <span className="codice">{p.inviato.protocollo}</span>
                                </>
                              )}
                            </>
                          ) : (
                            'No'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="riquadro" aria-labelledby="titolo-scheda-invio">
            <h2 id="titolo-scheda-invio">Invio al portale</h2>
            {!x.invio ? (
              <p className="tenue">
                La regione dello studio non ha un portale per questa scheda: si scarica il CSV.
              </p>
            ) : !x.invio.attivo ? (
              <Notice kind="avviso">
                L’invio a {x.invio.portale} non è ancora collegato: si completa quando l’ente darà
                le specifiche. Intanto la scheda si scarica in CSV.
              </Notice>
            ) : !x.puoInviare ? (
              <p className="tenue">La scheda la manda il medico titolare dell’archivio.</p>
            ) : (
              <>
                <p>
                  {plural(chosen.size, 'paziente scelto', 'pazienti scelti')} di {x.pazienti.length}
                  . Si manda a {x.invio.portale} con le credenziali del progetto (
                  <Link to="/profilo/credenziali">Credenziali dei servizi</Link>).
                </p>
                <div className="azioni">
                  <button
                    type="button"
                    className="pulsante"
                    disabled={busy || notSent.length === 0}
                    onClick={() => setChosen(new Set(notSent))}
                  >
                    <span>Scegli i non inviati ({notSent.length})</span>
                  </button>
                  <button
                    type="button"
                    className="pulsante"
                    disabled={busy || chosen.size === 0}
                    onClick={() => setChosen(new Set())}
                  >
                    <span>Togli la scelta</span>
                  </button>
                  {!confirming && (
                    <button
                      type="button"
                      className="pulsante pulsante-primario"
                      disabled={busy || chosen.size === 0 || !canSend}
                      onClick={() => setConfirming(true)}
                    >
                      <Icon name="firma" /> <span>Manda la scheda</span>
                    </button>
                  )}
                </div>
                {confirming && (
                  <ConfirmQuestion
                    label="Conferma dell’invio della scheda"
                    yes="Sì, manda"
                    busy={busy}
                    onYes={() => void send()}
                    onBack={() => setConfirming(false)}
                  >
                    Mandare a {x.invio.portale} la scheda dell’anno {x.periodo.testo} con{' '}
                    {plural(chosen.size, 'paziente', 'pazienti')}?
                  </ConfirmQuestion>
                )}
              </>
            )}
            <div ref={result} tabIndex={-1}>
              {sent && <Notice kind="fatto">{sent}</Notice>}
              <ErrorMessage error={sendError} />
            </div>
            {x.invii.length > 0 && (
              <>
                <h3>Invii dell’anno</h3>
                <ul className="elenco-semplice">
                  {x.invii.map((i) => (
                    <li key={i.id}>
                      <Icon name={i.esito === 'accepted' ? 'fatto' : 'avviso'} />{' '}
                      {dateTime(i.iniziatoIl)}: {OUTCOME[i.esito]}
                      {i.protocollo ? `, protocollo ${i.protocollo}` : ''},{' '}
                      {plural(i.pazienti, 'paziente', 'pazienti')}
                      {i.messaggio ? ` (${i.messaggio})` : ''} · {i.inviatoDa}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </>
      )}
    </>
  );
}

/** Il valore con l'unità e il giorno; quello che manca si dice, con il simbolo e la parola. */
function CellValue({ v }: { v: Value | undefined }) {
  if (!v?.valore)
    return (
      <span className="scheda-manca">
        <Icon name="avviso" /> manca
      </span>
    );
  return (
    <>
      {v.valore}
      {v.unita ? ` ${v.unita}` : ''}
      {v.data && (
        <>
          <br />
          <span className="tenue">{date(v.data)}</span>
        </>
      )}
    </>
  );
}

/** Un campo a mano, come il CAD: si salva uscendo dal campo; vuoto, si toglie. */
function ManualValue({
  base,
  patient,
  column,
  onSaved,
}: {
  base: string;
  patient: SheetPatient;
  column: Column;
  onSaved: () => void;
}) {
  const saved = patient.valori[column.id]?.valore ?? '';
  // Quello scritto resta finché il valore salvato è quello da cui si è partiti: una scheda
  // ricaricata non lo cancella, e dopo il salvataggio si vede il valore del servizio.
  const [edited, setEdited] = useState<{ on: string; text: string } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const value = edited?.on === saved ? edited.text : saved;
  const id = `scheda-${column.id}-${patient.paziente}`;
  async function save() {
    if (value.trim() === saved) return;
    setError(null);
    try {
      await api(`${base}/pazienti/${patient.paziente}`, {
        method: 'PUT',
        body: { campo: column.id, valore: value },
      });
      onSaved();
    } catch (err) {
      setError(failure(err));
    }
  }
  return (
    <>
      <label className="visivamente-nascosto" htmlFor={id}>
        {column.titolo} di {patient.cognome} {patient.nome}
      </label>
      <input
        id={id}
        maxLength={column.lunghezza ?? undefined}
        value={value}
        onChange={(e) => setEdited({ on: saved, text: e.target.value })}
        onBlur={() => void save()}
      />
      <ErrorMessage error={error} />
    </>
  );
}
