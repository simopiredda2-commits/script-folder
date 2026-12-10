import type { FastifyInstance } from 'fastify';
import type { createAgendaService } from '../agenda/service';

/** Agenda dello studio e richieste dei pazienti (D440). */
export function registerAgendaRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createAgendaService>,
) {
  const appointmentId = (params: unknown): unknown =>
    (params as { appuntamentoId?: unknown }).appuntamentoId;
  const requestId = (params: unknown): unknown => (params as { richiestaId?: unknown }).richiestaId;

  app.get('/api/agenda', async (req) => service.day(req.actor!, req.query));
  app.post('/api/agenda', async (req, reply) =>
    reply.code(201).send(await service.book(req.actor!, req.body)),
  );
  app.post('/api/agenda/:appuntamentoId/modifica', async (req) =>
    service.change(req.actor!, appointmentId(req.params), req.body),
  );
  app.post('/api/agenda/:appuntamentoId/stato', async (req) =>
    service.setStatus(req.actor!, appointmentId(req.params), req.body),
  );

  app.get('/api/richieste', async (req) => service.requests(req.actor!, req.query));
  app.post('/api/richieste', async (req, reply) =>
    reply.code(201).send(await service.addRequest(req.actor!, req.body)),
  );
  app.post('/api/richieste/:richiestaId/stato', async (req) =>
    service.setRequestStatus(req.actor!, requestId(req.params), req.body),
  );
}
