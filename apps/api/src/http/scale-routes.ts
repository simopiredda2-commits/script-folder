import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { findScale } from '@mmg/reference';
import type { Database } from '../db/client';
import { sourceTables, studioScaleCatalog } from '../clinical/scales';
import { HttpError } from './errors';

const KEY = z
  .string()
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/)
  .max(60);

/**
 * Il catalogo delle scale e dei punteggi (D383, D390) e le tabelle delle fonti: non sono dati dei
 * pazienti, servono una sessione. Il catalogo è quello della regione dello studio di chi chiede.
 * Le scale compilate si scrivono e si leggono come voci cliniche (esame obiettivo).
 */
export function registerScaleRoutes(app: FastifyInstance, deps: { db: Database }) {
  const { db } = deps;

  app.get('/api/scale', async (req) => {
    const catalog = await studioScaleCatalog(db, req.actor!.studioId);
    return {
      scale: catalog.map((s) => ({
        chiave: s.chiave,
        versione: s.versione,
        nome: s.nome,
        titolo: s.titolo,
        minimo: s.minimo,
        massimo: s.massimo,
      })),
    };
  });

  app.get('/api/scale/:chiave/:versione', async (req) => {
    const p = z.object({ chiave: KEY, versione: KEY }).parse(req.params);
    const scale = findScale(
      await studioScaleCatalog(db, req.actor!.studioId),
      p.chiave,
      p.versione,
    );
    if (!scale) throw new HttpError(404, 'Scala non trovata');
    return { scala: scale };
  });

  app.get('/api/tabelle-fonti/:chiave', async (req) => {
    const { chiave } = z.object({ chiave: KEY }).parse(req.params);
    const table = sourceTables().find((t) => t.chiave === chiave);
    if (!table) throw new HttpError(404, 'Tabella non trovata');
    return { tabella: table };
  });
}
