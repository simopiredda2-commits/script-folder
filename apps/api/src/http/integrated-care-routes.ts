import { can, type Action } from '@mmg/domain';
import type { IntegratedCarePortal } from '@mmg/integrations';
import type { RegionalPackage } from '@mmg/regions';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { studioSendTimeoutMs } from '../admin/studio-service';
import { logAccess, logAccessForPatients, type AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { createCredentialService } from '../credentials/service';
import type { Database } from '../db/client';
import { patient } from '../db/schema';
import { toCsv } from '../export/csv';
import { studioGovernanceCatalog } from '../governance/catalog';
import {
  integratedCareSendable,
  integratedCareSheet,
  saveSheetValue,
  sendIntegratedCare,
  sheetAreaOf,
  sheetCsvColumns,
  sheetCsvRows,
} from '../governance/integrated-care';
import { loadArchiveContext } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import { studioPackage } from '../regions/region';
import { HttpError } from './errors';

const AREA = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(80);
const params = z.object({ id: z.uuid(), area: AREA });
const valueParams = z.object({ id: z.uuid(), area: AREA, paziente: z.uuid() });
const which = z.enum(['corrente', 'precedente']).default('corrente');
const periodQuery = z.object({ periodo: which }).strict();
const valueBody = z
  .object({
    campo: z.string().min(1).max(80),
    valore: z.string().max(1000),
    /** Il giorno dell'esame scritto a mano (D416). */
    data: z.string().max(10).nullable().default(null),
  })
  .strict();
const sendBody = z
  .object({
    periodo: which,
    pazienti: z.array(z.uuid()).max(5000),
    testata: z.record(z.string().max(80), z.string().max(400)).default({}),
    /** Il medico ha visto i valori da guardare e manda lo stesso (D416). */
    confermaControlli: z.boolean().default(false),
  })
  .strict();

/**
 * Scheda per paziente del governo clinico (D410): oggi quella della gestione integrata del diabete
 * del pacchetto della regione (allegato A1). La preparano il titolare dell'archivio e la segreteria; la manda solo
 * il titolare, con le credenziali del progetto. Chi ha solo l'accesso concesso no. La guardia viene
 * prima di ogni validazione; i nomi dei pazienti mostrati restano nel registro degli accessi.
 */
export function registerIntegratedCareRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    now: () => Date;
    credentials: Pick<ReturnType<typeof createCredentialService>, 'authFor'>;
    environment: 'prova' | 'produzione';
    /** Dato qui, vale per ogni regione (le prove); altrimenti quello del pacchetto. */
    portal?: IntegratedCarePortal;
    sendTimeoutMs?: number;
  },
) {
  const { db, now } = deps;
  const portals = new Map<string, IntegratedCarePortal>();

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

  /** Il portale e le credenziali della regione dello studio, se mandano la scheda di quell'area. */
  function sendingOf(pkg: RegionalPackage | null, areaId: string) {
    const ic = pkg?.integrations?.integratedCare;
    if (!pkg || !ic || ic.area !== areaId) return null;
    let portal = deps.portal ?? portals.get(pkg.key);
    if (!portal) {
      portal = ic.portal({ now });
      portals.set(pkg.key, portal);
    }
    return { portal, credentials: ic.credentials };
  }

  async function load(actor: Actor, archiveId: string, areaId: string) {
    const catalog = await studioGovernanceCatalog(db, actor.studioId);
    const area = sheetAreaOf(catalog, areaId);
    const pkg = await studioPackage(db, actor.studioId);
    return { catalog, area, sending: sendingOf(pkg, areaId) };
  }

  app.get('/api/archivi/:id/governo-clinico/schede/:area', async (req) => {
    const actor = req.actor!;
    const { id, area: areaId } = params.parse(req.params);
    const ctx = await guardArchive(
      actor,
      id,
      'integrated_care.prepare',
      'scheda_gestione_integrata',
    );
    const { periodo } = periodQuery.parse(req.query ?? {});
    const { catalog, area, sending } = await load(actor, id, areaId);
    const at = now();
    // Le voci riservate solo a chi le legge: la segreteria prepara senza.
    const reservedAllowed = can(actor, 'reserved.read', { ...ctx, now: at }).allowed;
    const view = await integratedCareSheet(db, {
      archiveId: id,
      area,
      catalogVersion: catalog.versione,
      today: studioDate(at),
      which: periodo,
      reservedAllowed,
      now: at,
    });
    await logAccessForPatients(
      db,
      view.pazienti.map((p) => p.paziente),
      {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'scheda_gestione_integrata',
        outcome: 'consentito',
        workstation: actor.workstation,
        details: { archivio: id, area: areaId, periodo: `${view.periodo.dal}/${view.periodo.al}` },
      },
    );
    return {
      ...view,
      soloNonRiservate: !reservedAllowed,
      puoInviare: can(actor, 'integrated_care.send', { ...ctx, now: at }).allowed,
      invio: sending
        ? {
            portale: sending.portal.name,
            ambiente: sending.portal.environment,
            attivo: integratedCareSendable(sending.portal, deps.environment),
            credenziali: sending.credentials.slug,
          }
        : null,
    };
  });

  app.get('/api/archivi/:id/governo-clinico/schede/:area/esportazione', async (req, reply) => {
    const actor = req.actor!;
    const { id, area: areaId } = params.parse(req.params);
    const ctx = await guardArchive(
      actor,
      id,
      'integrated_care.prepare',
      'esportazione_scheda_gestione_integrata',
    );
    const { periodo } = periodQuery.parse(req.query ?? {});
    const { catalog, area } = await load(actor, id, areaId);
    const at = now();
    const reservedAllowed = can(actor, 'reserved.read', { ...ctx, now: at }).allowed;
    const view = await integratedCareSheet(db, {
      archiveId: id,
      area,
      catalogVersion: catalog.versione,
      today: studioDate(at),
      which: periodo,
      reservedAllowed,
      now: at,
    });
    await logAccessForPatients(
      db,
      view.pazienti.map((p) => p.paziente),
      {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'esportazione_scheda_gestione_integrata',
        outcome: 'consentito',
        workstation: actor.workstation,
        details: {
          archivio: id,
          area: areaId,
          periodo: `${view.periodo.dal}/${view.periodo.al}`,
          righe: view.pazienti.length,
        },
      },
    );
    void reply.header('content-type', 'text/csv; charset=utf-8');
    void reply.header(
      'content-disposition',
      `attachment; filename="scheda-${areaId}-${view.periodo.dal}-${view.periodo.al}.csv"`,
    );
    return toCsv(sheetCsvColumns(view), sheetCsvRows(view));
  });

  app.put('/api/archivi/:id/governo-clinico/schede/:area/pazienti/:paziente', async (req) => {
    const actor = req.actor!;
    const { id, area: areaId, paziente } = valueParams.parse(req.params);
    await guardArchive(actor, id, 'integrated_care.prepare', 'dato_scheda_gestione_integrata');
    const body = valueBody.parse(req.body ?? {});
    const { area } = await load(actor, id, areaId);
    const [p] = await db
      .select({ id: patient.id })
      .from(patient)
      .where(and(eq(patient.id, paziente), eq(patient.archiveId, id)));
    if (!p) throw new HttpError(404, 'Paziente sconosciuto in questo archivio');
    const at = now();
    await saveSheetValue(db, {
      actor,
      area,
      patientId: paziente,
      field: body.campo,
      value: body.valore,
      day: body.data,
      today: studioDate(at),
      at,
    });
    await logAccessForPatients(db, [paziente], {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'dato_scheda_gestione_integrata',
      outcome: 'riuscito',
      workstation: actor.workstation,
      details: { archivio: id, area: areaId, campo: body.campo },
    });
    return { ok: true };
  });

  app.post('/api/archivi/:id/governo-clinico/schede/:area/invii', async (req) => {
    const actor = req.actor!;
    const { id, area: areaId } = params.parse(req.params);
    await guardArchive(actor, id, 'integrated_care.send', 'invio_scheda_gestione_integrata');
    const body = sendBody.parse(req.body ?? {});
    const { catalog, area, sending } = await load(actor, id, areaId);
    if (!sending)
      throw new HttpError(409, 'Per questa scheda la regione dello studio non ha un portale');
    if (!integratedCareSendable(sending.portal, deps.environment))
      throw new HttpError(
        409,
        'L’invio della scheda al portale non è ancora collegato: si completa quando l’ente darà le specifiche',
      );
    if (!body.pazienti.length) throw new HttpError(400, 'Scegli almeno un paziente');
    const auth = await deps.credentials.authFor(
      actor.userId,
      'gestione_integrata',
      sending.credentials.slug,
    );
    const at = now();
    return sendIntegratedCare({
      db,
      portal: sending.portal,
      environment: deps.environment,
      actor,
      archiveId: id,
      area,
      catalogVersion: catalog.versione,
      today: studioDate(at),
      which: body.periodo,
      patientIds: body.pazienti,
      header: body.testata,
      confirmChecks: body.confermaControlli,
      auth,
      at,
      now,
      timeoutMs: deps.sendTimeoutMs ?? (await studioSendTimeoutMs(db, actor.studioId)),
    });
  });
}
