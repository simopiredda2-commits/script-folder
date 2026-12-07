import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { logAccess, logAccessForPatients } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { archive, savedPatientSearch } from '../db/schema';
import { visibleArchives } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import { patientSearchCriteria, runPatientSearch } from '../search/patient-search';
import { HttpError } from './errors';

const PERMISSION = 'patient_search.run' as const;
const idParams = z.object({ id: z.uuid() });
const savedBody = z
  .object({ nome: z.string().trim().min(1).max(100), criteri: patientSearchCriteria })
  .strict();
const runBody = z
  .object({
    criteri: patientSearchCriteria,
    /** Un archivio solo; senza, tutti quelli in cui si può cercare. */
    archivio: z.uuid().optional(),
    /** La ricerca salvata da cui vengono i criteri, per il registro. */
    ricerca: z.uuid().optional(),
  })
  .strict();

/**
 * La ricerca dei pazienti con i criteri scritti dal medico, anche salvata (D294, D383, D392). Solo
 * il titolare, sui suoi archivi: l'elenco ha i nomi. Il programma non propone criteri già pronti.
 * Ogni ricerca eseguita entra nel registro, una riga per paziente trovato.
 */
export function registerSearchRoutes(
  app: FastifyInstance,
  deps: { db: Database; now: () => Date },
) {
  const { db, now } = deps;

  /** Gli archivi in cui l'utente può cercare; nessuno: 403, e con `log` una riga nel registro. */
  async function archivesOf(actor: Actor, log: boolean): Promise<string[]> {
    const ids = await visibleArchives(db, actor, PERMISSION);
    if (ids.length) return ids;
    if (log)
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'ricerca_pazienti',
        outcome: 'negato',
        workstation: actor.workstation,
        details: { permesso: PERMISSION },
      });
    throw new HttpError(403, 'La ricerca dei pazienti la fa il titolare, sui suoi archivi');
  }

  async function ownSearch(actor: Actor, id: string) {
    const [row] = await db
      .select({ id: savedPatientSearch.id })
      .from(savedPatientSearch)
      .where(
        and(
          eq(savedPatientSearch.id, id),
          eq(savedPatientSearch.userId, actor.userId),
          eq(savedPatientSearch.studioId, actor.studioId),
        ),
      );
    if (!row) throw new HttpError(404, 'Ricerca non trovata');
    return row.id;
  }

  async function sameName(actor: Actor, name: string, except?: string) {
    const [row] = await db
      .select({ id: savedPatientSearch.id })
      .from(savedPatientSearch)
      .where(and(eq(savedPatientSearch.userId, actor.userId), eq(savedPatientSearch.name, name)));
    if (row && row.id !== except)
      throw new HttpError(409, `C’è già una ricerca salvata con il nome «${name}»`);
  }

  app.get('/api/ricerche', async (req) => {
    const actor = req.actor!;
    const ids = await archivesOf(actor, false);
    const archives = await db
      .select({ id: archive.id, nome: archive.name })
      .from(archive)
      .where(inArray(archive.id, ids))
      .orderBy(asc(archive.name));
    const saved = await db
      .select({
        id: savedPatientSearch.id,
        nome: savedPatientSearch.name,
        criteri: savedPatientSearch.criteria,
        aggiornataIl: savedPatientSearch.updatedAt,
      })
      .from(savedPatientSearch)
      .where(
        and(
          eq(savedPatientSearch.userId, actor.userId),
          eq(savedPatientSearch.studioId, actor.studioId),
        ),
      )
      .orderBy(asc(savedPatientSearch.name));
    return { archivi: archives, ricerche: saved };
  });

  app.post('/api/ricerche', async (req, reply) => {
    const actor = req.actor!;
    await archivesOf(actor, false);
    const body = savedBody.parse(req.body);
    await sameName(actor, body.nome);
    const [row] = await db
      .insert(savedPatientSearch)
      .values({
        studioId: actor.studioId,
        userId: actor.userId,
        name: body.nome,
        criteria: body.criteri,
      })
      .returning({ id: savedPatientSearch.id });
    return reply.status(201).send({ id: row!.id });
  });

  app.put('/api/ricerche/:id', async (req) => {
    const actor = req.actor!;
    await archivesOf(actor, false);
    const id = await ownSearch(actor, idParams.parse(req.params).id);
    const body = savedBody.parse(req.body);
    await sameName(actor, body.nome, id);
    await db
      .update(savedPatientSearch)
      .set({ name: body.nome, criteria: body.criteri, updatedAt: now() })
      .where(eq(savedPatientSearch.id, id));
    return { id };
  });

  app.delete('/api/ricerche/:id', async (req) => {
    const actor = req.actor!;
    const id = await ownSearch(actor, idParams.parse(req.params).id);
    await db.delete(savedPatientSearch).where(eq(savedPatientSearch.id, id));
    return { id };
  });

  app.post('/api/ricerche/esegui', async (req) => {
    const actor = req.actor!;
    const allowed = await archivesOf(actor, true);
    const body = runBody.parse(req.body);
    if (body.archivio && !allowed.includes(body.archivio)) {
      // Una ricerca rifiutata si registra come negata (D392), con l'archivio chiesto.
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'ricerca_pazienti',
        outcome: 'negato',
        workstation: actor.workstation,
        details: { archivio: body.archivio },
      });
      throw new HttpError(403, 'In questo archivio la ricerca non si può fare');
    }
    if (body.ricerca) await ownSearch(actor, body.ricerca);
    const archives = body.archivio ? [body.archivio] : allowed;
    const day = studioDate(now());
    const result = await runPatientSearch(db, archives, day, body.criteri);
    // L'elenco ha i nomi: una riga del registro per paziente trovato, con i criteri; nessuno
    // trovato, una riga sola senza paziente, perché resti chi ha cercato che cosa.
    const entry = {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'ricerca_pazienti' as const,
      outcome: 'consentito' as const,
      workstation: actor.workstation,
      details: {
        archivi: archives,
        criteri: body.criteri,
        ...(body.ricerca ? { ricerca: body.ricerca } : {}),
        trovati: result.pazienti.length,
      },
    };
    if (result.pazienti.length)
      await logAccessForPatients(
        db,
        result.pazienti.map((p) => p.pazienteId),
        entry,
      );
    else await logAccess(db, entry);
    return { data: day, archivi: archives, ...result };
  });
}
