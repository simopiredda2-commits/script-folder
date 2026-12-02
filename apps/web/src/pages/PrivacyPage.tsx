import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { api, ApiError, apiPdf, openPdf } from '../lib/api';
import {
  CONSENT_STATUS_LABEL,
  useCatalog,
  type Catalog,
  type Consent,
  type Delegation,
  type EntryList,
  type Privacy,
} from '../lib/clinical';
import { date, dateTime, studioToday } from '../lib/format';
import { useSession } from '../lib/session';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import { entrySummary } from './ClinicalEntriesPage';
import { PatientBanner, type Patient, type Summary } from './RecordPage';

const failure = (e: unknown) =>
  e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile');

/**
 * Privacy della cartella (tappa 9): consensi, compresi quelli alla consultazione del Fascicolo
 * (DM 7 settembre 2023, art. 8), deleghe (R16) e dati oscurati. Consensi e deleghe li registra
 * anche la segreteria; le voci oscurate le vede chi legge il diario.
 */
export function PrivacyPage() {
  const { id } = useParams<{ id: string }>();
  const record = useApi<{ paziente: Patient; riepilogo: Summary | null }>(`/api/pazienti/${id}`);
  const privacy = useApi<Privacy>(`/api/pazienti/${id}/privacy`);
  const catalog = useCatalog();
  const { isDoctor } = useSession();
  // Le voci oscurate le cerca solo il medico: la segreteria non legge il diario (registro pulito).
  const entries = useApi<EntryList>(isDoctor ? `/api/pazienti/${id}/voci?annullate=no` : null);
  // Chi ha consultato i dati del paziente dall'AFT: lo legge il titolare (registro, D161).
  const aftLog = useApi<{ consultazioni: AftConsultation[] }>(
    isDoctor ? `/api/pazienti/${id}/consultazioni-aft` : null,
  );
  if (record.loading && !record.data) return <Loading what="dati della cartella" />;
  if (!record.data) return <ErrorMessage error={record.error} />;
  const p = record.data.paziente;
  const canWrite = privacy.data?.puoScrivere ?? false;
  const obscured = (entries.data?.voci ?? []).filter((v) => v.oscurata);

  return (
    <>
      <PageHeader
        title="Privacy"
        trail={
          <>
            <Link to={`/pazienti/${id}`}>
              {p.firstName} {p.lastName}
            </Link>{' '}
            <span aria-hidden="true">/</span> <span>Privacy</span>
          </>
        }
      />
      <PatientBanner patient={p} summary={record.data.riepilogo} />
      {privacy.loading && !privacy.data && <Loading what="consensi e deleghe" />}
      <ErrorMessage error={privacy.error} />
      {privacy.data && catalog.data && (
        <>
          <ConsentsSection
            patientId={id!}
            consents={privacy.data.consensi}
            representatives={privacy.data.rappresentanti ?? []}
            notices={privacy.data.informative ?? []}
            catalog={catalog.data}
            canWrite={canWrite}
            onChanged={privacy.reload}
          />
          <DelegationsSection
            patientId={id!}
            delegations={privacy.data.deleghe}
            canWrite={canWrite}
            onChanged={privacy.reload}
          />
        </>
      )}
      {entries.data && (
        <section className="riquadro" aria-labelledby="titolo-oscurati">
          <h2 id="titolo-oscurati">
            <Icon name="lucchetto" /> Dati oscurati
          </h2>
          <p className="aiuto">
            Su richiesta del paziente una voce si oscura: resta in cartella, ma non va nel Fascicolo
            né ai colleghi (DM 7 settembre 2023, art. 9). Si oscura o si rende di nuovo visibile
            dalla voce stessa.
          </p>
          {obscured.length === 0 ? (
            <p className="tenue">Nessuna voce oscurata.</p>
          ) : (
            <ul className="elenco-semplice">
              {obscured.map((v) => (
                <li key={v.id}>
                  <span className="cronologia-data">{date(v.data)}</span>{' '}
                  {entrySummary(v, catalog.data)}{' '}
                  <Link
                    className="pulsante pulsante-piatto"
                    to={`/pazienti/${id}/voci?tipo=${v.tipo}`}
                  >
                    <Icon name="apri" /> <span>Apri la voce</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {aftLog.data && (
        <section className="riquadro" aria-labelledby="titolo-consultazioni-aft-paziente">
          <h2 id="titolo-consultazioni-aft-paziente">
            <Icon name="storico" /> Consultazioni dei colleghi dell’AFT
          </h2>
          <p className="aiuto">
            Il paziente ha diritto di sapere chi ha consultato i suoi dati, quando e da quale
            studio: la risposta va data entro 15 giorni (Garante privacy, Linee guida sul dossier
            sanitario del 4/6/2015, par. 5.2).
          </p>
          {aftLog.data.consultazioni.length === 0 ? (
            <p className="tenue">Nessuna consultazione.</p>
          ) : (
            <table className="tabella">
              <thead>
                <tr>
                  <th scope="col">Data e ora</th>
                  <th scope="col">Che cosa</th>
                  <th scope="col">Medico e studio</th>
                  <th scope="col">Motivo</th>
                  <th scope="col">Esito</th>
                </tr>
              </thead>
              <tbody>
                {aftLog.data.consultazioni.map((c, i) => (
                  <tr key={i}>
                    <td>{dateTime(c.quando)}</td>
                    <td>{c.azione}</td>
                    <td>
                      {c.medico ?? '—'}
                      {c.studio ? `, ${c.studio}` : ''}
                    </td>
                    <td>{c.motivo ?? '—'}</td>
                    <td>{c.esito === 'consentito' ? 'Consentito' : 'Negato'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}

interface AftConsultation {
  quando: string;
  azione: string;
  esito: 'consentito' | 'negato';
  medico: string | null;
  studio: string | null;
  motivo: string | null;
}

function ConsentsSection({
  patientId,
  consents,
  representatives,
  notices,
  catalog,
  canWrite,
  onChanged,
}: {
  patientId: string;
  consents: Consent[];
  /** Chi rappresenta il paziente oggi (D316): con un clic in «Espresso da». */
  representatives: { id: string; etichetta: string }[];
  /** Le informative dello studio, scritte o no (D317): si stampano quelle scritte. */
  notices: NonNullable<Privacy['informative']>;
  catalog: Catalog;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const today = studioToday();
  // Ricordato per paziente finché non si registra (D68, D129).
  const key = `bozza-consenso-${patientId}`;
  const [kind, setKind, resetKind] = usePersistentState(
    `${key}-tipo`,
    catalog.consensi[0]?.chiave ?? 'fse_cura',
  );
  const [status, setStatus, resetStatus] = usePersistentState<'dato' | 'negato'>(
    `${key}-stato`,
    'dato',
  );
  const [day, setDay, resetDay] = usePersistentState(`${key}-data`, today);
  const [description, setDescription, resetDescription] = usePersistentState(
    `${key}-descrizione`,
    '',
  );
  const [by, setBy, resetBy] = usePersistentState(`${key}-da`, '');
  const [notes, setNotes, resetNotes] = usePersistentState(`${key}-note`, '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const current = (key: string) => consents.find((c) => c.tipo === key && c.inVigore);
  /** Quale stampa sta arrivando: le altre aspettano (D317). */
  const [printing, setPrinting] = useState<string | null>(null);

  /** Informativa o modulo del consenso: il PDF dal servizio, in una scheda nuova. */
  async function print(path: string) {
    setPrinting(path);
    setError(null);
    setDone(null);
    try {
      openPdf(await apiPdf(path));
    } catch (e) {
      setError(failure(e));
    } finally {
      setPrinting(null);
    }
  }
  const printModule = (c: Consent) =>
    void print(`/api/pazienti/${patientId}/consensi/${c.id}/modulo`);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await fn();
      setDone(ok);
      onChanged();
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api(`/api/pazienti/${patientId}/consensi`, {
        method: 'POST',
        body: {
          tipo: kind,
          stato: status,
          data: day,
          ...(kind === 'altro' ? { descrizione: description.trim() } : {}),
          ...(by.trim() ? { espressoDa: by.trim() } : {}),
          ...(notes.trim() ? { note: notes.trim() } : {}),
        },
      });
      for (const reset of [resetKind, resetStatus, resetDay, resetDescription, resetBy, resetNotes])
        reset();
    }, 'Consenso registrato.');
  }

  const revoke = (c: Consent) =>
    run(
      () =>
        api(`/api/pazienti/${patientId}/consensi/${c.id}/revoca`, {
          method: 'POST',
          body: { data: today },
        }),
      'Consenso revocato.',
    );

  return (
    <section className="riquadro" aria-labelledby="titolo-consensi">
      <h2 id="titolo-consensi">Consensi</h2>
      <p className="aiuto">
        La consultazione del Fascicolo da parte di altri si consente separatamente per ogni
        finalità; il paziente può revocare e poi consentire di nuovo. La Regione registra i consensi
        nella sua anagrafe: qui resta quello che il paziente ha espresso in studio.
      </p>
      <h3 id="titolo-informative">Informative da consegnare</h3>
      <p className="aiuto">
        Si stampano con il nome del paziente e la riga per la firma, sua o di chi lo rappresenta. I
        testi li scrive lo studio, in Strumenti › Informative per i pazienti; il modulo di ogni
        consenso si stampa dalla tabella e dall’elenco dei consensi.
      </p>
      <ul className="elenco-informative" aria-labelledby="titolo-informative">
        {notices.map((n) => (
          <li key={n.tipo}>
            <span>
              <strong>{n.nome}</strong>
              {n.titolo && n.del ? (
                <>
                  : «{n.titolo}», versione del {date(n.del)}
                </>
              ) : (
                <span className="tenue">: non ancora scritta dallo studio</span>
              )}
            </span>
            {n.titolo && (
              <button
                type="button"
                className="pulsante pulsante-piatto"
                disabled={printing !== null}
                onClick={() => void print(`/api/pazienti/${patientId}/informative/${n.tipo}/pdf`)}
              >
                <Icon name="stampa" /> <span>Stampa</span>
                <span className="visivamente-nascosto"> {n.nome}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="tabella-scorrevole">
        <table className="tabella">
          <caption>Consensi del Fascicolo in vigore</caption>
          <thead>
            <tr>
              <th scope="col">Consenso</th>
              <th scope="col">Stato</th>
              <th scope="col">Dal</th>
              <th scope="col">Fonte</th>
              <th scope="col">Azioni</th>
            </tr>
          </thead>
          <tbody>
            {catalog.consensi
              .filter((k) => k.chiave !== 'altro')
              .map((k) => {
                const c = current(k.chiave);
                return (
                  <tr key={k.chiave}>
                    <th scope="row">{k.nome}</th>
                    <td>{c ? CONSENT_STATUS_LABEL[c.stato] : 'Non registrato'}</td>
                    <td>{c ? date(c.stato === 'revocato' ? c.revocatoIl : c.data) : '—'}</td>
                    <td className="tenue">{k.fonte}</td>
                    <td>
                      {c && (
                        <button
                          type="button"
                          className="pulsante pulsante-piatto"
                          disabled={printing !== null}
                          onClick={() => printModule(c)}
                        >
                          <Icon name="stampa" /> <span>Stampa il modulo</span>
                          <span className="visivamente-nascosto"> {k.nome}</span>
                        </button>
                      )}
                      {canWrite && c?.stato === 'dato' && (
                        <button
                          type="button"
                          className="pulsante pulsante-piatto"
                          disabled={busy}
                          onClick={() => void revoke(c)}
                        >
                          <Icon name="annulla" /> <span>Revoca oggi</span>
                          <span className="visivamente-nascosto"> {k.nome}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      {canWrite && (
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend>Registra un consenso</legend>
            <div className="campi-in-riga">
              <div className="campo">
                <label htmlFor="consenso-tipo">Consenso</label>
                <select id="consenso-tipo" value={kind} onChange={(e) => setKind(e.target.value)}>
                  {catalog.consensi.map((k) => (
                    <option key={k.chiave} value={k.chiave}>
                      {k.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo campo-stretto">
                <label htmlFor="consenso-data">Data</label>
                <input
                  id="consenso-data"
                  type="date"
                  required
                  max={today}
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                />
              </div>
            </div>
            {kind === 'altro' && (
              <div className="campo">
                <label htmlFor="consenso-descrizione">Che cosa si consente</label>
                <input
                  id="consenso-descrizione"
                  required
                  maxLength={300}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            )}
            <fieldset className="scelta-in-riga">
              <legend>Il paziente</legend>
              {(['dato', 'negato'] as const).map((s) => (
                <div className="casella" key={s}>
                  <input
                    id={`consenso-${s}`}
                    type="radio"
                    name="consenso-stato"
                    checked={status === s}
                    onChange={() => setStatus(s)}
                  />
                  <label htmlFor={`consenso-${s}`}>
                    {s === 'dato' ? 'Dà il consenso' : 'Nega il consenso'}
                  </label>
                </div>
              ))}
            </fieldset>
            <div className="campi-in-riga">
              <div className="campo">
                <label htmlFor="consenso-da">Espresso da, se non dal paziente</label>
                <input
                  id="consenso-da"
                  maxLength={200}
                  aria-describedby="consenso-da-aiuto"
                  value={by}
                  onChange={(e) => setBy(e.target.value)}
                />
                <p className="aiuto" id="consenso-da-aiuto">
                  Genitore, tutore, amministratore di sostegno o delegato (art. 8, c. 2, 3 e 5).
                  {representatives.length > 0 &&
                    ' Qui sotto chi oggi rappresenta il paziente, dai dati amministrativi.'}
                </p>
                {representatives.length > 0 && (
                  <div className="azioni" role="group" aria-label="Chi rappresenta il paziente">
                    {representatives.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        className="pulsante pulsante-piatto"
                        aria-pressed={by === r.etichetta}
                        onClick={() => setBy(r.etichetta)}
                      >
                        {r.etichetta}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="campo">
                <label htmlFor="consenso-note">Note</label>
                <input
                  id="consenso-note"
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>
            <div className="azioni">
              <button type="submit" className="pulsante pulsante-primario">
                <Icon name="fatto" /> <span>Registra il consenso</span>
              </button>
            </div>
          </fieldset>
        </form>
      )}
      <ErrorMessage error={error} />
      {done && <Notice kind="fatto">{done}</Notice>}
      <details className="storia">
        <summary>Tutti i consensi registrati ({consents.length})</summary>
        <ul className="elenco-semplice">
          {consents.map((c) => (
            <li key={c.id}>
              <span className="cronologia-data">{date(c.data)}</span> {c.nome}:{' '}
              {CONSENT_STATUS_LABEL[c.stato]}
              {c.revocatoIl ? ` il ${date(c.revocatoIl)}` : ''}
              {c.espressoDa ? ` · espresso da ${c.espressoDa}` : ''}
              {c.registratoDa && (
                <span className="tenue"> · registrato da {c.registratoDa}</span>
              )}{' '}
              <button
                type="button"
                className="pulsante pulsante-piatto"
                disabled={printing !== null}
                onClick={() => printModule(c)}
              >
                <Icon name="stampa" /> <span>Modulo</span>
                <span className="visivamente-nascosto">
                  {' '}
                  del consenso {c.nome} del {date(c.data)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function DelegationsSection({
  patientId,
  delegations,
  canWrite,
  onChanged,
}: {
  patientId: string;
  delegations: Delegation[];
  canWrite: boolean;
  onChanged: () => void;
}) {
  const today = studioToday();
  const empty = { nome: '', codiceFiscale: '', telefono: '', email: '', ambito: '', al: '' };
  const [f, setF, resetF] = usePersistentState(`bozza-delega-${patientId}`, empty);
  const [from, setFrom, resetFrom] = usePersistentState(`bozza-delega-${patientId}-dal`, today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await fn();
      setDone(ok);
      onChanged();
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const body: Record<string, string> = {
      nome: f.nome.trim(),
      ambito: f.ambito.trim(),
      dal: from,
    };
    for (const k of ['codiceFiscale', 'telefono', 'email', 'al'] as const)
      if (f[k].trim()) body[k] = f[k].trim();
    void run(async () => {
      await api(`/api/pazienti/${patientId}/deleghe`, { method: 'POST', body });
      resetF();
      resetFrom();
    }, 'Delega registrata.');
  }

  return (
    <section className="riquadro" aria-labelledby="titolo-deleghe">
      <h2 id="titolo-deleghe">Deleghe</h2>
      <p className="aiuto">
        Ricette, numeri di ricetta e promemoria vanno a una persona diversa dal paziente solo se è
        un delegato registrato qui e valido quel giorno (R16).
      </p>
      {delegations.length === 0 ? (
        <p className="tenue">Nessuna delega.</p>
      ) : (
        <ul className="voci">
          {delegations.map((d) => (
            <li key={d.id} className={`voce${d.validaOggi ? '' : ' voce-annullata'}`}>
              <p className="voce-testo">
                <strong>{d.nome}</strong> · {d.ambito}
              </p>
              <p className="voce-dati">
                <span className="etichetta">
                  {d.validaOggi ? 'Valida oggi' : 'Non valida oggi'}
                </span>
                <span>
                  dal {date(d.dal)}
                  {d.al ? ` al ${date(d.al)}` : ''}
                  {d.revocataIl ? ` · revocata il ${date(d.revocataIl)}` : ''}
                </span>
                {d.codiceFiscale && <span className="codice">{d.codiceFiscale}</span>}
                {d.telefono && <span>{d.telefono}</span>}
                {d.email && <span>{d.email}</span>}
              </p>
              {canWrite && !d.revocataIl && (
                <div className="azioni">
                  <button
                    type="button"
                    className="pulsante pulsante-piatto"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          api(`/api/pazienti/${patientId}/deleghe/${d.id}/revoca`, {
                            method: 'POST',
                            body: { data: today },
                          }),
                        'Delega revocata.',
                      )
                    }
                  >
                    <Icon name="annulla" /> <span>Revoca oggi</span>
                    <span className="visivamente-nascosto"> la delega di {d.nome}</span>
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend>Nuova delega</legend>
            <div className="campi-in-riga">
              <div className="campo">
                <label htmlFor="delega-nome">Cognome e nome del delegato</label>
                <input
                  id="delega-nome"
                  required
                  maxLength={200}
                  value={f.nome}
                  onChange={set('nome')}
                />
              </div>
              <div className="campo">
                <label htmlFor="delega-cf">Codice fiscale</label>
                <input
                  id="delega-cf"
                  className="codice"
                  maxLength={16}
                  autoComplete="off"
                  value={f.codiceFiscale}
                  onChange={set('codiceFiscale')}
                />
              </div>
            </div>
            <div className="campi-in-riga">
              <div className="campo">
                <label htmlFor="delega-telefono">Telefono</label>
                <input
                  id="delega-telefono"
                  type="tel"
                  maxLength={40}
                  value={f.telefono}
                  onChange={set('telefono')}
                />
              </div>
              <div className="campo">
                <label htmlFor="delega-email">Email</label>
                <input
                  id="delega-email"
                  type="email"
                  maxLength={200}
                  value={f.email}
                  onChange={set('email')}
                />
              </div>
            </div>
            <div className="campo">
              <label htmlFor="delega-ambito">Per che cosa vale</label>
              <input
                id="delega-ambito"
                required
                maxLength={300}
                placeholder="Ritiro di ricette e promemoria"
                value={f.ambito}
                onChange={set('ambito')}
              />
            </div>
            <div className="campi-in-riga">
              <div className="campo campo-stretto">
                <label htmlFor="delega-dal">Dal</label>
                <input
                  id="delega-dal"
                  type="date"
                  required
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </div>
              <div className="campo campo-stretto">
                <label htmlFor="delega-al">Al (facoltativo)</label>
                <input id="delega-al" type="date" min={from} value={f.al} onChange={set('al')} />
              </div>
            </div>
            <div className="azioni">
              <button type="submit" className="pulsante pulsante-primario">
                <Icon name="fatto" /> <span>Registra la delega</span>
              </button>
            </div>
          </fieldset>
        </form>
      )}
      <ErrorMessage error={error} />
      {done && <Notice kind="fatto">{done}</Notice>}
    </section>
  );
}
