import type { AifaDocumentLinks } from '../components/AifaDocuments';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useOpenRecords } from '../lib/openRecords';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { useBandPublisher } from '../components/PatientLayout';
import { PatientFacts } from '../components/PatientFacts';
import { ChronologySection } from '../components/Chronology';
import { PatientNoteSection } from '../components/PatientNote';
import { ColourLegend, drugRowClass, originOf, OriginTag } from '../components/DrugColours';
import { ServicesSection, type PrescribedService } from '../components/Prescribed';
import { Icon } from '../components/Icon';
import {
  AifaChangeNote,
  ShortageNote,
  type AifaChange,
  type DrugShortage,
} from '../components/Shortage';
import { api, asApiError, type ApiError } from '../lib/api';
import { date, THERAPY_KIND } from '../lib/format';
import { useSession } from '../lib/session';
import { PrintedRecordLinks } from '../components/PrintedRecordLinks';
import { useApi } from '../lib/useApi';
import { renewIntoCurrentPrescription, type PastPrescription } from './PrescriptionEditor';
import { RegistrySection, type Registry } from './RegistrySection';

export interface Patient {
  id: string;
  firstName: string;
  lastName: string;
  sex: 'M' | 'F';
  birthDate: string;
  birthPlaceName: string | null;
  fiscalCode: string;
  phone: string | null;
  email: string | null;
  asl: string | null;
  status: string;
  /** Data del decesso, per un paziente deceduto. */
  deceasedOn?: string | null;
  /** Chi rappresenta il paziente oggi per il consenso (D316): lo dà l'apertura della cartella. */
  rappresentanti?: Representative[];
  /** Chi assiste il paziente ogni giorno, con il telefono (D421): dall'anagrafica. */
  assistenti?: Caregiver[];
}

/** Chi assiste il paziente (D421), come lo dà l'apertura della cartella. */
export interface Caregiver {
  id: string;
  etichetta: string;
  telefono: string | null;
}

/** Chi rappresenta il paziente per il consenso, con il ruolo, il telefono e il perché (D316). */
export interface Representative {
  id: string;
  etichetta: string;
  ruoloNome: string;
  nome: string;
  cognome: string;
  telefono: string | null;
  email: string | null;
  perche: string;
}

export interface Summary {
  allergie: { sostanza: string; reazione: string | null }[];
  /** I problemi in corso: attivi, sospetti, ricorrenti, intermittenti, con lo stato (D313). */
  problemiAttivi: {
    id: string;
    descrizione: string;
    codice: string | null;
    dal: string | null;
    stato: string;
    statoNome: string;
  }[];
  pianiTerapeutici: { farmaco: string; scadenza: string }[];
  esenzioni: { codice: string; dal: string; al: string | null }[];
  /** Le esenzioni in corso oggi, con la descrizione del catalogo, per la testata (D244). */
  esenzioniInCorso?: { codice: string; descrizione: string | null; al: string | null }[];
  parametri: { data: string; parametro: string; valore: string; unita: string }[];
  /** L'ultimo gruppo sanguigno registrato, con il giorno dell'esame (D420). */
  gruppoSanguigno?: { valore: string; data: string } | null;
  /** L'ultima dichiarazione di DAT non annullata, con il fiduciario (D421). */
  dat?: {
    data: string;
    atto: 'espresse' | 'revocate' | null;
    reperibili: string | null;
    fiduciarioCognome: string | null;
    fiduciarioNome: string | null;
    fiduciarioTelefono: string | null;
  } | null;
  /** L'ultimo controllo della TAO non annullato, con l'INR e il prossimo controllo (D422). */
  tao?: { data: string; farmaco: string; inr: string; prossimoControllo: string } | null;
}

/** Un codice della motivazione di non sostituibilità della regola R13, come lo dà la cartella (D273). */
export interface SubstitutionReason {
  codice: string;
  descrizione: string;
}

export interface TherapyRow {
  id: string;
  drugName: string;
  drugAic: string | null;
  activeIngredient: string | null;
  kind: 'chronic' | 'as_needed' | 'cycle';
  status: string;
  dose: string | null;
  doseUnit: string | null;
  frequency: string | null;
  timeOfDay: string | null;
  aifaNote: string | null;
  reserved: boolean;
  important: boolean;
  /** Carenza del farmaco secondo l'elenco AIFA, per le terapie non concluse (D202). */
  shortage?: DrugShortage | null;
  /** Scheda tecnica e foglio illustrativo sul sito dell'AIFA, per le terapie non concluse (D391). */
  documenti?: AifaDocumentLinks | null;
  /** Le altre variazioni AIFA, per le terapie non concluse (A7, D205). */
  aifaChanges?: AifaChange[];
  /** «Confezioni per ricetta» della scheda: le confezioni con cui la terapia entra in ricetta (D250). */
  packsPerPrescription?: number;
  /** «Come va in ricetta»: entrano in ricetta con la terapia (D273). */
  byActiveIngredient?: boolean;
  notSubstitutable?: boolean;
  notSubstitutableReason?: string | null;
  notSubstitutableCode?: string | null;
  /** Il tipo di terapia sulla riga della ricetta parte da qui (D283). */
  endOn?: string | null;
  suggestedS?: boolean;
  hospitalH?: boolean;
  notReimbursable?: boolean;
  suggestedByName?: string | null;
  suggestedByFacility?: string | null;
  suggestedOn?: string | null;
}

/** La scheda intera, come la restituisce il servizio. */
export interface TherapyFull extends TherapyRow {
  atc: string | null;
  drugClass: string | null;
  equivalenceGroup: string | null;
  dpc: boolean;
  route: string | null;
  unitsPerDay: string | null;
  startOn: string;
  endOn: string | null;
  packsPerPrescription: number;
  indicationEntryId: string | null;
  habitualExemptionCode: string | null;
  suggestedByName: string | null;
  suggestedByFacility: string | null;
  suggestedOn: string | null;
  patientInstructions: string | null;
  notReimbursable: boolean;
  byActiveIngredient: boolean;
  notSubstitutable: boolean;
  notSubstitutableReason: string | null;
  notSubstitutableCode: string | null;
  multiPrescription: boolean;
  suggestedS: boolean;
  hospitalH: boolean;
  suspendedReason: string | null;
  /** Note del medico (D376): null a chi non legge il diario. */
  doctorNotes?: string | null;
  /** «Promemoria il» e quando è stato segnato come fatto (D376). */
  reminderOn?: string | null;
  reminderDoneAt?: string | null;
  /** Fin quando bastano le confezioni prescritte, dal contatore R11 (D376); null se non si sa. */
  confezioni?: {
    ultimaIl: string;
    confezioni: number;
    finoAl: string;
    altroProgramma: boolean;
  } | null;
  /** Gli allegati della voce della terapia (D376, D389). */
  allegati?: number;
}

export const posology = (t: TherapyRow) =>
  [t.dose && `${t.dose} ${t.doseUnit ?? ''}`.trim(), t.frequency, t.timeOfDay]
    .filter(Boolean)
    .join(', ');

/**
 * Testata della cartella: chi è il paziente, allergie ed esenzioni sempre in vista. Ogni pagina
 * di un paziente la mostra, e aprendola il paziente entra tra le cartelle aperte (D68). Dentro la
 * cartella (D244) la passa alla fascia fissa in alto, che resta mentre si cambia pagina.
 */
export function PatientBanner({
  patient,
  summary,
}: {
  patient: Patient;
  summary?: Summary | null;
}) {
  const { open } = useOpenRecords();
  const location = useLocation();
  const publish = useBandPublisher();
  useEffect(() => {
    open({
      id: patient.id,
      lastName: patient.lastName,
      firstName: patient.firstName,
      birthDate: patient.birthDate,
      lastPath: location.pathname + location.search,
    });
    // Solo all'apertura del paziente: i cambi di pagina li segue la barra delle cartelle.
  }, [patient.id]);
  useEffect(() => {
    publish?.({ patient, summary });
  }, [publish, patient, summary]);
  return publish ? null : <PatientFacts patient={patient} summary={summary} />;
}

function Forbidden({ error, what }: { error: ApiError | null; what: string }) {
  if (error?.status === 403) return <p className="tenue">{what}: non visibile con il tuo ruolo.</p>;
  return <ErrorMessage error={error} />;
}

export function RecordPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { isDoctor } = useSession();
  const record = useApi<{
    paziente: Patient & Partial<Registry>;
    riepilogo: Summary | null;
    puoEsportare?: boolean;
  }>(`/api/pazienti/${id}`);
  const therapies = useApi<{ terapie: TherapyFull[] }>(`/api/pazienti/${id}/terapie`);
  const services = useApi<{ prestazioni: PrescribedService[] }>(
    `/api/pazienti/${id}/prestazioni-prescritte`,
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [repeatError, setRepeatError] = useState<ApiError | null>(null);
  const [repeatDone, setRepeatDone] = useState<string | null>(null);
  // «Rinnova» una ricetta già fatta (D278): solo il medico; la segreteria ha «Ripeti».
  const [renewing, setRenewing] = useState<string | null>(null);
  const [renewNotice, setRenewNotice] = useState<string | null>(null);
  const [renewError, setRenewError] = useState<ApiError | null>(null);

  if (record.loading && !record.data) return <Loading what="dati della cartella" />;
  if (!record.data) return <ErrorMessage error={record.error} />;
  const { paziente: p, riepilogo } = record.data;
  const active = (therapies.data?.terapie ?? []).filter((t) => t.status === 'active');
  const suspended = (therapies.data?.terapie ?? []).filter((t) => t.status === 'suspended');

  async function repeat() {
    setRepeatError(null);
    try {
      const r = await api<{ ricette: unknown[] }>(`/api/pazienti/${id}/ricette/ripeti`, {
        method: 'POST',
        body: { terapie: [...selected] },
      });
      setSelected(new Set());
      setRepeatDone(
        isDoctor
          ? `${r.ricette.length === 1 ? 'Preparata 1 ricetta' : `Preparate ${r.ricette.length} ricette`} in bozza.`
          : r.ricette.length === 1
            ? 'Preparata 1 ricetta: è nella coda «da firmare» del medico.'
            : `Preparate ${r.ricette.length} ricette: sono nella coda «da firmare» del medico.`,
      );
    } catch (e) {
      setRepeatError(asApiError(e));
    }
  }

  async function renew(prescriptionId: string) {
    setRenewNotice(null);
    setRenewError(null);
    setRenewing(prescriptionId);
    try {
      const { ricette } = await api<{ ricette: PastPrescription[] }>(`/api/pazienti/${id}/ricette`);
      const past = ricette.find((r) => r.id === prescriptionId);
      if (!past) {
        setRenewNotice('La ricetta non c’è più fra quelle del paziente.');
      } else if (past.kind === 'devices') {
        setRenewNotice(
          'I presidi si rinnovano dalla pagina Presidi, con «Rinnova» su ogni presidio.',
        );
      } else if (past.status === 'draft' || past.status === 'to_sign') {
        setRenewNotice('È una ricetta ancora in corso: si apre dalla pagina Ricette.');
      } else {
        const done = await renewIntoCurrentPrescription(
          id!,
          past,
          new Set(active.map((t) => t.id)),
        );
        if (!done)
          setRenewNotice(
            'La ricetta in corso del paziente non è finita: firmala, o toglila con «Nuova ricetta da capo», poi rinnova.',
          );
        else
          void navigate(`/pazienti/${id}/${done.mode === 'farmaci' ? 'ricetta' : 'specialistica'}`);
      }
    } catch (e) {
      setRenewError(asApiError(e));
    } finally {
      setRenewing(null);
    }
  }

  return (
    <>
      {/* Il nome sta nella fascia fissa della cartella (D244): qui il titolo è la voce del menu. */}
      <PageHeader
        title="Riepilogo"
        trail={
          <>
            <Link to="/pazienti">Pazienti</Link> <span aria-hidden="true">/</span>{' '}
            <span>
              {p.firstName} {p.lastName}
            </span>
          </>
        }
      />
      <PatientBanner patient={p} summary={riepilogo} />
      <PatientNoteSection patientId={id!} />

      <div className="griglia-cartella">
        {riepilogo ? (
          <section className="riquadro" aria-labelledby="titolo-problemi">
            <h2 id="titolo-problemi">Problemi attivi</h2>
            <p className="collegamento-solo">
              <Link to={`/pazienti/${id}/voci?tipo=problema`}>Problemi e diagnosi</Link>
            </p>
            {riepilogo.problemiAttivi.length === 0 ? (
              <p className="tenue">Nessun problema attivo.</p>
            ) : (
              <ul className="elenco-semplice">
                {riepilogo.problemiAttivi.map((x) => (
                  <li key={`${x.descrizione}-${x.codice}`}>
                    {x.descrizione}
                    {x.codice && <span className="codice tenue"> {x.codice}</span>}
                    {x.stato !== 'attivo' && (
                      <span className="tenue"> · {x.statoNome.toLowerCase()}</span>
                    )}
                    {x.dal && <span className="tenue"> · dal {date(x.dal)}</span>}
                  </li>
                ))}
              </ul>
            )}
            <h3>Scadenze</h3>
            {riepilogo.pianiTerapeutici.length === 0 ? (
              <p className="tenue">Nessun piano terapeutico.</p>
            ) : (
              <ul className="elenco-semplice">
                {riepilogo.pianiTerapeutici.map((x) => (
                  <li key={`${x.farmaco}-${x.scadenza}`}>
                    Piano terapeutico {x.farmaco}: scade il {date(x.scadenza)}
                  </li>
                ))}
              </ul>
            )}
            <h3>Parametri</h3>
            <p className="collegamento-solo">
              <Link to={`/pazienti/${id}/parametri`}>Andamento dei parametri</Link>
            </p>
            {riepilogo.parametri.length === 0 ? (
              <p className="tenue">Nessun parametro negli ultimi 12 mesi.</p>
            ) : (
              <dl className="parametri">
                {riepilogo.parametri.map((x) => (
                  <div key={x.parametro}>
                    <dt>{x.parametro}</dt>
                    <dd>
                      {x.valore} {x.unita}
                      <span className="parametro-data">{date(x.data)}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        ) : (
          <section className="riquadro">
            <h2>Riepilogo clinico</h2>
            <p className="tenue">Non visibile con il tuo ruolo.</p>
          </section>
        )}

        <section className="riquadro" aria-labelledby="titolo-terapia">
          {/* La legenda piccola, a destra del titolo (D246). */}
          <div className="riquadro-testa">
            <h2 id="titolo-terapia">
              <Icon name="terapia" /> Terapia in corso
            </h2>
            <ColourLegend />
          </div>
          <div className="azioni">
            {isDoctor && (
              <Link className="pulsante" to={`/pazienti/${id}/terapie/nuova`}>
                <Icon name="aggiungi" /> <span>Nuova terapia</span>
              </Link>
            )}
            <Link className="pulsante pulsante-piatto" to={`/pazienti/${id}/schema-orario`}>
              <Icon name="stampa" /> <span>Schema orario</span>
            </Link>
          </div>
          {therapies.loading && !therapies.data && <Loading what="terapie" />}
          <Forbidden error={therapies.error} what="Terapie" />
          {therapies.data && active.length === 0 && (
            <p className="tenue">Nessuna terapia in corso.</p>
          )}
          {active.length > 0 && (
            <fieldset className="terapie">
              <legend className="visivamente-nascosto">Terapie da ripetere</legend>
              <ul>
                {active.map((t) => (
                  <li
                    key={t.id}
                    className={`terapia-riga ${drugRowClass({ tipo: t.kind, stato: t.status })}`}
                  >
                    {t.kind === 'chronic' ? (
                      // L'etichetta intorno alla casella porta il bersaglio a 44 px.
                      <label className="bersaglio-casella">
                        <input
                          type="checkbox"
                          checked={selected.has(t.id)}
                          onChange={(e) => {
                            const next = new Set(selected);
                            if (e.target.checked) next.add(t.id);
                            else next.delete(t.id);
                            setSelected(next);
                          }}
                          aria-label={`Seleziona ${t.drugName} da ripetere`}
                        />
                      </label>
                    ) : (
                      <span className="segnaposto-casella" aria-hidden="true" />
                    )}
                    <div className="terapia-testo">
                      <Link to={`/pazienti/${id}/terapie/${t.id}`} className="terapia-nome">
                        {t.drugName}
                      </Link>
                      <span className="tenue">{posology(t)}</span>
                      <span>
                        {/* Il tipo lo dicono sfondo e tratto della barra, con la legenda (D248). */}
                        <span className="visivamente-nascosto">{THERAPY_KIND[t.kind]}</span>
                        <OriginTag origin={originOf(t)} />
                        {t.aifaNote && <span className="etichetta">Nota {t.aifaNote}</span>}
                        {t.reserved && <span className="etichetta">Riservata</span>}
                        {/* Farmaco scritto senza codice AIC: si conferma dalla scheda (D387). */}
                        {!t.drugAic && <span className="etichetta">Senza AIC</span>}
                      </span>
                      {t.shortage && <ShortageNote shortage={t.shortage} />}
                      {(t.aifaChanges ?? []).map((c) => (
                        <AifaChangeNote key={`${c.kind}-${c.text}`} change={c} />
                      ))}
                    </div>
                    {/* Il nome apre scheda e storico: niente pulsante che lo ripeta (D246). */}
                  </li>
                ))}
              </ul>
              <div className="azioni">
                <button
                  type="button"
                  className="pulsante pulsante-primario"
                  disabled={selected.size === 0}
                  onClick={() => void repeat()}
                >
                  <Icon name="ripeti" />
                  <span>
                    Ripeti{' '}
                    {selected.size === 0
                      ? 'le terapie scelte'
                      : selected.size === 1
                        ? '1 terapia'
                        : `${selected.size} terapie`}
                  </span>
                </button>
                {isDoctor && (
                  <button
                    type="button"
                    className="pulsante"
                    onClick={() => void navigate('/ricette')}
                  >
                    <Icon name="firma" /> <span>Vai alle ricette da firmare</span>
                  </button>
                )}
              </div>
              <p className="aiuto">
                Si ripetono solo le terapie croniche; il limite di confezioni lo decidono le regole.
              </p>
            </fieldset>
          )}
          <ErrorMessage error={repeatError} />
          {repeatDone && <Notice kind="fatto">{repeatDone}</Notice>}

          {suspended.length > 0 && (
            <>
              <h3>Terapie sospese</h3>
              <ul className="elenco-semplice">
                {suspended.map((t) => (
                  <li key={t.id}>
                    <Link to={`/pazienti/${id}/terapie/${t.id}`}>{t.drugName}</Link>
                    <span className="tenue">
                      {' '}
                      · sospesa{t.suspendedReason ? `: ${t.suspendedReason}` : ''}
                    </span>
                    {t.shortage && <ShortageNote shortage={t.shortage} />}
                    {(t.aifaChanges ?? []).map((c) => (
                      <AifaChangeNote key={`${c.kind}-${c.text}`} change={c} />
                    ))}
                  </li>
                ))}
              </ul>
            </>
          )}

          <p className="collegamento-solo">
            <Link to={`/pazienti/${id}/farmaci`}>
              Tutti i farmaci prescritti, con il loro storico
            </Link>
          </p>
        </section>

        <ServicesSection patientId={id!} services={services} />
      </div>

      <RegistrySection patient={p} onSaved={record.reload} />

      <ChronologySection
        patientId={id!}
        initialProblem={new URLSearchParams(location.search).get('problema')}
        notices={
          <>
            <ErrorMessage error={renewError} />
            {renewNotice && <Notice kind="avviso">{renewNotice}</Notice>}
          </>
        }
        action={(v) =>
          isDoctor &&
          v.tipo === 'prescription' && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              disabled={renewing !== null}
              onClick={() => void renew(v.id)}
            >
              <Icon name="ripeti" /> <span>Rinnova</span>
              <span className="visivamente-nascosto">
                {' '}
                la ricetta del {date(v.data)}: {v.titolo}
              </span>
            </button>
          )
        }
      />

      {/* La cartella stampata del paziente (D388): solo il titolare, come l'esportazione. */}
      {record.data.puoEsportare && (
        <section className="riquadro" aria-labelledby="titolo-cartella-stampata">
          <h2 id="titolo-cartella-stampata">
            <Icon name="stampa" /> Cartella stampata
          </h2>
          <p>
            Tutta la cartella del paziente in un documento, da leggere o da portare in un altro
            programma. L’importazione delle cartelle stampate la rilegge.
          </p>
          <PrintedRecordLinks
            href={(formato) => `/api/pazienti/${id}/cartella-stampata?formato=${formato}`}
          />
        </section>
      )}
    </>
  );
}
