import { samePackUnit, type PackUnit } from '@mmg/reference';
import { packsCoverage, rulesetAt, type SentLineContext } from '@mmg/rules';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../db/client';
import type { therapy } from '../db/schema';
import { historicalPrescription, prescription, prescriptionLine } from '../db/schema';
import type { ReferenceData } from '../reference/lookup';
import { archiveRegion } from '../regions/region';
import { parseUnits, studioDate } from './rules-check';

/** Fin quando bastano le confezioni prescritte (D376): l'ultima ricetta contata e il giorno. */
export interface PacksCoverageView {
  ultimaIl: string;
  confezioni: number;
  finoAl: string;
  altroProgramma: boolean;
}

/**
 * La data in cui finiscono le confezioni già prescritte di ogni terapia cronica non conclusa (D376,
 * D389), con il conto del contatore (R11): le stesse ricette, le stesse unità per confezione (D252)
 * e la stessa versione delle regole che la ricetta userebbe oggi. Solo il conto, senza suggerire.
 */
export async function packsCoverages(
  db: Database,
  reference: ReferenceData,
  patientId: string,
  archiveId: string,
  therapies: readonly (typeof therapy.$inferSelect)[],
  now: Date,
): Promise<Map<string, PacksCoverageView>> {
  const out = new Map<string, PacksCoverageView>();
  const counted = therapies.filter(
    (t) => t.kind === 'chronic' && t.status !== 'ended' && parseUnits(t.unitsPerDay) && t.drugAic,
  );
  if (counted.length === 0) return out;
  const date = studioDate(now);
  const known = await reference.drugs(
    counted.map((t) => t.drugAic!),
    date,
  );
  const sent = await db
    .select({ line: prescriptionLine, sentAt: prescription.sentAt })
    .from(prescriptionLine)
    .innerJoin(prescription, eq(prescription.id, prescriptionLine.prescriptionId))
    .where(and(eq(prescription.patientId, patientId), eq(prescription.status, 'sent')));
  const others = await db
    .select()
    .from(historicalPrescription)
    .where(
      and(
        eq(historicalPrescription.patientId, patientId),
        eq(historicalPrescription.kind, 'farmaco'),
        isNull(historicalPrescription.annulledAt),
      ),
    );
  const sentLines: SentLineContext[] = [
    ...sent
      .filter((s) => s.sentAt)
      .map((s) => ({
        therapyId: s.line.therapyId,
        drugAic: s.line.drugAic,
        activeIngredient: s.line.activeIngredient,
        quantity: s.line.quantity,
        sentOn: studioDate(s.sentAt!),
      })),
    ...others.map((h) => ({
      therapyId: null,
      drugAic: h.drugAic,
      activeIngredient: h.activeIngredient,
      quantity: h.quantity,
      sentOn: h.prescribedOn,
      otherProgram: { name: h.sourceProgram },
    })),
  ];
  const rule = rulesetAt(date, undefined, await archiveRegion(db, archiveId)).rules.find(
    (r) => r.id === 'R11',
  );
  for (const t of counted) {
    const facts = known.get(t.drugAic!)?.facts;
    // Le unità per confezione contano solo se la posologia è nella stessa unità (D252).
    const sameUnit = !facts?.packUnit || samePackUnit(t.doseUnit, facts.packUnit as PackUnit);
    const c = packsCoverage({
      date,
      rule,
      therapy: {
        id: t.id,
        kind: t.kind,
        unitsPerDay: parseUnits(t.unitsPerDay),
        drugAic: t.drugAic,
        activeIngredient: t.activeIngredient,
      },
      unitsPerPack: sameUnit ? facts?.unitsPerPack : undefined,
      sentLines,
    });
    if (c)
      out.set(t.id, {
        ultimaIl: c.lastOn,
        confezioni: c.quantity,
        finoAl: c.until,
        altroProgramma: c.otherProgram,
      });
  }
  return out;
}
