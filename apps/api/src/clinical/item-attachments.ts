import {
  ATTACHMENT_NAME_MAX,
  ATTACHMENT_REASON_MAX,
  drugItemKey,
  isItemKey,
  serviceItemKey,
  type PrescribedItemKind,
} from '@mmg/domain';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import {
  appUser,
  attachment,
  attachmentContent,
  attachmentFlag,
  attachmentReview,
  attachmentTrace,
  clinicalEntry,
  historicalPrescription,
  patient,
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

/**
 * La scelta su un documento che si mette sulla voce (D472): «medico», resta da analizzare dal
 * medico; «cartella», si chiude con i dati in cartella. Senza scelta il documento non si allega.
 */
export const reviewChoice = z.enum(['medico', 'cartella'], {
  error: 'Scegli se il documento resta da analizzare dal medico o si chiude con i dati in cartella',
});
export type ReviewChoice = z.infer<typeof reviewChoice>;

/** Il medico toglie il segno «da analizzare» con una scelta: dati in cartella, o analizzato. */
export const closeReviewBody = z
  .object({ allegato: z.uuid(), esito: z.enum(['cartella', 'analizzato']) })
  .strict();
export type ReviewOutcome = z.infer<typeof closeReviewBody>['esito'];

export const addBody = z
  .object({
    ...ownerFields,
    /** Il nome della voce che si vede, per una voce indicata con la sua chiave. */
    nomeVoce: z.string().trim().min(1).max(300).optional(),
    file: fileBody,
    scelta: reviewChoice,
  })
  .strict()
  .refine(wellFormed, ownerMessage)
  .refine((b) => !byKey(b) || !!b.nomeVoce, {
    message: 'Manca il nome della voce',
    path: ['nomeVoce'],
  });

/** La voce con il nome che si vede, senza il file: il codice della scansione dal telefono (D418). */
export const itemBody = z
  .object({ ...ownerFields, nomeVoce: z.string().trim().min(1).max(300).optional() })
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

/**
 * «Sposta in un'altra cartella» (D394, punto 5; D397): il paziente giusto fra gli assistiti dello
 * studio, oppure «non è fra gli assistiti dello studio», e il motivo.
 */
export const moveBody = z
  .object({
    allegato: z.uuid(),
    motivo: z.string().trim().min(1).max(ATTACHMENT_REASON_MAX),
    paziente: z.uuid().optional(),
    fuoriDalloStudio: z.literal(true).optional(),
  })
  .strict()
  .refine((b) => !!b.paziente !== !!b.fuoriDalloStudio, {
    message: 'Il paziente giusto, oppure «non è fra gli assistiti dello studio»',
  });

/** La segnalazione della segreteria, e la sua chiusura del medico (D397). */
export const flagBody = z.object({ allegato: z.uuid() }).strict();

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
  /** Arrivato da un'altra cartella (D397): quando e chi l'ha spostato; la cartella non si dice. */
  arrivato: { il: string; da: string | null } | null;
  /** La segnalazione aperta della segreteria: è di un altro paziente (D397). */
  segnalato: { il: string; da: string | null } | null;
  /** La scelta sul documento (D472); nessuna per i documenti messi prima. */
  scelta: ReviewView | null;
}

/** La scelta sul documento (D472): chi, quando, e il medico che ha tolto il segno. */
export interface ReviewView {
  strada: ReviewChoice;
  il: string;
  da: string | null;
  chiuso: { esito: ReviewOutcome; il: string; da: string | null } | null;
}

const ROUTE_OF: Record<ReviewChoice, string> = { medico: 'for_doctor', cartella: 'data_in_record' };
const OUTCOME_OF: Record<ReviewOutcome, string> = {
  cartella: 'data_in_record',
  analizzato: 'analyzed',
};
type ReviewRow = typeof attachmentReview.$inferSelect;

function reviewView(r: ReviewRow, names: Map<string, string>): ReviewView {
  return {
    strada: r.route === 'for_doctor' ? 'medico' : 'cartella',
    il: r.chosenAt.toISOString(),
    da: names.get(r.chosenBy) ?? null,
    chiuso: r.closedAt
      ? {
          esito: r.outcome === 'analyzed' ? 'analizzato' : 'cartella',
          il: r.closedAt.toISOString(),
          da: names.get(r.closedBy!) ?? null,
        }
      : null,
  };
}

/** La scelta, nella stessa transazione del documento: la fa chi allega, la segreteria o il medico. */
export async function insertReview(
  tx: Tx,
  patientId: string,
  attachmentId: string,
  choice: ReviewChoice,
  by: { userId: string; at: Date },
): Promise<void> {
  await tx.insert(attachmentReview).values({
    patientId,
    attachmentId,
    route: ROUTE_OF[choice],
    chosenAt: by.at,
    chosenBy: by.userId,
  });
}

/** La traccia di un documento tolto perché di un altro paziente (D397): chi, quando, perché. */
export interface TraceView {
  id: string;
  il: string;
  da: string | null;
  motivo: string;
}

/** I nomi degli utenti, per le righe che li citano. */
async function userNames(db: Database, ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await db
    .select({ id: appUser.id, name: appUser.displayName })
    .from(appUser)
    .where(inArray(appUser.id, wanted));
  return new Map(rows.map((r) => [r.id, r.name]));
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
  const ids = rows.map(({ a }) => a.id);
  const flags = ids.length
    ? await db
        .select()
        .from(attachmentFlag)
        .where(
          and(
            eq(attachmentFlag.patientId, patientId),
            inArray(attachmentFlag.attachmentId, ids),
            isNull(attachmentFlag.closedAt),
          ),
        )
    : [];
  const flagOf = new Map(flags.map((f) => [f.attachmentId, f]));
  const reviews = ids.length
    ? await db
        .select()
        .from(attachmentReview)
        .where(
          and(
            eq(attachmentReview.patientId, patientId),
            inArray(attachmentReview.attachmentId, ids),
          ),
        )
    : [];
  const reviewOf = new Map(reviews.map((r) => [r.attachmentId, r]));
  const names = await userNames(db, [
    ...rows.map(({ a }) => a.movedBy),
    ...flags.map((f) => f.flaggedBy),
    ...reviews.flatMap((r) => [r.chosenBy, r.closedBy]),
  ]);
  return rows.map(({ a, by }) => {
    const f = flagOf.get(a.id);
    const r = reviewOf.get(a.id);
    return {
      id: a.id,
      nome: a.filename,
      tipo: a.mediaType,
      dimensione: a.sizeBytes,
      aggiuntoIl: a.createdAt.toISOString(),
      aggiuntoDa: by,
      arrivato: a.movedAt
        ? { il: a.movedAt.toISOString(), da: names.get(a.movedBy!) ?? null }
        : null,
      segnalato: f ? { il: f.flaggedAt.toISOString(), da: names.get(f.flaggedBy) ?? null } : null,
      scelta: r ? reviewView(r, names) : null,
    };
  });
}

/** Le tracce della voce: come gli allegati, ma per le colonne della traccia (D397). */
const traceWhere = (patientId: string, item: ResolvedItem) => {
  const o = item.owner;
  return and(
    eq(attachmentTrace.patientId, patientId),
    'therapyId' in o
      ? or(
          eq(attachmentTrace.therapyId, o.therapyId),
          item.keys.length
            ? and(
                eq(attachmentTrace.itemKind, 'farmaco'),
                inArray(attachmentTrace.itemKey, item.keys),
              )
            : undefined,
        )
      : 'itemKey' in o
        ? and(eq(attachmentTrace.itemKind, o.itemKind), eq(attachmentTrace.itemKey, o.itemKey))
        : sql`false`,
  );
};

export async function listItemTraces(
  db: Database,
  patientId: string,
  item: ResolvedItem,
): Promise<TraceView[]> {
  const rows = await db
    .select({ t: attachmentTrace, by: appUser.displayName })
    .from(attachmentTrace)
    .leftJoin(appUser, eq(appUser.id, attachmentTrace.removedBy))
    .where(traceWhere(patientId, item))
    .orderBy(desc(attachmentTrace.removedAt), desc(attachmentTrace.id));
  return rows.map(({ t, by }) => ({
    id: t.id,
    il: t.removedAt.toISOString(),
    da: by,
    motivo: t.removeReason,
  }));
}

/** Un allegato di una voce si vede se si vede la voce: le riservate solo a chi le legge. */
const visibleTo = (
  items: PatientItems | null,
  a: Pick<Row, 'therapyId' | 'itemKind' | 'itemKey'>,
) =>
  !items ||
  (a.therapyId
    ? items.therapies.some((t) => t.id === a.therapyId)
    : !items.blocked.has(`${a.itemKind}|${a.itemKey}`));

/**
 * Gli allegati non tolti del paziente che chi guarda vede, dal più recente (D427): quelli dei
 * referti con la loro voce clinica, quelli delle voci con la loro voce; i riservati solo a chi li
 * legge.
 */
export async function visiblePatientAttachments(
  db: Database | Tx,
  patientId: string,
  reservedAllowed: boolean,
): Promise<Row[]> {
  const rows = await db
    .select({ a: attachment, reserved: clinicalEntry.reserved })
    .from(attachment)
    .leftJoin(clinicalEntry, eq(clinicalEntry.id, attachment.entryId))
    .where(
      and(
        eq(attachment.patientId, patientId),
        isNull(attachment.removedAt),
        isNull(attachment.disabilityCertificateId),
      ),
    )
    .orderBy(desc(attachment.createdAt));
  if (reservedAllowed) return rows.map((r) => r.a);
  const items = await patientItems(db, patientId, false);
  return rows
    .filter((r) => (r.a.entryId ? r.reserved === false : visibleTo(items, r.a)))
    .map((r) => r.a);
}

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
      and(
        eq(attachment.id, id),
        eq(attachment.patientId, patientId),
        isNull(attachment.entryId),
        isNull(attachment.disabilityCertificateId),
      ),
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

/** La voce dell'allegato con la sua chiave: per una terapia, il suo farmaco (D152, D397). */
async function keyOwner(tx: Tx, a: Row) {
  if (!a.therapyId) return { itemKind: a.itemKind!, itemKey: a.itemKey!, itemLabel: a.itemLabel! };
  const [t] = await tx.select().from(therapy).where(eq(therapy.id, a.therapyId));
  return { itemKind: 'farmaco' as const, itemKey: drugItemKey(t!), itemLabel: t!.drugName };
}

/**
 * «Sposta in un'altra cartella» (D394, punto 5; D397). Prima la traccia nella cartella sbagliata,
 * con chi, quando e il motivo, e la chiusura delle sue segnalazioni; poi, dalla porta del database,
 * l'allegato va nella cartella del paziente giusto, con la sua storia, sulla stessa voce indicata
 * con la sua chiave (il farmaco della terapia, il farmaco o la prestazione). Se il paziente giusto
 * non è fra gli assistiti dello studio, il file si cancella, con la stessa traccia.
 */
export async function moveItemAttachment(
  tx: Tx,
  from: string,
  id: string,
  to: string | null,
  reason: string,
  by: { userId: string; at: Date },
  reservedAllowed: boolean,
): Promise<{ traccia: string; voce: string }> {
  const a = await loadItemRow(tx, from, id, reservedAllowed);
  if (a.removedAt) throw new HttpError(409, `«${a.filename}» è stato tolto: non si sposta`);
  if (to === from)
    throw new HttpError(400, 'Il paziente giusto è un altro: questa è già la sua cartella');
  const owner = await keyOwner(tx, a);
  const [trace] = await tx
    .insert(attachmentTrace)
    .values({
      patientId: from,
      attachmentId: a.id,
      therapyId: a.therapyId,
      itemKind: a.itemKind,
      itemKey: a.itemKey,
      itemLabel: a.itemLabel,
      removedAt: by.at,
      removedBy: by.userId,
      removeReason: reason,
    })
    .returning({ id: attachmentTrace.id });
  await tx
    .update(attachmentFlag)
    .set({ closedAt: by.at, closedBy: by.userId })
    .where(
      and(
        eq(attachmentFlag.patientId, from),
        eq(attachmentFlag.attachmentId, a.id),
        isNull(attachmentFlag.closedAt),
      ),
    );
  await tx.execute(sql`select set_config('app.attachment_move', ${a.id}, true)`);
  if (to) {
    await tx
      .update(attachment)
      .set({ patientId: to, therapyId: null, ...owner, movedAt: by.at, movedBy: by.userId })
      .where(eq(attachment.id, a.id));
    // La scelta segue il documento (D472): da analizzare resta da analizzare, nella cartella giusta.
    await tx
      .update(attachmentReview)
      .set({ patientId: to })
      .where(and(eq(attachmentReview.attachmentId, a.id), eq(attachmentReview.patientId, from)));
  } else {
    await tx.delete(attachmentContent).where(eq(attachmentContent.attachmentId, a.id));
    await tx.delete(attachment).where(eq(attachment.id, a.id));
  }
  await tx.execute(sql`select set_config('app.attachment_move', '', true)`);
  return { traccia: trace!.id, voce: owner.itemLabel };
}

/** La segreteria segnala che l'allegato è di un altro paziente: lo sposta il medico (D397). */
export async function flagItemAttachment(
  tx: Tx,
  patientId: string,
  id: string,
  by: { userId: string; at: Date },
  reservedAllowed: boolean,
): Promise<void> {
  const a = await loadItemRow(tx, patientId, id, reservedAllowed);
  if (a.removedAt) throw new HttpError(409, `«${a.filename}» è stato tolto`);
  const [open] = await tx
    .select({ id: attachmentFlag.id })
    .from(attachmentFlag)
    .where(
      and(
        eq(attachmentFlag.patientId, patientId),
        eq(attachmentFlag.attachmentId, a.id),
        isNull(attachmentFlag.closedAt),
      ),
    );
  if (open) throw new HttpError(409, `«${a.filename}» è già segnalato`);
  await tx
    .insert(attachmentFlag)
    .values({ patientId, attachmentId: a.id, flaggedAt: by.at, flaggedBy: by.userId });
}

/** Il medico chiude la segnalazione: l'allegato è di questo paziente (D397). */
export async function closeItemFlag(
  tx: Tx,
  patientId: string,
  id: string,
  by: { userId: string; at: Date },
  reservedAllowed: boolean,
): Promise<void> {
  const a = await loadItemRow(tx, patientId, id, reservedAllowed);
  const closed = await tx
    .update(attachmentFlag)
    .set({ closedAt: by.at, closedBy: by.userId })
    .where(
      and(
        eq(attachmentFlag.patientId, patientId),
        eq(attachmentFlag.attachmentId, a.id),
        isNull(attachmentFlag.closedAt),
      ),
    )
    .returning({ id: attachmentFlag.id });
  if (!closed.length) throw new HttpError(409, `«${a.filename}» non è segnalato`);
}

/**
 * Il medico toglie il segno «da analizzare» (D472), con una scelta: i dati sono in cartella, oppure
 * il documento è analizzato. Aprire il file non basta; il segno si toglie una volta sola.
 */
export async function closeReview(
  tx: Tx,
  patientId: string,
  id: string,
  outcome: ReviewOutcome,
  by: { userId: string; at: Date },
  reservedAllowed: boolean,
): Promise<{ nome: string }> {
  const a = await loadItemRow(tx, patientId, id, reservedAllowed);
  if (a.removedAt) throw new HttpError(409, `«${a.filename}» è stato tolto`);
  const closed = await tx
    .update(attachmentReview)
    .set({ closedAt: by.at, closedBy: by.userId, outcome: OUTCOME_OF[outcome] })
    .where(
      and(
        eq(attachmentReview.patientId, patientId),
        eq(attachmentReview.attachmentId, a.id),
        eq(attachmentReview.route, 'for_doctor'),
        isNull(attachmentReview.closedAt),
      ),
    )
    .returning({ id: attachmentReview.id });
  if (!closed.length) throw new HttpError(409, `«${a.filename}» non è da analizzare dal medico`);
  return { nome: a.filename };
}

/** Dove si apre la voce del documento: la terapia, oppure il farmaco o la prestazione (D65). */
export type ReviewItemLink =
  | { terapia: string }
  | { aic: string }
  | { principio: string }
  | { farmaco: string }
  | { prestazione: string }
  | { descrizione: string };

function itemLink(a: Pick<Row, 'therapyId' | 'itemKind' | 'itemKey'>): ReviewItemLink | null {
  if (a.therapyId) return { terapia: a.therapyId };
  const key = a.itemKey;
  if (!key) return null;
  const rest = key.slice(key.indexOf(':') + 1);
  if (a.itemKind === 'farmaco') {
    if (key.startsWith('aic:')) return { aic: rest };
    if (key.startsWith('principio:')) return { principio: rest };
    return { farmaco: rest };
  }
  return key.startsWith('descrizione:') ? { descrizione: rest } : { prestazione: key };
}

/**
 * I documenti da analizzare dal medico (D472), per «Oggi»: dei pazienti degli archivi dove chi
 * guarda scrive in cartella, non tolti; quelli delle voci riservate solo a chi le legge.
 */
export async function documentsToAnalyze(
  db: Database,
  archiveIds: string[],
  reservedArchiveIds: string[],
) {
  if (archiveIds.length === 0) return [];
  const rows = await db
    .select({
      r: attachmentReview,
      a: attachment,
      archiveId: patient.archiveId,
      nome: patient.firstName,
      cognome: patient.lastName,
      da: appUser.displayName,
      farmaco: therapy.drugName,
    })
    .from(attachmentReview)
    .innerJoin(
      attachment,
      and(
        eq(attachment.id, attachmentReview.attachmentId),
        eq(attachment.patientId, attachmentReview.patientId),
      ),
    )
    .innerJoin(patient, eq(patient.id, attachmentReview.patientId))
    .innerJoin(appUser, eq(appUser.id, attachmentReview.chosenBy))
    .leftJoin(therapy, eq(therapy.id, attachment.therapyId))
    .where(
      and(
        eq(attachmentReview.route, 'for_doctor'),
        isNull(attachmentReview.closedAt),
        isNull(attachment.removedAt),
        inArray(patient.archiveId, archiveIds),
      ),
    )
    .orderBy(asc(attachmentReview.chosenAt));
  const items = new Map<string, PatientItems>();
  const out = [];
  for (const { r, a, archiveId, nome, cognome, da, farmaco } of rows) {
    if (!reservedArchiveIds.includes(archiveId)) {
      if (!items.has(r.patientId))
        items.set(r.patientId, await patientItems(db, r.patientId, false));
      if (!visibleTo(items.get(r.patientId)!, a)) continue;
    }
    out.push({
      allegatoId: a.id,
      documento: a.filename,
      voce: a.itemLabel ?? farmaco,
      collegamento: itemLink(a),
      sceltoIl: r.chosenAt.toISOString(),
      sceltoDa: da,
      pazienteId: r.patientId,
      nome,
      cognome,
    });
  }
  return out;
}

/** Le tracce dei documenti tolti perché di un altro paziente, per la cronologia (D397). */
export async function itemTracesForChronology(
  db: Database,
  patientId: string,
  reservedAllowed: boolean,
) {
  const rows = await db
    .select({ t: attachmentTrace, drug: therapy.drugName })
    .from(attachmentTrace)
    .leftJoin(therapy, eq(therapy.id, attachmentTrace.therapyId))
    .where(eq(attachmentTrace.patientId, patientId));
  const items = reservedAllowed ? null : await patientItems(db, patientId, false);
  return rows
    .filter(({ t }) => visibleTo(items, t))
    .map(({ t, drug }) => ({
      t,
      voce: t.therapyId ? `Terapia: ${drug ?? ''}` : (t.itemLabel ?? t.itemKey ?? ''),
    }));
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
        isNull(attachment.disabilityCertificateId),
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
    .where(
      and(
        eq(attachment.patientId, patientId),
        isNull(attachment.entryId),
        isNull(attachment.disabilityCertificateId),
      ),
    );
  const items = reservedAllowed ? null : await patientItems(db, patientId, false);
  return rows
    .filter(({ a }) => visibleTo(items, a))
    .map(({ a, drug }) => ({
      a,
      voce: a.therapyId ? `Terapia: ${drug ?? ''}` : (a.itemLabel ?? a.itemKey ?? ''),
    }));
}
