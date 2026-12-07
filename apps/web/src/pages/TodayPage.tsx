import { useState, type MouseEvent } from 'react';
import { Link } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { EmphasisText } from '../components/Emphasis';
import { Icon } from '../components/Icon';
import { api, ApiError } from '../lib/api';
import { AIFA_CHANGE_LABEL, type AifaChange } from '../components/Shortage';
import { credentialAlerts, CREDENTIALS_PATH, type CredentialsStatus } from '../lib/credentials';
import { ageText, APPOINTMENT_KIND, date, dateTime, longDate, plural, time } from '../lib/format';
import { useSession } from '../lib/session';
import { useApi } from '../lib/useApi';
import {
  RegistryChangesToday,
  RegistryDoctorChangesToday,
  RegistryNewPatientsToday,
} from './RegionalRegistrySection';
import type { PendingWorkInjury } from './WorkInjuryFilesPage';
import { Deadline } from './WorkInjuryPage';

/** Una lettura di un referto preparata per il medico (D371). */
interface ReadingToConfirm {
  letturaId: string;
  pazienteId: string;
  nome: string;
  cognome: string;
  data: string;
  laboratorio: string | null;
  esami: number;
  daControllare: number;
  preparataDa: string;
  preparataIl: string;
}

interface Today {
  data: string;
  appuntamenti: {
    id: string;
    inizio: string;
    tipo: string;
    stato: string;
    note: string | null;
    pazienteId: string | null;
    nome: string | null;
    cognome: string | null;
    dataNascita: string | null;
  }[];
  /**
   * Le date «Promemoria il» del medico, dal loro giorno finché non sono fatte (D314); null a chi
   * non legge le voci della cartella.
   */
  scadenzario?: Reminder[] | null;
  code: {
    daFirmare: number | null;
    /** Le bozze di chi guarda, non ancora mandate (audit, D259). */
    inBozza?: number | null;
    nonInviate: number | null;
    /** Ricette rimaste «in invio» da più di 15 minuti (D233). */
    senzaRisposta: number | null;
    /** Letture dei referti preparate per il medico, da confermare (D371); null a chi non le conferma. */
    refertiDaConfermare?: ReadingToConfirm[] | null;
    /** Ricette rosse del medico da seguire: scartate, ferme o con l'annullamento non riuscito (D270). */
    ricetteRosse?: number | null;
    richiesteAperte: number | null;
    pianiInScadenza: {
      pazienteId: string;
      nome: string;
      cognome: string;
      farmaco: string;
      scadenza: string;
    }[];
    giorniAvvisoPiani: number | null;
    /** Presidi in corso finiti o vicini alla fine; null a chi non legge le terapie (D314). */
    presidiInScadenza?:
      | {
          id: string;
          pazienteId: string;
          nome: string;
          cognome: string;
          prodotto: string;
          al: string;
          finito: boolean;
        }[]
      | null;
    giorniPreavvisoPresidi?: number | null;
    /** Esenzioni vicine alla fine; null a chi non legge l'anagrafica (D314). */
    esenzioniInScadenza?:
      | {
          id: string;
          pazienteId: string;
          nome: string;
          cognome: string;
          codice: string;
          descrizione: string | null;
          scadenza: string;
        }[]
      | null;
    giorniPreavvisoEsenzioni?: number | null;
    /**
     * Certificati di malattia non arrivati all'INPS: in errore, o «in invio» senza risposta da più
     * di minutiSenzaRisposta; null a chi non firma i certificati (D324).
     */
    certificatiMalattiaDaInviare?: PendingSickLeave[] | null;
    minutiSenzaRisposta?: number;
    /** I certificati di infortunio del medico non ancora arrivati all'INAIL; null agli altri (D318). */
    infortuniDaInviare?: PendingWorkInjury[] | null;
    /**
     * Certificati di malattia professionale del medico: bozze con il termine e inviati con la
     * denuncia dell'art. 139 ancora da registrare; null agli altri (D320).
     */
    malattieProfessionali?: {
      bozze: {
        id: string;
        pazienteId: string;
        nome: string;
        cognome: string;
        etichettaTipo: string;
        dataRilascio: string;
        termine: string;
        statoTermine: 'in_time' | 'last_day' | 'late';
      }[];
      denunce139: {
        id: string;
        pazienteId: string;
        nome: string;
        cognome: string;
        inviatoIl: string | null;
      }[];
    } | null;
    /** Farmaci delle terapie in corso nell'elenco AIFA dei carenti, con i pazienti (A7, D202). */
    farmaciCarenti?: {
      aic: string;
      farmaco: string;
      testo: string;
      pazienti: { id: string; nome: string; cognome: string }[];
    }[];
    /** Le altre variazioni AIFA sui farmaci delle terapie in corso, con i pazienti (A7, D205). */
    variazioniAifa?: {
      aic: string;
      farmaco: string;
      tipo: AifaChange['kind'];
      testo: string;
      pazienti: { id: string; nome: string; cognome: string }[];
    }[];
  };
}

/** Un certificato di malattia non arrivato all'INPS (D324). */
interface PendingSickLeave {
  id: string;
  pazienteId: string;
  nome: string;
  cognome: string;
  stato: 'error' | 'sending';
  dataRilascio: string;
}

/**
 * Porta a una sezione della stessa pagina, con il fuoco sul titolo: React Router non segue
 * l'ancora da solo (come nella pagina Ricette, D239).
 */
function goToSection(event: MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById(event.currentTarget.hash.slice(1));
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView?.({ block: 'start' });
  target.focus({ preventScroll: true });
}

/** Un promemoria dello scadenzario (D314). */
interface Reminder {
  /** La voce della cartella, o la terapia (D376): uno dei due. */
  voceId: string | null;
  terapiaId: string | null;
  pazienteId: string;
  nome: string;
  cognome: string;
  data: string;
  /** Il tipo della voce nella pagina delle voci; null per i referti. */
  tipo: string | null;
  etichetta: string;
  titolo: string;
  testo: string | null;
  note: string | null;
  puoSegnare: boolean;
}

export function TodayPage() {
  const { isDoctor } = useSession();
  const { data, error, loading, reload } = useApi<Today>('/api/oggi');
  // Gli avvisi dei servizi stanno sopra la griglia: la pagina si mostra quando sono arrivati anche
  // loro. Se arrivassero dopo, il riquadro sposterebbe «Da fare» sotto il clic (D304).
  const credentials = useApi<CredentialsStatus>(isDoctor ? '/api/profilo/credenziali' : null);
  if ((loading && !data) || (credentials.loading && !credentials.data))
    return <Loading what="dati di oggi" />;
  if (!data) return <ErrorMessage error={error} />;
  const { code } = data;
  return (
    <>
      <PageHeader title="Oggi" />
      <p className="sottotitolo">{longDate(data.data)}</p>
      <CredentialAlerts status={credentials.data} />
      <div className="griglia-oggi">
        {/* A sinistra l'agenda del giorno: appuntamenti e scadenzario del medico (D314). */}
        <div className="colonna-oggi">
          <section aria-labelledby="titolo-agenda" className="riquadro">
            <h2 id="titolo-agenda">
              <Icon name="oggi" /> Appuntamenti
            </h2>
            {data.appuntamenti.length === 0 ? (
              <p>Nessun appuntamento oggi.</p>
            ) : (
              <ol className="agenda">
                {data.appuntamenti.map((a) => (
                  <li key={a.id} className="agenda-voce">
                    <span className="agenda-ora">{time(a.inizio)}</span>
                    <span className="agenda-chi">
                      {a.pazienteId ? (
                        <Link to={`/pazienti/${a.pazienteId}`}>
                          {a.nome} {a.cognome}
                        </Link>
                      ) : (
                        <span>Senza paziente</span>
                      )}
                      {a.dataNascita && <span className="tenue"> · {ageText(a.dataNascita)}</span>}
                      {a.note && <span className="agenda-nota">{a.note}</span>}
                    </span>
                    <span className="etichetta">{APPOINTMENT_KIND[a.tipo] ?? a.tipo}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          {data.scadenzario && (
            <Deadlines today={data.data} reminders={data.scadenzario} onChanged={reload} />
          )}
        </div>
        <section aria-labelledby="titolo-da-fare" className="riquadro">
          <h2 id="titolo-da-fare">Da fare</h2>
          <ul className="code-lavoro">
            {code.daFirmare !== null && (
              <li>
                <Link to="/ricette" className="coda">
                  <Icon name="firma" />
                  <span>Ricette da firmare</span>
                  <strong>{code.daFirmare}</strong>
                </Link>
              </li>
            )}
            {!!code.inBozza && (
              <li>
                <Link to="/ricette#in-bozza" className="coda">
                  <Icon name="ricette" />
                  <span>Ricette in bozza</span>
                  <strong>{code.inBozza}</strong>
                </Link>
              </li>
            )}
            {code.nonInviate !== null && code.nonInviate > 0 && (
              <li>
                <Link to="/ricette#non-inviate" className="coda coda-avviso">
                  <Icon name="avviso" />
                  <span>Invii non riusciti</span>
                  <strong>{code.nonInviate}</strong>
                </Link>
              </li>
            )}
            {code.senzaRisposta !== null && code.senzaRisposta > 0 && (
              <li>
                <Link to="/ricette#senza-risposta" className="coda coda-avviso">
                  <Icon name="avviso" />
                  <span>Invii senza risposta</span>
                  <strong>{code.senzaRisposta}</strong>
                </Link>
              </li>
            )}
            {!!code.ricetteRosse && (
              <li>
                <Link to="/ricette#ricette-rosse" className="coda coda-avviso">
                  <Icon name="avviso" />
                  <span>Ricette rosse da seguire</span>
                  <strong>{code.ricetteRosse}</strong>
                </Link>
              </li>
            )}
            {(code.refertiDaConfermare ?? []).length > 0 && (
              <li>
                <a href="#referti-da-confermare" className="coda" onClick={goToSection}>
                  <Icon name="esami" />
                  <span>Referti da confermare</span>
                  <strong>{code.refertiDaConfermare!.length}</strong>
                </a>
              </li>
            )}
            {(code.certificatiMalattiaDaInviare ?? []).length > 0 && (
              <li>
                <a href="#certificati-malattia" className="coda coda-avviso" onClick={goToSection}>
                  <Icon name="avviso" />
                  <span>Certificati di malattia da inviare all’INPS</span>
                  <strong>{code.certificatiMalattiaDaInviare!.length}</strong>
                </a>
              </li>
            )}
            {(code.infortuniDaInviare ?? []).length > 0 && (
              <li>
                <Link
                  to="/archivio/infortuni"
                  className={
                    code.infortuniDaInviare!.some((c) => c.statoTermine !== 'in_time')
                      ? 'coda coda-avviso'
                      : 'coda'
                  }
                >
                  <Icon
                    name={
                      code.infortuniDaInviare!.some((c) => c.statoTermine !== 'in_time')
                        ? 'avviso'
                        : 'firma'
                    }
                  />
                  <span>Certificati di infortunio da inviare all’INAIL</span>
                  <strong>{code.infortuniDaInviare!.length}</strong>
                </Link>
              </li>
            )}
            {code.richiesteAperte !== null && (
              <li className="coda coda-statica">
                <Icon name="info" />
                <span>Richieste dei pazienti aperte</span>
                <strong>{code.richiesteAperte}</strong>
              </li>
            )}
          </ul>
          {(code.refertiDaConfermare ?? []).length > 0 && (
            <>
              <h3 id="referti-da-confermare" tabIndex={-1}>
                Referti da confermare
              </h3>
              <p className="tenue">
                Letture dei referti di laboratorio preparate per il medico: i valori entrano in
                cartella solo quando li conferma, dopo averli controllati con il file.
              </p>
              <ul className="elenco-semplice">
                {code.refertiDaConfermare!.map((r) => (
                  <li key={r.letturaId}>
                    <Link to={`/pazienti/${r.pazienteId}/esami?lettura=${r.letturaId}`}>
                      {r.nome} {r.cognome}
                    </Link>
                    : referto del {date(r.data)}
                    {r.laboratorio ? `, ${r.laboratorio}` : ''}, {plural(r.esami, 'esame', 'esami')}
                    {r.daControllare > 0 ? ` (${r.daControllare} da controllare)` : ''}; preparata
                    da {r.preparataDa} il {dateTime(r.preparataIl)}.
                  </li>
                ))}
              </ul>
            </>
          )}
          {(code.certificatiMalattiaDaInviare ?? []).length > 0 && (
            <>
              <h3 id="certificati-malattia" tabIndex={-1}>
                Certificati di malattia da inviare all’INPS
              </h3>
              <p className="tenue">
                Un invio non riuscito si riprova o si corregge dalla cartella. Per un invio senza
                risposta
                {code.minutiSenzaRisposta ? ` da più di ${code.minutiSenzaRisposta} minuti` : ''} si
                chiede all’INPS se il certificato è arrivato, poi se ne segna l’esito.
              </p>
              <ul className="elenco-semplice">
                {code.certificatiMalattiaDaInviare!.map((c) => (
                  <li key={c.id}>
                    <Link to={`/pazienti/${c.pazienteId}/certificati`}>
                      {c.nome} {c.cognome}
                    </Link>
                    : certificato del {date(c.dataRilascio)},{' '}
                    {c.stato === 'error' ? 'invio non riuscito' : 'invio senza risposta'}.
                  </li>
                ))}
              </ul>
            </>
          )}
          {(code.infortuniDaInviare ?? []).length > 0 && (
            <>
              <h3>Certificati di infortunio da inviare</h3>
              <p className="tenue">
                All’INAIL entro le 24 del giorno dopo la visita: bozze e file non ancora caricati.
              </p>
              <ul className="elenco-semplice">
                {code.infortuniDaInviare!.map((c) => (
                  <li key={c.id}>
                    <Link to={`/pazienti/${c.pazienteId}/infortuni`}>
                      {c.nome} {c.cognome}
                    </Link>
                    : certificato {c.identificativo}, stato «{c.etichettaStato}».{' '}
                    <Deadline on={c.termine} state={c.statoTermine} />
                  </li>
                ))}
              </ul>
            </>
          )}
          {(code.malattieProfessionali?.bozze ?? []).length > 0 && (
            <>
              <h3>Certificati di malattia professionale da inviare</h3>
              <p className="tenue">
                All’INAIL, dal suo servizio online, entro le 24 del giorno dopo la prima assistenza.
              </p>
              <ul className="elenco-semplice">
                {code.malattieProfessionali!.bozze.map((c) => (
                  <li key={c.id}>
                    <Link to={`/pazienti/${c.pazienteId}/malattie-professionali`}>
                      {c.nome} {c.cognome}
                    </Link>
                    : {c.etichettaTipo.toLowerCase()} del {date(c.dataRilascio)}.{' '}
                    <Deadline on={c.termine} state={c.statoTermine} />
                  </li>
                ))}
              </ul>
            </>
          )}
          {(code.malattieProfessionali?.denunce139 ?? []).length > 0 && (
            <>
              <h3>Denunce dell’art. 139 da registrare</h3>
              <p className="tenue">
                All’ASL e all’Ispettorato del lavoro, per le malattie dell’elenco: con l’invio
                all’INAIL la denuncia vale solo per il Registro nazionale.
              </p>
              <ul className="elenco-semplice">
                {code.malattieProfessionali!.denunce139.map((c) => (
                  <li key={c.id}>
                    <Link to={`/pazienti/${c.pazienteId}/malattie-professionali`}>
                      {c.nome} {c.cognome}
                    </Link>
                    {c.inviatoIl ? `: certificato inviato all’INAIL il ${date(c.inviatoIl)}` : ''}
                  </li>
                ))}
              </ul>
            </>
          )}
          {code.pianiInScadenza.length > 0 && (
            <>
              <h3>Piani terapeutici in scadenza</h3>
              <p className="tenue">
                Entro {plural(code.giorniAvvisoPiani ?? 0, 'giorno', 'giorni')}, come dice R5.
              </p>
              <ul className="elenco-semplice">
                {code.pianiInScadenza.map((p) => (
                  <li key={`${p.pazienteId}-${p.farmaco}`}>
                    <Link to={`/pazienti/${p.pazienteId}`}>
                      {p.nome} {p.cognome}
                    </Link>
                    : {p.farmaco}, scade il {date(p.scadenza)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {(code.presidiInScadenza ?? []).length > 0 && (
            <>
              <h3>Presidi in scadenza</h3>
              <p className="tenue">
                {code.giorniPreavvisoPresidi
                  ? `Finiti, da rinnovare, o che finiscono entro ${plural(code.giorniPreavvisoPresidi, 'giorno', 'giorni')}, come ha scelto lo studio.`
                  : 'Finiti, da rinnovare. Quelli vicini alla fine si vedono quando lo studio sceglie i giorni di preavviso (Strumenti › Studio).'}
              </p>
              <ul className="elenco-semplice">
                {code.presidiInScadenza!.map((s) => (
                  <li key={s.id}>
                    <Link to={`/pazienti/${s.pazienteId}/presidi`}>
                      {s.nome} {s.cognome}
                    </Link>
                    : {s.prodotto},{' '}
                    {s.finito
                      ? `finito il ${date(s.al)}, da rinnovare`
                      : `finisce il ${date(s.al)}`}
                  </li>
                ))}
              </ul>
            </>
          )}
          {(code.esenzioniInScadenza ?? []).length > 0 && (
            <>
              <h3>Esenzioni in scadenza</h3>
              <p className="tenue">
                Entro {plural(code.giorniPreavvisoEsenzioni ?? 0, 'giorno', 'giorni')}, come ha
                scelto lo studio; non ci sono quelle già rinnovate.
              </p>
              <ul className="elenco-semplice">
                {code.esenzioniInScadenza!.map((e) => (
                  <li key={e.id}>
                    <Link to={`/pazienti/${e.pazienteId}/amministrazione`}>
                      {e.nome} {e.cognome}
                    </Link>
                    : <span className="codice">{e.codice}</span>
                    {e.descrizione && ` ${e.descrizione}`}, scade il {date(e.scadenza)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {(code.farmaciCarenti ?? []).length > 0 && (
            <>
              <h3>Farmaci in terapia carenti</h3>
              <p className="tenue">
                Terapie in corso con un farmaco nell’elenco AIFA dei farmaci carenti in vigore oggi.
              </p>
              {code.farmaciCarenti!.map((d) => (
                <div key={d.aic} className="carenza-oggi">
                  <p className="carenza">
                    <Icon name="avviso" />
                    <span>
                      <strong>{d.farmaco}</strong>: {d.testo}.
                    </span>
                  </p>
                  <ul
                    className="elenco-semplice"
                    aria-label={`Pazienti con ${d.farmaco} in terapia`}
                  >
                    {d.pazienti.map((p) => (
                      <li key={p.id}>
                        <Link to={`/pazienti/${p.id}`}>
                          {p.nome} {p.cognome}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}
          {(code.variazioniAifa ?? []).length > 0 && (
            <>
              <h3>Variazioni AIFA sui farmaci in terapia</h3>
              <p className="tenue">
                Terapie in corso con un farmaco che le banche dati AIFA in vigore oggi danno
                sospeso, fuori dall’anagrafica, o con la classe, la nota o il piano cambiati. La
                voce resta finché la terapia non è aggiornata o conclusa.
              </p>
              {code.variazioniAifa!.map((d) => (
                <div key={`${d.aic}-${d.tipo}-${d.testo}`} className="carenza-oggi">
                  <p className="carenza">
                    <Icon name="avviso" />
                    <span>
                      <strong>{d.farmaco}</strong>: {d.testo}.
                    </span>
                  </p>
                  <ul
                    className="elenco-semplice"
                    aria-label={`Pazienti con ${d.farmaco} in terapia: ${AIFA_CHANGE_LABEL[d.tipo]}`}
                  >
                    {d.pazienti.map((p) => (
                      <li key={p.id}>
                        <Link to={`/pazienti/${p.id}`}>
                          {p.nome} {p.cognome}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}
        </section>
      </div>
      <RegistryNewPatientsToday />
      <RegistryDoctorChangesToday />
      <RegistryChangesToday />
    </>
  );
}

/**
 * Lo scadenzario del medico (F6.4.5, D306, D314): le date «Promemoria il» scritte sulle voci della
 * cartella, dal loro giorno finché il medico non le segna come fatte. Il programma non ne propone
 * da sé (D294). Ogni riga ha i dati di una richiesta di appuntamento (paziente, data, motivo): con
 * l'agenda di Ready! potrà diventare una prenotazione (D78).
 */
function Deadlines({
  today,
  reminders,
  onChanged,
}: {
  today: string;
  reminders: Reminder[];
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  // Per il nome del pulsante: di chi e di quale giorno è il promemoria.
  const who = (r: Reminder) => `${r.nome} ${r.cognome} del ${date(r.data)}`;

  async function done(r: Reminder) {
    setBusy(r.voceId ?? r.terapiaId);
    setError(null);
    try {
      if (r.terapiaId)
        await api(`/api/pazienti/${r.pazienteId}/terapie/${r.terapiaId}/promemoria-fatto`, {
          method: 'POST',
          body: {},
        });
      else
        await api(`/api/pazienti/${r.pazienteId}/voci/${r.voceId}`, {
          method: 'PATCH',
          body: { promemoriaFatto: true },
        });
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="titolo-scadenzario" className="riquadro scadenzario">
      <h2 id="titolo-scadenzario">
        <Icon name="storico" /> Scadenzario
      </h2>
      <p className="tenue">
        Le date «Promemoria il» scritte sulle voci della cartella e sulle terapie, dal loro giorno
        finché non sono segnate come fatte.
      </p>
      <ErrorMessage error={error} />
      {reminders.length === 0 ? (
        <p>Nessun promemoria per oggi.</p>
      ) : (
        <ol className="agenda">
          {reminders.map((r) => (
            <li key={r.voceId ?? `terapia-${r.terapiaId}`} className="agenda-voce">
              <span className="agenda-ora">{r.data === today ? 'Oggi' : date(r.data)}</span>
              <span className="agenda-chi">
                <Link
                  to={
                    r.terapiaId
                      ? `/pazienti/${r.pazienteId}/terapie/${r.terapiaId}`
                      : r.tipo
                        ? `/pazienti/${r.pazienteId}/voci?tipo=${r.tipo}`
                        : `/pazienti/${r.pazienteId}`
                  }
                >
                  {r.nome} {r.cognome}
                </Link>
                <span className="agenda-nota">
                  <span className="etichetta">{r.etichetta}</span> {r.titolo}
                  {r.testo && (
                    <>
                      {' · '}
                      <EmphasisText text={r.testo} inline />
                    </>
                  )}
                </span>
                {r.note && (
                  <span className="agenda-nota">
                    Note: <EmphasisText text={r.note} inline />
                  </span>
                )}
              </span>
              {r.puoSegnare && (
                <button
                  type="button"
                  className="pulsante pulsante-piatto"
                  disabled={busy !== null}
                  onClick={() => void done(r)}
                >
                  <Icon name="fatto" /> <span>Fatto</span>
                  <span className="visivamente-nascosto">{` il promemoria di ${who(r)}`}</span>
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * Credenziali mancanti, password in scadenza, codice di sessione da attivare (D100–D102). Lo stato
 * lo carica la pagina, che si mostra quando c'è (D304).
 */
function CredentialAlerts({ status }: { status: CredentialsStatus | null }) {
  // Una risposta inattesa non deve far cadere la pagina Oggi: niente avvisi.
  const servizi = status?.servizi;
  const alerts = Array.isArray(servizi) ? credentialAlerts(servizi) : [];
  if (alerts.length === 0) return null;
  return (
    <section aria-labelledby="titolo-servizi" className="riquadro avvisi-servizi">
      <h2 id="titolo-servizi">
        <Icon name="lucchetto" /> Servizi
      </h2>
      {alerts.map((a) => (
        <Notice key={a.text} kind={a.kind}>
          {a.text}
        </Notice>
      ))}
      <p className="collegamento-solo">
        <Link to={CREDENTIALS_PATH}>Apri «Credenziali dei servizi»</Link>
      </p>
    </section>
  );
}
