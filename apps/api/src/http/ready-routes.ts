import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { logAccess } from '../audit/access-log';
import type { Database } from '../db/client';
import { archive } from '../db/schema';
import { visibleArchives } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import { appListCsv, appListRows } from '../ready/app-list';
import { HttpError } from './errors';

const PERMISSION = 'patient_app_list.export' as const;
const idParams = z.object({ id: z.uuid() });

/**
 * L'app dello studio (Ready!, D449, D451). Scambio 1: l'elenco degli assistiti in carico, in un
 * CSV che l'importazione di Ready! legge già. Il file non resta nel programma: si fa a richiesta e
 * si scarica. Nel registro chi, quando, l'archivio e quante righe, senza il contenuto.
 */
export function registerReadyRoutes(app: FastifyInstance, deps: { db: Database; now: () => Date }) {
  const { db, now } = deps;

  /** Gli archivi di cui l'utente scarica l'elenco: per il titolare, il suo. */
  app.get('/api/app-studio/archivi', async (req) => {
    const actor = req.actor!;
    const ids = await visibleArchives(db, actor, PERMISSION);
    const rows = ids.length
      ? await db
          .select({ id: archive.id, nome: archive.name })
          .from(archive)
          .where(and(eq(archive.studioId, actor.studioId), inArray(archive.id, ids)))
          .orderBy(asc(archive.name))
      : [];
    return { archivi: rows };
  });

  app.get('/api/archivi/:id/elenco-app', async (req, reply) => {
    const actor = req.actor!;
    const archiveId = idParams.parse(req.params).id;
    const allowed = await visibleArchives(db, actor, PERMISSION);
    if (!allowed.includes(archiveId)) {
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'esportazione_elenco_app',
        outcome: 'negato',
        workstation: actor.workstation,
        details: { archivio: archiveId, permesso: PERMISSION },
      });
      throw new HttpError(403, 'L’elenco per l’app lo scarica il titolare dell’archivio');
    }
    const rows = await appListRows(db, archiveId, studioDate(now()));
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'esportazione_elenco_app',
      outcome: 'consentito',
      workstation: actor.workstation,
      details: { archivio: archiveId, righe: rows.length },
    });
    void reply.header('content-type', 'text/csv; charset=utf-8');
    void reply.header(
      'content-disposition',
      `attachment; filename="elenco-app-${studioDate(now())}.csv"`,
    );
    return appListCsv(rows);
  });
}
