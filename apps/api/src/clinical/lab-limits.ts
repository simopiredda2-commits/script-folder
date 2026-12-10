import type { CardLimit } from '@mmg/domain/lab-cards';
import { loadGuidelineCards, type GuidelineCard } from '@mmg/reference';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { Database } from '../db/client';
import { appUser, labLimit } from '../db/schema';
import type { Tx } from '../db/tx';
import { HttpError } from '../http/errors';

/**
 * Le schede delle linee guida (D367, D372–D374, D445) e il limite che il medico sceglie per il
 * paziente da una scheda (D369, punto 2). Le schede non sono dati dei pazienti: si leggono una
 * volta, dai file di `packages/reference/data/schede-linee-guida/`.
 */
let cache: GuidelineCard[] | null = null;
export const guidelineCards = (): GuidelineCard[] => (cache ??= loadGuidelineCards());

const KEY = z
  .string()
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/)
  .max(60);

export const chooseLimitBody = z.object({ scheda: KEY, versione: KEY, fascia: KEY }).strict();

/** Un limite come lo legge l'interfaccia: la scelta, il limite com'era sulla scheda, chi e quando. */
export interface LabLimitView extends CardLimit {
  id: string;
  scheda: string;
  versione: string;
  fascia: string;
  unita: string;
  fonte: string;
  sceltoDa: string;
  sceltoIl: string;
}

const num = (s: string | null) => (s === null ? null : Number(s));

/** I limiti in vigore del paziente, uno per scheda al più. */
export async function activeLabLimits(
  db: Database | Tx,
  patientId: string,
): Promise<LabLimitView[]> {
  const chooser = alias(appUser, 'chooser');
  const rows = await db
    .select({ l: labLimit, nome: chooser.displayName })
    .from(labLimit)
    .innerJoin(chooser, eq(chooser.id, labLimit.chosenBy))
    .where(and(eq(labLimit.patientId, patientId), isNull(labLimit.endedAt)))
    .orderBy(asc(labLimit.cardKey));
  return rows.map(({ l, nome }) => ({
    id: l.id,
    scheda: l.cardKey,
    versione: l.cardVersion,
    fascia: l.bandKey,
    op: l.operator as CardLimit['op'],
    min: num(l.low),
    max: num(l.high),
    testo: l.label,
    nome: l.bandName,
    unita: l.unit,
    fonte: l.source,
    sceltoDa: nome,
    sceltoIl: l.chosenAt.toISOString(),
  }));
}

/**
 * Il medico sceglie il limite di una fascia della scheda: quello di prima della stessa scheda si
 * toglie, con chi e quando, nella stessa transazione. La scheda e la fascia devono essere quelle
 * di oggi, con un limite: il programma non ne inventa.
 */
export async function chooseLabLimit(
  tx: Tx,
  patientId: string,
  userId: string,
  body: z.infer<typeof chooseLimitBody>,
  at: Date,
): Promise<string> {
  const card = guidelineCards().find((c) => c.chiave === body.scheda);
  if (!card || card.forma === 'pressione')
    throw new HttpError(422, 'Scheda non trovata fra quelle degli esami');
  if (card.versione !== body.versione)
    throw new HttpError(409, 'La scheda è cambiata: ricarica la pagina e scegli di nuovo');
  const band = card.fasce.find((f) => f.chiave === body.fascia);
  if (!band?.limite)
    throw new HttpError(422, 'Questa fascia della scheda non ha un limite da scegliere');
  await endActive(tx, patientId, card.chiave, userId, at);
  const [row] = await tx
    .insert(labLimit)
    .values({
      patientId,
      cardKey: card.chiave,
      cardVersion: card.versione,
      bandKey: band.chiave,
      operator: band.limite.op,
      low: band.limite.min === undefined ? null : String(band.limite.min),
      high: band.limite.max === undefined ? null : String(band.limite.max),
      unit: card.esami.unita,
      label: band.limite.testo,
      bandName: band.limite.nome,
      source: card.fonte_breve,
      chosenBy: userId,
      chosenAt: at,
    })
    .returning({ id: labLimit.id });
  return row!.id;
}

/** Il medico toglie il limite della scheda: da allora vale solo l'intervallo del referto. */
export async function removeLabLimit(
  tx: Tx,
  patientId: string,
  cardKey: string,
  userId: string,
  at: Date,
): Promise<void> {
  if (!(await endActive(tx, patientId, cardKey, userId, at)))
    throw new HttpError(404, 'Nessun limite scelto per questa scheda');
}

async function endActive(tx: Tx, patientId: string, cardKey: string, userId: string, at: Date) {
  const ended = await tx
    .update(labLimit)
    .set({ endedBy: userId, endedAt: at })
    .where(
      and(
        eq(labLimit.patientId, patientId),
        eq(labLimit.cardKey, cardKey),
        isNull(labLimit.endedAt),
      ),
    )
    .returning({ id: labLimit.id });
  return ended.length > 0;
}
