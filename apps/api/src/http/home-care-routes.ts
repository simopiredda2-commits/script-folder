import { can, type Action } from '@mmg/domain';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { logAccess, logAccessForPatients, type AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { archive } from '../db/schema';
import { studioHomeCareCatalog } from '../home-care/catalog';
import { homeCareCsv, homeCareFormatById, loadHomeCareFormats } from '../home-care/formats';
import { byCare, monthVisits } from '../home-care/report';
import { loadArchiveContext, visibleArchives } from '../patients/access';
import { monthSchema } from '../ppip/service';
import { HttpError } from './errors';

const params = z.object({ id: z.uuid() });
const monthQuery = z.object({ mese: monthSchema }).strict();
const exportQuery = z
  .object({ mese: monthSchema, formato: z.string().max(60).optional() })
  .strict();

/**
 * Accessi a domicilio (D353): il catalogo delle cure domiciliari dello studio, per la nota del
 * diario, e il riepilogo del mese per archivio con il CSV. Il riepilogo lo leggono il titolare
 * dell'archivio e la segreteria, che lo prepara; non chi ha solo l'accesso concesso. La guardia
 * viene prima di ogni validazione.
 */
export function registerHomeCareRoutes(
  app: FastifyInstance,
  deps: { db: Database; now: () => Date },
) {
  const { db, now } = deps;

  /** Il catalogo dello studio: assistenze e voci con i compensi e le fonti, per la nota. */
  app.get('/api/cure-domiciliari/catalogo', async (req) => {
    const catalog = await studioHomeCareCatalog(db, req.actor!.studioId);
    return {
      versione: catalog.versione,
      atti: catalog.atti,
      assistenze: catalog.assistenze,
      voci: catalog.voci,
    };
  });

  /** Prima il permesso, anche per una richiesta sbagliata: un no resta nel registro. */
  async function guardArchive(
    actor: Actor,
    archiveId: string,
    permission: Action,
    action: AccessAction,
  ) {
    const ctx = await loadArchiveContext(db, archiveId);
    const decision = can(actor, permission, { ...ctx, now: now() });
    if (decision.allowed) return ctx;
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action,
      outcome: 'negato',
      workstation: actor.workstation,
      details: { archivio: archiveId, permesso: permission, motivo: decision.reason },
    });
    throw new HttpError(403, decision.reason);
  }

  /** Gli archivi di cui chi guarda legge il riepilogo degli accessi a domicilio. */
  app.get('/api/accessi-domiciliari/archivi', async (req) => {
    const actor = req.actor!;
    const ids = await visibleArchives(db, actor, 'home_visits.report');
    const rows = ids.length
      ? await db
          .select({ id: archive.id, nome: archive.name })
          .from(archive)
          .where(and(eq(archive.studioId, actor.studioId), inArray(archive.id, ids)))
          .orderBy(asc(archive.name))
      : [];
    return { archivi: rows };
  });

  app.get('/api/archivi/:id/accessi-domiciliari', async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardArchive(actor, id, 'home_visits.report', 'riepilogo_accessi_domiciliari');
    const { mese } = monthQuery.parse(req.query ?? {});
    const rows = await monthVisits(db, id, mese);
    const catalog = await studioHomeCareCatalog(db, actor.studioId);
    // Il riepilogo ha i nomi: una riga del registro per paziente.
    await logAccessForPatients(db, [...new Set(rows.map((r) => r.patientId))], {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'riepilogo_accessi_domiciliari',
      outcome: 'consentito',
      workstation: actor.workstation,
      details: { archivio: id, mese },
    });
    const amounts = rows.map((r) => r.importo);
    return {
      mese,
      catalogo: catalog.versione,
      atti: catalog.atti,
      accessi: rows.map(({ patientId, ...r }) => ({ ...r, paziente: patientId })),
      perAssistenza: byCare(rows, catalog, mese),
      totale: amounts.some((a) => a === null)
        ? null
        : amounts.reduce<number>((s, a) => s + Math.round((a ?? 0) * 100), 0) / 100,
      formati: loadHomeCareFormats().formati.map((f) => ({
        id: f.id,
        titolo: f.titolo,
        fonte: f.fonte,
      })),
    };
  });

  app.get('/api/archivi/:id/accessi-domiciliari/esportazione', async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardArchive(actor, id, 'home_visits.report', 'esportazione_accessi_domiciliari');
    const { mese, formato } = exportQuery.parse(req.query ?? {});
    const format = homeCareFormatById(formato);
    if (!format) throw new HttpError(400, `Formato del riepilogo sconosciuto: ${formato}`);
    const rows = await monthVisits(db, id, mese);
    const catalog = await studioHomeCareCatalog(db, actor.studioId);
    await logAccessForPatients(db, [...new Set(rows.map((r) => r.patientId))], {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'esportazione_accessi_domiciliari',
      outcome: 'consentito',
      workstation: actor.workstation,
      details: { archivio: id, mese, formato: format.id, righe: rows.length },
    });
    void reply.header('content-type', 'text/csv; charset=utf-8');
    void reply.header(
      'content-disposition',
      `attachment; filename="accessi-domiciliari-${mese}-${format.id}.csv"`,
    );
    return homeCareCsv(rows, catalog, mese, format);
  });
}
