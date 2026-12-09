/**
 * Il lavoro scritto in cartella (D420) per le bozze dei certificati dell'INAIL: l'attività in corso,
 * o la più recente, e quelle di prima. Le bozze lo propongono; il medico lo controlla e lo cambia
 * nel certificato, senza toccare la cartella.
 */
import {
  keyOf,
  WORK_INSURED_KIND_DB,
  WORK_SECTOR_DB,
  type InsuredKind,
  type WorkSector,
} from '@mmg/domain';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { clinicalEntry, workDetail } from '../db/schema';

export interface RecordedWork {
  employer: string;
  from: string | null;
  to: string | null;
  insuredKind: InsuredKind | undefined;
  insuredOther: string | null;
  street: string | null;
  number: string | null;
  postalCode: string | null;
  istatCode: string | null;
  sector: WorkSector | undefined;
  subsector: string | null;
  task: string | null;
  exposures: string | null;
}

/**
 * Le attività lavorative in vigore del paziente: prima quelle senza fine (in corso), poi dalla
 * fine più recente; a pari fine, dall'inizio più recente e dalla voce scritta per ultima. Le voci
 * riservate solo per chi le può leggere.
 */
export async function recordedWork(
  db: Database,
  patientId: string,
  reservedAllowed: boolean,
): Promise<RecordedWork[]> {
  const rows = await db
    .select({ d: workDetail, on: clinicalEntry.occurredOn, at: clinicalEntry.createdAt })
    .from(workDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, workDetail.entryId))
    .where(
      and(
        eq(clinicalEntry.patientId, patientId),
        eq(clinicalEntry.status, 'active'),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
      ),
    );
  const end = (to: string | null) => to ?? '9999-12-31';
  return rows
    .sort(
      (a, b) =>
        end(b.d.endedOn).localeCompare(end(a.d.endedOn)) ||
        (b.d.startedOn ?? '').localeCompare(a.d.startedOn ?? '') ||
        b.on.localeCompare(a.on) ||
        b.at.getTime() - a.at.getTime(),
    )
    .map(({ d }) => ({
      employer: d.employer,
      from: d.startedOn,
      to: d.endedOn,
      insuredKind: keyOf(WORK_INSURED_KIND_DB, d.insuredKind),
      insuredOther: d.insuredOther,
      street: d.street,
      number: d.streetNumber,
      postalCode: d.postalCode,
      istatCode: d.istatCode,
      sector: d.sector ? keyOf(WORK_SECTOR_DB, d.sector) : undefined,
      subsector: d.subsector,
      task: d.task,
      exposures: d.exposures,
    }));
}
