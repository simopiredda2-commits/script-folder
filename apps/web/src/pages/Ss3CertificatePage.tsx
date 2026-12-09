import { SS3_TEXTS, type Ss3CertificateInput } from '@mmg/domain/ss3-certificate';
import { instantOfRomeInput, romeInput } from '@mmg/domain/infectious-disease';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { IssueList, Section, Text } from '../components/InailForm';
import { useBand } from '../components/PatientLayout';
import { api, ApiError } from '../lib/api';
import { problemsOf } from '../lib/disability-certificate';
import { ss3BodyOf, type Ss3Certificate, type Ss3CertificateList } from '../lib/ss3-certificate';
import { date, dateTime } from '../lib/format';
import { useSession } from '../lib/session';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import type { WorkInjuryIssue } from '../lib/work-injury';
import type { Patient, Summary } from './RecordPage';

const unreachable = () => new ApiError(0, 'Servizio non raggiungibile');

/**
 * Certificati medici mod. SS3 del paziente per l'INPS (D428): il certificato che accompagna la
 * domanda di invalidità o di inabilità in ambito previdenziale (assegno ordinario di invalidità,
 * pensione di inabilità). Il medico lo scrive con i dati proposti dalla cartella, il programma lo
 * controlla con i campi obbligatori del modello SS3; il medico lo invia dal servizio dell'INPS e qui
 * registra il numero.
 */
export function Ss3CertificatePage() {
  const { id = '' } = useParams();
  const { isDoctor, state } = useSession();
  const me = state.status === 'ready' ? state.me.id : null;
  const record = useApi<{ paziente: Patient; riepilogo?: Summary | null }>(`/api/pazienti/${id}`);
  useBand(record.data?.paziente, record.data?.riepilogo);
  const list = useApi<Ss3CertificateList>(isDoctor ? `/api/pazienti/${id}/certificati-ss3` : null);
  const [openId, setOpenId] = usePersistentState<string | null>(
    `certificato-ss3-aperto-${id}`,
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const name = record.data
    ? `${record.data.paziente.firstName} ${record.data.paziente.lastName}`
    : 'Paziente';
  const header = (
    <PageHeader
      title="Certificati medici mod. SS3"
      trail={
        <>
          <Link to="/pazienti">Pazienti</Link> <span aria-hidden="true">/</span>{' '}
          <Link to={`/pazienti/${id}`}>{name}</Link> <span aria-hidden="true">/</span>{' '}
          <span>Certificato SS3</span>
        </>
      }
    />
  );
  if (!isDoctor)
    return (
      <>
        {header}
        <Notice kind="info">
          Il certificato mod. SS3 contiene la diagnosi: lo scrive e lo invia all’INPS il medico.
        </Notice>
      </>
    );
  if (list.loading && !list.data) return <Loading what="certificati mod. SS3" />;
  if (!list.data) return <ErrorMessage error={list.error} />;
  const { certificati } = list.data;
  const open = certificati.find((c) => c.id === openId && c.modificabile && c.medicoId === me);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const c = await api<Ss3Certificate>(`/api/pazienti/${id}/certificati-ss3`, {
        method: 'POST',
      });
      setOpenId(c.id);
      list.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e : unreachable());
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {header}
      <p className="aiuto">
        Il certificato medico mod. SS3 accompagna la domanda all’INPS di invalidità o di inabilità
        dei lavoratori (assegno ordinario di invalidità, pensione di inabilità). Il medico lo scrive
        qui, con i dati proposti dalla cartella, e lo invia dal servizio online dell’INPS con le sue
        credenziali: il programma non lo manda. Dopo l’invio, qui si registra il numero che l’INPS
        dà: il paziente presenta la domanda, con quel numero, entro 90 giorni.
      </p>
      {open ? (
        <Ss3CertificateForm
          key={open.id}
          certificate={open}
          onSaved={list.reload}
          onClose={() => {
            setOpenId(null);
            list.reload();
          }}
        />
      ) : (
        <div className="azioni">
          <button
            type="button"
            className="pulsante pulsante-primario"
            disabled={busy}
            onClick={() => void create()}
          >
            <Icon name="aggiungi" /> <span>Nuovo certificato</span>
          </button>
        </div>
      )}
      <ErrorMessage error={error} focus />
      <section aria-labelledby="titolo-certificati-ss3" className="riquadro">
        <h2 id="titolo-certificati-ss3">Certificati</h2>
        {certificati.length === 0 ? (
          <p className="tenue">Nessun certificato mod. SS3.</p>
        ) : (
          <ul className="elenco-certificati">
            {certificati.map((c) => (
              <Ss3CertificateCard
                key={c.id}
                r={c}
                mine={c.medicoId === me}
                editing={c.id === open?.id}
                onEdit={() => setOpenId(c.id)}
                onChange={list.reload}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/**
 * Il modulo del certificato, con le parti del servizio dell'INPS: il paziente, il documento di
 * riconoscimento, i dati del certificato, il medico. Le modifiche non salvate restano nella
 * memoria della scheda (come la ricetta, D68).
 */
function Ss3CertificateForm({
  certificate,
  onSaved,
  onClose,
}: {
  certificate: Ss3Certificate;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [c, setC, resetC] = usePersistentState<Ss3CertificateInput>(
    `bozza-ss3-${certificate.id}`,
    certificate.certificato,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [issues, setIssues] = useState<WorkInjuryIssue[]>([]);
  const [warnings, setWarnings] = useState<WorkInjuryIssue[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const set = (patch: Partial<Ss3CertificateInput>) => setC({ ...c, ...patch });
  const p = c.patient;
  const setPatient = (patch: Partial<Ss3CertificateInput['patient']>) =>
    set({ patient: { ...p, ...patch } });
  const setIdDocument = (patch: Partial<Ss3CertificateInput['patient']['document']>) =>
    setPatient({ document: { ...p.document, ...patch } });
  const setDoctor = (patch: Partial<Ss3CertificateInput['doctor']>) =>
    set({ doctor: { ...c.doctor, ...patch } });
  const k = (s: string) => `ss3-${s}`;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setIssues([]);
    setWarnings([]);
    setDone(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err : unreachable());
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    api<Ss3Certificate>(`/api/certificati-ss3/${certificate.id}`, {
      method: 'PUT',
      body: ss3BodyOf(c),
    });

  const saveAndCheck = () =>
    run(async () => {
      const saved = await save();
      setC(saved.certificato);
      onSaved();
      const res = await api<{ problemi: WorkInjuryIssue[]; avvisi: WorkInjuryIssue[] }>(
        `/api/certificati-ss3/${certificate.id}/controlla`,
        { method: 'POST' },
      );
      setWarnings(res.avvisi);
      if (res.problemi.length) setIssues(res.problemi);
      else
        setDone(
          'Salvato. Nessun problema nei controlli: il certificato si invia dal servizio dell’INPS, poi qui si registra il numero.',
        );
    });

  const saveAndClose = () =>
    run(async () => {
      await save();
      resetC();
      onClose();
    });

  return (
    <form
      className="riquadro modulo-infortunio"
      aria-labelledby="titolo-modulo-ss3"
      onSubmit={(ev) => {
        ev.preventDefault();
        void saveAndCheck();
      }}
    >
      <h2 id="titolo-modulo-ss3">Certificato medico mod. SS3</h2>
      <p className="tenue">
        Medico certificatore: {c.doctor.firstName} {c.doctor.lastName}
      </p>
      <fieldset disabled={busy} className="senza-bordo">
        <Section id={k('paziente')} title="Dati del paziente">
          <p className="aiuto">
            Proposti dalla cartella: il servizio dell’INPS li prende dal suo archivio dopo la
            ricerca con cognome, nome e codice fiscale. Si correggono qui, la cartella resta com’è.
          </p>
          <div className="campi-in-riga">
            <Text
              id={k('cognome')}
              label="Cognome"
              max={200}
              value={p.lastName}
              onChange={(v) => setPatient({ lastName: v })}
            />
            <Text
              id={k('nome')}
              label="Nome"
              max={200}
              value={p.firstName}
              onChange={(v) => setPatient({ firstName: v })}
            />
            <Text
              id={k('codice-fiscale')}
              label="Codice fiscale"
              max={16}
              narrow
              value={p.fiscalCode}
              onChange={(v) => setPatient({ fiscalCode: v })}
            />
          </div>
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={k('sesso')}>Sesso</label>
              <select
                id={k('sesso')}
                value={p.sex ?? ''}
                onChange={(ev) =>
                  setPatient({
                    sex: ev.target.value === '' ? null : (ev.target.value as 'M' | 'F'),
                  })
                }
              >
                <option value="">Non indicato</option>
                <option value="M">M</option>
                <option value="F">F</option>
              </select>
            </div>
            <Text
              id={k('nascita')}
              label="Data di nascita"
              type="date"
              narrow
              value={p.birthDate}
              onChange={(v) => setPatient({ birthDate: v })}
            />
            <Text
              id={k('luogo-nascita')}
              label="Luogo di nascita"
              max={200}
              value={p.birthPlace}
              onChange={(v) => setPatient({ birthPlace: v })}
              help="Il comune, o lo Stato estero."
            />
          </div>
        </Section>

        <Section id={k('documento')} title="Documento di riconoscimento">
          <p className="aiuto">Il documento che il paziente mostra al medico.</p>
          <div className="campi-in-riga">
            <Text
              id={k('documento-tipo')}
              label="Documento"
              max={100}
              value={p.document.kind}
              onChange={(v) => setIdDocument({ kind: v })}
              help="Come nel menu del servizio dell’INPS, per esempio carta d’identità."
            />
            <Text
              id={k('documento-numero')}
              label="Numero"
              max={60}
              value={p.document.number}
              onChange={(v) => setIdDocument({ number: v })}
            />
            <Text
              id={k('documento-ente')}
              label="Rilasciato da"
              max={200}
              value={p.document.issuedBy}
              onChange={(v) => setIdDocument({ issuedBy: v })}
            />
            <Text
              id={k('documento-data')}
              label="Data di rilascio"
              type="date"
              narrow
              value={p.document.issuedOn}
              onChange={(v) => setIdDocument({ issuedOn: v })}
            />
          </div>
        </Section>

        <Section id={k('certificato')} title="Dati del certificato">
          {SS3_TEXTS.map(([key, label]) => (
            <Text
              key={key}
              id={k(key)}
              label={label}
              area
              value={c[key]}
              onChange={(v) => set({ [key]: v })}
            />
          ))}
        </Section>

        <Section id={k('medico')} title="Medico certificatore">
          <div className="campi-in-riga">
            <Text
              id={k('iscrizione')}
              label="Numero di iscrizione all’ordine provinciale dei medici"
              max={20}
              narrow
              value={c.doctor.orderNumber}
              onChange={(v) => setDoctor({ orderNumber: v })}
            />
            <Text
              id={k('luogo')}
              label="Luogo"
              max={200}
              value={c.doctor.place}
              onChange={(v) => setDoctor({ place: v })}
            />
            <Text
              id={k('data')}
              label="Data"
              type="date"
              narrow
              value={c.doctor.date}
              onChange={(v) => setDoctor({ date: v })}
              help="Nel servizio dell’INPS la data è quella dell’invio."
            />
          </div>
        </Section>
      </fieldset>

      {warnings.map((w) => (
        <Notice kind="avviso" key={`${w.field}-${w.message}`}>
          {w.message}
        </Notice>
      ))}
      <IssueList issues={issues} title="Da completare prima dell’invio:" />
      <ErrorMessage error={error} focus />
      {done && <Notice kind="fatto">{done}</Notice>}
      <div className="azioni">
        <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
          <Icon name="ripeti" /> <span>Salva e controlla</span>
        </button>
        <button
          type="button"
          className="pulsante"
          disabled={busy}
          onClick={() => void saveAndClose()}
        >
          <Icon name="fatto" /> <span>Salva e chiudi</span>
        </button>
        <button
          type="button"
          className="pulsante"
          disabled={busy}
          onClick={() => {
            resetC();
            onClose();
          }}
        >
          <Icon name="annulla" /> <span>Chiudi senza salvare</span>
        </button>
      </div>
    </form>
  );
}

/** Un certificato dell'elenco, con le azioni del suo stato. */
function Ss3CertificateCard({
  r,
  mine,
  editing,
  onEdit,
  onChange,
}: {
  r: Ss3Certificate;
  /** Del medico che sta usando il programma: gli altri medici lo leggono, non lo cambiano. */
  mine: boolean;
  editing: boolean;
  onEdit: () => void;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [issues, setIssues] = useState<WorkInjuryIssue[]>([]);
  const [done, setDone] = useState<ReactNode>(null);
  const [sentAt, setSentAt] = useState(() => romeInput(Date.now()));
  const [number, setNumber] = useState('');
  const [reason, setReason] = useState('');
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);
  const base = `/api/certificati-ss3/${r.id}`;
  const k = (s: string) => `ss3-${s}-${r.id}`;
  const c = r.certificato;
  const sentInstant = instantOfRomeInput(sentAt);

  async function run(fn: () => Promise<ReactNode>) {
    setBusy(true);
    setError(null);
    setIssues([]);
    setDone(null);
    try {
      setDone(await fn());
      onChange();
    } catch (err) {
      const e = err instanceof ApiError ? err : unreachable();
      // Il rifiuto per i dati da correggere li elenca; gli altri errori si dicono come sono.
      const problems = problemsOf(e.details);
      if (problems.length) setIssues(problems);
      else setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="scheda-certificato" aria-labelledby={k('titolo')}>
      <h3 id={k('titolo')}>Certificato mod. SS3 del {date(c.doctor.date ?? r.creatoIl)}</h3>
      <p>
        <span className={`stato stato-${r.stato}`}>{r.etichettaStato}</span>
      </p>
      {r.invio && (
        <p>
          Inviato all’INPS il {dateTime(r.invio.il)} · numero{' '}
          <span className="codice">{r.invio.numero}</span> · domanda del paziente entro il{' '}
          {date(r.invio.domandaEntro)}
        </p>
      )}
      {r.scarto && (
        <p className="tenue">
          Scartato il {dateTime(r.scarto.il)}: {r.scarto.motivo}
        </p>
      )}
      {!mine && (
        <p className="tenue">
          Scritto da {c.doctor.firstName} {c.doctor.lastName}: lo cambia solo chi l’ha scritto.
        </p>
      )}
      <div className="azioni">
        {mine && r.modificabile && !editing && (
          <button type="button" className="pulsante" disabled={busy} onClick={onEdit}>
            <Icon name="firma" /> <span>Modifica</span>
          </button>
        )}
        {r.stato !== 'discarded' && (
          <a className="pulsante" href={`${base}/scheda`} target="_blank" rel="noopener">
            <Icon name="stampa" /> <span>Scheda per il servizio dell’INPS (PDF)</span>
          </a>
        )}
      </div>

      {mine && r.inviabile && !editing && (
        <fieldset disabled={busy}>
          <legend>Invio all’INPS</legend>
          <p className="aiuto">
            Il certificato si invia dal servizio online dell’INPS «Certificato SS3 - Istanza di
            invalidità», con le credenziali del medico; poi si consegnano al paziente il certificato
            e l’attestato stampati dal servizio. Qui si registrano il numero che l’INPS dà e quando:
            dopo, il certificato non si modifica più.
          </p>
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={k('inviato-il')}>Inviato il (data e ora)</label>
              <input
                id={k('inviato-il')}
                type="datetime-local"
                value={sentAt}
                onChange={(ev) => setSentAt(ev.target.value)}
              />
            </div>
            <div className="campo">
              <label htmlFor={k('numero')}>Numero del certificato dato dall’INPS</label>
              <input
                id={k('numero')}
                maxLength={60}
                value={number}
                onChange={(ev) => setNumber(ev.target.value)}
              />
            </div>
          </div>
          <div className="azioni">
            <button
              type="button"
              className="pulsante pulsante-primario"
              disabled={busy || !sentInstant || !number.trim()}
              onClick={() =>
                void run(async () => {
                  await api(`${base}/invio`, {
                    method: 'POST',
                    body: { numero: number.trim(), inviatoIl: sentInstant },
                  });
                  return 'Invio registrato: il certificato non si modifica più.';
                })
              }
            >
              <Icon name="fatto" /> <span>Registra l’invio</span>
            </button>
          </div>
        </fieldset>
      )}

      {mine && r.scartabile && !editing && (
        <fieldset disabled={busy}>
          <legend>Scarta la bozza</legend>
          <div className="campo">
            <label htmlFor={k('motivo')}>Motivo</label>
            <div className="campo-con-pulsante">
              <input
                id={k('motivo')}
                maxLength={500}
                value={reason}
                onChange={(ev) => setReason(ev.target.value)}
              />
              <button
                type="button"
                className="pulsante"
                disabled={busy || reason.trim().length < 3}
                onClick={() =>
                  void run(async () => {
                    await api(`${base}/scarta`, {
                      method: 'POST',
                      body: { motivo: reason.trim() },
                    });
                    return 'Scartato: resta nella cartella con il motivo.';
                  })
                }
              >
                <Icon name="annulla" /> <span>Scarta</span>
              </button>
            </div>
          </div>
        </fieldset>
      )}
      <IssueList issues={issues} title="Da correggere prima di registrare l’invio:" />
      <ErrorMessage error={error} focus />
      {done && (
        <div ref={doneRef} tabIndex={-1}>
          <Notice kind="fatto">{done}</Notice>
        </div>
      )}
    </li>
  );
}
