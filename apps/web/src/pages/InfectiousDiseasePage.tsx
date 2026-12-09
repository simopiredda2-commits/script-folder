import {
  INFECTIOUS_CASE_CLASS_LABELS,
  INFECTIOUS_CASE_CLASSES,
  INFECTIOUS_SENDING_MEANS,
  INFECTIOUS_SENDING_MEANS_LABELS,
  INFECTIOUS_TEXT_MAX,
  infectiousDeadline,
  instantOfRomeInput,
  romeInput,
  type InfectiousSendingMeans,
} from '@mmg/domain/infectious-disease';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { IssueList, Section, Text, YesNo } from '../components/InailForm';
import { useBand } from '../components/PatientLayout';
import { api, ApiError } from '../lib/api';
import { dateTime } from '../lib/format';
import {
  bodyOf,
  detectedAtProblem,
  diseaseFromList,
  diseaseTitle,
  formOf,
  problemsOf,
  type InfectiousDeadlineState,
  type InfectiousDisease,
  type InfectiousDiseaseContent,
  type InfectiousDiseaseForm,
  type InfectiousListSearch,
} from '../lib/infectious-disease';
import { useSession } from '../lib/session';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import type { WorkInjuryIssue } from '../lib/work-injury';
import type { Patient, Summary } from './RecordPage';

const LONG = INFECTIOUS_TEXT_MAX;
const unreachable = () => new ApiError(0, 'Servizio non raggiungibile');

/**
 * Il termine della segnalazione (art. 5, c. 1): 12 ore dal rilevamento per le malattie che
 * generano allerta, 48 per le altre. Finché la malattia o l'allerta mancano, il termine non si sa.
 */
export function InfectiousDeadline({
  hours,
  by,
  state,
  sent = false,
}: {
  hours: number | null;
  by: string | null;
  state: InfectiousDeadlineState | null;
  sent?: boolean;
}) {
  if (!state) return null;
  if (state === 'unknown' || !hours || !by)
    return (
      <span className="termine termine-last_day">
        <Icon name="avviso" size={18} />
        <span>Termine da stabilire: manca la malattia, o se genera allerta</span>
      </span>
    );
  const late = state === 'late';
  const label = sent
    ? late
      ? 'Inviata oltre il termine'
      : 'Inviata nel termine'
    : late
      ? 'Oltre il termine'
      : 'Da inviare';
  return (
    <span className={`termine termine-${late ? 'late' : 'in_time'}`}>
      {late && <Icon name="blocco" size={18} />}
      <span>
        {label}: {hours} ore, entro il {dateTime(by)}
      </span>
    </span>
  );
}

/**
 * Segnalazioni di malattie infettive del paziente all'ASL (D426, DM 7 marzo 2022): il medico
 * sceglie la malattia dall'elenco dell'allegato A, o la scrive se non c'è; completa i dati
 * dell'allegato B proposti dalla cartella; dà l'informativa dell'allegato C prima di segnalare;
 * manda la scheda con il mezzo che l'ASL indica e qui registra quando, come e a chi.
 */
export function InfectiousDiseasePage() {
  const { id = '' } = useParams();
  const { isDoctor, state } = useSession();
  const me = state.status === 'ready' ? state.me.id : null;
  const record = useApi<{ paziente: Patient; riepilogo?: Summary | null }>(`/api/pazienti/${id}`);
  useBand(record.data?.paziente, record.data?.riepilogo);
  const list = useApi<{ segnalazioni: InfectiousDisease[] }>(
    isDoctor ? `/api/pazienti/${id}/malattie-infettive` : null,
  );
  const [openId, setOpenId] = usePersistentState<string | null>(`segnalazione-aperta-${id}`, null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const name = record.data
    ? `${record.data.paziente.firstName} ${record.data.paziente.lastName}`
    : 'Paziente';
  const header = (
    <PageHeader
      title="Segnalazioni di malattia infettiva"
      trail={
        <>
          <Link to="/pazienti">Pazienti</Link> <span aria-hidden="true">/</span>{' '}
          <Link to={`/pazienti/${id}`}>{name}</Link> <span aria-hidden="true">/</span>{' '}
          <span>Malattia infettiva</span>
        </>
      }
    />
  );
  if (!isDoctor)
    return (
      <>
        {header}
        <Notice kind="info">
          La segnalazione di malattia infettiva contiene la diagnosi: la scrive e la manda all’ASL
          il medico.
        </Notice>
      </>
    );
  if (list.loading && !list.data) return <Loading what="segnalazioni di malattia infettiva" />;
  if (!list.data) return <ErrorMessage error={list.error} />;
  const reports = list.data.segnalazioni;
  const open = reports.find((r) => r.id === openId && r.modificabile && r.medicoId === me);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<InfectiousDisease>(`/api/pazienti/${id}/malattie-infettive`, {
        method: 'POST',
      });
      setOpenId(r.id);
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
        Il medico che rileva un caso di malattia infettiva, anche solo sospetto, lo segnala alla
        struttura dell’ASL competente per territorio: entro 12 ore per le malattie che generano
        allerta, entro 48 ore per le altre (DM 7 marzo 2022, art. 4 e 5). Prima della segnalazione
        dà al paziente l’informativa. La scheda si manda con il mezzo che l’ASL indica; qui si
        registra quando, come e a chi.
      </p>
      {open ? (
        <InfectiousDiseaseFormView
          key={open.id}
          report={open}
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
            <Icon name="aggiungi" /> <span>Nuova segnalazione</span>
          </button>
        </div>
      )}
      <ErrorMessage error={error} focus />
      <section aria-labelledby="titolo-segnalazioni" className="riquadro">
        <h2 id="titolo-segnalazioni">Segnalazioni</h2>
        {reports.length === 0 ? (
          <p className="tenue">Nessuna segnalazione di malattia infettiva.</p>
        ) : (
          <ul className="elenco-certificati">
            {reports.map((r) => (
              <InfectiousDiseaseCard
                key={r.id}
                r={r}
                mine={r.medicoId === me}
                editing={r.id === open?.id}
                onEdit={() => setOpenId(r.id)}
                onChange={list.reload}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** La ricerca nell'elenco dell'allegato A: per nome, codice ICD-9-CM o codice PREMAL. */
function DiseaseSearch({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (r: InfectiousListSearch['malattie'][number]) => void;
}) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<InfectiousListSearch | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function search() {
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams(q.trim() ? { q: q.trim() } : {});
      setFound(await api<InfectiousListSearch>(`/api/malattie-infettive?${params}`));
    } catch (e) {
      setError(e instanceof ApiError ? e : unreachable());
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ricerca-elenco-139">
      <div className="campo">
        <label htmlFor="infettiva-cerca">Cerca nell’elenco delle malattie (allegato A)</label>
        <div className="campo-con-pulsante">
          <input
            id="infettiva-cerca"
            type="search"
            value={q}
            disabled={disabled}
            aria-describedby="infettiva-cerca-aiuto"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void search();
              }
            }}
          />
          <button
            type="button"
            className="pulsante"
            disabled={disabled || busy}
            onClick={() => void search()}
          >
            <Icon name="cerca" /> <span>Cerca</span>
          </button>
        </div>
        <p className="aiuto" id="infettiva-cerca-aiuto">
          Nome («morbillo», «lyme»), codice ICD-9-CM del decreto («055») o codice PREMAL («0663ZI»).
          Senza parole, tutto l’elenco.
        </p>
      </div>
      <ErrorMessage error={error} />
      {found && !found.disponibile && (
        <Notice kind="avviso">
          L’elenco delle malattie dell’allegato A non è nelle banche dati: entra quando una persona
          ha controllato la trascrizione. Intanto la malattia si scrive come «fuori elenco», con
          l’allerta scelta dal medico.
        </Notice>
      )}
      {found?.disponibile && (
        <>
          <p className="tenue" aria-live="polite">
            {found.totale === 0
              ? 'Nessuna malattia trovata.'
              : `${found.totale} ${found.totale === 1 ? 'malattia' : 'malattie'}${found.totale > found.malattie.length ? `, le prime ${found.malattie.length}: precisa la ricerca` : ''}.`}{' '}
            {found.controllatoDa && `Elenco controllato da: ${found.controllatoDa}.`}
          </p>
          <ul className="risultati">
            {found.malattie.map((r) => (
              <li key={r.codicePremal} className="risultato">
                <div>
                  <p>
                    <span className="codice">{r.codice}</span> <strong>{r.malattia}</strong>
                  </p>
                  <p className="tenue">
                    PREMAL <span className="codice">{r.codicePremal}</span>
                    {r.malattiaPremal !== r.malattia && ` · ${r.malattiaPremal}`} ·{' '}
                    {r.allerta ? 'genera allerta: 12 ore' : 'non genera allerta: 48 ore'}
                    {r.notaDecreto && ` · ${r.notaDecreto}`}
                    {r.notaTrascrizione && ` · ${r.notaTrascrizione}`}
                  </p>
                </div>
                <button
                  type="button"
                  className="pulsante"
                  disabled={disabled}
                  onClick={() => onPick(r)}
                >
                  <Icon name="aggiungi" /> <span>Scegli</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Una domanda a tre risposte con le parole sue: sì, no o non ancora indicato. */
function Choice<T extends string | boolean | null>({
  id,
  legend,
  value,
  options,
  onChange,
}: {
  id: string;
  legend: string;
  value: T;
  options: [string, T][];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="scelta-in-riga">
      <legend>{legend}</legend>
      {options.map(([text, v]) => (
        <div className="casella" key={text}>
          <input
            type="radio"
            id={`${id}-${String(v)}`}
            name={id}
            checked={value === v}
            onChange={() => onChange(v)}
          />
          <label htmlFor={`${id}-${String(v)}`}>{text}</label>
        </div>
      ))}
    </fieldset>
  );
}

/**
 * Il modulo della segnalazione, a sezioni come l'allegato B: la malattia e il caso, il paziente, i
 * dati sanitari, le informazioni per la classificazione, l'informativa. Le modifiche non salvate
 * restano nella memoria della scheda (come la ricetta, D68).
 */
function InfectiousDiseaseFormView({
  report,
  onSaved,
  onClose,
}: {
  report: InfectiousDisease;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [f, setF, resetF] = usePersistentState<InfectiousDiseaseForm>(
    `bozza-segnalazione-${report.id}`,
    formOf(report),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [issues, setIssues] = useState<WorkInjuryIssue[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const c = f.segnalazione;
  const set = (patch: Partial<InfectiousDiseaseContent>) =>
    setF({ ...f, segnalazione: { ...c, ...patch } });
  const setPatient = (patch: Partial<InfectiousDiseaseContent['patient']>) =>
    set({ patient: { ...c.patient, ...patch } });
  const setHospital = (patch: Partial<InfectiousDiseaseContent['hospital']>) =>
    set({ hospital: { ...c.hospital, ...patch } });
  const setLab = (patch: Partial<InfectiousDiseaseContent['laboratory']>) =>
    set({ laboratory: { ...c.laboratory, ...patch } });
  const setNotice = (patch: Partial<InfectiousDiseaseContent['notice']>) =>
    set({ notice: { ...c.notice, ...patch } });
  const k = (s: string) => `infettiva-${s}`;
  const d = c.disease;
  const detected = instantOfRomeInput(f.rilevatoIl);
  const deadline = detected ? infectiousDeadline(detected, d?.alert) : null;
  const doctor = report.medico;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setIssues([]);
    setWarnings([]);
    setDone(null);
    try {
      const wrong = detectedAtProblem(f);
      if (wrong) {
        setIssues([{ field: 'rilevato', message: wrong }]);
        return;
      }
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e : unreachable());
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    api<InfectiousDisease>(`/api/segnalazioni-malattie-infettive/${report.id}`, {
      method: 'PUT',
      body: bodyOf(f),
    });

  const saveAndCheck = () =>
    run(async () => {
      const saved = await save();
      // La malattia dell'elenco torna con il nome e i codici del decreto.
      setF({ ...f, segnalazione: saved.segnalazione });
      onSaved();
      const r = await api<{ problemi: WorkInjuryIssue[]; avvisi: WorkInjuryIssue[] }>(
        `/api/segnalazioni-malattie-infettive/${report.id}/controlla`,
        { method: 'POST' },
      );
      setWarnings(r.avvisi.map((w) => w.message));
      if (r.problemi.length) setIssues(r.problemi);
      else
        setDone(
          'Salvato. Nessun problema nei controlli: la scheda si stampa e si manda all’ASL, poi si registra l’invio.',
        );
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
      aria-labelledby="titolo-modulo-infettiva"
      onSubmit={(e) => {
        e.preventDefault();
        void saveAndCheck();
      }}
    >
      <h2 id="titolo-modulo-infettiva">Segnalazione di malattia infettiva</h2>
      <p className="tenue">
        Medico segnalatore: {doctor.firstName} {doctor.lastName}, {doctor.role.toLowerCase()}
        {doctor.phone ? ` · telefono ${doctor.phone}` : ' · telefono da scrivere nel profilo'}
      </p>
      <fieldset disabled={busy} className="senza-bordo">
        <Section id={k('malattia')} title="Malattia e caso">
          {d?.listed ? (
            <div className="campo">
              <p>
                <span className="codice">{d.icd9}</span> <strong>{d.name}</strong> · PREMAL{' '}
                <span className="codice">{d.premalCode}</span> ·{' '}
                {d.alert ? 'genera allerta' : 'non genera allerta'}
              </p>
              <button type="button" className="pulsante" onClick={() => set({ disease: null })}>
                <Icon name="annulla" /> <span>Cambia la malattia</span>
              </button>
            </div>
          ) : d ? (
            <>
              <Text
                id={k('fuori-elenco')}
                label="Malattia fuori elenco (art. 4, c. 2)"
                max={LONG}
                value={d.name}
                onChange={(v) => set({ disease: { ...d, name: v } })}
                help="Per le malattie infettive che non sono nell’elenco, anche solo sospette: anche quelle si segnalano."
              />
              <Choice
                id={k('allerta')}
                legend="Genera allerta (art. 1, c. 1, lett. b)"
                value={d.alert}
                options={[
                  ['Sì: termine di 12 ore', true],
                  ['No: termine di 48 ore', false],
                  ['Da scegliere', null],
                ]}
                onChange={(v) => set({ disease: { ...d, alert: v } })}
              />
              <button type="button" className="pulsante" onClick={() => set({ disease: null })}>
                <Icon name="cerca" /> <span>Cerca nell’elenco</span>
              </button>
            </>
          ) : (
            <>
              <DiseaseSearch disabled={busy} onPick={(r) => set({ disease: diseaseFromList(r) })} />
              <button
                type="button"
                className="pulsante"
                onClick={() =>
                  set({
                    disease: { listed: false, premalCode: null, icd9: null, name: '', alert: null },
                  })
                }
              >
                <Icon name="aggiungi" /> <span>Malattia fuori elenco</span>
              </button>
            </>
          )}
          <Choice
            id={k('classificazione')}
            legend="Classificazione del caso"
            value={c.caseClass}
            options={[
              ...INFECTIOUS_CASE_CLASSES.map((cc): [string, typeof cc] => [
                INFECTIOUS_CASE_CLASS_LABELS[cc],
                cc,
              ]),
              ['Da scegliere', null],
            ]}
            onChange={(v) => set({ caseClass: v })}
          />
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={k('rilevato')}>Caso rilevato il (data e ora)</label>
              <input
                id={k('rilevato')}
                type="datetime-local"
                value={f.rilevatoIl}
                aria-describedby={k('rilevato-aiuto')}
                onChange={(e) => setF({ ...f, rilevatoIl: e.target.value })}
              />
              <p className="aiuto" id={k('rilevato-aiuto')}>
                Da qui corre il termine.{' '}
                {deadline?.by
                  ? `${deadline.hours} ore: entro il ${dateTime(deadline.by)}.`
                  : 'Con la malattia, o con l’allerta per una malattia fuori elenco, il programma lo calcola.'}
              </p>
            </div>
          </div>
          <YesNo
            id={k('focolaio')}
            label="Caso facente parte di un focolaio epidemico"
            value={c.outbreak}
            onChange={(v) => set({ outbreak: v })}
          />
        </Section>

        <Section id={k('paziente')} title="Paziente">
          <p className="aiuto">
            Proposti dalla cartella: si correggono qui, la cartella resta com’è.
          </p>
          <div className="campi-in-riga">
            <Text
              id={k('cognome')}
              label="Cognome"
              max={200}
              value={c.patient.lastName}
              onChange={(v) => setPatient({ lastName: v })}
            />
            <Text
              id={k('nome')}
              label="Nome"
              max={200}
              value={c.patient.firstName}
              onChange={(v) => setPatient({ firstName: v })}
            />
          </div>
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={k('sesso')}>Sesso</label>
              <select
                id={k('sesso')}
                value={c.patient.sex ?? ''}
                onChange={(e) => setPatient({ sex: (e.target.value || null) as 'M' | 'F' | null })}
              >
                <option value="">Da indicare</option>
                <option value="F">Femmina</option>
                <option value="M">Maschio</option>
              </select>
            </div>
            <Text
              id={k('nascita')}
              label="Data di nascita"
              type="date"
              narrow
              value={c.patient.birthDate}
              onChange={(v) => setPatient({ birthDate: v })}
            />
            <Text
              id={k('luogo-nascita')}
              label="Luogo di nascita"
              max={200}
              value={c.patient.birthPlace}
              onChange={(v) => setPatient({ birthPlace: v })}
            />
          </div>
          <div className="campi-in-riga">
            <Text
              id={k('codice-fiscale')}
              label="Codice fiscale"
              max={16}
              narrow
              value={c.patient.fiscalCode}
              onChange={(v) => setPatient({ fiscalCode: v })}
            />
            <Text
              id={k('altro-codice')}
              label="Codice identificativo (straniero senza codice fiscale)"
              max={60}
              value={c.patient.otherId}
              onChange={(v) => setPatient({ otherId: v })}
              help="STP, ENI o il numero della tessera europea (TEAM)."
            />
          </div>
          <div className="campi-in-riga">
            <Text
              id={k('cittadinanza')}
              label="Cittadinanza"
              max={100}
              value={c.patient.citizenship}
              onChange={(v) => setPatient({ citizenship: v })}
            />
            <Text
              id={k('professione')}
              label="Professione"
              max={300}
              value={c.patient.occupation}
              onChange={(v) => setPatient({ occupation: v })}
            />
          </div>
          <div className="campi-in-riga">
            <Text
              id={k('residenza')}
              label="Residenza (indirizzo e comune)"
              max={300}
              value={c.patient.residence}
              onChange={(v) => setPatient({ residence: v })}
            />
            <Text
              id={k('asl-residenza')}
              label="ASL di residenza"
              max={200}
              value={c.patient.residenceAsl}
              onChange={(v) => setPatient({ residenceAsl: v })}
            />
          </div>
          <div className="campi-in-riga">
            <Text
              id={k('domicilio')}
              label="Domicilio, se diverso dalla residenza"
              max={300}
              value={c.patient.domicile}
              onChange={(v) => setPatient({ domicile: v })}
            />
            <Text
              id={k('asl-domicilio')}
              label="ASL di domicilio"
              max={200}
              value={c.patient.domicileAsl}
              onChange={(v) => setPatient({ domicileAsl: v })}
            />
          </div>
          <Text
            id={k('telefono')}
            label="Recapito telefonico"
            max={60}
            narrow
            value={c.patient.phone}
            onChange={(v) => setPatient({ phone: v })}
          />
        </Section>

        <Section id={k('sanitari')} title="Dati sanitari">
          <div className="campi-in-riga">
            <Text
              id={k('sintomi')}
              label="Data di inizio dei sintomi"
              type="date"
              narrow
              value={c.symptomsOnset}
              onChange={(v) => set({ symptomsOnset: v })}
            />
            <Text
              id={k('sintomi-comune')}
              label="Comune di inizio dei sintomi"
              max={200}
              value={c.symptomsPlace}
              onChange={(v) => set({ symptomsPlace: v })}
            />
            <Text
              id={k('diagnosi')}
              label="Data della diagnosi"
              type="date"
              narrow
              value={c.diagnosisDate}
              onChange={(v) => set({ diagnosisDate: v })}
            />
          </div>
          <YesNo
            id={k('ricoverato')}
            label="Ricovero ospedaliero"
            value={c.hospital.admitted}
            onChange={(v) => setHospital({ admitted: v })}
          />
          {c.hospital.admitted === true && (
            <>
              <div className="campi-in-riga">
                <Text
                  id={k('struttura')}
                  label="Struttura"
                  max={300}
                  value={c.hospital.facility}
                  onChange={(v) => setHospital({ facility: v })}
                />
                <Text
                  id={k('reparto')}
                  label="Reparto"
                  max={300}
                  value={c.hospital.ward}
                  onChange={(v) => setHospital({ ward: v })}
                />
              </div>
              <div className="campi-in-riga">
                <Text
                  id={k('ricovero-dal')}
                  label="Data del ricovero"
                  type="date"
                  narrow
                  value={c.hospital.admittedOn}
                  onChange={(v) => setHospital({ admittedOn: v })}
                />
                <Text
                  id={k('ricovero-al')}
                  label="Data della dimissione"
                  type="date"
                  narrow
                  value={c.hospital.dischargedOn}
                  onChange={(v) => setHospital({ dischargedOn: v })}
                />
              </div>
              <Text
                id={k('ricovero-motivo')}
                label="Motivo del ricovero"
                area
                max={LONG}
                value={c.hospital.reason}
                onChange={(v) => setHospital({ reason: v })}
              />
            </>
          )}
        </Section>

        <Section
          id={k('classificazione-info')}
          title="Informazioni per la classificazione del caso"
        >
          <Text
            id={k('clinica')}
            label="Informazioni cliniche"
            area
            max={LONG}
            value={c.clinicalInfo}
            onChange={(v) => set({ clinicalInfo: v })}
          />
          <Text
            id={k('epidemiologia')}
            label="Informazioni epidemiologiche"
            area
            max={LONG}
            value={c.epidemiologicalInfo}
            onChange={(v) => set({ epidemiologicalInfo: v })}
            help="Contatti, viaggi, alimenti, esposizioni: ciò che serve all’indagine dell’ASL."
          />
          <div className="campi-in-riga">
            <Text
              id={k('laboratorio')}
              label="Esami di laboratorio"
              max={LONG}
              value={c.laboratory.kind}
              onChange={(v) => setLab({ kind: v })}
            />
            <Text
              id={k('prelievo')}
              label="Data del prelievo"
              type="date"
              narrow
              value={c.laboratory.sampleDate}
              onChange={(v) => setLab({ sampleDate: v })}
            />
          </div>
          <Text
            id={k('esiti')}
            label="Esiti di laboratorio"
            area
            max={LONG}
            value={c.laboratory.detail}
            onChange={(v) => setLab({ detail: v })}
          />
          <Text
            id={k('note')}
            label="Note"
            area
            max={LONG}
            value={c.notes}
            onChange={(v) => set({ notes: v })}
          />
        </Section>

        <Section id={k('informativa')} title="Informativa al paziente (art. 4, c. 3)">
          <p className="aiuto">
            Si dà prima della segnalazione, sul modello dell’allegato C: il programma la stampa con
            i dati qui sotto. Dove mancano, la stampa lascia le righe da scrivere a mano.
          </p>
          <Choice
            id={k('informativa-data')}
            legend="Informativa"
            value={c.notice.given}
            options={[
              ['Data', true],
              ['Non data', false],
              ['Da indicare', null],
            ]}
            onChange={(v) => setNotice({ given: v })}
          />
          {c.notice.given === true && (
            <div className="campi-in-riga">
              <Text
                id={k('informativa-il')}
                label="Data il"
                type="date"
                narrow
                value={c.notice.on}
                onChange={(v) => setNotice({ on: v })}
              />
              <Text
                id={k('informativa-a')}
                label="A chi"
                max={300}
                value={c.notice.to}
                onChange={(v) => setNotice({ to: v })}
                help="Al paziente, o a chi lo rappresenta: genitore, tutore, amministratore di sostegno."
              />
            </div>
          )}
          {c.notice.given === false && (
            <Text
              id={k('informativa-motivo')}
              label="Perché non è stata data"
              area
              max={LONG}
              value={c.notice.reasonNot}
              onChange={(v) => setNotice({ reasonNot: v })}
            />
          )}
          <Text
            id={k('titolare')}
            label="Titolare del trattamento (la struttura che dà l’informativa)"
            max={300}
            value={c.notice.controller}
            onChange={(v) => setNotice({ controller: v })}
          />
          <div className="campi-in-riga">
            <Text
              id={k('rpd')}
              label="Responsabile della protezione dei dati"
              max={300}
              value={c.notice.dpo}
              onChange={(v) => setNotice({ dpo: v })}
            />
            <Text
              id={k('rpd-posta')}
              label="Posta elettronica del responsabile"
              type="email"
              max={200}
              value={c.notice.dpoEmail}
              onChange={(v) => setNotice({ dpoEmail: v })}
            />
          </div>
          <Text
            id={k('contatti')}
            label="Contatti per esercitare i diritti (art. 15–22 del Regolamento)"
            max={500}
            value={c.notice.contacts}
            onChange={(v) => setNotice({ contacts: v })}
          />
        </Section>
      </fieldset>

      {warnings.map((m) => (
        <Notice kind="avviso" key={m}>
          {m}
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

/** Una segnalazione dell'elenco, con le azioni del suo stato. */
function InfectiousDiseaseCard({
  r,
  mine,
  editing,
  onEdit,
  onChange,
}: {
  r: InfectiousDisease;
  /** Del medico che sta usando il programma: gli altri medici la leggono, non la cambiano. */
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
  const [means, setMeans] = useState<InfectiousSendingMeans | ''>('');
  const [recipient, setRecipient] = useState(r.destinatarioProposto);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);
  const base = `/api/segnalazioni-malattie-infettive/${r.id}`;
  const k = (s: string) => `${s}-${r.id}`;
  const d = r.segnalazione.disease;
  const sentInstant = instantOfRomeInput(sentAt);

  async function run(fn: () => Promise<ReactNode>) {
    setBusy(true);
    setError(null);
    setIssues([]);
    setDone(null);
    try {
      setDone(await fn());
      onChange();
    } catch (e) {
      const err = e instanceof ApiError ? e : unreachable();
      // Il rifiuto per i dati da correggere li elenca; gli altri errori si dicono come sono.
      const problems = problemsOf(err.details);
      if (problems.length) setIssues(problems);
      else setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="scheda-certificato" aria-labelledby={k('titolo')}>
      <h3 id={k('titolo')}>
        {diseaseTitle(r.segnalazione)} · caso rilevato il {dateTime(r.rilevatoIl)}
      </h3>
      <p>
        <span className={`stato stato-${r.stato}`}>{r.etichettaStato}</span>{' '}
        <InfectiousDeadline
          hours={r.termine.ore}
          by={r.termine.entro}
          state={r.termine.stato}
          sent={r.stato === 'sent'}
        />
      </p>
      {d?.listed && (
        <p className="tenue">
          ICD-9-CM <span className="codice">{d.icd9}</span> · PREMAL{' '}
          <span className="codice">{d.premalCode}</span>
          {d.alert ? ' · genera allerta' : ''}
        </p>
      )}
      {d && !d.listed && <p className="tenue">Malattia fuori elenco (art. 4, c. 2)</p>}
      {r.invio && (
        <p>
          Inviata il {dateTime(r.invio.il)} con {r.invio.etichettaMezzo.toLowerCase()} a{' '}
          {r.invio.destinatario}
          {r.invio.nota ? ` · ${r.invio.nota}` : ''}
        </p>
      )}
      {r.scarto && (
        <p className="tenue">
          Scartata il {dateTime(r.scarto.il)}: {r.scarto.motivo}
        </p>
      )}
      {!mine && (
        <p className="tenue">
          Scritta da {r.medico.firstName} {r.medico.lastName}: la cambia solo chi l’ha scritta.
        </p>
      )}
      <div className="azioni">
        {mine && r.modificabile && !editing && (
          <button type="button" className="pulsante" disabled={busy} onClick={onEdit}>
            <Icon name="firma" /> <span>Modifica</span>
          </button>
        )}
        {r.stato !== 'discarded' && (
          <>
            <a className="pulsante" href={`${base}/informativa`} target="_blank" rel="noopener">
              <Icon name="stampa" /> <span>Informativa (PDF)</span>
            </a>
            <a className="pulsante" href={`${base}/scheda`} target="_blank" rel="noopener">
              <Icon name="stampa" /> <span>Scheda di segnalazione (PDF)</span>
            </a>
          </>
        )}
      </div>

      {mine && r.inviabile && !editing && (
        <fieldset disabled={busy}>
          <legend>Invio all’ASL</legend>
          <p className="aiuto">
            La scheda si manda con il mezzo che l’ASL indica (posta elettronica certificata,
            portale, fax…): qui si registra quando, come e a chi. Dopo, la segnalazione non si
            modifica più.
          </p>
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={k('inviata-il')}>Inviata il (data e ora)</label>
              <input
                id={k('inviata-il')}
                type="datetime-local"
                value={sentAt}
                onChange={(e) => setSentAt(e.target.value)}
              />
            </div>
            <div className="campo campo-stretto">
              <label htmlFor={k('mezzo')}>Mezzo</label>
              <select
                id={k('mezzo')}
                value={means}
                onChange={(e) => setMeans(e.target.value as InfectiousSendingMeans | '')}
              >
                <option value="">Da scegliere</option>
                {INFECTIOUS_SENDING_MEANS.map((m) => (
                  <option key={m} value={m}>
                    {INFECTIOUS_SENDING_MEANS_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="campo">
            <label htmlFor={k('destinatario')}>Destinatario</label>
            <input
              id={k('destinatario')}
              maxLength={300}
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
            />
          </div>
          <div className="campo">
            <label htmlFor={k('nota-invio')}>Nota (facoltativa)</label>
            <input
              id={k('nota-invio')}
              maxLength={500}
              value={note}
              aria-describedby={k('nota-invio-aiuto')}
              onChange={(e) => setNote(e.target.value)}
            />
            <p className="aiuto" id={k('nota-invio-aiuto')}>
              Per esempio l’indirizzo della posta certificata o il numero dato dal portale.
            </p>
          </div>
          <div className="azioni">
            <button
              type="button"
              className="pulsante pulsante-primario"
              disabled={busy || !sentInstant || !means || recipient.trim().length < 3}
              onClick={() =>
                void run(async () => {
                  await api(`${base}/invio`, {
                    method: 'POST',
                    body: {
                      inviataIl: sentInstant,
                      mezzo: means,
                      destinatario: recipient.trim(),
                      ...(note.trim() ? { nota: note.trim() } : {}),
                    },
                  });
                  return 'Invio registrato: la segnalazione non si modifica più.';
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
                onChange={(e) => setReason(e.target.value)}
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
                    return 'Scartata: resta nella cartella con il motivo.';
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
