import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { createDisabilityCertificateService } from '../disability-certificate/service';

const params = z.object({ id: z.uuid() });

/**
 * Certificati medici introduttivi per l'INPS (D427). Tutte le rotte su un certificato passano dalla
 * guardia sui dati del paziente, con il registro degli accessi.
 */
export function registerDisabilityCertificateRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createDisabilityCertificateService>,
) {
  const scoped = { config: { patientScoped: true } };
  const id = (p: unknown) => params.parse(p).id;

  app.get('/api/pazienti/:id/certificati-introduttivi', scoped, async (req) =>
    service.list(req.actor!, id(req.params)),
  );
  app.post('/api/pazienti/:id/certificati-introduttivi', scoped, async (req, reply) =>
    reply.status(201).send(await service.create(req.actor!, id(req.params))),
  );
  app.get('/api/certificati-introduttivi/:id', scoped, async (req) =>
    service.get(req.actor!, id(req.params)),
  );
  app.put('/api/certificati-introduttivi/:id', scoped, async (req) =>
    service.update(req.actor!, id(req.params), req.body),
  );
  app.post('/api/certificati-introduttivi/:id/controlla', scoped, async (req) =>
    service.checkOnly(req.actor!, id(req.params)),
  );
  // Il numero che l'INPS dà all'invio, fatto dal medico nel servizio dell'INPS.
  app.post('/api/certificati-introduttivi/:id/invio', scoped, async (req) =>
    service.recordSending(req.actor!, id(req.params), req.body),
  );
  app.post('/api/certificati-introduttivi/:id/scarta', scoped, async (req) =>
    service.discard(req.actor!, id(req.params), req.body),
  );
  // I dati nell'ordine dei passaggi del servizio dell'INPS.
  app.get('/api/certificati-introduttivi/:id/scheda', scoped, async (req, reply) => {
    const out = await service.scheda(req.actor!, id(req.params));
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `inline; filename="${out.name}.pdf"`);
    reply.header('cache-control', 'no-store');
    return reply.send(Buffer.from(out.pdf));
  });
}
