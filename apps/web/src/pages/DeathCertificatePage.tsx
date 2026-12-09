import {
  CERTIFIER_ROLES,
  choicesFor,
  CONTRIBUTING_ROWS,
  DEATH_FORM_LABELS,
  DEATH_PLACES,
  deathFormFor,
  DURATION_UNITS_BY_FORM,
  EVENT_PLACES,
  INFANT_AGE_UNITS,
  INFANT_PEDESTRIAN_LABEL,
  INJURY_MANNERS,
  PREGNANCY_STATES,
  SEQUENCE_ROWS,
  VICTIM_ROLES,
  type DeathCause,
  type DeathCertificateInput,
  type DeathForm,
  type DurationUnit,
  type InfantAgeUnit,
} from '@mmg/domain/death-certificate';
import { instantOfRomeInput, romeInput } from '@mmg/domain/infectious-disease';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { IssueList, Section, Text, YesNo } from '../components/InailForm';
import { useBand } from '../components/PatientLayout';
import { api, ApiError } from '../lib/api';
import {
  deathBodyOf,
  numberOf,
  type DeathCertificate,
  type DeathCertificateList,
} from '../lib/death-certificate';
import { problemsOf } from '../lib/disability-certificate';
import { date, dateTime } from '../lib/format';
import { useSession } from '../lib/session';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import type { WorkInjuryIssue } from '../lib/work-injury';
import type { Patient, Summary } from './RecordPage';

const unreachable = () => new ApiError(0, 'Servizio non raggiungibile');
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Il modello dalle date della scheda, se sono scritte bene; altrimenti non si sa ancora. */
function formOf(c: DeathCertificateInput): DeathForm | null {
  const birth = c.deceased.birthDate;
  const death = c.deathDate;
  if (!birth || !death || !DAY.test(birth) || !DAY.test(death) || death < birth) return null;
  return deathFormFor(birth, death);
}

/**
 * Scheda di morte dell'ISTAT del paziente (D430): la denuncia della causa di morte al comune,
 * entro 24 ore dall'accertamento del decesso (DPR 285/1990, art. 1), sul modello di carta
 * dell'ISTAT, D4 o D4bis nel primo anno di vita. Il medico la scrive qui con la persona dalla
 * cartella; il programma la controlla con le istruzioni dell'ISTAT e prepara i dati della parte A
 * da ricopiare sul modello. Poi qui si registra la consegna; le informazioni nuove sulla causa si
 * comunicano all'ASL.
 */
export function DeathCertificatePage() {
  const { id = '' } = useParams();
  const { isDoctor, state } = useSession();
  const me = state.status === 'ready' ? state.me.id : null;
  // Lo studio compila la scheda di morte (D434): spenta, la pagina non legge le schede.
  const enabled = state.status === 'ready' && state.me.schedaDiMorte === true;
  const record = useApi<{ paziente: Patient; riepilogo?: Summary | null }>(`/api/pazienti/${id}`);
  useBand(record.data?.paziente, record.data?.riepilogo);
  const list = useApi<DeathCertificateList>(
    isDoctor && enabled ? `/api/pazienti/${id}/schede-morte` : null,
  );
  const [openId, setOpenId] = usePersistentState<string | null>(`scheda-morte-aperta-${id}`, null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const name = record.data
    ? `${record.data.paziente.firstName} ${record.data.paziente.lastName}`
    : 'Paziente';
  const header = (
    <PageHeader
      title="Scheda di morte dell’ISTAT"
      trail={
        <>
          <Link to="/pazienti">Pazienti</Link> <span aria-hidden="true">/</span>{' '}
          <Link to={`/pazienti/${id}`}>{name}</Link> <span aria-hidden="true">/</span>{' '}
          <span>Scheda di morte</span>
        </>
      }
    />
  );
  if (!isDoctor)
    return (
      <>
        {header}
        <Notice kind="info">
          La scheda di morte contiene le cause di morte: la scrive e la consegna il medico.
        </Notice>
      </>
    );
  if (!enabled)
    return (
      <>
        {header}
        <Notice kind="info">
          Lo studio non compila la scheda di morte: la accende l’amministratore in Strumenti ›
          Studio. Le schede già consegnate restano nell’archivio e nell’esportazione.
        </Notice>
      </>
    );
  if (list.loading && !list.data) return <Loading what="schede di morte" />;
  if (!list.data) return <ErrorMessage error={list.error} />;
  const { schede } = list.data;
  // Una scheda per persona: una bozza sbagliata si scarta, poi se ne fa un'altra.
  const current = schede.find((c) => c.stato !== 'discarded');
  const open = schede.find((c) => c.id === openId && c.modificabile && c.medicoId === me);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const c = await api<DeathCertificate>(`/api/pazienti/${id}/schede-morte`, {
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
        La scheda di morte dell’ISTAT si consegna al comune entro 24 ore dall’accertamento del
        decesso (DPR 285/1990, art. 1): il modello D4, o il D4bis nel primo anno di vita. Il medico
        la scrive qui, con la persona presa dalla cartella; il programma la controlla con le
        istruzioni dell’ISTAT e prepara i dati della parte A da ricopiare sul modello di carta, che
        si firma e si timbra. Dopo la consegna qui si registrano quando e a chi; le informazioni
        nuove sulla causa di morte si comunicano all’ASL.
      </p>
      {open ? (
        <DeathCertificateForm
          key={open.id}
          certificate={open}
          onSaved={list.reload}
          onClose={() => {
            setOpenId(null);
            list.reload();
          }}
        />
      ) : (
        !current && (
          <div className="azioni">
            <button
              type="button"
              className="pulsante pulsante-primario"
              disabled={busy}
              onClick={() => void create()}
            >
              <Icon name="aggiungi" /> <span>Nuova scheda</span>
            </button>
          </div>
        )
      )}
      <ErrorMessage error={error} focus />
      <section aria-labelledby="titolo-schede-morte" className="riquadro">
        <h2 id="titolo-schede-morte">Schede</h2>
        {schede.length === 0 ? (
          <p className="tenue">Nessuna scheda di morte.</p>
        ) : (
          <ul className="elenco-certificati">
            {schede.map((c) => (
              <DeathCertificateCard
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

/** Un numero intero della scheda: vuoto se non scritto. */
function NumberField({
  id,
  label,
  value,
  onChange,
  help,
}: {
  id: string;
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  help?: string;
}) {
  return (
    <div className="campo campo-stretto">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        value={value ?? ''}
        aria-describedby={help ? `${id}-aiuto` : undefined}
        onChange={(ev) => onChange(numberOf(ev.target.value))}
      />
      {help && (
        <p id={`${id}-aiuto`} className="aiuto">
          {help}
        </p>
      )}
    </div>
  );
}

/** Una scelta del modello, con il codice della casella. */
function Choice({
  id,
  label,
  value,
  options,
  onChange,
  empty = 'Non indicato',
}: {
  id: string;
  label: string;
  value: string | null;
  options: readonly { code: string; label: string }[];
  onChange: (v: string | null) => void;
  empty?: string;
}) {
  return (
    <div className="campo">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value ?? ''}
        onChange={(ev) => onChange(ev.target.value === '' ? null : ev.target.value)}
      >
        <option value="">{empty}</option>
        {options.map((o) => (
          <option key={o.code} value={o.code}>
            {o.code} – {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Una riga del quesito 4: la causa, il tempo e l'unità. */
function CauseRow({
  id,
  label,
  row,
  units,
  onChange,
}: {
  id: string;
  label: string;
  row: DeathCause;
  units: readonly DurationUnit[];
  onChange: (patch: Partial<DeathCause>) => void;
}) {
  return (
    <div className="campi-in-riga">
      <Text
        id={`${id}-causa`}
        label={label}
        max={500}
        value={row.text}
        onChange={(v) => onChange({ text: v })}
      />
      <NumberField
        id={`${id}-tempo`}
        label="Tempo fra insorgenza e morte"
        value={row.duration}
        onChange={(v) => onChange({ duration: v })}
      />
      <div className="campo campo-stretto">
        <label htmlFor={`${id}-unita`}>Unità</label>
        <select
          id={`${id}-unita`}
          value={row.unit ?? ''}
          onChange={(ev) =>
            onChange({ unit: ev.target.value === '' ? null : (ev.target.value as DurationUnit) })
          }
        >
          <option value="">Non indicata</option>
          {/* Un'unità che il modello non ha resta scelta finché non si cambia: i controlli lo dicono. */}
          {(row.unit && !units.includes(row.unit) ? [...units, row.unit] : units).map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/**
 * Il modulo della scheda, con i quesiti della parte A del modello nell'ordine del modello. Le
 * modifiche non salvate restano nella memoria della scheda (come la ricetta, D68).
 */
function DeathCertificateForm({
  certificate,
  onSaved,
  onClose,
}: {
  certificate: DeathCertificate;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [c, setC, resetC] = usePersistentState<DeathCertificateInput>(
    `bozza-scheda-morte-${certificate.id}`,
    certificate.scheda,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [issues, setIssues] = useState<WorkInjuryIssue[]>([]);
  const [warnings, setWarnings] = useState<WorkInjuryIssue[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const set = (patch: Partial<DeathCertificateInput>) => setC({ ...c, ...patch });
  const setPlace = (patch: Partial<DeathCertificateInput['place']>) =>
    set({ place: { ...c.place, ...patch } });
  const setInfant = (patch: Partial<DeathCertificateInput['infant']>) =>
    set({ infant: { ...c.infant, ...patch } });
  const setInjury = (patch: Partial<DeathCertificateInput['injury']>) =>
    set({ injury: { ...c.injury, ...patch } });
  const setDoctor = (patch: Partial<DeathCertificateInput['doctor']>) =>
    set({ doctor: { ...c.doctor, ...patch } });
  const setRow = (list: 'sequence' | 'contributing', i: number, patch: Partial<DeathCause>) =>
    set({ [list]: c[list].map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const k = (s: string) => `morte-${s}`;
  const d = c.deceased;
  const form = formOf(c);
  // Finché il modello non si sa, le scelte sono quelle del D4.
  const f: DeathForm = form ?? 'D4';
  const units = DURATION_UNITS_BY_FORM[f];
  const j = c.injury;
  const roles = choicesFor(VICTIM_ROLES, f).map((r) =>
    f === 'D4bis' && r.code === '1' ? { ...r, label: INFANT_PEDESTRIAN_LABEL } : r,
  );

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
    api<DeathCertificate>(`/api/schede-morte/${certificate.id}`, {
      method: 'PUT',
      body: deathBodyOf(c),
    });

  const saveAndCheck = () =>
    run(async () => {
      const saved = await save();
      setC(saved.scheda);
      onSaved();
      const res = await api<{ problemi: WorkInjuryIssue[]; avvisi: WorkInjuryIssue[] }>(
        `/api/schede-morte/${certificate.id}/controlla`,
        { method: 'POST' },
      );
      setWarnings(res.avvisi);
      if (res.problemi.length) setIssues(res.problemi);
      else
        setDone(
          'Salvata. Nessun problema nei controlli: si ricopiano i dati sul modello di carta, che si firma, si timbra e si consegna al comune; poi qui si registra la consegna.',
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
      aria-labelledby="titolo-modulo-morte"
      onSubmit={(ev) => {
        ev.preventDefault();
        void saveAndCheck();
      }}
    >
      <h2 id="titolo-modulo-morte">Scheda di morte, parte A</h2>
      <p className="tenue">
        {form
          ? `Modello: ${DEATH_FORM_LABELS[form]}, edizione 2026.`
          : 'Il modello D4 o D4bis si sceglie con la data di nascita e quella del decesso.'}
      </p>
      <fieldset disabled={busy} className="senza-bordo">
        <Section id={k('persona')} title="Persona deceduta e decesso">
          <p>
            {d.lastName} {d.firstName} · sesso {d.sex ?? 'non indicato'} · nascita{' '}
            {d.birthDate ? date(d.birthDate) : 'non indicata'}
          </p>
          <p className="aiuto">
            Dalla cartella: cognome, nome, sesso e data di nascita si correggono nell’anagrafica.
            {!certificate.anagrafica.deceduto &&
              ' Nell’anagrafica il paziente non risulta deceduto.'}
          </p>
          <div className="campi-in-riga">
            <Text
              id={k('decesso')}
              label="Data del decesso"
              type="date"
              narrow
              value={c.deathDate}
              onChange={(v) => set({ deathDate: v })}
            />
            <div className="campo">
              <label htmlFor={k('accertamento')}>Accertamento del decesso (data e ora)</label>
              <input
                id={k('accertamento')}
                type="datetime-local"
                value={romeInput(c.ascertainedAt)}
                aria-describedby={k('accertamento-aiuto')}
                onChange={(ev) => set({ ascertainedAt: instantOfRomeInput(ev.target.value) })}
              />
              <p id={k('accertamento-aiuto')} className="aiuto">
                Dall’accertamento si contano le 24 ore per la consegna al comune.
              </p>
            </div>
          </div>
          {f === 'D4bis' && form && (
            <div className="campi-in-riga">
              <NumberField
                id={k('eta')}
                label="Età compiuta"
                value={c.infantAge.value}
                onChange={(v) => set({ infantAge: { ...c.infantAge, value: v } })}
              />
              <div className="campo campo-stretto">
                <label htmlFor={k('eta-unita')}>In</label>
                <select
                  id={k('eta-unita')}
                  value={c.infantAge.unit ?? ''}
                  onChange={(ev) =>
                    set({
                      infantAge: {
                        ...c.infantAge,
                        unit: ev.target.value === '' ? null : (ev.target.value as InfantAgeUnit),
                      },
                    })
                  }
                >
                  <option value="">Non indicata</option>
                  {INFANT_AGE_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </Section>

        <Section id={k('luogo')} title="1. Luogo del decesso">
          <div className="campi-in-riga">
            <Choice
              id={k('luogo-codice')}
              label="Luogo"
              value={c.place.code}
              options={choicesFor(DEATH_PLACES, f)}
              onChange={(v) => setPlace({ code: v })}
            />
            {c.place.code === '9' && (
              <Text
                id={k('luogo-altro')}
                label="Altro luogo"
                max={200}
                value={c.place.other}
                onChange={(v) => setPlace({ other: v })}
              />
            )}
          </div>
          <div className="campi-in-riga">
            <Text
              id={k('comune')}
              label="Comune"
              max={200}
              value={c.place.municipality}
              onChange={(v) => setPlace({ municipality: v })}
            />
            <Text
              id={k('provincia')}
              label="Provincia (sigla)"
              max={2}
              narrow
              value={c.place.province}
              onChange={(v) => setPlace({ province: v })}
            />
            <Text
              id={k('asl')}
              label="Codice ASL"
              max={3}
              narrow
              value={c.place.aslCode}
              onChange={(v) => setPlace({ aslCode: v })}
              help="Tre cifre: l’ASL del luogo del decesso. Proposto quello dell’ASL del medico."
            />
          </div>
        </Section>

        <Section id={k('riscontro')} title="2. Riscontro diagnostico">
          <YesNo
            id={k('riscontro-richiesto')}
            label="È stato richiesto il riscontro diagnostico?"
            value={c.diagnosticCheck}
            onChange={(v) => set({ diagnosticCheck: v })}
          />
        </Section>

        {f === 'D4' && d.sex === 'F' && (
          <Section id={k('gravidanza')} title="3. Stato di gravidanza">
            <p className="aiuto">
              Per le donne in età feconda, come dicono le istruzioni dell’ISTAT: negli ultimi 12
              mesi di vita.
            </p>
            <Choice
              id={k('gravidanza-stato')}
              label="Stato di gravidanza"
              value={c.pregnancy}
              options={PREGNANCY_STATES}
              onChange={(v) => set({ pregnancy: v })}
              empty="Non risposto"
            />
          </Section>
        )}
        {f === 'D4bis' && form && (
          <Section id={k('neonato')} title="3. Informazioni sul neonato">
            <div className="campi-in-riga">
              <NumberField
                id={k('peso')}
                label="Peso alla nascita (grammi)"
                value={c.infant.birthWeightGrams}
                onChange={(v) => setInfant({ birthWeightGrams: v })}
              />
              <NumberField
                id={k('settimane')}
                label="Età gestazionale (settimane)"
                value={c.infant.gestationalWeeks}
                onChange={(v) => setInfant({ gestationalWeeks: v })}
              />
              <NumberField
                id={k('parita')}
                label="Parità"
                value={c.infant.parity}
                onChange={(v) => setInfant({ parity: v })}
                help="I nati vivi e i nati morti precedenti della madre."
              />
              <NumberField
                id={k('madre')}
                label="Età della madre (anni)"
                value={c.infant.motherAge}
                onChange={(v) => setInfant({ motherAge: v })}
              />
            </div>
          </Section>
        )}

        <Section id={k('cause')} title="4. Cause di morte">
          <h3>Parte I – sequenza che ha condotto a morte</h3>
          <p className="aiuto">
            Riga 1: la causa iniziale; poi le complicanze, fino alla causa terminale. Il tempo fra
            l’insorgenza e la morte non si lascia in bianco: anche approssimativo, anche 0. Se la
            causa iniziale non si conosce, in riga 1 «causa naturale indeterminata».
          </p>
          {c.sequence.slice(0, SEQUENCE_ROWS).map((r, i) => (
            <CauseRow
              key={`sequenza-${i}`}
              id={k(`parte1-${i + 1}`)}
              label={i === 0 ? 'Riga 1 (causa iniziale)' : `Riga ${i + 1}`}
              row={r}
              units={units}
              onChange={(patch) => setRow('sequence', i, patch)}
            />
          ))}
          <h3>Parte II – altri stati morbosi rilevanti</h3>
          <p className="aiuto">
            Le condizioni che hanno contribuito al decesso senza far parte della sequenza della
            parte I.
          </p>
          {c.contributing.slice(0, CONTRIBUTING_ROWS).map((r, i) => (
            <CauseRow
              key={`altri-${i}`}
              id={k(`parte2-${i + 1}`)}
              label={`Stato morboso ${i + 1}`}
              row={r}
              units={units}
              onChange={(patch) => setRow('contributing', i, patch)}
            />
          ))}
        </Section>

        <Section id={k('trauma')} title="Quesiti da 5 a 9: traumatismo o avvelenamento">
          <YesNo
            id={k('trauma-presente')}
            label="Nella parte I c’è un traumatismo o un avvelenamento?"
            value={j.present}
            onChange={(v) => setInjury({ present: v })}
          />
          {j.present && (
            <>
              <Text
                id={k('evento')}
                label={
                  f === 'D4bis'
                    ? '5. Circostanza del traumatismo o dell’avvelenamento'
                    : '5. Evento che ha dato origine al traumatismo o all’avvelenamento'
                }
                area
                value={j.event}
                onChange={(v) => setInjury({ event: v })}
              />
              <div className="campi-in-riga">
                <Choice
                  id={k('modalita')}
                  label="6. Modalità"
                  value={j.manner}
                  options={choicesFor(INJURY_MANNERS, f)}
                  onChange={(v) => setInjury({ manner: v })}
                />
              </div>
              {f === 'D4' && j.manner === '1' && (
                <YesNo
                  id={k('lavoro')}
                  label="6.1 È un infortunio sul lavoro?"
                  value={j.atWork}
                  onChange={(v) => setInjury({ atWork: v })}
                />
              )}
              <YesNo
                id={k('trasporto')}
                label="7. È un incidente da trasporto?"
                value={j.transport}
                onChange={(v) => setInjury({ transport: v })}
              />
              {j.transport && (
                <div className="campi-in-riga">
                  <Text
                    id={k('mezzo')}
                    label="7.1 Mezzo di trasporto della vittima"
                    max={200}
                    value={j.vehicle}
                    onChange={(v) => setInjury({ vehicle: v })}
                  />
                  <Choice
                    id={k('ruolo')}
                    label="7.2 Ruolo della vittima"
                    value={j.role}
                    options={roles}
                    onChange={(v) => setInjury({ role: v })}
                  />
                  <Text
                    id={k('tipo-incidente')}
                    label="7.3 Tipo di incidente"
                    max={200}
                    value={j.accidentType}
                    onChange={(v) => setInjury({ accidentType: v })}
                  />
                  <Text
                    id={k('oggetto')}
                    label="7.4 Oggetto dello scontro o veicolo dell’investimento"
                    max={200}
                    value={j.counterpart}
                    onChange={(v) => setInjury({ counterpart: v })}
                  />
                </div>
              )}
              <div className="campi-in-riga">
                <Text
                  id={k('data-evento')}
                  label="8. Data dell’evento"
                  type="date"
                  narrow
                  value={j.date}
                  onChange={(v) => setInjury({ date: v })}
                />
                <Text
                  id={k('ora-evento')}
                  label="Ora dell’evento"
                  type="time"
                  narrow
                  value={j.time}
                  onChange={(v) => setInjury({ time: v })}
                />
                <Choice
                  id={k('luogo-evento')}
                  label="9. Luogo dell’evento"
                  value={j.placeCode}
                  options={EVENT_PLACES}
                  onChange={(v) => setInjury({ placeCode: v })}
                />
                {j.placeCode === '9' && (
                  <Text
                    id={k('luogo-evento-altro')}
                    label="Altro luogo dell’evento"
                    max={200}
                    value={j.placeOther}
                    onChange={(v) => setInjury({ placeOther: v })}
                  />
                )}
              </div>
            </>
          )}
        </Section>

        <Section id={k('medico')} title="Chi compila">
          <p>
            {c.doctor.firstName} {c.doctor.lastName}
          </p>
          <div className="campi-in-riga">
            <Choice
              id={k('qualifica')}
              label="Qualifica"
              value={c.doctor.role}
              options={CERTIFIER_ROLES}
              onChange={(v) => setDoctor({ role: v })}
            />
            <Text
              id={k('telefono')}
              label="Telefono"
              max={40}
              value={c.doctor.phone}
              onChange={(v) => setDoctor({ phone: v })}
              help="L’ISTAT lo chiede per i chiarimenti."
            />
            <Text
              id={k('data')}
              label="Data"
              type="date"
              narrow
              value={c.doctor.date}
              onChange={(v) => setDoctor({ date: v })}
            />
          </div>
        </Section>
      </fieldset>

      {warnings.map((w) => (
        <Notice kind="avviso" key={`${w.field}-${w.message}`}>
          {w.message}
        </Notice>
      ))}
      <IssueList issues={issues} title="Da completare prima della consegna:" />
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

/** Una scheda dell'elenco, con le azioni del suo stato. */
function DeathCertificateCard({
  r,
  mine,
  editing,
  onEdit,
  onChange,
}: {
  r: DeathCertificate;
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
  const [deliveredAt, setDeliveredAt] = useState(() => romeInput(Date.now()));
  const [deliveredTo, setDeliveredTo] = useState('');
  const [noticeDay, setNoticeDay] = useState(() => romeInput(Date.now()).slice(0, 10));
  const [noticeText, setNoticeText] = useState('');
  const [reason, setReason] = useState('');
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);
  const base = `/api/schede-morte/${r.id}`;
  const k = (s: string) => `morte-${s}-${r.id}`;
  const c = r.scheda;
  const deliveredInstant = instantOfRomeInput(deliveredAt);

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
      <h3 id={k('titolo')}>
        Scheda di morte{r.modello ? `, modello ${r.modello}` : ''}, del{' '}
        {date(c.doctor.date ?? r.creatoIl)}
      </h3>
      <p>
        <span className={`stato stato-${r.stato}`}>{r.etichettaStato}</span>
      </p>
      {r.stato === 'draft' &&
        r.termine.entro &&
        (r.termine.stato === 'late' ? (
          <Notice kind="avviso">
            Sono passate più di 24 ore dall’accertamento ({dateTime(r.termine.entro)}): la scheda va
            consegnata subito al comune.
          </Notice>
        ) : (
          <p>Da consegnare al comune entro il {dateTime(r.termine.entro)}.</p>
        ))}
      {r.consegna && (
        <p>
          Consegnata il {dateTime(r.consegna.il)} a {r.consegna.a}
          {r.termine.stato === 'late' ? ', oltre le 24 ore dall’accertamento' : ''}.
        </p>
      )}
      {r.comunicazioniAsl.length > 0 && (
        <>
          <h4>Comunicazioni all’ASL</h4>
          <ul className="elenco-semplice">
            {r.comunicazioniAsl.map((n, i) => (
              <li key={`${n.il}-${i}`}>
                {date(n.il)}: {n.testo}
              </li>
            ))}
          </ul>
        </>
      )}
      {r.scarto && (
        <p className="tenue">
          Scartata il {dateTime(r.scarto.il)}: {r.scarto.motivo}
        </p>
      )}
      {!mine && (
        <p className="tenue">
          Scritta da {c.doctor.firstName} {c.doctor.lastName}: la cambia solo chi l’ha scritta.
        </p>
      )}
      <div className="azioni">
        {mine && r.modificabile && !editing && (
          <button type="button" className="pulsante" disabled={busy} onClick={onEdit}>
            <Icon name="firma" /> <span>Modifica</span>
          </button>
        )}
        {r.stato !== 'discarded' && (
          <a className="pulsante" href={`${base}/stampa`} target="_blank" rel="noopener">
            <Icon name="stampa" /> <span>Dati della parte A da ricopiare (PDF)</span>
          </a>
        )}
      </div>

      {mine && r.consegnabile && !editing && (
        <fieldset disabled={busy}>
          <legend>Consegna al comune</legend>
          <p className="aiuto">
            Il modello di carta dell’ISTAT, compilato, firmato e timbrato, si consegna all’ufficio
            di stato civile del comune entro 24 ore dall’accertamento, anche tramite i familiari.
            Qui si registrano quando e a chi: dopo, la scheda non si modifica più.
          </p>
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={k('consegnata-il')}>Consegnata il (data e ora)</label>
              <input
                id={k('consegnata-il')}
                type="datetime-local"
                value={deliveredAt}
                onChange={(ev) => setDeliveredAt(ev.target.value)}
              />
            </div>
            <div className="campo">
              <label htmlFor={k('consegnata-a')}>A chi</label>
              <input
                id={k('consegnata-a')}
                maxLength={300}
                value={deliveredTo}
                aria-describedby={k('consegnata-a-aiuto')}
                onChange={(ev) => setDeliveredTo(ev.target.value)}
              />
              <p id={k('consegnata-a-aiuto')} className="aiuto">
                Per esempio l’ufficio di stato civile del comune, o i familiari che la portano.
              </p>
            </div>
          </div>
          <div className="azioni">
            <button
              type="button"
              className="pulsante pulsante-primario"
              disabled={busy || !deliveredInstant || deliveredTo.trim().length < 3}
              onClick={() =>
                void run(async () => {
                  await api(`${base}/consegna`, {
                    method: 'POST',
                    body: { consegnataIl: deliveredInstant, consegnataA: deliveredTo.trim() },
                  });
                  return 'Consegna registrata: la scheda non si modifica più.';
                })
              }
            >
              <Icon name="fatto" /> <span>Registra la consegna</span>
            </button>
          </div>
        </fieldset>
      )}

      {mine && r.comunicabile && (
        <fieldset disabled={busy}>
          <legend>Comunicazione all’ASL</legend>
          <p className="aiuto">
            Le informazioni sulla causa di morte che arrivano dopo la consegna, per esempio dal
            riscontro diagnostico, si comunicano all’ASL, come dicono le istruzioni dell’ISTAT. Qui
            si registrano quando e che cosa.
          </p>
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={k('comunicata-il')}>Comunicata il</label>
              <input
                id={k('comunicata-il')}
                type="date"
                value={noticeDay}
                onChange={(ev) => setNoticeDay(ev.target.value)}
              />
            </div>
          </div>
          <div className="campo">
            <label htmlFor={k('comunicazione')}>Che cosa</label>
            <textarea
              id={k('comunicazione')}
              maxLength={2000}
              rows={3}
              value={noticeText}
              onChange={(ev) => setNoticeText(ev.target.value)}
            />
          </div>
          <div className="azioni">
            <button
              type="button"
              className="pulsante"
              disabled={busy || !noticeDay || noticeText.trim().length < 3}
              onClick={() =>
                void run(async () => {
                  await api(`${base}/comunicazione-asl`, {
                    method: 'POST',
                    body: { il: noticeDay, testo: noticeText.trim() },
                  });
                  setNoticeText('');
                  return 'Comunicazione all’ASL registrata.';
                })
              }
            >
              <Icon name="fatto" /> <span>Registra la comunicazione</span>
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
                    return 'Scartata: resta nella cartella con il motivo; se ne può fare un’altra.';
                  })
                }
              >
                <Icon name="annulla" /> <span>Scarta</span>
              </button>
            </div>
          </div>
        </fieldset>
      )}
      <IssueList issues={issues} title="Da correggere prima di registrare la consegna:" />
      <ErrorMessage error={error} focus />
      {done && (
        <div ref={doneRef} tabIndex={-1}>
          <Notice kind="fatto">{done}</Notice>
        </div>
      )}
    </li>
  );
}
