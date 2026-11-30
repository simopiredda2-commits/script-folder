import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmQuestion, ErrorMessage, Loading, Notice, ResultNotice } from '../components/common';
import { Icon } from '../components/Icon';
import { api, type ApiError } from '../lib/api';
import { date, dateTime, maskedFiscalCode, plural } from '../lib/format';
import { useRegionalRegistry } from '../lib/regional-registry';
import { capitalized } from '../lib/regional-service';
import type { RegistryWords } from '../lib/session';
import { useApi } from '../lib/useApi';
import { failure } from './NewPatientPage';

/** Com'è andato l'ultimo controllo sull'anagrafe regionale (D197). */
export type RegistryOutcome =
  'aggiornato' | 'non_trovato' | 'ambiguo' | 'non_raggiungibile' | 'rifiutato' | 'spento';

export interface RegistryChange {
  quando: string;
  tipo: 'esenzione' | 'scelta' | 'anagrafica' | 'stato' | 'archivio';
  variazione: 'nuova' | 'cambiata' | 'tolta';
  descrizione: string;
  avvio?: 'notte' | 'notifica' | 'manuale' | 'ricetta';
}

interface RegistryState {
  disponibile: boolean;
  /** Perché non si usa: la regione senza anagrafe, o il simulatore in produzione (D302). */
  motivo?: string | null;
  ambiente: 'simulator' | 'test' | 'production' | null;
  idAnagrafe: string | null;
  controllatoIl: string | null;
  esito: RegistryOutcome | null;
  messaggio: string | null;
  aggiornatoIl: string | null;
  /** Anagrafica dell'anagrafe diversa dalla cartella, da confermare (D198). */
  differenze: Difference[];
  variazioni: RegistryChange[];
}

interface Difference {
  campo: string;
  etichetta: string;
  nellaCartella: string | null;
  inAnagrafe: string;
}

/** Ogni esito con un simbolo e una parola, non solo con il colore. */
const outcomeOf = (
  w: RegistryWords,
): Record<RegistryOutcome, { text: string; kind: 'fatto' | 'avviso' | 'errore' | 'info' }> => ({
  aggiornato: { text: `Allineato ${w.con}`, kind: 'fatto' },
  non_trovato: { text: `Non trovato ${w.in}`, kind: 'avviso' },
  ambiguo: { text: `Più assistiti ${w.in} con lo stesso codice fiscale`, kind: 'avviso' },
  non_raggiungibile: { text: `${capitalized(w.il)} non raggiungibile`, kind: 'avviso' },
  rifiutato: { text: `Risposta ${w.di} non accettata`, kind: 'errore' },
  spento: { text: `${capitalized(w.il)} non collegata`, kind: 'info' },
});

export const CHANGE_LABEL: Record<RegistryChange['variazione'], string> = {
  nuova: 'Nuova',
  cambiata: 'Cambiata',
  tolta: 'Tolta',
};

const KIND_LABEL: Record<RegistryChange['tipo'], string> = {
  esenzione: 'Esenzione',
  scelta: 'Scelta del medico',
  anagrafica: 'Anagrafica',
  stato: 'Stato del paziente',
  archivio: 'Archivio',
};

/** Il decesso si dice in parole; gli altri dati come sono. */
const shown = (d: Difference, value: string | null) =>
  d.campo === 'decesso'
    ? value
      ? `Deceduto il ${date(value)}`
      : 'Non risulta deceduto'
    : (value ?? '—');

const triggerLabel = (w: RegistryWords): Record<NonNullable<RegistryChange['avvio']>, string> => ({
  notte: 'controllo di ogni notte',
  notifica: `notifica ${w.di}`,
  manuale: 'aggiornamento dal pannello',
  ricetta: 'prima di una ricetta',
});

/**
 * L'anagrafe regionale degli assistiti della regione dello studio (D197, D302), con il suo nome:
 * com'è andato l'ultimo controllo, il pulsante «Aggiorna» per chi scrive nell'archivio,
 * l'anagrafica da confermare (D198), le ultime variazioni arrivate.
 */
export function RegionalRegistrySection({
  patientId,
  canWrite,
  onUpdated,
}: {
  patientId: string;
  canWrite: boolean;
  /** Esenzioni o scelte cambiate: il pannello e la testata si ricaricano. */
  onUpdated: () => void;
}) {
  const w = useRegionalRegistry();
  const OUTCOME = outcomeOf(w);
  const TRIGGER_LABEL = triggerLabel(w);
  const st = useApi<RegistryState>(`/api/pazienti/${patientId}/anagrafe`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<{
    text: string;
    kind: 'fatto' | 'avviso' | 'errore' | 'info';
  } | null>(null);
  // Il decesso, confermato o no, non si cambia dopo: prima la domanda (audit D259).
  const [pendingDeath, setPendingDeath] = useState<{ d: Difference; usa: boolean } | null>(null);

  async function update() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const r = await api<{ esito: RegistryOutcome; messaggio: string | null; variazioni: number }>(
        `/api/pazienti/${patientId}/anagrafe`,
        { method: 'POST' },
      );
      const o = OUTCOME[r.esito];
      setDone(
        r.esito === 'aggiornato'
          ? {
              kind: 'fatto',
              text: r.variazioni
                ? `Aggiornato ${w.da}: ${plural(r.variazioni, 'variazione', 'variazioni')}.`
                : `Aggiornato ${w.da}: nessuna variazione.`,
            }
          : { kind: o.kind, text: `${o.text}${r.messaggio ? `: ${r.messaggio}` : ''}.` },
      );
      st.reload();
      if (r.variazioni) onUpdated();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  /** Usa il dato dell'anagrafe, o tieni quello della cartella: una differenza alla volta. */
  async function choose(d: Difference, usa: boolean) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await api(`/api/pazienti/${patientId}/anagrafe/differenze`, {
        method: 'POST',
        body: { scelte: [{ campo: d.campo, inAnagrafe: d.inAnagrafe, usa }] },
      });
      setDone({
        kind: 'fatto',
        text:
          d.campo === 'decesso'
            ? usa
              ? 'Decesso confermato.'
              : `Decesso non confermato: non si ripropone finché ${w.il} non manda un’altra data.`
            : usa
              ? `${d.etichetta}: ora c’è il dato ${w.di}.`
              : `${d.etichetta}: resta il dato della cartella.`,
      });
      st.reload();
      if (usa) onUpdated();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  const s = st.data;
  // Un servizio di prima, senza le differenze, non deve far cadere il pannello.
  const diffs = s && Array.isArray(s.differenze) ? s.differenze : [];
  return (
    <section className="riquadro" id="anagrafe" aria-labelledby="titolo-anagrafe">
      <h2 id="titolo-anagrafe">
        <Icon name="ripeti" />{' '}
        {w.nome === 'anagrafe regionale' ? 'Anagrafe regionale' : `${w.nome}, anagrafe regionale`}
      </h2>
      <p className="aiuto">
        Esenzioni e scelte del medico arrivano {w.da}: a ogni variazione, ogni notte e prima di una
        ricetta con esenzione. Quelle arrivate {w.da} non si modificano qui; quelle inserite a mano
        restano come sono. Se {w.il} dice che la scelta del medico è cessata, il paziente passa a
        «revocato» da solo. L’anagrafica {w.di} entra nella cartella solo se la confermi.
      </p>
      {st.loading && !s && <Loading what={`stato ${w.di}`} />}
      <ErrorMessage error={st.error} />
      {s && (
        <>
          {/* Il motivo lo dice il servizio: la regione senza anagrafe, o il simulatore in produzione. */}
          {!s.disponibile && (
            <Notice kind="info">
              {s.motivo ?? `${capitalized(w.il)} non è ancora collegata al servizio vero.`}
            </Notice>
          )}
          {s.disponibile && s.ambiente === 'simulator' && (
            <Notice kind="info">
              Collegamento simulato: i dati arrivano dal simulatore {w.di}, con assistiti inventati.
            </Notice>
          )}
          <dl className="dati">
            <dt>Stato</dt>
            <dd>
              {s.esito ? (
                <span className={`etichetta etichetta-${OUTCOME[s.esito].kind}`}>
                  <Icon name={OUTCOME[s.esito].kind === 'fatto' ? 'fatto' : 'avviso'} size={16} />{' '}
                  {OUTCOME[s.esito].text}
                </span>
              ) : (
                'Mai controllato'
              )}
            </dd>
            {s.messaggio && (
              <>
                <dt>Motivo</dt>
                <dd>{s.messaggio}</dd>
              </>
            )}
            <dt>Identificativo {w.di}</dt>
            <dd className="codice">{s.idAnagrafe ?? '—'}</dd>
            <dt>Ultimo controllo</dt>
            <dd>{s.controllatoIl ? dateTime(s.controllatoIl) : '—'}</dd>
            <dt>Allineato l’ultima volta</dt>
            <dd>{s.aggiornatoIl ? dateTime(s.aggiornatoIl) : '—'}</dd>
          </dl>
          {canWrite && s.disponibile && (
            <button
              type="button"
              className="pulsante"
              disabled={busy}
              onClick={() => void update()}
            >
              <Icon name="ripeti" />{' '}
              <span>{busy ? 'Controllo in corso…' : `Aggiorna ${w.da}`}</span>
            </button>
          )}
          {diffs.length > 0 && (
            <>
              <h3 id="titolo-differenze-anagrafe">Anagrafica diversa {w.in}, da confermare</h3>
              <p className="aiuto">
                Un dato che non usi non si ripropone, finché {w.il} non ne manda un altro.
              </p>
              <div className="tabella-scorrevole">
                <table className="tabella" aria-labelledby="titolo-differenze-anagrafe">
                  <thead>
                    <tr>
                      <th scope="col">Dato</th>
                      <th scope="col">Nella cartella</th>
                      <th scope="col">{capitalized(w.in)}</th>
                      {canWrite && <th scope="col">Azioni</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {diffs.map((d) => (
                      <tr key={d.campo}>
                        <th scope="row">{d.etichetta}</th>
                        <td>{shown(d, d.nellaCartella)}</td>
                        <td>
                          <strong>{shown(d, d.inAnagrafe)}</strong>
                        </td>
                        {canWrite && (
                          <td>
                            <div className="azioni">
                              <button
                                type="button"
                                className="pulsante"
                                disabled={busy}
                                // Il nome comincia con il testo visibile, e dice di quale dato si tratta.
                                aria-label={
                                  d.campo === 'decesso'
                                    ? undefined
                                    : `Usa il dato ${w.di}: ${d.etichetta}`
                                }
                                onClick={() =>
                                  d.campo === 'decesso'
                                    ? setPendingDeath({ d, usa: true })
                                    : void choose(d, true)
                                }
                              >
                                <Icon name="fatto" />{' '}
                                <span>
                                  {d.campo === 'decesso'
                                    ? 'Conferma il decesso'
                                    : `Usa il dato ${w.di}`}
                                </span>
                              </button>
                              <button
                                type="button"
                                className="pulsante pulsante-piatto"
                                disabled={busy}
                                aria-label={
                                  d.campo === 'decesso'
                                    ? undefined
                                    : `Tieni il dato della cartella: ${d.etichetta}`
                                }
                                onClick={() =>
                                  d.campo === 'decesso'
                                    ? setPendingDeath({ d, usa: false })
                                    : void choose(d, false)
                                }
                              >
                                <Icon name="annulla" />{' '}
                                <span>
                                  {d.campo === 'decesso'
                                    ? 'Non confermare il decesso'
                                    : 'Tieni il dato della cartella'}
                                </span>
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {pendingDeath && (
            <ConfirmQuestion
              label="Conferma della scelta sul decesso"
              yes={pendingDeath.usa ? 'Sì, conferma il decesso' : 'Sì, non confermare'}
              busy={busy}
              onBack={() => setPendingDeath(null)}
              onYes={() => {
                const { d, usa } = pendingDeath;
                setPendingDeath(null);
                void choose(d, usa);
              }}
            >
              {pendingDeath.usa ? (
                <>
                  Confermi il decesso del paziente
                  {pendingDeath.d.inAnagrafe ? (
                    <>
                      {' '}
                      il <strong>{date(pendingDeath.d.inAnagrafe)}</strong>
                    </>
                  ) : null}
                  , come dice {w.il}? Le ricette per lui si bloccano, e la scelta non si cambia
                  dopo.
                </>
              ) : (
                <>
                  Confermi di non registrare il decesso che dice {w.il}? Non si ripropone finché{' '}
                  {w.il} non manda un’altra data.
                </>
              )}
            </ConfirmQuestion>
          )}
          {done && <ResultNotice kind={done.kind}>{done.text}</ResultNotice>}
          <ErrorMessage error={error} />
          <h3 id="titolo-variazioni-anagrafe">Ultime variazioni {w.da}</h3>
          {s.variazioni.length === 0 ? (
            <p className="tenue">Nessuna variazione arrivata {w.da}.</p>
          ) : (
            <div className="tabella-scorrevole">
              <table className="tabella" aria-labelledby="titolo-variazioni-anagrafe">
                <thead>
                  <tr>
                    <th scope="col">Quando</th>
                    <th scope="col">Che cosa</th>
                    <th scope="col">Variazione</th>
                    <th scope="col">Che cosa dice {w.il}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.variazioni.map((v) => (
                    <tr key={`${v.quando}-${v.descrizione}`}>
                      <td>
                        {dateTime(v.quando)}
                        {v.avvio && <span className="tenue"> ({TRIGGER_LABEL[v.avvio]})</span>}
                      </td>
                      <td>{KIND_LABEL[v.tipo]}</td>
                      <td>{CHANGE_LABEL[v.variazione]}</td>
                      <th scope="row">{v.descrizione}</th>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

type Who = { id: string; cognome: string; nome: string };

interface StudioChanges {
  disponibile: boolean;
  giorni: number;
  variazioni: (RegistryChange & { paziente: Who })[];
  /** Anagrafiche dell'anagrafe da confermare, il decesso per primo (D198). */
  daConfermare?: { paziente: Who; campi: string[]; decesso: string | null }[];
}

const toPanel = (p: Who) => `/pazienti/${p.id}/amministrazione#anagrafe`;

/**
 * «nuova» o «cambiata» per esenzione, scelta e anagrafica, che aprono la descrizione; la voce tolta
 * lo dice già («non c'è più» nell'anagrafe), e stato e archivio sono frasi intere.
 */
const changeWord = (v: RegistryChange) =>
  ['esenzione', 'scelta', 'anagrafica'].includes(v.tipo) && v.variazione !== 'tolta'
    ? CHANGE_LABEL[v.variazione].toLowerCase()
    : null;

/**
 * Pagina Oggi: le anagrafiche dell'anagrafe regionale da confermare (il decesso in evidenza) e le
 * variazioni arrivate negli ultimi giorni, dei pazienti che l'utente vede. Senza nulla da mostrare
 * non c'è.
 */
export function RegistryChangesToday() {
  const w = useRegionalRegistry();
  const r = useApi<StudioChanges>('/api/anagrafe/variazioni?giorni=7');
  // Una risposta inattesa non deve far cadere la pagina Oggi.
  const list = Array.isArray(r.data?.variazioni) ? r.data.variazioni : [];
  const pending = Array.isArray(r.data?.daConfermare) ? r.data.daConfermare : [];
  if (list.length === 0 && pending.length === 0) return null;
  const deaths = pending.filter((p) => p.decesso);
  const registry = pending.filter((p) => p.campi.length > 0);
  // Un cambio di medico, una riga (audit D259): la proposta di spostamento dice già la scelta nuova;
  // le righe della scelta dello stesso aggiornamento restano nel pannello del paziente.
  const moves = new Set(
    list.filter((v) => v.tipo === 'archivio').map((v) => `${v.paziente.id}|${v.quando}`),
  );
  const shown = list.filter(
    (v) => !(v.tipo === 'scelta' && moves.has(`${v.paziente.id}|${v.quando}`)),
  );
  return (
    <section aria-labelledby="titolo-anagrafe-oggi" className="riquadro">
      <h2 id="titolo-anagrafe-oggi">
        <Icon name="ripeti" /> Variazioni {w.da}
      </h2>
      {pending.length > 0 && (
        <>
          <h3>Da confermare</h3>
          {deaths.map((p) => (
            <Notice key={`decesso-${p.paziente.id}`} kind="avviso">
              <p>
                {capitalized(w.il)} segnala il decesso di{' '}
                <Link to={toPanel(p.paziente)}>
                  {p.paziente.nome} {p.paziente.cognome}
                </Link>{' '}
                il {date(p.decesso)}: da confermare nei dati amministrativi.
              </p>
            </Notice>
          ))}
          {registry.length > 0 && (
            <ul className="elenco-semplice">
              {registry.map((p) => (
                <li key={`anagrafica-${p.paziente.id}`}>
                  <Link to={toPanel(p.paziente)}>
                    {p.paziente.nome} {p.paziente.cognome}
                  </Link>
                  : anagrafica diversa {w.in} ({p.campi.join(', ')})
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {list.length === 0 ? null : (
        <>
          {pending.length > 0 && <h3>Ultime variazioni</h3>}
          <p className="tenue">
            Esenzioni, scelte e anagrafica cambiate nell’anagrafe regionale negli ultimi{' '}
            {plural(r.data?.giorni ?? 7, 'giorno', 'giorni')}.
          </p>
          <ul className="elenco-semplice">
            {shown.map((v) => (
              <li key={`${v.quando}-${v.paziente.id}-${v.descrizione}`}>
                <Link to={toPanel(v.paziente)}>
                  {v.paziente.nome} {v.paziente.cognome}
                </Link>{' '}
                – {v.descrizione}
                {/* «nuova» o «cambiata» accanto a ciò che è cambiato, non al nome (audit D259). */}
                <span className="tenue">
                  {' '}
                  ({changeWord(v) ? `${changeWord(v)}, ` : ''}
                  {dateTime(v.quando)})
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Un nuovo assistito segnalato dall'anagrafe regionale (D199). */
export interface NewPatient {
  id: string;
  cognome: string;
  nome: string;
  nascita: string;
  codiceFiscale: string;
  medico: string;
  sceltaDal: string;
  scadenza: string | null;
  segnalatoIl: string;
}

/**
 * Nuovi assistiti nell'anagrafe regionale (D199), nella pagina Oggi: chi ha scelto un medico dello
 * studio e non è ancora nel suo archivio. Medico o segreteria lo registrano con un clic dai dati
 * dell'anagrafe, o scelgono di non registrarlo. Lo vede solo chi può registrare pazienti in
 * quell'archivio.
 */
export function RegistryNewPatientsToday() {
  const w = useRegionalRegistry();
  const r = useApi<{ disponibile: boolean; nuovi: NewPatient[] }>('/api/anagrafe/nuovi');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ patientId?: string; text: string } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  // Una risposta inattesa non deve far cadere la pagina Oggi.
  const list = Array.isArray(r.data?.nuovi) ? r.data.nuovi : [];
  if (list.length === 0 && !done && !error) return null;
  const existing = (error?.details as { paziente?: { id: string } | null } | undefined)?.paziente;

  async function act(n: NewPatient, register: boolean) {
    setBusy(true);
    setError(null);
    setDone(null);
    const name = `${n.nome} ${n.cognome}`;
    try {
      if (register) {
        const res = await api<{ id: string }>(`/api/anagrafe/nuovi/${n.id}/registra`, {
          method: 'POST',
        });
        setDone({ patientId: res.id, text: `${name}: registrato con i dati ${w.di}.` });
      } else {
        await api(`/api/anagrafe/nuovi/${n.id}/non-registrare`, { method: 'POST' });
        setDone({
          text: `${name}: non registrato. Non si ripropone finché ${w.il} non manda una scelta nuova.`,
        });
      }
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
      r.reload();
    }
  }

  return (
    <section aria-labelledby="titolo-nuovi-anagrafe" className="riquadro">
      <h2 id="titolo-nuovi-anagrafe">
        <Icon name="aggiungi" /> Nuovi assistiti {w.in}
      </h2>
      <p className="tenue">
        Hanno scelto un medico dello studio e non sono ancora nel suo archivio. «Registra» li porta
        nell’archivio con i dati {w.di}; esenzioni e scelta arrivano subito dopo.
      </p>
      {list.length > 0 && (
        <div className="tabella-scorrevole">
          <table className="tabella">
            <caption>Nuovi assistiti da registrare</caption>
            <thead>
              <tr>
                <th scope="col">Assistito</th>
                <th scope="col">Nascita</th>
                <th scope="col">Codice fiscale</th>
                <th scope="col">Scelta</th>
                <th scope="col">Azioni</th>
              </tr>
            </thead>
            <tbody>
              {list.map((n) => {
                const name = `${n.nome} ${n.cognome}`;
                return (
                  <tr key={n.id}>
                    <th scope="row">{name}</th>
                    <td>{date(n.nascita)}</td>
                    <td>
                      <span className="codice">{maskedFiscalCode(n.codiceFiscale)}</span>
                    </td>
                    <td>
                      {n.medico}, dal {date(n.sceltaDal)}
                      {n.scadenza ? `; temporanea fino al ${date(n.scadenza)}` : ''}
                    </td>
                    <td>
                      <div className="azioni">
                        <button
                          type="button"
                          className="pulsante pulsante-primario"
                          disabled={busy}
                          // Il nome comincia con il testo visibile, e dice di chi si tratta.
                          aria-label={`Registra ${name}`}
                          onClick={() => void act(n, true)}
                        >
                          <Icon name="aggiungi" /> <span>Registra</span>
                        </button>
                        <button
                          type="button"
                          className="pulsante pulsante-piatto"
                          disabled={busy}
                          aria-label={`Non registrare ${name}`}
                          onClick={() => void act(n, false)}
                        >
                          <Icon name="annulla" /> <span>Non registrare</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {done && (
        // «Registra» sparisce con la riga: il fuoco va all'esito (audit D259, WCAG 2.4.3).
        <ResultNotice>
          <p>
            {done.text}
            {done.patientId && (
              <>
                {' '}
                <Link to={`/pazienti/${done.patientId}`}>Apri la cartella</Link>
              </>
            )}
          </p>
        </ResultNotice>
      )}
      <ErrorMessage error={error} />
      {existing && (
        <p className="collegamento-solo">
          <Link to={`/pazienti/${existing.id}`}>Apri la cartella del paziente già registrato</Link>
        </p>
      )}
    </section>
  );
}

/** Un cambio di medico dentro lo studio da decidere (D200), per il titolare di prima. */
export interface DoctorChange {
  id: string;
  paziente: { id: string; cognome: string; nome: string };
  medico: string;
  medicoId: string;
  sceltaDal: string;
}

/** Lo stesso cambio visto dal medico scelto: chi l'ha scelto e chi decide. */
export interface IncomingDoctorChange {
  id: string;
  paziente: { cognome: string; nome: string };
  daMedico: string;
  sceltaDal: string;
}

/**
 * Cambi di medico dentro lo studio (D200), nella pagina Oggi. Il titolare dell'archivio dove il
 * paziente sta decide con un clic: «Sposta» nell'archivio del medico scelto nell'anagrafe
 * regionale, o «Non spostare». Il medico scelto sa chi l'ha scelto e chi decide; la cartella non è
 * nel suo archivio, quindi niente collegamento.
 */
export function RegistryDoctorChangesToday() {
  const w = useRegionalRegistry();
  const r = useApi<{ daDecidere: DoctorChange[]; inArrivo: IncomingDoctorChange[] }>(
    '/api/anagrafe/cambi-medico',
  );
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  // «Sposta» e «Non spostare» non si annullano: prima la domanda (audit D259, WCAG 3.3.4).
  const [pending, setPending] = useState<{ c: DoctorChange; move: boolean } | null>(null);
  // Una risposta inattesa non deve far cadere la pagina Oggi.
  const toDecide = Array.isArray(r.data?.daDecidere) ? r.data.daDecidere : [];
  const incoming = Array.isArray(r.data?.inArrivo) ? r.data.inArrivo : [];
  if (toDecide.length === 0 && incoming.length === 0 && !done && !error) return null;

  async function act(c: DoctorChange, move: boolean) {
    setBusy(true);
    setError(null);
    setDone(null);
    const name = `${c.paziente.nome} ${c.paziente.cognome}`;
    // Il cambio come si vede qui: se l'anagrafe nel frattempo cambia la scelta, il servizio lo dice.
    const body = { medico: c.medicoId, sceltaDal: c.sceltaDal };
    try {
      if (move) {
        await api(`/api/anagrafe/cambi-medico/${c.id}/sposta`, { method: 'POST', body });
        setDone(`${name}: spostato nell’archivio di ${c.medico}.`);
      } else {
        await api(`/api/anagrafe/cambi-medico/${c.id}/non-spostare`, { method: 'POST', body });
        setDone(
          `${name}: resta nel tuo archivio. Non si ripropone finché ${w.il} non manda una scelta nuova.`,
        );
      }
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
      r.reload();
    }
  }

  return (
    <section aria-labelledby="titolo-cambi-medico" className="riquadro">
      <h2 id="titolo-cambi-medico">
        <Icon name="archivio" /> Cambi di medico nello studio
      </h2>
      {toDecide.length > 0 && (
        <>
          <h3>Da decidere</h3>
          <p className="tenue">
            Hanno scelto {w.in} un altro medico dello studio. Lo spostamento nel suo archivio lo
            decidi tu: la cartella passa intera, con lo storico.
          </p>
          <div className="tabella-scorrevole">
            <table className="tabella">
              <caption>Pazienti da spostare</caption>
              <thead>
                <tr>
                  <th scope="col">Paziente</th>
                  <th scope="col">Scelta {w.in}</th>
                  <th scope="col">Azioni</th>
                </tr>
              </thead>
              <tbody>
                {toDecide.map((c) => {
                  const name = `${c.paziente.nome} ${c.paziente.cognome}`;
                  return (
                    <tr key={c.id}>
                      <th scope="row">{name}</th>
                      <td>
                        {c.medico}, dal {date(c.sceltaDal)}
                      </td>
                      <td>
                        <div className="azioni">
                          <button
                            type="button"
                            className="pulsante pulsante-primario"
                            disabled={busy}
                            // Il nome comincia con il testo visibile, e dice chi e dove.
                            aria-label={`Sposta ${name} nell’archivio di ${c.medico}`}
                            onClick={() => setPending({ c, move: true })}
                          >
                            <Icon name="archivio" /> <span>Sposta</span>
                          </button>
                          <button
                            type="button"
                            className="pulsante pulsante-piatto"
                            disabled={busy}
                            aria-label={`Non spostare ${name}`}
                            onClick={() => setPending({ c, move: false })}
                          >
                            <Icon name="annulla" /> <span>Non spostare</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {incoming.length > 0 && (
        <>
          <h3>Ti hanno scelto</h3>
          <ul className="elenco-semplice">
            {incoming.map((c) => (
              <li key={c.id}>
                {c.paziente.nome} {c.paziente.cognome} ti ha scelto {w.in} dal {date(c.sceltaDal)}:
                è ancora nell’archivio di {c.daMedico}, che decide lo spostamento.
              </li>
            ))}
          </ul>
        </>
      )}
      {pending && (
        <ConfirmQuestion
          label="Conferma dello spostamento"
          yes={pending.move ? 'Sì, sposta' : 'Sì, non spostare'}
          busy={busy}
          onBack={() => setPending(null)}
          onYes={() => {
            const { c, move } = pending;
            setPending(null);
            void act(c, move);
          }}
        >
          {pending.move ? (
            <>
              Confermi lo spostamento di{' '}
              <strong>
                {pending.c.paziente.nome} {pending.c.paziente.cognome}
              </strong>{' '}
              nell’archivio di {pending.c.medico}? La cartella passa intera, con lo storico, e non
              torna indietro da qui.
            </>
          ) : (
            <>
              Confermi che{' '}
              <strong>
                {pending.c.paziente.nome} {pending.c.paziente.cognome}
              </strong>{' '}
              resta nel tuo archivio? Non si ripropone finché {w.il} non manda una scelta nuova.
            </>
          )}
        </ConfirmQuestion>
      )}
      {done && <ResultNotice>{done}</ResultNotice>}
      <ErrorMessage error={error} />
    </section>
  );
}
