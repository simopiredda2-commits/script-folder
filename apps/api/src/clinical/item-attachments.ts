import {
  ATTACHMENT_NAME_MAX,
  ATTACHMENT_REASON_MAX,
  drugItemKey,
  isItemKey,
  serviceItemKey,
  type PrescribedItemKind,
} from '@mmg/domain';
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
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
import {
  isServiceLine,
  matchesTarget,
  therapyTarget,
  type LineFields,
} from '../prescriptions/history';
import { activeHistorical, historicalLine, visibleHistorical } from '../prescriptions/historical';
import { fileBody, type AttachmentOwner } from './followup';

/**
 * Allegati sulla singola voce (D376, D389): su ogni farmaco in terapia e su ogni farmaco, visita o
 * esame prescritto. La voce di un farmaco in terapia è la terapia; quella di un farmaco senza
 * terapia o di una prestazione è la sua chiave, come la raggruppano i farmaci e le prestazioni
 * prescritti (D152): l'allegato resta sulla voce anche quando la si prescrive di nuovo. La voce di
 * una riga di ricetta, anche preparata e non firmata, è quella sotto cui l'elenco la mette.
 */

/** La voce, come arriva nella richiesta: la terapia, una riga di ricetta, o il tipo e la chiave. */
const ownerFields = {
  terapia: z.uuid().optional(),
  riga: z.uuid().optional(),
  tipo: z.enum(['farmaco', 'prestazione']).optional(),
  chiave: z.string().max(600).optional(),
};

type OwnerFields = { terapia?: string; riga?: string; tipo?: PrescribedItemKind; chiave?: string };
const byKey = (o: OwnerFields) => o.tipo !== undefined || o.chiave !== undefined;
const wellFormed = (o: OwnerFields) =>
  [!!o.terapia, !!o.riga, byKey(o)].filter(Boolean).length === 1 &&
  (!byKey(o) || (!!o.tipo && !!o.chiave && isItemKey(o.tipo, o.chiave)));
const ownerMessage = 'Voce non valida: la terapia, la riga della ricetta, o il tipo e la chiave';

export const itemQuery = z.object(ownerFields).strict().refine(wellFormed, ownerMessage);

export const addBody = z
  .object({
    ...ownerFields,
    /** Il nome della voce che si vede, per una voce indicata con la sua chiave. */
    nomeVoce: z.string().trim().min(1).max(300).optional(),
    file: fileBody,
  })
  .strict()
  .refine(wellFormed, ownerMessage)
  .refine((b) => !byKey(b) || !!b.nomeVoce, {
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
type TherapyRow = typeof therapy.$inferSelect;
type PastRow = Awaited<ReturnType<typeof visibleHistorical>>[number];

const lineKey = (l: LineFields) =>
  isServiceLine(l) ? `prestazione|${serviceItemKey(l)}` : `farmaco|${drugItemKey(l)}`;
const pastKey = (h: PastRow) =>
  h.kind === 'prestazione' ? `prestazione|${serviceItemKey(h)}` : `farmaco|${drugItemKey(h)}`;

/**
 * Le chiavi delle righe e delle ricette di altri programmi che l'elenco dei farmaci prescritti
 * mette sotto la terapia (D65, D66): i loro allegati si vedono anche sulla terapia, così un
 * documento allegato a un farmaco prima che diventasse una terapia resta sulla sua voce (D389).
 */
export function therapyItemKeys(
  t: Pick<TherapyRow, 'id' | 'drugAic' | 'activeIngredient' | 'drugName'>,
  lines: readonly LineFields[],
  past: readonly LineFields[],
): string[] {
  const target = therapyTarget(t);
  const keys = new Set<string>();
  for (const l of [...lines, ...past])
    if (!isServiceLine(l) && matchesTarget(target, l)) keys.add(drugItemKey(l));
  return [...keys];
}

/** Gli allegati di una terapia nell'elenco: i suoi e quelli delle chiavi che prende. */
export function therapyAttachmentCount(
  counts: ReadonlyMap<string, number>,
  therapyId: string,
  keys: readonly string[],
): number {
  return keys.reduce(
    (n, k) => n + (counts.get(`farmaco|${k}`) ?? 0),
    counts.get(`terapia:${therapyId}`) ?? 0,
  );
}

/** Le terapie, le righe e le ricette di altri programmi del paziente, come le vede chi legge. */
interface PatientItems {
  therapies: TherapyRow[];
  lines: (LineFields & { id: string })[];
  past: PastRow[];
  /** «tipo|chiave» delle voci che darebbero solo le righe e le ricette nascoste a chi legge. */
  blocked: Set<string>;
}

async function patientItems(
  db: Database | Tx,
  patientId: string,
  reservedAllowed: boolean,
): Promise<PatientItems> {
  const all = await db
    .select()
    .from(therapy)
    .where(eq(therapy.patientId, patientId))
    .orderBy(asc(therapy.createdAt), asc(therapy.id));
  // Le terapie riservate, e le loro righe, solo a chi legge le riservate: come negli elenchi.
  const hidden = new Set(all.filter((t) => t.reserved && !reservedAllowed).map((t) => t.id));
  const rows = (
    await db
      .select({ line: prescriptionLine })
      .from(prescriptionLine)
      .innerJoin(prescription, eq(prescription.id, prescriptionLine.prescriptionId))
      .where(eq(prescription.patientId, patientId))
  ).map((r) => r.line);
  const isHidden = (l: LineFields) => !!l.therapyId && hidden.has(l.therapyId);
  const lines = rows.filter((l) => !isHidden(l));
  const past = await visibleHistorical(db, patientId, reservedAllowed);
  const blocked = new Set<string>();
  if (!reservedAllowed) {
    const seen = new Set([...lines.map(lineKey), ...past.map(pastKey)]);
    const shown = new Set(past.map((h) => h.id));
    const hiddenPast = (
      await db
        .select()
        .from(historicalPrescription)
        .where(eq(historicalPrescription.patientId, patientId))
    ).filter((h) => !shown.has(h.id));
    for (const k of [...rows.filter(isHidden).map(lineKey), ...hiddenPast.map(pastKey)])
      if (!seen.has(k)) blocked.add(k);
  }
  return { therapies: all.filter((t) => !hidden.has(t.id)), lines, past, blocked };
}

/** La voce risolta: dove va un allegato nuovo e quali allegati si vedono sulla voce. */
export interface ResolvedItem {
  owner: AttachmentOwner;
  /** Per una terapia, le chiavi che l'elenco le mette sotto; vuoto per le altre voci. */
  keys: string[];
}

/**
 * La voce del paziente a cui si allega o di cui si leggono gli allegati: la terapia (le riservate
 * solo a chi le legge); la voce di una riga di ricetta (la sua terapia, la prima terapia che la
 * prende, altrimenti la sua chiave); oppure una voce che le ricette del paziente danno davvero.
 */
export async function resolveOwner(
  db: Database | Tx,
  patientId: string,
  o: ItemOwner,
  reservedAllowed: boolean,
  label?: string,
): Promise<ResolvedItem> {
  const items = await patientItems(db, patientId, reservedAllowed);
  const past = activeHistorical(items.past).map(historicalLine);
  const ofTherapy = (t: TherapyRow): ResolvedItem => ({
    owner: { therapyId: t.id },
    keys: therapyItemKeys(t, items.lines, past),
  });
  if (o.terapia) {
    const t = items.therapies.find((x) => x.id === o.terapia);
    if (!t) throw new HttpError(404, 'Terapia non trovata');
    return ofTherapy(t);
  }
  if (o.riga) {
    const line = items.lines.find((l) => l.id === o.riga);
    if (!line) throw new HttpError(404, 'Riga non trovata fra le ricette del paziente');
    if (isServiceLine(line)) {
      const itemKey = serviceItemKey(line);
      return {
        owner: {
          itemKind: 'prestazione',
          itemKey,
          itemLabel: line.serviceDescription ?? line.serviceCode ?? itemKey,
        },
        keys: [],
      };
    }
    const t = line.therapyId
      ? items.therapies.find((x) => x.id === line.therapyId)
      : items.therapies.find((x) => matchesTarget(therapyTarget(x), line));
    if (t) return ofTherapy(t);
    const itemKey = drugItemKey(line);
    return {
      owner: {
        itemKind: 'farmaco',
        itemKey,
        itemLabel:
          line.drugName ??
          line.activeIngredient ??
          (line.drugAic ? `AIC ${line.drugAic}` : itemKey),
      },
      keys: [],
    };
  }
  const kind = o.tipo!;
  const key = o.chiave!;
  const known = [...items.lines.map(lineKey), ...items.past.map(pastKey)];
  if (!known.includes(`${kind}|${key}`))
    throw new HttpError(404, 'Voce non trovata fra i farmaci e le prestazioni prescritti');
  return { owner: { itemKind: kind, itemKey: key, itemLabel: label ?? key }, keys: [] };
}

const itemWhere = (patientId: string, item: ResolvedItem) => {
  const o = item.owner;
  return and(
    eq(attachment.patientId, patientId),
    'therapyId' in o
      ? or(
          eq(attachment.therapyId, o.therapyId),
          item.keys.length
            ? and(eq(attachment.itemKind, 'farmaco'), inArray(attachment.itemKey, item.keys))
            : undefined,
        )
      : 'itemKey' in o
        ? and(eq(attachment.itemKind, o.itemKind), eq(attachment.itemKey, o.itemKey))
        : eq(attachment.entryId, o.entryId),
  );
};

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
  item: ResolvedItem,
): Promise<AttachmentView[]> {
  const rows = await db
    .select({ a: attachment, by: appUser.displayName })
    .from(attachment)
    .leftJoin(appUser, eq(appUser.id, attachment.createdBy))
    .where(and(itemWhere(patientId, item), isNull(attachment.removedAt)))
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

/** Un allegato di una voce si vede se si vede la voce: le riservate solo a chi le legge. */
const visibleTo = (items: PatientItems | null, a: Row) =>
  !items ||
  (a.therapyId
    ? items.therapies.some((t) => t.id === a.therapyId)
    : !items.blocked.has(`${a.itemKind}|${a.itemKey}`));

/**
 * Un allegato di una voce del paziente (non di una voce clinica: quelli si aprono dal referto),
 * con le stesse regole della voce.
 */
async function loadItemRow(
  db: Database | Tx,
  patientId: string,
  id: string,
  reservedAllowed: boolean,
): Promise<Row> {
  const [a] = await db
    .select()
    .from(attachment)
    .where(
      and(eq(attachment.id, id), eq(attachment.patientId, patientId), isNull(attachment.entryId)),
    );
  const items = a && !reservedAllowed ? await patientItems(db, patientId, false) : null;
  if (!a || !visibleTo(items, a)) throw new HttpError(404, 'Allegato non trovato');
  return a;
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
 * Quanti allegati ha ogni voce del paziente, per i due elenchi dei prescritti: «terapia:<id>»,
 * oppure «farmaco|<chiave>» e «prestazione|<chiave>». Per una terapia si sommano le sue chiavi
 * (therapyAttachmentCount).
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

/** Gli allegati di ogni terapia visibile, come nell'elenco dei farmaci prescritti. */
export async function therapyAttachmentCounts(
  db: Database,
  patientId: string,
  reservedAllowed: boolean,
): Promise<Map<string, number>> {
  const items = await patientItems(db, patientId, reservedAllowed);
  const counts = await itemAttachmentCounts(db, patientId);
  const past = activeHistorical(items.past).map(historicalLine);
  return new Map(
    items.therapies.map((t) => [
      t.id,
      therapyAttachmentCount(counts, t.id, therapyItemKeys(t, items.lines, past)),
    ]),
  );
}

/**
 * Gli allegati delle voci per la cronologia (D376): anche i tolti, con il motivo, come le voci
 * annullate. Le terapie riservate, e le voci che solo loro darebbero, a chi legge le riservate.
 */
export async function itemAttachmentsForChronology(
  db: Database,
  patientId: string,
  reservedAllowed: boolean,
) {
  const rows = await db
    .select({ a: attachment, drug: therapy.drugName })
    .from(attachment)
    .leftJoin(therapy, eq(therapy.id, attachment.therapyId))
    .where(and(eq(attachment.patientId, patientId), isNull(attachment.entryId)));
  const items = reservedAllowed ? null : await patientItems(db, patientId, false);
  return rows
    .filter(({ a }) => visibleTo(items, a))
    .map(({ a, drug }) => ({
      a,
      voce: a.therapyId ? `Terapia: ${drug ?? ''}` : (a.itemLabel ?? a.itemKey ?? ''),
    }));
}
