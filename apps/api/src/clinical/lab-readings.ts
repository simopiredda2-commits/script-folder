/**
 * Letture dei referti di laboratorio preparate per il medico (D366, punto 3; D371). Chi ha il
 * permesso di prepararle (la segreteria, o il medico stesso) legge il file nel browser e lascia i
 * valori in attesa, con il file. In cartella entrano solo con la conferma del medico, che li può
 * correggere: allora si scrivono gli esami e la voce «referto» con il file, in una transazione. La
 * lettura resta com'era stata preparata, con chi l'ha preparata e chi l'ha confermata o scartata.
 */
import { createHash } from 'node:crypto';
import { LAB_RESULTS_MAX } from '@mmg/domain';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { appUser, labReading, labReadingContent, patient } from '../db/schema';
import type { Tx } from '../db/tx';
import { HttpError } from '../http/errors';
import {
  annulBody,
  assertNoIssues,
  entryIssues,
  insertEntry,
  labFields,
  labResultEntries,
  newLabResultsBody,
} from './entries';
import { decodeFile, fileBody, type FileMeta, insertLabReport } from './followup';

const optionalText = (max: number) => z.string().trim().max(max).optional();

/** Come si è letto il file: dal testo del PDF, dalla scansione, o in parte l'uno e l'altro. */
export const READING_METHODS = ['testo', 'scansione', 'misto'] as const;

/** Una riga preparata: i campi del modulo degli esami, e «da controllare» se la lettura non era sicura. */
const preparedRow = z.object({ ...labFields, daControllare: z.boolean().optional() }).strict();
type PreparedRow = z.infer<typeof preparedRow>;

/** La lettura preparata per il medico: i valori, il file del referto sempre, il codice fiscale letto. */
export const prepareReadingBody = z
  .object({
    data: z.iso.date(),
    laboratorio: optionalText(200),
    /** Il codice fiscale stampato sul referto, se la lettura l'ha trovato. */
    codiceFiscale: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{16}$/, 'Codice fiscale del referto: 16 lettere e cifre')
      .optional(),
    /** Il codice manca o è diverso: chi prepara ha controllato che il referto è di questo paziente. */
    pazienteControllato: z.boolean().optional(),
    metodo: z.enum(READING_METHODS),
    note: optionalText(2000),
    risultati: z.array(preparedRow).min(1).max(LAB_RESULTS_MAX),
    referto: fileBody,
  })
  .strict();

/** La conferma del medico: gli esami come li registra, corretti se serve; il file è quello preparato. */
export const confirmReadingBody = newLabResultsBody
  .omit({ referto: true })
  .extend({ pazienteControllato: z.boolean().optional() })
  .strict();

export const discardReadingBody = annulBody;

/**
 * Il referto è di questo paziente? Se il codice fiscale stampato è il suo, sì; se manca o è diverso,
 * solo se chi prepara o conferma ha segnato di averlo controllato (D370, D371).
 */
function assertPatientChecked(read: string | null | undefined, own: string, checked?: boolean) {
  if ((read && read === own.toUpperCase()) || checked) return;
  throw new HttpError(
    400,
    read
      ? 'Il codice fiscale del referto è diverso da quello del paziente: va controllato che il referto sia suo'
      : 'Il referto non riporta il codice fiscale: va controllato che sia di questo paziente',
  );
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Le righe preparate come voci degli esami, per i controlli di `entryIssues`. */
const rowsAsEntries = (data: string, rows: PreparedRow[]) =>
  labResultEntries({ data, risultati: rows.map(({ daControllare: _, ...r }) => r) });

/** Prepara una lettura in attesa del medico, con il file. Restituisce l'id della lettura. */
export async function prepareReading(
  tx: Tx,
  patientId: string,
  patientFiscalCode: string,
  userId: string,
  body: z.infer<typeof prepareReadingBody>,
  today: string,
): Promise<string> {
  assertPatientChecked(body.codiceFiscale, patientFiscalCode, body.pazienteControllato);
  const bytes = decodeFile(body.referto);
  assertNoIssues([
    ...new Set(rowsAsEntries(body.data, body.risultati).flatMap((e) => entryIssues(e, today))),
  ]);
  const hash = sha256(bytes);
  const [same] = await tx
    .select({ id: labReading.id })
    .from(labReading)
    .where(
      and(
        eq(labReading.patientId, patientId),
        eq(labReading.sha256, hash),
        eq(labReading.status, 'pending'),
      ),
    );
  if (same)
    throw new HttpError(409, 'Questo referto è già pronto per il medico, tra le letture in attesa');
  const [row] = await tx
    .insert(labReading)
    .values({
      patientId,
      reportDate: body.data,
      laboratory: body.laboratorio || null,
      fiscalCode: body.codiceFiscale ?? null,
      method: body.metodo,
      results: body.risultati,
      note: body.note || null,
      fileName: body.referto.nome,
      mediaType: body.referto.tipo,
      sizeBytes: bytes.length,
      sha256: hash,
      preparedBy: userId,
    })
    .returning({ id: labReading.id });
  await tx.insert(labReadingContent).values({ readingId: row!.id, content: bytes });
  return row!.id;
}

type ReadingRow = typeof labReading.$inferSelect;

function summaryOf(r: ReadingRow, preparer: string) {
  const rows = r.results as PreparedRow[];
  return {
    id: r.id,
    data: r.reportDate,
    laboratorio: r.laboratory,
    esami: rows.length,
    daControllare: rows.filter((x) => x.daControllare).length,
    preparataDa: { id: r.preparedBy, nome: preparer },
    preparataIl: r.preparedAt.toISOString(),
    file: { nome: r.fileName, tipo: r.mediaType, byte: r.sizeBytes },
  };
}

export type ReadingSummary = ReturnType<typeof summaryOf>;

/** Le letture del paziente in attesa del medico, dalla più vecchia. */
export async function pendingReadings(db: Database | Tx, patientId: string) {
  const rows = await db
    .select({ r: labReading, preparer: appUser.displayName })
    .from(labReading)
    .innerJoin(appUser, eq(appUser.id, labReading.preparedBy))
    .where(and(eq(labReading.patientId, patientId), eq(labReading.status, 'pending')))
    .orderBy(asc(labReading.preparedAt));
  return rows.map(({ r, preparer }) => summaryOf(r, preparer));
}

/** Una lettura in attesa, con le righe preparate: il medico la apre per confermarla. */
export async function loadReading(db: Database | Tx, patientId: string, readingId: string) {
  const [x] = await db
    .select({ r: labReading, preparer: appUser.displayName })
    .from(labReading)
    .innerJoin(appUser, eq(appUser.id, labReading.preparedBy))
    .where(and(eq(labReading.id, readingId), eq(labReading.patientId, patientId)));
  if (!x) throw new HttpError(404, 'Lettura del referto non trovata');
  if (x.r.status !== 'pending') throw new HttpError(409, decidedMessage(x.r.status));
  return {
    ...summaryOf(x.r, x.preparer),
    codiceFiscale: x.r.fiscalCode,
    metodo: x.r.method,
    note: x.r.note,
    risultati: x.r.results as PreparedRow[],
  };
}

const decidedMessage = (status: ReadingRow['status']) =>
  status === 'confirmed'
    ? 'La lettura del referto è già stata confermata: gli esami sono in cartella'
    : 'La lettura del referto è stata scartata';

/** Il file di una lettura in attesa o scartata; dopo la conferma è l'allegato del referto. */
export async function readingFile(db: Database, patientId: string, readingId: string) {
  const [x] = await db
    .select({ r: labReading, content: labReadingContent.content })
    .from(labReading)
    .leftJoin(labReadingContent, eq(labReadingContent.readingId, labReading.id))
    .where(and(eq(labReading.id, readingId), eq(labReading.patientId, patientId)));
  if (!x) throw new HttpError(404, 'Lettura del referto non trovata');
  if (!x.content)
    throw new HttpError(
      404,
      'Il file è passato al referto confermato: si apre dalle voci cliniche',
    );
  return { nome: x.r.fileName, tipo: x.r.mediaType, contenuto: x.content };
}

async function lockPending(tx: Tx, patientId: string, readingId: string) {
  const [r] = await tx
    .select()
    .from(labReading)
    .where(and(eq(labReading.id, readingId), eq(labReading.patientId, patientId)))
    .for('update');
  if (!r) throw new HttpError(404, 'Lettura del referto non trovata');
  if (r.status !== 'pending') throw new HttpError(409, decidedMessage(r.status));
  return r;
}

/**
 * La conferma del medico: gli esami come li ha lasciati lui, la voce «referto» con il file della
 * lettura, la lettura confermata; il file passa all'allegato del referto, una copia sola.
 */
export async function confirmReading(
  tx: Tx,
  patientId: string,
  patientFiscalCode: string,
  readingId: string,
  userId: string,
  body: z.infer<typeof confirmReadingBody>,
  today: string,
  now: Date,
) {
  const r = await lockPending(tx, patientId, readingId);
  assertPatientChecked(r.fiscalCode, patientFiscalCode, body.pazienteControllato);
  const entries = labResultEntries(body);
  // La data è una per tutto il referto: il suo messaggio si dice una volta sola.
  assertNoIssues([...new Set(entries.flatMap((e) => entryIssues(e, today)))]);
  const ids: string[] = [];
  for (const e of entries) ids.push(await insertEntry(tx, patientId, userId, e));
  const [c] = await tx
    .select()
    .from(labReadingContent)
    .where(eq(labReadingContent.readingId, r.id));
  if (!c) throw new HttpError(409, 'Il file della lettura non c’è più: va preparata di nuovo');
  const file: FileMeta = { nome: r.fileName, tipo: r.mediaType as FileMeta['tipo'] };
  const reportId = await insertLabReport(tx, patientId, userId, body, file, c.content);
  await tx
    .update(labReading)
    .set({ status: 'confirmed', decidedBy: userId, decidedAt: now, reportEntryId: reportId })
    .where(eq(labReading.id, r.id));
  await tx.delete(labReadingContent).where(eq(labReadingContent.readingId, r.id));
  return { ids, referto: reportId };
}

/**
 * Lo scarto, con il motivo: lo fa il medico, o chi l'ha preparata. Nulla si cancella: la lettura e
 * il file restano, scartati, nella cartella e nell'esportazione.
 */
export async function discardReading(
  tx: Tx,
  patientId: string,
  readingId: string,
  userId: string,
  reason: string,
  canConfirm: boolean,
  now: Date,
) {
  const r = await lockPending(tx, patientId, readingId);
  if (!canConfirm && r.preparedBy !== userId)
    throw new HttpError(403, 'Una lettura preparata da un altro la scarta il medico');
  await tx
    .update(labReading)
    .set({ status: 'discarded', decidedBy: userId, decidedAt: now, discardReason: reason })
    .where(eq(labReading.id, r.id));
}

/** Per «Oggi»: le letture in attesa negli archivi dove l'utente scrive in cartella, dalla più vecchia. */
export async function readingsToConfirm(db: Database, archiveIds: string[]) {
  if (archiveIds.length === 0) return [];
  const rows = await db
    .select({
      r: labReading,
      preparer: appUser.displayName,
      nome: patient.firstName,
      cognome: patient.lastName,
    })
    .from(labReading)
    .innerJoin(patient, eq(patient.id, labReading.patientId))
    .innerJoin(appUser, eq(appUser.id, labReading.preparedBy))
    .where(and(eq(labReading.status, 'pending'), inArray(patient.archiveId, archiveIds)))
    .orderBy(asc(labReading.preparedAt));
  return rows.map(({ r, preparer, nome, cognome }) => ({
    ...summaryOf(r, preparer),
    pazienteId: r.patientId,
    nome,
    cognome,
  }));
}
