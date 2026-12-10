import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { FILE_BODY_LIMIT } from '../clinical/followup';
import type { createDisabilityCertificateService } from '../disability-certificate/service';

const params = z.object({ id: z.uuid() });
/** Il documento dell'invio, da controllare nel servizio dopo la guardia. */
const allegato = (params: unknown): unknown => (params as { allegatoId?: unknown }).allegatoId;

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
  // Il certificato integrativo preparato da un certificato inviato (D437).
  app.post('/api/certificati-introduttivi/:id/integrativo', scoped, async (req, reply) =>
    reply.status(201).send(await service.prepareSupplementary(req.actor!, id(req.params))),
  );
  // Il certificato scaricato dal servizio dell'INPS e la ricevuta firmata (D437).
  app.post(
    '/api/certificati-introduttivi/:id/documenti',
    { ...scoped, bodyLimit: FILE_BODY_LIMIT },
    async (req) => service.addSendingDocument(req.actor!, id(req.params), req.body),
  );
  app.get('/api/certificati-introduttivi/:id/documenti/:allegatoId', scoped, async (req, reply) => {
    // Il documento si legge dopo la guardia, che scrive il registro anche quando nega (D437).
    const out = await service.readSendingDocument(req.actor!, id(req.params), allegato(req.params));
    return reply
      .header('content-type', out.mediaType)
      .header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(out.name)}`)
      .header('content-security-policy', 'sandbox')
      .header('cache-control', 'no-store')
      .send(out.content);
  });
  app.post('/api/certificati-introduttivi/:id/documenti/:allegatoId/togli', scoped, async (req) => {
    return service.removeSendingDocument(
      req.actor!,
      id(req.params),
      allegato(req.params),
      req.body,
    );
  });
  // Un'immagine fra gli allegati trasformata in PDF, per il servizio dell'INPS (D437).
  app.post('/api/certificati-introduttivi/:id/pdf-da-immagine', scoped, async (req, reply) =>
    reply.status(201).send(await service.pdfFromImage(req.actor!, id(req.params), req.body)),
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
