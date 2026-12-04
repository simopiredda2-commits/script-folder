import { eq } from 'drizzle-orm';
import { archive, patient, vaccinationDetail } from '../db/schema';
import type { Tx } from '../db/tx';
import { HttpError } from '../http/errors';
import { studioInfluenzaCatalog } from './catalog';

export interface VaccinationInput {
  vaccino: string;
  lotto?: string;
  dose?: number;
  campagna?: string;
  aic?: string;
  atc?: string;
  stagione?: string;
  categoria?: string;
}

/**
 * Scrive la vaccinazione con l'archivio in cui il paziente è adesso (D354): l'elenco dei vaccinati
 * della stagione è del medico che ha vaccinato, anche se poi il paziente cambia medico. La stagione
 * antinfluenzale e la categoria si controllano sul catalogo della regione dello studio.
 */
export async function insertVaccination(
  tx: Tx,
  patientId: string,
  entryId: string,
  e: VaccinationInput,
): Promise<void> {
  const [row] = await tx
    .select({ archiveId: patient.archiveId, studioId: archive.studioId })
    .from(patient)
    .innerJoin(archive, eq(archive.id, patient.archiveId))
    .where(eq(patient.id, patientId));
  if (!row) throw new HttpError(404, 'Paziente non trovato');
  if (e.categoria && !e.stagione)
    throw new HttpError(400, 'Vaccinazione: la categoria va con la stagione antinfluenzale');
  if (e.stagione) {
    const season = (await studioInfluenzaCatalog(tx, row.studioId)).stagioni.find(
      (s) => s.stagione === e.stagione,
    );
    if (!season)
      throw new HttpError(400, `Vaccinazione: la stagione ${e.stagione} non è nel catalogo`);
    if (e.categoria && !season.categorie.some((c) => c.codice === e.categoria))
      throw new HttpError(
        400,
        `Vaccinazione: la categoria ${e.categoria} non è fra quelle della stagione ${e.stagione}`,
      );
  }
  await tx.insert(vaccinationDetail).values({
    entryId,
    vaccine: e.vaccino,
    lot: e.lotto || null,
    doseNumber: e.dose ?? null,
    campaign: e.campagna || null,
    aicCode: e.aic || null,
    atcCode: (e.aic && e.atc) || null,
    archiveId: row.archiveId,
    influenzaSeason: e.stagione || null,
    riskCategory: e.categoria || null,
  });
}
