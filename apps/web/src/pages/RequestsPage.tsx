import { PATIENT_REQUEST_KIND_LABEL, PATIENT_REQUEST_STATUS_LABEL } from '@mmg/domain/agenda';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader, ResultNotice } from '../components/common';
import { Icon } from '../components/Icon';
import { PatientPicker, type PickedPatient } from '../components/PatientPicker';
import type { PrescribedDrug, PrescribedService } from '../components/Prescribed';
import {
  AnalysisButtons,
  ReviewChoiceButtons,
  reviewText,
  toAnalyze,
  type ReviewChoice,
  type ReviewOutcome,
  type ReviewState,
} from '../components/ReviewChoice';
import { ReporterPhrases } from '../components/ReporterPhrases';
import { api, apiFile, asApiError, ApiError } from '../lib/api';
import { ageText, dateTime, fileSize, plural, time } from '../lib/format';
import { handOffReport } from '../lib/report-handoff';
import { readReportFile } from '../lib/report-reading';
import { setNotifications, useNotificationState } from '../lib/request-notifications';
import { useOptionalSession } from '../lib/session';
import { useApi } from '../lib/useApi';
import type { BookingHandoff } from './AgendaPage';
import {
  renewServicesIntoCurrentPrescription,
  ServiceRenewalNotice,
  type ServiceRenewalOutcome,
} from './PrescriptionEditor';

type Kind = keyof typeof PATIENT_REQUEST_KIND_LABEL;
type Status = keyof typeof PATIENT_REQUEST_STATUS_LABEL;
type Tab = 'da_trattare' | 'per_medico' | 'attesa' | 'trattate' | 'non_accolte' | 'tutte';
type Counts = Record<'da_trattare' | 'per_medico' | 'attesa', number>;

interface Message {
  id?: string;
  da: 'paziente' | 'studio';
  autore: string | null;
  testo: string;
  il: string;
}

/**
 * Le ricette preparate con il pulsante dell'IA (D462), e le visite e gli esami già prescritti
 * scelti per l'impegnativa (D464): dalla segreteria per il medico, o messi dal medico in ricetta.
 */
interface Prepared {
  il: string;
  da: string;
  ricette: string[];
  farmaci: string[];
  prestazioni?: { codice: string; descrizione: string }[];
  esito?: 'scelte' | 'in_ricetta';
}

interface PatientRequest {
  id: string;
  paziente: PickedPatient & {
    codiceFiscale: string | null;
    cellulare: string | null;
    email: string | null;
  };
  tipo: Kind;
  testo: string | null;
  stato: Status;
  esito: string | null;
  registrataIl: string;
  registrataDa: string | null;
  scrittaDa: string | null;
  gestitaDa: string | null;
  gestitaIl: string | null;
  presaInCaricoDa: string | null;
  presaInCaricoIl: string | null;
  scadenza: string | null;
  messaggi: Message[];
  preparate: Prepared[];
  perIlMedico: string | null;
  appuntamento: { id: string; inizio: string; stato: string } | null;
  origine: 'studio' | 'app';
  /**
   * Da Ready! (D451): gli allegati restano lì; la risposta al paziente. Chi li ha visti fra i
   * medici, e quando (D471).
   */
  allegatiApp?: {
    id: string;
    nome: string;
    tipo: string;
    byte: number;
    voceId?: string;
    vistoDa?: string;
    vistoIl?: string;
    /** La scelta sul documento e il medico che ha tolto il segno (D472). */
    scelta?: { strada: ReviewChoice; da: string; il: string };
    analisi?: { esito: ReviewOutcome; da: string; il: string };
    /** Il documento sulla voce di un farmaco, di una visita o di un esame (D376, D472). */
    allegatoId?: string;
    voce?: string;
    /** La lettura del referto preparata da questo documento (D371, D472). */
    letturaId?: string;
  }[];
  rispostaApp?: { inviataIl: string | null; errore: string | null };
}

interface AppState {
  letteIl: string | null;
  errore: string | null;
  nonAbbinate: number;
}

interface RequestList {
  scheda: Tab;
  conteggi: Counts;
  medici: string[];
  richieste: PatientRequest[];
  app: AppState | null;
}

/** Le schede di Ready! (D461), con i numeri di quelle da lavorare. */
const TABS: { key: Tab; label: string; counted?: keyof Counts }[] = [
  { key: 'da_trattare', label: 'Da trattare', counted: 'da_trattare' },
  { key: 'per_medico', label: 'Per il medico', counted: 'per_medico' },
  { key: 'attesa', label: 'In attesa del paziente', counted: 'attesa' },
  { key: 'trattate', label: 'Trattate' },
  { key: 'non_accolte', label: 'Non accolte' },
  { key: 'tutte', label: 'Tutte' },
];

const EMPTY: Record<Tab, string> = {
  da_trattare: 'Nessuna richiesta da trattare.',
  per_medico: 'Nessuna richiesta per il medico.',
  attesa: 'Nessuna richiesta in attesa del paziente.',
  trattate: 'Nessuna richiesta trattata.',
  non_accolte: 'Nessuna richiesta non accolta.',
  tutte: 'Nessuna richiesta.',
};

/** I filtri di Ready!, scritti nell'indirizzo della pagina. */
const FILTERS = [
  'paziente',
  'pazienteId',
  'testo',
  'dal',
  'al',
  'tipo',
  'scadenza',
  'allegati',
  'davedere',
  'dascegliere',
];

type AppAttachment = NonNullable<PatientRequest['allegatiApp']>[number];
/** Gli allegati dall'app senza la scelta (D472): la richiesta non si chiude. */
const unchosen = (r: PatientRequest) => (r.allegatiApp ?? []).filter((a) => !a.scelta);
/** Quelli lasciati da analizzare dal medico, che nessun medico ha analizzato (D472). */
const toAnalyzeApp = (r: PatientRequest) =>
  (r.allegatiApp ?? []).filter((a) => a.scelta?.strada === 'medico' && !a.analisi);
/** La scelta sul documento dall'app, come quella dei documenti in cartella (D472). */
const appReview = (a: AppAttachment): ReviewState | null =>
  a.scelta
    ? {
        strada: a.scelta.strada,
        da: a.scelta.da,
        il: a.scelta.il,
        chiuso: a.analisi ? { esito: a.analisi.esito, da: a.analisi.da, il: a.analisi.il } : null,
      }
    : null;
/** Dove sono in cartella i dati del documento (D472); null se non ci sono ancora. */
function recordText(a: AppAttachment): string | null {
  if (a.allegatoId) return `sulla voce «${a.voce ?? ''}»`;
  if (a.letturaId) return 'lettura del referto preparata per il medico';
  if (a.voceId) return 'nella cartella, fra i referti';
  return null;
}
const WORKING: Status[] = ['open', 'for_doctor', 'waiting_patient'];
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** «il Dott. Bianchi» → «al Dott. Bianchi»; «la Dott.ssa Marchi» → «alla Dott.ssa Marchi». */
const toDoctor = (phrase: string | null) =>
  (phrase ?? 'il medico').replace(/^il /, 'al ').replace(/^la /, 'alla ');

/** «lunedì 9 novembre alle 09:12», con l'anno se non è quello di adesso, come Ready!. */
function arrival(iso: string, now = new Date()): string {
  const year = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', year: 'numeric' });
  const day = new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(year.format(new Date(iso)) !== year.format(now) ? { year: 'numeric' as const } : {}),
  }).format(new Date(iso));
  return `${day} alle ${time(iso)}`;
}

/** Ore o giorni, per la scadenza: «47 ore», «3 giorni», «un’ora». */
function span(ms: number): string {
  if (ms >= 3 * DAY_MS) return plural(Math.floor(ms / DAY_MS), 'giorno', 'giorni');
  const hours = Math.floor(ms / HOUR_MS);
  return hours >= 2 ? `${hours} ore` : hours === 1 ? 'un’ora' : 'meno di un’ora';
}

/** Quanto manca alla scadenza data da Ready!, con la barra (D461): solo per quelle da lavorare. */
function deadline(r: PatientRequest, now: number) {
  if (!r.scadenza || !WORKING.includes(r.stato)) return null;
  const due = Date.parse(r.scadenza);
  const left = due - now;
  const share = Math.min(1, Math.max(0, left / Math.max(1, due - Date.parse(r.registrataIl))));
  if (left <= 0) return { level: 'scaduta', text: `Scaduta da ${span(-left)}`, share: 0 };
  const rest = left >= 2 * HOUR_MS ? `restano ${span(left)}` : `resta ${span(left)}`;
  if (left < DAY_MS) return { level: 'in-scadenza', text: `In scadenza: ${rest}`, share };
  return { level: 'in-tempo', text: rest.charAt(0).toUpperCase() + rest.slice(1), share };
}

function Deadline({ r }: { r: PatientRequest }) {
  const due = deadline(r, Date.now());
  if (!due) return null;
  return (
    <div className={`scadenza scadenza-${due.level}`}>
      <span className="scadenza-barra" aria-hidden="true">
        <span style={{ width: `${Math.round(due.share * 100)}%` }} />
      </span>
      <span className="scadenza-testo">
        <Icon name={due.level === 'in-tempo' ? 'storico' : 'avviso'} /> {due.text}
      </span>
    </div>
  );
}

/** Il paziente ha risposto alla domanda dello studio: la richiesta è tornata da trattare. */
const answered = (r: PatientRequest) => r.stato === 'open' && r.messaggi.at(-1)?.da === 'paziente';

/** Registra una richiesta arrivata allo studio: al telefono, di persona, per posta (D440). */
function NewRequest({
  onAdded,
  onCancel,
}: {
  onAdded: (id: string, text: string) => void;
  onCancel: () => void;
}) {
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [kind, setKind] = useState<Kind>('therapy_repeat');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!patient) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ id: string }>('/api/richieste', {
        method: 'POST',
        body: { pazienteId: patient.id, tipo: kind, testo: text.trim() },
      });
      onAdded(r.id, `Richiesta di ${patient.cognome} ${patient.nome} registrata.`);
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="titolo-nuova-richiesta" className="riquadro">
      <h2 id="titolo-nuova-richiesta">
        <Icon name="aggiungi" /> Registra una richiesta
      </h2>
      <p className="aiuto">
        Le richieste arrivate al telefono, allo sportello o per posta: si trattano come quelle di
        Ready!
      </p>
      <form className="modulo" onSubmit={(e) => void submit(e)}>
        <PatientPicker id="richiesta-paziente" value={patient} onChange={setPatient} />
        <div className="campo">
          <label htmlFor="richiesta-tipo">Che cosa chiede</label>
          <select
            id="richiesta-tipo"
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind)}
          >
            {(Object.keys(PATIENT_REQUEST_KIND_LABEL) as Kind[]).map((k) => (
              <option key={k} value={k}>
                {PATIENT_REQUEST_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="richiesta-testo">Richiesta, con le parole del paziente</label>
          <textarea
            id="richiesta-testo"
            rows={3}
            required
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className="azioni">
          <button
            type="submit"
            className="pulsante pulsante-primario"
            disabled={busy || !patient || !text.trim()}
          >
            <Icon name="fatto" /> <span>Registra la richiesta</span>
          </button>
          <button type="button" className="pulsante" onClick={onCancel}>
            <Icon name="annulla" /> <span>Torna indietro</span>
          </button>
        </div>
        <ErrorMessage error={error} focus />
      </form>
    </section>
  );
}

/** I filtri di Ready! (D461): paziente, testo, dal, al, tipo, in scadenza, con allegati. */
function Filters({
  params,
  onApply,
}: {
  params: URLSearchParams;
  onApply: (f: Record<string, string | null>) => void;
}) {
  const [f, setF] = useState(() => ({
    paziente: params.get('paziente') ?? '',
    testo: params.get('testo') ?? '',
    dal: params.get('dal') ?? '',
    al: params.get('al') ?? '',
    tipo: params.get('tipo') ?? '',
    scadenza: params.get('scadenza') === '1',
    allegati: params.get('allegati') === '1',
    davedere: params.get('davedere') === '1',
    dascegliere: params.get('dascegliere') === '1',
  }));
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const clear = Object.fromEntries(FILTERS.map((k) => [k, null]));

  return (
    <form
      className="filtri-richieste"
      aria-label="Filtri delle richieste"
      onSubmit={(e) => {
        e.preventDefault();
        onApply({
          paziente: f.paziente.trim() || null,
          testo: f.testo.trim() || null,
          dal: f.dal || null,
          al: f.al || null,
          tipo: f.tipo || null,
          scadenza: f.scadenza ? '1' : null,
          allegati: f.allegati ? '1' : null,
          davedere: f.davedere ? '1' : null,
          dascegliere: f.dascegliere ? '1' : null,
        });
      }}
    >
      <div className="campo">
        <label htmlFor="filtro-paziente">Paziente</label>
        <input
          id="filtro-paziente"
          type="search"
          data-guida="richieste-cerca"
          maxLength={100}
          value={f.paziente}
          onChange={(e) => set({ paziente: e.target.value })}
        />
      </div>
      <div className="campo">
        <label htmlFor="filtro-testo">Testo</label>
        <input
          id="filtro-testo"
          type="search"
          maxLength={200}
          value={f.testo}
          onChange={(e) => set({ testo: e.target.value })}
        />
      </div>
      <div className="campo">
        <label htmlFor="filtro-dal">Dal</label>
        <input
          id="filtro-dal"
          type="date"
          value={f.dal}
          onChange={(e) => set({ dal: e.target.value })}
        />
      </div>
      <div className="campo">
        <label htmlFor="filtro-al">Al</label>
        <input
          id="filtro-al"
          type="date"
          value={f.al}
          onChange={(e) => set({ al: e.target.value })}
        />
      </div>
      <div className="campo">
        <label htmlFor="filtro-tipo">Tipo</label>
        <select id="filtro-tipo" value={f.tipo} onChange={(e) => set({ tipo: e.target.value })}>
          <option value="">Tutti</option>
          {(Object.keys(PATIENT_REQUEST_KIND_LABEL) as Kind[]).map((k) => (
            <option key={k} value={k}>
              {PATIENT_REQUEST_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </div>
      <div className="casella">
        <input
          id="filtro-scadenza"
          type="checkbox"
          checked={f.scadenza}
          onChange={(e) => set({ scadenza: e.target.checked })}
        />
        <label htmlFor="filtro-scadenza">In scadenza</label>
      </div>
      <div className="casella">
        <input
          id="filtro-allegati"
          type="checkbox"
          checked={f.allegati}
          onChange={(e) => set({ allegati: e.target.checked })}
        />
        <label htmlFor="filtro-allegati">Con allegati</label>
      </div>
      <div className="casella">
        <input
          id="filtro-davedere"
          type="checkbox"
          checked={f.davedere}
          onChange={(e) => set({ davedere: e.target.checked })}
        />
        <label htmlFor="filtro-davedere">Allegati da analizzare dal medico</label>
      </div>
      <div className="casella">
        <input
          id="filtro-dascegliere"
          type="checkbox"
          checked={f.dascegliere}
          onChange={(e) => set({ dascegliere: e.target.checked })}
        />
        <label htmlFor="filtro-dascegliere">Allegati senza la scelta</label>
      </div>
      <div className="azioni">
        <button type="submit" className="pulsante pulsante-primario">
          <Icon name="cerca" /> <span>Cerca</span>
        </button>
        <button type="button" className="pulsante" onClick={() => onApply(clear)}>
          <Icon name="annulla" /> <span>Azzera</span>
        </button>
      </div>
    </form>
  );
}

/** Una richiesta nell'elenco, come la scheda di Ready! (D461). */
function RequestCard({
  r,
  selected,
  onOpen,
}: {
  r: PatientRequest;
  selected: boolean;
  onOpen: () => void;
}) {
  const working = WORKING.includes(r.stato);
  return (
    <li className={selected ? 'richiesta-scheda scelta' : 'richiesta-scheda'}>
      <div className="richiesta-testa">
        <span className="etichetta etichetta-tipo">{PATIENT_REQUEST_KIND_LABEL[r.tipo]}</span>
        <button type="button" className="richiesta-apri" aria-pressed={selected} onClick={onOpen}>
          {r.paziente.cognome} {r.paziente.nome}
        </button>
        <span className="tenue">{ageText(r.paziente.dataNascita)}</span>
        <span className={working ? 'etichetta etichetta-evidenza' : 'etichetta'}>
          {PATIENT_REQUEST_STATUS_LABEL[r.stato]}
        </span>
      </div>
      {r.scrittaDa && <p className="tenue">Scritta da {r.scrittaDa}</p>}
      {r.testo && <p className="richiesta-anteprima">{r.testo}</p>}
      {!working && r.esito && (
        <p className="richiesta-anteprima">
          <strong>Risposta:</strong> {r.esito}
        </p>
      )}
      <Deadline r={r} />
      <p className="richiesta-segni">
        <span className="tenue">Arrivata {arrival(r.registrataIl)}</span>
        {r.stato === 'for_doctor' && <span className="etichetta">per {r.perIlMedico}</span>}
        {answered(r) && (
          <span className="etichetta etichetta-evidenza">
            <Icon name="info" size={16} /> Il paziente ha risposto
          </span>
        )}
        {working && r.presaInCaricoDa && (
          <span className="etichetta">Presa in carico da {r.presaInCaricoDa}</span>
        )}
        {!!r.allegatiApp?.length && (
          <span className="etichetta">{plural(r.allegatiApp.length, 'allegato', 'allegati')}</span>
        )}
        {unchosen(r).length > 0 && (
          <span className="etichetta etichetta-avviso">
            <Icon name="avviso" size={16} /> Allegati senza la scelta
          </span>
        )}
        {toAnalyzeApp(r).length > 0 && (
          <span className="etichetta etichetta-avviso">
            <Icon name="avviso" size={16} /> Da analizzare dal medico
          </span>
        )}
        {working && r.preparate.length > 0 && (
          <span className="etichetta">
            <Icon name="ia" size={16} />{' '}
            {r.preparate.some((x) => !x.prestazioni) ? 'Ricette preparate' : 'Impegnative con l’IA'}
          </span>
        )}
        {r.origine === 'studio' && <span className="etichetta">Nello studio</span>}
      </p>
    </li>
  );
}

/** Una visita o un esame già prescritti, nella proposta per l'impegnativa (D464). */
interface ProposedService {
  chiave: string;
  codice: string | null;
  descrizione: string;
  ultimaIl: string | null;
  parole: string[];
  ultimaVolta: boolean;
  sceltaDa: string | null;
  motivo: string | null;
  proposta: boolean;
}

interface Proposal {
  tipo: 'ricetta' | 'impegnativa' | 'altro';
  terapie: {
    id: string;
    farmaco: string;
    principioAttivo: string | null;
    posologia: string | null;
    ripetibile: boolean;
    motivo: string | null;
    parole: string[];
    proposta: boolean;
  }[];
  prestazioni: ProposedService[];
  solite: boolean;
  allegati: { id: string; nome: string; tipo: string; leggibile: boolean }[];
  preparate: Prepared[];
  /** Per l'impegnativa: il giorno dell'ultima volta, se il paziente chiede «gli stessi esami». */
  ultimaVolta?: string | null;
  /** Per l'impegnativa: chi preme è il medico, che mette le voci nella ricetta. */
  medico?: boolean;
  deceduto?: boolean;
}

/** «2026-09-01» → «01/09/2026». */
const dayText = (iso: string) => iso.split('-').reverse().join('/');

/** Perché una voce è proposta: le parole del testo, l'ultima volta, la scelta della segreteria. */
function serviceReason(x: ProposedService): string {
  if (x.sceltaDa) return `Scelta da ${x.sceltaDa}`;
  if (x.parole.length) return `Proposta: nel testo «${x.parole.join('», «')}»`;
  return 'Proposta: prescritta l’ultima volta';
}

/**
 * Il pulsante dell'IA (D462): chi lavora la richiesta lo preme se vuole. Per una ricetta propone
 * le terapie in corso nominate dal paziente e, confermate, prepara le ricette per il medico, che
 * le convalida con la firma; per un'impegnativa le visite e gli esami già prescritti che il
 * paziente nomina (D464): la segreteria li sceglie per il medico, il medico li mette nella ricetta
 * specialistica in corso, come «Prescrivi di nuovo» (D375), e la firma. Un allegato in PDF o in
 * immagine va alla lettura del referto (D370).
 */
function AssistPanel({
  r,
  onChanged,
  onClose,
}: {
  r: PatientRequest;
  onChanged: (text: string) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [p, setP] = useState<Proposal | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [services, setServices] = useState<string[]>([]);
  const [renewal, setRenewal] = useState<ServiceRenewalOutcome | null>(null);
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    let alive = true;
    api<Proposal>(`/api/richieste/${r.id}/ia`, { method: 'POST' })
      .then((x) => {
        if (!alive) return;
        setP(x);
        setChosen(x.terapie.filter((t) => t.proposta).map((t) => t.id));
        setServices(x.prestazioni.filter((t) => t.proposta).map((t) => t.codice!));
      })
      .catch((err: unknown) => {
        if (alive) setError(asApiError(err));
      });
    return () => {
      alive = false;
    };
  }, [r.id]);

  async function prepare(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const x = await api<{ ricette: string[] }>(`/api/richieste/${r.id}/ia/ricette`, {
        method: 'POST',
        body: { terapie: chosen, ...(again ? { ancora: true } : {}) },
      });
      onChanged(
        `Richiesta di ${r.paziente.cognome} ${r.paziente.nome}: ${plural(x.ricette.length, 'ricetta preparata', 'ricette preparate')} per il medico, che le convalida con la firma. La richiesta è passata ${toDoctor(r.perIlMedico)}.`,
      );
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Le voci scelte (D464). Il medico le mette nella ricetta specialistica in corso, divise con le
   * regole sulle ricette che servono (D375), e la apre; la segreteria le passa al medico.
   */
  async function chooseServices(e: FormEvent) {
    e.preventDefault();
    if (!p) return;
    setBusy(true);
    setError(null);
    setRenewal(null);
    const picked = p.prestazioni
      .filter((x) => x.codice && services.includes(x.codice))
      .map((x) => ({ codice: x.codice!, descrizione: x.descrizione }));
    const record = (codes: string[]) =>
      api(`/api/richieste/${r.id}/ia/impegnative`, {
        method: 'POST',
        body: { prestazioni: codes },
      });
    try {
      if (!p.medico) {
        await record(picked.map((x) => x.codice));
        onChanged(
          `Richiesta di ${r.paziente.cognome} ${r.paziente.nome}: ${plural(picked.length, 'visita o esame scelto', 'visite ed esami scelti')} per il medico, che li mette nella ricetta e la firma. La richiesta è passata ${toDoctor(r.perIlMedico)}.`,
        );
        return;
      }
      const done = await renewServicesIntoCurrentPrescription(r.paziente.id, picked);
      const missing = new Set(done.missing.map((x) => x.codice));
      const inPrescription = picked.filter((x) => !missing.has(x.codice));
      if (inPrescription.length) await record(inPrescription.map((x) => x.codice));
      if (done.added > 0 || done.queued > 0)
        void navigate(`/pazienti/${r.paziente.id}/specialistica`, {
          state: { diNuovo: done, richiesta: r.id },
        });
      else setRenewal(done);
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function readReport(a: { id: string; nome: string; tipo: string }) {
    setBusy(true);
    setError(null);
    setStep('Lettura dell’allegato…');
    try {
      const blob = await apiFile(`/api/richieste/${r.id}/allegati/${encodeURIComponent(a.id)}`);
      const file = new File([blob], a.nome, { type: blob.type || a.tipo });
      const reading = await readReportFile(file, setStep);
      handOffReport(r.paziente.id, { file, reading });
      void navigate(
        `/pazienti/${r.paziente.id}/esami?richiesta=${r.id}&allegato=${encodeURIComponent(a.id)}`,
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, err instanceof Error ? err.message : 'L’allegato non si legge.'),
      );
    } finally {
      setBusy(false);
      setStep(null);
    }
  }

  const readable = p?.allegati.filter((a) => a.leggibile) ?? [];
  const repeatable = p?.terapie.filter((t) => t.ripetibile) ?? [];
  const open = r.stato === 'open' || r.stato === 'for_doctor';

  return (
    <section className="pannello-ia" aria-labelledby={`titolo-ia-${r.id}`}>
      <h3 id={`titolo-ia-${r.id}`}>
        <Icon name="ia" /> Proposta dell’IA
      </h3>
      <p className="aiuto">
        L’IA propone, chi lavora la richiesta sceglie. Le ricette preparate vanno al medico, che le
        convalida con la firma; le visite e gli esami si scelgono solo fra quelli già prescritti; i
        valori di un referto entrano in cartella quando il medico li conferma.
      </p>
      {!p && !error && <Loading what="proposta" />}
      {p?.tipo === 'ricetta' && (
        <form aria-label="Ricette da preparare" onSubmit={(e) => void prepare(e)}>
          {p.terapie.length === 0 ? (
            <p>Il paziente non ha terapie in corso: la richiesta si tratta a mano.</p>
          ) : (
            <>
              <p>
                {p.solite
                  ? 'Il paziente chiede le solite terapie: sono proposte tutte quelle che si possono ripetere.'
                  : p.terapie.some((t) => t.proposta)
                    ? 'Proposte le terapie in corso che il paziente nomina: controlla e scegli.'
                    : 'Nel testo non c’è il nome di una terapia in corso: scegli tu quali ripetere.'}
              </p>
              <fieldset className="scelte-ia">
                <legend>Terapie in corso</legend>
                {p.terapie.map((t) => (
                  <div className="casella" key={t.id}>
                    <input
                      id={`ia-${r.id}-${t.id}`}
                      type="checkbox"
                      disabled={!t.ripetibile || !open}
                      checked={chosen.includes(t.id)}
                      onChange={(e) =>
                        setChosen((c) =>
                          e.target.checked ? [...c, t.id] : c.filter((x) => x !== t.id),
                        )
                      }
                    />
                    <label htmlFor={`ia-${r.id}-${t.id}`}>
                      {t.farmaco}
                      {t.posologia && <span className="tenue"> · {t.posologia}</span>}
                      {t.proposta && (
                        <span className="etichetta etichetta-evidenza">
                          <Icon name="ia" size={16} />{' '}
                          {t.parole.length
                            ? `Proposta: nel testo «${t.parole.join('», «')}»`
                            : 'Proposta: le solite terapie'}
                        </span>
                      )}
                      {t.motivo && <span className="tenue"> ({t.motivo})</span>}
                    </label>
                  </div>
                ))}
              </fieldset>
              {p.preparate.length > 0 && (
                <div className="casella">
                  <input
                    id={`ia-ancora-${r.id}`}
                    type="checkbox"
                    checked={again}
                    onChange={(e) => setAgain(e.target.checked)}
                  />
                  <label htmlFor={`ia-ancora-${r.id}`}>
                    Le ricette di questa richiesta sono già preparate: preparale di nuovo
                  </label>
                </div>
              )}
              {open ? (
                <div className="azioni">
                  <button
                    type="submit"
                    className="pulsante pulsante-primario"
                    disabled={busy || chosen.length === 0 || (p.preparate.length > 0 && !again)}
                  >
                    <Icon name="ricette" /> <span>Prepara le ricette per il medico</span>
                  </button>
                </div>
              ) : (
                <p className="tenue">
                  Le ricette si preparano quando la richiesta è da trattare o per il medico.
                </p>
              )}
              {repeatable.length === 0 && (
                <p className="tenue">
                  Nessuna di queste terapie si può ripetere da qui: le prescrive il medico.
                </p>
              )}
            </>
          )}
        </form>
      )}
      {p?.tipo === 'impegnativa' && (
        <form
          aria-label="Visite ed esami da prescrivere di nuovo"
          onSubmit={(e) => void chooseServices(e)}
        >
          {p.prestazioni.length === 0 ? (
            <p>
              Al paziente non sono state prescritte visite o esami: l’impegnativa la prescrive il
              medico, a mano.
            </p>
          ) : (
            <>
              <p>
                {p.solite && p.ultimaVolta
                  ? `Il paziente chiede le visite e gli esami dell’ultima volta: proposti quelli prescritti il ${dayText(p.ultimaVolta)}.`
                  : p.prestazioni.some((x) => x.proposta)
                    ? 'Proposte le visite e gli esami già prescritti che il paziente nomina: controlla e scegli.'
                    : 'Nel testo non c’è il nome di una visita o di un esame già prescritti: scegli tu quali prescrivere di nuovo.'}
              </p>
              <fieldset className="scelte-ia">
                <legend>Visite ed esami già prescritti</legend>
                {p.prestazioni.map((x) => (
                  <div className="casella" key={x.chiave}>
                    <input
                      id={`ia-${r.id}-${x.chiave}`}
                      type="checkbox"
                      disabled={!x.codice || !open || p.deceduto}
                      checked={!!x.codice && services.includes(x.codice)}
                      onChange={(e) =>
                        setServices((c) =>
                          e.target.checked ? [...c, x.codice!] : c.filter((y) => y !== x.codice),
                        )
                      }
                    />
                    <label htmlFor={`ia-${r.id}-${x.chiave}`}>
                      {x.codice && <span className="codice">{x.codice}</span>} {x.descrizione}
                      {x.ultimaIl && (
                        <span className="tenue"> · ultima il {dayText(x.ultimaIl)}</span>
                      )}
                      {x.proposta && (
                        <span className="etichetta etichetta-evidenza">
                          <Icon name="ia" size={16} /> {serviceReason(x)}
                        </span>
                      )}
                      {x.motivo && <span className="tenue"> ({x.motivo})</span>}
                    </label>
                  </div>
                ))}
              </fieldset>
              {p.deceduto ? (
                <p className="tenue">Il paziente risulta deceduto: la ricetta non si fa.</p>
              ) : open ? (
                <div className="azioni">
                  <button
                    type="submit"
                    className="pulsante pulsante-primario"
                    disabled={busy || services.length === 0}
                  >
                    <Icon name="specialistica" />{' '}
                    <span>
                      {p.medico ? 'Metti nella ricetta specialistica' : 'Passa le voci al medico'}
                    </span>
                  </button>
                </div>
              ) : (
                <p className="tenue">
                  Le impegnative si preparano quando la richiesta è da trattare o per il medico.
                </p>
              )}
              <p className="tenue">
                {p.medico
                  ? 'Le voci vanno nella ricetta in corso del paziente, dal catalogo in vigore oggi e divise con le regole sulle ricette che servono: le controlli e le firmi.'
                  : 'Le impegnative le prescrive il medico: le voci scelte gli arrivano con la richiesta, già spuntate.'}
              </p>
              {renewal && <ServiceRenewalNotice outcome={renewal} />}
            </>
          )}
        </form>
      )}
      {readable.length > 0 && (
        <div>
          <h4>Allegati da leggere come referto di laboratorio</h4>
          <ul className="elenco-semplice">
            {readable.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  className="pulsante"
                  disabled={busy}
                  onClick={() => void readReport(a)}
                >
                  <Icon name="esami" /> <span>Leggi il referto: {a.nome}</span>
                </button>
              </li>
            ))}
          </ul>
          {step && (
            <p className="tenue" role="status">
              {step}
            </p>
          )}
        </div>
      )}
      {p?.tipo === 'altro' && readable.length === 0 && (
        <p>Per questa richiesta l’IA non ha niente da preparare: si tratta a mano.</p>
      )}
      <ErrorMessage error={error} focus />
      <div className="azioni">
        <button type="button" className="pulsante" onClick={onClose}>
          <Icon name="annulla" /> <span>Chiudi la proposta</span>
        </button>
      </div>
    </section>
  );
}

/** La richiesta aperta, come il dettaglio di Ready!: paziente, conversazione, azioni (D461). */
function RequestDetail({
  r,
  onChanged,
  onReload,
  onHistory,
}: {
  r: PatientRequest;
  onChanged: (text: string) => void;
  /** Rilegge la richiesta: dopo l'apertura di un allegato, che il medico segna visto (D471). */
  onReload: () => void;
  onHistory: () => void;
}) {
  const navigate = useNavigate();
  const [form, setForm] = useState<'domanda' | 'risposta' | 'done' | 'rejected' | null>(null);
  const [assisting, setAssisting] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const who = `${r.paziente.cognome} ${r.paziente.nome}`;
  const fromApp = r.origine === 'app';
  const working = WORKING.includes(r.stato);
  const answeredInApp = fromApp && !!r.rispostaApp?.inviataIl;

  async function run(action: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    try {
      const message = await action();
      setForm(null);
      setText('');
      if (message) onChanged(message);
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const post = (path: string, body?: unknown) =>
    api(`/api/richieste/${r.id}/${path}`, { method: 'POST', ...(body ? { body } : {}) });

  const setStatus = (stato: Status, esito?: string | null) =>
    run(async () => {
      await post('stato', { stato, ...(esito !== undefined ? { esito } : {}) });
      return `Richiesta di ${who}: ${PATIENT_REQUEST_STATUS_LABEL[stato].toLowerCase()}.`;
    });

  const openAttachment = (id: string, seen: boolean) =>
    run(async () => {
      const blob = await apiFile(`/api/richieste/${r.id}/allegati/${encodeURIComponent(id)}`);
      window.open(URL.createObjectURL(blob), '_blank', 'noopener');
      // Se lo apre un medico, adesso è visto: la richiesta si rilegge.
      if (!seen) onReload();
      return null;
    });

  const keepAttachment = (id: string, name: string) =>
    run(async () => {
      await post(`allegati/${encodeURIComponent(id)}/tieni`);
      return `«${name}» è nella cartella di ${who}, fra i referti.`;
    });

  // La scelta sul documento (D472), della segreteria o del medico; il segno lo toglie il medico.
  const chooseAttachment = (id: string, name: string, scelta: ReviewChoice) =>
    run(async () => {
      await post(`allegati/${encodeURIComponent(id)}/scelta`, { scelta });
      return scelta === 'medico'
        ? `«${name}»: da analizzare dal medico.`
        : `«${name}»: chiuso con i dati in cartella.`;
    });
  const analyzeAttachment = (id: string, name: string, esito: ReviewOutcome) =>
    run(async () => {
      await post(`allegati/${encodeURIComponent(id)}/analizzato`, { esito });
      return esito === 'cartella'
        ? `«${name}»: segno tolto, i dati sono in cartella.`
        : `«${name}»: segno tolto, documento analizzato.`;
    });
  // Il documento sulla voce di un farmaco, di una visita o di un esame (D376, D472).
  const [placing, setPlacing] = useState<string | null>(null);
  const placeAttachment = (id: string, name: string, target: ItemTarget) =>
    run(async () => {
      await post(`allegati/${encodeURIComponent(id)}/voce`, target);
      setPlacing(null);
      return `«${name}» è sulla voce «${target.nomeVoce}» di ${who}.`;
    });
  // I pulsanti del medico, solo al medico; il servizio lo ricontrolla.
  const isDoctor = useOptionalSession()?.isDoctor ?? false;

  function submit(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (form === 'done' || form === 'rejected') return void setStatus(form, t || null);
    if (form === 'domanda')
      return void run(async () => {
        await post(fromApp ? 'al-paziente' : 'domanda', { testo: t });
        return fromApp
          ? `Domanda mandata a ${who} in Ready!: la richiesta è in attesa del paziente.`
          : `Domanda a ${who} registrata: la richiesta è in attesa del paziente.`;
      });
    if (form === 'risposta')
      return void run(async () => {
        await post('risposta-del-paziente', { testo: t });
        return `Risposta di ${who} registrata: la richiesta è di nuovo da trattare.`;
      });
  }

  const book = () => {
    const prenota: BookingHandoff = { paziente: r.paziente, richiestaId: r.id };
    void navigate('/agenda', { state: { prenota } });
  };

  const formLabel = {
    domanda: fromApp
      ? 'Che cosa serve dal paziente: lo legge in Ready!, senza numeri di ricetta'
      : 'La domanda fatta al paziente, al telefono o allo sportello',
    risposta: 'La risposta del paziente',
    done: fromApp
      ? 'Esito: lo legge il paziente in Ready!, senza il numero della ricetta (obbligatorio)'
      : 'Esito (facoltativo)',
    rejected: 'Perché non è accolta: lo si dice al paziente (obbligatorio)',
  };
  const formButton = {
    domanda: fromApp ? 'Manda la domanda' : 'Registra la domanda',
    risposta: 'Registra la risposta',
    done: 'Segna come trattata',
    rejected: 'Segna come non accolta',
  };
  const toggle = (f: typeof form) => {
    setForm(form === f ? null : f);
    setText('');
  };

  return (
    <section className="riquadro richiesta-dettaglio" aria-labelledby="titolo-richiesta">
      <h2 id="titolo-richiesta" tabIndex={-1}>
        <span className="etichetta etichetta-tipo">{PATIENT_REQUEST_KIND_LABEL[r.tipo]}</span> {who}
      </h2>
      <p className="tenue">
        Arrivata {arrival(r.registrataIl)}
        {/* Il punto esclamativo del nome chiude la frase e prende il posto del punto (D484). */}
        {fromApp
          ? ' da Ready!'
          : r.registrataDa
            ? `, registrata da ${r.registrataDa}.`
            : ', da fuori dello studio.'}
      </p>
      <dl className="dati-richiesta">
        <dt>Codice fiscale</dt>
        <dd className="codice">{r.paziente.codiceFiscale ?? '—'}</dd>
        <dt>Età</dt>
        <dd>{ageText(r.paziente.dataNascita)}</dd>
        <dt>Cellulare</dt>
        <dd>{r.paziente.cellulare ?? '—'}</dd>
        <dt>Email</dt>
        <dd>{r.paziente.email ?? '—'}</dd>
      </dl>
      <p className="tenue">Contatti come in anagrafica.</p>
      <div className="agenda-azioni richiesta-azioni">
        <Link to={`/pazienti/${r.paziente.id}`} className="pulsante">
          <Icon name="pazienti" /> <span>Apri la cartella</span>
        </Link>
        <button type="button" className="pulsante" onClick={onHistory}>
          <Icon name="storico" /> <span>Storico del paziente</span>
        </button>
      </div>
      <p className="richiesta-segni">
        <span className={working ? 'etichetta etichetta-evidenza' : 'etichetta'}>
          {PATIENT_REQUEST_STATUS_LABEL[r.stato]}
        </span>
        {r.stato === 'for_doctor' && <span>per {r.perIlMedico}</span>}
        {working && r.presaInCaricoDa && (
          <span className="tenue">
            Presa in carico da {r.presaInCaricoDa}
            {r.presaInCaricoIl ? ` il ${dateTime(r.presaInCaricoIl)}` : ''}
          </span>
        )}
      </p>
      <Deadline r={r} />
      <ol className="conversazione" aria-label="Conversazione con il paziente">
        <li className="messaggio messaggio-paziente">
          <p className="messaggio-chi">
            {r.scrittaDa
              ? `${r.scrittaDa}, per il paziente`
              : fromApp
                ? 'Il paziente, in Ready!'
                : 'Il paziente, allo studio'}{' '}
            · {dateTime(r.registrataIl)}
          </p>
          {r.testo && <p className="richiesta-testo">{r.testo}</p>}
        </li>
        {r.messaggi.map((m, i) => (
          <li key={m.id ?? i} className={`messaggio messaggio-${m.da}`}>
            <p className="messaggio-chi">
              {m.da === 'paziente' ? 'Il paziente' : (m.autore ?? 'Lo studio')} · {dateTime(m.il)}
            </p>
            <p className="richiesta-testo">{m.testo}</p>
          </li>
        ))}
        {!working && r.esito && (
          <li className="messaggio messaggio-studio">
            <p className="messaggio-chi">
              {r.stato === 'rejected' ? 'Non accolta' : 'Risposta'}
              {r.gestitaDa ? `: ${r.gestitaDa}` : ''}
              {r.gestitaIl ? ` · ${dateTime(r.gestitaIl)}` : ''}
            </p>
            <p className="richiesta-testo">{r.esito}</p>
          </li>
        )}
      </ol>
      {r.preparate.map((x) =>
        x.prestazioni ? (
          <p key={x.il} className="nota-ia">
            <Icon name="ia" />{' '}
            {x.esito === 'in_ricetta'
              ? `Messe nella ricetta specialistica con l’IA da ${x.da} il ${dateTime(x.il)}`
              : `Scelte con l’IA da ${x.da} il ${dateTime(x.il)} per il medico`}
            : {x.prestazioni.map((v) => v.descrizione).join('; ')}.{' '}
            <Link to={`/pazienti/${r.paziente.id}/specialistica`}>Apri la ricetta</Link>
          </p>
        ) : (
          <p key={x.il} className="nota-ia">
            <Icon name="ia" /> Preparate con l’IA da {x.da} il {dateTime(x.il)}:{' '}
            {plural(x.ricette.length, 'ricetta', 'ricette')} per il medico ({x.farmaci.join(', ')}
            ), da convalidare con la firma. <Link to="/ricette">Apri le ricette</Link>
          </p>
        ),
      )}
      {unchosen(r).length > 0 && (
        <Notice kind="avviso">
          {unchosen(r).length === 1
            ? 'Un allegato senza la scelta.'
            : `${unchosen(r).length} allegati senza la scelta.`}{' '}
          Per ogni documento si sceglie se resta da analizzare dal medico o si chiude con i dati in
          cartella: la richiesta si chiude dopo la scelta su tutti.
        </Notice>
      )}
      {!!r.allegatiApp?.length && (
        <ul className="elenco-semplice allegati-app" aria-label="Allegati in Ready!">
          {r.allegatiApp.map((a) => {
            const review = appReview(a);
            const inRecord = recordText(a);
            return (
              <li key={a.id}>
                <p>
                  <strong>{a.nome}</strong> <span className="tenue">({fileSize(a.byte)})</span>
                  {a.vistoIl && (
                    <span className="tenue">
                      {' '}
                      · visto da {a.vistoDa} il {dateTime(a.vistoIl)}
                    </span>
                  )}
                  {inRecord && <span className="tenue"> · {inRecord}</span>}
                </p>
                {review ? (
                  <p className={toAnalyze(review) ? 'allegato-da-analizzare' : 'tenue'}>
                    {toAnalyze(review) && <Icon name="avviso" />} {reviewText(review)}
                    {isDoctor && toAnalyze(review) && (
                      <>
                        {' '}
                        <AnalysisButtons
                          name={a.nome}
                          busy={busy}
                          onClose={(esito) => void analyzeAttachment(a.id, a.nome, esito)}
                        />
                      </>
                    )}
                  </p>
                ) : (
                  <p className="allegato-da-analizzare">
                    <Icon name="avviso" /> Senza la scelta
                  </p>
                )}
                <div className="azioni">
                  <button
                    type="button"
                    className="pulsante"
                    disabled={busy}
                    onClick={() => void openAttachment(a.id, !!a.vistoIl)}
                  >
                    <Icon name="apri" /> <span>Apri</span>
                  </button>
                  {!a.voceId && isDoctor && (
                    <button
                      type="button"
                      className="pulsante"
                      disabled={busy}
                      onClick={() => void keepAttachment(a.id, a.nome)}
                    >
                      <Icon name="archivio" /> <span>Tieni in cartella</span>
                    </button>
                  )}
                  {!a.allegatoId && placing !== a.id && (
                    <button
                      type="button"
                      className="pulsante"
                      disabled={busy}
                      onClick={() => setPlacing(a.id)}
                    >
                      <Icon name="aggiungi" /> <span>Metti sulla voce</span>
                    </button>
                  )}
                </div>
                {placing === a.id && (
                  <ItemPicker
                    patientId={r.paziente.id}
                    busy={busy}
                    onPick={(target) => void placeAttachment(a.id, a.nome, target)}
                    onCancel={() => setPlacing(null)}
                  />
                )}
                {!review && (
                  <ReviewChoiceButtons
                    busy={busy}
                    onChoose={(c) => void chooseAttachment(a.id, a.nome, c)}
                  >
                    <ReporterPhrases
                      name={a.nome}
                      load={() =>
                        apiFile(`/api/richieste/${r.id}/allegati/${encodeURIComponent(a.id)}`)
                      }
                    />
                  </ReviewChoiceButtons>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {fromApp && r.rispostaApp?.errore && (
        <p className="tenue" role="status">
          <Icon name="avviso" /> Ready! non ha ancora ricevuto l’ultimo cambiamento (
          {r.rispostaApp.errore}): si riprova da sé.
        </p>
      )}
      {answeredInApp && (
        <p className="tenue">
          Risposta arrivata in Ready! il {dateTime(r.rispostaApp!.inviataIl)}.
        </p>
      )}
      {fromApp && r.stato === 'waiting_patient' && (
        <p className="tenue">
          <Icon name="storico" /> Si aspetta la risposta del paziente in Ready!
        </p>
      )}
      <div className="agenda-azioni richiesta-azioni">
        {working && (
          <button
            type="button"
            className="pulsante pulsante-ia"
            aria-expanded={assisting}
            onClick={() => setAssisting(!assisting)}
          >
            <Icon name="ia" /> <span>Prepara con l’IA</span>
          </button>
        )}
        {working && r.tipo === 'appointment' && !r.appuntamento && (
          <button type="button" className="pulsante pulsante-primario" onClick={book}>
            <Icon name="agenda" /> <span>Prenota nell’agenda</span>
          </button>
        )}
        {working && !r.presaInCaricoDa && (
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('presa-in-carico');
                return `Richiesta di ${who} presa in carico.`;
              })
            }
          >
            <Icon name="firma" /> <span>Prendi in carico</span>
          </button>
        )}
        {r.stato === 'open' && (
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() => void setStatus('for_doctor')}
          >
            <Icon name="apri" /> <span>Passa {toDoctor(r.perIlMedico)}</span>
          </button>
        )}
        {(r.stato === 'for_doctor' || (fromApp && r.stato === 'waiting_patient')) && (
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() => void setStatus('open')}
          >
            <Icon name="indietro" /> <span>Torna da trattare</span>
          </button>
        )}
        {(r.stato === 'open' || r.stato === 'for_doctor') && (
          <button
            type="button"
            className="pulsante"
            aria-expanded={form === 'domanda'}
            onClick={() => toggle('domanda')}
          >
            <Icon name="info" /> <span>Chiedi al paziente</span>
          </button>
        )}
        {!fromApp && r.stato === 'waiting_patient' && (
          <button
            type="button"
            className="pulsante"
            aria-expanded={form === 'risposta'}
            onClick={() => toggle('risposta')}
          >
            <Icon name="info" /> <span>Risposta del paziente</span>
          </button>
        )}
        {working && (
          <>
            <button
              type="button"
              className="pulsante"
              aria-expanded={form === 'done'}
              onClick={() => toggle('done')}
            >
              <Icon name="fatto" /> <span>Trattata</span>
            </button>
            <button
              type="button"
              className="pulsante"
              aria-expanded={form === 'rejected'}
              onClick={() => toggle('rejected')}
            >
              <Icon name="blocco" /> <span>Non accolta</span>
            </button>
          </>
        )}
        {!working && !r.appuntamento && !answeredInApp && (
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() => void setStatus('open')}
          >
            <Icon name="ripeti" /> <span>Riapri</span>
          </button>
        )}
      </div>
      {form && (
        <form className="modulo" aria-label={formButton[form]} onSubmit={submit}>
          {(form === 'done' || form === 'rejected') && unchosen(r).length > 0 && (
            <p className="aiuto">
              <Icon name="avviso" size={16} /> Prima la scelta su ogni allegato: da analizzare dal
              medico, o chiuso con i dati in cartella. Senza, la richiesta non si chiude.
            </p>
          )}
          {(form === 'done' || form === 'rejected') &&
            unchosen(r).length === 0 &&
            toAnalyzeApp(r).length > 0 && (
              <p className="aiuto">
                <Icon name="avviso" size={16} /> Promemoria: ci sono allegati da analizzare dal
                medico. Si può chiudere: restano in «Oggi» finché un medico non toglie il segno.
              </p>
            )}
          <div className="campo">
            <label htmlFor={`testo-richiesta-${r.id}`}>{formLabel[form]}</label>
            <textarea
              id={`testo-richiesta-${r.id}`}
              rows={2}
              value={text}
              maxLength={2000}
              required={form !== 'done' || fromApp}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <div className="azioni">
            <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
              <Icon name="fatto" /> <span>{formButton[form]}</span>
            </button>
            <button type="button" className="pulsante" onClick={() => toggle(null)}>
              <Icon name="annulla" /> <span>Torna indietro</span>
            </button>
          </div>
        </form>
      )}
      <ErrorMessage error={error} focus />
      {assisting && working && (
        <AssistPanel r={r} onChanged={onChanged} onClose={() => setAssisting(false)} />
      )}
    </section>
  );
}

/** La voce su cui va il documento: la terapia, oppure il farmaco o la prestazione prescritti. */
type ItemTarget =
  | { terapia: string; nomeVoce: string }
  | { tipo: 'farmaco' | 'prestazione'; chiave: string; nomeVoce: string };

/**
 * La voce del paziente su cui mettere il documento dall'app (D376, D472): i farmaci in terapia o
 * prescritti, le visite e gli esami prescritti. Il programma non sceglie: si sceglie dall'elenco.
 */
function ItemPicker({
  patientId,
  busy,
  onPick,
  onCancel,
}: {
  patientId: string;
  busy: boolean;
  onPick: (target: ItemTarget) => void;
  onCancel: () => void;
}) {
  const drugs = useApi<{ farmaci: PrescribedDrug[] }>(
    `/api/pazienti/${patientId}/farmaci-prescritti`,
  );
  const services = useApi<{ prestazioni: PrescribedService[] }>(
    `/api/pazienti/${patientId}/prestazioni-prescritte`,
  );
  const [picked, setPicked] = useState('');
  const options: { key: string; group: string; target: ItemTarget }[] = [
    ...(drugs.data?.farmaci ?? []).map((d) => ({
      key: `f|${d.chiave}`,
      group: 'Farmaci',
      target: d.terapia
        ? { terapia: d.terapia.id, nomeVoce: d.farmaco }
        : { tipo: 'farmaco' as const, chiave: d.chiave, nomeVoce: d.farmaco },
    })),
    ...(services.data?.prestazioni ?? []).map((v) => ({
      key: `p|${v.chiave}`,
      group: v.gruppo === 'visita' ? 'Visite' : 'Esami e altre prestazioni',
      target: { tipo: 'prestazione' as const, chiave: v.chiave, nomeVoce: v.descrizione },
    })),
  ];
  const groups = ['Farmaci', 'Visite', 'Esami e altre prestazioni'];
  const chosen = options.find((o) => o.key === picked);
  if (drugs.loading || services.loading) return <Loading what="voci del paziente" />;
  return (
    <div className="modulo" role="group" aria-label="Voce su cui mettere il documento">
      <div className="campo">
        <label htmlFor={`voce-${patientId}`}>Voce del paziente</label>
        <select id={`voce-${patientId}`} value={picked} onChange={(e) => setPicked(e.target.value)}>
          <option value="">Scegli la voce…</option>
          {groups.map((g) =>
            options.some((o) => o.group === g) ? (
              <optgroup key={g} label={g}>
                {options
                  .filter((o) => o.group === g)
                  .map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.target.nomeVoce}
                    </option>
                  ))}
              </optgroup>
            ) : null,
          )}
        </select>
      </div>
      {options.length === 0 && (
        <p className="tenue">
          Nessun farmaco, visita o esame prescritto: il documento lo tiene in cartella il medico.
        </p>
      )}
      <ErrorMessage error={drugs.error ?? services.error} />
      <div className="azioni">
        <button
          type="button"
          className="pulsante pulsante-primario"
          disabled={busy || !chosen}
          onClick={() => chosen && onPick(chosen.target)}
        >
          <Icon name="fatto" /> <span>Metti sulla voce</span>
        </button>
        <button type="button" className="pulsante" disabled={busy} onClick={onCancel}>
          <Icon name="annulla" /> <span>Torna indietro</span>
        </button>
      </div>
    </div>
  );
}

/** Accende le notifiche su questo dispositivo, come in Ready! (D461). */
function NotificationsBanner() {
  const state = useNotificationState();
  const [busy, setBusy] = useState(false);
  if (state === 'non-supportate') return null;
  if (state === 'bloccate')
    return (
      <p className="tenue">
        <Icon name="info" /> Le notifiche sono bloccate in questo browser: si sbloccano dalle sue
        impostazioni del sito.
      </p>
    );
  const toggle = async (on: boolean) => {
    setBusy(true);
    await setNotifications(on);
    setBusy(false);
  };
  return state === 'accese' ? (
    <p className="notifiche-invito">
      <span>
        <Icon name="fatto" /> Notifiche accese su questo dispositivo.
      </span>
      <button type="button" className="pulsante" disabled={busy} onClick={() => void toggle(false)}>
        <Icon name="annulla" /> <span>Spegni le notifiche</span>
      </button>
    </p>
  ) : (
    <p className="notifiche-invito">
      <span>
        <Icon name="info" /> Attiva le notifiche su questo dispositivo: avvisano quando arriva una
        richiesta da trattare, senza i dati dei pazienti.
      </span>
      <button type="button" className="pulsante" disabled={busy} onClick={() => void toggle(true)}>
        <Icon name="avviso" /> <span>Attiva le notifiche</span>
      </button>
    </p>
  );
}

/**
 * Richieste dei pazienti come in Ready! (D440, D461): le schede per stato con i numeri, i filtri,
 * le richieste a sinistra e quella aperta a destra, con la conversazione e le azioni. Arrivano da
 * Ready! (D451) o le registra lo studio; quelle di appuntamento si prenotano dall'agenda. Su ogni
 * richiesta il pulsante dell'IA (D462).
 */
export function RequestsPage() {
  const [params, setParams] = useSearchParams();
  const asked = params.get('scheda') as Tab | null;
  const tab: Tab = TABS.some((t) => t.key === asked) ? asked! : 'da_trattare';
  const selected = params.get('richiesta');
  const query = new URLSearchParams({ scheda: tab });
  for (const k of FILTERS) {
    const v = params.get(k);
    if (v) query.set(k, v);
  }
  const list = useApi<RequestList>(`/api/richieste?${query.toString()}`);
  const [done, setDone] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<ApiError | null>(null);
  const app = list.data?.app ?? null;
  const doctors = list.data?.medici ?? [];
  const filtered = FILTERS.some((k) => params.has(k));
  const current = list.data?.richieste.find((r) => r.id === selected) ?? null;

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next);
  };
  const changed = (text: string) => {
    setDone(text);
    list.reload();
  };

  async function sync() {
    setSyncing(true);
    setSyncError(null);
    try {
      const r = await api<{ lette: number; nuove: number }>('/api/richieste/aggiorna', {
        method: 'POST',
      });
      changed(
        r.nuove
          ? `Da Ready!: ${plural(r.nuove, 'richiesta nuova', 'richieste nuove')}.`
          : 'Da Ready! nessuna richiesta nuova.',
      );
    } catch (err) {
      setSyncError(asApiError(err));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Richieste dei pazienti"
        actions={
          <>
            <button
              type="button"
              className="pulsante"
              data-guida="richieste-nuova"
              aria-expanded={adding}
              onClick={() => setAdding(!adding)}
            >
              <Icon name="aggiungi" /> <span>Registra una richiesta</span>
            </button>
            {app && (
              <button
                type="button"
                className="pulsante"
                disabled={syncing}
                onClick={() => void sync()}
              >
                <Icon name="ripeti" /> <span>Aggiorna da Ready!</span>
              </button>
            )}
            <Link to="/agenda" className="pulsante">
              <Icon name="agenda" /> <span>Agenda</span>
            </Link>
          </>
        }
      />
      <p className="sottotitolo">
        {app ? 'Da Ready! e dallo studio.' : 'Registrate nello studio.'}
      </p>
      <NotificationsBanner />
      <ErrorMessage error={syncError} />
      {app && (
        <p className="tenue">
          {app.letteIl
            ? `Richieste di Ready! lette il ${dateTime(app.letteIl)}`
            : 'Richieste di Ready! non ancora lette'}
          {app.errore ? `; ultima lettura non riuscita: ${app.errore}` : ''}
          {app.nonAbbinate
            ? `; ${app.nonAbbinate} di pazienti fuori dagli archivi collegati restano in Ready!`
            : ''}
          . Si rileggono da sé ogni pochi minuti.
        </p>
      )}
      {done && <ResultNotice>{done}</ResultNotice>}
      {adding && (
        <NewRequest
          onCancel={() => setAdding(false)}
          onAdded={(id, text) => {
            setAdding(false);
            setParams(new URLSearchParams({ scheda: 'da_trattare', richiesta: id }));
            changed(text);
          }}
        />
      )}
      <div
        className="schede"
        role="group"
        aria-label="Schede delle richieste"
        data-guida="richieste-schede"
      >
        {TABS.map((t) => {
          const n = t.counted && list.data ? list.data.conteggi[t.counted] : 0;
          return (
            <button
              key={t.key}
              type="button"
              className="scheda"
              aria-pressed={tab === t.key}
              onClick={() => update({ scheda: t.key, richiesta: null })}
            >
              <span>
                {t.key === 'per_medico' && doctors.length === 1 ? `Per ${doctors[0]}` : t.label}
              </span>
              {n > 0 && <span className="contatore">{n}</span>}
            </button>
          );
        })}
      </div>
      <Filters
        key={FILTERS.map((k) => params.get(k) ?? '').join('|')}
        params={params}
        onApply={(f) => update({ ...f, richiesta: null })}
      />
      {params.has('pazienteId') && (
        <p className="notifiche-invito">
          <span>
            <Icon name="storico" /> Storico di un paziente: tutte le sue richieste.
          </span>
          <button
            type="button"
            className="pulsante"
            onClick={() => update({ pazienteId: null, scheda: null })}
          >
            <Icon name="annulla" /> <span>Togli lo storico</span>
          </button>
        </p>
      )}
      <div className="richieste-griglia">
        <section aria-label="Elenco delle richieste">
          <ErrorMessage error={list.error} />
          {!list.data ? (
            !list.error && <Loading what="richieste" />
          ) : list.data.richieste.length === 0 ? (
            <p>{filtered ? 'Nessuna richiesta con questi filtri.' : EMPTY[tab]}</p>
          ) : (
            <ol className="richieste">
              {list.data.richieste.map((r) => (
                <RequestCard
                  key={r.id}
                  r={r}
                  selected={r.id === selected}
                  onOpen={() => update({ richiesta: r.id })}
                />
              ))}
            </ol>
          )}
        </section>
        {current ? (
          <RequestDetail
            key={`${current.id}-${current.stato}`}
            r={current}
            onChanged={changed}
            onReload={list.reload}
            onHistory={() =>
              setParams(
                new URLSearchParams({
                  scheda: 'tutte',
                  pazienteId: current.paziente.id,
                  richiesta: current.id,
                }),
              )
            }
          />
        ) : (
          <p className="riquadro tenue">
            Scegli una richiesta dall’elenco: qui si leggono la conversazione e le azioni.
          </p>
        )}
      </div>
    </>
  );
}
