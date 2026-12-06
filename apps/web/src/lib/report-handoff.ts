/**
 * Il referto letto dall'importazione, passato alla pagina degli esami del paziente (D370). Resta
 * nella memoria della pagina: non si salva da nessuna parte, e si perde se la pagina si ricarica.
 */
import type { ReadReport } from '../components/ReportReader';

let pending: { patientId: string; report: ReadReport } | null = null;

export function handOffReport(patientId: string, report: ReadReport): void {
  pending = { patientId, report };
}

/** Il referto passato per questo paziente, una volta sola. */
export function takeReport(patientId: string): ReadReport | null {
  if (pending?.patientId !== patientId) return null;
  const { report } = pending;
  pending = null;
  return report;
}
