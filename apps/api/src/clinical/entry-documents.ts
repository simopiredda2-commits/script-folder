import { and, eq, inArray, isNull } from 'drizzle-orm';
import { attachment, clinicalEntry } from '../db/schema';
import type { Tx } from '../db/tx';
import { HttpError } from '../http/errors';

/**
 * I documenti delle voci DAT e consenso informato (D421): la copia delle DAT che il paziente dà
 * (L. 219/2017, art. 4, c. 7) e il consenso firmato (art. 1, c. 4). Si allegano con la voce o
 * dopo; si tolgono con il motivo, che resta. Il file si apre con `/api/pazienti/:id/allegati/:id`,
 * che guarda la riservatezza della voce.
 */

/** I tipi di voce che portano un documento. */
export const DOCUMENT_ENTRY_KINDS = ['advance_directive', 'informed_consent'] as const;

/** La voce, del paziente, in vigore, di un tipo con il documento, e visibile a chi la chiede. */
export async function documentEntry(
  tx: Tx,
  patientId: string,
  entryId: string,
  reservedAllowed: boolean,
) {
  const [e] = await tx
    .select({ id: clinicalEntry.id, reserved: clinicalEntry.reserved })
    .from(clinicalEntry)
    .where(
      and(
        eq(clinicalEntry.id, entryId),
        eq(clinicalEntry.patientId, patientId),
        eq(clinicalEntry.status, 'active'),
        inArray(clinicalEntry.kind, DOCUMENT_ENTRY_KINDS),
      ),
    );
  if (!e || (e.reserved && !reservedAllowed))
    throw new HttpError(404, 'Voce non trovata fra le DAT e i consensi del paziente');
  return e;
}

/** Toglie i documenti di una voce, con chi, quando e il motivo: il file resta nella storia. */
export async function removeEntryDocuments(
  tx: Tx,
  patientId: string,
  entryId: string,
  ids: readonly string[],
  reason: string,
  by: { userId: string; at: Date },
  reservedAllowed: boolean,
): Promise<void> {
  await documentEntry(tx, patientId, entryId, reservedAllowed);
  for (const id of new Set(ids)) {
    const [a] = await tx
      .select({ id: attachment.id, filename: attachment.filename })
      .from(attachment)
      .where(
        and(
          eq(attachment.id, id),
          eq(attachment.patientId, patientId),
          eq(attachment.entryId, entryId),
          isNull(attachment.removedAt),
        ),
      );
    if (!a) throw new HttpError(404, 'Documento non trovato fra quelli della voce');
    await tx
      .update(attachment)
      .set({ removedAt: by.at, removedBy: by.userId, removeReason: reason })
      .where(eq(attachment.id, a.id));
  }
}
