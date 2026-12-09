import {
  INSURED_KIND_LABELS,
  INSURED_KINDS,
  OCCUPATIONAL_DISEASE_LIST_LABELS,
  OCCUPATIONAL_DISEASE_LISTS,
  OCCUPATIONAL_DISEASE_MAX_DISEASES,
  OCCUPATIONAL_DISEASE_MAX_PREVIOUS,
  OCCUPATIONAL_DISEASE_TYPE_LABELS,
  OCCUPATIONAL_DISEASE_TYPES,
  WORK_SECTOR_LABELS,
  WORK_SECTORS,
  type OccupationalDiseaseListName,
  type OccupationalDiseaseType,
  type WorkSector,
} from '@mmg/domain/occupational-disease';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { InailWorkerSection, IssueList, Section, Text, YesNo } from '../components/InailForm';
import { TownPicker } from '../components/InailPlaces';
import { useBand } from '../components/PatientLayout';
import { api, ApiError } from '../lib/api';
import { date, dateTime } from '../lib/format';
import {
  bodyOf,
  diseaseFromList,
  formOf,
  listedAgent,
  listedDisease,
  type EmployerForm,
  type ListSearch,
  type OccupationalDisease,
  type OccupationalDiseaseForm,
} from '../lib/occupational-disease';
import { useSession } from '../lib/session';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import type { WorkInjuryIssue } from '../lib/work-injury';
import type { Patient, Summary } from './RecordPage';
import { Deadline } from './WorkInjuryPage';

/**
 * Certificati di malattia professionale del paziente (D320): il medico scrive il certificato con i
 * dati proposti dalla cartella e con l'elenco dell'art. 139; il programma lo controlla e prepara la
 * scheda per compilarlo sul servizio online dell'INAIL, dove l'INAIL lo riceve. Il numero che
 * l'INAIL dà si registra qui, poi la denuncia all'ASL e all'Ispettorato del lavoro.
 */
export function OccupationalDiseasePage() {
  const { id = '' } = useParams();
  const { isDoctor, state } = useSession();
  const me = state.status === 'ready' ? state.me.id : null;
  const record = useApi<{ paziente: Patient; riepilogo?: Summary | null }>(`/api/pazienti/${id}`);
  useBand(record.data?.paziente, record.data?.riepilogo);
  const list = useApi<{ certificati: OccupationalDisease[] }>(
    isDoctor ? `/api/pazienti/${id}/malattie-professionali` : null,
  );
  const [openId, setOpenId] = usePersistentState<string | null>(`malattia-aperta-${id}`, null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const name = record.data
    ? `${record.data.paziente.firstName} ${record.data.paziente.lastName}`
    : 'Paziente';
  const header = (
    <PageHeader
      title="Certificati di malattia professionale"
      trail={
        <>
          <Link to="/pazienti">Pazienti</Link> <span aria-hidden="true">/</span>{' '}
          <Link to={`/pazienti/${id}`}>{name}</Link> <span aria-hidden="true">/</span>{' '}
          <span>Malattia professionale</span>
        </>
      }
    />
  );
  if (!isDoctor)
    return (
      <>
        {header}
        <Notice kind="info">
          Il certificato di malattia professionale contiene la diagnosi: lo scrive e lo manda
          all’INAIL il medico.
        </Notice>
      </>
    );
  if (list.loading && !list.data) return <Loading what="certificati di malattia professionale" />;
  if (!list.data) return <ErrorMessage error={list.error} />;
  const certificates = list.data.certificati;
  const open = certificates.find((c) => c.id === openId && c.modificabile && c.medicoId === me);

  async function create(body?: { continuaDa: string; tipo: OccupationalDiseaseType }) {
    setBusy(true);
    setError(null);
    try {
      const c = await api<OccupationalDisease>(`/api/pazienti/${id}/malattie-professionali`, {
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
        Il certificato va all’INAIL entro le 24 del giorno dopo la prima assistenza. L’INAIL lo
        riceve dal suo servizio online «Certificati di malattia professionale»: il programma lo
        controlla e prepara la scheda con i dati nell’ordine del servizio; il numero che l’INAIL dà
        si segna qui. Con una malattia dell’elenco dell’art. 139, la denuncia all’ASL e
        all’Ispettorato del lavoro resta del medico: si registra qui dopo l’invio.
      </p>
      {open ? (
        <OccupationalDiseaseFormView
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
            <Icon name="aggiungi" /> <span>Nuovo certificato di malattia professionale</span>
          </button>
        </div>
      )}
      <ErrorMessage error={error} focus />
      <section aria-labelledby="titolo-malattie" className="riquadro">
        <h2 id="titolo-malattie">Certificati</h2>
        {certificates.length === 0 ? (
          <p className="tenue">Nessun certificato di malattia professionale.</p>
        ) : (
          <ul className="elenco-certificati">
            {certificates.map((c) => (
              <OccupationalDiseaseCard
                key={c.id}
                c={c}
                mine={c.medicoId === me}
                editing={c.id === open?.id}
                onEdit={() => setOpenId(c.id)}
                onContinue={(tipo) => void create({ continuaDa: c.id, tipo })}
                onChange={list.reload}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** Il settore lavorativo (Mod. 5 SS bis): una scelta, o nessuna. */
function SectorSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: WorkSector | '';
  onChange: (v: WorkSector | '') => void;
}) {
  return (
    <div className="campo">
      <label htmlFor={id}>Settore lavorativo</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as WorkSector | '')}>
        <option value="">—</option>
        {WORK_SECTORS.map((s) => (
          <option key={s} value={s}>
            {WORK_SECTOR_LABELS[s]}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Un datore di lavoro: nome, periodo, sede, settore, sotto-settore e mansione. */
function EmployerFields({
  k,
  e,
  at,
  withEnd,
  onChange,
}: {
  k: (s: string) => string;
  e: EmployerForm;
  at: string;
  withEnd: boolean;
  onChange: (patch: Partial<EmployerForm>) => void;
}) {
  return (
    <>
      <Text
        id={k('nome')}
        label="Cognome e nome o ragione sociale"
        help="Per un lavoratore marittimo, anche il nome della nave."
        value={e.name}
        onChange={(v) => onChange({ name: v })}
      />
      <div className="campi-in-riga">
        <Text
          id={k('dal')}
          label="Dal"
          type="date"
          narrow
          value={e.from}
          onChange={(v) => onChange({ from: v })}
        />
        {withEnd && (
          <Text
            id={k('al')}
            label="Al"
            type="date"
            narrow
            value={e.to}
            onChange={(v) => onChange({ to: v })}
          />
        )}
      </div>
      <div className="campi-in-riga">
        <Text
          id={k('via')}
          label="Via o piazza della sede"
          value={e.street}
          onChange={(v) => onChange({ street: v })}
        />
        <Text
          id={k('civico')}
          label="Numero civico"
          max={5}
          narrow
          value={e.number}
          onChange={(v) => onChange({ number: v })}
        />
        <Text
          id={k('cap')}
          label="CAP"
          max={5}
          narrow
          value={e.postalCode}
          onChange={(v) => onChange({ postalCode: v })}
        />
      </div>
      <TownPicker
        id={k('comune')}
        label="Comune della sede"
        istat={e.istatCode}
        at={at}
        onPick={(istat) => onChange({ istatCode: istat })}
      />
      <div className="campi-in-riga">
        <SectorSelect
          id={k('settore')}
          value={e.sector}
          onChange={(v) => onChange({ sector: v })}
        />
        <Text
          id={k('sottosettore')}
          label="Sotto-settore"
          help="Per esteso, come nella nota 3 del Mod. 5 SS bis (per esempio «Costruzioni»)."
          value={e.subsector}
          onChange={(v) => onChange({ subsector: v })}
        />
      </div>
      <Text
        id={k('mansione')}
        label="Attività lavorativa o mansione"
        value={e.task}
        onChange={(v) => onChange({ task: v })}
      />
    </>
  );
}

/**
 * La ricerca nell'elenco dell'art. 139 (DM 15 novembre 2023): per parole, codice identificativo o
 * ICD-10. «Aggiungi» mette la malattia nel certificato con lista, codice e ICD-10 stampati, e il
 * rischio dall'agente se non è ancora scritto.
 */
function ListSearchBox({
  idPrefix,
  disabled,
  onPick,
}: {
  idPrefix: string;
  disabled: boolean;
  onPick: (r: ListSearch['malattie'][number]) => void;
}) {
  const [q, setQ] = useState('');
  const [lista, setLista] = useState<OccupationalDiseaseListName | ''>('');
  const [found, setFound] = useState<ListSearch | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function search() {
    if (!q.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams({ q: q.trim(), ...(lista ? { lista } : {}) });
      setFound(await api<ListSearch>(`/api/malattie-professionali?${params}`));
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ricerca-elenco-139">
      <div className="campi-in-riga">
        <div className="campo campo-stretto">
          <label htmlFor={`${idPrefix}-lista`}>Lista</label>
          <select
            id={`${idPrefix}-lista`}
            value={lista}
            disabled={disabled}
            onChange={(e) => setLista(e.target.value as OccupationalDiseaseListName | '')}
          >
            <option value="">Tutte</option>
            {OCCUPATIONAL_DISEASE_LISTS.map((l) => (
              <option key={l} value={l}>
                Lista {l}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor={`${idPrefix}-q`}>Cerca nell’elenco dell’art. 139</label>
          <div className="campo-con-pulsante">
            <input
              id={`${idPrefix}-q`}
              type="search"
              value={q}
              disabled={disabled}
              aria-describedby={`${idPrefix}-q-aiuto`}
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
              disabled={disabled || busy || !q.trim()}
              onClick={() => void search()}
            >
              <Icon name="cerca" /> <span>Cerca</span>
            </button>
          </div>
          <p className="aiuto" id={`${idPrefix}-q-aiuto`}>
            Agente, lavorazione o malattia («rumore», «spalla tendin»), codice («I.2.04») o ICD-10
            («M75.1»).
          </p>
        </div>
      </div>
      <ErrorMessage error={error} />
      {found && !found.disponibile && (
        <Notice kind="avviso">
          L’elenco delle malattie dell’art. 139 non è nelle banche dati: entra quando una persona ha
          controllato la trascrizione. Le malattie si scrivono a mano; per una malattia dell’elenco
          si spunta «Nell’elenco dell’art. 139» e si scrivono lista e codice.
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
              <li key={`${r.codice}-${r.malattia ?? ''}-${r.icd10 ?? ''}`} className="risultato">
                <div>
                  <p>
                    <span className="codice">{r.codice}</span>{' '}
                    {r.icd10 && <span className="codice">{r.icd10}</span>}{' '}
                    <strong>{listedDisease(r) || '(malattia non scritta nell’elenco)'}</strong>
                  </p>
                  <p className="tenue">
                    Lista {r.lista} · {listedAgent(r) || 'agente non scritto'}
                    {r.notaTrascrizione && ` · ${r.notaTrascrizione}`}
                  </p>
                </div>
                <button
                  type="button"
                  className="pulsante"
                  disabled={disabled}
                  onClick={() => onPick(r)}
                >
                  <Icon name="aggiungi" /> <span>Aggiungi al certificato</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/**
 * Il modulo del certificato, a sezioni come il servizio online dell'INAIL: dati del certificato,
 * lavoratore, anamnesi lavorativa, malattie, prognosi, anamnesi. Le modifiche non salvate restano
 * nella memoria della scheda (come la ricetta, D68).
 */
function OccupationalDiseaseFormView({
  cert,
  onSaved,
  onClose,
}: {
  cert: OccupationalDisease;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [f, setF, resetF] = usePersistentState<OccupationalDiseaseForm>(
    `bozza-malattia-${cert.id}`,
    formOf(cert),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [issues, setIssues] = useState<WorkInjuryIssue[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const set = (patch: Partial<OccupationalDiseaseForm>) => setF({ ...f, ...patch });
  const k = (s: string) => `malattia-${s}`;
  const p = f.prognosis;
  const dead = Boolean(f.deathDate.trim());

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
    api<OccupationalDisease>(`/api/malattie-professionali-certificati/${cert.id}`, {
      method: 'PUT',
      body: bodyOf(f),
    });

  const saveAndCheck = () =>
    run(async () => {
      await save();
      onSaved();
      const r = await api<{ problemi: WorkInjuryIssue[]; avvisi: string[] }>(
        `/api/malattie-professionali-certificati/${cert.id}/controlla`,
        { method: 'POST' },
      );
      setWarnings(r.avvisi);
      if (r.problemi.length) setIssues(r.problemi);
      else
        setDone(
          'Salvato. Nessun problema nei controlli: si può compilare sul servizio online dell’INAIL con la scheda.',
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
      aria-labelledby="titolo-modulo-malattia"
      onSubmit={(e) => {
        e.preventDefault();
        void saveAndCheck();
      }}
    >
      <h2 id="titolo-modulo-malattia">
        Certificato di malattia professionale ·{' '}
        {OCCUPATIONAL_DISEASE_TYPE_LABELS[f.tipo].toLowerCase()}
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
            {OCCUPATIONAL_DISEASE_TYPES.map((t) => (
              <div key={t} className="casella">
                <input
                  type="radio"
                  id={k(`tipo-${t}`)}
                  name={k('tipo')}
                  checked={f.tipo === t}
                  onChange={() => set({ tipo: t })}
                />
                <label htmlFor={k(`tipo-${t}`)}>{OCCUPATIONAL_DISEASE_TYPE_LABELS[t]}</label>
              </div>
            ))}
          </fieldset>
          <div className="campi-in-riga">
            <Text
              id={k('data-rilascio')}
              label="Data del rilascio (prima assistenza)"
              type="date"
              narrow
              value={f.dataRilascio}
              onChange={(v) => set({ dataRilascio: v })}
            />
            <TownPicker
              id={k('comune-rilascio')}
              label="Comune del rilascio"
              istat={f.issueIstat}
              at={f.dataRilascio}
              onPick={(istat) => set({ issueIstat: istat })}
            />
          </div>
        </Section>

        <InailWorkerSection
          k={k}
          worker={f.worker}
          at={f.dataRilascio}
          withDomicile={f.conDomicilio}
          withCareDomicile={f.conDomicilioCure}
          onWorker={(patch) => set({ worker: { ...f.worker, ...patch } })}
          onDomicile={(v) => set({ conDomicilio: v })}
          onCareDomicile={(v) => set({ conDomicilioCure: v })}
        />

        <Section id={k('lavoro')} title="Anamnesi lavorativa">
          <div className="casella">
            <input
              type="checkbox"
              id={k('in-attivita')}
              checked={f.currentlyWorking}
              onChange={(e) => set({ currentlyWorking: e.target.checked })}
            />
            <label htmlFor={k('in-attivita')}>Attualmente in attività lavorativa</label>
          </div>
          <fieldset className="scelta-in-riga">
            <legend>Assicurato</legend>
            {INSURED_KINDS.map((kind) => (
              <div key={kind} className="casella">
                <input
                  type="radio"
                  id={k(`assicurato-${kind}`)}
                  name={k('assicurato')}
                  checked={f.insuredKind === kind}
                  onChange={() => set({ insuredKind: kind })}
                />
                <label htmlFor={k(`assicurato-${kind}`)}>{INSURED_KIND_LABELS[kind]}</label>
              </div>
            ))}
          </fieldset>
          {f.insuredKind === 'altro' && (
            <Text
              id={k('assicurato-altro')}
              label="Specificare altro"
              value={f.insuredOther}
              onChange={(v) => set({ insuredOther: v })}
            />
          )}
          <fieldset>
            <legend>Ultimo o attuale datore di lavoro</legend>
            <EmployerFields
              k={(s) => k(`ultimo-${s}`)}
              e={f.last}
              at={f.dataRilascio}
              withEnd={!f.currentlyWorking}
              onChange={(patch) => set({ last: { ...f.last, ...patch } })}
            />
          </fieldset>
          <fieldset>
            <legend>Luogo di lavoro abituale</legend>
            <div className="campi-in-riga">
              <Text
                id={k('luogo-via')}
                label="Via o piazza"
                value={f.workplace.street}
                onChange={(v) => set({ workplace: { ...f.workplace, street: v } })}
              />
              <Text
                id={k('luogo-civico')}
                label="Numero civico"
                max={5}
                narrow
                value={f.workplace.number}
                onChange={(v) => set({ workplace: { ...f.workplace, number: v } })}
              />
              <Text
                id={k('luogo-cap')}
                label="CAP"
                max={5}
                narrow
                value={f.workplace.postalCode}
                onChange={(v) => set({ workplace: { ...f.workplace, postalCode: v } })}
              />
              <Text
                id={k('luogo-asl')}
                label="ASL"
                max={5}
                narrow
                value={f.workplace.asl}
                onChange={(v) => set({ workplace: { ...f.workplace, asl: v.toUpperCase() } })}
              />
            </div>
            <TownPicker
              id={k('luogo-comune')}
              label="Comune del luogo di lavoro abituale"
              istat={f.workplace.istatCode}
              at={f.dataRilascio}
              onPick={(istat) => set({ workplace: { ...f.workplace, istatCode: istat } })}
            />
          </fieldset>
          <YesNo
            id={k('coincide')}
            label="Il datore attuale è quello dell’attività che ha presumibilmente causato la malattia?"
            value={f.lastIsCausing}
            onChange={(v) => set({ lastIsCausing: v !== false })}
          />
          {!f.lastIsCausing && (
            <fieldset>
              <legend>Datore di lavoro dell’attività che ha causato la malattia</legend>
              <EmployerFields
                k={(s) => k(`causa-${s}`)}
                e={f.causing}
                at={f.dataRilascio}
                withEnd
                onChange={(patch) => set({ causing: { ...f.causing, ...patch } })}
              />
            </fieldset>
          )}
          <div className="casella">
            <input
              type="checkbox"
              id={k('altra-azienda')}
              checked={f.conAltraAzienda}
              onChange={(e) => set({ conAltraAzienda: e.target.checked })}
            />
            <label htmlFor={k('altra-azienda')}>
              Attività svolta per conto del datore di lavoro presso un’altra azienda
            </label>
          </div>
          {f.conAltraAzienda && (
            <div className="campi-in-riga">
              <Text
                id={k('altra-nome')}
                label="Altra azienda"
                value={f.otherCompany.name}
                onChange={(v) => set({ otherCompany: { ...f.otherCompany, name: v } })}
              />
              <Text
                id={k('altra-cap')}
                label="CAP"
                max={5}
                narrow
                value={f.otherCompany.postalCode}
                onChange={(v) => set({ otherCompany: { ...f.otherCompany, postalCode: v } })}
              />
              <TownPicker
                id={k('altra-comune')}
                label="Comune"
                istat={f.otherCompany.istatCode}
                at={f.dataRilascio}
                onPick={(istat) => set({ otherCompany: { ...f.otherCompany, istatCode: istat } })}
              />
            </div>
          )}
          <Text
            id={k('rischio')}
            label="Rischio: agente, lavorazione o esposizione per patologia"
            area
            help="Si prende dall’elenco con «Aggiungi al certificato», o si scrive. Le esposizioni registrate sono in Voci cliniche, «Lavoro ed esposizioni»."
            value={f.risk}
            onChange={(v) => set({ risk: v })}
          />
          <div className="campo campo-stretto">
            <label htmlFor={k('rischio-lista')}>Lista del rischio</label>
            <select
              id={k('rischio-lista')}
              value={f.riskList}
              onChange={(e) =>
                set({ riskList: e.target.value as OccupationalDiseaseListName | '' })
              }
            >
              <option value="">—</option>
              {OCCUPATIONAL_DISEASE_LISTS.map((l) => (
                <option key={l} value={l}>
                  Lista {l}
                </option>
              ))}
            </select>
          </div>
          <fieldset>
            <legend>
              Attività lavorative precedenti (facoltative, al più{' '}
              {OCCUPATIONAL_DISEASE_MAX_PREVIOUS})
            </legend>
            {f.previous.map((w, i) => (
              <div key={i} className="riga-precedente">
                <div className="campi-in-riga">
                  <Text
                    id={k(`prec-${i}-da`)}
                    label="Da (mese)"
                    narrow
                    value={w.from}
                    help="AAAA-MM"
                    onChange={(v) =>
                      set({ previous: f.previous.map((x, j) => (j === i ? { ...x, from: v } : x)) })
                    }
                  />
                  <Text
                    id={k(`prec-${i}-a`)}
                    label="A (mese)"
                    narrow
                    value={w.to}
                    help="AAAA-MM"
                    onChange={(v) =>
                      set({ previous: f.previous.map((x, j) => (j === i ? { ...x, to: v } : x)) })
                    }
                  />
                  <Text
                    id={k(`prec-${i}-datore`)}
                    label="Datore di lavoro"
                    value={w.employer}
                    onChange={(v) =>
                      set({
                        previous: f.previous.map((x, j) => (j === i ? { ...x, employer: v } : x)),
                      })
                    }
                  />
                </div>
                <div className="campi-in-riga">
                  <Text
                    id={k(`prec-${i}-comune`)}
                    label="Comune"
                    value={w.town}
                    onChange={(v) =>
                      set({ previous: f.previous.map((x, j) => (j === i ? { ...x, town: v } : x)) })
                    }
                  />
                  <Text
                    id={k(`prec-${i}-settore`)}
                    label="Settore e sotto-settore"
                    value={w.sector}
                    onChange={(v) =>
                      set({
                        previous: f.previous.map((x, j) => (j === i ? { ...x, sector: v } : x)),
                      })
                    }
                  />
                </div>
                <div className="campi-in-riga">
                  <Text
                    id={k(`prec-${i}-rischio`)}
                    label="Rischio"
                    value={w.risk}
                    onChange={(v) =>
                      set({ previous: f.previous.map((x, j) => (j === i ? { ...x, risk: v } : x)) })
                    }
                  />
                  <Text
                    id={k(`prec-${i}-mansione`)}
                    label="Mansione"
                    value={w.task}
                    onChange={(v) =>
                      set({ previous: f.previous.map((x, j) => (j === i ? { ...x, task: v } : x)) })
                    }
                  />
                </div>
                <button
                  type="button"
                  className="pulsante"
                  onClick={() => set({ previous: f.previous.filter((_, j) => j !== i) })}
                >
                  <Icon name="annulla" /> <span>Togli l’attività {i + 1}</span>
                </button>
              </div>
            ))}
            {f.previous.length < OCCUPATIONAL_DISEASE_MAX_PREVIOUS && (
              <button
                type="button"
                className="pulsante"
                onClick={() =>
                  set({
                    previous: [
                      ...f.previous,
                      { from: '', to: '', employer: '', town: '', sector: '', risk: '', task: '' },
                    ],
                  })
                }
              >
                <Icon name="aggiungi" /> <span>Aggiungi un’attività precedente</span>
              </button>
            )}
          </fieldset>
        </Section>

        <Section id={k('malattie')} title="Malattia professionale">
          <p className="aiuto">
            Fino a {OCCUPATIONAL_DISEASE_MAX_DISEASES} malattie dello stesso rischio. Dall’elenco
            dell’art. 139 la malattia arriva con la lista, il codice e l’ICD-10 come li stampa il
            decreto; altrimenti si scrive a mano, e per una malattia dell’elenco si scrivono anche
            lista e codice.
          </p>
          <ListSearchBox
            idPrefix={k('elenco')}
            disabled={busy || f.diseases.length >= OCCUPATIONAL_DISEASE_MAX_DISEASES}
            onPick={(r) =>
              set({
                diseases: [...f.diseases, diseaseFromList(r, f.dataRilascio)],
                ...(f.risk.trim() ? {} : { risk: listedAgent(r), riskList: r.lista }),
              })
            }
          />
          {f.diseases.map((d, i) => (
            <fieldset key={i} className="malattia-certificato">
              <legend>
                Malattia {i + 1}
                {!d.inList
                  ? ' · fuori dall’elenco'
                  : d.list
                    ? ` · ${OCCUPATIONAL_DISEASE_LIST_LABELS[d.list].split(':')[0]}`
                    : ' · nell’elenco dell’art. 139'}
              </legend>
              {/* Senza l'elenco in uso (A8) lista e codice si scrivono a mano: la casella dice che la
                  malattia è dell'elenco, e quindi che serve la denuncia dell'art. 139. */}
              <div className="casella">
                <input
                  type="checkbox"
                  id={k(`mal-${i}-elenco`)}
                  checked={d.inList}
                  onChange={(e) =>
                    set({
                      diseases: f.diseases.map((x, j) =>
                        j === i
                          ? e.target.checked
                            ? { ...x, inList: true }
                            : { ...x, inList: false, list: '', code: '' }
                          : x,
                      ),
                    })
                  }
                />
                <label htmlFor={k(`mal-${i}-elenco`)}>Nell’elenco dell’art. 139</label>
              </div>
              {d.inList && (
                <div className="campi-in-riga">
                  <div className="campo campo-stretto">
                    <label htmlFor={k(`mal-${i}-lista`)}>Lista</label>
                    <select
                      id={k(`mal-${i}-lista`)}
                      value={d.list}
                      onChange={(e) =>
                        set({
                          diseases: f.diseases.map((x, j) =>
                            j === i
                              ? { ...x, list: e.target.value as OccupationalDiseaseListName | '' }
                              : x,
                          ),
                        })
                      }
                    >
                      <option value="">—</option>
                      {OCCUPATIONAL_DISEASE_LISTS.map((l) => (
                        <option key={l} value={l}>
                          Lista {l}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Text
                    id={k(`mal-${i}-codice`)}
                    label="Codice identificativo"
                    narrow
                    value={d.code}
                    onChange={(v) =>
                      set({
                        diseases: f.diseases.map((x, j) =>
                          j === i ? { ...x, code: v.trim() } : x,
                        ),
                      })
                    }
                  />
                </div>
              )}
              <Text
                id={k(`mal-${i}-descrizione`)}
                label="Malattia"
                area
                value={d.description}
                onChange={(v) =>
                  set({
                    diseases: f.diseases.map((x, j) => (j === i ? { ...x, description: v } : x)),
                  })
                }
              />
              <div className="campi-in-riga">
                <Text
                  id={k(`mal-${i}-icd`)}
                  label="ICD-10"
                  narrow
                  value={d.icd10}
                  onChange={(v) =>
                    set({
                      diseases: f.diseases.map((x, j) =>
                        j === i ? { ...x, icd10: v.toUpperCase() } : x,
                      ),
                    })
                  }
                />
                <Text
                  id={k(`mal-${i}-diagnosi`)}
                  label="Data della prima diagnosi"
                  type="date"
                  narrow
                  value={d.firstDiagnosisDate}
                  onChange={(v) =>
                    set({
                      diseases: f.diseases.map((x, j) =>
                        j === i ? { ...x, firstDiagnosisDate: v } : x,
                      ),
                    })
                  }
                />
              </div>
              <button
                type="button"
                className="pulsante"
                onClick={() => set({ diseases: f.diseases.filter((_, j) => j !== i) })}
              >
                <Icon name="annulla" /> <span>Togli la malattia {i + 1}</span>
              </button>
            </fieldset>
          ))}
          {f.diseases.length < OCCUPATIONAL_DISEASE_MAX_DISEASES && (
            <button
              type="button"
              className="pulsante"
              onClick={() =>
                set({
                  diseases: [
                    ...f.diseases,
                    {
                      inList: false,
                      list: '',
                      code: '',
                      description: '',
                      icd10: '',
                      firstDiagnosisDate: f.dataRilascio,
                    },
                  ],
                })
              }
            >
              <Icon name="aggiungi" /> <span>Aggiungi una malattia scritta a mano</span>
            </button>
          )}
        </Section>

        <Section id={k('prognosi')} title="Prognosi">
          <div className="campi-in-riga">
            <Text
              id={k('morte')}
              label="Data della morte causata dalla malattia"
              type="date"
              narrow
              help="Solo se la malattia ha causato la morte: allora la prognosi non si indica."
              value={f.deathDate}
              onChange={(v) => set({ deathDate: v })}
            />
          </div>
          {dead ? (
            <YesNo
              id={k('autopsia')}
              label="Disposizione dell’autopsia"
              value={f.autopsy}
              onChange={(v) => set({ autopsy: v })}
            />
          ) : (
            <>
              <fieldset className="scelta-in-riga">
                <legend>Prognosi</legend>
                {(
                  [
                    ['normal', 'Con prognosi'],
                    ['reserved', 'Riservata'],
                    ['absent', 'Senza prognosi'],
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
                              ? { kind, start: f.dataRilascio, end: '' }
                              : kind === 'reserved'
                                ? { kind, start: f.dataRilascio }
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
                    id={k('inabilita-dal')}
                    label="Inabilità temporanea al lavoro: dal"
                    type="date"
                    narrow
                    value={p.start}
                    onChange={(v) => set({ prognosis: { ...p, start: v } })}
                  />
                  {p.kind === 'normal' && (
                    <Text
                      id={k('inabilita-al')}
                      label="Fino a tutto il"
                      type="date"
                      narrow
                      value={p.end}
                      onChange={(v) => set({ prognosis: { ...p, end: v } })}
                    />
                  )}
                </div>
              )}
            </>
          )}
          <div className="campi-in-riga">
            <Text
              id={k('abbandono')}
              label="Eventuale data di abbandono del lavoro"
              type="date"
              narrow
              help="Obbligatoria con la prognosi o la prognosi riservata; per i marittimi, l’ultimo sbarco."
              value={f.leftWorkDate}
              onChange={(v) => set({ leftWorkDate: v })}
            />
          </div>
        </Section>

        <Section id={k('anamnesi')} title="Anamnesi ed esame">
          <Text
            id={k('remota')}
            label="Anamnesi patologica remota"
            area
            value={f.remote}
            onChange={(v) => set({ remote: v })}
          />
          <YesNo
            id={k('postumi')}
            label="Postumi di altre lesioni o malattie pregresse, congenite o acquisite"
            value={f.priorSequelae}
            onChange={(v) => set({ priorSequelae: v })}
          />
          {f.priorSequelae && (
            <Text
              id={k('postumi-quali')}
              label="Quali"
              area
              value={f.priorSequelaeNotes}
              onChange={(v) => set({ priorSequelaeNotes: v })}
            />
          )}
          <fieldset className="scelta-in-riga">
            <legend>Invalidità riconosciute</legend>
            <div className="casella">
              <input
                type="checkbox"
                id={k('invalido-civile')}
                checked={f.civilInvalid}
                onChange={(e) => set({ civilInvalid: e.target.checked })}
              />
              <label htmlFor={k('invalido-civile')}>Invalido civile</label>
            </div>
            <div className="casella">
              <input
                type="checkbox"
                id={k('invalido-inps')}
                checked={f.inpsInvalid}
                onChange={(e) => set({ inpsInvalid: e.target.checked })}
              />
              <label htmlFor={k('invalido-inps')}>Invalido INPS</label>
            </div>
          </fieldset>
          <Text
            id={k('invalidita-altro')}
            label="Altra invalidità (specificare)"
            value={f.otherInvalidity}
            onChange={(v) => set({ otherInvalidity: v })}
          />
          <Text
            id={k('prossima')}
            label="Anamnesi patologica prossima"
            area
            value={f.recent}
            onChange={(v) => set({ recent: v })}
          />
          <Text
            id={k('esame-obiettivo')}
            label="Esame obiettivo, con particolare riferimento alla malattia"
            area
            value={f.objectiveExam}
            onChange={(v) => set({ objectiveExam: v })}
          />
          <Text
            id={k('accertamenti')}
            label="Accertamenti specialistici"
            area
            value={f.specialistExams}
            onChange={(v) => set({ specialistExams: v })}
          />
          <Text
            id={k('terapia')}
            label="Terapia"
            area
            value={f.therapy}
            onChange={(v) => set({ therapy: v })}
          />
          <YesNo
            id={k('permanente')}
            label="Si presume invalidità permanente"
            value={f.permanentDisabilityPresumed}
            onChange={(v) => set({ permanentDisabilityPresumed: v })}
          />
          <Text
            id={k('ricovero')}
            label="Ricovero ospedaliero presso"
            value={f.hospital}
            onChange={(v) => set({ hospital: v })}
          />
          <Text
            id={k('osservazioni')}
            label="Osservazioni del medico"
            area
            value={f.doctorNotes}
            onChange={(v) => set({ doctorNotes: v })}
          />
        </Section>
      </fieldset>

      {warnings.map((m) => (
        <Notice kind="avviso" key={m}>
          {m}
        </Notice>
      ))}
      <IssueList issues={issues} title="Da completare prima del servizio online dell’INAIL:" />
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
function OccupationalDiseaseCard({
  c,
  mine,
  editing,
  onEdit,
  onContinue,
  onChange,
}: {
  c: OccupationalDisease;
  /** Del medico che sta usando il programma: gli altri medici lo leggono, non lo cambiano. */
  mine: boolean;
  editing: boolean;
  onEdit: () => void;
  onContinue: (tipo: OccupationalDiseaseType) => void;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<ReactNode>(null);
  const [number, setNumber] = useState('');
  const [sentOn, setSentOn] = useState('');
  const [reason, setReason] = useState('');
  const [art139On, setArt139On] = useState('');
  const [recipients, setRecipients] = useState('');
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);
  const base = `/api/malattie-professionali-certificati/${c.id}`;
  const k = (s: string) => `${s}-${c.id}`;
  const diseases = (c.certificato as Partial<typeof c.certificato>).diseases ?? [];

  async function run(fn: () => Promise<ReactNode>) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      setDone(await fn());
      onChange();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="scheda-certificato" aria-labelledby={k('titolo')}>
      <h3 id={k('titolo')}>
        {c.etichettaTipo} · rilascio del {date(c.dataRilascio)}
      </h3>
      <p>
        <span className={`stato stato-${c.stato}`}>{c.etichettaStato}</span>{' '}
        <Deadline on={c.termine.il} state={c.termine.stato} />
      </p>
      {diseases.length > 0 && (
        <ul className="malattie-in-breve">
          {diseases.map((d, i) => (
            <li key={i}>
              {d.inList && d.code ? <span className="codice">{d.code}</span> : 'fuori dall’elenco'}{' '}
              {d.description}
            </li>
          ))}
        </ul>
      )}
      {c.numero && (
        <p>
          Numero dell’INAIL <span className="codice">{c.numero}</span>
          {c.inviatoIl ? ` · inviato il ${date(c.inviatoIl)}` : ''}
        </p>
      )}
      {c.stato === 'sent' && c.denuncia139.dovuta && c.denuncia139.inviataIl && (
        <p>
          Denuncia dell’art. 139 inviata il {date(c.denuncia139.inviataIl)} a{' '}
          {c.denuncia139.destinatari}
        </p>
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
        {c.stato !== 'discarded' && (
          <a className="pulsante" href={`${base}/scheda`} target="_blank" rel="noopener">
            <Icon name="stampa" /> <span>Scheda per il servizio dell’INAIL (PDF)</span>
          </a>
        )}
        {mine && c.continuabile && (
          <>
            {(['continuativo', 'definitivo', 'riammissione'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className="pulsante"
                disabled={busy}
                onClick={() => onContinue(t)}
              >
                <Icon name="aggiungi" /> <span>{OCCUPATIONAL_DISEASE_TYPE_LABELS[t]}</span>
              </button>
            ))}
          </>
        )}
      </div>

      {mine && c.numeroDaSegnare && !editing && (
        <fieldset disabled={busy}>
          <legend>Numero dato dal servizio online dell’INAIL</legend>
          <div className="campi-in-riga">
            <div className="campo">
              <label htmlFor={k('numero')}>Numero del certificato</label>
              <input
                id={k('numero')}
                className="codice"
                maxLength={60}
                value={number}
                onChange={(e) => setNumber(e.target.value.trim())}
              />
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
          <div className="azioni">
            <button
              type="button"
              className="pulsante pulsante-primario"
              disabled={busy || !number || !sentOn}
              onClick={() =>
                void run(async () => {
                  await api(`${base}/numero`, {
                    method: 'POST',
                    body: { numero: number, inviatoIl: sentOn },
                  });
                  return 'Registrato: il certificato è inviato all’INAIL e non si modifica più.';
                })
              }
            >
              <Icon name="fatto" /> <span>Segna il numero</span>
            </button>
          </div>
        </fieldset>
      )}

      {mine && c.denuncia139.registrabile && !c.denuncia139.inviataIl && (
        <fieldset disabled={busy}>
          <legend>Denuncia dell’art. 139 all’ASL e all’Ispettorato del lavoro</legend>
          <p className="aiuto">
            Il servizio dell’INAIL la dà da scaricare dopo l’invio (modello 92 bis): l’invio
            telematico vale come denuncia solo per il Registro nazionale.
          </p>
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={k('denuncia-il')}>Inviata il</label>
              <input
                id={k('denuncia-il')}
                type="date"
                value={art139On}
                onChange={(e) => setArt139On(e.target.value)}
              />
            </div>
            <div className="campo">
              <label htmlFor={k('denuncia-a')}>A chi</label>
              <input
                id={k('denuncia-a')}
                maxLength={500}
                value={recipients}
                onChange={(e) => setRecipients(e.target.value)}
              />
            </div>
          </div>
          <div className="azioni">
            <button
              type="button"
              className="pulsante"
              disabled={busy || !art139On || recipients.trim().length < 3}
              onClick={() =>
                void run(async () => {
                  await api(`${base}/denuncia-139`, {
                    method: 'POST',
                    body: { inviataIl: art139On, destinatari: recipients.trim() },
                  });
                  return 'Denuncia registrata.';
                })
              }
            >
              <Icon name="fatto" /> <span>Registra la denuncia</span>
            </button>
          </div>
        </fieldset>
      )}

      {mine && c.scartabile && !editing && (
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
      <ErrorMessage error={error} focus />
      {done && (
        <div ref={doneRef} tabIndex={-1}>
          <Notice kind="fatto">{done}</Notice>
        </div>
      )}
    </li>
  );
}
