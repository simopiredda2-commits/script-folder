import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { createWorkInjuryService } from '../work-injury/service';

const params = z.object({ id: z.uuid() });

/**
 * Certificati di infortunio all'INAIL (D318). Le rotte su un certificato passano dalla guardia sui
 * dati del paziente; quelle del file scrivono il registro per ogni paziente del file.
 */
export function registerWorkInjuryRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createWorkInjuryService>,
) {
  const scoped = { config: { patientScoped: true } };
  const id = (p: unknown) => params.parse(p).id;

  app.get('/api/pazienti/:id/infortuni', scoped, async (req) =>
    service.list(req.actor!, id(req.params)),
  );
  app.post('/api/pazienti/:id/infortuni', scoped, async (req, reply) =>
    reply.status(201).send(await service.create(req.actor!, id(req.params), req.body)),
  );
  app.get('/api/infortuni/:id', scoped, async (req) => service.get(req.actor!, id(req.params)));
  app.put('/api/infortuni/:id', scoped, async (req) =>
    service.update(req.actor!, id(req.params), req.body),
  );
  app.post('/api/infortuni/:id/controlla', scoped, async (req) =>
    service.checkOnly(req.actor!, id(req.params)),
  );
  // Il protocollo che il sito dell'INAIL ha dato al certificato caricato con il file.
  app.post('/api/infortuni/:id/protocollo', scoped, async (req) =>
    service.recordProtocol(req.actor!, id(req.params), req.body),
  );
  // Copia per il lavoratore e foglio per il datore di lavoro, senza la diagnosi (circolare INAIL
  // n. 10 del 2016).
  app.get('/api/infortuni/:id/copia', scoped, async (req, reply) => {
    const { per } = z
      .object({ per: z.enum(['lavoratore', 'datore']).default('lavoratore') })
      .parse(req.query);
    const out = await service.printout(req.actor!, id(req.params), per);
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `inline; filename="${out.name}.pdf"`);
    reply.header('cache-control', 'no-store');
    return reply.send(Buffer.from(out.pdf));
  });
  app.post('/api/infortuni/:id/riapri', scoped, async (req) =>
    service.reopen(req.actor!, id(req.params)),
  );
  app.post('/api/infortuni/:id/scarta', scoped, async (req) =>
    service.discard(req.actor!, id(req.params), req.body),
  );

  // Il file per l'«Invio tramite file» sul sito dell'INAIL, i file del medico e il loro XML.
  app.post('/api/infortuni-file', async (req, reply) =>
    reply.status(201).send(await service.prepareFile(req.actor!, req.body)),
  );
  app.get('/api/infortuni-file', async (req) => service.files(req.actor!));
  app.get('/api/infortuni-file/:id', async (req, reply) => {
    const file = await service.downloadFile(req.actor!, id(req.params));
    reply.header('content-type', 'application/xml; charset=utf-8');
    reply.header('content-disposition', `attachment; filename="${file.name}"`);
    reply.header('cache-control', 'no-store');
    return reply.send(file.xml);
  });
  // I certificati del medico non ancora arrivati all'INAIL, con il termine.
  app.get('/api/infortuni-da-inviare', async (req) => ({
    certificati: await service.pending(req.actor!),
  }));
  // Il primo numero dei certificati del medico (chi ne ha mandati con un altro programma).
  // Invio dal programma con il servizio dei gestionali dell'INAIL (D319).
  app.post('/api/infortuni/:id/invia', scoped, async (req) =>
    service.sendToInail(req.actor!, id(req.params), { address: req.ip }),
  );
  app.post('/api/infortuni/:id/non-arrivato', scoped, async (req) =>
    service.settleNotArrived(req.actor!, id(req.params)),
  );
  // La sessione dell'INAIL del medico: codice del Sistema TS, apertura, profilo, chiusura.
  app.get('/api/sessione-inail', async (req) => service.inailSession(req.actor!));
  app.post('/api/sessione-inail/codice', async (req) => service.requestInailCode(req.actor!));
  app.post('/api/sessione-inail', async (req) => service.openInailSession(req.actor!, req.body));
  app.put('/api/sessione-inail/profilo', async (req) =>
    service.chooseInailRole(req.actor!, req.body),
  );
  app.delete('/api/sessione-inail', async (req) => service.closeInailSession(req.actor!));
  app.get('/api/infortuni-impostazioni', async (req) => service.settings(req.actor!));
  app.put('/api/infortuni-impostazioni', async (req) => service.saveSettings(req.actor!, req.body));
}
