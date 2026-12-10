import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { hasFiscalCode } from '@mmg/reference';
import { z } from 'zod';
import { logAccess } from '../audit/access-log';
import type { Database } from '../db/client';
import { studio } from '../db/schema';
import { studioDate } from '../prescriptions/rules-check';
import type { ReferenceData } from '../reference/lookup';
import {
  namesStudioPatient,
  searchProgramSources,
  SOURCE_GROUPS,
  SOURCE_SEARCH_SERVICE,
} from '../reference/source-search';
import { HttpError } from './errors';

/** La domanda va nel corpo, mai nell'indirizzo: non resta nei registri del server. */
const body = z
  .object({
    domanda: z
      .string()
      .trim()
      .min(1, 'Domanda: vuota')
      .max(500, 'Domanda: al massimo 500 caratteri'),
    fonti: z
      .array(z.enum(SOURCE_GROUPS))
      .min(1, 'Fonti: scegline almeno una')
      .max(SOURCE_GROUPS.length),
  })
  .strict();

const NO_PATIENT_DATA = 'Nella domanda non si scrivono dati dei pazienti';

/**
 * «Cerca nelle fonti» (D366, D460): uno degli strumenti che non decidono. Si accende per lo studio;
 * la usa chi lavora nello studio, senza un paziente. Nel registro degli accessi va ogni ricerca, anche
 * quella fermata, con il servizio, le fonti e le versioni: mai la domanda.
 */
export function registerSourceSearchRoutes(
  app: FastifyInstance,
  db: Database,
  reference: ReferenceData,
  now: () => Date,
) {
  app.post('/api/fonti/ricerca', async (req) => {
    const actor = req.actor!;
    const b = body.parse(req.body);
    const fonti = SOURCE_GROUPS.filter((g) => b.fonti.includes(g));
    const log = (outcome: 'consentito' | 'negato', details: Record<string, unknown>) =>
      logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: null,
        action: 'ricerca_fonti',
        outcome,
        workstation: actor.workstation,
        details: { servizio: SOURCE_SEARCH_SERVICE, fonti, ...details },
      });
    const [s] = await db
      .select({ on: studio.sourceSearch })
      .from(studio)
      .where(eq(studio.id, actor.studioId));
    if (!s?.on) {
      await log('negato', { motivo: 'spenta per lo studio' });
      throw new HttpError(
        409,
        'Ricerca nelle fonti: spenta per lo studio. La accende l’amministratore in Strumenti › Studio',
      );
    }
    if (hasFiscalCode(b.domanda)) {
      await log('negato', { motivo: 'codice fiscale nella domanda' });
      throw new HttpError(
        400,
        `La domanda contiene un codice fiscale: toglilo e cerca di nuovo. ${NO_PATIENT_DATA}`,
      );
    }
    if (await namesStudioPatient(db, actor.studioId, b.domanda)) {
      await log('negato', { motivo: 'nome e cognome di un paziente nella domanda' });
      throw new HttpError(
        400,
        `La domanda contiene il nome e il cognome di un paziente dello studio: toglili e cerca di nuovo. ${NO_PATIENT_DATA}`,
      );
    }
    const result = await searchProgramSources(
      db,
      reference,
      studioDate(now()),
      b.domanda,
      fonti,
    );
    await log('consentito', {
      versione:
        result.versioni.map((v) => `${v.titolo} (${v.etichetta} ${v.data})`).join('; ') || null,
      risultati: result.gruppi.reduce((n, g) => n + g.risultati.length, 0),
    });
    return result;
  });
}
