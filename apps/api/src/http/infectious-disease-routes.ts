import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { createInfectiousDiseaseService } from '../infectious-disease/service';

const params = z.object({ id: z.uuid() });

/**
 * Segnalazioni delle malattie infettive all'ASL (D426). Tutte le rotte su una segnalazione passano
 * dalla guardia sui dati del paziente, con il registro degli accessi.
 */
export function registerInfectiousDiseaseRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createInfectiousDiseaseService>,
) {
  const scoped = { config: { patientScoped: true } };
  const id = (p: unknown) => params.parse(p).id;
  const pdf = (
    reply: { header: (k: string, v: string) => unknown; send: (b: Buffer) => unknown },
    out: { name: string; pdf: Uint8Array },
  ) => {
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `inline; filename="${out.name}.pdf"`);
    reply.header('cache-control', 'no-store');
    return reply.send(Buffer.from(out.pdf));
  };

  app.get('/api/pazienti/:id/malattie-infettive', scoped, async (req) =>
    service.list(req.actor!, id(req.params)),
  );
  app.post('/api/pazienti/:id/malattie-infettive', scoped, async (req, reply) =>
    reply.status(201).send(await service.create(req.actor!, id(req.params))),
  );
  app.get('/api/segnalazioni-malattie-infettive/:id', scoped, async (req) =>
    service.get(req.actor!, id(req.params)),
  );
  app.put('/api/segnalazioni-malattie-infettive/:id', scoped, async (req) =>
    service.update(req.actor!, id(req.params), req.body),
  );
  app.post('/api/segnalazioni-malattie-infettive/:id/controlla', scoped, async (req) =>
    service.checkOnly(req.actor!, id(req.params)),
  );
  // Quando, come e a chi il medico l'ha mandata: il programma non la manda.
  app.post('/api/segnalazioni-malattie-infettive/:id/invio', scoped, async (req) =>
    service.recordSending(req.actor!, id(req.params), req.body),
  );
  app.post('/api/segnalazioni-malattie-infettive/:id/scarta', scoped, async (req) =>
    service.discard(req.actor!, id(req.params), req.body),
  );
  // La scheda con i dati dell'allegato B, da mandare all'ASL.
  app.get('/api/segnalazioni-malattie-infettive/:id/scheda', scoped, async (req, reply) =>
    pdf(reply, await service.scheda(req.actor!, id(req.params))),
  );
  // L'informativa al paziente sul modello dell'allegato C.
  app.get('/api/segnalazioni-malattie-infettive/:id/informativa', scoped, async (req, reply) =>
    pdf(reply, await service.informativa(req.actor!, id(req.params))),
  );
}
