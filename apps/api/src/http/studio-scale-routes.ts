import { can } from '@mmg/domain';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { logAccess } from '../audit/access-log';
import type { Database } from '../db/client';
import { withActor } from '../db/tx';
import {
  addStudioScale,
  studioScaleAsScale,
  studioScalesOf,
  withdrawStudioScale,
} from '../clinical/studio-scales';
import { HttpError } from './errors';

const DENIED = 'Le scale dello studio le aggiungono e le ritirano i medici titolari';

const addBody = z.object({
  testo: z.string({ error: 'Manca il testo della scala' }).max(20_000, {
    error: 'Il testo è troppo lungo: al più 20000 caratteri',
  }),
  dichiarazione: z.literal(true, {
    error: 'Lo studio dichiara di avere il diritto di usare la scala',
  }),
  sostituisce: z.uuid({ error: 'Scala da sostituire non valida' }).optional(),
});
const idParams = z.object({ id: z.uuid({ error: 'Scala non valida' }) });

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input ?? {});
  if (r.success) return r.data;
  const problems = [...new Set(r.error.issues.map((i) => i.message))];
  throw new HttpError(400, problems.join('. '), { problemi: problems });
}

/**
 * Le scale dello studio (D468). Le leggono tutti nello studio; le aggiungono e le ritirano i
 * titolari (`studio.scales`), che dichiarano il diritto di usarle. Ogni scrittura, e ogni tentativo
 * negato, va nel registro delle azioni di amministrazione.
 */
export function registerStudioScaleRoutes(app: FastifyInstance, db: Database, now: () => Date) {
  /** Il permesso viene prima dei valori: chi non può scrivere non sa se andavano bene. */
  async function guard(req: FastifyRequest, azione: string) {
    const actor = req.actor!;
    const decision = can(actor, 'studio.scales', { now: now() });
    if (decision.allowed) return actor;
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: null,
      action: 'amministrazione',
      outcome: 'negato',
      workstation: actor.workstation,
      details: {
        area: 'scale dello studio',
        azione,
        permesso: 'studio.scales',
        motivo: decision.reason,
      },
    });
    throw new HttpError(403, DENIED);
  }

  app.get('/api/studio/scale', async (req) => {
    const actor = req.actor!;
    const rows = await studioScalesOf(db, actor.studioId, { tutte: true });
    return {
      scale: rows.map((r) => {
        const s = studioScaleAsScale(r);
        return {
          id: r.id,
          chiave: s.chiave,
          versione: s.versione,
          nome: r.nome,
          fonte: r.fonte,
          voci: r.voci.length,
          minimo: s.minimo,
          massimo: s.massimo,
          testo: r.testo,
          autore: r.autore,
          il: r.il,
          ritirataIl: r.ritirataIl,
        };
      }),
      puoScrivere: can(actor, 'studio.scales', { now: now() }).allowed,
    };
  });

  app.post('/api/studio/scale', async (req) => {
    const actor = await guard(req, 'aggiunta');
    const body = parse(addBody, req.body);
    return withActor(db, actor.userId, async (tx) => {
      const added = await addStudioScale(
        tx,
        {
          studioId: actor.studioId,
          userId: actor.userId,
          testo: body.testo,
          ...(body.sostituisce ? { sostituisce: body.sostituisce } : {}),
        },
        now(),
      );
      await logAccess(tx, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: null,
        action: 'amministrazione',
        outcome: 'riuscito',
        workstation: actor.workstation,
        details: {
          area: 'scale dello studio',
          azione: added.ritirata ? 'versione nuova' : 'aggiunta',
          scala: added.chiave,
          versione: added.versione,
        },
      });
      return { id: added.id, chiave: added.chiave, versione: `v${added.versione}` };
    });
  });

  app.post('/api/studio/scale/:id/ritira', async (req) => {
    const actor = await guard(req, 'ritiro');
    const { id } = parse(idParams, req.params);
    return withActor(db, actor.userId, async (tx) => {
      const out = await withdrawStudioScale(
        tx,
        { studioId: actor.studioId, userId: actor.userId, id },
        now(),
      );
      await logAccess(tx, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: null,
        action: 'amministrazione',
        outcome: 'riuscito',
        workstation: actor.workstation,
        details: {
          area: 'scale dello studio',
          azione: 'ritiro',
          scala: out.chiave,
          versione: out.versione,
        },
      });
      return { ritirata: true };
    });
  });
}
