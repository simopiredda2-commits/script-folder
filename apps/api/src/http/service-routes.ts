import { PROGRAM_VERSION } from '@mmg/domain';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../db/client';
import { cachedHelpPdf, helpScreenshot } from '../help/pdf';
import { activeAnnouncements } from '../service-info/announcements';
import { allReleaseNotes, markNotesRead, unreadNotesFor } from '../service-info/release-notes';

/**
 * Aggiornamenti del programma (D406). La pagina chiede da sola la versione del servizio e gli
 * avvisi di SCRIPT: se la versione non è più la sua, avvisa e si aggiorna quando non c'è lavoro in
 * corso. La richiesta è `passive`: non conta come attività e non tiene aperta la sessione.
 */
export function registerServiceRoutes(app: FastifyInstance, db: Database, now: () => Date) {
  app.get('/api/servizio', { config: { passive: true } }, async () => ({
    versione: PROGRAM_VERSION,
    avvisi: await activeAnnouncements(db, now()),
  }));

  /** Le «Novità» di tutti i rilasci, con quelle che l'utente non ha ancora letto. */
  app.get('/api/novita', async (req) => ({
    versione: PROGRAM_VERSION,
    rilasci: allReleaseNotes(),
    daLeggere: (await unreadNotesFor(db, req.actor!.userId)).map((n) => n.versione),
  }));

  /** «Ho letto»: fino alla versione di oggi. */
  app.post('/api/novita/lette', async (req) => {
    await markNotesRead(db, req.actor!.userId);
    return { versione: PROGRAM_VERSION };
  });

  /** Le istruzioni in PDF (D465), dagli stessi testi del menu «Aiuto», con le schermate. */
  app.get('/api/aiuto/istruzioni.pdf', async (_req, reply) => {
    const pdf = await cachedHelpPdf();
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', 'inline; filename="istruzioni.pdf"');
    return Buffer.from(pdf);
  });

  /** Le schermate dei capitoli: solo quelle che un capitolo cita. */
  app.get('/api/aiuto/schermate/:file', async (req, reply) => {
    const bytes = helpScreenshot((req.params as { file: string }).file);
    if (!bytes) return reply.code(404).send({ errore: 'Schermata non trovata' });
    reply.header('content-type', 'image/png');
    reply.header('cache-control', 'private, max-age=86400');
    return bytes;
  });
}
