import type { InfluenzaCatalog } from '@mmg/reference';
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
 * Che cosa non va nella stagione antinfluenzale e nella categoria, sul catalogo dello studio
 * (D354). Le parole non riportano i valori: valgono anche per il rapporto dell'importazione, dove
 * la riga si scarta con il motivo (D173).
 */
export function influenzaIssues(
  e: Pick<VaccinationInput, 'stagione' | 'categoria'>,
  catalog: InfluenzaCatalog,
): string[] {
  if (e.categoria && !e.stagione)
    return ['Vaccinazione: la categoria va con la stagione antinfluenzale'];
  if (!e.stagione) return [];
  const season = catalog.stagioni.find((s) => s.stagione === e.stagione);
  if (!season) return ['Vaccinazione: la stagione antinfluenzale non è nel catalogo'];
  if (e.categoria && !season.categorie.some((c) => c.codice === e.categoria))
    return ['Vaccinazione: la categoria non è fra quelle della stagione antinfluenzale'];
  return [];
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
  if (e.stagione || e.categoria) {
    const [issue] = influenzaIssues(e, await studioInfluenzaCatalog(tx, row.studioId));
    if (issue) throw new HttpError(400, issue);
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
