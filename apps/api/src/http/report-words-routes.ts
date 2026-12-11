import { can } from '@mmg/domain';
import { cleanReportWords, reportWordsProblems } from '@mmg/domain/report-phrases';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { logAccess } from '../audit/access-log';
import type { Database } from '../db/client';
import { appUser } from '../db/schema';
import { studioReportWords } from '../db/schema/studio-admin';
import { withActor } from '../db/tx';
import { HttpError } from './errors';

const DENIED = 'Le parole delle frasi del refertante le scrivono i medici titolari';
const putBody = z
  .object({
    parole: z
      .array(z.string({ error: 'Ogni parola è un testo' }), { error: 'Mancano le parole' })
      .max(1000, { error: 'Troppe righe' }),
  })
  .strict();

/**
 * Le parole delle frasi del refertante (D473, D476). Le leggono tutti nello studio, perché le frasi
 * si mostrano a chi sceglie sul referto, segreteria compresa; le scrive un titolare
 * (`studio.report_words`). Il programma non ne ha di sue. Ogni scrittura, e ogni tentativo negato,
 * va nel registro delle azioni di amministrazione.
 */
export function registerReportWordsRoutes(app: FastifyInstance, db: Database, now: () => Date) {
  async function guard(req: FastifyRequest) {
    const actor = req.actor!;
    const decision = can(actor, 'studio.report_words', { now: now() });
    if (decision.allowed) return actor;
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: null,
      action: 'amministrazione',
      outcome: 'negato',
      workstation: actor.workstation,
      details: {
        area: 'frasi del refertante',
        azione: 'parole',
        permesso: 'studio.report_words',
        motivo: decision.reason,
      },
    });
    throw new HttpError(403, DENIED);
  }

  app.get('/api/studio/frasi-refertante', async (req) => {
    const actor = req.actor!;
    const [row] = await db
      .select({
        words: studioReportWords.words,
        at: studioReportWords.updatedAt,
        by: appUser.displayName,
      })
      .from(studioReportWords)
      .innerJoin(appUser, eq(appUser.id, studioReportWords.updatedBy))
      .where(eq(studioReportWords.studioId, actor.studioId));
    return {
      parole: row?.words ?? [],
      il: row?.at.toISOString() ?? null,
      da: row?.by ?? null,
      puoScrivere: can(actor, 'studio.report_words', { now: now() }).allowed,
    };
  });

  app.put('/api/studio/frasi-refertante', async (req) => {
    const actor = await guard(req);
    const parsed = putBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      const problems = [...new Set(parsed.error.issues.map((i) => i.message))];
      throw new HttpError(400, problems.join('. '), { problemi: problems });
    }
    const problems = reportWordsProblems(parsed.data.parole);
    if (problems.length) throw new HttpError(400, problems.join('. '), { problemi: problems });
    const words = cleanReportWords(parsed.data.parole);
    const at = now();
    return withActor(db, actor.userId, async (tx) => {
      await tx
        .insert(studioReportWords)
        .values({ studioId: actor.studioId, words, updatedAt: at, updatedBy: actor.userId })
        .onConflictDoUpdate({
          target: studioReportWords.studioId,
          set: { words, updatedAt: at, updatedBy: actor.userId },
        });
      await logAccess(tx, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: null,
        action: 'amministrazione',
        outcome: 'riuscito',
        workstation: actor.workstation,
        details: { area: 'frasi del refertante', azione: 'parole', parole: words.length },
      });
      return { parole: words };
    });
  });
}
