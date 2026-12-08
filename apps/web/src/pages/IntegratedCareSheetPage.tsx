import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
  /** La testata della scheda del portale o gli esami (D416); nessuna nella testata dell'invio. */
  sezione: 'paziente' | 'esami' | null;
  facoltativo: boolean;
  aMano: boolean;
  formato: 'testo' | 'data' | 'si_no' | 'scelta' | null;
  lunghezza: number | null;
  scelte: string[] | null;
  conData: boolean;
  unitaPortale: string[] | null;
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
  segnalazioni: { campo: string; testo: string }[];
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
 * (allegato A1), con i campi della scheda del portale (D411, D416). Una riga per paziente con
 * quello che manca e i valori da guardare; la scheda del paziente, in due parti come nel portale,
 * con l'ultimo valore dell'anno e il giorno e i campi a mano. Il medico titolare sceglie i pazienti
 * e manda la scheda al portale con le credenziali del progetto, e conferma i valori da guardare.
 * Il programma riporta e non giudica i valori.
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
  const [open, setOpen] = useState<string | null>(null);
  const result = useRef<HTMLDivElement>(null);
  const sheetTitle = useRef<HTMLHeadingElement>(null);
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
  // La scheda del paziente aperta prende il fuoco; ricaricata dopo un salvataggio, no.
  useEffect(() => {
    if (open) sheetTitle.current?.focus();
  }, [open]);

  if (archives.loading && !archives.data) return <Loading what="archivi" />;
  if (archives.data && !own) return <Navigate to="/" replace />;
  if (!own || !base) return <ErrorMessage error={archives.error} />;

  const go = (next: { archivio?: string; periodo?: Which }) => {
    setSent(null);
    setSendError(null);
    setConfirming(false);
    setChosen(new Set());
    setHeader({});
    setOpen(null);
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
  // I pazienti scelti con valori da guardare: il medico li conferma con l'invio (D416).
  const flagged =
    x?.pazienti.filter((p) => chosen.has(p.paziente) && p.segnalazioni.length > 0).length ?? 0;
  const titles = new Map((x?.campi ?? []).map((c) => [c.id, c.titolo]));
  const openPatient = x?.pazienti.find((p) => p.paziente === open) ?? null;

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
        body: {
          periodo: which,
          pazienti: [...chosen],
          testata: { ...loadedHeader, ...header },
          confermaControlli: flagged > 0,
        },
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
              <>
                <p className="aiuto">
                  Si apre la scheda di un paziente per vedere i valori e scrivere quelli a mano.
                  Manca solo quello che l’atto chiede; i valori da guardare sono un controllo
                  formale, prima dell’invio.
                </p>
                <div className="tabella-scorrevole">
                  <table className="tabella tabella-scheda">
                    <thead>
                      <tr>
                        {x.puoInviare && <th scope="col">Scelto</th>}
                        <th scope="col">Paziente</th>
                        <th scope="col">Manca</th>
                        <th scope="col">Da guardare</th>
                        <th scope="col">Inviata</th>
                        <th scope="col">Scheda</th>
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
                          <td>
                            {p.mancanti.length ? (
                              <>
                                <span className="scheda-manca">
                                  <Icon name="avviso" /> manca
                                </span>{' '}
                                {p.mancanti.map((id) => titles.get(id) ?? id).join(', ')}
                              </>
                            ) : (
                              'Niente'
                            )}
                          </td>
                          <td>
                            {p.segnalazioni.length ? (
                              <span className="scheda-manca">
                                <Icon name="avviso" />{' '}
                                {plural(p.segnalazioni.length, 'valore', 'valori')}
                              </span>
                            ) : (
                              'Nessuno'
                            )}
                          </td>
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
                          <td>
                            <button
                              type="button"
                              className="pulsante"
                              aria-expanded={open === p.paziente}
                              aria-controls="scheda-del-paziente"
                              aria-label={`${open === p.paziente ? 'Chiudi' : 'Apri'} la scheda di ${p.cognome} ${p.nome}`}
                              onClick={() => setOpen(open === p.paziente ? null : p.paziente)}
                            >
                              <span>{open === p.paziente ? 'Chiudi' : 'Apri'}</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {openPatient && (
            <section
              className="riquadro"
              id="scheda-del-paziente"
              aria-labelledby="titolo-scheda-del-paziente"
            >
              <h2 id="titolo-scheda-del-paziente" ref={sheetTitle} tabIndex={-1}>
                Scheda di {openPatient.cognome} {openPatient.nome}
              </h2>
              <p className="aiuto">
                Quello che la cartella ha si prende dalla cartella e si corregge in cartella; il
                resto si scrive qui, e resta per gli invii dopo. Il programma non converte le unità
                e non calcola BMI, colesterolo LDL e rischio cardiovascolare.
              </p>
              <PatientSheet
                key={openPatient.paziente}
                base={base}
                columns={x.campi}
                patient={openPatient}
                onSaved={() => s.reload()}
              />
            </section>
          )}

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
                    {flagged > 0 &&
                      ` Per ${plural(flagged, 'paziente', 'pazienti')} ci sono valori da guardare: partono come sono.`}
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

const SECTIONS = [
  { id: 'paziente', titolo: 'Dati del paziente' },
  { id: 'esami', titolo: 'Esami' },
] as const;

/** La scheda del paziente in due parti, come nel portale: i dati del paziente e gli esami. */
function PatientSheet({
  base,
  columns,
  patient,
  onSaved,
}: {
  base: string;
  columns: Column[];
  patient: SheetPatient;
  onSaved: () => void;
}) {
  const checks = (id: string) =>
    patient.segnalazioni.filter((x) => x.campo === id).map((x) => x.testo);
  return (
    <>
      {SECTIONS.map((sec) => (
        <div key={sec.id}>
          <h3 id={`titolo-scheda-${sec.id}`}>{sec.titolo}</h3>
          <div className="tabella-scorrevole">
            <table className="tabella tabella-scheda" aria-labelledby={`titolo-scheda-${sec.id}`}>
              <thead>
                <tr>
                  <th scope="col">Campo</th>
                  <th scope="col">Valore</th>
                  <th scope="col">Giorno</th>
                  <th scope="col">Da guardare</th>
                </tr>
              </thead>
              <tbody>
                {columns
                  .filter((c) => c.sezione === sec.id)
                  .map((c) =>
                    c.aMano ? (
                      <ManualRow
                        key={c.id}
                        base={base}
                        patient={patient}
                        column={c}
                        checks={checks(c.id)}
                        onSaved={onSaved}
                      />
                    ) : (
                      <tr key={c.id}>
                        <FieldName column={c} />
                        <td>
                          <CellValue column={c} v={patient.valori[c.id]} />
                        </td>
                        <td>
                          {/* La data d'ingresso e l'esordio sono già il valore. */}
                          {c.tipo !== 'ingresso_rete' &&
                            c.tipo !== 'inizio_problema' &&
                            patient.valori[c.id]?.data &&
                            date(patient.valori[c.id]!.data!)}
                        </td>
                        <td>
                          <Checks list={checks(c.id)} />
                        </td>
                      </tr>
                    ),
                  )}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </>
  );
}

/** Il nome del campo, con le unità che il portale vuole. */
function FieldName({ column }: { column: Column }) {
  return (
    <th scope="row" title={column.nota ?? undefined}>
      {column.titolo}
      {column.unitaPortale && (
        <>
          <br />
          <span className="tenue">Portale: {column.unitaPortale.join(' o ')}</span>
        </>
      )}
    </th>
  );
}

/** I valori da guardare, con il simbolo e la parola. */
function Checks({ list }: { list: string[] }) {
  if (!list.length) return null;
  return (
    <span className="scheda-manca">
      <Icon name="avviso" /> Da guardare: {list.join('; ')}
    </span>
  );
}

/** Il valore con l'unità; quello che manca si dice, con il simbolo e la parola. */
function CellValue({ column, v }: { column: Column; v: Value | undefined }) {
  if (!v?.valore)
    return column.facoltativo ? (
      <span className="tenue">—</span>
    ) : (
      <span className="scheda-manca">
        <Icon name="avviso" /> manca
      </span>
    );
  return (
    <>
      {v.valore}
      {v.unita ? ` ${v.unita}` : ''}
    </>
  );
}

/**
 * Un campo a mano: un testo, una data, «Sì» o «No», una delle scelte; gli esami anche con il
 * giorno. Il testo e le date si salvano uscendo dal campo, le scelte subito; vuoto, si toglie.
 */
function ManualRow({
  base,
  patient,
  column,
  checks,
  onSaved,
}: {
  base: string;
  patient: SheetPatient;
  column: Column;
  checks: string[];
  onSaved: () => void;
}) {
  const v = patient.valori[column.id];
  // La data scritta si legge in italiano; nel campo va come AAAA-MM-GG.
  const savedText = column.formato === 'data' ? (v?.data ?? '') : (v?.valore ?? '');
  const savedDay = column.conData ? (v?.data ?? '') : '';
  const savedKey = `${savedText}|${savedDay}`;
  // Quello scritto resta finché il valore salvato è quello da cui si è partiti: una scheda
  // ricaricata non lo cancella, e dopo il salvataggio si vede il valore del servizio.
  const [edited, setEdited] = useState<{ on: string; text: string; day: string } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const cur = edited?.on === savedKey ? edited : { on: savedKey, text: savedText, day: savedDay };
  const id = `scheda-${column.id}-${patient.paziente}`;
  const who = `${patient.cognome} ${patient.nome}`;
  async function save(next: { text: string; day: string }) {
    setEdited({ ...next, on: savedKey });
    if (next.text.trim() === savedText && next.day === savedDay) return;
    setError(null);
    try {
      await api(`${base}/pazienti/${patient.paziente}`, {
        method: 'PUT',
        body: {
          campo: column.id,
          valore: next.text,
          ...(column.conData ? { data: next.day || null } : {}),
        },
      });
      onSaved();
    } catch (err) {
      setError(failure(err));
    }
  }
  const write = (text: string) => setEdited({ ...cur, on: savedKey, text });
  let input: ReactNode;
  if (column.formato === 'si_no' || column.formato === 'scelta') {
    const options = column.formato === 'si_no' ? ['Sì', 'No'] : (column.scelte ?? []);
    input = (
      <select
        id={id}
        value={cur.text}
        onChange={(e) => void save({ text: e.target.value, day: cur.day })}
      >
        <option value="">—</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  } else if (column.formato === 'data') {
    input = (
      <input
        id={id}
        type="date"
        value={cur.text}
        onChange={(e) => write(e.target.value)}
        onBlur={() => void save(cur)}
      />
    );
  } else if ((column.lunghezza ?? 0) > 200) {
    input = (
      <textarea
        id={id}
        rows={2}
        maxLength={column.lunghezza ?? undefined}
        value={cur.text}
        onChange={(e) => write(e.target.value)}
        onBlur={() => void save(cur)}
      />
    );
  } else {
    input = (
      <input
        id={id}
        maxLength={column.lunghezza ?? undefined}
        value={cur.text}
        onChange={(e) => write(e.target.value)}
        onBlur={() => void save(cur)}
      />
    );
  }
  return (
    <tr>
      <FieldName column={column} />
      <td>
        <label className="visivamente-nascosto" htmlFor={id}>
          {column.titolo} di {who}
        </label>
        {input}
        <ErrorMessage error={error} />
      </td>
      <td>
        {column.conData && (
          <>
            <label className="visivamente-nascosto" htmlFor={`${id}-giorno`}>
              Giorno di {column.titolo} di {who}
            </label>
            <input
              id={`${id}-giorno`}
              type="date"
              value={cur.day}
              onChange={(e) => setEdited({ ...cur, on: savedKey, day: e.target.value })}
              onBlur={() => void save(cur)}
            />
          </>
        )}
      </td>
      <td>
        <Checks list={checks} />
      </td>
    </tr>
  );
}
