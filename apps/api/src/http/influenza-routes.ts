import { can, type Action } from '@mmg/domain';
import { INFLUENZA_SEASON, influenzaListDeadline } from '@mmg/reference';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { logAccess, logAccessForPatients, type AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { archive } from '../db/schema';
import { studioInfluenzaCatalog } from '../influenza/catalog';
import { fluCsv, fluFormatById, loadFluFormats } from '../influenza/formats';
import { seasonVaccinations, unseasonedFluVaccinations } from '../influenza/report';
import { loadArchiveContext, visibleArchives } from '../patients/access';
import { HttpError } from './errors';

const params = z.object({ id: z.uuid() });
const seasonQuery = z.object({ stagione: INFLUENZA_SEASON }).strict();
const exportQuery = z
  .object({ stagione: INFLUENZA_SEASON, formato: z.string().max(60).optional() })
  .strict();

/**
 * Vaccinazione antinfluenzale (D354): il catalogo delle stagioni e delle categorie dello studio,
 * per la voce della vaccinazione, e l'elenco dei vaccinati della stagione per archivio, con il
 * CSV. L'elenco lo leggono il titolare dell'archivio e la segreteria, che lo prepara; non chi ha
 * solo l'accesso concesso. La guardia viene prima di ogni validazione.
 */
export function registerInfluenzaRoutes(
  app: FastifyInstance,
  deps: { db: Database; now: () => Date },
) {
  const { db, now } = deps;

  /** Le stagioni con le categorie e le fonti, e che cosa chiede l'accordo per l'elenco. */
  app.get('/api/antinfluenzale/catalogo', async (req) => {
    const catalog = await studioInfluenzaCatalog(db, req.actor!.studioId);
    return { versione: catalog.versione, stagioni: catalog.stagioni, elenco: catalog.elenco };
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

  /** Gli archivi di cui chi guarda legge l'elenco dei vaccinati. */
  app.get('/api/vaccinazioni-antinfluenzali/archivi', async (req) => {
    const actor = req.actor!;
    const ids = await visibleArchives(db, actor, 'flu_vaccinations.report');
    const rows = ids.length
      ? await db
          .select({ id: archive.id, nome: archive.name })
          .from(archive)
          .where(and(eq(archive.studioId, actor.studioId), inArray(archive.id, ids)))
          .orderBy(asc(archive.name))
      : [];
    return { archivi: rows };
  });

  app.get('/api/archivi/:id/vaccinazioni-antinfluenzali', async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const ctx = await guardArchive(
      actor,
      id,
      'flu_vaccinations.report',
      'elenco_vaccinazioni_antinfluenzali',
    );
    const { stagione } = seasonQuery.parse(req.query ?? {});
    const catalog = await studioInfluenzaCatalog(db, actor.studioId);
    // Le vaccinazioni riservate solo a chi legge le voci riservate: la segreteria no.
    const reservedAllowed = can(actor, 'reserved.read', { ...ctx, now: now() }).allowed;
    const rows = await seasonVaccinations(db, id, stagione, catalog, reservedAllowed);
    const unseasoned = await unseasonedFluVaccinations(db, id, stagione, reservedAllowed);
    // L'elenco ha i nomi: una riga del registro per paziente.
    await logAccessForPatients(db, [...new Set([...rows, ...unseasoned].map((r) => r.patientId))], {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'elenco_vaccinazioni_antinfluenzali',
      outcome: 'consentito',
      workstation: actor.workstation,
      details: { archivio: id, stagione },
    });
    const season = catalog.stagioni.find((s) => s.stagione === stagione);
    const list = catalog.elenco;
    return {
      stagione,
      catalogo: catalog.versione,
      atti: season?.atti ?? [],
      inizio: season?.inizio ?? null,
      registrazione: season?.registrazione ?? null,
      elenco: list
        ? {
            contenuto: list.contenuto,
            canale: list.canale,
            compenso: list.compenso,
            fonte: list.fonte,
            atto: list.atto,
            categoriaFinoAAnni: list.categoria_fino_a_anni,
            entroIl: influenzaListDeadline(stagione, list),
          }
        : null,
      vaccinati: rows.map(({ patientId, ...r }) => ({ ...r, paziente: patientId })),
      senzaStagione: unseasoned.map(({ patientId, ...r }) => ({ ...r, paziente: patientId })),
      categorieMancanti: rows.filter((r) => r.categoriaMancante).length,
      /** Chi guarda non vede le vaccinazioni riservate: la pagina lo dice, senza contarle. */
      soloNonRiservate: !reservedAllowed,
      formati: loadFluFormats().formati.map((f) => ({
        id: f.id,
        titolo: f.titolo,
        fonte: f.fonte,
      })),
    };
  });

  app.get('/api/archivi/:id/vaccinazioni-antinfluenzali/esportazione', async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const ctx = await guardArchive(
      actor,
      id,
      'flu_vaccinations.report',
      'esportazione_vaccinazioni_antinfluenzali',
    );
    const { stagione, formato } = exportQuery.parse(req.query ?? {});
    const format = fluFormatById(formato);
    if (!format) throw new HttpError(400, `Formato dell'elenco sconosciuto: ${formato}`);
    const catalog = await studioInfluenzaCatalog(db, actor.studioId);
    const reservedAllowed = can(actor, 'reserved.read', { ...ctx, now: now() }).allowed;
    const rows = await seasonVaccinations(db, id, stagione, catalog, reservedAllowed);
    await logAccessForPatients(db, [...new Set(rows.map((r) => r.patientId))], {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'esportazione_vaccinazioni_antinfluenzali',
      outcome: 'consentito',
      workstation: actor.workstation,
      details: { archivio: id, stagione, formato: format.id, righe: rows.length },
    });
    void reply.header('content-type', 'text/csv; charset=utf-8');
    void reply.header(
      'content-disposition',
      `attachment; filename="vaccinazioni-antinfluenzali-${stagione}-${format.id}.csv"`,
    );
    return fluCsv(rows, format);
  });
}
