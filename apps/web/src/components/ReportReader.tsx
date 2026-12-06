import { useId, useState } from 'react';
import { readReportFile, type ReportFileReading } from '../lib/report-reading';
import { Notice } from './common';

/** Un referto letto nel browser e il suo file, da allegare quando si registra (D370). */
export interface ReadReport {
  file: File;
  reading: ReportFileReading;
}

/** Oltre questa dimensione il file non si legge: un referto è molto più piccolo. */
const READ_MAX_BYTES = 20 * 1024 * 1024;

/** I tipi che si leggono: il programma li riconosce poi dal contenuto, non dal nome. */
export const REPORT_ACCEPT = 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';

/**
 * Scelta e lettura di un referto di laboratorio in PDF, anche scansionato, o in immagine (D370). Il
 * file si legge su questo computer; le fasi si annunciano, e un file che non si legge dice perché.
 */
export function ReportReader({
  onRead,
  label,
}: {
  onRead: (r: ReadReport) => void;
  label: string;
}) {
  const id = useId();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setError(null);
    if (file.size > READ_MAX_BYTES) {
      setError('Il file supera 20 MB: non sembra un referto.');
      return;
    }
    setStep('Lettura del file…');
    try {
      onRead({ file, reading: await readReportFile(file, setStep) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Il file non si legge.');
    } finally {
      setStep(null);
    }
  }

  return (
    <div className="campo">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="file"
        accept={REPORT_ACCEPT}
        disabled={step !== null}
        aria-describedby={`${id}-aiuto`}
        onChange={(e) => void pick(e.currentTarget)}
      />
      <p className="aiuto" id={`${id}-aiuto`}>
        PDF, anche scansionato, o immagine JPEG o PNG. Il file si legge su questo computer e non
        esce finché il referto non si registra: allora si allega. I valori letti sono una proposta
        da controllare con il referto.
      </p>
      {step && (
        <p className="tenue" role="status">
          {step}
        </p>
      )}
      {error && <Notice kind="errore">{error}</Notice>}
    </div>
  );
}
