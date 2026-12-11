import { MEASURES } from '@mmg/domain/clinical';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { CodeSearch, type CodeItem } from '../components/CodeSearch';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { api, ApiError, apiFile, saveFile } from '../lib/api';
import { date, plural } from '../lib/format';
import { useApi } from '../lib/useApi';

/** I criteri come li manda il servizio (D392): tutti facoltativi, almeno uno. */
interface Criteria {
  eta_min?: number;
  eta_max?: number;
  sesso?: 'F' | 'M';
  con_problema?: string[];
  anche_problema?: string[];
  senza_problema?: string[];
  terapia_atc?: string[];
  principio_attivo?: string;
  esenzione?: string[];
  misura?: { misura: string; mesi: number; da?: number; a?: number };
  senza_misura?: { misura: string; mesi: number };
  esame?: {
    loinc?: string[];
    nome?: string;
    mesi: number;
    da?: number;
    a?: number;
    unita?: string;
  };
  senza_esame?: { loinc?: string[]; nome?: string; mesi: number };
}

interface Saved {
  id: string;
  nome: string;
  criteri: Criteria;
}

interface Searches {
  archivi: { id: string; nome: string }[];
  ricerche: Saved[];
}

interface Hit {
  pazienteId: string;
  nome: string;
  cognome: string;
  dataNascita: string;
  eta: number;
  sesso: 'M' | 'F';
}

/** Il corpo dell'esecuzione: lo stesso per l'elenco, la stampa e il CSV. */
interface RunBody {
  criteri: Criteria;
  archivio?: string;
  ricerca?: string;
}

interface Result {
  data: string;
  inCarico: number;
  pazienti: Hit[];
}

/** Il modulo: i campi come li scrive il medico, tutti testo. */
const EMPTY = {
  archivio: '',
  etaMin: '',
  etaMax: '',
  sesso: '',
  conProblema: '',
  ancheProblema: '',
  senzaProblema: '',
  terapiaAtc: '',
  principioAttivo: '',
  esenzione: '',
  misura: '',
  misuraMesi: '12',
  misuraDa: '',
  misuraA: '',
  senzaMisura: '',
  senzaMisuraMesi: '12',
  esameLoinc: '',
  esameNome: '',
  esameMesi: '12',
  esameDa: '',
  esameA: '',
  esameUnita: '',
  senzaEsameLoinc: '',
  senzaEsameNome: '',
  senzaEsameMesi: '12',
};
type Form = typeof EMPTY;

const list = (text: string) =>
  text
    .split(/[\s,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
const num = (text: string) => (text.trim() === '' ? undefined : Number(text.replace(',', '.')));

/** Dal modulo ai criteri: solo i campi scritti. I controlli li fa il servizio. */
export function criteriaOf(f: Form): Criteria {
  const c: Criteria = {};
  const etaMin = num(f.etaMin);
  const etaMax = num(f.etaMax);
  if (etaMin !== undefined) c.eta_min = etaMin;
  if (etaMax !== undefined) c.eta_max = etaMax;
  if (f.sesso === 'F' || f.sesso === 'M') c.sesso = f.sesso;
  const codes: [
    keyof Form,
    'con_problema' | 'anche_problema' | 'senza_problema' | 'terapia_atc' | 'esenzione',
  ][] = [
    ['conProblema', 'con_problema'],
    ['ancheProblema', 'anche_problema'],
    ['senzaProblema', 'senza_problema'],
    ['terapiaAtc', 'terapia_atc'],
    ['esenzione', 'esenzione'],
  ];
  for (const [field, key] of codes) {
    const values = list(f[field]);
    if (values.length) c[key] = values;
  }
  if (f.principioAttivo.trim()) c.principio_attivo = f.principioAttivo.trim();
  if (f.misura) {
    const da = num(f.misuraDa);
    const a = num(f.misuraA);
    c.misura = {
      misura: f.misura,
      mesi: num(f.misuraMesi) ?? 12,
      ...(da !== undefined ? { da } : {}),
      ...(a !== undefined ? { a } : {}),
    };
  }
  if (f.senzaMisura) c.senza_misura = { misura: f.senzaMisura, mesi: num(f.senzaMisuraMesi) ?? 12 };
  const exam = (codes: string, name: string, months: string) => {
    const loinc = list(codes);
    return loinc.length || name.trim()
      ? {
          ...(loinc.length ? { loinc } : {}),
          ...(name.trim() ? { nome: name.trim() } : {}),
          mesi: num(months) ?? 12,
        }
      : undefined;
  };
  const esame = exam(f.esameLoinc, f.esameNome, f.esameMesi);
  if (esame) {
    const da = num(f.esameDa);
    const a = num(f.esameA);
    c.esame = {
      ...esame,
      ...(da !== undefined ? { da } : {}),
      ...(a !== undefined ? { a } : {}),
      ...(f.esameUnita.trim() ? { unita: f.esameUnita.trim() } : {}),
    };
  }
  const senzaEsame = exam(f.senzaEsameLoinc, f.senzaEsameNome, f.senzaEsameMesi);
  if (senzaEsame) c.senza_esame = senzaEsame;
  return c;
}

/** Dai criteri salvati al modulo. */
function formOf(c: Criteria, archivio: string): Form {
  const text = (v: number | undefined) => (v === undefined ? '' : String(v));
  return {
    ...EMPTY,
    archivio,
    etaMin: text(c.eta_min),
    etaMax: text(c.eta_max),
    sesso: c.sesso ?? '',
    conProblema: (c.con_problema ?? []).join(', '),
    ancheProblema: (c.anche_problema ?? []).join(', '),
    senzaProblema: (c.senza_problema ?? []).join(', '),
    terapiaAtc: (c.terapia_atc ?? []).join(', '),
    principioAttivo: c.principio_attivo ?? '',
    esenzione: (c.esenzione ?? []).join(', '),
    misura: c.misura?.misura ?? '',
    misuraMesi: text(c.misura?.mesi ?? 12),
    misuraDa: text(c.misura?.da),
    misuraA: text(c.misura?.a),
    senzaMisura: c.senza_misura?.misura ?? '',
    senzaMisuraMesi: text(c.senza_misura?.mesi ?? 12),
    esameLoinc: (c.esame?.loinc ?? []).join(', '),
    esameNome: c.esame?.nome ?? '',
    esameMesi: text(c.esame?.mesi ?? 12),
    esameDa: text(c.esame?.da),
    esameA: text(c.esame?.a),
    esameUnita: c.esame?.unita ?? '',
    senzaEsameLoinc: (c.senza_esame?.loinc ?? []).join(', '),
    senzaEsameNome: c.senza_esame?.nome ?? '',
    senzaEsameMesi: text(c.senza_esame?.mesi ?? 12),
  };
}

const dictionaryItems = (d: { voci: CodeItem[] }) => d.voci;
/** Il codice scelto nel dizionario, in fondo all'elenco scritto, se non c'è già. */
const withCode = (codes: string, code: string) =>
  list(codes).includes(code) ? codes : [...list(codes), code].join(', ');

/**
 * I criteri sono ancora quelli della ricerca salvata (D392)? Solo allora «Cerca» la nomina nel
 * registro. I criteri salvati passano dal modulo come quelli scritti, così le chiavi sono nello
 * stesso ordine: il servizio li restituisce in un ordine suo.
 */
function isSaved(criteri: Criteria, saved: Saved): boolean {
  return JSON.stringify(criteri) === JSON.stringify(criteriaOf(formOf(saved.criteri, '')));
}

const failure = (e: unknown) =>
  e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile');

/**
 * La ricerca dei pazienti con i criteri scritti dal medico, anche salvata (D294, D383, D392): fra
 * gli assistiti in carico oggi, quelli che hanno tutti i criteri. Il programma non propone criteri
 * già pronti e non dice che cosa fare dei pazienti trovati. Solo il titolare; ogni ricerca va nel
 * registro degli accessi.
 */
export function PatientSearchPage() {
  const id = useId();
  const searches = useApi<Searches>('/api/ricerche');
  const [form, setForm] = useState<Form>(EMPTY);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState('');
  const appLink = useApi<{ archivi: { automatico: boolean }[]; collegamento: boolean }>(
    '/api/app-studio/archivi',
  );
  const canMessage =
    !!appLink.data?.collegamento && !!appLink.data.archivi.some((a) => a.automatico);
  // La ricerca salvata aperta: «Salva» la aggiorna; senza, ne crea una nuova con il nome scritto.
  const [current, setCurrent] = useState<Saved | null>(null);
  const [name, setName] = useState('');

  // La richiesta dell'elenco sullo schermo: la stampa e il CSV la rifanno, non il modulo di adesso.
  const [request, setRequest] = useState<RunBody | null>(null);
  // L'elenco da stampare, rifatto e registrato dal servizio come stampa (D394, punto 13).
  const [printed, setPrinted] = useState<Result | null>(null);

  useEffect(() => {
    if (!printed) return;
    // Finita la stampa l'elenco si toglie: una seconda stampa ripassa dal pulsante e dal registro.
    const done = () => setPrinted(null);
    window.addEventListener('afterprint', done);
    window.print();
    return () => window.removeEventListener('afterprint', done);
  }, [printed]);

  const set = (key: keyof Form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const field = (key: keyof Form | 'nome') => `${id}-${key}`;

  async function run(criteri: Criteria, archivio: string, ricerca?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const body: RunBody = {
      criteri,
      ...(archivio ? { archivio } : {}),
      ...(ricerca ? { ricerca } : {}),
    };
    try {
      setResult(await api<Result>('/api/ricerche/esegui', { method: 'POST', body }));
      setRequest(body);
    } catch (err) {
      setResult(null);
      setRequest(null);
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  /** La stampa dell'elenco: il servizio rifà la ricerca, la registra come stampa e la manda. */
  async function printList() {
    if (!request) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const out = await api<Result>('/api/ricerche/stampa', { method: 'POST', body: request });
      setResult(out);
      setPrinted(out);
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  /** Il CSV dell'elenco: il servizio rifà la ricerca e la registra come esportazione. */
  async function downloadCsv() {
    if (!request || !result) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      saveFile(await apiFile('/api/ricerche/csv', request), `ricerca-pazienti-${result.data}.csv`);
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  /**
   * I soli codici fiscali dei trovati, per un gruppo dell'app dello studio (Ready!, scambio 2,
   * D451): il servizio rifà la ricerca e la registra; il nome del file non dice il criterio.
   */
  async function downloadFiscalCodes() {
    if (!request || !result) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      saveFile(
        await apiFile('/api/ricerche/codici-fiscali', request),
        `codici-fiscali-${result.data}.csv`,
      );
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Versione completa: un messaggio dell'app dello studio ai pazienti trovati (D451). Il servizio
   * rifà la ricerca, la registra e manda il testo solo ai pazienti degli archivi che mandano
   * l'elenco all'app.
   */
  async function sendMessage() {
    if (!request || !message.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api<{ trovati: number; inviati: number; destinatari: number }>(
        '/api/ricerche/messaggio-app',
        { method: 'POST', body: { ...request, testo: message } },
      );
      setNotice(
        `Messaggio mandato: l’app lo consegna a ${plural(r.destinatari, 'paziente', 'pazienti')} su ${r.inviati}` +
          (r.trovati > r.inviati
            ? `; ${r.trovati - r.inviati} dei trovati sono in archivi che non mandano l’elenco all’app.`
            : '.'),
      );
      setMessage('');
      setWriting(false);
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const body = { nome: name.trim(), criteri: criteriaOf(form) };
    try {
      if (current) {
        await api(`/api/ricerche/${current.id}`, { method: 'PUT', body });
        setCurrent({ ...current, ...body });
      } else {
        const { id: newId } = await api<{ id: string }>('/api/ricerche', { method: 'POST', body });
        setCurrent({ id: newId, ...body });
      }
      setNotice(`Ricerca «${body.nome}» salvata.`);
      searches.reload();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(s: Saved) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/api/ricerche/${s.id}`, { method: 'DELETE' });
      if (current?.id === s.id) setCurrent(null);
      setNotice(`Ricerca «${s.nome}» eliminata.`);
      searches.reload();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  function open(s: Saved, execute: boolean) {
    const next = formOf(s.criteri, form.archivio);
    setForm(next);
    setCurrent(s);
    setName(s.nome);
    if (execute) void run(criteriaOf(next), next.archivio, s.id);
  }

  const trail = (
    <>
      <Link to="/archivio">Archivio</Link> <span aria-hidden="true">/</span>{' '}
      <span>Ricerca dei pazienti</span>
    </>
  );
  if (searches.loading && !searches.data)
    return (
      <>
        <PageHeader title="Ricerca dei pazienti" trail={trail} />
        <Loading what="ricerche" />
      </>
    );
  if (!searches.data)
    return (
      <>
        <PageHeader title="Ricerca dei pazienti" trail={trail} />
        <ErrorMessage error={searches.error} />
      </>
    );
  const archives = Array.isArray(searches.data.archivi) ? searches.data.archivi : [];
  const saved = Array.isArray(searches.data.ricerche) ? searches.data.ricerche : [];
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const criteri = criteriaOf(form);
    void run(criteri, form.archivio, current && isSaved(criteri, current) ? current.id : undefined);
  };
  const measureOptions = MEASURES.map((m) => (
    <option key={m.key} value={m.key}>
      {m.label} ({m.unit})
    </option>
  ));
  const unit = MEASURES.find((m) => m.key === form.misura)?.unit;
  const examWritten = !!(form.esameLoinc.trim() || form.esameNome.trim());
  const noExamWritten = !!(form.senzaEsameLoinc.trim() || form.senzaEsameNome.trim());

  return (
    <>
      <PageHeader title="Ricerca dei pazienti" trail={trail} />
      <p className="tenue">
        Fra gli assistiti in carico oggi, quelli che hanno tutti i criteri scritti qui. I criteri li
        scrive il medico: il programma non ne propone. Ogni ricerca va nel registro degli accessi,
        con i pazienti trovati.
      </p>
      <ErrorMessage error={error} />
      {notice && <Notice kind="fatto">{notice}</Notice>}

      {saved.length > 0 && (
        <section className="riquadro no-stampa" aria-labelledby={`${id}-salvate`}>
          <h2 id={`${id}-salvate`}>
            <Icon name="elenco" /> Ricerche salvate
          </h2>
          <ul className="elenco-ricerche">
            {saved.map((s) => (
              <li key={s.id}>
                <span className="ricerca-nome">{s.nome}</span>
                <button
                  type="button"
                  className="pulsante"
                  disabled={busy}
                  onClick={() => open(s, true)}
                >
                  Esegui<span className="visivamente-nascosto">{` «${s.nome}»`}</span>
                </button>
                <button
                  type="button"
                  className="pulsante pulsante-piatto"
                  disabled={busy}
                  onClick={() => open(s, false)}
                >
                  Modifica<span className="visivamente-nascosto">{` «${s.nome}»`}</span>
                </button>
                <button
                  type="button"
                  className="pulsante pulsante-piatto"
                  disabled={busy}
                  onClick={() => void remove(s)}
                >
                  Elimina<span className="visivamente-nascosto">{` «${s.nome}»`}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <form className="riquadro modulo-ricerca no-stampa" onSubmit={onSubmit}>
        <h2>Criteri{current ? ` di «${current.nome}»` : ''}</h2>
        {archives.length > 1 && (
          <div className="campo campo-stretto">
            <label htmlFor={field('archivio')}>Archivio</label>
            <select
              id={field('archivio')}
              value={form.archivio}
              onChange={(e) => set('archivio')(e.target.value)}
            >
              <option value="">Tutti i miei archivi</option>
              {archives.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
          </div>
        )}
        <fieldset>
          <legend>Età e sesso</legend>
          <div className="campi-riga">
            <div className="campo campo-stretto">
              <label htmlFor={field('etaMin')}>Età da (anni compiuti)</label>
              <input
                id={field('etaMin')}
                inputMode="numeric"
                value={form.etaMin}
                onChange={(e) => set('etaMin')(e.target.value)}
              />
            </div>
            <div className="campo campo-stretto">
              <label htmlFor={field('etaMax')}>Età fino a</label>
              <input
                id={field('etaMax')}
                inputMode="numeric"
                value={form.etaMax}
                onChange={(e) => set('etaMax')(e.target.value)}
              />
            </div>
            <div className="campo campo-stretto">
              <label htmlFor={field('sesso')}>Sesso</label>
              <select
                id={field('sesso')}
                value={form.sesso}
                onChange={(e) => set('sesso')(e.target.value)}
              >
                <option value="">Tutti</option>
                <option value="F">Femminile</option>
                <option value="M">Maschile</option>
              </select>
            </div>
          </div>
        </fieldset>
        <fieldset>
          <legend>Problemi aperti oggi</legend>
          <p className="tenue">
            Codici ICD-9-CM, anche solo l’inizio («250» per tutti i 250.x), separati da virgole.
          </p>
          {(
            [
              ['conProblema', 'Con uno di questi codici'],
              ['ancheProblema', 'E anche con uno di questi'],
              ['senzaProblema', 'Senza nessuno di questi'],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="campo">
              <label htmlFor={field(key)}>{label}</label>
              <input
                id={field(key)}
                className="codice"
                value={form[key]}
                onChange={(e) => set(key)(e.target.value)}
              />
            </div>
          ))}
        </fieldset>
        <fieldset>
          <legend>Terapie non concluse ed esenzioni in corso</legend>
          <div className="campo">
            <label htmlFor={field('terapiaAtc')}>
              Codici ATC del farmaco, anche solo l’inizio, separati da virgole
            </label>
            <input
              id={field('terapiaAtc')}
              className="codice"
              value={form.terapiaAtc}
              onChange={(e) => set('terapiaAtc')(e.target.value)}
            />
          </div>
          <div className="campo">
            <label htmlFor={field('principioAttivo')}>Principio attivo che contiene</label>
            <input
              id={field('principioAttivo')}
              value={form.principioAttivo}
              onChange={(e) => set('principioAttivo')(e.target.value)}
            />
          </div>
          <div className="campo">
            <label htmlFor={field('esenzione')}>Codici di esenzione, separati da virgole</label>
            <input
              id={field('esenzione')}
              className="codice"
              value={form.esenzione}
              onChange={(e) => set('esenzione')(e.target.value)}
            />
          </div>
        </fieldset>
        <fieldset>
          <legend>Misure</legend>
          <div className="campi-riga">
            <div className="campo">
              <label htmlFor={field('misura')}>Ultima misura di</label>
              <select
                id={field('misura')}
                value={form.misura}
                onChange={(e) => set('misura')(e.target.value)}
              >
                <option value="">Nessun criterio</option>
                {measureOptions}
              </select>
            </div>
            {form.misura && (
              <>
                <div className="campo campo-stretto">
                  <label htmlFor={field('misuraMesi')}>Negli ultimi mesi</label>
                  <input
                    id={field('misuraMesi')}
                    inputMode="numeric"
                    value={form.misuraMesi}
                    onChange={(e) => set('misuraMesi')(e.target.value)}
                  />
                </div>
                <div className="campo campo-stretto">
                  <label htmlFor={field('misuraDa')}>{`Da (${unit})`}</label>
                  <input
                    id={field('misuraDa')}
                    inputMode="decimal"
                    value={form.misuraDa}
                    onChange={(e) => set('misuraDa')(e.target.value)}
                  />
                </div>
                <div className="campo campo-stretto">
                  <label htmlFor={field('misuraA')}>{`A (${unit})`}</label>
                  <input
                    id={field('misuraA')}
                    inputMode="decimal"
                    value={form.misuraA}
                    onChange={(e) => set('misuraA')(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>
          <div className="campi-riga">
            <div className="campo">
              <label htmlFor={field('senzaMisura')}>Nessuna misura di</label>
              <select
                id={field('senzaMisura')}
                value={form.senzaMisura}
                onChange={(e) => set('senzaMisura')(e.target.value)}
              >
                <option value="">Nessun criterio</option>
                {measureOptions}
              </select>
            </div>
            {form.senzaMisura && (
              <div className="campo campo-stretto">
                <label htmlFor={field('senzaMisuraMesi')}>Negli ultimi mesi</label>
                <input
                  id={field('senzaMisuraMesi')}
                  inputMode="numeric"
                  value={form.senzaMisuraMesi}
                  onChange={(e) => set('senzaMisuraMesi')(e.target.value)}
                />
              </div>
            )}
          </div>
        </fieldset>
        <fieldset>
          <legend>Esami di laboratorio</legend>
          <p className="tenue">
            L’esame si riconosce dal codice LOINC scelto nel referto o dalle lettere del nome
            scritto sul referto. Con i valori conta l’ultimo risultato, se è un numero con l’unità
            scritta qui.
          </p>
          <div className="campi-riga">
            <div className="campo">
              <label htmlFor={field('esameLoinc')}>
                Un risultato dell’esame: codici LOINC, separati da virgole
              </label>
              <input
                id={field('esameLoinc')}
                className="codice"
                value={form.esameLoinc}
                onChange={(e) => set('esameLoinc')(e.target.value)}
              />
            </div>
            <div className="campo">
              <label htmlFor={field('esameNome')}>Un risultato dell’esame: nome che contiene</label>
              <input
                id={field('esameNome')}
                value={form.esameNome}
                onChange={(e) => set('esameNome')(e.target.value)}
              />
            </div>
          </div>
          <CodeSearch
            label="Cerca l’esame nel dizionario LOINC"
            fieldLabel="Dizionario LOINC del Ministero: parole in inglese o codice"
            hint="Le descrizioni sono in inglese e abbreviate, come nel file del Ministero: per esempio «HbA1c», o il codice stampato sul referto."
            path="/api/voci-cliniche/loinc"
            items={dictionaryItems}
            onPick={(d) => set('esameLoinc')(withCode(form.esameLoinc, d.codice))}
          />
          {examWritten && (
            <div className="campi-riga">
              <div className="campo campo-stretto">
                <label htmlFor={field('esameMesi')}>Negli ultimi mesi</label>
                <input
                  id={field('esameMesi')}
                  inputMode="numeric"
                  value={form.esameMesi}
                  onChange={(e) => set('esameMesi')(e.target.value)}
                />
              </div>
              <div className="campo campo-stretto">
                <label htmlFor={field('esameDa')}>Ultimo valore da</label>
                <input
                  id={field('esameDa')}
                  inputMode="decimal"
                  value={form.esameDa}
                  onChange={(e) => set('esameDa')(e.target.value)}
                />
              </div>
              <div className="campo campo-stretto">
                <label htmlFor={field('esameA')}>Ultimo valore a</label>
                <input
                  id={field('esameA')}
                  inputMode="decimal"
                  value={form.esameA}
                  onChange={(e) => set('esameA')(e.target.value)}
                />
              </div>
              <div className="campo campo-stretto">
                <label htmlFor={field('esameUnita')}>Unità, come sul referto</label>
                <input
                  id={field('esameUnita')}
                  className="codice"
                  value={form.esameUnita}
                  onChange={(e) => set('esameUnita')(e.target.value)}
                />
              </div>
            </div>
          )}
          <div className="campi-riga">
            <div className="campo">
              <label htmlFor={field('senzaEsameLoinc')}>
                Nessun risultato dell’esame: codici LOINC, separati da virgole
              </label>
              <input
                id={field('senzaEsameLoinc')}
                className="codice"
                value={form.senzaEsameLoinc}
                onChange={(e) => set('senzaEsameLoinc')(e.target.value)}
              />
            </div>
            <div className="campo">
              <label htmlFor={field('senzaEsameNome')}>
                Nessun risultato dell’esame: nome che contiene
              </label>
              <input
                id={field('senzaEsameNome')}
                value={form.senzaEsameNome}
                onChange={(e) => set('senzaEsameNome')(e.target.value)}
              />
            </div>
            {noExamWritten && (
              <div className="campo campo-stretto">
                <label htmlFor={field('senzaEsameMesi')}>Negli ultimi mesi</label>
                <input
                  id={field('senzaEsameMesi')}
                  inputMode="numeric"
                  value={form.senzaEsameMesi}
                  onChange={(e) => set('senzaEsameMesi')(e.target.value)}
                />
              </div>
            )}
          </div>
          <CodeSearch
            label="Cerca nel dizionario LOINC l’esame che manca"
            fieldLabel="Dizionario LOINC del Ministero, per l’esame che manca: parole in inglese o codice"
            hint="Le descrizioni sono in inglese e abbreviate, come nel file del Ministero."
            path="/api/voci-cliniche/loinc"
            items={dictionaryItems}
            onPick={(d) => set('senzaEsameLoinc')(withCode(form.senzaEsameLoinc, d.codice))}
          />
        </fieldset>
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
            <Icon name="cerca" /> <span>Cerca</span>
          </button>
          <button
            type="button"
            className="pulsante pulsante-piatto"
            disabled={busy}
            onClick={() => {
              setForm(EMPTY);
              setCurrent(null);
              setName('');
              setResult(null);
              setNotice(null);
              setError(null);
            }}
          >
            Pulisci
          </button>
        </div>
        <div className="campi-riga salva-ricerca">
          <div className="campo">
            <label htmlFor={field('nome')}>Nome della ricerca</label>
            <input id={field('nome')} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <button
            type="button"
            className="pulsante"
            disabled={busy || !name.trim()}
            onClick={() => void save()}
          >
            {current ? 'Salva le modifiche' : 'Salva la ricerca'}
          </button>
        </div>
      </form>

      {result && (
        // L'elenco sullo schermo non va in stampa: si stampa con il pulsante, che lo registra.
        <section className="riquadro no-stampa" aria-labelledby={`${id}-trovati`}>
          <h2 id={`${id}-trovati`}>
            {`Trovati ${plural(result.pazienti.length, 'paziente', 'pazienti')} su ${result.inCarico} in carico il ${date(result.data)}`}
          </h2>
          {result.pazienti.length === 0 ? (
            <p>Nessun paziente con tutti i criteri.</p>
          ) : (
            <>
              <div className="azioni">
                <button type="button" onClick={() => void printList()} disabled={busy || !request}>
                  <Icon name="stampa" /> <span>Stampa l’elenco</span>
                </button>
                <button
                  type="button"
                  onClick={() => void downloadCsv()}
                  disabled={busy || !request}
                >
                  <Icon name="archivio" /> <span>Scarica l’elenco in CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => void downloadFiscalCodes()}
                  disabled={busy || !request}
                >
                  <Icon name="archivio" /> <span>Codici fiscali per l’app</span>
                </button>
                {canMessage && (
                  <button
                    type="button"
                    onClick={() => setWriting(!writing)}
                    disabled={busy || !request}
                    aria-expanded={writing}
                  >
                    <Icon name="elenco" /> <span>Messaggio nell’app</span>
                  </button>
                )}
              </div>
              {writing && canMessage && (
                <div className="riquadro-interno">
                  <div className="campo">
                    <label htmlFor={`${id}-messaggio`}>Messaggio ai pazienti trovati</label>
                    <textarea
                      id={`${id}-messaggio`}
                      rows={3}
                      maxLength={1000}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      aria-describedby={`${id}-messaggio-aiuto`}
                    />
                  </div>
                  <p className="aiuto" id={`${id}-messaggio-aiuto`}>
                    <Icon name="avviso" /> Arriva nell’app a ogni paziente trovato degli archivi che
                    mandano l’elenco; la notifica dice solo che c’è un messaggio dello studio. Il
                    testo non deve dire il criterio della ricerca né altri dati sanitari, e non
                    porta il numero di una ricetta.
                  </p>
                  <div className="azioni">
                    <button
                      type="button"
                      className="pulsante pulsante-primario"
                      onClick={() => void sendMessage()}
                      disabled={busy || !message.trim()}
                    >
                      <Icon name="fatto" />{' '}
                      <span>{`Manda a ${plural(result.pazienti.length, 'paziente', 'pazienti')}`}</span>
                    </button>
                    <button type="button" onClick={() => setWriting(false)} disabled={busy}>
                      Annulla
                    </button>
                  </div>
                </div>
              )}
              <p className="tenue">
                La stampa e il CSV rifanno la ricerca con gli stessi criteri e vanno nel registro
                degli accessi, con i pazienti trovati. «Codici fiscali per l’app» scarica solo i
                codici fiscali, per un gruppo dell’app delle prenotazioni: il nome del file, e
                quello da dare al gruppo nell’app, non devono dire il criterio della ricerca.
              </p>
              <div className="tabella-scorrevole">
                <table className="tabella tabella-ricerca">
                  <thead>
                    <tr>
                      <th scope="col">Paziente</th>
                      <th scope="col">Data di nascita</th>
                      <th scope="col">Età</th>
                      <th scope="col">Sesso</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.pazienti.map((p) => (
                      <tr key={p.pazienteId}>
                        <td>
                          <Link to={`/pazienti/${p.pazienteId}`}>
                            {p.cognome} {p.nome}
                          </Link>
                        </td>
                        <td>{date(p.dataNascita)}</td>
                        <td>{p.eta}</td>
                        <td>{p.sesso}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
      {printed && (
        <section className="solo-stampa" aria-label="Elenco da stampare">
          <h2>
            {`Pazienti trovati: ${printed.pazienti.length} su ${printed.inCarico} in carico il ${date(printed.data)}`}
          </h2>
          {current && request?.ricerca === current.id && <p>{`Ricerca: ${current.nome}`}</p>}
          <table className="tabella">
            <thead>
              <tr>
                <th scope="col">Paziente</th>
                <th scope="col">Data di nascita</th>
                <th scope="col">Età</th>
                <th scope="col">Sesso</th>
              </tr>
            </thead>
            <tbody>
              {printed.pazienti.map((p) => (
                <tr key={p.pazienteId}>
                  <td>
                    {p.cognome} {p.nome}
                  </td>
                  <td>{date(p.dataNascita)}</td>
                  <td>{p.eta}</td>
                  <td>{p.sesso}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
