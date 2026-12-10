import { useId, useState, type FormEvent } from 'react';
import { ErrorMessage, Notice } from '../../components/common';
import { Icon } from '../../components/Icon';
import { REPORT_ACCEPT, type ReadReport } from '../../components/ReportReader';
import { api, ApiError } from '../../lib/api';
import { date } from '../../lib/format';
import {
  fileBase64,
  READ_MAX_PAGES,
  readPlacedFile,
  recordText,
  reportMediaOf,
  reportOf,
  type PlacedFile,
  type ReadLimits,
} from '../../lib/report-reading';
import { exportPieces, zipExportPieces, type ExportPieces, type PieceFiles } from './export-pieces';
import { ReportMatch } from './ReportMatch';
import type { Catalog, Upload } from './types';

const SEPARATORS = [
  { key: 'automatico', label: 'Riconosciuto dal programma' },
  { key: ';', label: 'Punto e virgola (;)' },
  { key: ',', label: 'Virgola (,)' },
  { key: 'tab', label: 'Tabulazione' },
  { key: '|', label: 'Barra verticale (|)' },
] as const;

const FORMATS: Record<string, string> = {
  csv: 'Testo delimitato (CSV o TSV)',
  xlsx: 'Foglio di calcolo (XLSX)',
  json: 'JSON',
  'mmg-esportazione': 'Esportazione completa di questo programma',
  'cda-pss': 'Profilo Sanitario Sintetico in CDA2',
  'documento-html': 'Cartella stampata in HTML',
  'documento-testo': 'Cartella stampata in testo',
  'documento-word': 'Cartella stampata in Word (DOCX)',
  'documento-odt': 'Cartella stampata in OpenDocument (ODT)',
  'documento-pdf': 'Cartella stampata in PDF',
  'documento-riconosciuto': 'Cartella stampata scansionata, testo riconosciuto su questo computer',
  'documenti-zip': 'Archivio ZIP di cartelle stampate',
};

/**
 * Le cartelle stampate in PDF (D386): fino a 500 pagine; le pagine scansionate si riconoscono su
 * questo computer, fino a 60 per volta, perché ognuna chiede qualche secondo.
 */
const RECORD_LIMITS: ReadLimits = {
  pages: 500,
  scanned: 60,
  tooManyPages: (n) =>
    `Il PDF ha ${n} pagine: se ne leggono 500 al più. Dividilo in file più piccoli (per esempio un file per paziente).`,
  tooManyScanned: (n) =>
    `Il PDF ha ${n} pagine scansionate: su questo computer se ne riconoscono 60 al più per volta. Dividilo in file più piccoli.`,
};

export const size = (n: number) =>
  n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} kB`
    : `${(n / 1024 / 1024).toFixed(1)} MB`;

/** Il file in base64: il servizio riconosce il tipo dal contenuto, non dal nome. */
function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : '';
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new ApiError(0, 'Il file non si legge'));
    reader.readAsDataURL(file);
  });
}

/** Passo 1: il file, caricato una volta sola e letto dal servizio. */
export function FileStep({
  catalog,
  upload,
  onUploaded,
  onCleared,
}: {
  catalog: Catalog;
  upload: Upload | null;
  /** Con i file degli allegati tolti da un'esportazione oltre il tetto (D398). */
  onUploaded: (u: Upload, files?: PieceFiles) => void;
  /** Il file non va al servizio (un referto letto qui): si toglie quello caricato prima. */
  onCleared?: () => void;
}) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [separator, setSeparator] = useState<string>('automatico');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  // Un referto di laboratorio in PDF o in immagine: si legge qui, nel browser (D370).
  const [report, setReport] = useState<ReadReport | null>(null);
  const [step, setStep] = useState<string | null>(null);
  // Un PDF o un'immagine letti qui: si può passare da referto a cartella stampata e ritorno.
  const [placed, setPlaced] = useState<{ file: File; data: PlacedFile } | null>(null);

  const limits = `Si leggono CSV e TSV, fogli di calcolo XLSX, JSON, Profili Sanitari Sintetici in CDA2 (un file XML, o un archivio ZIP di Profili) e cartelle stampate da un altro programma in HTML, testo, Word (DOCX), OpenDocument (ODT) o PDF, anche più cartelle in un archivio ZIP, fino a ${size(catalog.limiti.dimensione)}, ${catalog.limiti.righe.toLocaleString('it-IT')} righe e ${catalog.limiti.colonne} colonne per foglio. I referti di laboratorio in PDF e in immagine JPEG o PNG, e le pagine scansionate delle cartelle in PDF, si leggono su questo computer: i valori dei referti si portano negli esami del paziente. L’esportazione completa di questo programma si importa anche oltre il tetto, con i file degli allegati: prima i dati, poi i file, uno per volta; in JSON fino a 400 MB, in ZIP a qualsiasi dimensione.`;

  const tooBig = () =>
    new ApiError(
      413,
      `Il file supera ${size(catalog.limiti.dimensione)}: dividilo in file più piccoli (per esempio un file per menu, o per anni).`,
    );

  /** Il file al servizio, che lo legge e lo descrive. */
  async function send(nome: string, contenuto: string, recognized = false, files?: PieceFiles) {
    const u = await api<Upload>('/api/importazioni', {
      method: 'POST',
      body: {
        nome,
        contenuto,
        separatore: separator,
        ...(recognized ? { lettura: 'riconoscimento' } : {}),
      },
    });
    onUploaded(u, files);
  }

  /**
   * Una cartella stampata in PDF (D386): con il testo, il file va al servizio; con pagine
   * scansionate, va il testo riconosciuto su questo computer, che il servizio segna da controllare.
   */
  async function sendRecord(f: File, data: PlacedFile) {
    setReport(null);
    if (data.scansionate.length === 0 && data.tipo === 'application/pdf') {
      if (f.size > catalog.limiti.dimensione) throw tooBig();
      await send(f.name, await readFile(f));
      return;
    }
    const text = recordText(data);
    if (text.replace(/\s/g, '').length < 20)
      throw new ApiError(400, 'Nella scansione non si è riconosciuto testo da importare.');
    const name = `${f.name.replace(/\.[^.]*$/, '')} (testo riconosciuto).txt`;
    await send(name, await fileBase64(new Blob([text], { type: 'text/plain' })), true);
  }

  /** Esegue un passo con il pulsante bloccato, e mostra l'errore. */
  async function work(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(400, err instanceof Error ? err.message : 'Il file non si legge.'),
      );
    } finally {
      setStep(null);
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError(new ApiError(400, 'Scegli prima il file da importare'));
      return;
    }
    setReport(null);
    setPlaced(null);
    // Il tipo si riconosce dai primi byte, non dal nome. Un referto non va al servizio: si legge
    // qui (D370); un PDF senza i valori di un referto è una cartella stampata (D386).
    const media = reportMediaOf(new Uint8Array(await file.slice(0, 8).arrayBuffer()));
    if (media) {
      setStep('Lettura del file…');
      await work(async () => {
        const data = await readPlacedFile(file, setStep, RECORD_LIMITS);
        setPlaced({ file, data });
        const reading = data.pagine <= READ_MAX_PAGES ? reportOf(data) : null;
        if (reading && (reading.righe.length > 0 || media !== 'application/pdf')) {
          onCleared?.();
          setReport({ file, reading });
        } else await sendRecord(file, data);
      });
      return;
    }
    // La nostra esportazione con i file (D398, D441): i dati adesso, i file dopo l'importazione,
    // uno per volta. In ZIP, di qualsiasi dimensione; in JSON, oltre il tetto di un file.
    const sendPieces = async (pieces: ExportPieces) => {
      if (pieces.data.size > catalog.limiti.dimensione)
        throw new ApiError(
          413,
          `Anche senza i file degli allegati, i dati dell’esportazione superano ${size(catalog.limiti.dimensione)}: un archivio così grande non si importa da questa pagina.`,
        );
      await send(file.name, await fileBase64(pieces.data), false, pieces.files);
    };
    let zipped: ExportPieces | null = null;
    setStep('Lettura del file…');
    await work(async () => {
      zipped = await zipExportPieces(file);
      if (zipped) await sendPieces(zipped);
    });
    if (zipped) return;
    if (file.size > catalog.limiti.dimensione) {
      setStep('Lettura dell’esportazione…');
      await work(async () => {
        const pieces = await exportPieces(file);
        if (!pieces) throw tooBig();
        await sendPieces(pieces);
      });
      return;
    }
    await work(async () => {
      try {
        await send(file.name, await readFile(file));
      } catch (err) {
        throw err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile');
      }
    });
  }

  return (
    <>
      <form className="modulo" onSubmit={(e) => void submit(e)} aria-describedby={`${id}-aiuto`}>
        <p id={`${id}-aiuto`} className="aiuto">
          {limits} Un file XLS vecchio o ODS va salvato prima come XLSX o CSV; un documento DOC
          vecchio o RTF, come DOCX, PDF o HTML. Il file serve solo per questa importazione: il
          programma ne tiene nome, dimensione e impronta, non il contenuto.
        </p>
        <div className="campo">
          <label htmlFor={`${id}-file`}>File da importare</label>
          <input
            id={`${id}-file`}
            type="file"
            accept={`.csv,.tsv,.txt,.xlsx,.json,.xml,.zip,.html,.htm,.docx,.odt,text/csv,text/tab-separated-values,text/plain,text/html,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.oasis.opendocument.text,application/xml,text/xml,application/zip,${REPORT_ACCEPT}`}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </div>
        <div className="campo campo-stretto">
          <label htmlFor={`${id}-sep`}>Separatore dei campi (solo per i CSV)</label>
          <select id={`${id}-sep`} value={separator} onChange={(e) => setSeparator(e.target.value)}>
            {SEPARATORS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
            <Icon name="apri" /> {busy ? 'Lettura del file…' : 'Carica e leggi il file'}
          </button>
        </div>
      </form>
      {step && (
        <p className="tenue" role="status">
          {step}
        </p>
      )}
      <ErrorMessage error={error} />
      {report && <ReportMatch report={report} />}
      {report && placed && (
        <div className="azioni">
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() => void work(() => sendRecord(placed.file, placed.data))}
          >
            <Icon name="apri" /> Non è un referto: leggilo come cartella stampata
          </button>
        </div>
      )}
      {upload && !report && placed && placed.data.pagine <= READ_MAX_PAGES && (
        <div className="azioni">
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() => {
              onCleared?.();
              setReport({ file: placed.file, reading: reportOf(placed.data) });
            }}
          >
            <Icon name="apri" /> È un referto di laboratorio: portalo negli esami del paziente
          </button>
        </div>
      )}
      {upload && !report && (
        <div className="riquadro" aria-live="polite">
          <h4>File letto</h4>
          <dl className="dati">
            <dt>Nome</dt>
            <dd>{upload.file.nome}</dd>
            <dt>Dimensione</dt>
            <dd>{size(upload.file.dimensione)}</dd>
            <dt>Formato</dt>
            <dd>{FORMATS[upload.formato] ?? upload.formato}</dd>
            {upload.codifica && (
              <>
                <dt>Codifica</dt>
                <dd>
                  {upload.codifica === 'cp1252' ? 'Windows-1252' : upload.codifica.toUpperCase()}
                </dd>
              </>
            )}
            {upload.formato === 'csv' && (
              <>
                <dt>Separatore</dt>
                <dd>
                  {SEPARATORS.find((s) => s.key === upload.separatore)?.label ??
                    'Nessuno (una colonna sola)'}
                </dd>
              </>
            )}
            <dt>Fogli</dt>
            <dd>
              {upload.tabelle
                .map((t) => `${t.nome}: ${t.righe.toLocaleString('it-IT')} righe`)
                .join(' · ')}
            </dd>
          </dl>
          {upload.giaImportatoIl && (
            <Notice kind="avviso">
              Questo stesso file è già stato importato il {date(upload.giaImportatoIl)}. Importarlo
              di nuovo non duplica i dati: le righe già importate risultano «già presenti».
            </Notice>
          )}
          {upload.note.length > 0 && (
            <Notice kind="info">
              <ul>
                {upload.note.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </Notice>
          )}
        </div>
      )}
    </>
  );
}
