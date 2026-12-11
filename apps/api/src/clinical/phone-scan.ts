import { createHash, randomBytes } from 'node:crypto';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MAX_MB,
  ATTACHMENT_NAME_MAX,
  PHONE_SCAN_MAX_PAGES,
  PHONE_SCAN_MINUTES,
  sniffAttachmentType,
} from '@mmg/domain';
import { and, asc, eq, gt, isNotNull, isNull, or } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { z } from 'zod';
import type { Database } from '../db/client';
import { phoneScan, phoneScanContent } from '../db/schema';
import { withActor, type Tx } from '../db/tx';
import { HttpError } from '../http/errors';
import { storeAttachment } from './followup';
import {
  insertReview,
  resolveOwner,
  reviewChoice,
  type ResolvedItem,
  type ReviewChoice,
} from './item-attachments';

/**
 * Scansione dal telefono (D377, D418). Il PC chiede un codice per una voce e lo mostra nel QR; il
 * telefono, con il codice e senza nessun accesso, manda un PDF una volta sola e prima che il codice
 * scada; il documento aspetta chi ha chiesto il codice, che lo guarda e lo conferma (diventa un
 * allegato della voce, D376) o lo scarta. Il telefono non riceve niente della cartella.
 */

/** Il codice del QR: 32 byte casuali in base64url. Si tiene solo la sua impronta. */
const code = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Codice della scansione non valido');
const hashCode = (c: string) => createHash('sha256').update(c).digest('hex');

export const phoneCodeBody = z.object({ codice: code }).strict();

/** Il PDF in base64 nel corpo della richiesta: al più 20 MB, come gli allegati (D376). */
export const pdfContent = z
  .string()
  .max(Math.ceil((ATTACHMENT_MAX_BYTES * 4) / 3) + 4)
  .regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Il file non è in base64');

/** Il PDF fatto dal telefono, in base64: al più 20 MB, come gli allegati (D376). */
export const phoneUploadBody = z.object({ codice: code, contenuto: pdfContent }).strict();

/** Il nome del documento e la scelta su di esso (D472), come quando si allega un file. */
export const confirmScanBody = z
  .object({ nome: z.string().trim().min(1).max(ATTACHMENT_NAME_MAX), scelta: reviewChoice })
  .strict();

export const scanParams = z.object({ id: z.uuid(), scansioneId: z.uuid() });

/** Lo stato che vede il PC: in attesa del telefono, scaduta, arrivata, confermata o scartata. */
export type ScanState = 'attesa' | 'scaduta' | 'arrivata' | 'confermata' | 'scartata';

type ScanRow = typeof phoneScan.$inferSelect;

export function scanState(row: ScanRow, now: Date): ScanState {
  if (row.outcome === 'confermata' || row.outcome === 'scartata') return row.outcome;
  if (row.receivedAt) return 'arrivata';
  return row.expiresAt > now ? 'attesa' : 'scaduta';
}

export interface ScanView {
  id: string;
  stato: ScanState;
  scade: string;
  arrivataIl: string | null;
  pagine: number | null;
  dimensione: number | null;
}

export const scanView = (row: ScanRow, now: Date): ScanView => ({
  id: row.id,
  stato: scanState(row, now),
  scade: row.expiresAt.toISOString(),
  arrivataIl: row.receivedAt?.toISOString() ?? null,
  pagine: row.pages,
  dimensione: row.sizeBytes,
});

/**
 * La voce della scansione, come quella di un allegato: la terapia, o il farmaco o la prestazione.
 * Vale anche per lo scanner del PC (D433).
 */
export function ownerColumns(item: ResolvedItem, from = 'Dal telefono') {
  const o = item.owner;
  if ('therapyId' in o) return { therapyId: o.therapyId };
  if ('itemKind' in o) return { itemKind: o.itemKind, itemKey: o.itemKey, itemLabel: o.itemLabel };
  throw new HttpError(400, `${from} si allega a una terapia, a un farmaco o a una prestazione`);
}

/**
 * Il PDF di una scansione, in base64: dimensione, firma, PDF che si legge e numero di pagine.
 * Per il telefono (D418) e per lo scanner del PC (D433), con il messaggio della provenienza.
 */
export async function checkScannedPdf(contenuto: string, maxPages: number, from: string) {
  if (contenuto.length % 4 !== 0) throw new HttpError(400, 'Il file non è in base64');
  const bytes = Buffer.from(contenuto, 'base64');
  if (bytes.length === 0) throw new HttpError(400, 'Il file è vuoto');
  if (bytes.length > ATTACHMENT_MAX_BYTES)
    throw new HttpError(400, `Il documento supera ${ATTACHMENT_MAX_MB} MB: meno pagine per volta`);
  if (sniffAttachmentType(bytes) !== 'application/pdf')
    throw new HttpError(400, `${from} arriva solo un PDF`);
  let pages: number;
  try {
    pages = (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount();
  } catch {
    throw new HttpError(400, 'Il PDF non si legge');
  }
  if (pages < 1) throw new HttpError(400, 'Il PDF non ha pagine');
  if (pages > maxPages) throw new HttpError(400, `Al più ${maxPages} pagine per volta`);
  return { bytes, pages, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** Il codice nuovo per una voce: vale per chi l'ha chiesto, per un invio e per pochi minuti. */
export async function createScan(
  db: Database,
  patientId: string,
  item: ResolvedItem,
  userId: string,
  now: Date,
): Promise<{ id: string; codice: string; scade: string }> {
  const codice = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + PHONE_SCAN_MINUTES * 60_000);
  const [row] = await withActor(db, userId, (tx) =>
    tx
      .insert(phoneScan)
      .values({
        patientId,
        ...ownerColumns(item),
        requestedBy: userId,
        tokenHash: hashCode(codice),
        createdAt: now,
        expiresAt,
      })
      .returning({ id: phoneScan.id }),
  );
  return { id: row!.id, codice, scade: expiresAt.toISOString() };
}

/** Le scansioni di chi guarda, sulla voce, ancora aperte: in attesa del telefono o arrivate. */
export async function openScansForItem(
  db: Database,
  patientId: string,
  item: ResolvedItem,
  userId: string,
  now: Date,
): Promise<ScanView[]> {
  const o = item.owner;
  const sameItem =
    'therapyId' in o
      ? eq(phoneScan.therapyId, o.therapyId)
      : 'itemKind' in o
        ? and(eq(phoneScan.itemKind, o.itemKind), eq(phoneScan.itemKey, o.itemKey))
        : undefined;
  if (!sameItem) return [];
  const rows = await db
    .select()
    .from(phoneScan)
    .where(
      and(
        eq(phoneScan.patientId, patientId),
        eq(phoneScan.requestedBy, userId),
        sameItem,
        isNull(phoneScan.outcome),
        or(isNotNull(phoneScan.receivedAt), gt(phoneScan.expiresAt, now)),
      ),
    )
    .orderBy(asc(phoneScan.createdAt));
  return rows.map((r) => scanView(r, now));
}

/** Lo stato per il PC: solo a chi ha chiesto il codice, e senza niente della cartella. */
export async function scanStatus(db: Database, scanId: string, userId: string, now: Date) {
  const [row] = await db
    .select()
    .from(phoneScan)
    .where(and(eq(phoneScan.id, scanId), eq(phoneScan.requestedBy, userId)));
  if (!row) throw new HttpError(404, 'Scansione non trovata');
  return scanView(row, now);
}

const NOT_VALID = 'Il codice non vale più: chiedine uno nuovo dal computer';

/** Per il telefono: il codice vale ancora? Solo la scadenza e i limiti, niente della cartella. */
export async function phoneScanStatus(db: Database, codice: string, now: Date) {
  const [row] = await db
    .select({ expiresAt: phoneScan.expiresAt })
    .from(phoneScan)
    .where(
      and(
        eq(phoneScan.tokenHash, hashCode(codice)),
        isNull(phoneScan.outcome),
        isNull(phoneScan.receivedAt),
        gt(phoneScan.expiresAt, now),
      ),
    );
  if (!row) throw new HttpError(410, NOT_VALID);
  return {
    scade: row.expiresAt.toISOString(),
    pagineMassime: PHONE_SCAN_MAX_PAGES,
    megabyteMassimi: ATTACHMENT_MAX_MB,
  };
}

/**
 * Il PDF dal telefono. Prima si guarda se il codice vale, senza prenderlo: senza un codice valido
 * il servizio non lavora sul file. Poi si controlla il file (base64, dimensione, firma, PDF che si
 * legge, pagine), e solo dopo si prende il codice, una volta sola e prima che scada: un file
 * sbagliato non consuma il codice.
 */
export async function receivePhoneScan(
  db: Database,
  body: z.infer<typeof phoneUploadBody>,
  now: Date,
) {
  await phoneScanStatus(db, body.codice, now);
  const { bytes, pages, sha256 } = await checkScannedPdf(
    body.contenuto,
    PHONE_SCAN_MAX_PAGES,
    'Dal telefono',
  );
  // Senza utente: arriva dal telefono, con il codice di chi l'ha chiesto (lo storico lo dice).
  await withActor(db, null, async (tx) => {
    const [row] = await tx
      .update(phoneScan)
      .set({ receivedAt: now, pages, sizeBytes: bytes.length, sha256 })
      .where(
        and(
          eq(phoneScan.tokenHash, hashCode(body.codice)),
          isNull(phoneScan.outcome),
          isNull(phoneScan.receivedAt),
          gt(phoneScan.expiresAt, now),
        ),
      )
      .returning({ id: phoneScan.id });
    if (!row) throw new HttpError(410, NOT_VALID);
    await tx.insert(phoneScanContent).values({ scanId: row.id, content: bytes });
  });
  return { pagine: pages };
}

/** La scansione di chi la chiede, sul paziente, bloccata per la conferma o lo scarto. */
async function ownScan(tx: Tx | Database, patientId: string, scanId: string, userId: string) {
  const [row] = await tx
    .select()
    .from(phoneScan)
    .where(
      and(
        eq(phoneScan.id, scanId),
        eq(phoneScan.patientId, patientId),
        eq(phoneScan.requestedBy, userId),
      ),
    )
    .for('update');
  if (!row) throw new HttpError(404, 'Scansione non trovata');
  return row;
}

/** Il documento arrivato, da guardare prima di confermarlo: solo a chi ha chiesto il codice. */
export async function scanFile(db: Database, patientId: string, scanId: string, userId: string) {
  return db.transaction(async (tx) => {
    const row = await ownScan(tx, patientId, scanId, userId);
    if (row.outcome || !row.receivedAt)
      throw new HttpError(404, 'Nessun documento in attesa di conferma');
    const [c] = await tx
      .select({ content: phoneScanContent.content })
      .from(phoneScanContent)
      .where(eq(phoneScanContent.scanId, row.id));
    if (!c) throw new HttpError(404, 'Nessun documento in attesa di conferma');
    return c.content;
  });
}

/**
 * La conferma: il documento diventa un allegato della voce, ritrovata come quando si allega un file
 * (una terapia riservata solo a chi le legge); il file in attesa si toglie.
 */
export async function confirmScan(
  db: Database,
  patientId: string,
  scanId: string,
  userId: string,
  nome: string,
  choice: ReviewChoice,
  reservedAllowed: boolean,
  now: Date,
) {
  return withActor(db, userId, async (tx) => {
    const row = await ownScan(tx, patientId, scanId, userId);
    if (row.outcome) throw new HttpError(409, 'La scansione è già stata confermata o scartata');
    if (!row.receivedAt)
      throw new HttpError(409, 'Il documento non è ancora arrivato dal telefono');
    const item = await resolveOwner(
      tx,
      patientId,
      row.therapyId
        ? { terapia: row.therapyId }
        : { tipo: row.itemKind as 'farmaco' | 'prestazione', chiave: row.itemKey! },
      reservedAllowed,
      row.itemLabel ?? undefined,
    );
    const [c] = await tx
      .select({ content: phoneScanContent.content })
      .from(phoneScanContent)
      .where(eq(phoneScanContent.scanId, row.id));
    if (!c) throw new HttpError(409, 'Il documento della scansione non c’è più');
    const attachmentId = await storeAttachment(
      tx,
      patientId,
      item.owner,
      { nome, tipo: 'application/pdf' },
      c.content,
      userId,
      now,
    );
    await insertReview(tx, patientId, attachmentId, choice, { userId, at: now });
    await tx
      .update(phoneScan)
      .set({ outcome: 'confermata', closedAt: now, attachmentId })
      .where(eq(phoneScan.id, row.id));
    await tx.delete(phoneScanContent).where(eq(phoneScanContent.scanId, row.id));
    return attachmentId;
  });
}

/** Lo scarto, anche del codice ancora in attesa del telefono: il file, se c'è, si toglie. */
export async function discardScan(
  db: Database,
  patientId: string,
  scanId: string,
  userId: string,
  now: Date,
) {
  await withActor(db, userId, async (tx) => {
    const row = await ownScan(tx, patientId, scanId, userId);
    if (row.outcome) throw new HttpError(409, 'La scansione è già stata confermata o scartata');
    await tx
      .update(phoneScan)
      .set({ outcome: 'scartata', closedAt: now })
      .where(eq(phoneScan.id, row.id));
    await tx.delete(phoneScanContent).where(eq(phoneScanContent.scanId, row.id));
  });
}
