import { ageAt } from '@mmg/domain';
import { influenzaSeasonBounds, type InfluenzaCatalog } from '@mmg/reference';
import { and, asc, eq, gte, isNull, like, lte } from 'drizzle-orm';
import type { Database } from '../db/client';
import { clinicalEntry, patient, vaccinationDetail } from '../db/schema';

/**
 * Elenco dei vaccinati contro l'influenza di una stagione (D354): le vaccinazioni con la stagione
 * scritta, dell'archivio in cui era il paziente quando è stato vaccinato. Le voci annullate non
 * contano. Nell'elenco ci sono chi, quando, con che cosa e la categoria: niente testo clinico. Le
 * vaccinazioni riservate le vede solo chi legge le voci riservate (il medico).
 */
export interface FluVaccinationRow {
  voce: string;
  patientId: string;
  data: string;
  cognome: string;
  nome: string;
  codiceFiscale: string;
  dataNascita: string;
  /** Anni compiuti il giorno della vaccinazione. */
  eta: number;
  vaccino: string;
  aic: string | null;
  lotto: string | null;
  categoria: string | null;
  descrizioneCategoria: string | null;
  /** L'accordo della regione vuole la categoria a quest'età e manca. */
  categoriaMancante: boolean;
}

export async function seasonVaccinations(
  db: Pick<Database, 'select'>,
  archiveId: string,
  season: string,
  catalog: InfluenzaCatalog,
  reservedAllowed: boolean,
): Promise<FluVaccinationRow[]> {
  const rows = await db
    .select({ d: vaccinationDetail, e: clinicalEntry, pt: patient })
    .from(vaccinationDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, vaccinationDetail.entryId))
    .innerJoin(patient, eq(patient.id, clinicalEntry.patientId))
    .where(
      and(
        eq(vaccinationDetail.archiveId, archiveId),
        eq(vaccinationDetail.influenzaSeason, season),
        eq(clinicalEntry.status, 'active'),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
      ),
    )
    .orderBy(asc(patient.lastName), asc(patient.firstName), asc(clinicalEntry.occurredOn));
  const categories = catalog.stagioni.find((s) => s.stagione === season)?.categorie ?? [];
  const upTo = catalog.elenco?.categoria_fino_a_anni ?? null;
  return rows.map(({ d, e, pt }) => {
    const eta = ageAt(pt.birthDate, e.occurredOn);
    return {
      voce: e.id,
      patientId: pt.id,
      data: e.occurredOn,
      cognome: pt.lastName,
      nome: pt.firstName,
      codiceFiscale: pt.fiscalCode,
      dataNascita: pt.birthDate,
      eta,
      vaccino: d.vaccine,
      aic: d.aicCode,
      lotto: d.lot,
      categoria: d.riskCategory,
      descrizioneCategoria:
        categories.find((c) => c.codice === d.riskCategory)?.descrizione ?? null,
      categoriaMancante: upTo !== null && eta <= upTo && !d.riskCategory,
    };
  });
}

export interface UnseasonedRow {
  voce: string;
  patientId: string;
  data: string;
  cognome: string;
  nome: string;
  vaccino: string;
}

/**
 * Le vaccinazioni con un vaccino antinfluenzale (ATC J07BB) nei mesi della stagione ma senza la
 * stagione scritta: nell'elenco non entrano, e il medico le guarda.
 */
export async function unseasonedFluVaccinations(
  db: Pick<Database, 'select'>,
  archiveId: string,
  season: string,
  reservedAllowed: boolean,
): Promise<UnseasonedRow[]> {
  const { from, to } = influenzaSeasonBounds(season);
  const rows = await db
    .select({ d: vaccinationDetail, e: clinicalEntry, pt: patient })
    .from(vaccinationDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, vaccinationDetail.entryId))
    .innerJoin(patient, eq(patient.id, clinicalEntry.patientId))
    .where(
      and(
        eq(vaccinationDetail.archiveId, archiveId),
        isNull(vaccinationDetail.influenzaSeason),
        like(vaccinationDetail.atcCode, 'J07BB%'),
        eq(clinicalEntry.status, 'active'),
        gte(clinicalEntry.occurredOn, from),
        lte(clinicalEntry.occurredOn, to),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
      ),
    )
    .orderBy(asc(clinicalEntry.occurredOn), asc(patient.lastName), asc(patient.firstName));
  return rows.map(({ d, e, pt }) => ({
    voce: e.id,
    patientId: pt.id,
    data: e.occurredOn,
    cognome: pt.lastName,
    nome: pt.firstName,
    vaccino: d.vaccine,
  }));
}
