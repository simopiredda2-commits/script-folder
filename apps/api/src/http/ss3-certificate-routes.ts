import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { createSs3CertificateService } from '../ss3-certificate/service';

const params = z.object({ id: z.uuid() });

/**
 * Certificati medici mod. SS3 per l'INPS (D428). Tutte le rotte su un certificato passano dalla
 * guardia sui dati del paziente, con il registro degli accessi.
 */
export function registerSs3CertificateRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createSs3CertificateService>,
) {
  const scoped = { config: { patientScoped: true } };
  const id = (p: unknown) => params.parse(p).id;

  app.get('/api/pazienti/:id/certificati-ss3', scoped, async (req) =>
    service.list(req.actor!, id(req.params)),
  );
  app.post('/api/pazienti/:id/certificati-ss3', scoped, async (req, reply) =>
    reply.status(201).send(await service.create(req.actor!, id(req.params))),
  );
  app.get('/api/certificati-ss3/:id', scoped, async (req) =>
    service.get(req.actor!, id(req.params)),
  );
  app.put('/api/certificati-ss3/:id', scoped, async (req) =>
    service.update(req.actor!, id(req.params), req.body),
  );
  app.post('/api/certificati-ss3/:id/controlla', scoped, async (req) =>
    service.checkOnly(req.actor!, id(req.params)),
  );
  // Il numero che l'INPS dà all'invio, fatto dal medico nel servizio dell'INPS.
  app.post('/api/certificati-ss3/:id/invio', scoped, async (req) =>
    service.recordSending(req.actor!, id(req.params), req.body),
  );
  app.post('/api/certificati-ss3/:id/scarta', scoped, async (req) =>
    service.discard(req.actor!, id(req.params), req.body),
  );
  // I dati nell'ordine del servizio dell'INPS.
  app.get('/api/certificati-ss3/:id/scheda', scoped, async (req, reply) => {
    const out = await service.scheda(req.actor!, id(req.params));
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `inline; filename="${out.name}.pdf"`);
    reply.header('cache-control', 'no-store');
    return reply.send(Buffer.from(out.pdf));
  });
}
