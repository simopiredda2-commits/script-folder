import type { FastifyInstance } from 'fastify';
import type { createRequestAssist } from '../agenda/request-assist';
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
  // I soli numeri, per il menu e le notifiche sul dispositivo (D461): la pagina li chiede da sola,
  // e la richiesta non tiene aperta la sessione.
  app.get('/api/richieste/conteggi', { config: { passive: true } }, async (req) =>
    service.requestCounts(req.actor!),
  );
  app.post('/api/richieste', async (req, reply) =>
    reply.code(201).send(await service.addRequest(req.actor!, req.body)),
  );
  app.post('/api/richieste/:richiestaId/stato', async (req) =>
    service.setRequestStatus(req.actor!, requestId(req.params), req.body),
  );
  // Come in Ready! (D461): presa in carico; per le richieste dello studio la domanda al paziente
  // e la sua risposta, scritte da chi le riceve.
  app.post('/api/richieste/:richiestaId/presa-in-carico', async (req) =>
    service.takeRequest(req.actor!, requestId(req.params)),
  );
  app.post('/api/richieste/:richiestaId/domanda', async (req) =>
    service.deskConversation(req.actor!, requestId(req.params), 'studio', req.body),
  );
  app.post('/api/richieste/:richiestaId/risposta-del-paziente', async (req) =>
    service.deskConversation(req.actor!, requestId(req.params), 'paziente', req.body),
  );
}

/** Il pulsante dell'IA su ogni richiesta (D462): la proposta, poi le ricette per il medico. */
export function registerRequestAssistRoutes(
  app: FastifyInstance,
  assist: ReturnType<typeof createRequestAssist>,
) {
  const requestId = (params: unknown): unknown => (params as { richiestaId?: unknown }).richiestaId;
  app.post('/api/richieste/:richiestaId/ia', async (req) =>
    assist.propose(req.actor!, requestId(req.params)),
  );
  app.post('/api/richieste/:richiestaId/ia/ricette', async (req) =>
    assist.prepare(req.actor!, requestId(req.params), req.body),
  );
  // Le visite e gli esami già prescritti per l'impegnativa (D464).
  app.post('/api/richieste/:richiestaId/ia/impegnative', async (req) =>
    assist.chooseServices(req.actor!, requestId(req.params), req.body),
  );
}
