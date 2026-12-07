import {
  ATTACHMENT_NAME_MAX,
  ATTACHMENT_REASON_MAX,
  drugItemKey,
  isItemKey,
  serviceItemKey,
  type PrescribedItemKind,
} from '@mmg/domain';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import {
  appUser,
  attachment,
  attachmentContent,
  historicalPrescription,
  prescription,
  prescriptionLine,
  therapy,
} from '../db/schema';
import type { Tx } from '../db/tx';
import { HttpError } from '../http/errors';
import { isServiceLine } from '../prescriptions/history';
import { fileBody, type AttachmentOwner } from './followup';

/**
 * Allegati sulla singola voce (D376, D389): su ogni farmaco in terapia e su ogni farmaco, visita o
 * esame prescritto. La voce di un farmaco in terapia è la terapia; quella di un farmaco senza
 * terapia o di una prestazione è la sua chiave, come la raggruppano i farmaci e le prestazioni
 * prescritti (D152): l'allegato resta sulla voce anche quando la si prescrive di nuovo.
 */

/** La voce, come arriva nella richiesta: la terapia, oppure il tipo e la chiave della voce. */
const ownerFields = {
  terapia: z.uuid().optional(),
  tipo: z.enum(['farmaco', 'prestazione']).optional(),
  chiave: z.string().max(600).optional(),
};

const wellFormed = (o: { terapia?: string; tipo?: PrescribedItemKind; chiave?: string }) =>
  o.terapia
    ? !o.tipo && o.chiave === undefined
    : !!o.tipo && !!o.chiave && isItemKey(o.tipo, o.chiave);

export const itemQuery = z
  .object(ownerFields)
  .strict()
  .refine(wellFormed, 'Voce non valida: la terapia, oppure il tipo e la chiave della voce');

export const addBody = z
  .object({
    ...ownerFields,
    /** Il nome della voce che si vede, per una voce senza terapia. */
    nomeVoce: z.string().trim().min(1).max(300).optional(),
    file: fileBody,
  })
  .strict()
  .refine(wellFormed, 'Voce non valida: la terapia, oppure il tipo e la chiave della voce')
  .refine((b) => !!b.terapia || !!b.nomeVoce, {
    message: 'Manca il nome della voce',
    path: ['nomeVoce'],
  });

export const renameBody = z
  .object({
    nomi: z
      .array(
        z
          .object({ id: z.uuid(), nome: z.string().trim().min(1).max(ATTACHMENT_NAME_MAX) })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();

export const removeBody = z
  .object({
    allegati: z.array(z.uuid()).min(1).max(50),
    motivo: z.string().trim().min(1).max(ATTACHMENT_REASON_MAX),
  })
  .strict();

export type ItemOwner = z.infer<typeof itemQuery>;
type Row = typeof attachment.$inferSelect;

const lower = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** Le chiavi dei farmaci di una terapia riservata: la voce non deve rivelarla sotto altro nome. */
function revealsReservedKey(
  key: string,
  reserved: readonly Pick<
    typeof therapy.$inferSelect,
    'drugAic' | 'activeIngredient' | 'drugName'
  >[],
): boolean {
  return reserved.some(
    (t) =>
      (!!t.drugAic && key === `aic:${t.drugAic}`) ||
      (!!t.activeIngredient && key === `principio:${lower(t.activeIngredient)}`) ||
      (!!t.drugName && key === `farmaco:${lower(t.drugName)}`),
  );
}

async function reservedTherapies(db: Database | Tx, patientId: string) {
  return db
    .select({
      drugAic: therapy.drugAic,
      activeIngredient: therapy.activeIngredient,
      drugName: therapy.drugName,
    })
    .from(therapy)
    .where(and(eq(therapy.patientId, patientId), eq(therapy.reserved, true)));
}

/** Le chiavi delle voci prescritte al paziente, con le nostre ricette e con quelle di altri programmi. */
async function itemKeysOf(db: Database | Tx, patientId: string, kind: PrescribedItemKind) {
  const keys = new Set<string>();
  const lines = await db
    .select({ line: prescriptionLine })
    .from(prescriptionLine)
    .innerJoin(prescription, eq(prescription.id, prescriptionLine.prescriptionId))
    .where(eq(prescription.patientId, patientId));
  for (const { line } of lines) {
    if (isServiceLine(line) !== (kind === 'prestazione')) continue;
    keys.add(kind === 'prestazione' ? serviceItemKey(line) : drugItemKey(line));
  }
  const past = await db
    .select()
    .from(historicalPrescription)
    .where(
      and(eq(historicalPrescription.patientId, patientId), eq(historicalPrescription.kind, kind)),
    );
  for (const h of past) keys.add(kind === 'prestazione' ? serviceItemKey(h) : drugItemKey(h));
  return keys;
}

/**
 * La voce del paziente a cui si allega o di cui si leggono gli allegati: la terapia (le riservate
 * solo a chi le legge), oppure una voce che le ricette del paziente danno davvero.
 */
export async function resolveOwner(
  db: Database | Tx,
  patientId: string,
  o: ItemOwner,
  reservedAllowed: boolean,
  label?: string,
): Promise<AttachmentOwner> {
  if (o.terapia) {
    const [t] = await db
      .select({ id: therapy.id, reserved: therapy.reserved })
      .from(therapy)
      .where(and(eq(therapy.id, o.terapia), eq(therapy.patientId, patientId)));
    if (!t || (t.reserved && !reservedAllowed)) throw new HttpError(404, 'Terapia non trovata');
    return { therapyId: t.id };
  }
  const kind = o.tipo!;
  const key = o.chiave!;
  if (!(await itemKeysOf(db, patientId, kind)).has(key))
    throw new HttpError(404, 'Voce non trovata fra i farmaci e le prestazioni prescritti');
  if (
    kind === 'farmaco' &&
    !reservedAllowed &&
    revealsReservedKey(key, await reservedTherapies(db, patientId))
  )
    throw new HttpError(404, 'Voce non trovata fra i farmaci e le prestazioni prescritti');
  return { itemKind: kind, itemKey: key, itemLabel: label ?? key };
}

const ownerWhere = (patientId: string, owner: AttachmentOwner) =>
  and(
    eq(attachment.patientId, patientId),
    'therapyId' in owner
      ? eq(attachment.therapyId, owner.therapyId)
      : 'itemKey' in owner
        ? and(eq(attachment.itemKind, owner.itemKind), eq(attachment.itemKey, owner.itemKey))
        : eq(attachment.entryId, owner.entryId),
  );

/** Un allegato nell'elenco della voce: data e ora, nome, tipo e dimensione (D376). */
export interface AttachmentView {
  id: string;
  nome: string;
  tipo: string;
  dimensione: number;
  aggiuntoIl: string;
  aggiuntoDa: string | null;
}

export async function listItemAttachments(
  db: Database,
  patientId: string,
  owner: AttachmentOwner,
): Promise<AttachmentView[]> {
  const rows = await db
    .select({ a: attachment, by: appUser.displayName })
    .from(attachment)
    .leftJoin(appUser, eq(appUser.id, attachment.createdBy))
    .where(and(ownerWhere(patientId, owner), isNull(attachment.removedAt)))
    .orderBy(desc(attachment.createdAt), desc(attachment.id));
  return rows.map(({ a, by }) => ({
    id: a.id,
    nome: a.filename,
    tipo: a.mediaType,
    dimensione: a.sizeBytes,
    aggiuntoIl: a.createdAt.toISOString(),
    aggiuntoDa: by,
  }));
}

/**
 * Un allegato di una voce del paziente (non di una voce clinica: quelli si aprono dal referto),
 * con le stesse regole della voce: le terapie riservate e i farmaci che le rivelerebbero solo a chi
 * legge le riservate.
 */
async function loadItemRow(
  db: Database | Tx,
  patientId: string,
  id: string,
  reservedAllowed: boolean,
): Promise<Row> {
  const [r] = await db
    .select({ a: attachment, reservedTherapy: therapy.reserved })
    .from(attachment)
    .leftJoin(therapy, eq(therapy.id, attachment.therapyId))
    .where(
      and(eq(attachment.id, id), eq(attachment.patientId, patientId), isNull(attachment.entryId)),
    );
  const notFound = () => new HttpError(404, 'Allegato non trovato');
  if (!r) throw notFound();
  if (!reservedAllowed) {
    if (r.reservedTherapy) throw notFound();
    if (
      r.a.itemKind === 'farmaco' &&
      revealsReservedKey(r.a.itemKey!, await reservedTherapies(db, patientId))
    )
      throw notFound();
  }
  return r.a;
}

export async function loadItemAttachment(
  db: Database,
  patientId: string,
  id: string,
  reservedAllowed: boolean,
) {
  const a = await loadItemRow(db, patientId, id, reservedAllowed);
  const [c] = await db
    .select()
    .from(attachmentContent)
    .where(eq(attachmentContent.attachmentId, a.id));
  if (!c) throw new HttpError(404, 'Allegato non trovato');
  return { a, c };
}

/** Il nome con cui il file si scarica: quello che si vede, con l'estensione del suo tipo. */
export function servedName(name: string, mediaType: string): string {
  const ext =
    mediaType === 'application/pdf' ? '.pdf' : mediaType === 'image/png' ? '.png' : '.jpg';
  const has =
    ext === '.jpg' ? /\.(jpe?g)$/i.test(name) : name.toLowerCase().endsWith(ext.toLowerCase());
  return has ? name : `${name}${ext}`;
}

/** «Cambia il nome» (D376): il file resta com'è, il nome di prima resta nello storico. */
export async function renameItemAttachments(
  tx: Tx,
  patientId: string,
  names: z.infer<typeof renameBody>['nomi'],
  reservedAllowed: boolean,
): Promise<void> {
  for (const n of names) {
    const a = await loadItemRow(tx, patientId, n.id, reservedAllowed);
    if (a.removedAt) throw new HttpError(409, `«${a.filename}» è già stato tolto`);
    if (a.filename !== n.nome)
      await tx.update(attachment).set({ filename: n.nome }).where(eq(attachment.id, a.id));
  }
}

/** «Togli» (D376): l'allegato esce dall'elenco con il motivo e resta nello storico. */
export async function removeItemAttachments(
  tx: Tx,
  patientId: string,
  ids: readonly string[],
  reason: string,
  by: { userId: string; at: Date },
  reservedAllowed: boolean,
): Promise<void> {
  for (const id of new Set(ids)) {
    const a = await loadItemRow(tx, patientId, id, reservedAllowed);
    if (a.removedAt) throw new HttpError(409, `«${a.filename}» è già stato tolto`);
    await tx
      .update(attachment)
      .set({ removedAt: by.at, removedBy: by.userId, removeReason: reason })
      .where(eq(attachment.id, a.id));
  }
}

/**
 * Quanti allegati ha ogni voce del paziente, per i due elenchi dei prescritti e per le terapie:
 * «terapia:<id>», oppure «farmaco|<chiave>» e «prestazione|<chiave>».
 */
export async function itemAttachmentCounts(
  db: Database,
  patientId: string,
): Promise<Map<string, number>> {
  const rows = await db
    .select({
      therapyId: attachment.therapyId,
      itemKind: attachment.itemKind,
      itemKey: attachment.itemKey,
    })
    .from(attachment)
    .where(
      and(
        eq(attachment.patientId, patientId),
        isNull(attachment.entryId),
        isNull(attachment.removedAt),
      ),
    );
  const out = new Map<string, number>();
  for (const r of rows) {
    const k = r.therapyId ? `terapia:${r.therapyId}` : `${r.itemKind}|${r.itemKey}`;
    out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

/**
 * Gli allegati delle voci per la cronologia (D376): anche i tolti, con il motivo, come le voci
 * annullate. Le terapie riservate, e i farmaci che le rivelerebbero, solo a chi legge le riservate.
 */
export async function itemAttachmentsForChronology(
  db: Database,
  patientId: string,
  reservedAllowed: boolean,
) {
  const rows = await db
    .select({ a: attachment, drug: therapy.drugName, reservedTherapy: therapy.reserved })
    .from(attachment)
    .leftJoin(therapy, eq(therapy.id, attachment.therapyId))
    .where(and(eq(attachment.patientId, patientId), isNull(attachment.entryId)));
  const reserved = reservedAllowed ? [] : await reservedTherapies(db, patientId);
  return rows
    .filter(
      ({ a, reservedTherapy }) =>
        reservedAllowed ||
        (!reservedTherapy &&
          !(a.itemKind === 'farmaco' && revealsReservedKey(a.itemKey!, reserved))),
    )
    .map(({ a, drug }) => ({
      a,
      voce: a.therapyId ? `Terapia: ${drug ?? ''}` : (a.itemLabel ?? a.itemKey ?? ''),
    }));
}
