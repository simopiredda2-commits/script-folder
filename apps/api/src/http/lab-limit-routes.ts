import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  chooseLabLimit,
  chooseLimitBody,
  guidelineCards,
  removeLabLimit,
} from '../clinical/lab-limits';
import type { Database } from '../db/client';
import { withActor } from '../db/tx';
import { guardPatient } from '../patients/access';

const params = z.object({ id: z.string().uuid() });
const cardParams = z.object({
  scheda: z
    .string()
    .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/)
    .max(60),
});

/**
 * Le schede delle linee guida e il limite scelto dal medico (D367, D369, D372–D374, D445). Le
 * schede non sono dati dei pazienti: servono una sessione. Il limite lo sceglie e lo toglie solo
 * chi scrive in cartella; ogni tentativo va nel registro degli accessi, anche quello negato.
 * I limiti in vigore si leggono con i risultati degli esami.
 */
export function registerLabLimitRoutes(app: FastifyInstance, db: Database, now: () => Date) {
  const scoped = { config: { patientScoped: true } };

  app.get('/api/schede-linee-guida', () => ({ schede: guidelineCards() }));

  app.post('/api/pazienti/:id/limiti-esami', scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardPatient(db, actor, id, 'clinical.write', 'limite_esame_scelto');
    const body = chooseLimitBody.parse(req.body);
    const limitId = await withActor(db, actor.userId, (tx) =>
      chooseLabLimit(tx, id, actor.userId, body, now()),
    );
    return reply.status(201).send({ id: limitId });
  });

  app.post('/api/pazienti/:id/limiti-esami/:scheda/togli', scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardPatient(db, actor, id, 'clinical.write', 'limite_esame_tolto');
    const { scheda } = cardParams.parse({ scheda: (req.params as { scheda?: unknown }).scheda });
    await withActor(db, actor.userId, (tx) => removeLabLimit(tx, id, scheda, actor.userId, now()));
    return { scheda, tolto: true };
  });
}
