import {
  PROGRAM_VERSION,
  releaseNotesUpTo,
  unreadReleaseNotes,
  type ReleaseNotes,
} from '@mmg/domain';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { appUser } from '../db/schema';
import { studioDate } from '../prescriptions/rules-check';

/** Le «Novità» di un rilascio come le legge l'interfaccia (D406). */
export interface ReleaseNotesView {
  versione: string;
  data: string;
  voci: string[];
}

const view = (n: ReleaseNotes): ReleaseNotesView => ({
  versione: n.version,
  data: n.date,
  voci: [...n.items],
});

/**
 * Le «Novità» che l'utente non ha ancora letto, dalla più nuova: dopo l'ultima versione letta,
 * oppure, se non ne ha mai lette, dei rilasci dal giorno della sua creazione. Un rilascio senza
 * voci (una correzione che non cambia il lavoro) non si mostra.
 */
export async function unreadNotesFor(db: Database, userId: string): Promise<ReleaseNotesView[]> {
  const [user] = await db
    .select({ seen: appUser.releaseNotesSeen, createdAt: appUser.createdAt })
    .from(appUser)
    .where(eq(appUser.id, userId));
  if (!user) return [];
  return unreadReleaseNotes(user.seen, studioDate(user.createdAt))
    .filter((n) => n.items.length > 0)
    .map(view);
}

/** «Ho letto»: le «Novità» fino alla versione di oggi non si mostrano più a questo utente. */
export async function markNotesRead(db: Database, userId: string): Promise<void> {
  await db.update(appUser).set({ releaseNotesSeen: PROGRAM_VERSION }).where(eq(appUser.id, userId));
}

/** Tutte le «Novità» fino alla versione di oggi, per la loro pagina. */
export function allReleaseNotes(): ReleaseNotesView[] {
  return releaseNotesUpTo()
    .filter((n) => n.items.length > 0)
    .map(view);
}
