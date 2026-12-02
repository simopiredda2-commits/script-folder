import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { createOccupationalDiseaseService } from '../occupational-disease/service';

const params = z.object({ id: z.uuid() });

/**
 * Certificati di malattia professionale all'INAIL (D320). Tutte le rotte su un certificato passano
 * dalla guardia sui dati del paziente, con il registro degli accessi.
 */
export function registerOccupationalDiseaseRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createOccupationalDiseaseService>,
) {
  const scoped = { config: { patientScoped: true } };
  const id = (p: unknown) => params.parse(p).id;

  app.get('/api/pazienti/:id/malattie-professionali', scoped, async (req) =>
    service.list(req.actor!, id(req.params)),
  );
  app.post('/api/pazienti/:id/malattie-professionali', scoped, async (req, reply) =>
    reply.status(201).send(await service.create(req.actor!, id(req.params), req.body)),
  );
  app.get('/api/malattie-professionali-certificati/:id', scoped, async (req) =>
    service.get(req.actor!, id(req.params)),
  );
  app.put('/api/malattie-professionali-certificati/:id', scoped, async (req) =>
    service.update(req.actor!, id(req.params), req.body),
  );
  app.post('/api/malattie-professionali-certificati/:id/controlla', scoped, async (req) =>
    service.checkOnly(req.actor!, id(req.params)),
  );
  // Il numero che il servizio online dell'INAIL ha dato al certificato.
  app.post('/api/malattie-professionali-certificati/:id/numero', scoped, async (req) =>
    service.recordProtocol(req.actor!, id(req.params), req.body),
  );
  app.post('/api/malattie-professionali-certificati/:id/scarta', scoped, async (req) =>
    service.discard(req.actor!, id(req.params), req.body),
  );
  // La denuncia dell'art. 139 all'ASL e all'Ispettorato del lavoro: quando e a chi.
  app.post('/api/malattie-professionali-certificati/:id/denuncia-139', scoped, async (req) =>
    service.recordArt139(req.actor!, id(req.params), req.body),
  );
  // La scheda per compilare il certificato sul servizio online dell'INAIL.
  app.get('/api/malattie-professionali-certificati/:id/scheda', scoped, async (req, reply) => {
    const out = await service.scheda(req.actor!, id(req.params));
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `inline; filename="${out.name}.pdf"`);
    reply.header('cache-control', 'no-store');
    return reply.send(Buffer.from(out.pdf));
  });
}
