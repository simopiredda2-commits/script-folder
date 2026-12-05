import { can, type Action } from '@mmg/domain';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { logAccess, type AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { archive } from '../db/schema';
import { toCsv } from '../export/csv';
import { studioGovernanceCatalog } from '../governance/catalog';
import { GOVERNANCE_CSV_COLUMNS, governanceCsvRows, governanceReport } from '../governance/report';
import { studioInfluenzaCatalog } from '../influenza/catalog';
import { loadArchiveContext, visibleArchives } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import { HttpError } from './errors';

const params = z.object({ id: z.uuid() });
const dayQuery = z.object({ al: z.iso.date().optional() }).strict();

const PERMISSION: Action = 'clinical_governance.read';

/**
 * Governo clinico (D360, D361): i conteggi degli indicatori di un archivio a una data, e il CSV
 * per l'ASL. Li leggono il titolare dell'archivio e la segreteria; non chi ha solo l'accesso
 * concesso. Solo numeri: nessun nome di paziente. La guardia viene prima di ogni validazione.
 */
export function registerGovernanceRoutes(
  app: FastifyInstance,
  deps: { db: Database; now: () => Date },
) {
  const { db, now } = deps;

  async function guardArchive(actor: Actor, archiveId: string, action: AccessAction) {
    const ctx = await loadArchiveContext(db, archiveId);
    const decision = can(actor, PERMISSION, { ...ctx, now: now() });
    if (decision.allowed) return ctx;
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action,
      outcome: 'negato',
      workstation: actor.workstation,
      details: { archivio: archiveId, permesso: PERMISSION, motivo: decision.reason },
    });
    throw new HttpError(403, decision.reason);
  }

  /** Il giorno del conteggio: quello chiesto, mai dopo oggi. */
  function dayOf(query: unknown): string {
    const today = studioDate(now());
    const { al } = dayQuery.parse(query ?? {});
    if (al && al > today)
      throw new HttpError(400, 'Il conteggio si fa fino a oggi, non per un giorno futuro');
    return al ?? today;
  }

  async function report(actor: Actor, archiveId: string, day: string) {
    const [a] = await db
      .select({ id: archive.id, name: archive.name, ownerUserId: archive.ownerUserId })
      .from(archive)
      .where(eq(archive.id, archiveId));
    return governanceReport(db, {
      studioId: actor.studioId,
      archive: a!,
      day,
      catalog: await studioGovernanceCatalog(db, actor.studioId),
      influenza: await studioInfluenzaCatalog(db, actor.studioId),
    });
  }

  /** Gli archivi di cui chi guarda legge il governo clinico. */
  app.get('/api/governo-clinico/archivi', async (req) => {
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

  app.get('/api/archivi/:id/governo-clinico', async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardArchive(actor, id, 'governo_clinico');
    const day = dayOf(req.query);
    const result = await report(actor, id, day);
    // Solo conteggi: una riga del registro per la lettura, senza pazienti.
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'governo_clinico',
      outcome: 'consentito',
      workstation: actor.workstation,
      details: { archivio: id, al: day, catalogo: result.catalogo },
    });
    return result;
  });

  app.get('/api/archivi/:id/governo-clinico/esportazione', async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardArchive(actor, id, 'esportazione_governo_clinico');
    const day = dayOf(req.query);
    const result = await report(actor, id, day);
    const rows = governanceCsvRows(result);
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'esportazione_governo_clinico',
      outcome: 'consentito',
      workstation: actor.workstation,
      details: { archivio: id, al: day, catalogo: result.catalogo, righe: rows.length },
    });
    void reply.header('content-type', 'text/csv; charset=utf-8');
    void reply.header('content-disposition', `attachment; filename="governo-clinico-${day}.csv"`);
    return toCsv(GOVERNANCE_CSV_COLUMNS, rows);
  });
}
