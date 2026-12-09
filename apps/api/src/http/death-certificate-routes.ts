import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { createDeathCertificateService } from '../death-certificate/service';

const params = z.object({ id: z.uuid() });

/**
 * Schede di morte dell'ISTAT (D430). Tutte le rotte su una scheda passano dalla guardia sui dati
 * del paziente, con il registro degli accessi.
 */
export function registerDeathCertificateRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createDeathCertificateService>,
) {
  const scoped = { config: { patientScoped: true } };
  const id = (p: unknown) => params.parse(p).id;

  app.get('/api/pazienti/:id/schede-morte', scoped, async (req) =>
    service.list(req.actor!, id(req.params)),
  );
  app.post('/api/pazienti/:id/schede-morte', scoped, async (req, reply) =>
    reply.status(201).send(await service.create(req.actor!, id(req.params))),
  );
  app.get('/api/schede-morte/:id', scoped, async (req) => service.get(req.actor!, id(req.params)));
  app.put('/api/schede-morte/:id', scoped, async (req) =>
    service.update(req.actor!, id(req.params), req.body),
  );
  app.post('/api/schede-morte/:id/controlla', scoped, async (req) =>
    service.checkOnly(req.actor!, id(req.params)),
  );
  // La consegna del modello di carta: quando e a chi.
  app.post('/api/schede-morte/:id/consegna', scoped, async (req) =>
    service.recordDelivery(req.actor!, id(req.params), req.body),
  );
  // Dopo la consegna, le informazioni nuove comunicate all'ASL.
  app.post('/api/schede-morte/:id/comunicazione-asl', scoped, async (req) =>
    service.notifyAsl(req.actor!, id(req.params), req.body),
  );
  app.post('/api/schede-morte/:id/scarta', scoped, async (req) =>
    service.discard(req.actor!, id(req.params), req.body),
  );
  // I dati della parte A da ricopiare sul modello di carta.
  app.get('/api/schede-morte/:id/stampa', scoped, async (req, reply) => {
    const out = await service.scheda(req.actor!, id(req.params));
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `inline; filename="${out.name}.pdf"`);
    reply.header('cache-control', 'no-store');
    return reply.send(Buffer.from(out.pdf));
  });
}
