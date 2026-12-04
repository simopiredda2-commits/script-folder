import { eq } from 'drizzle-orm';
import { archive, homeVisitDetail, patient } from '../db/schema';
import type { Tx } from '../db/tx';
import { HttpError } from '../http/errors';
import { studioHomeCareCatalog } from './catalog';
import { resolveHomeVisit, type HomeVisitInput } from './visits';

/**
 * Scrive l'accesso a domicilio della nota del diario (D353), nell'archivio in cui il paziente è
 * adesso: il riepilogo del mese è del medico che l'ha fatto, anche se poi il paziente cambia medico.
 */
export async function insertHomeVisit(
  tx: Tx,
  patientId: string,
  entryId: string,
  input: HomeVisitInput,
): Promise<void> {
  const [row] = await tx
    .select({ archiveId: patient.archiveId, studioId: archive.studioId })
    .from(patient)
    .innerJoin(archive, eq(archive.id, patient.archiveId))
    .where(eq(patient.id, patientId));
  if (!row) throw new HttpError(404, 'Paziente non trovato');
  const visit = resolveHomeVisit(await studioHomeCareCatalog(tx, row.studioId), input);
  await tx.insert(homeVisitDetail).values({ entryId, archiveId: row.archiveId, ...visit });
}
