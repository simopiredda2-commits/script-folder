import { labPosition } from '@mmg/domain/clinical';
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MAX_MB } from '@mmg/domain/supplies';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { LoincUcumSearch } from '../components/CodeSearch';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { ExamTimeline } from '../components/ExamTimeline';
import { ExamExpectedRange } from '../components/ExpectedRange';
import { Icon } from '../components/Icon';
import { LabFlag } from '../components/LabFlag';
import { ProblemChoice } from '../components/ProblemChoice';
import { ReportReader, type ReadReport } from '../components/ReportReader';
import { api, ApiError } from '../lib/api';
import { useCatalog, type EntryList } from '../lib/clinical';
import { date, dateTime, plural, studioToday } from '../lib/format';
import { takeReport } from '../lib/report-handoff';
import { GUIDELINE_CARDS_URL, type GuidelineCard, type LabLimit } from '../lib/guidelines';
import { fileBase64, READING_METHOD_LABELS, type ReadingMethod } from '../lib/report-reading';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import { labRange } from './ClinicalEntriesPage';
import { PatientBanner, type Patient } from './RecordPage';

interface LabResult {
  id: string;
  data: string;
  esame: string;
  valore: string;
  unita: string | null;
  minimo: string | null;
  massimo: string | null;
  intervallo: string | null;
  codiceLoinc: string | null;
}

const COLUMNS = 3;
/** Limite di righe se il catalogo non è ancora arrivato; il servizio ripete il controllo. */
const FALLBACK_ROWS = 100;

/** Un risultato del referto come lo si scrive: testi come sullo schermo. */
interface ResultRow {
  key: string;
  esame: string;
  valore: string;
  unita: string;
  minimo: string;
  massimo: string;
  intervallo: string;
  codicePrestazione: string;
  /** L'esame nel dizionario LOINC del Ministero (D310). */
  codiceLoinc?: string;
  /** Letto dal referto con qualche carattere incerto: da controllare (D370). */
  daControllare?: boolean;
}

interface ReportDraft {
  data: string;
  note: string;
  riservata: boolean;
  righe: ResultRow[];
  /** I problemi a cui il referto si riferisce (D315). */
  problemi?: string[];
  /** Il laboratorio, letto dal referto o scritto (D370); si registra con il file. */
  laboratorio?: string;
  /** La lettura preparata che il medico sta confermando (D371): resta se la pagina si ricarica. */
  lettura?: {
    id: string;
    codiceFiscale: string | null;
    file: string;
    metodo: ReadingMethod;
    preparataDa: string;
  };
  /**
   * Il modulo com'era prima di aprire la lettura (D371): i valori non registrati non si mescolano
   * con quelli della lettura e tornano quando la lettura si chiude o si conferma.
   */
  daParte?: Omit<ReportDraft, 'lettura' | 'daParte'>;
}

/** Nel modulo c'è qualcosa di scritto e non registrato. */
const unsaved = (d: ReportDraft) =>
  d.righe.some((r) => r.esame.trim() || r.valore.trim()) ||
  d.note.trim() !== '' ||
  Boolean(d.laboratorio?.trim());

/** Una lettura di un referto preparata per il medico (D371), come la elenca il servizio. */
interface PendingReading {
  id: string;
  data: string;
  laboratorio: string | null;
  esami: number;
  daControllare: number;
  preparataDa: { id: string; nome: string };
  preparataIl: string;
  file: { nome: string; tipo: string; byte: number };
}

interface ReadingList {
  letture: PendingReading[];
  puoConfermare: boolean;
  utente: string;
}

/** La lettura aperta dal medico: le righe come le ha lasciate chi l'ha preparata. */
interface ReadingDetail extends PendingReading {
  codiceFiscale: string | null;
  metodo: ReadingMethod;
  note: string | null;
  risultati: {
    esame: string;
    valore: string;
    unita?: string;
    minimo?: string;
    massimo?: string;
    intervallo?: string;
    codicePrestazione?: string;
    codiceLoinc?: string;
    daControllare?: boolean;
  }[];
}

const newRow = (): ResultRow => ({
  key: crypto.randomUUID(),
  esame: '',
  valore: '',
  unita: '',
  minimo: '',
  massimo: '',
  intervallo: '',
  codicePrestazione: '',
  codiceLoinc: '',
});

const orUndefined = (v: string) => (v.trim() === '' ? undefined : v.trim());

/** Il corpo per il servizio: le righe vuote non partono. Con `flags`, anche «da controllare». */
export function reportBody(d: ReportDraft, flags = false) {
  return {
    data: d.data,
    note: orUndefined(d.note),
    riservata: d.riservata || undefined,
    problemi: d.problemi?.length ? d.problemi : undefined,
    risultati: d.righe
      .filter((r) => r.esame.trim() || r.valore.trim())
      .map((r) => ({
        esame: r.esame.trim(),
        valore: r.valore.trim(),
        unita: orUndefined(r.unita),
        minimo: orUndefined(r.minimo),
        massimo: orUndefined(r.massimo),
        intervallo: orUndefined(r.intervallo),
        codicePrestazione: orUndefined(r.codicePrestazione),
        codiceLoinc: orUndefined(r.codiceLoinc ?? ''),
        ...(flags && r.daControllare ? { daControllare: true } : {}),
      })),
  };
}

const registered = (n: number) => (n === 1 ? 'Registrato 1 esame' : `Registrati ${n} esami`);

/**
 * Nuovo referto di laboratorio (tappa 15): la data e uno o più esami, ognuno con valore, unità e
 * l'intervallo stampato sul referto. Si registrano insieme: un esame sbagliato li ferma tutti, e
 * il servizio dice quale. Quello che si sta scrivendo è ricordato per paziente (D68, D129).
 * Con «prepara», chi non scrive in cartella legge il file e prepara i valori per il medico; il
 * medico apre la lettura preparata nello stesso modulo, la corregge e la conferma (D371).
 */
function NewReportForm({
  patientId,
  fiscalCode,
  mode,
  openReading = null,
  onOpened,
  onSaved,
  limits = [],
  female = false,
  fromAttachment = null,
}: {
  patientId: string;
  fiscalCode: string;
  mode: 'registra' | 'prepara';
  /**
   * L'allegato della richiesta dall'app da cui arriva il referto (D472): dopo il salvataggio la
   * richiesta sa che i dati di quel documento sono in cartella.
   */
  fromAttachment?: { richiesta: string; allegato: string } | null;
  /** I limiti scelti dal medico, in giallo nelle schede sotto i campi (D470). */
  limits?: LabLimit[];
  female?: boolean;
  /** La lettura da aprire, scelta dall'elenco o da «Oggi» (D371). */
  openReading?: string | null;
  onOpened?: () => void;
  onSaved: () => void;
}) {
  const prepares = mode === 'prepara';
  const today = studioToday();
  const catalog = useCatalog().data;
  const max = catalog?.limiti.risultatiReferto ?? FALLBACK_ROWS;
  // Le schede delle linee guida, per l'intervallo previsto sotto i campi di ogni esame (D470).
  const cards = useApi<{ schede: GuidelineCard[] }>(GUIDELINE_CARDS_URL);
  const [d, setD, resetD] = usePersistentState<ReportDraft>(
    `${prepares ? 'bozza-lettura' : 'bozza-referto'}-${patientId}`,
    { data: today, note: '', riservata: false, righe: [newRow()] },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Il referto letto nel browser (D370): il file si allega quando si registra.
  const [read, setRead] = useState<ReadReport | null>(null);
  const [cfChecked, setCfChecked] = useState(false);
  const [overflow, setOverflow] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  // La lettura preparata che il medico sta confermando (D371).
  const reading = prepares ? undefined : d.lettura;
  // Il codice fiscale stampato sul referto: dal file appena letto o dalla lettura preparata.
  const source = read !== null || reading !== undefined;
  const readCf = reading ? reading.codiceFiscale : (read?.reading.codiceFiscale ?? null);
  const cfMatches = source && readCf === fiscalCode;
  const attachable = read !== null && read.file.size <= ATTACHMENT_MAX_BYTES;

  /** Le righe lette si aggiungono a quelle già scritte, fino al massimo; `fresh` le sostituisce. */
  function addRows(rows: ResultRow[], patch: Partial<ReportDraft>, fresh = false) {
    const kept = fresh ? [] : d.righe.filter((row) => row.esame.trim() || row.valore.trim());
    setOverflow(Math.max(0, kept.length + rows.length - max));
    setD((x) => ({
      ...x,
      ...patch,
      righe: rows.length ? [...kept, ...rows].slice(0, max) : x.righe,
    }));
  }

  function restart() {
    setCfChecked(false);
    setDone(null);
    setError(null);
  }

  /** Le righe lette dal file; la data e il laboratorio si propongono. */
  function apply(r: ReadReport) {
    setRead(r);
    restart();
    const when = r.reading.dataReferto;
    addRows(
      r.reading.righe.map((x) => ({
        ...newRow(),
        esame: x.esame,
        valore: x.valore,
        unita: x.unita ?? '',
        minimo: x.minimo ?? '',
        massimo: x.massimo ?? '',
        intervallo: x.intervallo ?? '',
        daControllare: x.incerto || undefined,
      })),
      { data: when && when <= today ? when : d.data, laboratorio: r.reading.laboratorio ?? '' },
    );
  }

  /** La lettura preparata per il medico, aperta nel modulo con i suoi dati (D371). */
  function openPrepared(l: ReadingDetail) {
    setRead(null);
    restart();
    addRows(
      l.risultati.map((x) => ({
        ...newRow(),
        esame: x.esame,
        valore: x.valore,
        unita: x.unita ?? '',
        minimo: x.minimo ?? '',
        massimo: x.massimo ?? '',
        intervallo: x.intervallo ?? '',
        codicePrestazione: x.codicePrestazione ?? '',
        codiceLoinc: x.codiceLoinc ?? '',
        daControllare: x.daControllare || undefined,
      })),
      {
        data: l.data,
        laboratorio: l.laboratorio ?? '',
        note: l.note ?? '',
        riservata: false,
        problemi: undefined,
        // Quello che c'era nel modulo si mette da parte; da un'altra lettura no, resta in attesa.
        daParte: d.lettura
          ? d.daParte
          : unsaved(d)
            ? {
                data: d.data,
                note: d.note,
                riservata: d.riservata,
                righe: d.righe,
                problemi: d.problemi,
                laboratorio: d.laboratorio,
              }
            : undefined,
        lettura: {
          id: l.id,
          codiceFiscale: l.codiceFiscale,
          file: l.file.nome,
          metodo: l.metodo,
          preparataDa: l.preparataDa.nome,
        },
      },
      // La lettura non si mescola con altre righe: né di un'altra lettura, né scritte prima.
      true,
    );
    heading.current?.focus();
  }

  /** La lettura resta in attesa; il modulo torna com'era prima di aprirla. */
  function closeReading() {
    if (d.daParte) setD({ ...d.daParte });
    else resetD();
    setOverflow(0);
    restart();
  }

  // Il referto letto dall'importazione o da una richiesta, se arriva da lì per questo paziente.
  const handedFile = useRef<File | null>(null);
  useEffect(() => {
    const r = takeReport(patientId);
    if (r) {
      handedFile.current = r.file;
      apply(r);
    }
  }, [patientId]);

  /** I dati del documento dell'app sono in cartella: la richiesta lo sa (D472). */
  async function linkRequest(link: { lettura: string } | { voce: string }): Promise<string> {
    if (!fromAttachment || !read || read.file !== handedFile.current) return '';
    try {
      await api(
        `/api/richieste/${fromAttachment.richiesta}/allegati/${encodeURIComponent(fromAttachment.allegato)}/in-cartella`,
        { method: 'POST', body: link },
      );
      handedFile.current = null;
      return ' Nella richiesta il documento risulta con i dati in cartella.';
    } catch {
      return ' La richiesta non ha preso il collegamento con la cartella: lo si sceglie dalla richiesta.';
    }
  }
  // La lettura da confermare, scelta dall'elenco o da «Oggi»; se è già aperta, si torna lì.
  useEffect(() => {
    if (!openReading || prepares) return;
    if (d.lettura?.id === openReading) {
      heading.current?.focus();
      onOpened?.();
      return;
    }
    let alive = true;
    api<{ lettura: ReadingDetail }>(`/api/pazienti/${patientId}/letture-referti/${openReading}`)
      .then((r) => {
        if (alive) openPrepared(r.lettura);
      })
      .catch((err: unknown) => {
        if (alive)
          setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
      })
      .finally(() => {
        if (alive) onOpened?.();
      });
    return () => {
      alive = false;
    };
  }, [openReading]);
  // I problemi del paziente, per collegare il referto (D315); quelli tolti nel frattempo no. Chi
  // prepara la lettura non li sceglie: li sceglie il medico.
  const problemList =
    useApi<EntryList>(
      prepares ? null : `/api/pazienti/${patientId}/voci?tipo=problema&annullate=no`,
    ).data?.voci ?? [];
  const chosen = (d.problemi ?? []).filter((x) => problemList.some((p) => p.id === x));
  const setRow = (key: string, patch: Partial<ResultRow>) =>
    setD((x) => ({ ...x, righe: x.righe.map((r) => (r.key === key ? { ...r, ...patch } : r)) }));
  // I problemi del servizio: i controlli formali (problemi) o i dati non validi (dettagli).
  const details = error?.details as { problemi?: unknown } | { message?: unknown }[] | undefined;
  const problems = Array.isArray(details)
    ? details.map((i) => i.message).filter((m): m is string => typeof m === 'string')
    : Array.isArray(details?.problemi)
      ? details.problemi.filter((m): m is string => typeof m === 'string')
      : [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (prepares && !attachable) {
      setError(
        new ApiError(
          400,
          read
            ? `Il file supera ${ATTACHMENT_MAX_MB} MB: va ridotto prima di prepararlo per il medico.`
            : 'Prima si legge il file del referto: la lettura per il medico porta sempre il file.',
        ),
      );
      return;
    }
    if (source && !cfMatches && !cfChecked) {
      setError(
        new ApiError(400, 'Controlla che il referto sia di questo paziente e segna la casella.'),
      );
      return;
    }
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const b = reportBody({ ...d, problemi: chosen }, prepares);
      const laboratorio = orUndefined(d.laboratorio ?? '');
      const checked = cfMatches ? undefined : true;
      const file =
        read && attachable
          ? {
              nome: read.file.name.trim().slice(0, 200) || 'referto',
              tipo: read.reading.tipo,
              contenuto: await fileBase64(read.file),
            }
          : undefined;
      let message: string;
      if (prepares && read && file) {
        const prepared = await api<{ id: string }>(`/api/pazienti/${patientId}/letture-referti`, {
          method: 'POST',
          body: {
            data: b.data,
            note: b.note,
            risultati: b.risultati,
            laboratorio,
            codiceFiscale: read.reading.codiceFiscale ?? undefined,
            pazienteControllato: checked,
            metodo: read.reading.metodo,
            referto: file,
          },
        });
        message = `Lettura preparata: ${plural(b.risultati.length, 'esame', 'esami')} in attesa del medico, con il file del referto.`;
        message += await linkRequest({ lettura: prepared.id });
      } else if (reading) {
        const r = await api<{ ids: string[] }>(
          `/api/pazienti/${patientId}/letture-referti/${reading.id}/conferma`,
          { method: 'POST', body: { ...b, laboratorio, pazienteControllato: checked } },
        );
        message = `${registered(r.ids.length)}, con il file del referto allegato: la lettura è confermata.`;
      } else {
        const r = await api<{ ids: string[]; referto?: string | null }>(
          `/api/pazienti/${patientId}/esami`,
          { method: 'POST', body: { ...b, ...(file ? { laboratorio, referto: file } : {}) } },
        );
        message = `${registered(r.ids.length)}${r.referto ? ', con il file del referto allegato.' : '.'}`;
        const entry = r.referto ?? r.ids[0];
        if (entry) message += await linkRequest({ voce: entry });
      }
      // Dopo la conferma tornano i valori messi da parte quando si è aperta la lettura.
      if (reading && d.daParte) setD({ ...d.daParte });
      else resetD();
      setRead(null);
      setCfChecked(false);
      setOverflow(0);
      setDone(message);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  const field = (
    row: ResultRow,
    k: Exclude<keyof ResultRow, 'key' | 'daControllare'>,
    label: string,
    props: Record<string, unknown> = {},
  ) => {
    const id = `referto-${k}-${row.key}`;
    return (
      <div className={`campo${props.stretto ? ' campo-stretto' : ''}`}>
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          value={row[k] ?? ''}
          onChange={(e) => setRow(row.key, { [k]: e.target.value })}
          aria-describedby={
            k === 'minimo' || k === 'massimo'
              ? 'referto-intervallo-aiuto'
              : k === 'valore' && row.esame.trim()
                ? `referto-previsto-${row.key}`
                : undefined
          }
          {...Object.fromEntries(Object.entries(props).filter(([p]) => p !== 'stretto'))}
        />
      </div>
    );
  };

  return (
    <form className="riquadro" onSubmit={(e) => void submit(e)} aria-labelledby="titolo-referto">
      <h2 id="titolo-referto" tabIndex={-1} ref={heading}>
        <Icon name="aggiungi" />{' '}
        {prepares
          ? 'Lettura di un referto per il medico'
          : reading
            ? 'Lettura del referto da confermare'
            : 'Nuovo referto di laboratorio'}
      </h2>
      {prepares && (
        <p className="aiuto">
          Si legge il file del referto, PDF o foto o scansione, e si controllano i valori con il
          referto. In cartella entrano solo quando il medico li conferma, con le sue correzioni.
        </p>
      )}
      <fieldset disabled={busy}>
        <legend className="visivamente-nascosto">Dati del referto</legend>
        {!reading && <ReportReader label="Leggi il referto dal file" onRead={apply} />}
        {source && (
          <div className="lettura-referto" aria-live="polite">
            {read && (
              <Notice kind="info">
                Letto {READING_METHOD_LABELS[read.reading.metodo]}: «{read.file.name}»,{' '}
                {read.reading.righe.length === 1 ? '1 esame' : `${read.reading.righe.length} esami`}
                .
                {read.reading.metodo !== 'testo' &&
                  ' Dalla scansione qualche carattere può essere sbagliato: controlla ogni valore con il referto.'}
              </Notice>
            )}
            {reading && (
              <>
                <Notice kind="info">
                  Lettura preparata da {reading.preparataDa},{' '}
                  {READING_METHOD_LABELS[reading.metodo]}: controlla ogni valore con il file del
                  referto, correggi se serve e conferma.
                  {d.daParte &&
                    ' I valori che stavi scrivendo sono messi da parte: tornano quando chiudi o confermi la lettura.'}
                </Notice>
                <div className="azioni">
                  <a
                    className="pulsante"
                    href={`/api/pazienti/${patientId}/letture-referti/${reading.id}/file`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Icon name="apri" /> <span>Apri il file «{reading.file}»</span>
                  </a>
                </div>
              </>
            )}
            {read && read.reading.avvisi.length > 0 && (
              <Notice kind="avviso">
                <ul>
                  {read.reading.avvisi.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </Notice>
            )}
            {overflow > 0 && (
              <Notice kind="avviso">
                {overflow === 1 ? 'Un esame non sta' : `${overflow} esami non stanno`} nel referto:
                al massimo {max} per volta. Si registrano dopo, scritti a mano.
              </Notice>
            )}
            {cfMatches ? (
              <Notice kind="fatto">Il codice fiscale del referto è quello del paziente.</Notice>
            ) : (
              <>
                {readCf && (
                  <Notice kind="avviso">
                    Il codice fiscale letto sul referto è <span className="codice">{readCf}</span>;
                    quello del paziente è <span className="codice">{fiscalCode}</span>.
                  </Notice>
                )}
                <div className="casella">
                  <input
                    id="referto-paziente-controllato"
                    type="checkbox"
                    checked={cfChecked}
                    onChange={(e) => setCfChecked(e.target.checked)}
                  />
                  <label htmlFor="referto-paziente-controllato">
                    Ho controllato sul referto: è di questo paziente
                  </label>
                </div>
              </>
            )}
            {read && !attachable ? (
              <Notice kind="avviso">
                {prepares
                  ? `Il file supera ${ATTACHMENT_MAX_MB} MB: va ridotto prima di prepararlo per il medico.`
                  : `Il file supera ${ATTACHMENT_MAX_MB} MB: i valori si registrano, il file non si allega.`}
              </Notice>
            ) : (
              <div className="campi-in-riga">
                <div className="campo">
                  <label htmlFor="referto-laboratorio">Laboratorio</label>
                  <input
                    id="referto-laboratorio"
                    maxLength={200}
                    value={d.laboratorio ?? ''}
                    onChange={(e) => setD((x) => ({ ...x, laboratorio: e.target.value }))}
                  />
                </div>
              </div>
            )}
            {read ? (
              <button
                type="button"
                className="pulsante pulsante-piatto"
                onClick={() => {
                  setRead(null);
                  setCfChecked(false);
                  setOverflow(0);
                }}
              >
                <Icon name="annulla" />{' '}
                <span>{prepares ? 'Togli il file' : 'Non allegare il file'}</span>
              </button>
            ) : (
              <button type="button" className="pulsante pulsante-piatto" onClick={closeReading}>
                <Icon name="annulla" /> <span>Chiudi la lettura: resta in attesa</span>
              </button>
            )}
          </div>
        )}
        {(!prepares || read) && (
          <>
            <div className="campi-in-riga">
              <div className="campo campo-stretto">
                <label htmlFor="referto-data">Data del referto</label>
                <input
                  id="referto-data"
                  type="date"
                  required
                  max={today}
                  value={d.data}
                  onChange={(e) => setD((x) => ({ ...x, data: e.target.value }))}
                />
              </div>
            </div>
            <p className="aiuto" id="referto-intervallo-aiuto">
              Per ogni esame il valore come sul referto (un numero o un testo, per esempio
              «negativo»). «Min.» e «Max.» sono i numeri dell’intervallo di riferimento; un
              intervallo scritto in altro modo va nel testo. Un valore fuori dall’intervallo è
              segnato nei risultati. Sotto ogni esame l’intervallo previsto: quello del referto e,
              se c’è, la scheda della linea guida, uguale per ogni paziente.
            </p>
            {d.righe.map((row, i) => (
              <fieldset key={row.key}>
                <legend>
                  Esame {i + 1}
                  {row.daControllare && (
                    <>
                      {' '}
                      <span className="esame-segno">
                        <Icon name="avviso" size={16} />
                        da controllare
                      </span>
                    </>
                  )}
                </legend>
                <div className="campi-in-riga">
                  {field(row, 'esame', 'Esame', { required: true, maxLength: 200 })}
                  {field(row, 'valore', 'Valore', {
                    required: true,
                    maxLength: 100,
                    stretto: true,
                  })}
                  {field(row, 'unita', 'Unità di misura', { maxLength: 30, stretto: true })}
                </div>
                <div className="campi-in-riga">
                  {field(row, 'minimo', 'Min.', {
                    inputMode: 'decimal',
                    maxLength: 20,
                    stretto: true,
                  })}
                  {field(row, 'massimo', 'Max.', {
                    inputMode: 'decimal',
                    maxLength: 20,
                    stretto: true,
                  })}
                  {field(row, 'intervallo', 'Oppure come è scritto sul referto', {
                    maxLength: 200,
                  })}
                  {field(row, 'codicePrestazione', 'Codice della prestazione', {
                    className: 'codice',
                    maxLength: 40,
                    stretto: true,
                  })}
                  {field(row, 'codiceLoinc', 'Codice LOINC', {
                    className: 'codice',
                    maxLength: 12,
                    stretto: true,
                  })}
                </div>
                <ExamExpectedRange
                  id={`referto-previsto-${row.key}`}
                  row={row}
                  cards={cards.data?.schede ?? null}
                  limits={limits}
                  female={female}
                />
                <LoincUcumSearch
                  onLoinc={(d) => setRow(row.key, { codiceLoinc: d.codice })}
                  onUnit={(u) => setRow(row.key, { unita: u.codice })}
                />
                {d.righe.length > 1 && (
                  <button
                    type="button"
                    className="pulsante pulsante-piatto"
                    onClick={() =>
                      setD((x) => ({ ...x, righe: x.righe.filter((r) => r.key !== row.key) }))
                    }
                  >
                    <Icon name="annulla" /> <span>Togli l’esame {i + 1}</span>
                  </button>
                )}
              </fieldset>
            ))}
            <div className="azioni">
              <button
                type="button"
                className="pulsante"
                disabled={d.righe.length >= max}
                onClick={() => setD((x) => ({ ...x, righe: [...x.righe, newRow()] }))}
              >
                <Icon name="aggiungi" /> <span>Aggiungi un esame</span>
              </button>
              {d.righe.length >= max && (
                <span className="tenue">
                  Al massimo {max} esami per volta: gli altri si registrano dopo.
                </span>
              )}
            </div>
            <div className="campi-in-riga">
              <div className="campo">
                <label htmlFor="referto-note">{prepares ? 'Note per il medico' : 'Note'}</label>
                <input
                  id="referto-note"
                  maxLength={2000}
                  value={d.note}
                  onChange={(e) => setD((x) => ({ ...x, note: e.target.value }))}
                />
              </div>
            </div>
            {!prepares && problemList.length > 0 && (
              <ProblemChoice
                idPrefix="referto-problema"
                problems={problemList}
                catalog={catalog}
                value={chosen}
                onChange={(ids) => setD((x) => ({ ...x, problemi: ids }))}
              />
            )}
            {!prepares && (
              <div className="casella">
                <input
                  id="referto-riservata"
                  type="checkbox"
                  checked={d.riservata}
                  onChange={(e) => setD((x) => ({ ...x, riservata: e.target.checked }))}
                />
                <label htmlFor="referto-riservata">Riservati: li vede solo il medico</label>
              </div>
            )}
            <div className="azioni">
              <button type="submit" className="pulsante pulsante-primario">
                <Icon name="fatto" />{' '}
                <span>
                  {prepares
                    ? 'Prepara per il medico'
                    : reading
                      ? 'Conferma e registra'
                      : 'Registra il referto'}
                </span>
              </button>
            </div>
          </>
        )}
      </fieldset>
      {error && (
        <div className="messaggio messaggio-errore" role="alert">
          <Icon name="avviso" />
          <div>
            <p>
              {problems.length
                ? prepares
                  ? 'La lettura non si può preparare:'
                  : 'Il referto non si può registrare:'
                : error.message}
            </p>
            {problems.length > 0 && (
              <ul>
                {problems.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {done !== null && <Notice kind="fatto">{done}</Notice>}
    </form>
  );
}

/**
 * Le letture dei referti in attesa del medico (D371): chi l'ha preparata e quando, quanti esami e
 * quanti da controllare. Il medico apre una lettura nel modulo per confermarla, o la scarta con il
 * motivo; chi l'ha preparata la può ritirare, con il motivo. Nulla si cancella.
 */
function PendingReadings({
  patientId,
  list,
  onOpen,
  onChanged,
}: {
  patientId: string;
  list: ReadingList;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const [discarding, setDiscarding] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const verb = list.puoConfermare ? 'Scarta' : 'Ritira';

  async function discard(e: FormEvent, id: string) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/pazienti/${patientId}/letture-referti/${id}/scarta`, {
        method: 'POST',
        body: { motivo: reason.trim() },
      });
      setDiscarding(null);
      setReason('');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="riquadro" id="letture-in-attesa" aria-labelledby="titolo-letture">
      <h2 id="titolo-letture">
        <Icon name="storico" /> Letture in attesa del medico
      </h2>
      <p className="aiuto">
        {list.puoConfermare
          ? 'Ogni lettura si apre nel modulo qui sopra: si controllano i valori con il file, si correggono se serve e si conferma.'
          : 'Il medico apre ogni lettura, la controlla con il file e la conferma; fino ad allora i valori non sono in cartella.'}
      </p>
      <ul className="elenco-blocchi">
        {list.letture.map((l) => {
          const mine = l.preparataDa.id === list.utente;
          return (
            <li key={l.id} className="riquadro-interno">
              <p>
                <strong>Referto del {date(l.data)}</strong>
                {l.laboratorio ? `, ${l.laboratorio}` : ''}: {plural(l.esami, 'esame', 'esami')}
                {l.daControllare > 0 && (
                  <>
                    {', '}
                    <span className="esame-segno">
                      <Icon name="avviso" size={16} />
                      {l.daControllare} da controllare
                    </span>
                  </>
                )}
                .{' '}
                <span className="tenue">
                  Preparata da {l.preparataDa.nome} il {dateTime(l.preparataIl)}.
                </span>
              </p>
              <div className="azioni">
                {list.puoConfermare && (
                  <button type="button" className="pulsante" onClick={() => onOpen(l.id)}>
                    <Icon name="fatto" /> <span>Apri per confermare</span>
                  </button>
                )}
                {(list.puoConfermare || mine) && discarding !== l.id && (
                  <button
                    type="button"
                    className="pulsante pulsante-piatto"
                    onClick={() => {
                      setDiscarding(l.id);
                      setReason('');
                      setError(null);
                    }}
                  >
                    <Icon name="annulla" /> <span>{verb} la lettura</span>
                  </button>
                )}
              </div>
              {discarding === l.id && (
                <form onSubmit={(e) => void discard(e, l.id)}>
                  <fieldset disabled={busy}>
                    <legend className="visivamente-nascosto">{verb} la lettura</legend>
                    <div className="campo">
                      <label htmlFor={`scarto-${l.id}`}>Motivo</label>
                      <input
                        id={`scarto-${l.id}`}
                        required
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </div>
                    <div className="azioni">
                      <button type="submit" className="pulsante pulsante-primario">
                        <Icon name="fatto" /> <span>{verb}: la lettura resta nel registro</span>
                      </button>
                      <button
                        type="button"
                        className="pulsante pulsante-piatto"
                        onClick={() => setDiscarding(null)}
                      >
                        <span>Annulla</span>
                      </button>
                    </div>
                  </fieldset>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <ErrorMessage error={error} />
    </section>
  );
}

/**
 * Risultati degli esami (D282): gli ultimi tre referti affiancati, con l'intervallo stampato sul referto.
 * Il valore fuori da minimo e massimo del suo referto è in grassetto, con il simbolo e la parola
 * nel colore degli avvisi (D369). Dalla tappa 15 il medico aggiunge qui i referti; un risultato
 * sbagliato si annulla dalle voci cliniche, come le altre voci. Chi non scrive in cartella ma può
 * preparare le letture dei referti (la segreteria) trova qui il modulo per il medico (D371).
 */
export function ExamsPage() {
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const record = useApi<{ paziente: Patient }>(`/api/pazienti/${id}`);
  const exams = useApi<{ esami: LabResult[]; limiti?: LabLimit[]; puoScrivere?: boolean }>(
    `/api/pazienti/${id}/esami`,
  );
  // Le letture preparate per il medico (D371): chi non può prepararle non le vede.
  const readings = useApi<ReadingList>(`/api/pazienti/${id}/letture-referti`);
  // La lettura da aprire, da «Oggi» (?lettura=…) o dall'elenco.
  const [opening, setOpening] = useState<string | null>(() => params.get('lettura'));
  // Il referto letto con il pulsante dell'IA da un allegato di una richiesta (D462).
  const [fromRequest] = useState<string | null>(() => params.get('richiesta'));
  const [fromAttachment] = useState(() => {
    const richiesta = params.get('richiesta');
    const allegato = params.get('allegato');
    return richiesta && allegato ? { richiesta, allegato } : null;
  });
  if (record.loading && !record.data) return <Loading what="dati della cartella" />;
  if (!record.data) return <ErrorMessage error={record.error} />;
  const p = record.data.paziente;
  const canWrite = exams.data?.puoScrivere === true;
  const canPrepare = readings.data !== null;
  // Il modulo si sceglie quando hanno risposto sia i risultati sia le letture: prima, se le
  // letture arrivano per prime, si monterebbe per un attimo il modulo «prepara», che prende il
  // referto passato dall'importazione (una volta sola) e poi sparisce (giro 919 di «CI»).
  const answered =
    (exams.data !== null || exams.error !== null) &&
    (readings.data !== null || readings.error !== null);
  // Chi prepara senza leggere i risultati: niente tabella, il modulo per il medico.
  const resultsHidden = exams.error?.status === 403 && canPrepare;
  const saved = () => {
    exams.reload();
    readings.reload();
  };
  const opened = () => {
    setOpening(null);
    if (params.has('lettura')) setParams({}, { replace: true });
  };
  const rows = exams.data?.esami ?? [];
  const dates = [...new Set(rows.map((r) => r.data))].sort().reverse().slice(0, COLUMNS);
  const analytes = [...new Set(rows.map((r) => r.esame))].sort((a, b) => a.localeCompare(b, 'it'));
  const cell = (analyte: string, d: string) =>
    rows.find((r) => r.esame === analyte && r.data === d);
  const range = (analyte: string) => {
    const r = rows.find((x) => x.esame === analyte);
    return r ? labRange(r) : '';
  };

  return (
    <>
      <PageHeader
        title="Risultati degli esami"
        trail={
          <>
            <Link to={`/pazienti/${id}`}>
              {p.firstName} {p.lastName}
            </Link>{' '}
            <span aria-hidden="true">/</span> <span>Risultati degli esami</span>
          </>
        }
      />
      <PatientBanner patient={p} />
      {fromRequest && (
        <p className="nota-ia">
          <Icon name="ia" /> Il referto è l’allegato di una richiesta del paziente, letto con l’IA:
          i valori si controllano con il file prima di registrarli.{' '}
          <Link to={`/richieste?scheda=tutte&richiesta=${fromRequest}`}>Torna alla richiesta</Link>
        </p>
      )}
      {/* Qui i risultati; la prescrizione degli esami sta in un'altra pagina (D279, D282). */}
      {!resultsHidden && (
        <p className="tenue">
          Qui si registrano e si leggono i risultati. Gli esami, anche quelli del sangue, si
          prescrivono in{' '}
          <Link to={`/pazienti/${id}/specialistica`}>Visite ed esami da prescrivere</Link>: si
          cercano per nome nel catalogo regionale, o si sceglie un pacchetto dello studio.
        </p>
      )}
      {answered && canWrite && (
        <NewReportForm
          patientId={id!}
          fiscalCode={p.fiscalCode}
          mode="registra"
          openReading={opening}
          onOpened={opened}
          onSaved={saved}
          limits={exams.data?.limiti ?? []}
          female={p.sex === 'F'}
          fromAttachment={fromAttachment}
        />
      )}
      {answered && !canWrite && canPrepare && (
        <NewReportForm
          fromAttachment={fromAttachment}
          patientId={id!}
          fiscalCode={p.fiscalCode}
          mode="prepara"
          onSaved={saved}
          female={p.sex === 'F'}
        />
      )}
      {readings.data && readings.data.letture.length > 0 && (
        <PendingReadings
          patientId={id!}
          list={readings.data}
          onOpen={setOpening}
          onChanged={saved}
        />
      )}
      {/* Gli esami nel tempo, con le schede delle linee guida e il limite del medico (D445). */}
      {!resultsHidden && exams.data && (
        <ExamTimeline
          patientId={id!}
          rows={rows}
          limits={exams.data.limiti ?? []}
          female={p.sex === 'F'}
          canChoose={canWrite}
          onChanged={exams.reload}
        />
      )}
      {!resultsHidden && (
        <section className="riquadro" aria-labelledby="titolo-risultati">
          <h2 id="titolo-risultati">Risultati</h2>
          <ErrorMessage error={exams.error} />
          {exams.loading && !exams.data && <Loading what="esami" />}
          {exams.data && rows.length === 0 && <p className="tenue">Nessun risultato registrato.</p>}
          {dates.length > 0 && (
            <div className="tabella-scorrevole">
              <table className="tabella">
                <caption>
                  Ultimi {dates.length === 1 ? 'referto' : `${dates.length} referti`}; l’ultimo è
                  del {date(dates[0])}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Esame</th>
                    {dates.map((d) => (
                      <th scope="col" key={d}>
                        {date(d)}
                      </th>
                    ))}
                    <th scope="col">Intervallo del laboratorio</th>
                  </tr>
                </thead>
                <tbody>
                  {analytes.map((a) => (
                    <tr key={a}>
                      <th scope="row">{a}</th>
                      {dates.map((d) => {
                        const c = cell(a, d);
                        // Il confronto con l'intervallo del referto di quel giorno (D369).
                        const position = c ? labPosition(c.valore, c) : null;
                        return (
                          <td key={d} className={position ? 'numero esame-fuori' : 'numero'}>
                            {c ? `${c.valore}${c.unita ? ` ${c.unita}` : ''}` : '—'}
                            {position && (
                              <>
                                {' '}
                                <LabFlag position={position} />
                              </>
                            )}
                          </td>
                        );
                      })}
                      <td>{range(a)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Notice kind="info">
            I valori si leggono accanto all’intervallo stampato sul referto. Un valore fuori da
            minimo e massimo del referto di quel giorno è in grassetto, con «Sopra» o «Sotto»; un
            intervallo scritto in altro modo («&lt; 200», «negativo») si legge sul referto, senza
            confronto.
          </Notice>
          {canWrite && (
            <p className="aiuto">
              Un risultato scritto male non si corregge: si annulla con il motivo da{' '}
              <Link to={`/pazienti/${id}/voci?tipo=esame_laboratorio`}>
                Voci cliniche, Esami di laboratorio
              </Link>{' '}
              e si registra di nuovo.
            </p>
          )}
        </section>
      )}
    </>
  );
}
