import {
  WORK_INJURY_LIMITS,
  WORK_INJURY_TYPE_LABELS,
  WORK_INJURY_TYPES,
  workInjuryPrognosisDays,
  type WorkInjuryType,
} from '@mmg/domain/work-injury';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { AddressFields, NationPicker, PlaceFields, TownPicker } from '../components/InailPlaces';
import { InailSessionPanel } from '../components/InailSession';
import { useBand } from '../components/PatientLayout';
import { api, ApiError } from '../lib/api';
import { date, dateTime } from '../lib/format';
import { useSession } from '../lib/session';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import {
  ALREADY_RECEIVED_HINT,
  bodyOf,
  DEADLINE_LABELS,
  formOf,
  SEND_ERROR_HINTS,
  type InailSessionView,
  type WorkInjury,
  type WorkInjuryForm,
  type WorkInjuryIssue,
} from '../lib/work-injury';
import type { Patient, Summary } from './RecordPage';

/** Il termine di invio: le 24 del giorno dopo la visita, con il simbolo e la parola (D69). */
export function Deadline({
  on,
  state,
}: {
  on: string;
  state: 'in_time' | 'last_day' | 'late' | null;
}) {
  if (!state) return null;
  return (
    <span className={`termine termine-${state}`}>
      {state !== 'in_time' && <Icon name={state === 'late' ? 'blocco' : 'avviso'} size={18} />}
      <span>
        {DEADLINE_LABELS[state]}: entro le 24 del {date(on)}
      </span>
    </span>
  );
}

/** I problemi dei controlli, prima del file: il messaggio dice già di quale parte si tratta. */
function IssueList({ issues, title }: { issues: WorkInjuryIssue[]; title: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Il fuoco va all'elenco: il pulsante premuto resta, ma chi usa la tastiera deve sapere che
  // cosa correggere (WCAG 2.4.3, audit D259).
  useEffect(() => {
    if (issues.length) ref.current?.focus();
  }, [issues]);
  if (!issues.length) return null;
  return (
    <div ref={ref} tabIndex={-1} className="messaggio messaggio-errore" role="alert">
      <Icon name="blocco" />
      <div>
        <p>{title}</p>
        <ul>
          {issues.map((p) => (
            <li key={`${p.field}-${p.message}`}>{p.message}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * Certificati di infortunio sul lavoro del paziente (D318): il medico scrive il certificato con i
 * dati proposti dalla cartella, il programma lo controlla come l'INAIL e lo mette nel file per
 * l'«Invio tramite file» sul sito dell'INAIL; il protocollo che il sito dà si segna qui. Poi la
 * copia per il lavoratore, il foglio per il datore di lavoro senza la diagnosi, il continuativo.
 */
export function WorkInjuryPage() {
  const { id = '' } = useParams();
  const { isDoctor, state } = useSession();
  const me = state.status === 'ready' ? state.me.id : null;
  const record = useApi<{ paziente: Patient; riepilogo?: Summary | null }>(`/api/pazienti/${id}`);
  useBand(record.data?.paziente, record.data?.riepilogo);
  const list = useApi<{ certificati: WorkInjury[] }>(
    isDoctor ? `/api/pazienti/${id}/infortuni` : null,
  );
  // La sessione con l'INAIL per l'invio dal programma (D319).
  const inail = useApi<InailSessionView>(isDoctor ? '/api/sessione-inail' : null);
  // Il certificato aperto nel modulo resta aperto se si ricarica la pagina.
  const [openId, setOpenId] = usePersistentState<string | null>(`infortunio-aperto-${id}`, null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const name = record.data
    ? `${record.data.paziente.firstName} ${record.data.paziente.lastName}`
    : 'Paziente';
  const header = (
    <PageHeader
      title="Certificati di infortunio sul lavoro"
      trail={
        <>
          <Link to="/pazienti">Pazienti</Link> <span aria-hidden="true">/</span>{' '}
          <Link to={`/pazienti/${id}`}>{name}</Link> <span aria-hidden="true">/</span>{' '}
          <span>Infortunio sul lavoro</span>
        </>
      }
    />
  );
  if (!isDoctor)
    return (
      <>
        {header}
        <Notice kind="info">
          Il certificato di infortunio contiene la diagnosi: lo scrive e lo manda all’INAIL il
          medico.
        </Notice>
      </>
    );
  if (list.loading && !list.data) return <Loading what="certificati di infortunio" />;
  if (!list.data) return <ErrorMessage error={list.error} />;
  const certificates = list.data.certificati;
  const open = certificates.find((c) => c.id === openId && c.modificabile && c.medicoId === me);

  async function create(body?: { continuaDa: string; tipo: WorkInjuryType }) {
    setBusy(true);
    setError(null);
    try {
      const c = await api<WorkInjury>(`/api/pazienti/${id}/infortuni`, {
        method: 'POST',
        ...(body ? { body } : {}),
      });
      setOpenId(c.id);
      list.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {header}
      <p className="aiuto">
        Il certificato va all’INAIL entro le 24 del giorno dopo la visita. Il programma lo controlla
        e lo manda all’INAIL, con la sessione qui sotto, o lo mette nel file per l’«Invio tramite
        file» sul sito dell’INAIL, e allora il protocollo che il sito dà si segna qui. I certificati
        di tutti i pazienti ancora da mandare sono in{' '}
        <Link to="/archivio/infortuni">Certificati di infortunio da inviare</Link>.
      </p>
      {inail.data && <InailSessionPanel session={inail.data} onChange={inail.reload} />}
      {open ? (
        <WorkInjuryFormView
          key={open.id}
          cert={open}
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
            <Icon name="aggiungi" /> <span>Nuovo certificato di infortunio</span>
          </button>
        </div>
      )}
      <ErrorMessage error={error} focus />
      <section aria-labelledby="titolo-infortuni" className="riquadro">
        <h2 id="titolo-infortuni">Certificati</h2>
        {certificates.length === 0 ? (
          <p className="tenue">Nessun certificato di infortunio.</p>
        ) : (
          <ul className="elenco-certificati">
            {certificates.map((c) => (
              <WorkInjuryCard
                key={c.id}
                c={c}
                mine={c.medicoId === me}
                editing={c.id === open?.id}
                onEdit={() => setOpenId(c.id)}
                onContinue={(tipo) => void create({ continuaDa: c.id, tipo })}
                onChange={() => {
                  list.reload();
                  inail.reload();
                }}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** Un campo di testo del modulo, con l'etichetta e il limite dello schema dell'INAIL. */
function Text({
  id,
  label,
  value,
  onChange,
  max,
  help,
  area = false,
  narrow = false,
  type,
}: {
  id: string;
  label: string;
  value: string | null | undefined;
  onChange: (v: string) => void;
  max?: number;
  help?: string;
  area?: boolean;
  narrow?: boolean;
  type?: 'date' | 'time' | 'email';
}) {
  const props = {
    id,
    value: value ?? '',
    maxLength: max,
    'aria-describedby': help ? `${id}-aiuto` : undefined,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  return (
    <div className={narrow ? 'campo campo-stretto' : 'campo'}>
      <label htmlFor={id}>{label}</label>
      {area ? <textarea rows={3} {...props} /> : <input type={type ?? 'text'} {...props} />}
      {help && (
        <p className="aiuto" id={`${id}-aiuto`}>
          {help}
        </p>
      )}
    </div>
  );
}

/** Una domanda sì/no dello schema: sì, no o non indicato. */
function YesNo({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: boolean | null | undefined;
  onChange: (v: boolean | null) => void;
}) {
  const options: [string, boolean | null][] = [
    ['Sì', true],
    ['No', false],
    ['Non indicato', null],
  ];
  return (
    <fieldset className="scelta-in-riga">
      <legend>{label}</legend>
      {options.map(([text, v]) => (
        <div className="casella" key={text}>
          <input
            type="radio"
            id={`${id}-${text}`}
            name={id}
            checked={(value ?? null) === v}
            onChange={() => onChange(v)}
          />
          <label htmlFor={`${id}-${text}`}>{text}</label>
        </div>
      ))}
    </fieldset>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <fieldset id={id} className="sezione-modulo">
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}

const L = WORK_INJURY_LIMITS;

/**
 * Il modulo del certificato, a sezioni come il modulo dell'INAIL: dati del certificato, evento
 * come dichiarato dal lavoratore, dati sanitari, lavoratore, rapporto di lavoro. Le modifiche non
 * salvate restano nella memoria della scheda (come la ricetta, D68).
 */
function WorkInjuryFormView({
  cert,
  onSaved,
  onClose,
}: {
  cert: WorkInjury;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [f, setF, resetF] = usePersistentState<WorkInjuryForm>(
    `bozza-infortunio-${cert.id}`,
    formOf(cert),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [issues, setIssues] = useState<WorkInjuryIssue[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const c = f.c;
  const w = c.worker;
  const set = (patch: Partial<WorkInjuryForm['c']>) => setF({ ...f, c: { ...c, ...patch } });
  const setEvent = (patch: Partial<WorkInjuryForm['c']['event']>) =>
    set({ event: { ...c.event, ...patch } });
  const setWorker = (patch: Partial<WorkInjuryForm['c']['worker']>) =>
    set({ worker: { ...w, ...patch } });
  const setEmployer = (patch: Partial<WorkInjuryForm['c']['employer']>) =>
    set({ employer: { ...c.employer, ...patch } });
  const k = (s: string) => `infortunio-${s}`;
  const eventLabel = c.infectiousDisease
    ? 'Data di manifestazione della malattia'
    : 'Data dell’evento';
  const p = c.prognosis;
  const days =
    p.kind === 'normal' && p.start && p.end && p.end >= p.start
      ? workInjuryPrognosisDays(p.start, p.end)
      : null;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setIssues([]);
    setWarnings([]);
    setDone(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    api<WorkInjury>(`/api/infortuni/${cert.id}`, { method: 'PUT', body: bodyOf(f) });

  const saveAndCheck = () =>
    run(async () => {
      await save();
      onSaved();
      const r = await api<{ problemi: WorkInjuryIssue[]; avvisi: string[] }>(
        `/api/infortuni/${cert.id}/controlla`,
        { method: 'POST' },
      );
      setWarnings(r.avvisi);
      if (r.problemi.length) setIssues(r.problemi);
      else setDone('Salvato. Nessun problema nei controlli: si può mettere nel file per l’INAIL.');
    });

  const saveAndClose = () =>
    run(async () => {
      await save();
      resetF();
      onClose();
    });

  return (
    <form
      className="riquadro modulo-infortunio"
      aria-labelledby="titolo-modulo-infortunio"
      onSubmit={(e) => {
        e.preventDefault();
        void saveAndCheck();
      }}
    >
      <h2 id="titolo-modulo-infortunio">
        Certificato {cert.identificativo} · {WORK_INJURY_TYPE_LABELS[f.tipo].toLowerCase()}
      </h2>
      <p className="tenue">
        Medico certificatore: {cert.medico.firstName} {cert.medico.lastName}
        {cert.medico.fiscalCode ? (
          <>
            {' '}
            · <span className="codice">{cert.medico.fiscalCode}</span>
          </>
        ) : (
          ' · codice fiscale da scrivere nel profilo del medico'
        )}
      </p>
      <fieldset disabled={busy} className="senza-bordo">
        <Section id={k('certificato')} title="Dati del certificato">
          <fieldset className="scelta-in-riga">
            <legend>Tipo di certificato</legend>
            {WORK_INJURY_TYPES.map((t) => (
              <div key={t} className="casella">
                <input
                  type="radio"
                  id={k(`tipo-${t}`)}
                  name={k('tipo')}
                  checked={f.tipo === t}
                  onChange={() => setF({ ...f, tipo: t })}
                />
                <label htmlFor={k(`tipo-${t}`)}>{WORK_INJURY_TYPE_LABELS[t]}</label>
              </div>
            ))}
          </fieldset>
          <div className="campi-in-riga">
            <Text
              id={k('data-visita')}
              label="Data della visita e del rilascio"
              type="date"
              narrow
              value={f.dataVisita}
              onChange={(v) => setF({ ...f, dataVisita: v })}
            />
            <TownPicker
              id={k('comune-visita')}
              label="Comune della visita"
              istat={c.visitIstat}
              at={f.dataVisita}
              onPick={(istat) => set({ visitIstat: istat })}
            />
          </div>
          <div className="casella">
            <input
              type="checkbox"
              id={k('infettiva')}
              checked={c.infectiousDisease}
              onChange={(e) => set({ infectiousDisease: e.target.checked })}
            />
            <label htmlFor={k('infettiva')}>Malattia infettiva o parassitaria</label>
          </div>
        </Section>

        <Section id={k('evento')} title="Evento, come dichiarato dal lavoratore">
          <div className="campi-in-riga">
            <Text
              id={k('data-evento')}
              label={eventLabel}
              type="date"
              narrow
              value={c.event.date}
              onChange={(v) => setEvent({ date: v })}
            />
            <Text
              id={k('ora-evento')}
              label="Ora dell’evento"
              type="time"
              narrow
              value={c.event.time}
              onChange={(v) => setEvent({ time: v })}
            />
          </div>
          <Text
            id={k('luogo-evento')}
            label="Luogo dell’evento"
            max={L.eventPlace}
            help="Località dei lavori, unità produttiva, struttura, nave o altro luogo."
            value={c.event.place}
            onChange={(v) => setEvent({ place: v })}
          />
          <PlaceFields
            idPrefix={k('evento')}
            label="Luogo dell’evento: in Italia o all’estero"
            what="dell’evento"
            value={c.event.location}
            at={c.event.date || f.dataVisita}
            onChange={(location) => setEvent({ location })}
          />
          <div className="campi-in-riga">
            <Text
              id={k('via-evento')}
              label="Indirizzo dell’evento"
              max={L.street}
              value={c.event.street}
              onChange={(v) => setEvent({ street: v })}
            />
            <Text
              id={k('civico-evento')}
              label="Numero civico"
              max={5}
              narrow
              value={c.event.number}
              onChange={(v) => setEvent({ number: v })}
            />
          </div>
          <div className="campi-in-riga">
            <Text
              id={k('abbandono-data')}
              label="Abbandono del lavoro: data"
              type="date"
              narrow
              value={c.event.leftWorkDate}
              onChange={(v) => setEvent({ leftWorkDate: v })}
            />
            <Text
              id={k('abbandono-ora')}
              label="Ora dell’abbandono"
              type="time"
              narrow
              value={c.event.leftWorkTime}
              onChange={(v) => setEvent({ leftWorkTime: v })}
            />
          </div>
          <Text
            id={k('cause')}
            label="Cause e circostanze"
            area
            max={L.causes}
            value={c.event.causes}
            onChange={(v) => setEvent({ causes: v })}
          />
          <Text
            id={k('accertamenti')}
            label="Accertamenti eseguiti"
            area
            max={L.examsDone}
            value={c.event.examsDone}
            onChange={(v) => setEvent({ examsDone: v })}
          />
        </Section>

        <Section id={k('sanitari')} title="Dati sanitari">
          <Text
            id={k('esame-obiettivo')}
            label="Esame obiettivo"
            area
            max={L.objectiveExam}
            value={c.objectiveExam}
            onChange={(v) => set({ objectiveExam: v })}
          />
          <Text
            id={k('diagnosi')}
            label="Diagnosi"
            area
            max={L.diagnosis}
            help="Va all’INAIL e nella copia per il lavoratore; non va nel foglio per il datore di lavoro."
            value={c.diagnosis}
            onChange={(v) => set({ diagnosis: v })}
          />
          <fieldset className="scelta-in-riga">
            <legend>Prognosi</legend>
            {(
              [
                ['normal', 'Periodo'],
                ['absent', 'Assenza di prognosi'],
                ['reserved', 'Prognosi riservata'],
                ['none', 'Nessuna (malattia infettiva o decesso)'],
              ] as const
            ).map(([kind, text]) => (
              <div key={kind} className="casella">
                <input
                  type="radio"
                  id={k(`prognosi-${kind}`)}
                  name={k('prognosi')}
                  checked={p.kind === kind}
                  onChange={() =>
                    set({
                      prognosis:
                        kind === 'normal'
                          ? { kind, start: f.dataVisita, end: '' }
                          : kind === 'reserved'
                            ? { kind, start: f.dataVisita }
                            : { kind },
                    })
                  }
                />
                <label htmlFor={k(`prognosi-${kind}`)}>{text}</label>
              </div>
            ))}
          </fieldset>
          {(p.kind === 'normal' || p.kind === 'reserved') && (
            <div className="campi-in-riga">
              <Text
                id={k('prognosi-inizio')}
                label="Inizio della prognosi"
                type="date"
                narrow
                value={p.start}
                onChange={(v) => set({ prognosis: { ...p, start: v } })}
              />
              {p.kind === 'normal' && (
                <Text
                  id={k('prognosi-fine')}
                  label="Fine della prognosi"
                  type="date"
                  narrow
                  value={p.end}
                  onChange={(v) => set({ prognosis: { ...p, end: v } })}
                />
              )}
              {days !== null && (
                <p className="giorni-prognosi" aria-live="polite">
                  {days} {days === 1 ? 'giorno' : 'giorni'} di prognosi
                </p>
              )}
            </div>
          )}
          <Text
            id={k('prescrizioni')}
            label="Prescrizioni"
            area
            max={L.prescriptions}
            value={c.prescriptions}
            onChange={(v) => set({ prescriptions: v })}
          />
          <Text
            id={k('osservazioni')}
            label="Osservazioni del medico"
            area
            max={L.doctorNotes}
            value={c.doctorNotes}
            onChange={(v) => set({ doctorNotes: v })}
          />
          <YesNo
            id={k('esiti')}
            label="Esiti di lesioni o malattie precedenti"
            value={c.priorInjuries}
            onChange={(v) => set({ priorInjuries: v })}
          />
          {c.priorInjuries && (
            <Text
              id={k('esiti-testo')}
              label="Quali"
              area
              max={L.priorInjuries}
              value={c.priorInjuriesNotes}
              onChange={(v) => set({ priorInjuriesNotes: v })}
            />
          )}
          <YesNo
            id={k('invalidita')}
            label="Invalidità già riconosciute"
            value={c.recognizedDisabilities}
            onChange={(v) => set({ recognizedDisabilities: v })}
          />
          {c.recognizedDisabilities && (
            <Text
              id={k('invalidita-testo')}
              label="Quali"
              area
              max={L.disabilities}
              value={c.recognizedDisabilitiesNotes}
              onChange={(v) => set({ recognizedDisabilitiesNotes: v })}
            />
          )}
          <YesNo
            id={k('ricovero')}
            label="Ricoverato"
            value={c.hospitalized}
            onChange={(v) => set({ hospitalized: v })}
          />
          {c.hospitalized && (
            <Text
              id={k('struttura')}
              label="Struttura di ricovero"
              max={L.hospital}
              value={c.hospital}
              onChange={(v) => set({ hospital: v })}
            />
          )}
          <div className="campi-in-riga">
            <Text
              id={k('decesso')}
              label="Data del decesso"
              type="date"
              narrow
              help="Solo se il lavoratore è deceduto."
              value={c.deathDate}
              onChange={(v) => set({ deathDate: v })}
            />
          </div>
          {c.deathDate && (
            <>
              <YesNo
                id={k('autopsia')}
                label="Autopsia giudiziaria"
                value={c.judicialAutopsy}
                onChange={(v) => set({ judicialAutopsy: v })}
              />
              <YesNo
                id={k('riscontro')}
                label="Riscontro diagnostico"
                value={c.diagnosticFinding}
                onChange={(v) => set({ diagnosticFinding: v })}
              />
            </>
          )}
        </Section>

        <Section id={k('lavoratore')} title="Lavoratore">
          <p className="aiuto">Dalla cartella; si correggono qui solo per questo certificato.</p>
          <div className="campi-in-riga">
            <Text
              id={k('cf')}
              label="Codice fiscale"
              max={16}
              value={w.fiscalCode}
              onChange={(v) => setWorker({ fiscalCode: v.toUpperCase() })}
            />
            <Text
              id={k('cognome')}
              label="Cognome"
              max={L.name}
              value={w.lastName}
              onChange={(v) => setWorker({ lastName: v })}
            />
            <Text
              id={k('nome')}
              label="Nome"
              max={L.name}
              value={w.firstName}
              onChange={(v) => setWorker({ firstName: v })}
            />
          </div>
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={k('sesso')}>Sesso</label>
              <select
                id={k('sesso')}
                value={w.sex}
                onChange={(e) => setWorker({ sex: e.target.value as 'M' | 'F' })}
              >
                <option value="M">Maschile</option>
                <option value="F">Femminile</option>
              </select>
            </div>
            <Text
              id={k('nascita')}
              label="Data di nascita"
              type="date"
              narrow
              value={w.birthDate}
              onChange={(v) => setWorker({ birthDate: v })}
            />
            <NationPicker
              id={k('cittadinanza')}
              label="Cittadinanza"
              code={w.citizenship}
              show="citizenship"
              onPick={(citizenship) => setWorker({ citizenship })}
            />
          </div>
          <PlaceFields
            idPrefix={k('nascita-luogo')}
            label="Luogo di nascita"
            what="di nascita"
            value={w.birthPlace}
            at={w.birthDate}
            onChange={(birthPlace) => setWorker({ birthPlace })}
          />
          <p className="aiuto">
            Il comune di nascita è quello valido alla data di nascita, con il suo codice ISTAT di
            allora: la ricerca mostra i comuni di quella data.
          </p>
          <fieldset>
            <legend>Recapiti (almeno uno)</legend>
            <div className="campi-in-riga">
              <div className="campo campo-stretto">
                <label htmlFor={k('tel-prefisso')}>Telefono: prefisso</label>
                <input
                  id={k('tel-prefisso')}
                  inputMode="numeric"
                  maxLength={5}
                  value={w.phone.prefix}
                  onChange={(e) => setWorker({ phone: { ...w.phone, prefix: e.target.value } })}
                />
              </div>
              <div className="campo">
                <label htmlFor={k('tel-numero')}>Telefono: numero</label>
                <input
                  id={k('tel-numero')}
                  inputMode="tel"
                  maxLength={15}
                  value={w.phone.number}
                  onChange={(e) => setWorker({ phone: { ...w.phone, number: e.target.value } })}
                />
              </div>
              <div className="campo campo-stretto">
                <label htmlFor={k('cell-prefisso')}>Cellulare: prefisso</label>
                <input
                  id={k('cell-prefisso')}
                  inputMode="numeric"
                  maxLength={5}
                  value={w.mobile.prefix}
                  onChange={(e) => setWorker({ mobile: { ...w.mobile, prefix: e.target.value } })}
                />
              </div>
              <div className="campo">
                <label htmlFor={k('cell-numero')}>Cellulare: numero</label>
                <input
                  id={k('cell-numero')}
                  inputMode="tel"
                  maxLength={15}
                  value={w.mobile.number}
                  onChange={(e) => setWorker({ mobile: { ...w.mobile, number: e.target.value } })}
                />
              </div>
            </div>
            <p className="aiuto">
              Il prefisso internazionale senza gli zeri iniziali: 39 per l’Italia.
            </p>
            <div className="campi-in-riga">
              <Text
                id={k('email')}
                label="Email"
                type="email"
                max={L.email}
                value={w.email}
                onChange={(v) => setWorker({ email: v })}
              />
              <Text
                id={k('pec')}
                label="PEC"
                type="email"
                max={L.email}
                value={w.pec}
                onChange={(v) => setWorker({ pec: v })}
              />
            </div>
          </fieldset>
          <AddressFields
            idPrefix={k('residenza')}
            label="Residenza"
            what="di residenza"
            value={w.residence}
            at={f.dataVisita}
            onChange={(residence) => setWorker({ residence })}
          />
          <div className="casella">
            <input
              type="checkbox"
              id={k('con-domicilio')}
              checked={f.conDomicilio}
              onChange={(e) => setF({ ...f, conDomicilio: e.target.checked })}
            />
            <label htmlFor={k('con-domicilio')}>
              Domicilio diverso dalla residenza (obbligatorio, in Italia, con la residenza
              all’estero)
            </label>
          </div>
          {f.conDomicilio && (
            <AddressFields
              idPrefix={k('domicilio')}
              label="Domicilio"
              what="del domicilio"
              value={w.domicile}
              at={f.dataVisita}
              onChange={(domicile) => setWorker({ domicile })}
            />
          )}
          <div className="casella">
            <input
              type="checkbox"
              id={k('con-cure')}
              checked={f.conDomicilioCure}
              onChange={(e) => setF({ ...f, conDomicilioCure: e.target.checked })}
            />
            <label htmlFor={k('con-cure')}>Domicilio per le cure diverso</label>
          </div>
          {f.conDomicilioCure && (
            <>
              <AddressFields
                idPrefix={k('cure')}
                label="Domicilio per le cure"
                what="del domicilio per le cure"
                value={w.careDomicile}
                at={f.dataVisita}
                onChange={(a) => setWorker({ careDomicile: { ...w.careDomicile, ...a } })}
              />
              <Text
                id={k('presso')}
                label="Presso"
                max={L.careOf}
                value={w.careDomicile.careOf}
                onChange={(v) => setWorker({ careDomicile: { ...w.careDomicile, careOf: v } })}
              />
            </>
          )}
        </Section>

        <Section id={k('datore')} title="Rapporto di lavoro (facoltativo)">
          <Text
            id={k('ragione-sociale')}
            label="Datore di lavoro"
            max={L.employer}
            value={c.employer.name}
            onChange={(v) => setEmployer({ name: v })}
          />
          <Text
            id={k('mansione')}
            label="Mansione"
            max={L.task}
            value={c.employer.task}
            onChange={(v) => setEmployer({ task: v })}
          />
          <div className="campi-in-riga">
            <Text
              id={k('datore-via')}
              label="Via o piazza della sede"
              max={L.street}
              value={c.employer.street}
              onChange={(v) => setEmployer({ street: v })}
            />
            <Text
              id={k('datore-civico')}
              label="Numero civico"
              max={5}
              narrow
              value={c.employer.number}
              onChange={(v) => setEmployer({ number: v })}
            />
            <Text
              id={k('datore-cap')}
              label="CAP"
              max={5}
              narrow
              value={c.employer.postalCode}
              onChange={(v) => setEmployer({ postalCode: v })}
            />
            <Text
              id={k('datore-asl')}
              label="ASL"
              max={5}
              narrow
              value={c.employer.asl}
              onChange={(v) => setEmployer({ asl: v.toUpperCase() })}
            />
          </div>
          <TownPicker
            id={k('datore-comune')}
            label="Comune della sede"
            istat={c.employer.istatCode}
            at={f.dataVisita}
            onPick={(istat) => setEmployer({ istatCode: istat })}
          />
        </Section>
      </fieldset>

      {warnings.map((m) => (
        <Notice kind="avviso" key={m}>
          {m}
        </Notice>
      ))}
      <IssueList issues={issues} title="Da correggere prima del file per l’INAIL:" />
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
            resetF();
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
function WorkInjuryCard({
  c,
  mine,
  editing,
  onEdit,
  onContinue,
  onChange,
}: {
  c: WorkInjury;
  /** Del medico che sta usando il programma: gli altri medici lo leggono, non lo cambiano. */
  mine: boolean;
  editing: boolean;
  onEdit: () => void;
  onContinue: (tipo: WorkInjuryType) => void;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [issues, setIssues] = useState<WorkInjuryIssue[]>([]);
  const [done, setDone] = useState<ReactNode>(null);
  const [protocol, setProtocol] = useState('');
  const [sentOn, setSentOn] = useState('');
  const [reason, setReason] = useState('');
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);
  const base = `/api/infortuni/${c.id}`;
  const k = (s: string) => `${s}-${c.id}`;
  // Una registrazione incompleta non ferma l'elenco.
  const prognosis = (c.certificato as Partial<typeof c.certificato>).prognosis;

  async function run(fn: () => Promise<ReactNode>) {
    setBusy(true);
    setError(null);
    setIssues([]);
    setDone(null);
    try {
      setDone(await fn());
      onChange();
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile');
      const listed = (
        err.details as { certificati?: { problemi: WorkInjuryIssue[] }[] } | undefined
      )?.certificati?.flatMap((x) => x.problemi);
      if (listed?.length) setIssues(listed);
      else setError(err);
    } finally {
      setBusy(false);
    }
  }

  /** L'invio dal programma (D319): l'esito non riuscito è un errore, con che cosa fare. */
  const sendNow = () =>
    run(async () => {
      const r = await api<WorkInjury>(`${base}/invia`, { method: 'POST' });
      if (r.stato === 'sent')
        return (
          <>
            Inviato all’INAIL: protocollo <span className="codice">{r.protocollo}</span>.
          </>
        );
      throw new ApiError(
        0,
        r.invio.giaRicevuto
          ? ALREADY_RECEIVED_HINT
          : r.invio.tipoErrore
            ? SEND_ERROR_HINTS[r.invio.tipoErrore]
            : 'Invio non riuscito',
      );
    });

  const notArrived = () =>
    run(async () => {
      await api(`${base}/non-arrivato`, { method: 'POST' });
      return 'Segnato come non arrivato: il certificato si può rimandare.';
    });

  const prepareFile = () =>
    run(async () => {
      const f = await api<{ id: string; nome: string }>('/api/infortuni-file', {
        method: 'POST',
        body: { certificati: [c.id] },
      });
      return (
        <>
          File pronto: <a href={`/api/infortuni-file/${f.id}`}>scarica {f.nome}</a>. Caricalo sul
          sito dell’INAIL («Invio tramite file») e poi segna qui il protocollo.
        </>
      );
    });

  return (
    <li className="scheda-certificato" aria-labelledby={k('titolo')}>
      <h3 id={k('titolo')}>
        {c.etichettaTipo} · visita del {date(c.dataVisita)} · identificativo{' '}
        <span className="codice">{c.identificativo}</span>
      </h3>
      <p>
        <span className={`stato stato-${c.stato}`}>{c.etichettaStato}</span>{' '}
        <Deadline on={c.termine.il} state={c.termine.stato} />
        {c.giorniPrognosi !== null && (
          <>
            {' '}
            · {c.giorniPrognosi} {c.giorniPrognosi === 1 ? 'giorno' : 'giorni'} di prognosi
          </>
        )}
        {prognosis?.kind === 'reserved' && ' · prognosi riservata'}
        {prognosis?.kind === 'absent' && ' · assenza di prognosi'}
      </p>
      {c.protocollo && (
        <p>
          Protocollo dell’INAIL <span className="codice">{c.protocollo}</span>
          {c.inviatoIl ? ` · inviato il ${date(c.inviatoIl)}` : ''}
        </p>
      )}
      {c.stato === 'sent' && c.invio.canale === 'servizio' && (
        <p>
          Inviato dal programma
          {c.invio.sede ? ` · sede dell’INAIL ${c.invio.sede}` : ''}
          {c.invio.idInail && (
            <>
              {' '}
              · identificativo dell’INAIL <span className="codice">{c.invio.idInail}</span>
            </>
          )}
        </p>
      )}
      {c.stato === 'sending' && !c.invioInterrotto && (
        <p className="tenue">Invio all’INAIL in corso.</p>
      )}
      {c.invioInterrotto && (
        <Notice kind="avviso">
          L’invio è partito alle {c.invio.partitoIl ? dateTime(c.invio.partitoIl) : '—'} e l’INAIL
          non ha risposto. Se il certificato è arrivato (sul sito dell’INAIL lo vedi fra i
          certificati inviati), segna il protocollo; se no, segnalo come non arrivato e rimandalo.
        </Notice>
      )}
      {c.stato === 'error' && c.invio.tipoErrore && (
        <Notice kind="errore">
          <p>
            {c.invio.giaRicevuto ? ALREADY_RECEIVED_HINT : SEND_ERROR_HINTS[c.invio.tipoErrore]}
          </p>
          {c.invio.errori.length > 0 ? (
            <ul>
              {c.invio.errori.map((e) => (
                <li key={e.code}>
                  {e.text} <span className="codice">({e.code})</span>
                </li>
              ))}
            </ul>
          ) : (
            c.invio.messaggio && <p>{c.invio.messaggio}</p>
          )}
        </Notice>
      )}
      {c.invio.avvisi.length > 0 && (
        <Notice kind="avviso">
          <p>Avvisi dell’INAIL:</p>
          <ul>
            {c.invio.avvisi.map((e) => (
              <li key={e.code}>
                {e.text} <span className="codice">({e.code})</span>
              </li>
            ))}
          </ul>
        </Notice>
      )}
      {c.scarto && (
        <p className="tenue">
          Scartato il {dateTime(c.scarto.il)}: {c.scarto.motivo}
        </p>
      )}
      {!mine && (
        <p className="tenue">
          Scritto da {c.medico.firstName} {c.medico.lastName}: lo cambia solo chi lo ha scritto.
        </p>
      )}
      <div className="azioni">
        {mine && c.modificabile && !editing && (
          <button type="button" className="pulsante" disabled={busy} onClick={onEdit}>
            <Icon name="firma" /> <span>Modifica</span>
          </button>
        )}
        {mine && c.inviabile && (
          <button
            type="button"
            className="pulsante pulsante-primario"
            disabled={busy || editing}
            onClick={() => void sendNow()}
          >
            <Icon name="firma" /> <span>Invia all’INAIL</span>
          </button>
        )}
        {mine && c.stato === 'draft' && (
          <button
            type="button"
            className={c.inviabile ? 'pulsante' : 'pulsante pulsante-primario'}
            disabled={busy || editing}
            onClick={() => void prepareFile()}
          >
            <Icon name="archivio" /> <span>Prepara il file per l’INAIL</span>
          </button>
        )}
        {mine && c.invioInterrotto && (
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() => void notArrived()}
          >
            <Icon name="annulla" /> <span>Non è arrivato all’INAIL</span>
          </button>
        )}
        {mine && c.fileId && c.stato === 'file' && (
          <a className="pulsante" href={`/api/infortuni-file/${c.fileId}`}>
            <Icon name="archivio" /> <span>Scarica il file per l’INAIL</span>
          </a>
        )}
        {(c.stato === 'file' || c.stato === 'sent') && (
          <>
            <a
              className="pulsante"
              href={`${base}/copia?per=lavoratore`}
              target="_blank"
              rel="noopener"
            >
              <Icon name="stampa" /> <span>Copia per il lavoratore (PDF)</span>
            </a>
            <a
              className="pulsante"
              href={`${base}/copia?per=datore`}
              target="_blank"
              rel="noopener"
            >
              <Icon name="stampa" /> <span>Dati per il datore di lavoro (PDF)</span>
            </a>
          </>
        )}
        {mine && c.riapribile && (
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api(`${base}/riapri`, { method: 'POST' });
                return 'Riaperto: il certificato è di nuovo una bozza. Il file di prima resta com’era: non caricarlo.';
              })
            }
          >
            <Icon name="indietro" /> <span>Riapri per correggere</span>
          </button>
        )}
        {mine && c.continuabile && (
          <>
            <button
              type="button"
              className="pulsante"
              disabled={busy}
              onClick={() => onContinue('C')}
            >
              <Icon name="aggiungi" /> <span>Continuativo</span>
            </button>
            <button
              type="button"
              className="pulsante"
              disabled={busy}
              onClick={() => onContinue('D')}
            >
              <Icon name="aggiungi" /> <span>Definitivo</span>
            </button>
          </>
        )}
      </div>

      {mine && c.protocolloDaSegnare && (
        <fieldset disabled={busy}>
          <legend>
            {c.invioInterrotto || c.stato === 'error'
              ? 'Protocollo dell’INAIL, se è arrivato'
              : 'Protocollo dato dal sito dell’INAIL'}
          </legend>
          <div className="campi-in-riga">
            <div className="campo">
              <label htmlFor={k('protocollo')}>Protocollo</label>
              <input
                id={k('protocollo')}
                className="codice"
                maxLength={60}
                value={protocol}
                aria-describedby={k('protocollo-aiuto')}
                onChange={(e) => setProtocol(e.target.value.trim())}
              />
              <p className="aiuto" id={k('protocollo-aiuto')}>
                Come E.INAIL.21520.13/05/2026.0000001: sede, data dell’invio, numero.
              </p>
            </div>
            <div className="campo campo-stretto">
              <label htmlFor={k('inviato-il')}>Inviato il</label>
              <input
                id={k('inviato-il')}
                type="date"
                value={sentOn}
                onChange={(e) => setSentOn(e.target.value)}
              />
            </div>
          </div>
          <button
            type="button"
            className="pulsante"
            disabled={!protocol || !sentOn}
            onClick={() =>
              void run(async () => {
                await api(`${base}/protocollo`, {
                  method: 'POST',
                  body: { protocollo: protocol, inviatoIl: sentOn },
                });
                return 'Protocollo registrato: il certificato è inviato.';
              })
            }
          >
            <Icon name="fatto" /> <span>Segna il protocollo</span>
          </button>
        </fieldset>
      )}

      {mine && c.scartabile && !editing && (
        <fieldset disabled={busy}>
          <legend>Scarta il certificato (mai arrivato all’INAIL)</legend>
          <div className="campo">
            <label htmlFor={k('motivo')}>Motivo</label>
            <div className="campo-con-pulsante">
              <input id={k('motivo')} value={reason} onChange={(e) => setReason(e.target.value)} />
              <button
                type="button"
                className="pulsante"
                disabled={reason.trim().length < 3}
                onClick={() =>
                  void run(async () => {
                    await api(`${base}/scarta`, { method: 'POST', body: { motivo: reason } });
                    return 'Certificato scartato: i dati restano, con il motivo.';
                  })
                }
              >
                <Icon name="annulla" /> <span>Scarta</span>
              </button>
            </div>
          </div>
        </fieldset>
      )}
      <IssueList issues={issues} title="Da correggere prima del file per l’INAIL:" />
      <ErrorMessage error={error} focus />
      {done && (
        <div ref={doneRef} tabIndex={-1}>
          <Notice kind="fatto">{done}</Notice>
        </div>
      )}
    </li>
  );
}
