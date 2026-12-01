import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { appUser, patientNote } from '../db/schema';
import type { Tx } from '../db/tx';
import { HttpError } from '../http/errors';

/** Quanto è lunga la nota del paziente, al massimo (D315): un limite tecnico. */
export const PATIENT_NOTE_MAX = 20000;

/**
 * Il salvataggio della nota del paziente (D315): il testo nuovo, con i segni dell'evidenza, e la
 * versione da cui è partita la modifica (vuota se la nota non c'era). Se nel frattempo qualcuno
 * ha salvato una versione più nuova, il salvataggio si ferma: nessuno perde le parole dell'altro.
 * Un testo vuoto toglie la nota; le versioni di prima restano.
 */
export const patientNoteBody = z
  .object({
    testo: z.string().max(PATIENT_NOTE_MAX),
    versione: z.uuid().nullable(),
  })
  .strict();

export interface PatientNoteVersion {
  id: string;
  testo: string;
  autore: string;
  il: Date;
}

/** La nota del paziente, l'ultima versione, e le versioni di prima, dalla più recente. */
export async function readPatientNote(db: Database | Tx, patientId: string) {
  const versions: PatientNoteVersion[] = await db
    .select({
      id: patientNote.id,
      testo: patientNote.text,
      autore: appUser.displayName,
      il: patientNote.createdAt,
    })
    .from(patientNote)
    .innerJoin(appUser, eq(appUser.id, patientNote.authorUserId))
    .where(eq(patientNote.patientId, patientId))
    .orderBy(desc(patientNote.createdAt), desc(patientNote.id));
  const [current, ...older] = versions;
  return { nota: current ?? null, versioniPrecedenti: older };
}

/** Salva una versione nuova della nota, se nessuno l'ha cambiata nel frattempo. */
export async function savePatientNote(
  tx: Tx,
  patientId: string,
  authorUserId: string,
  body: z.infer<typeof patientNoteBody>,
): Promise<{ id: string } | null> {
  // Due salvataggi insieme della stessa nota: il secondo aspetta il primo e poi lo vede.
  await tx.execute(sql`select 1 from patient where id = ${patientId} for update`);
  const { nota } = await readPatientNote(tx, patientId);
  if ((nota?.id ?? null) !== body.versione)
    throw new HttpError(
      409,
      nota
        ? `La nota è stata cambiata da ${nota.autore} mentre la scrivevi: rileggila e rifai la modifica`
        : 'La nota è stata tolta mentre la scrivevi: rileggila e rifai la modifica',
    );
  // Lo stesso testo di adesso non fa una versione nuova.
  const text = body.testo.replace(/\r\n?/g, '\n').trimEnd();
  if ((nota?.testo ?? '') === text) return nota ? { id: nota.id } : null;
  const [row] = await tx
    .insert(patientNote)
    .values({ patientId, text, authorUserId })
    .returning({ id: patientNote.id });
  return row!;
}
