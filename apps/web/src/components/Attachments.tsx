import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MAX_MB,
  ATTACHMENT_NAME_MAX,
  ATTACHMENT_REASON_MAX,
  ATTACHMENT_TYPES,
} from '@mmg/domain/supplies';
import { useEffect, useId, useState, type DragEvent, type FormEvent } from 'react';
import { api, ApiError, query } from '../lib/api';
import { date, dateTime, fileSize } from '../lib/format';
import { useApi } from '../lib/useApi';
import { ErrorMessage, Loading, Notice } from './common';
import { Icon } from './Icon';
import { PhoneScan, type ScanView } from './PhoneScan';
import { ReporterPhrases } from './ReporterPhrases';
import {
  AnalysisButtons,
  ReviewChoiceButtons,
  reviewText,
  toAnalyze,
  type ReviewChoice,
  type ReviewOutcome,
  type ReviewState,
} from './ReviewChoice';
import { ScannerScan, type DesktopScanView } from './ScannerScan';

/**
 * La voce di cui si mostrano gli allegati (D376, D389): la terapia, la riga di una ricetta (anche
 * preparata e non firmata: il servizio trova la sua voce), oppure il tipo e la chiave della voce
 * degli elenchi dei prescritti, con il nome che si vede.
 */
export type AttachmentOwner =
  | { terapia: string }
  | { riga: string }
  | { tipo: 'farmaco' | 'prestazione'; chiave: string; nomeVoce: string };

interface AttachmentRow {
  id: string;
  nome: string;
  tipo: string;
  dimensione: number;
  aggiuntoIl: string;
  aggiuntoDa: string | null;
  /** Arrivato da un'altra cartella (D397): quando e chi l'ha spostato. */
  arrivato: { il: string; da: string | null } | null;
  /** Segnalato dalla segreteria: è di un altro paziente (D397). */
  segnalato: { il: string; da: string | null } | null;
  /** La scelta sul documento (D472); nessuna per i documenti messi prima. */
  scelta: ReviewState | null;
}

/** La traccia di un documento tolto perché di un altro paziente (D397). */
interface TraceRow {
  id: string;
  il: string;
  da: string | null;
  motivo: string;
}

interface AttachmentList {
  allegati: AttachmentRow[];
  tracce: TraceRow[];
  puoAllegare: boolean;
  puoAprire: boolean;
  puoSegnalare: boolean;
  /** Le scansioni dal telefono di chi guarda, ancora aperte (D418). */
  scansioni: ScanView[];
  /** E quelle con lo scanner di un PC dello studio (D433). */
  scansioniScanner?: DesktopScanView[];
}

/** Un paziente dello studio fra cui scegliere quello giusto (D397). */
interface PatientHit {
  id: string;
  nome: string;
  cognome: string;
  dataNascita: string;
  codiceFiscale: string;
}

const TYPES: readonly string[] = ATTACHMENT_TYPES;

/** Il file scelto, in base64 per il servizio, che ricontrolla tipo e dimensione. */
export function readAttachment(
  file: File,
): Promise<{ nome: string; tipo: string; contenuto: string }> {
  return new Promise((resolve, reject) => {
    if (!TYPES.includes(file.type)) {
      reject(new ApiError(400, `«${file.name}»: si allegano solo PDF, JPEG e PNG`));
      return;
    }
    if (file.size > ATTACHMENT_MAX_BYTES) {
      reject(
        new ApiError(
          400,
          `«${file.name}» supera ${ATTACHMENT_MAX_MB} MB: va ridotto prima di allegarlo`,
        ),
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : '';
      resolve({
        nome: file.name.slice(0, ATTACHMENT_NAME_MAX),
        tipo: file.type,
        contenuto: url.slice(url.indexOf(',') + 1),
      });
    };
    reader.onerror = () => reject(new ApiError(0, `«${file.name}» non si legge`));
    reader.readAsDataURL(file);
  });
}

/** La dimensione di un file (in `lib/format`, anche per la scansione dal telefono). */
export { fileSize };

const ownerQuery = (o: AttachmentOwner) =>
  'terapia' in o
    ? { terapia: o.terapia }
    : 'riga' in o
      ? { riga: o.riga }
      : { tipo: o.tipo, chiave: o.chiave };

/** Sui dispositivi con lo schermo da toccare (tablet e telefono) si offre la fotocamera. */
function useTouchScreen(): boolean {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const m = window.matchMedia?.('(pointer: coarse)');
    if (!m) return;
    setTouch(m.matches);
    const on = () => setTouch(m.matches);
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);
  return touch;
}

type Step =
  | { kind: 'nomi'; names: Record<string, string> }
  | { kind: 'togli'; reason: string }
  | {
      kind: 'sposta';
      reason: string;
      query: string;
      patient: PatientHit | null;
      /** Il paziente giusto non è fra gli assistiti dello studio: il file si cancella. */
      outside: boolean;
    };

/**
 * «Allegati» della voce (D376): data e ora, nome e dimensione di ogni documento; «Aggiungi un
 * file», scelto o trascinato, e la fotocamera su tablet e telefono, con la scelta di chi allega:
 * da analizzare dal medico o chiuso con i dati in cartella (D472); «Apri», «Cambia il nome» e
 * «Togli», anche su più allegati scelti. Allega chi può (il medico, la segreteria per i documenti
 * che riceve); apre, cambia il nome e toglie il medico. Togliere chiede il motivo: l'allegato
 * resta nello storico e nella cronologia.
 */
export function Attachments({
  patientId,
  owner,
  title = 'Allegati',
  onChange,
}: {
  patientId: string;
  owner: AttachmentOwner;
  /** Il titolo del gruppo; null dentro un riquadro che ha già il suo titolo «Allegati». */
  title?: string | null;
  /** Dopo un cambiamento, con quanti allegati ha ora la voce: per i conti degli elenchi. */
  onChange?: (count: number) => void;
}) {
  const base = `/api/pazienti/${patientId}/allegati-voce`;
  const list = useApi<AttachmentList>(`${base}${query(ownerQuery(owner))}`);
  const touch = useTouchScreen();
  const ids = useId();
  const [selected, setSelected] = useState<string[]>([]);
  const [step, setStep] = useState<Step | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  // I file scelti, che aspettano la scelta di chi allega (D472): nessuna preselezione.
  const [pending, setPending] = useState<File[] | null>(null);
  // I pazienti dello studio che rispondono a quanto scritto, per «Sposta in un'altra cartella».
  const [found, setFound] = useState<PatientHit[]>([]);
  const searchText = step?.kind === 'sposta' && !step.outside ? step.query.trim() : '';
  useEffect(() => {
    if (searchText.length < 2) {
      setFound([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      api<{ pazienti: PatientHit[] }>(`/api/pazienti${query({ q: searchText })}`)
        .then((r) => {
          if (live) setFound(r.pazienti.filter((p) => p.id !== patientId).slice(0, 10));
        })
        .catch(() => {
          if (live) setFound([]);
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [searchText, patientId]);

  const rows = list.data?.allegati ?? [];
  const canOpen = list.data?.puoAprire ?? false;
  const canFlag = list.data?.puoSegnalare ?? false;
  const traces = list.data?.tracce ?? [];
  const chosen = rows.filter((r) => selected.includes(r.id));
  const changed = (message: string) => {
    setDone(message);
    setSelected([]);
    setStep(null);
    list.reload();
  };
  // Il conto della voce, ogni volta che l'elenco si rilegge.
  const count = list.data?.allegati.length;
  useEffect(() => {
    if (count !== undefined) onChange?.(count);
    // onChange cambia a ogni disegno del genitore: conta solo il numero.
  }, [count]);

  /** I file scelti o trascinati aspettano la scelta; i file che non vanno si dicono subito. */
  function choose(files: readonly File[]) {
    if (files.length === 0) return;
    setError(null);
    setDone(null);
    const wrong = files.find((f) => !TYPES.includes(f.type) || f.size > ATTACHMENT_MAX_BYTES);
    if (wrong) {
      readAttachment(wrong).catch((e: unknown) =>
        setError(e instanceof ApiError ? e : new ApiError(0, `«${wrong.name}» non si legge`)),
      );
      return;
    }
    setPending([...files]);
  }

  async function upload(files: readonly File[], scelta: ReviewChoice) {
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const added: string[] = [];
    try {
      for (const f of files) {
        const file = await readAttachment(f);
        await api(base, { method: 'POST', body: { ...owner, file, scelta } });
        added.push(file.nome);
      }
      setPending(null);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
      if (added.length)
        changed(
          `${added.length === 1 ? 'Allegato aggiunto' : `${added.length} allegati aggiunti`}${
            scelta === 'medico' ? ', da analizzare dal medico' : ', chiuso con i dati in cartella'
          }: ${added.join(', ')}`,
        );
    }
  }

  /** Il medico toglie il segno «da analizzare», con una scelta (D472). */
  async function analyze(id: string, esito: ReviewOutcome) {
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/analizzato`, { method: 'POST', body: { allegato: id, esito } });
      changed(
        esito === 'cartella'
          ? 'Segno tolto: i dati del documento sono in cartella'
          : 'Segno tolto: documento analizzato',
      );
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  /** La segnalazione della segreteria, o la sua chiusura del medico (D397). */
  async function flag(id: string, close: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/segnala${close ? '/chiudi' : ''}`, {
        method: 'POST',
        body: { allegato: id },
      });
      changed(
        close
          ? 'Segnalazione chiusa: il documento è di questo paziente e resta qui'
          : 'Segnalato al medico: lo sposta lui nella cartella del paziente giusto',
      );
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!step) return;
    setBusy(true);
    setError(null);
    try {
      if (step.kind === 'nomi') {
        const nomi = chosen.map((r) => ({ id: r.id, nome: (step.names[r.id] ?? r.nome).trim() }));
        await api(`${base}/nomi`, { method: 'POST', body: { nomi } });
        changed(
          `${nomi.length === 1 ? 'Nome cambiato' : 'Nomi cambiati'}: il nome di prima resta nello storico`,
        );
      } else if (step.kind === 'sposta') {
        await api(`${base}/sposta`, {
          method: 'POST',
          body: {
            allegato: chosen[0]!.id,
            motivo: step.reason.trim(),
            ...(step.outside ? { fuoriDalloStudio: true } : { paziente: step.patient!.id }),
          },
        });
        changed(
          step.outside
            ? 'Il file è cancellato: qui resta la traccia, con il motivo'
            : 'Documento spostato nella cartella del paziente giusto: qui resta la traccia, con il motivo',
        );
      } else {
        await api(`${base}/togli`, {
          method: 'POST',
          body: { allegati: chosen.map((r) => r.id), motivo: step.reason.trim() },
        });
        changed(
          chosen.length === 1
            ? 'Allegato tolto: resta nello storico, con il motivo'
            : `${chosen.length} allegati tolti: restano nello storico, con il motivo`,
        );
      }
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  /** «Apri» sugli scelti: una scheda per file; se il browser ne blocca qualcuna, lo si dice. */
  function openChosen() {
    let blocked = 0;
    for (const r of chosen) if (!window.open(`${base}/${r.id}`, '_blank', 'noopener')) blocked++;
    // Con «noopener» alcuni browser restituiscono null anche quando aprono: si avvisa solo se
    // nessuna scheda risulta aperta e i file erano più di uno.
    setDone(
      blocked > 0 && blocked === chosen.length && chosen.length > 1
        ? 'Se il browser ha aperto un file solo, apri gli altri con «Apri» sulla riga.'
        : null,
    );
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!busy && !pending) choose(Array.from(e.dataTransfer.files));
  };

  if (list.loading && !list.data) return <Loading what="allegati" />;
  if (!list.data) return <ErrorMessage error={list.error} />;
  return (
    <div
      className="allegati"
      role="group"
      {...(title ? { 'aria-labelledby': `${ids}-titolo` } : { 'aria-label': 'Allegati' })}
    >
      {title ? (
        <p className="allegati-titolo" id={`${ids}-titolo`}>
          <strong>{title}</strong>
          <span className="tenue"> · {rows.length === 0 ? 'nessuno' : rows.length}</span>
        </p>
      ) : (
        rows.length === 0 && <p className="tenue">Nessun allegato.</p>
      )}
      {rows.length > 0 && (
        <ul className="allegati-elenco">
          {rows.map((r) => (
            <li key={r.id}>
              {canOpen ? (
                <span className="casella">
                  <input
                    type="checkbox"
                    id={`${ids}-${r.id}`}
                    checked={selected.includes(r.id)}
                    disabled={busy || step !== null}
                    onChange={(e) =>
                      setSelected((s) =>
                        e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id),
                      )
                    }
                  />
                  <label htmlFor={`${ids}-${r.id}`} className="allegato-nome">
                    {r.nome}
                  </label>
                </span>
              ) : (
                <span className="allegato-nome">{r.nome}</span>
              )}
              <span className="tenue allegato-dati">
                {dateTime(r.aggiuntoIl)} · {fileSize(r.dimensione)}
                {r.aggiuntoDa && ` · ${r.aggiuntoDa}`}
                {r.arrivato &&
                  ` · arrivato da un’altra cartella il ${dateTime(r.arrivato.il)}${r.arrivato.da ? `, ${r.arrivato.da}` : ''}`}
              </span>
              {r.scelta && (
                <span
                  className={
                    toAnalyze(r.scelta) ? 'allegato-da-analizzare' : 'tenue allegato-scelta'
                  }
                >
                  {toAnalyze(r.scelta) && <Icon name="avviso" />} {reviewText(r.scelta)}
                </span>
              )}
              {canOpen && toAnalyze(r.scelta) && step === null && (
                <AnalysisButtons
                  name={r.nome}
                  busy={busy}
                  onClose={(esito) => void analyze(r.id, esito)}
                />
              )}
              {r.segnalato && (
                <span className="allegato-segnalato">
                  <Icon name="avviso" /> <strong>Segnalato:</strong> è di un altro paziente (
                  {dateTime(r.segnalato.il)}
                  {r.segnalato.da && `, ${r.segnalato.da}`})
                </span>
              )}
              {!canOpen && canFlag && !r.segnalato && (
                <button
                  type="button"
                  className="pulsante pulsante-piatto pulsante-piccolo"
                  disabled={busy}
                  aria-label={`Segnala che «${r.nome}» è di un altro paziente`}
                  onClick={() => void flag(r.id, false)}
                >
                  <Icon name="avviso" /> <span>È di un altro paziente</span>
                </button>
              )}
              {canOpen && r.segnalato && step === null && (
                <button
                  type="button"
                  className="pulsante pulsante-piatto pulsante-piccolo"
                  disabled={busy}
                  aria-label={`«${r.nome}» è di questo paziente`}
                  onClick={() => void flag(r.id, true)}
                >
                  <Icon name="fatto" /> <span>È di questo paziente</span>
                </button>
              )}
              {canOpen && (
                <a
                  className="pulsante pulsante-piatto pulsante-piccolo"
                  href={`${base}/${r.id}`}
                  target="_blank"
                  rel="noopener"
                  aria-label={`Apri ${r.nome}`}
                >
                  <Icon name="apri" /> <span>Apri</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {traces.length > 0 && (
        <ul className="allegati-tracce" aria-label="Documenti tolti perché di un altro paziente">
          {traces.map((x) => (
            <li key={x.id}>
              <span>Documento tolto: era di un altro paziente</span>
              <span className="tenue">
                {' '}
                · {dateTime(x.il)}
                {x.da && ` · ${x.da}`} · motivo: {x.motivo}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!canOpen && rows.length > 0 && <p className="tenue">Gli allegati li apre il medico.</p>}
      {canOpen && chosen.length > 0 && step === null && (
        <div className="azioni" role="group" aria-label="Allegati scelti">
          <span className="tenue">
            {chosen.length === 1 ? '1 scelto' : `${chosen.length} scelti`}
          </span>
          <button type="button" className="pulsante" onClick={openChosen}>
            <Icon name="apri" /> <span>Apri</span>
          </button>
          <button
            type="button"
            className="pulsante"
            onClick={() =>
              setStep({
                kind: 'nomi',
                names: Object.fromEntries(chosen.map((r) => [r.id, r.nome])),
              })
            }
          >
            <span>Cambia il nome</span>
          </button>
          <button
            type="button"
            className="pulsante"
            onClick={() => setStep({ kind: 'togli', reason: '' })}
          >
            <Icon name="annulla" /> <span>Togli</span>
          </button>
          {chosen.length === 1 && (
            <button
              type="button"
              className="pulsante"
              onClick={() =>
                setStep({ kind: 'sposta', reason: '', query: '', patient: null, outside: false })
              }
            >
              <span>Sposta in un’altra cartella</span>
            </button>
          )}
        </div>
      )}
      {step && (
        <form className="allegati-passo" onSubmit={(e) => void submit(e)}>
          {step.kind === 'nomi' ? (
            chosen.map((r) => (
              <div className="campo" key={r.id}>
                <label htmlFor={`${ids}-nome-${r.id}`}>Nome di «{r.nome}»</label>
                <input
                  id={`${ids}-nome-${r.id}`}
                  required
                  maxLength={ATTACHMENT_NAME_MAX}
                  value={step.names[r.id] ?? ''}
                  onChange={(e) =>
                    setStep({ kind: 'nomi', names: { ...step.names, [r.id]: e.target.value } })
                  }
                />
              </div>
            ))
          ) : step.kind === 'sposta' ? (
            <fieldset className="allegati-sposta">
              <legend>Sposta «{chosen[0]?.nome}» nella cartella del paziente giusto</legend>
              <div className="campo">
                <label htmlFor={`${ids}-cerca`}>
                  Paziente giusto: cognome, nome o codice fiscale
                </label>
                <input
                  id={`${ids}-cerca`}
                  type="search"
                  autoComplete="off"
                  disabled={step.outside}
                  value={step.query}
                  onChange={(e) => setStep({ ...step, query: e.target.value, patient: null })}
                />
              </div>
              {!step.outside && found.length > 0 && (
                <ul className="allegati-pazienti" aria-label="Pazienti dello studio">
                  {found.map((p) => (
                    <li key={p.id} className="casella">
                      <input
                        type="radio"
                        id={`${ids}-p-${p.id}`}
                        name={`${ids}-paziente`}
                        checked={step.patient?.id === p.id}
                        onChange={() => setStep({ ...step, patient: p })}
                      />
                      <label htmlFor={`${ids}-p-${p.id}`}>
                        {p.cognome} {p.nome} · {date(p.dataNascita)} ·{' '}
                        <span className="codice">{p.codiceFiscale}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <div className="casella">
                <input
                  type="checkbox"
                  id={`${ids}-fuori`}
                  checked={step.outside}
                  onChange={(e) =>
                    setStep({ ...step, outside: e.target.checked, patient: null, query: '' })
                  }
                />
                <label htmlFor={`${ids}-fuori`}>
                  Non è fra gli assistiti dello studio: il file si cancella
                </label>
              </div>
              <div className="campo">
                <label htmlFor={`${ids}-motivo`}>Perché si sposta</label>
                <textarea
                  id={`${ids}-motivo`}
                  required
                  rows={2}
                  maxLength={ATTACHMENT_REASON_MAX}
                  value={step.reason}
                  onChange={(e) => setStep({ ...step, reason: e.target.value })}
                />
              </div>
              <p className="tenue">
                Il documento va nella cartella del paziente giusto con il suo nome e la sua storia,
                sulla voce dello stesso farmaco o della stessa prestazione, e si trova nella sua
                cronologia. Qui resta solo la traccia: «Documento tolto: era di un altro paziente»,
                con chi, quando e il motivo. Il registro degli accessi tiene le due cartelle.
              </p>
            </fieldset>
          ) : (
            <div className="campo">
              <label htmlFor={`${ids}-motivo`}>
                Perché si {chosen.length === 1 ? 'toglie' : 'tolgono'}:{' '}
                {chosen.map((r) => `«${r.nome}»`).join(', ')}
              </label>
              <textarea
                id={`${ids}-motivo`}
                required
                rows={2}
                maxLength={ATTACHMENT_REASON_MAX}
                value={step.reason}
                onChange={(e) => setStep({ kind: 'togli', reason: e.target.value })}
              />
              <p className="tenue">
                L’allegato esce dall’elenco e resta nello storico della cartella, con il motivo.
              </p>
            </div>
          )}
          <div className="azioni">
            <button
              type="submit"
              className="pulsante pulsante-primario"
              disabled={busy || (step.kind === 'sposta' && !step.outside && !step.patient)}
            >
              <Icon name="fatto" />{' '}
              <span>
                {step.kind === 'nomi'
                  ? 'Salva i nomi'
                  : step.kind === 'sposta'
                    ? step.outside
                      ? 'Cancella il file'
                      : 'Sposta il documento'
                    : chosen.length === 1
                      ? 'Togli l’allegato'
                      : `Togli ${chosen.length} allegati`}
              </span>
            </button>
            <button
              type="button"
              className="pulsante"
              disabled={busy}
              onClick={() => setStep(null)}
            >
              <Icon name="annulla" /> <span>Torna indietro</span>
            </button>
          </div>
        </form>
      )}
      {list.data.puoAllegare && step === null && pending && (
        <div className="allegati-passo" role="group" aria-label="File da allegare">
          <p>
            {pending.length === 1 ? 'Da allegare: ' : `${pending.length} file da allegare: `}
            {pending.map((f) => `«${f.name}»`).join(', ')}
          </p>
          <ReviewChoiceButtons busy={busy} onChoose={(c) => void upload(pending, c)}>
            {pending.map((f, i) => (
              <ReporterPhrases
                key={`${i}-${f.name}`}
                name={f.name}
                load={() => Promise.resolve(f)}
              />
            ))}
          </ReviewChoiceButtons>
          <div className="azioni">
            <button
              type="button"
              className="pulsante pulsante-piatto"
              disabled={busy}
              onClick={() => setPending(null)}
            >
              <Icon name="annulla" /> <span>Non allegare</span>
            </button>
          </div>
        </div>
      )}
      {list.data.puoAllegare && step === null && !pending && (
        <div
          className={`zona-file${dragging ? ' zona-file-sopra' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <div className="campo">
            <label htmlFor={`${ids}-file`}>Aggiungi un file</label>
            <input
              id={`${ids}-file`}
              type="file"
              multiple
              accept={ATTACHMENT_TYPES.join(',')}
              disabled={busy}
              aria-describedby={`${ids}-aiuto`}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                choose(files);
              }}
            />
          </div>
          {touch && (
            <div className="campo">
              <label htmlFor={`${ids}-foto`}>Fotografa il documento</label>
              <input
                id={`${ids}-foto`}
                type="file"
                accept="image/jpeg"
                capture="environment"
                disabled={busy}
                aria-describedby={`${ids}-aiuto`}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  choose(files);
                }}
              />
            </div>
          )}
          <p className="aiuto" id={`${ids}-aiuto`}>
            {touch ? '' : 'Il file si può anche trascinare qui. '}PDF, JPEG o PNG, al più{' '}
            {ATTACHMENT_MAX_MB} MB.
          </p>
        </div>
      )}
      {list.data.puoAllegare && step === null && !pending && (
        <PhoneScan
          base={base}
          owner={owner}
          scans={list.data.scansioni ?? []}
          canCreate={!touch}
          onDone={changed}
        />
      )}
      {list.data.puoAllegare && step === null && !pending && (
        <ScannerScan
          base={base}
          owner={owner}
          scans={list.data.scansioniScanner ?? []}
          onDone={changed}
        />
      )}
      {busy && <Loading what="allegati" />}
      <ErrorMessage error={error} />
      {done && <Notice kind="fatto">{done}</Notice>}
    </div>
  );
}

/**
 * Gli allegati della riga di una ricetta preparata e non ancora firmata (D376): si aprono e si
 * caricano a richiesta, perché ogni lettura entra nel registro degli accessi alla cartella.
 */
export function LineAttachments({
  patientId,
  lineId,
  name,
}: {
  patientId: string;
  lineId: string;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className="allegati-riga" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Allegati<span className="visivamente-nascosto"> di {name}</span>
      </summary>
      {open && <Attachments patientId={patientId} owner={{ riga: lineId }} title={null} />}
    </details>
  );
}
