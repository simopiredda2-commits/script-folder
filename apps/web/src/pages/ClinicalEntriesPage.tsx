import {
  BLOOD_GROUP_EXAM,
  BLOOD_GROUP_LOINC,
  bloodGroupValue,
  labPosition,
  type AboGroup,
  type RhFactor,
} from '@mmg/domain/clinical';
import { plainText } from '@mmg/domain/emphasis';
import { GLUCOSE_SOURCE_LABELS } from '@mmg/domain/glucose';
import { AGE_OF_MAJORITY, ageAt } from '@mmg/domain/sick-leave';
import { ATTACHMENT_MAX_MB } from '@mmg/domain/supplies';
import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ErrorMessage,
  Loading,
  Notice,
  PageHeader,
  ResultNotice,
  type DatasetVersion,
} from '../components/common';
import { readAttachment } from '../components/Attachments';
import { CodeProposalsPanel, useCodeProposals, type ChosenCode } from '../components/CodeProposals';
import { CodeSearch, LoincUcumSearch, type CodeItem } from '../components/CodeSearch';
import {
  DiagnosisCodeInfo,
  DiagnosisSearch,
  Icd10imCodeInfo,
  type Classification,
} from '../components/DiagnosisSearch';
import { EmphasisArea, EmphasisText } from '../components/Emphasis';
import { Icon } from '../components/Icon';
import { LAB_POSITION_WORDS, LabFlag } from '../components/LabFlag';
import { TownPicker } from '../components/InailPlaces';
import { ProblemChoice } from '../components/ProblemChoice';
import { api, ApiError, query } from '../lib/api';
import {
  entryDocuments,
  glucoseOf,
  homeVisitOf,
  influenzaSeasonOf,
  nameOf,
  useCatalog,
  type Catalog,
  type HomeCareCatalog,
  type InfluenzaCatalog,
  type Entry,
  type EntryList,
  type EntryType,
  comma,
} from '../lib/clinical';
import { date, money, studioToday } from '../lib/format';
import { useOptionalSession } from '../lib/session';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import { PatientBanner, type Patient, type Representative, type Summary } from './RecordPage';

/**
 * I tipi di questa pagina; i parametri hanno la loro, con l'andamento nel tempo. Gli esami di
 * laboratorio hanno anche la pagina Risultati degli esami, con il referto di più esami insieme.
 */
const TYPES: EntryType[] = [
  'problema',
  'allergia',
  'diario',
  'anamnesi',
  'stile_di_vita',
  'esame_obiettivo',
  'capacita_motoria',
  'vaccinazione',
  'esame_laboratorio',
  // Le voci delle sezioni del Profilo che mancavano al caso 476 (D309).
  'dispositivo',
  'procedura',
  'ricovero',
  'piano_di_cura',
  'donazione_organi',
  'rete_di_patologia',
  // Dati nuovi fuori dal dispositivo medico (D385, D420).
  'screening',
  'lavoro',
  // La volontà del paziente e il consenso informato (D385, D421).
  'dat',
  'consenso_informato',
];

const PLURAL: Record<EntryType, string> = {
  problema: 'Problemi e diagnosi',
  allergia: 'Allergie e reazioni',
  diario: 'Diario clinico',
  misura: 'Parametri',
  anamnesi: 'Anamnesi',
  stile_di_vita: 'Stili di vita',
  esame_obiettivo: 'Esame obiettivo',
  capacita_motoria: 'Capacità motoria',
  vaccinazione: 'Vaccinazioni',
  esame_laboratorio: 'Esami di laboratorio',
  dispositivo: 'Protesi e impianti',
  procedura: 'Interventi e procedure',
  ricovero: 'Visite e ricoveri',
  piano_di_cura: 'Piano di cura',
  donazione_organi: 'Donazione degli organi',
  rete_di_patologia: 'Reti di patologia',
  screening: 'Screening oncologici',
  lavoro: 'Lavoro ed esposizioni',
  dat: 'Disposizioni anticipate (DAT)',
  consenso_informato: 'Consensi informati',
  tao: 'Terapia anticoagulante (TAO)',
  glicemie: 'Glicemie del paziente',
};

/** Un periodo in parole: «dal … al …», o il giorno solo. */
const span = (from: unknown, to: unknown) =>
  text(to) && text(to) !== text(from)
    ? `dal ${date(text(from))} al ${date(text(to))}`
    : text(from)
      ? date(text(from))
      : '';

/** I farmaci della banca dati, come li restituisce la ricerca dei farmaci. */
interface DrugHits {
  farmaci: {
    aic: string;
    name: string | null;
    pack: string | null;
    activeIngredient: string | null;
    atc: string | null;
  }[];
}
const drugItems = (d: DrugHits): CodeItem[] =>
  d.farmaci.map((x) => ({
    codice: x.aic,
    nome: [x.name ?? x.activeIngredient, x.pack].filter(Boolean).join(' '),
    dettaglio: [x.activeIngredient, x.atc && `ATC ${x.atc}`].filter(Boolean).join(' · '),
  }));
const codedItems = (d: { voci: CodeItem[] }) => d.voci;

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** Il fumo codificato in parole, come lo scrive il servizio quando la voce non ha un testo (D284). */
const SMOKING_WORDS: Record<string, string> = {
  yes: 'Fuma',
  no: 'Non fuma',
  unknown: 'Non noto',
};

/**
 * L'intervallo di riferimento come lo stampa il laboratorio: il testo, o minimo e massimo. Il
 * valore fuori dall'intervallo si segna a parte (`examPosition`, D369).
 */
export function labRange(d: {
  intervallo?: unknown;
  minimo?: unknown;
  massimo?: unknown;
  unita?: unknown;
}): string {
  if (text(d.intervallo)) return text(d.intervallo);
  const [min, max, unit] = [text(d.minimo), text(d.massimo), text(d.unita)];
  if (min && max) return `${min}–${max} ${unit}`.trim();
  // Un solo limite, con le parole dei campi: il lettore dei referti (D370) mette «< 200» nel
  // massimo, e «≤» direbbe che 200 è dentro, contro il referto.
  if (min) return `min. ${min} ${unit}`.trim();
  if (max) return `max. ${max} ${unit}`.trim();
  return '';
}

/** Il valore di un esame rispetto all'intervallo del suo referto (D369). */
export function examPosition(d: {
  valore?: unknown;
  minimo?: unknown;
  massimo?: unknown;
  intervallo?: unknown;
}) {
  return labPosition(text(d.valore), {
    minimo: text(d.minimo),
    massimo: text(d.massimo),
    intervallo: text(d.intervallo),
  });
}

/**
 * Che cosa dice una voce, in una riga, con le parole dei requisiti. Il valore di un esame fuori
 * dall'intervallo del referto è detto a parole; l'elenco delle voci lo mostra invece con il segno
 * (`positionInWords` falso).
 */
export function entrySummary(e: Entry, catalog: Catalog | null, positionInWords = true): string {
  const d = e.dettaglio ?? {};
  switch (e.tipo) {
    case 'problema':
      return [
        d.categoria && d.categoria !== 'diagnosi'
          ? `${nameOf(catalog?.categorieProblema, text(d.categoria))}:`
          : '',
        text(d.descrizione),
        // In ICD-10-IM con il codice ICD-9-CM scelto per le uscite (D311).
        d.codice && d.sistema === 'ICD-10-IM'
          ? `(ICD-10-IM ${text(d.codice)}${d.codiceIcd9 ? `, ICD-9-CM ${text(d.codiceIcd9)}` : ''})`
          : d.codice
            ? `(${text(d.codice)})`
            : '',
        d.dal ? `dal ${date(text(d.dal))}` : '',
        d.stato === 'risolto' ? `risolto il ${date(text(d.risoltoIl))}` : '',
      ]
        .filter(Boolean)
        .join(' ');
    case 'diario':
      // Nei riassunti di una riga il testo va senza i segni dell'evidenza (D315).
      return `${nameOf(catalog?.contatti, text(d.contatto))}: ${plainText(text(d.testo))}`;
    case 'anamnesi': {
      const family = [
        d.parente ? nameOf(catalog?.parenti, text(d.parente)) : '',
        text(d.codice),
        typeof d.etaEsordio === 'number' ? `esordio a ${d.etaEsordio} anni` : '',
      ].filter(Boolean);
      // I numeri della storia ostetrica, con i nomi del catalogo (D310).
      const counts = Object.entries((d.conteggi ?? {}) as Record<string, number>).map(
        ([code, n]) => `${nameOf(catalog?.conteggiGravidanze, code)} ${n}`,
      );
      return `${nameOf(catalog?.sezioniAnamnesi, text(d.sezione))}: ${text(d.testo)}${
        family.length ? ` (${family.join(', ')})` : ''
      }${counts.length ? ` · ${counts.join(', ')}` : ''}`;
    }
    case 'allergia':
      return [
        d.natura === 'intolleranza' ? 'Intolleranza:' : '',
        text(d.sostanza),
        d.codiceAgente ? `(${text(d.codiceAgente)})` : '',
        d.reazione ? `— ${text(d.reazione)}` : '',
      ]
        .filter(Boolean)
        .join(' ');
    case 'stile_di_vita': {
      // Il fumo codificato (D284) si dice quando il testo non lo dice già.
      const smoking = SMOKING_WORDS[text(d.fumo)];
      return [
        `${text(d.fattore)}: ${text(d.valore)}`,
        smoking && smoking !== text(d.valore) && `(${smoking.toLowerCase()})`,
      ]
        .filter(Boolean)
        .join(' ');
    }
    case 'esame_obiettivo':
      return [
        text(d.testo),
        d.scala ? `Scheda: ${text(d.scala)}` : '',
        d.punteggio ? `punteggio ${text(d.punteggio)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'misura':
      return `${text(d.parametro)}: ${text(d.valore)} ${text(d.unita)}`;
    case 'capacita_motoria':
      return nameOf(catalog?.capacitaMotorie, text(d.capacita));
    case 'vaccinazione':
      return [
        text(d.vaccino),
        // Il vaccino dalla banca dati (D310).
        d.aic ? `AIC ${text(d.aic)}${d.atc ? `, ATC ${text(d.atc)}` : ''}` : '',
        typeof d.dose === 'number' ? `dose ${d.dose}` : '',
        d.lotto ? `lotto ${text(d.lotto)}` : '',
        text(d.campagna),
        // Stagione e categoria per l'elenco dei vaccinati (D354).
        d.stagione
          ? `stagione ${text(d.stagione)}${d.categoria ? `, categoria ${text(d.categoria)}` : ''}`
          : '',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'esame_laboratorio': {
      const range = labRange(d);
      const position = positionInWords ? examPosition(d) : null;
      return [
        `${text(d.esame)}: ${text(d.valore)}${d.unita ? ` ${text(d.unita)}` : ''}`,
        range ? `intervallo del laboratorio ${range}` : '',
        position ? LAB_POSITION_WORDS[position] : '',
        d.codicePrestazione ? `codice ${text(d.codicePrestazione)}` : '',
        // L'esame nel dizionario LOINC del Ministero (D310).
        d.codiceLoinc ? `LOINC ${text(d.codiceLoinc)} ${text(d.descrizioneLoinc)}`.trim() : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    case 'dispositivo':
      return [
        text(d.descrizione) || text(d.dispositivo),
        `CND ${text(d.codiceCnd)}${d.descrizione ? ` – ${text(d.dispositivo)}` : ''}`,
        d.dal ? `impianto o fornitura il ${date(text(d.dal))}` : 'data di impianto non nota',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'ricovero':
      return [
        `${text(d.incontro)}${d.struttura ? `, ${text(d.struttura)}` : ''}`,
        text(d.al) && text(d.al) !== e.data ? `fino al ${date(text(d.al))}` : '',
        text(d.motivo),
      ]
        .filter(Boolean)
        .join(' · ');
    case 'procedura':
      return [
        text(d.descrizione),
        d.codice ? `ICD-9-CM ${text(d.codice)}` : '',
        nameOf(catalog?.statiAtto, text(d.stato)),
        text(d.al) && text(d.al) !== e.data ? `fino al ${date(text(d.al))}` : '',
        d.codiceDiagnosi || d.diagnosi
          ? `per ${[text(d.diagnosi), d.codiceDiagnosi ? `(${text(d.codiceDiagnosi)})` : ''].filter(Boolean).join(' ')}`
          : '',
        text(d.struttura),
      ]
        .filter(Boolean)
        .join(' · ');
    case 'piano_di_cura':
      return [
        `${nameOf(catalog?.attivitaPiano, text(d.attivita))}: ${text(d.descrizione)}`,
        d.nomeCodice ? `${text(d.nomeCodice)} (${text(d.codice)})` : d.codice ? text(d.codice) : '',
        `prevista ${span(d.dal, d.al)}`,
        d.fattaIl ? `fatta il ${date(text(d.fattaIl))}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'donazione_organi':
      return [
        `${nameOf(catalog?.scelteDonazione, text(d.scelta))} alla donazione degli organi`,
        text(d.dove),
      ]
        .filter(Boolean)
        .join(' · ');
    case 'rete_di_patologia':
      return [
        text(d.rete),
        d.codiceRete ? `codice ${text(d.codiceRete)}` : '',
        nameOf(catalog?.statiAtto, text(d.stato)),
        d.dal ? `dal ${date(text(d.dal))}` : 'inizio non noto',
        d.al ? `al ${date(text(d.al))}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'screening': {
      const program = catalog?.programmiScreening.find((p) => p.chiave === text(d.programma));
      return [
        `${nameOf(program?.test, text(d.test))}${d.nomeTest ? `: ${text(d.nomeTest)}` : ''}`,
        program ? `screening del ${program.nome.toLowerCase()}` : text(d.programma),
        d.esito ? `esito ${nameOf(catalog?.esitiScreening, text(d.esito)).toLowerCase()}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    case 'lavoro':
      return [
        text(d.datore),
        text(d.mansione),
        d.dal || d.al
          ? `${d.dal ? `dal ${date(text(d.dal))}` : 'inizio non noto'}${d.al ? ` al ${date(text(d.al))}` : ', in corso'}`
          : '',
        nameOf(catalog?.settoriLavoro, text(d.settore)),
        d.esposizioni ? `esposizioni: ${text(d.esposizioni)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'dat': {
      const fiduciary = [text(d.fiduciarioNome), text(d.fiduciarioCognome)]
        .filter(Boolean)
        .join(' ');
      return [
        `DAT ${nameOf(catalog?.attiDat, text(d.atto)).toLowerCase()}`,
        nameOf(catalog?.formeDat, text(d.forma)).toLowerCase(),
        fiduciary
          ? [
              `fiduciario ${fiduciary}`,
              text(d.fiduciarioTelefono),
              text(d.fiduciarioEmail),
              d.fiduciarioAccetta === true ? 'ha accettato la nomina' : '',
            ]
              .filter(Boolean)
              .join(', ')
          : '',
        d.reperibili ? `si trovano: ${text(d.reperibili)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    case 'tao':
      // Il controllo della TAO (D422): quello che il medico ha scritto, senza giudizi sull'INR.
      return [
        `${text(d.farmaco)}: INR ${comma(text(d.inr))}`,
        nameOf(catalog?.fontiInr, text(d.fonteInr)).toLowerCase(),
        d.intervalloDa && d.intervalloA
          ? `intervallo da ${comma(text(d.intervalloDa))} a ${comma(text(d.intervalloA))}`
          : '',
        `prossimo controllo il ${date(text(d.prossimoControllo))}`,
      ]
        .filter(Boolean)
        .join(' · ');
    case 'glicemie': {
      // Le glicemie del paziente (D424): da dove vengono, quante e di quali giorni; nessun giudizio.
      const g = glucoseOf(e);
      if (!g) return '';
      const days = g.valori.map((v) => v.giorno).sort();
      return [
        GLUCOSE_SOURCE_LABELS[g.fonte] ?? g.fonte,
        g.glucometro ? `glucometro: ${g.glucometro}` : '',
        `${g.valori.length} ${g.valori.length === 1 ? 'valore' : 'valori'}`,
        span(days[0], days[days.length - 1]),
      ]
        .filter(Boolean)
        .join(' · ');
    }
    case 'consenso_informato':
      return [
        `${nameOf(catalog?.esitiConsenso, text(d.esito))}: ${text(d.trattamento)}`,
        nameOf(catalog?.modiConsenso, text(d.modo)).toLowerCase(),
        d.espressoDa ? `espresso da ${text(d.espressoDa)}` : '',
        d.rinunciaInformazioni === true ? 'il paziente ha rinunciato alle informazioni' : '',
      ]
        .filter(Boolean)
        .join(' · ');
  }
}

/**
 * Voci cliniche della cartella (tappa 9): problemi e diagnosi, allergie e reazioni avverse,
 * diario, anamnesi, stili di vita, esame obiettivo. Le scrive il medico; non si cancellano, si
 * annullano con un motivo.
 */
export function ClinicalEntriesPage() {
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tipo') as EntryType | null;
  const tipo: EntryType = requested && TYPES.includes(requested) ? requested : 'problema';
  const record = useApi<{ paziente: Patient; riepilogo: Summary | null }>(`/api/pazienti/${id}`);
  const catalog = useCatalog();
  const list = useApi<EntryList>(`/api/pazienti/${id}/voci?tipo=${tipo}`);
  // I problemi del paziente, da collegare alle voci (D315).
  const problems = useApi<EntryList>(`/api/pazienti/${id}/voci?tipo=problema&annullate=no`);
  // Le procedure del paziente, per il consenso che le riguarda (D421).
  const procedures = useApi<EntryList>(
    tipo === 'consenso_informato' ? `/api/pazienti/${id}/voci?tipo=procedura&annullate=no` : null,
  );
  if (record.loading && !record.data) return <Loading what="dati della cartella" />;
  if (!record.data) return <ErrorMessage error={record.error} />;
  const p = record.data.paziente;
  const refresh = () => {
    list.reload();
    record.reload();
    problems.reload();
  };
  const problemList = problems.data?.voci ?? [];

  return (
    <>
      <PageHeader
        title="Voci cliniche"
        trail={
          <>
            <Link to={`/pazienti/${id}`}>
              {p.firstName} {p.lastName}
            </Link>{' '}
            <span aria-hidden="true">/</span> <span>Voci cliniche</span>
          </>
        }
        actions={
          <>
            <Link className="pulsante" to={`/pazienti/${id}/parametri`}>
              <Icon name="esami" /> <span>Parametri</span>
            </Link>
            <Link className="pulsante" to={`/pazienti/${id}/esami`}>
              <Icon name="esami" /> <span>Referti di laboratorio</span>
            </Link>
            <Link className="pulsante" to={`/pazienti/${id}/privacy`}>
              <Icon name="lucchetto" /> <span>Privacy</span>
            </Link>
          </>
        }
      />
      <PatientBanner patient={p} summary={record.data.riepilogo} />
      <div className="schede" role="group" aria-label="Tipo di voce">
        {TYPES.map((t) => (
          <button
            key={t}
            type="button"
            className="scheda"
            aria-pressed={tipo === t}
            onClick={() => setParams({ tipo: t }, { replace: true })}
          >
            {PLURAL[t]}
          </button>
        ))}
      </div>
      {list.data?.puoScrivere &&
        catalog.data &&
        (tipo === 'dat' && ageAt(p.birthDate, studioToday()) < AGE_OF_MAJORITY ? (
          // Le DAT le esprime la persona maggiorenne (D423): per un minorenne il modulo non si apre.
          <section className="riquadro" aria-labelledby="titolo-nuova">
            <h2 id="titolo-nuova">
              <Icon name="aggiungi" /> {nameOf(catalog.data.tipi, tipo)}: nuova voce
            </h2>
            <Notice kind="info">
              <p>
                Le DAT le esprime la persona maggiorenne (legge 219/2017, art. 4, comma 1): il
                paziente è minorenne, e le DAT non si registrano.
              </p>
            </Notice>
          </section>
        ) : (
          <NewEntryForm
            key={tipo}
            patientId={id!}
            tipo={tipo}
            catalog={catalog.data}
            problems={problemList}
            representatives={p.rappresentanti ?? []}
            procedures={procedures.data?.voci ?? []}
            onSaved={refresh}
          />
        ))}
      <section className="riquadro" aria-labelledby="titolo-voci">
        <h2 id="titolo-voci">{PLURAL[tipo]}</h2>
        {list.loading && !list.data && <Loading what="voci" />}
        {list.error?.status === 403 ? (
          <p className="tenue">Voci cliniche: non visibili con il tuo ruolo.</p>
        ) : (
          <ErrorMessage error={list.error} />
        )}
        {list.data && list.data.voci.length === 0 && <p className="tenue">Nessuna voce.</p>}
        {list.data && list.data.voci.length > 0 && (
          <ul className="voci">
            {list.data.voci.map((e) => (
              <EntryItem
                key={e.id}
                entry={e}
                patientId={id!}
                catalog={catalog.data}
                problems={problemList}
                procedures={procedures.data?.voci}
                canWrite={list.data!.puoScrivere}
                onChanged={refresh}
                // Dal codice proposto per la nota del diario al problema nuovo (D446).
                onProposedProblem={(c) =>
                  setParams({ tipo: 'problema' }, { replace: true, state: { propostaIcd9: c } })
                }
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** Il codice proposto da una nota del diario, che apre il problema nuovo (D446). */
interface ProposedProblemState {
  propostaIcd9?: ChosenCode;
}

/** La proposta dei codici è accesa nello studio (Strumenti › Studio, D446). */
function useCodeProposalsOn(): boolean {
  const session = useOptionalSession();
  return session?.state.status === 'ready' && session.state.me.propostaCodici === true;
}

/**
 * «Proponi i codici» nel modulo del problema (D446): dalle parole della descrizione, il codice
 * scelto entra nel campo, e il problema nasce quando il medico lo salva.
 */
function ProblemCodeProposals({
  patientId,
  text,
  useLabel,
  onUse,
}: {
  patientId: string;
  text: string;
  useLabel: string;
  onUse: (c: ChosenCode) => void;
}) {
  const codes = useCodeProposals(patientId);
  const [open, setOpen] = useState(false);
  const [empty, setEmpty] = useState(false);
  return (
    <div className="proposta-codici">
      <button
        type="button"
        className="pulsante pulsante-piatto"
        aria-expanded={open}
        onClick={() => {
          if (open) return setOpen(false);
          setEmpty(!text.trim());
          if (!text.trim()) return;
          setOpen(true);
          void codes.propose({ testo: text.trim() });
        }}
      >
        <Icon name="cerca" /> <span>{open ? 'Chiudi i codici proposti' : 'Proponi i codici'}</span>
        {!open && (
          <>
            {' '}
            <span className="visivamente-nascosto">dalla descrizione</span>
          </>
        )}
      </button>
      {empty && !text.trim() && (
        <p className="aiuto" role="status">
          Scrivi prima la descrizione: i codici si propongono dalle sue parole.
        </p>
      )}
      {open && (
        <CodeProposalsPanel
          proposals={codes}
          heading="Descrizione del problema"
          useLabel={useLabel}
          onUse={(c) => {
            setOpen(false);
            onUse(c);
          }}
          after="Il codice scelto entra nel campo; il problema nasce quando lo salvi."
        />
      )}
    </div>
  );
}

function NewEntryForm({
  patientId,
  tipo,
  catalog,
  problems,
  representatives,
  procedures,
  onSaved,
}: {
  patientId: string;
  tipo: EntryType;
  catalog: Catalog;
  problems: Entry[];
  /** Chi rappresenta il paziente oggi, per «Espresso da» del consenso (D421). */
  representatives: Representative[];
  /** Le procedure del paziente, a cui il consenso può riferirsi (D421). */
  procedures: Entry[];
  onSaved: () => void;
}) {
  const today = studioToday();
  // Quello che si sta scrivendo resta ricordato per paziente e tipo, come la ricetta (D68, D129).
  const [f, setF, resetF] = usePersistentState<Record<string, string | boolean>>(
    `bozza-voce-${patientId}-${tipo}`,
    {
      data: today,
      stato: 'attivo',
      contatto: 'studio',
      sezione: 'familiare',
      fattore: catalog.fattori[0] ?? '',
      categoria: 'diagnosi',
      natura: 'allergia',
      capacita: catalog.capacitaMotorie[0]?.chiave ?? '',
      statoProcedura: 'conclusa',
      attivita: 'terapia',
      statoRete: 'in_corso',
    },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState(false);
  // La copia delle DAT o il consenso firmato (D421): non resta nella bozza, si sceglie di nuovo.
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [fileInput, setFileInput] = useState(0);
  // Le reti di patologia dal catalogo della regione dello studio (D309), se c'è.
  const networks = useApi<{
    stato: string;
    nota: string;
    reti: { codice: string; nome: string }[];
    nomi: string[];
  }>(tipo === 'rete_di_patologia' ? '/api/voci-cliniche/reti-di-patologia' : null);
  // Le visite e i ricoveri del paziente, per dire dove è avvenuto l'intervento.
  const encounters = useApi<EntryList>(
    tipo === 'procedura' ? `/api/pazienti/${patientId}/voci?tipo=ricovero&annullate=no` : null,
  );
  const fid = (k: string) => `nuova-${k}`;
  const set = (k: string, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const codesOn = useCodeProposalsOn();
  // Il codice proposto da una nota del diario (D446): entra nel problema nuovo, con le parole del
  // medico come descrizione se è ancora vuota; il problema nasce solo quando lo salva.
  const location = useLocation();
  const navigate = useNavigate();
  const proposed = (location.state as ProposedProblemState | null)?.propostaIcd9;
  useEffect(() => {
    if (tipo !== 'problema' || !proposed) return;
    setF((x) => ({
      ...x,
      categoria: 'diagnosi',
      classificazione: 'ICD-9-CM',
      codice: proposed.code,
      codiceIcd9: '',
      descrizione:
        typeof x.descrizione === 'string' && x.descrizione.trim()
          ? x.descrizione
          : proposed.description,
    }));
    // Solo all'arrivo dalla nota: lo stato del percorso si toglie subito.
    void navigate({ search: location.search }, { replace: true, state: null });
    document.getElementById(fid('codice'))?.focus();
  }, [proposed]);
  const str = (k: string) => {
    const v = f[k];
    return typeof v === 'string' ? v : '';
  };
  // I problemi scelti (D315): solo quelli che il paziente ha ancora, se la bozza è vecchia.
  const linked = str('problemi')
    .split(',')
    .filter((x) => x && problems.some((p) => p.id === x));
  // ICD-10-IM (D311): l'elenco in uso alla data della voce; per difetto dal giorno del decreto.
  const entryDate = str('data') || today;
  const datasets = useApi<{ versioni: DatasetVersion[] }>(
    tipo === 'problema' ? `/api/banche-dati${query({ data: entryDate })}` : null,
  );
  const icd10imInUse = datasets.data?.versioni.some((v) => v.kind === 'diagnosi_icd10im') ?? false;
  const chosen = str('classificazione');
  const classification: Classification =
    chosen === 'ICD-9-CM' || chosen === 'ICD-10-IM'
      ? chosen
      : icd10imInUse && entryDate >= catalog.icd10imDal
        ? 'ICD-10-IM'
        : 'ICD-9-CM';
  const value = (k: string) => str(k).trim() || undefined;
  // Il gruppo sanguigno si sceglie da due elenchi (D420).
  const bloodGroup = tipo === 'esame_laboratorio' && f.gruppoSanguigno === true;
  // I test dello screening scelto (D420).
  const screeningTests =
    catalog.programmiScreening.find((p) => p.chiave === str('programma'))?.test ?? [];
  // Accessi a domicilio (D353): con il contatto «A domicilio» le ore, l'assistenza e le voci.
  const homeVisit = tipo === 'diario' && str('contatto') === 'domicilio';
  const homeCare = useApi<HomeCareCatalog>(homeVisit ? '/api/cure-domiciliari/catalogo' : null);
  const careItems = (homeCare.data?.voci ?? []).filter((v) => v.assistenza === str('assistenza'));
  // Vaccinazione antinfluenzale (D354): stagione e categoria dal catalogo dello studio.
  const flu = useApi<InfluenzaCatalog>(
    tipo === 'vaccinazione' ? '/api/antinfluenzale/catalogo' : null,
  );
  const fluSeason = flu.data?.stagioni.find((s) => s.stagione === str('stagione'));
  const fluCategory = fluSeason?.categorie.find((c) => c.codice === str('categoria_influenza'));
  /** I numeri della storia ostetrica scritti, per codice LOINC; nessuno se sono tutti vuoti (D310). */
  const pregnancyCounts = () => {
    const counts = Object.fromEntries(
      (catalog.conteggiGravidanze ?? []).flatMap((c) => {
        const v = value(`conteggio-${c.chiave}`);
        return v === undefined ? [] : [[c.chiave, Number(v)]];
      }),
    );
    return Object.keys(counts).length ? counts : undefined;
  };
  // Il fattore è il fumo: allora serve anche «Fuma adesso», codificato per il SIAP (D284).
  const smoking =
    (str('fattore') === 'altro' ? str('altroFattore') : str('fattore')).trim().toLowerCase() ===
    'fumo';

  function body() {
    const common = {
      tipo,
      data: str('data'),
      note: value('note'),
      riservata: f.riservata === true || undefined,
      oscurata: f.oscurata === true || undefined,
      promemoria: value('promemoria'),
      // I problemi collegati, scelti fra quelli del paziente (D315).
      problemi: tipo !== 'problema' && linked.length ? linked : undefined,
    };
    switch (tipo) {
      case 'problema': {
        // L'organo mancante ha il codice del dizionario ufficiale; il resto la classificazione
        // scelta, con il codice ICD-9-CM per le uscite se è ICD-10-IM (D311).
        const organ = str('categoria') === 'organo_mancante';
        return {
          ...common,
          descrizione: str('descrizione'),
          categoria: str('categoria') || undefined,
          codice: organ ? value('organo') : value('codice'),
          classificazione: organ ? undefined : classification,
          codiceIcd9: !organ && classification === 'ICD-10-IM' ? value('codiceIcd9') : undefined,
          stato: str('stato'),
          dal: value('dal'),
          risoltoIl: str('stato') === 'risolto' ? value('risoltoIl') : undefined,
          quesitoAperto: f.quesitoAperto === true || undefined,
          cronico: f.cronico === true || undefined,
        };
      }
      case 'diario':
        return {
          ...common,
          contatto: str('contatto'),
          testo: str('testo'),
          // Le voci scelte dell'assistenza scelta: quelle di un'altra assistenza non partono.
          accesso: homeVisit
            ? {
                inizio: str('inizio'),
                fine: str('fine'),
                assistenza: value('assistenza') ?? null,
                voci: value('assistenza')
                  ? careItems.filter((v) => f[`voce-${v.codice}`] === true).map((v) => v.codice)
                  : undefined,
              }
            : undefined,
        };
      case 'anamnesi': {
        const family = str('sezione') === 'familiare';
        const age = family ? value('etaEsordio') : undefined;
        return {
          ...common,
          sezione: str('sezione'),
          testo: str('testo'),
          parente: family ? value('parente') : undefined,
          codice: family ? value('codiceFamiliare') : undefined,
          etaEsordio: age === undefined ? undefined : Number(age),
          conteggi: str('sezione') === 'gravidanze' ? pregnancyCounts() : undefined,
        };
      }
      case 'allergia':
        return {
          ...common,
          sostanza: str('sostanza'),
          reazione: value('reazione'),
          daFarmaco: f.daFarmaco === true || undefined,
          natura: str('natura') || undefined,
          agente: value('agente'),
          // Il codice vale solo con l'agente (o con la reazione da farmaco).
          codiceAgente:
            value('agente') !== undefined || f.daFarmaco === true
              ? value('codiceAgente')
              : undefined,
          criticita: value('criticita'),
        };
      case 'capacita_motoria':
        return { ...common, capacita: str('capacita') };
      case 'stile_di_vita':
        return {
          ...common,
          fattore: str('fattore') === 'altro' ? str('altroFattore') : str('fattore'),
          ...(str('valore').trim() ? { valore: str('valore') } : {}),
          ...(smoking && str('fumo') ? { fumo: str('fumo') } : {}),
        };
      case 'esame_obiettivo':
        return {
          ...common,
          testo: str('testo'),
          scala: value('scala'),
          punteggio: value('punteggio'),
        };
      case 'vaccinazione': {
        const dose = value('dose');
        return {
          ...common,
          vaccino: str('vaccino'),
          lotto: value('lotto'),
          dose: dose === undefined ? undefined : Number(dose),
          campagna: value('campagna'),
          aic: value('aic'),
          stagione: value('stagione'),
          // Una chiave sua: «categoria» nel modulo è quella dei problemi, con «diagnosi» per difetto.
          categoria: value('stagione') ? value('categoria_influenza') : undefined,
        };
      }
      case 'esame_laboratorio':
        // Il gruppo sanguigno (D420): un esame con il codice LOINC 882-1 e il valore in parole.
        if (bloodGroup)
          return {
            ...common,
            esame: BLOOD_GROUP_EXAM,
            valore: bloodGroupValue(str('abo') as AboGroup, str('rh') as RhFactor),
            codiceLoinc: BLOOD_GROUP_LOINC,
          };
        return {
          ...common,
          esame: str('esame'),
          valore: str('valore'),
          unita: value('unita'),
          minimo: value('minimo'),
          massimo: value('massimo'),
          intervallo: value('intervallo'),
          codicePrestazione: value('codicePrestazione'),
          codiceLoinc: value('codiceLoinc'),
        };
      case 'dispositivo':
        return {
          ...common,
          codiceCnd: str('codiceCnd'),
          descrizione: value('descrizione'),
          dal: value('dal'),
        };
      case 'ricovero':
        return {
          ...common,
          tipoIncontro: str('tipoIncontro'),
          struttura: value('struttura'),
          al: value('al'),
          motivo: value('motivo'),
        };
      case 'procedura': {
        const ongoing = str('statoProcedura') === 'in_corso';
        return {
          ...common,
          descrizione: str('descrizione'),
          codice: value('codice'),
          stato: str('statoProcedura'),
          al: ongoing ? undefined : value('al'),
          codiceDiagnosi: value('codiceDiagnosi'),
          diagnosi: value('diagnosi'),
          ricovero: value('ricovero'),
          struttura: value('struttura'),
        };
      }
      case 'piano_di_cura':
        return {
          ...common,
          attivita: str('attivita'),
          descrizione: str('descrizione'),
          codice: str('attivita') === 'visita' ? value('tipoIncontro') : value('codice'),
          dal: str('prevista'),
          al: value('previstaAl'),
        };
      case 'donazione_organi':
        return { ...common, scelta: str('scelta'), dove: value('dove') };
      case 'rete_di_patologia': {
        const closed = str('statoRete') === 'conclusa' || str('statoRete') === 'interrotta';
        return {
          ...common,
          rete: str('rete'),
          codiceRete: value('codiceRete'),
          dal: value('dal'),
          stato: str('statoRete'),
          al: closed ? value('al') : undefined,
        };
      }
      case 'screening':
        return {
          ...common,
          programma: str('programma'),
          test: str('test'),
          nomeTest: str('test') === 'approfondimento' ? value('nomeTest') : undefined,
          esito: value('esito'),
        };
      case 'lavoro': {
        const other = str('assicurato') === 'altro';
        return {
          ...common,
          datore: str('datore'),
          dal: value('dal'),
          al: value('al'),
          assicurato: str('assicurato'),
          assicuratoAltro: other ? value('assicuratoAltro') : undefined,
          via: value('via'),
          civico: value('civico'),
          cap: value('cap'),
          comune: value('comune'),
          settore: value('settore'),
          sottosettore: value('sottosettore'),
          mansione: value('mansione'),
          esposizioni: value('esposizioni'),
        };
      }
      case 'dat': {
        // Con la revoca niente fiduciario (art. 4).
        const expressed = str('attoDat') !== 'revocate';
        return {
          ...common,
          atto: str('attoDat'),
          forma: str('formaDat'),
          reperibili: value('reperibili'),
          fiduciarioCognome: expressed ? value('fiduciarioCognome') : undefined,
          fiduciarioNome: expressed ? value('fiduciarioNome') : undefined,
          fiduciarioTelefono: expressed ? value('fiduciarioTelefono') : undefined,
          fiduciarioEmail: expressed ? value('fiduciarioEmail') : undefined,
          fiduciarioAccetta: expressed && f.fiduciarioAccetta === true ? true : undefined,
        };
      }
      case 'consenso_informato':
        return {
          ...common,
          trattamento: str('trattamento'),
          esito: str('esitoConsenso'),
          modo: str('modoConsenso'),
          espressoDa: value('espressoDa'),
          rinunciaInformazioni: f.rinunciaInformazioni === true || undefined,
          // Solo una procedura che il paziente ha ancora, se la bozza è vecchia.
          procedura: procedures.some((x) => x.id === str('proceduraCollegata'))
            ? str('proceduraCollegata')
            : undefined,
        };
      default:
        return common;
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const payload: Record<string, unknown> = { ...body() };
      // Il documento si legge adesso: tipo e dimensione li ricontrolla il servizio (D421).
      if (documentFile && (tipo === 'dat' || tipo === 'consenso_informato'))
        payload[tipo === 'dat' ? 'copia' : 'documento'] = await readAttachment(documentFile);
      await api(`/api/pazienti/${patientId}/voci`, { method: 'POST', body: payload });
      resetF();
      setDocumentFile(null);
      setFileInput((n) => n + 1);
      setDone(true);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  const input = (k: string, label: string, props: Record<string, unknown> = {}) => (
    <div className={`campo${props.stretto ? ' campo-stretto' : ''}`}>
      <label htmlFor={fid(k)}>{label}</label>
      <input
        id={fid(k)}
        value={str(k)}
        onChange={(e) => set(k, e.target.value)}
        {...Object.fromEntries(Object.entries(props).filter(([p]) => p !== 'stretto'))}
      />
    </div>
  );
  const area = (k: string, label: string, required = true) => (
    <div className="campo">
      <label htmlFor={fid(k)}>{label}</label>
      <textarea
        id={fid(k)}
        rows={4}
        required={required}
        value={str(k)}
        onChange={(e) => set(k, e.target.value)}
      />
    </div>
  );
  const check = (k: string, label: string) => (
    <div className="casella">
      <input
        id={fid(k)}
        type="checkbox"
        checked={f[k] === true}
        onChange={(e) => set(k, e.target.checked)}
      />
      <label htmlFor={fid(k)}>{label}</label>
    </div>
  );
  const select = (
    k: string,
    label: string,
    options: { chiave: string; nome: string }[],
    props: { empty?: string; required?: boolean; onPick?: (value: string) => void } = {},
  ) => (
    <div className="campo">
      <label htmlFor={fid(k)}>{label}</label>
      <select
        id={fid(k)}
        value={str(k)}
        required={props.required}
        onChange={(e) => {
          set(k, e.target.value);
          props.onPick?.(e.target.value);
        }}
      >
        {props.empty !== undefined && <option value="">{props.empty}</option>}
        {options.map((o) => (
          <option key={o.chiave} value={o.chiave}>
            {o.nome}
          </option>
        ))}
      </select>
    </div>
  );

  // Il documento della voce (D421): un file, che il servizio ricontrolla.
  const documentInput = (label: string) => (
    <div className="campo">
      <label htmlFor={fid('documento')}>{label}</label>
      <input
        key={fileInput}
        id={fid('documento')}
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        aria-describedby={fid('documento-aiuto')}
        onChange={(e) => setDocumentFile(e.target.files?.[0] ?? null)}
      />
      <p className="aiuto" id={fid('documento-aiuto')}>
        PDF, JPEG o PNG, fino a {ATTACHMENT_MAX_MB} MB; altri documenti si aggiungono dalla voce.
      </p>
    </div>
  );

  return (
    <form className="riquadro" onSubmit={(e) => void submit(e)} aria-labelledby="titolo-nuova">
      <h2 id="titolo-nuova">
        <Icon name="aggiungi" /> {nameOf(catalog.tipi, tipo)}: nuova voce
      </h2>
      <fieldset disabled={busy}>
        <legend className="visivamente-nascosto">Dati della voce</legend>
        <div className="campi-in-riga">
          {input(
            'data',
            tipo === 'ricovero' || tipo === 'procedura'
              ? 'Dal'
              : tipo === 'donazione_organi'
                ? 'Data della dichiarazione'
                : tipo === 'screening'
                  ? 'Data del test'
                  : tipo === 'lavoro'
                    ? 'Registrato il'
                    : tipo === 'dat'
                      ? 'Data delle DAT o della revoca'
                      : tipo === 'consenso_informato'
                        ? 'Data del consenso'
                        : 'Data',
            { type: 'date', required: true, max: today, stretto: true },
          )}
          {tipo === 'diario' && select('contatto', 'Tipo di contatto', catalog.contatti)}
          {homeVisit && (
            <>
              {input('inizio', 'Ora di inizio', { type: 'time', required: true, stretto: true })}
              {input('fine', 'Ora di fine', { type: 'time', required: true, stretto: true })}
            </>
          )}
          {tipo === 'anamnesi' && select('sezione', 'Sezione', catalog.sezioniAnamnesi)}
        </div>
        {tipo === 'problema' && (
          <>
            <div className="campi-in-riga">
              {select('categoria', 'Che cosa', catalog.categorieProblema)}
              {str('categoria') === 'organo_mancante' &&
                select(
                  'organo',
                  'Organo mancante',
                  catalog.organiMancanti.map((o) => ({
                    chiave: o.codice,
                    nome: `${o.nome} (${o.codice})`,
                  })),
                  {
                    empty: 'Scegli dall’elenco ufficiale',
                    required: true,
                    // La descrizione, se è ancora vuota, è il nome dell'organo.
                    onPick: (code) => {
                      const organ = catalog.organiMancanti.find((o) => o.codice === code);
                      if (organ && !str('descrizione')) set('descrizione', organ.nome);
                    },
                  },
                )}
            </div>
            {/* ICD-10-IM (D311): la scelta c'è quando l'elenco è in uso alla data della voce. */}
            {str('categoria') !== 'organo_mancante' &&
              (icd10imInUse || classification === 'ICD-10-IM') && (
                <fieldset className="scelta-in-riga">
                  <legend>Classificazione del codice</legend>
                  {(['ICD-9-CM', 'ICD-10-IM'] as const).map((c) => (
                    <div className="casella" key={c}>
                      <input
                        id={fid(`classificazione-${c}`)}
                        type="radio"
                        name="classificazione"
                        checked={classification === c}
                        // Un codice dell'altra classificazione non vale più: si riscrive.
                        onChange={() =>
                          setF((x) => ({ ...x, classificazione: c, codice: '', codiceIcd9: '' }))
                        }
                      />
                      <label htmlFor={fid(`classificazione-${c}`)}>{c}</label>
                    </div>
                  ))}
                </fieldset>
              )}
            <div className="campi-in-riga">
              {input('descrizione', 'Descrizione', { required: true, maxLength: 300 })}
              {str('categoria') !== 'organo_mancante' &&
                input('codice', `Codice ${classification}`, {
                  className: 'codice',
                  maxLength: 10,
                  stretto: true,
                  'aria-describedby': fid('codice-aiuto'),
                })}
            </div>
            {str('categoria') !== 'organo_mancante' && classification === 'ICD-9-CM' && (
              <>
                <p className="aiuto" id={fid('codice-aiuto')}>
                  Facoltativo; nel formato ICD-9-CM, per esempio 401.9 o V17.3.
                </p>
                <DiagnosisCodeInfo code={str('codice')} />
                {codesOn && (
                  <ProblemCodeProposals
                    patientId={patientId}
                    text={str('descrizione')}
                    useLabel="Usa questo codice"
                    onUse={(c) => set('codice', c.code)}
                  />
                )}
                <DiagnosisSearch
                  onPick={(d) => {
                    set('codice', d.code);
                    // La descrizione, se è ancora vuota, è il titolo della classificazione.
                    if (!str('descrizione')) set('descrizione', d.description);
                  }}
                />
              </>
            )}
            {str('categoria') !== 'organo_mancante' && classification === 'ICD-10-IM' && (
              <>
                <p className="aiuto" id={fid('codice-aiuto')}>
                  Facoltativo; nel formato ICD-10-IM, per esempio I10 o E11.9.
                </p>
                <DiagnosisSearch
                  classification="ICD-10-IM"
                  date={entryDate}
                  onPick={(d) => {
                    set('codice', d.code);
                    if (!str('descrizione')) set('descrizione', d.description);
                  }}
                />
                <Icd10imCodeInfo
                  code={str('codice')}
                  date={entryDate}
                  onPickIcd9={(e) => set('codiceIcd9', e.code)}
                />
                <div className="campi-in-riga">
                  {/* Non stretto, come il codice LOINC: l'etichetta lunga resta su una riga. */}
                  {input('codiceIcd9', 'Codice ICD-9-CM per il Profilo e i certificati', {
                    className: 'codice',
                    maxLength: 10,
                    'aria-describedby': fid('codice-icd9-aiuto'),
                  })}
                </div>
                <p className="aiuto" id={fid('codice-icd9-aiuto')}>
                  Profilo Sanitario Sintetico, SIAP e certificati vogliono ancora ICD-9-CM: lo
                  scegli tu, anche fra quelli della tabella di transcodifica.
                </p>
                <DiagnosisCodeInfo code={str('codiceIcd9')} />
                {codesOn && (
                  <ProblemCodeProposals
                    patientId={patientId}
                    text={str('descrizione')}
                    useLabel="Usa per il Profilo e i certificati"
                    onUse={(c) => set('codiceIcd9', c.code)}
                  />
                )}
                <DiagnosisSearch
                  label="Cerca il codice ICD-9-CM per descrizione"
                  onPick={(d) => set('codiceIcd9', d.code)}
                />
              </>
            )}
            <fieldset className="scelta-in-riga">
              <legend>Stato</legend>
              {/* Sei stati, scelti dal medico (D313). */}
              {(catalog?.statiProblema ?? []).map((s) => (
                <div className="casella" key={s.chiave}>
                  <input
                    id={fid(`stato-${s.chiave}`)}
                    type="radio"
                    name="stato"
                    checked={str('stato') === s.chiave}
                    onChange={() => set('stato', s.chiave)}
                  />
                  <label htmlFor={fid(`stato-${s.chiave}`)}>{s.nome}</label>
                </div>
              ))}
            </fieldset>
            <div className="campi-in-riga">
              {input('dal', 'Inizio', { type: 'date', max: today, stretto: true })}
              {str('stato') === 'risolto' &&
                input('risoltoIl', 'Risolto il', {
                  type: 'date',
                  max: today,
                  required: true,
                  stretto: true,
                })}
            </div>
            {check('quesitoAperto', 'Quesito diagnostico aperto')}
            {check('cronico', 'Patologia cronica: va nel Profilo sanitario sintetico')}
          </>
        )}
        {tipo === 'diario' && (
          <EmphasisArea
            id={fid('testo')}
            label="Testo"
            required
            value={str('testo')}
            onChange={(v) => set('testo', v)}
          />
        )}
        {homeVisit && (
          <fieldset>
            <legend>Accesso a domicilio da rendicontare</legend>
            <ErrorMessage error={homeCare.error} />
            {homeCare.data && (
              <>
                {select(
                  'assistenza',
                  'Assistenza',
                  homeCare.data.assistenze.map((a) => ({
                    chiave: a.codice,
                    nome: `${a.nome} (${a.codice})`,
                  })),
                  { empty: 'Nessun programma di assistenza' },
                )}
                {careItems.map((v) =>
                  check(
                    `voce-${v.codice}`,
                    `${v.descrizione}${v.compenso ? `: ${money(Number(v.compenso))}` : ''} (${v.fonte})`,
                  ),
                )}
                <p className="aiuto">
                  Le ore e le voci vanno nel riepilogo del mese degli accessi a domicilio; il testo
                  della nota no. Voci e compensi: {homeCare.data.atti.join('; ')}.
                </p>
              </>
            )}
          </fieldset>
        )}
        {tipo === 'anamnesi' && area('testo', 'Testo')}
        {tipo === 'anamnesi' && str('sezione') === 'gravidanze' && (
          <fieldset>
            <legend>Numeri della storia ostetrica (facoltativi)</legend>
            <div className="campi-in-riga">
              {(catalog.conteggiGravidanze ?? []).map((c) => (
                <Fragment key={c.chiave}>
                  {input(`conteggio-${c.chiave}`, c.nome, {
                    type: 'number',
                    min: 0,
                    // Lo stesso limite del servizio: due cifre (D310).
                    max: 99,
                    step: 1,
                    inputMode: 'numeric',
                    stretto: true,
                    'aria-describedby': fid('conteggi-aiuto'),
                  })}
                </Fragment>
              ))}
            </div>
            <p className="aiuto" id={fid('conteggi-aiuto')}>
              Solo quelli che si sanno: vanno nel Profilo sanitario sintetico con il loro codice. Il
              programma non li somma e non li confronta.
            </p>
          </fieldset>
        )}
        {tipo === 'anamnesi' && str('sezione') === 'familiare' && (
          <>
            <div className="campi-in-riga">
              {select('parente', 'Parente', catalog.parenti, { empty: 'Non indicato' })}
              {input('codiceFamiliare', 'Patologia in ICD-9-CM', {
                className: 'codice',
                maxLength: 10,
                stretto: true,
              })}
              {input('etaEsordio', 'Età all’esordio', {
                type: 'number',
                min: 0,
                max: 130,
                stretto: true,
              })}
            </div>
            <p className="aiuto">
              Per il Profilo sanitario sintetico servono il parente e il codice della patologia.
            </p>
            <DiagnosisCodeInfo code={str('codiceFamiliare')} />
            <DiagnosisSearch
              label="Cerca la patologia per descrizione"
              onPick={(d) => set('codiceFamiliare', d.code)}
            />
          </>
        )}
        {tipo === 'allergia' && (
          <>
            <fieldset className="scelta-in-riga">
              <legend>Allergia o intolleranza</legend>
              {catalog.nature.map((n) => (
                <div className="casella" key={n.chiave}>
                  <input
                    id={fid(`natura-${n.chiave}`)}
                    type="radio"
                    name="natura"
                    checked={str('natura') === n.chiave}
                    onChange={() => set('natura', n.chiave)}
                  />
                  <label htmlFor={fid(`natura-${n.chiave}`)}>{n.nome}</label>
                </div>
              ))}
            </fieldset>
            <div className="campi-in-riga">
              {input('sostanza', 'Sostanza o farmaco', { required: true, maxLength: 200 })}
              {input('reazione', 'Reazione', { maxLength: 500 })}
            </div>
            {check('daFarmaco', 'Reazione avversa a un farmaco')}
            <div className="campi-in-riga">
              {select('agente', 'Agente', catalog.agenti, {
                empty: f.daFarmaco === true ? 'Farmaco' : 'Non indicato',
                onPick: () => set('codiceAgente', ''),
              })}
              {(str('agente') === 'farmaco' || (f.daFarmaco === true && !str('agente'))) &&
                input('codiceAgente', 'AIC o ATC del farmaco', {
                  className: 'codice',
                  maxLength: 20,
                  stretto: true,
                  'aria-describedby': fid('agente-aiuto'),
                })}
              {str('agente') !== '' &&
                str('agente') !== 'farmaco' &&
                select(
                  'codiceAgente',
                  'Allergene',
                  catalog.allergeni.map((a) => ({
                    chiave: a.codice,
                    nome: `${a.nome} (${a.codice})`,
                  })),
                  { empty: 'Non nell’elenco ufficiale' },
                )}
              {select('criticita', 'Criticità', catalog.criticita, { empty: 'Non indicata' })}
            </div>
            <p className="aiuto" id={fid('agente-aiuto')}>
              Il codice serve al Profilo sanitario sintetico: per un farmaco l’AIC (9 cifre) o l’ATC
              (per esempio J01CA04); per gli altri agenti, l’elenco ufficiale degli allergeni.
            </p>
          </>
        )}
        {tipo === 'capacita_motoria' && (
          <div className="campi-in-riga">
            {select('capacita', 'Capacità motoria', catalog.capacitaMotorie)}
          </div>
        )}
        {tipo === 'stile_di_vita' && (
          <div className="campi-in-riga">
            {select('fattore', 'Fattore', [
              ...catalog.fattori.map((x) => ({ chiave: x, nome: x })),
              { chiave: 'altro', nome: 'Altro fattore' },
            ])}
            {str('fattore') === 'altro' &&
              input('altroFattore', 'Quale fattore', { required: true, maxLength: 100 })}
            {/* Il fumo codificato, come lo chiede il SIAP (D284); il testo resta per i dettagli. */}
            {smoking &&
              select(
                'fumo',
                'Fuma adesso',
                [
                  { chiave: 'yes', nome: 'Sì' },
                  { chiave: 'no', nome: 'No' },
                  { chiave: 'unknown', nome: 'Non noto' },
                ],
                { empty: 'Scegli', required: true },
              )}
            {input('valore', smoking ? 'Com’è (facoltativo)' : 'Com’è', {
              required: !smoking,
              maxLength: 300,
            })}
          </div>
        )}
        {tipo === 'esame_obiettivo' && (
          <>
            {area('testo', 'Esame obiettivo o valutazione')}
            <div className="campi-in-riga">
              {input('scala', 'Scheda o scala di valutazione', { maxLength: 100 })}
              {input('punteggio', 'Punteggio', { maxLength: 50, stretto: true })}
            </div>
          </>
        )}
        {tipo === 'vaccinazione' && (
          <>
            <div className="campi-in-riga">
              {input('vaccino', 'Vaccino', {
                required: true,
                maxLength: 200,
                'aria-describedby': fid('vaccino-aiuto'),
              })}
              {input('lotto', 'Lotto', { className: 'codice', maxLength: 50, stretto: true })}
              {input('dose', 'Numero della dose', {
                type: 'number',
                min: 1,
                max: catalog.limiti.doseVaccino,
                step: 1,
                stretto: true,
              })}
            </div>
            <div className="campi-in-riga">
              {input('aic', 'AIC del vaccino (dalla banca dati)', {
                className: 'codice',
                maxLength: 9,
                inputMode: 'numeric',
                stretto: true,
                'aria-describedby': fid('vaccino-aiuto'),
              })}
            </div>
            <CodeSearch
              label="Cerca il vaccino nella banca dati dei farmaci"
              fieldLabel="Vaccino, principio attivo, codice AIC o ATC (J07)"
              hint="Per esempio il nome commerciale o J07BB per i vaccini antinfluenzali."
              path="/api/farmaci"
              items={drugItems}
              onPick={(d) => {
                set('aic', d.codice);
                set('vaccino', d.nome);
                // Un vaccino antinfluenzale (ATC J07BB) propone la stagione della data, se c'è.
                const season = influenzaSeasonOf(str('data') || today);
                if (
                  d.dettaglio?.includes('ATC J07BB') &&
                  !str('stagione') &&
                  flu.data?.stagioni.some((s) => s.stagione === season)
                )
                  set('stagione', season);
              }}
            />
            <p className="aiuto" id={fid('vaccino-aiuto')}>
              Scelto dalla banca dati, il vaccino ha l’AIC e l’ATC, che il Profilo sanitario
              sintetico scrive in codice; deve essere un vaccino (ATC J07). Senza AIC resta il nome
              come sul certificato vaccinale. La data è quella della somministrazione; con il
              promemoria si ricorda la dose successiva.
            </p>
            <div className="campi-in-riga">
              {input('campagna', 'Campagna vaccinale', { maxLength: 200 })}
            </div>
            <ErrorMessage error={flu.error} />
            {flu.data && (
              <>
                <div className="campi-in-riga">
                  {select(
                    'stagione',
                    'Stagione antinfluenzale',
                    flu.data.stagioni.map((s) => ({ chiave: s.stagione, nome: s.stagione })),
                    {
                      empty: 'Nessuna',
                      onPick: (v) => {
                        if (!v) set('categoria_influenza', '');
                      },
                    },
                  )}
                  {fluSeason && (
                    <div className="campo">
                      <label htmlFor={fid('categoria_influenza')}>Categoria</label>
                      <select
                        id={fid('categoria_influenza')}
                        value={str('categoria_influenza')}
                        aria-describedby={fid('categoria-influenza-aiuto')}
                        onChange={(e) => set('categoria_influenza', e.target.value)}
                      >
                        <option value="">Non scelta</option>
                        {fluSeason.gruppi.map((g) => (
                          <optgroup key={g.codice} label={g.nome}>
                            {fluSeason.categorie
                              .filter((c) => c.gruppo === g.codice)
                              .map((c) => {
                                const name = `${c.lettera ? `${c.lettera}) ` : ''}${c.descrizione}`;
                                return (
                                  <option key={c.codice} value={c.codice}>
                                    {name.length > 90 ? `${name.slice(0, 89)}…` : name}
                                  </option>
                                );
                              })}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
                {fluCategory && (
                  <p className="aiuto">
                    {fluCategory.voce ? `${fluCategory.voce}: ` : ''}
                    {fluCategory.descrizione} ({fluCategory.fonte}).
                  </p>
                )}
                <p className="aiuto" id={fid('categoria-influenza-aiuto')}>
                  Con la stagione la vaccinazione entra nell’elenco dei vaccinati dell’archivio
                  (Archivio, «Vaccinazioni antinfluenzali»). La categoria la sceglie il medico fra
                  quelle della circolare della stagione: il programma non la propone.
                  {flu.data.elenco?.categoria_fino_a_anni != null &&
                    ` L’accordo della regione la chiede fino a ${flu.data.elenco.categoria_fino_a_anni} anni (${flu.data.elenco.fonte}).`}
                </p>
              </>
            )}
          </>
        )}
        {tipo === 'esame_laboratorio' && check('gruppoSanguigno', 'È il gruppo sanguigno')}
        {bloodGroup && (
          <>
            <div className="campi-in-riga">
              {select('abo', 'Gruppo ABO', catalog.gruppiSanguigni, {
                empty: 'Scegli',
                required: true,
              })}
              {select('rh', 'Fattore Rh (D)', catalog.fattoriRh, {
                empty: 'Scegli',
                required: true,
              })}
            </div>
            <p className="aiuto">
              Si registra come esame, con il codice LOINC {BLOOD_GROUP_LOINC}: l’ultimo compare
              nell’intestazione della cartella. Nel Profilo sanitario sintetico si sceglie come gli
              altri esami.
            </p>
          </>
        )}
        {tipo === 'esame_laboratorio' && !bloodGroup && (
          <>
            <div className="campi-in-riga">
              {input('esame', 'Esame', { required: true, maxLength: 200 })}
              {input('valore', 'Valore', { required: true, maxLength: 100, stretto: true })}
              {input('unita', 'Unità di misura', { maxLength: 30, stretto: true })}
            </div>
            <fieldset>
              <legend>Intervallo di riferimento del laboratorio</legend>
              <div className="campi-in-riga">
                {input('minimo', 'Min.', {
                  inputMode: 'decimal',
                  maxLength: 20,
                  stretto: true,
                  'aria-describedby': fid('intervallo-aiuto'),
                })}
                {input('massimo', 'Max.', {
                  inputMode: 'decimal',
                  maxLength: 20,
                  stretto: true,
                  'aria-describedby': fid('intervallo-aiuto'),
                })}
                {input('intervallo', 'Oppure come è scritto sul referto', {
                  maxLength: 200,
                  'aria-describedby': fid('intervallo-aiuto'),
                })}
              </div>
            </fieldset>
            <p className="aiuto" id={fid('intervallo-aiuto')}>
              «Min.» e «Max.» sono numeri; un intervallo scritto in altro modo («&lt; 200»,
              «negativo») va nel testo. Un valore fuori dall’intervallo è segnato.
            </p>
            <div className="campi-in-riga">
              {input('codicePrestazione', 'Codice della prestazione (facoltativo)', {
                className: 'codice',
                maxLength: 40,
              })}
              {/* Largo come il codice della prestazione: l'etichetta resta su una riga e i due
                  campi stanno alla stessa altezza. */}
              {input('codiceLoinc', 'Codice LOINC (facoltativo)', {
                className: 'codice',
                maxLength: 12,
                'aria-describedby': fid('loinc-aiuto'),
              })}
            </div>
            <LoincUcumSearch
              onLoinc={(d) => {
                set('codiceLoinc', d.codice);
              }}
              onUnit={(u) => set('unita', u.codice)}
            />
            <p className="aiuto" id={fid('loinc-aiuto')}>
              Con il codice LOINC e un’unità UCUM il Profilo sanitario sintetico scrive l’esame in
              codice e il valore come numero.
            </p>
            <p className="aiuto">
              Per un referto con più esami c’è la pagina{' '}
              <Link to={`/pazienti/${patientId}/esami`}>Risultati degli esami</Link>.
            </p>
          </>
        )}
        {tipo === 'dispositivo' && (
          <>
            <div className="campi-in-riga">
              {input('codiceCnd', 'Codice CND', {
                className: 'codice',
                required: true,
                maxLength: 20,
                stretto: true,
                'aria-describedby': fid('cnd-aiuto'),
              })}
              {input('descrizione', 'Descrizione (facoltativa)', { maxLength: 500 })}
              {input('dal', 'Impianto o fornitura il', { type: 'date', max: today, stretto: true })}
            </div>
            <p className="aiuto" id={fid('cnd-aiuto')}>
              Il codice della Classificazione Nazionale dei Dispositivi medici, che il Profilo
              sanitario sintetico richiede. Se la data di impianto non si sa, resta vuota.
            </p>
            <CodeSearch
              label="Cerca il dispositivo nella classificazione CND"
              fieldLabel="Classificazione CND: parole del dispositivo o codice"
              hint="Per esempio «pacemaker bicamerale», «protesi anca» o J0101."
              path="/api/voci-cliniche/dispositivi"
              items={codedItems}
              onPick={(d) => {
                set('codiceCnd', d.codice);
                if (!str('descrizione')) set('descrizione', d.nome);
              }}
            />
          </>
        )}
        {tipo === 'ricovero' && (
          <>
            <div className="campi-in-riga">
              {select(
                'tipoIncontro',
                'Visita o ricovero',
                catalog.tipiIncontro.map((t) => ({ chiave: t.codice, nome: t.nome })),
                { empty: 'Scegli dall’elenco ufficiale', required: true },
              )}
              {input('struttura', 'Struttura', { maxLength: 200 })}
              {input('al', 'Al', { type: 'date', min: str('data'), max: today, stretto: true })}
            </div>
            <div className="campi-in-riga">{input('motivo', 'Motivo', { maxLength: 500 })}</div>
            <p className="aiuto">
              Visite e ricoveri già avvenuti, significativi per seguire il paziente; quelli da fare
              vanno nel piano di cura. Senza «Al», la visita è di un giorno.
            </p>
          </>
        )}
        {tipo === 'procedura' && (
          <>
            <div className="campi-in-riga">
              {input('descrizione', 'Intervento o procedura', { required: true, maxLength: 300 })}
              {input('codice', 'Codice ICD-9-CM della procedura', {
                className: 'codice',
                maxLength: 10,
                stretto: true,
              })}
            </div>
            <CodeSearch
              label="Cerca la procedura nella classificazione ICD-9-CM"
              fieldLabel="Procedure ICD-9-CM: parole della procedura o codice"
              hint="Per esempio «pace-maker», «sostituzione anca» o 81.51."
              path="/api/voci-cliniche/procedure"
              items={codedItems}
              onPick={(d) => {
                set('codice', d.codice);
                if (!str('descrizione')) set('descrizione', d.nome);
              }}
            />
            <div className="campi-in-riga">
              {select('statoProcedura', 'Stato', catalog.statiProcedura)}
              {str('statoProcedura') !== 'in_corso' &&
                input('al', 'Al', { type: 'date', min: str('data'), max: today, stretto: true })}
              {input('struttura', 'Struttura', { maxLength: 200 })}
            </div>
            <div className="campi-in-riga">
              {input('diagnosi', 'Diagnosi che l’ha motivata', { maxLength: 300 })}
              {input('codiceDiagnosi', 'Codice ICD-9-CM della diagnosi', {
                className: 'codice',
                maxLength: 10,
                stretto: true,
              })}
            </div>
            <DiagnosisCodeInfo code={str('codiceDiagnosi')} />
            <DiagnosisSearch
              label="Cerca la diagnosi per descrizione"
              onPick={(d) => {
                set('codiceDiagnosi', d.code);
                if (!str('diagnosi')) set('diagnosi', d.description);
              }}
            />
            {(encounters.data?.voci.length ?? 0) > 0 &&
              select(
                'ricovero',
                'Durante la visita o il ricovero',
                encounters.data!.voci.map((v) => ({
                  chiave: v.id,
                  nome: `${date(v.data)}: ${entrySummary(v, catalog)}`,
                })),
                { empty: 'Nessuno' },
              )}
          </>
        )}
        {tipo === 'piano_di_cura' && (
          <>
            <div className="campi-in-riga">
              {select('attivita', 'Che cosa', catalog.attivitaPiano, {
                onPick: () => set('codice', ''),
              })}
              {input('descrizione', 'Attività', { required: true, maxLength: 300 })}
            </div>
            {str('attivita') === 'terapia' && (
              <>
                <div className="campi-in-riga">
                  {input('codice', 'AIC del farmaco o del vaccino', {
                    className: 'codice',
                    required: true,
                    maxLength: 9,
                    inputMode: 'numeric',
                    stretto: true,
                  })}
                </div>
                <CodeSearch
                  label="Cerca il farmaco o il vaccino nella banca dati"
                  fieldLabel="Farmaco o vaccino, principio attivo, codice AIC o ATC"
                  hint="Il nome e l’ATC vengono dalla banca dati dei farmaci in vigore."
                  path="/api/farmaci"
                  items={drugItems}
                  onPick={(d) => {
                    set('codice', d.codice);
                    if (!str('descrizione')) set('descrizione', d.nome);
                  }}
                />
              </>
            )}
            {str('attivita') === 'visita' && (
              <div className="campi-in-riga">
                {select(
                  'tipoIncontro',
                  'Visita o ricovero',
                  catalog.tipiIncontro.map((t) => ({ chiave: t.codice, nome: t.nome })),
                  { empty: 'Scegli dall’elenco ufficiale', required: true },
                )}
              </div>
            )}
            {str('attivita') === 'esame' && (
              <>
                <div className="campi-in-riga">
                  {input('codice', 'Codice LOINC dell’esame', {
                    className: 'codice',
                    required: true,
                    maxLength: 12,
                    stretto: true,
                  })}
                </div>
                <LoincUcumSearch
                  onLoinc={(d) => {
                    set('codice', d.codice);
                    if (!str('descrizione')) set('descrizione', d.nome);
                  }}
                />
              </>
            )}
            {str('attivita') === 'procedura' && (
              <>
                <div className="campi-in-riga">
                  {input('codice', 'Codice ICD-9-CM della procedura (facoltativo)', {
                    className: 'codice',
                    maxLength: 10,
                    stretto: true,
                  })}
                </div>
                <CodeSearch
                  label="Cerca la procedura nella classificazione ICD-9-CM"
                  fieldLabel="Procedure ICD-9-CM: parole della procedura o codice"
                  hint="Per esempio «ecocardiografia» o 88.72."
                  path="/api/voci-cliniche/procedure"
                  items={codedItems}
                  onPick={(d) => {
                    set('codice', d.codice);
                    if (!str('descrizione')) set('descrizione', d.nome);
                  }}
                />
              </>
            )}
            <div className="campi-in-riga">
              {input('prevista', 'Prevista il (o dal)', {
                type: 'date',
                required: true,
                stretto: true,
              })}
              {input('previstaAl', 'Fino al (facoltativo)', {
                type: 'date',
                min: str('prevista'),
                stretto: true,
              })}
            </div>
            <p className="aiuto">
              Le attività ancora da fare. Quando è fatta, «Segna come fatta» la toglie dal piano di
              cura del Profilo.
            </p>
          </>
        )}
        {tipo === 'donazione_organi' && (
          <>
            <fieldset className="scelta-in-riga">
              <legend>Scelta del paziente</legend>
              {catalog.scelteDonazione.map((c) => (
                <div className="casella" key={c.chiave}>
                  <input
                    id={fid(`scelta-${c.chiave}`)}
                    type="radio"
                    name="scelta"
                    required
                    checked={str('scelta') === c.chiave}
                    onChange={() => set('scelta', c.chiave)}
                  />
                  <label htmlFor={fid(`scelta-${c.chiave}`)}>{c.nome}</label>
                </div>
              ))}
            </fieldset>
            <div className="campi-in-riga">
              {input('dove', 'Dove l’ha espressa', { maxLength: 200 })}
            </div>
            <p className="aiuto">
              Per esempio in Comune, all’azienda sanitaria o a un’associazione. Nel Profilo va
              l’ultima dichiarazione.
            </p>
          </>
        )}
        {tipo === 'rete_di_patologia' && (
          <>
            <div className="campi-in-riga">
              {(networks.data?.reti.length ?? 0) > 0
                ? select(
                    'codiceRete',
                    'Rete di patologia',
                    networks.data!.reti.map((r) => ({ chiave: r.codice, nome: r.nome })),
                    {
                      empty: 'Scegli dal catalogo della regione',
                      required: true,
                      onPick: (code) =>
                        set('rete', networks.data!.reti.find((r) => r.codice === code)?.nome ?? ''),
                    },
                  )
                : input('rete', 'Rete di patologia', {
                    required: true,
                    maxLength: 200,
                    list: fid('reti-nomi'),
                  })}
              <datalist id={fid('reti-nomi')}>
                {(networks.data?.nomi ?? []).map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
              {input('dal', 'Dal', { type: 'date', max: today, stretto: true })}
              {select('statoRete', 'Stato', catalog.statiAtto)}
              {(str('statoRete') === 'conclusa' || str('statoRete') === 'interrotta') &&
                input('al', 'Al', {
                  type: 'date',
                  min: str('dal'),
                  max: today,
                  required: true,
                  stretto: true,
                })}
            </div>
            {networks.data && networks.data.reti.length === 0 && (
              <p className="aiuto">{networks.data.nota}</p>
            )}
          </>
        )}
        {tipo === 'screening' && (
          <>
            <div className="campi-in-riga">
              {select('programma', 'Screening', catalog.programmiScreening, {
                empty: 'Scegli lo screening',
                required: true,
                // Un test che non è dello screening scelto si toglie.
                onPick: (key) => {
                  const tests = catalog.programmiScreening.find((p) => p.chiave === key)?.test;
                  if (!tests?.some((t) => t.chiave === str('test'))) set('test', '');
                },
              })}
              {select('test', 'Test', screeningTests, {
                empty: str('programma') ? 'Scegli il test' : 'Prima lo screening',
                required: true,
              })}
              {select('esito', 'Esito', catalog.esitiScreening, { empty: 'Non ancora noto' })}
            </div>
            {str('test') === 'approfondimento' && (
              <div className="campi-in-riga">
                {input('nomeTest', 'Esame di approfondimento', { required: true, maxLength: 200 })}
              </div>
            )}
            <p className="aiuto">
              I tre programmi di screening oncologico dei LEA, con i loro test. L’esito è quello
              della lettera del centro screening.
            </p>
          </>
        )}
        {tipo === 'lavoro' && (
          <>
            <div className="campi-in-riga">
              {input('datore', 'Datore di lavoro', { required: true, maxLength: 70 })}
              {input('dal', 'Dal', { type: 'date', max: today, stretto: true })}
              {input('al', 'Al', { type: 'date', min: str('dal'), max: today, stretto: true })}
            </div>
            <div className="campi-in-riga">
              {select('assicurato', 'Tipo di assicurato', catalog.assicurati, {
                empty: 'Scegli',
                required: true,
              })}
              {str('assicurato') === 'altro' &&
                input('assicuratoAltro', 'Quale', { required: true, maxLength: 100 })}
              {input('mansione', 'Mansione', { maxLength: 70 })}
            </div>
            <div className="campi-in-riga">
              {select('settore', 'Settore', catalog.settoriLavoro, { empty: 'Non indicato' })}
              {input('sottosettore', 'Sottosettore', { maxLength: 200 })}
            </div>
            <fieldset>
              <legend>Sede di lavoro</legend>
              <div className="campi-in-riga">
                {input('via', 'Via o piazza', { maxLength: 50 })}
                {input('civico', 'Numero civico', {
                  maxLength: 5,
                  pattern: '[a-zA-Z0-9\\/.\\-]{1,5}',
                  stretto: true,
                })}
                {input('cap', 'CAP', {
                  inputMode: 'numeric',
                  pattern: '\\d{5}',
                  maxLength: 5,
                  stretto: true,
                })}
              </div>
              <TownPicker
                id={fid('comune')}
                label="Comune"
                istat={value('comune')}
                at={value('al') ?? today}
                onPick={(istat) => set('comune', istat)}
              />
            </fieldset>
            {area('esposizioni', 'Esposizioni: agenti, sostanze, lavorazioni (facoltativo)', false)}
            <p className="aiuto">
              Lasciate vuoto «Al» se il paziente lavora ancora lì. Le bozze dei certificati di
              infortunio e di malattia professionale propongono datore, sede, mansione ed
              esposizioni da queste voci.
            </p>
          </>
        )}
        {tipo === 'dat' && (
          <>
            <fieldset className="scelta-in-riga">
              <legend>Le DAT sono</legend>
              {catalog.attiDat.map((c) => (
                <div className="casella" key={c.chiave}>
                  <input
                    id={fid(`attoDat-${c.chiave}`)}
                    type="radio"
                    name="attoDat"
                    required
                    checked={str('attoDat') === c.chiave}
                    onChange={() => {
                      set('attoDat', c.chiave);
                      // La revoca verbale vale solo per revocare (art. 4, c. 6).
                      if (c.chiave !== 'revocate' && str('formaDat') === 'revoca_verbale')
                        set('formaDat', '');
                    }}
                  />
                  <label htmlFor={fid(`attoDat-${c.chiave}`)}>{c.nome}</label>
                </div>
              ))}
            </fieldset>
            <div className="campi-in-riga">
              {select(
                'formaDat',
                'Forma',
                catalog.formeDat.filter(
                  (x) => x.chiave !== 'revoca_verbale' || str('attoDat') === 'revocate',
                ),
                { empty: 'Scegli la forma', required: true },
              )}
            </div>
            <div className="campi-in-riga">
              {input('reperibili', 'Dove si trovano', { maxLength: 300 })}
            </div>
            {str('attoDat') !== 'revocate' && (
              <fieldset>
                <legend>Fiduciario (facoltativo)</legend>
                <div className="campi-in-riga">
                  {input('fiduciarioCognome', 'Cognome', { maxLength: 100 })}
                  {input('fiduciarioNome', 'Nome', { maxLength: 100 })}
                </div>
                <div className="campi-in-riga">
                  {input('fiduciarioTelefono', 'Telefono', { type: 'tel', maxLength: 40 })}
                  {input('fiduciarioEmail', 'Email', { type: 'email', maxLength: 200 })}
                </div>
                {check('fiduciarioAccetta', 'Il fiduciario ha accettato la nomina')}
              </fieldset>
            )}
            {documentInput('Copia delle DAT (facoltativa)')}
            <p className="aiuto">
              La cartella registra che le DAT ci sono, in che forma, dove si trovano (per esempio
              dal notaio, all’ufficio dello stato civile, nella Banca dati nazionale delle DAT) e
              chi è il fiduciario (legge 219/2017, art. 4). Il programma non legge e non giudica le
              volontà; nella fascia della cartella compare l’ultima dichiarazione registrata.
            </p>
          </>
        )}
        {tipo === 'consenso_informato' && (
          <>
            <div className="campi-in-riga">
              {input('trattamento', 'Accertamento o trattamento', {
                required: true,
                maxLength: 300,
              })}
            </div>
            <fieldset className="scelta-in-riga">
              <legend>Esito</legend>
              {catalog.esitiConsenso.map((c) => (
                <div className="casella" key={c.chiave}>
                  <input
                    id={fid(`esitoConsenso-${c.chiave}`)}
                    type="radio"
                    name="esitoConsenso"
                    required
                    checked={str('esitoConsenso') === c.chiave}
                    onChange={() => set('esitoConsenso', c.chiave)}
                  />
                  <label htmlFor={fid(`esitoConsenso-${c.chiave}`)}>{c.nome}</label>
                </div>
              ))}
            </fieldset>
            <div className="campi-in-riga">
              {select('modoConsenso', 'Come è documentato', catalog.modiConsenso, {
                empty: 'Scegli',
                required: true,
              })}
              {input('espressoDa', 'Espresso da (vuoto: dal paziente)', { maxLength: 200 })}
            </div>
            {representatives.length > 0 && (
              <div
                className="azioni"
                role="group"
                aria-label="Espresso da chi rappresenta il paziente"
              >
                <span className="tenue">Rappresenta il paziente oggi:</span>
                {representatives.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className="pulsante pulsante-piatto"
                    title={r.perche}
                    aria-pressed={str('espressoDa') === r.etichetta}
                    onClick={() =>
                      set('espressoDa', str('espressoDa') === r.etichetta ? '' : r.etichetta)
                    }
                  >
                    {r.etichetta}
                  </button>
                ))}
              </div>
            )}
            {check(
              'rinunciaInformazioni',
              'Il paziente ha rinunciato a ricevere le informazioni (art. 1, comma 3)',
            )}
            {procedures.length > 0 &&
              select(
                'proceduraCollegata',
                'Intervento o procedura della cartella',
                procedures.map((v) => ({
                  chiave: v.id,
                  nome: `${date(v.data)}: ${entrySummary(v, catalog)}`,
                })),
                { empty: 'Nessuno' },
              )}
            {documentInput('Consenso firmato (facoltativo)')}
            <p className="aiuto">
              L’accettazione, il rifiuto e la revoca si annotano in cartella; il consenso si
              documenta per iscritto, con una videoregistrazione o con dispositivi che consentono
              alla persona con disabilità di comunicare (legge 219/2017, art. 1, commi 4 e 5). Una
              videoregistrazione si conserva fuori dal programma: nelle note, dove si trova.
            </p>
          </>
        )}
        {tipo !== 'problema' && problems.length > 0 && (
          <ProblemChoice
            idPrefix={fid('problema')}
            problems={problems}
            catalog={catalog}
            value={linked}
            onChange={(ids) => set('problemi', ids.join(','))}
          />
        )}
        {/* Le note con l'evidenza (D315). */}
        <EmphasisArea
          id={fid('note')}
          label="Note"
          rows={2}
          maxLength={2000}
          value={str('note')}
          onChange={(v) => set('note', v)}
        />
        <div className="campi-in-riga">
          {input('promemoria', 'Promemoria il', { type: 'date', min: str('data'), stretto: true })}
        </div>
        {check('riservata', 'Riservata: la vede solo il medico')}
        {check(
          'oscurata',
          'Oscurata su richiesta del paziente: non va nel Fascicolo né ai colleghi',
        )}
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario">
            <Icon name="fatto" /> <span>Registra</span>
          </button>
        </div>
      </fieldset>
      {/* Durante il salvataggio il modulo è spento: l'esito prende il fuoco (WCAG 2.4.3, D259). */}
      <ErrorMessage error={error} focus />
      {done && <ResultNotice>Voce registrata.</ResultNotice>}
    </form>
  );
}

/** Una voce della pagina, con le sue azioni. */
export function EntryItem({
  entry: e,
  patientId,
  catalog,
  problems = [],
  procedures,
  canWrite,
  onChanged,
  extra,
  onProposedProblem,
}: {
  entry: Entry;
  patientId: string;
  catalog: Catalog | null;
  /**
   * Il codice proposto da una nota del diario, scelto con «Aggiungi ai problemi» (D446): la pagina
   * apre il problema nuovo. Senza, la proposta dei codici non c'è.
   */
  onProposedProblem?: (c: ChosenCode) => void;
  /** Altro da mostrare nella voce, dalla pagina che la elenca (la scheda della TAO, D422). */
  extra?: ReactNode;
  /** I problemi del paziente, per cambiare quelli collegati (D315). */
  problems?: Entry[];
  /** Le procedure del paziente, per dire a quale si riferisce un consenso (D421). */
  procedures?: Entry[];
  canWrite: boolean;
  onChanged: () => void;
}) {
  const [mode, setMode] = useState<
    | 'none'
    | 'annul'
    | 'state'
    | 'done'
    | 'network'
    | 'reminder'
    | 'problems'
    | 'document'
    | 'undocument'
    | 'codes'
  >('none');
  // I codici ICD-9-CM proposti dalle parole della nota (D446).
  const codesOn = useCodeProposalsOn();
  const codes = useCodeProposals(patientId);
  // I problemi collegati, cambiati dalla scheda (D315).
  const [linked, setLinked] = useState<string[]>((e.problemi ?? []).map((p) => p.id));
  // La data del promemoria, cambiata dalla scheda (D314).
  const [reminderOn, setReminderOn] = useState(e.promemoria ?? '');
  const [reason, setReason] = useState('');
  // I documenti delle DAT e dei consensi (D421): quello da allegare e quelli da togliere.
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [removedDocs, setRemovedDocs] = useState<string[]>([]);
  const [resolvedOn, setResolvedOn] = useState(studioToday());
  // Lo stato nuovo del problema, scelto nella scheda (D313).
  const [problemState, setProblemState] = useState(
    typeof e.dettaglio?.stato === 'string' ? e.dettaglio.stato : 'attivo',
  );
  const [networkState, setNetworkState] = useState('conclusa');
  // Il piano di cura e le reti di patologia (D309).
  const plan = e.tipo === 'piano_di_cura';
  const network = e.tipo === 'rete_di_patologia';
  const done = plan && Boolean(e.dettaglio?.fattaIl);
  const networkOpen =
    network && (e.dettaglio?.stato === 'in_corso' || e.dettaglio?.stato === 'sospesa');
  const [error, setError] = useState<ApiError | null>(null);
  const base = `/api/pazienti/${patientId}/voci/${e.id}`;
  const when = `del ${date(e.data)}`;
  const annulled = e.stato === 'annullata';
  const problem = e.tipo === 'problema';
  const allergy = e.tipo === 'allergia';
  const documented = e.tipo === 'dat' || e.tipo === 'consenso_informato';
  const docs = documented ? entryDocuments(e) : [];
  const linkedProcedure =
    e.tipo === 'consenso_informato' && e.dettaglio?.procedura
      ? procedures?.find((x) => x.id === e.dettaglio?.procedura)
      : undefined;
  const problemStateKey =
    problem && typeof e.dettaglio?.stato === 'string' ? e.dettaglio.stato : '';

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      setMode('none');
      setReason('');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    }
  }
  const patch = (body: object) => run(() => api(base, { method: 'PATCH', body }));

  // Il diario con l'evidenza (D315): su una riga accanto al contatto, o a blocchi sotto.
  const diaryText = e.tipo === 'diario' ? text(e.dettaglio?.testo) : '';
  const diaryBlock = diaryText.includes('\n');
  const visit = homeVisitOf(e);
  return (
    <li className={`voce${annulled ? ' voce-annullata' : ''}`}>
      <p className="voce-testo">
        <span className="cronologia-data">{date(e.data)}</span>{' '}
        <span className={annulled ? 'testo-annullato' : undefined}>
          {e.tipo === 'diario' ? (
            <>
              {nameOf(catalog?.contatti, text(e.dettaglio?.contatto))}:
              {!diaryBlock && (
                <>
                  {' '}
                  <EmphasisText text={diaryText} inline />
                </>
              )}
            </>
          ) : (
            <>
              {entrySummary(e, catalog, false)}
              {/* Il valore fuori dall'intervallo del referto, con simbolo e parola (D369). */}
              {e.tipo === 'esame_laboratorio' &&
                !annulled &&
                (() => {
                  const position = examPosition(e.dettaglio ?? {});
                  return position ? (
                    <>
                      {' '}
                      <LabFlag position={position} />
                    </>
                  ) : null;
                })()}
            </>
          )}
        </span>
      </p>
      {diaryBlock && (
        <div className={annulled ? 'testo-annullato' : undefined}>
          <EmphasisText text={diaryText} />
        </div>
      )}
      {visit && (
        <p className="tenue">
          Accesso a domicilio dalle {visit.inizio} alle {visit.fine}
          {visit.assistenza ? `, ${visit.assistenza.nome} (${visit.assistenza.codice})` : ''}
          {visit.voci.length ? `: ${visit.voci.map((v) => v.descrizione).join('; ')}` : ''}.
        </p>
      )}
      {(e.problemi ?? []).length > 0 && (
        <p className="problemi-collegati">
          <span className="tenue">Riguarda:</span>
          {e.problemi!.map((p) => (
            <span key={p.id} className="etichetta">
              {p.descrizione}
              {p.codice && ` (${p.codice})`}
            </span>
          ))}
        </p>
      )}
      {linkedProcedure && (
        <p className="tenue">
          Per: {date(linkedProcedure.data)}, {entrySummary(linkedProcedure, catalog)}
        </p>
      )}
      {extra}
      {docs.length > 0 && (
        <p className="documenti-voce">
          <span className="tenue">{docs.length === 1 ? 'Documento:' : 'Documenti:'}</span>
          {docs.map((d) => (
            <Fragment key={d.id}>
              {' '}
              <a
                href={`/api/pazienti/${patientId}/allegati/${d.id}`}
                target="_blank"
                rel="noopener"
              >
                <Icon name="apri" /> {d.nome}
              </a>
            </Fragment>
          ))}
        </p>
      )}
      <p className="voce-dati">
        {annulled && <span className="etichetta">Annullata</span>}
        {problemStateKey && problemStateKey !== 'attivo' && (
          <span className="etichetta">{nameOf(catalog?.statiProblema, problemStateKey)}</span>
        )}
        {problem && e.dettaglio?.quesitoAperto === true && (
          <span className="etichetta">Quesito aperto</span>
        )}
        {problem && e.dettaglio?.cronico === true && <span className="etichetta">Cronico</span>}
        {e.tipo === 'allergia' && e.dettaglio?.daFarmaco === true && (
          <span className="etichetta">Da farmaco</span>
        )}
        {allergy && e.dettaglio?.criticita && (
          <span className="etichetta">
            Criticità {nameOf(catalog?.criticita, text(e.dettaglio.criticita)).toLowerCase()}
          </span>
        )}
        {allergy && e.dettaglio?.attiva === false && (
          <span className="etichetta">Non più attiva</span>
        )}
        {done && <span className="etichetta">Fatta</span>}
        {e.riservata && <span className="etichetta">Riservata</span>}
        {e.oscurata && <span className="etichetta">Oscurata</span>}
        {e.promemoria && (
          <span className="etichetta">
            Promemoria il {date(e.promemoria)}
            {e.promemoriaFattoIl && `, fatto il ${date(e.promemoriaFattoIl)}`}
          </span>
        )}
        <span className="tenue">{e.autore}</span>
      </p>
      {e.note &&
        (e.note.includes('\n') ? (
          <div className="tenue">
            <p>Note:</p>
            <EmphasisText text={e.note} />
          </div>
        ) : (
          <p className="tenue">
            Note: <EmphasisText text={e.note} inline />
          </p>
        ))}
      {annulled && e.motivoAnnullamento && (
        <p className="tenue">Motivo dell’annullamento: {e.motivoAnnullamento}</p>
      )}
      {canWrite && !annulled && (
        <div className="azioni">
          {codesOn && onProposedProblem && e.tipo === 'diario' && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              aria-expanded={mode === 'codes'}
              onClick={() => {
                if (mode === 'codes') return setMode('none');
                setMode('codes');
                void codes.propose({ voce: e.id });
              }}
            >
              <Icon name="cerca" /> <span>Proponi i codici</span>{' '}
              <span className="visivamente-nascosto">{`per la nota ${when}`}</span>
            </button>
          )}
          {documented && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              aria-expanded={mode === 'document'}
              onClick={() => {
                setDocumentFile(null);
                setMode(mode === 'document' ? 'none' : 'document');
              }}
            >
              <Icon name="aggiungi" /> <span>Aggiungi un documento</span>
              <span className="visivamente-nascosto"> alla voce {when}</span>
            </button>
          )}
          {docs.length > 0 && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              aria-expanded={mode === 'undocument'}
              onClick={() => {
                setRemovedDocs(docs.length === 1 ? [docs[0]!.id] : []);
                setReason('');
                setMode(mode === 'undocument' ? 'none' : 'undocument');
              }}
            >
              <Icon name="annulla" /> <span>Togli un documento</span>
              <span className="visivamente-nascosto"> dalla voce {when}</span>
            </button>
          )}
          {problem && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              aria-expanded={mode === 'state'}
              onClick={() => {
                setProblemState(problemStateKey || 'attivo');
                setMode(mode === 'state' ? 'none' : 'state');
              }}
            >
              <Icon name="ripeti" /> <span>Cambia lo stato</span>
              <span className="visivamente-nascosto"> del problema {when}</span>
            </button>
          )}
          {problem && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              aria-pressed={e.dettaglio?.cronico === true}
              onClick={() => void patch({ cronico: e.dettaglio?.cronico !== true })}
            >
              <Icon name="storico" /> <span>Cronico</span>
              <span className="visivamente-nascosto"> il problema {when}</span>
            </button>
          )}
          {allergy && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              onClick={() => void patch({ allergiaAttiva: e.dettaglio?.attiva === false })}
            >
              <Icon name={e.dettaglio?.attiva === false ? 'ripeti' : 'fatto'} />{' '}
              <span>{e.dettaglio?.attiva === false ? 'Di nuovo attiva' : 'Non più attiva'}</span>
              <span className="visivamente-nascosto"> l’allergia {when}</span>
            </button>
          )}
          {plan &&
            (done ? (
              <button
                type="button"
                className="pulsante pulsante-piatto"
                onClick={() => void patch({ fattaIl: null })}
              >
                <Icon name="ripeti" /> <span>Di nuovo da fare</span>
                <span className="visivamente-nascosto"> l’attività {when}</span>
              </button>
            ) : (
              <button
                type="button"
                className="pulsante pulsante-piatto"
                aria-expanded={mode === 'done'}
                onClick={() => setMode(mode === 'done' ? 'none' : 'done')}
              >
                <Icon name="fatto" /> <span>Segna come fatta</span>
                <span className="visivamente-nascosto"> l’attività {when}</span>
              </button>
            ))}
          {networkOpen && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              aria-expanded={mode === 'network'}
              onClick={() => setMode(mode === 'network' ? 'none' : 'network')}
            >
              <Icon name="fatto" /> <span>Chiudi l’appartenenza</span>
              <span className="visivamente-nascosto"> alla rete {when}</span>
            </button>
          )}
          {/* Il promemoria della voce: fatto, di nuovo da fare, o con un'altra data (D314). */}
          {e.promemoria &&
            (e.promemoriaFattoIl ? (
              <button
                type="button"
                className="pulsante pulsante-piatto"
                onClick={() => void patch({ promemoriaFatto: false })}
              >
                <Icon name="ripeti" /> <span>Promemoria di nuovo da fare</span>
                <span className="visivamente-nascosto"> per la voce {when}</span>
              </button>
            ) : (
              <button
                type="button"
                className="pulsante pulsante-piatto"
                onClick={() => void patch({ promemoriaFatto: true })}
              >
                <Icon name="fatto" /> <span>Promemoria fatto</span>
                <span className="visivamente-nascosto"> per la voce {when}</span>
              </button>
            ))}
          <button
            type="button"
            className="pulsante pulsante-piatto"
            aria-expanded={mode === 'reminder'}
            onClick={() => {
              setReminderOn(e.promemoria ?? '');
              setMode(mode === 'reminder' ? 'none' : 'reminder');
            }}
          >
            <Icon name="storico" />{' '}
            <span>{e.promemoria ? 'Cambia il promemoria' : 'Aggiungi un promemoria'}</span>
            <span className="visivamente-nascosto"> per la voce {when}</span>
          </button>
          {!problem && problems.length > 0 && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              aria-expanded={mode === 'problems'}
              onClick={() => {
                setLinked((e.problemi ?? []).map((p) => p.id));
                setMode(mode === 'problems' ? 'none' : 'problems');
              }}
            >
              <Icon name="terapia" /> <span>Problemi collegati</span>
              <span className="visivamente-nascosto">{` alla voce ${when}`}</span>
            </button>
          )}
          <button
            type="button"
            className="pulsante pulsante-piatto"
            aria-pressed={e.riservata}
            onClick={() => void patch({ riservata: !e.riservata })}
          >
            <Icon name="lucchetto" /> <span>Riservata</span>
            <span className="visivamente-nascosto"> la voce {when}</span>
          </button>
          <button
            type="button"
            className="pulsante pulsante-piatto"
            aria-pressed={e.oscurata}
            onClick={() => void patch({ oscurata: !e.oscurata })}
          >
            <Icon name="lucchetto" /> <span>Oscurata</span>
            <span className="visivamente-nascosto"> la voce {when}</span>
          </button>
          <button
            type="button"
            className="pulsante pulsante-piatto"
            aria-expanded={mode === 'annul'}
            onClick={() => setMode(mode === 'annul' ? 'none' : 'annul')}
          >
            <Icon name="annulla" /> <span>Annulla la voce</span>
            <span className="visivamente-nascosto"> {when}</span>
          </button>
        </div>
      )}
      {mode === 'state' && (
        <form
          className="modulo-in-riga"
          onSubmit={(ev) => {
            ev.preventDefault();
            void patch(
              problemState === 'risolto'
                ? { stato: 'risolto', risoltoIl: resolvedOn }
                : { stato: problemState },
            );
          }}
        >
          <div className="campo">
            <label htmlFor={`stato-${e.id}`}>Stato</label>
            <select
              id={`stato-${e.id}`}
              value={problemState}
              onChange={(ev) => setProblemState(ev.target.value)}
            >
              {(catalog?.statiProblema ?? []).map((s) => (
                <option key={s.chiave} value={s.chiave}>
                  {s.nome}
                </option>
              ))}
            </select>
          </div>
          {problemState === 'risolto' && (
            <div className="campo">
              <label htmlFor={`risolto-${e.id}`}>Risolto il</label>
              <input
                id={`risolto-${e.id}`}
                type="date"
                required
                max={studioToday()}
                value={resolvedOn}
                onChange={(ev) => setResolvedOn(ev.target.value)}
              />
            </div>
          )}
          <button type="submit" className="pulsante pulsante-primario">
            <Icon name="fatto" /> <span>Conferma</span>
          </button>
        </form>
      )}
      {mode === 'done' && (
        <form
          className="modulo-in-riga"
          onSubmit={(ev) => {
            ev.preventDefault();
            void patch({ fattaIl: resolvedOn });
          }}
        >
          <div className="campo">
            <label htmlFor={`fatta-${e.id}`}>Fatta il</label>
            <input
              id={`fatta-${e.id}`}
              type="date"
              required
              max={studioToday()}
              value={resolvedOn}
              onChange={(ev) => setResolvedOn(ev.target.value)}
            />
          </div>
          <button type="submit" className="pulsante pulsante-primario">
            <Icon name="fatto" /> <span>Conferma</span>
          </button>
        </form>
      )}
      {mode === 'network' && (
        <form
          className="modulo-in-riga"
          onSubmit={(ev) => {
            ev.preventDefault();
            void patch({ statoRete: networkState, reteAl: resolvedOn });
          }}
        >
          <div className="campo">
            <label htmlFor={`stato-rete-${e.id}`}>Come si chiude</label>
            <select
              id={`stato-rete-${e.id}`}
              value={networkState}
              onChange={(ev) => setNetworkState(ev.target.value)}
            >
              {(catalog?.statiAtto ?? [])
                .filter((x) => x.chiave === 'conclusa' || x.chiave === 'interrotta')
                .map((x) => (
                  <option key={x.chiave} value={x.chiave}>
                    {x.nome}
                  </option>
                ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor={`rete-al-${e.id}`}>Al</label>
            <input
              id={`rete-al-${e.id}`}
              type="date"
              required
              max={studioToday()}
              value={resolvedOn}
              onChange={(ev) => setResolvedOn(ev.target.value)}
            />
          </div>
          <button type="submit" className="pulsante pulsante-primario">
            <Icon name="fatto" /> <span>Conferma</span>
          </button>
        </form>
      )}
      {mode === 'reminder' && (
        <form
          className="modulo-in-riga"
          onSubmit={(ev) => {
            ev.preventDefault();
            void patch({ promemoria: reminderOn });
          }}
        >
          <div className="campo">
            <label htmlFor={`promemoria-${e.id}`}>Promemoria il</label>
            <input
              id={`promemoria-${e.id}`}
              type="date"
              required
              min={e.data}
              value={reminderOn}
              onChange={(ev) => setReminderOn(ev.target.value)}
            />
          </div>
          <button type="submit" className="pulsante pulsante-primario">
            <Icon name="fatto" /> <span>Conferma</span>
          </button>
          {e.promemoria && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              onClick={() => void patch({ promemoria: null })}
            >
              <Icon name="annulla" /> <span>Togli il promemoria</span>
            </button>
          )}
        </form>
      )}
      {mode === 'codes' && onProposedProblem && (
        <CodeProposalsPanel
          proposals={codes}
          heading={`Nota del diario ${when}`}
          useLabel="Aggiungi ai problemi"
          hideExisting
          onUse={(c) => {
            setMode('none');
            onProposedProblem(c);
          }}
          after="Il problema nasce solo quando lo salvi, come con il codice cercato a mano."
        />
      )}
      {mode === 'problems' && (
        <form
          className="modulo-in-riga"
          onSubmit={(ev) => {
            ev.preventDefault();
            void patch({ problemi: linked });
          }}
        >
          <ProblemChoice
            idPrefix={`collega-${e.id}`}
            problems={problems}
            catalog={catalog}
            value={linked}
            onChange={setLinked}
          />
          <button type="submit" className="pulsante pulsante-primario">
            <Icon name="fatto" /> <span>Conferma</span>
            <span className="visivamente-nascosto">{` i problemi della voce ${when}`}</span>
          </button>
        </form>
      )}
      {mode === 'document' && (
        <form
          className="modulo-in-riga"
          onSubmit={(ev) => {
            ev.preventDefault();
            const file = documentFile;
            if (!file) return;
            void run(async () =>
              api(`${base}/documenti`, {
                method: 'POST',
                body: { file: await readAttachment(file) },
              }),
            );
          }}
        >
          <div className="campo">
            <label htmlFor={`documento-${e.id}`}>Documento da allegare (PDF, JPEG o PNG)</label>
            <input
              id={`documento-${e.id}`}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={(ev) => setDocumentFile(ev.target.files?.[0] ?? null)}
            />
          </div>
          <button type="submit" className="pulsante pulsante-primario" disabled={!documentFile}>
            <Icon name="fatto" /> <span>Allega</span>
          </button>
        </form>
      )}
      {mode === 'undocument' && (
        <form
          className="modulo-in-riga"
          onSubmit={(ev) => {
            ev.preventDefault();
            void run(() =>
              api(`${base}/documenti/togli`, {
                method: 'POST',
                body: { allegati: removedDocs, motivo: reason },
              }),
            );
          }}
        >
          <fieldset>
            <legend>Documenti da togliere</legend>
            {docs.map((d) => (
              <div className="casella" key={d.id}>
                <input
                  id={`togli-${d.id}`}
                  type="checkbox"
                  checked={removedDocs.includes(d.id)}
                  onChange={(ev) =>
                    setRemovedDocs((x) =>
                      ev.target.checked ? [...x, d.id] : x.filter((y) => y !== d.id),
                    )
                  }
                />
                <label htmlFor={`togli-${d.id}`}>{d.nome}</label>
              </div>
            ))}
          </fieldset>
          <div className="campo">
            <label htmlFor={`motivo-documento-${e.id}`}>Motivo</label>
            <input
              id={`motivo-documento-${e.id}`}
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(ev) => setReason(ev.target.value)}
            />
          </div>
          <button
            type="submit"
            className="pulsante pulsante-primario"
            disabled={removedDocs.length === 0}
          >
            <Icon name="annulla" /> <span>Togli i documenti scelti</span>
          </button>
        </form>
      )}
      {mode === 'annul' && (
        <form
          className="modulo-in-riga"
          onSubmit={(ev) => {
            ev.preventDefault();
            void run(() => api(`${base}/annulla`, { method: 'POST', body: { motivo: reason } }));
          }}
        >
          <div className="campo">
            <label htmlFor={`motivo-${e.id}`}>Motivo dell’annullamento</label>
            <input
              id={`motivo-${e.id}`}
              required
              maxLength={500}
              value={reason}
              onChange={(ev) => setReason(ev.target.value)}
            />
          </div>
          <button type="submit" className="pulsante pulsante-primario">
            <Icon name="annulla" /> <span>Conferma l’annullamento</span>
          </button>
        </form>
      )}
      <ErrorMessage error={error} />
    </li>
  );
}
