import { can } from '@mmg/domain';
import { plainText } from '@mmg/domain/emphasis';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { loadEntry } from '../clinical/entries';
import type { Database } from '../db/client';
import { clinicalEntry, diaryDetail, problemDetail, studio } from '../db/schema';
import { guardPatient } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import type { ReferenceData } from '../reference/lookup';
import { HttpError } from './errors';

const params = z.object({ id: z.string().uuid() });

/** Il testo che il medico ha scritto: una voce del diario o un problema, o il testo del modulo. */
const body = z
  .object({
    voce: z.string().uuid().optional(),
    testo: z
      .string()
      .trim()
      .min(1, 'Testo: vuoto')
      .max(4000, 'Testo: al massimo 4000 caratteri')
      .optional(),
  })
  .strict()
  .refine((b) => (b.voce === undefined) !== (b.testo === undefined), {
    message: 'Indica la voce o il testo',
  });

/** Chi propone i codici, per il registro: il catalogo del programma, senza servizi esterni. */
export const CODE_PROPOSAL_SERVICE = 'catalogo ICD-9-CM del programma';

/** Gli stati dei problemi ancora aperti (PROBLEM_STATUSES con active, D311). */
const OPEN_STATES = ['active', 'suspected', 'recurrent', 'intermittent'] as const;

/**
 * Codici ICD-9-CM proposti dalle parole del medico (D366, D446): uno degli strumenti che non
 * decidono. Si accende per lo studio; lo usa chi scrive in cartella; ogni richiesta va nel registro
 * degli accessi con il catalogo e la sua versione, anche quella negata. Nulla si scrive in cartella:
 * il problema nasce solo quando il medico lo salva, come con il codice scelto a mano.
 */
export function registerCodeProposalRoutes(
  app: FastifyInstance,
  db: Database,
  reference: ReferenceData,
  now: () => Date,
) {
  app.post(
    '/api/pazienti/:id/codici-proposti',
    { config: { patientScoped: true } },
    async (req) => {
      const actor = req.actor!;
      const { id } = params.parse(req.params);
      const date = studioDate(now());
      // Il catalogo e, se c'è, l'indice alfabetico (D455): tutti e due nel registro.
      const versions = await reference.versions(date, [
        'diagnosi',
        'diagnosi_indice',
        'diagnosi_sigle',
      ]);
      const { context } = await guardPatient(
        db,
        actor,
        id,
        'clinical.write',
        'codici_proposti',
        undefined,
        {
          servizio: CODE_PROPOSAL_SERVICE,
          versione: versions.map((v) => `${v.title} (dal ${v.validFrom})`).join('; ') || null,
        },
      );
      const b = body.parse(req.body);
      const [s] = await db
        .select({ on: studio.codeProposals })
        .from(studio)
        .where(eq(studio.id, actor.studioId));
      if (!s?.on)
        throw new HttpError(
          409,
          'Proposta dei codici: spenta per lo studio. La accende l’amministratore in Strumenti › Studio',
        );
      const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
      let text = b.testo ?? '';
      if (b.voce) {
        const entry = await loadEntry(db, id, b.voce, reservedAllowed);
        if (entry.status === 'annulled') throw new HttpError(409, 'La voce è annullata');
        if (entry.kind === 'diary') {
          const [d] = await db.select().from(diaryDetail).where(eq(diaryDetail.entryId, entry.id));
          text = d?.text ?? '';
        } else if (entry.kind === 'problem') {
          const [d] = await db
            .select()
            .from(problemDetail)
            .where(eq(problemDetail.entryId, entry.id));
          text = [d?.description, entry.notes].filter(Boolean).join('\n');
        } else
          throw new HttpError(400, 'I codici si propongono dalle note del diario e dai problemi');
      }
      // Senza i segni del grassetto e dell'evidenziato: le parole evidenziate dalla proposta sono
      // quelle che il medico legge.
      text = plainText(text);
      const proposals = await reference.proposeDiagnoses(text, date);
      if (!proposals) return { disponibile: false, testo: text, proposte: [], versioni: versions };
      // I problemi aperti del paziente con lo stesso codice ICD-9-CM (con ICD-10-IM, quello per le
      // uscite): la proposta lo dice, e non si aggiunge due volte.
      const open = await db
        .select({
          system: problemDetail.icdSystem,
          code: problemDetail.icdCode,
          output: problemDetail.icd9OutputCode,
          reserved: clinicalEntry.reserved,
        })
        .from(clinicalEntry)
        .innerJoin(problemDetail, eq(problemDetail.entryId, clinicalEntry.id))
        .where(
          and(
            eq(clinicalEntry.patientId, id),
            eq(clinicalEntry.status, 'active'),
            inArray(problemDetail.state, [...OPEN_STATES]),
          ),
        );
      const openCodes = new Set(
        open
          .filter((o) => reservedAllowed || !o.reserved)
          .map((o) => (o.system === 'ICD-9-CM' ? o.code : o.output))
          .filter((c): c is string => !!c)
          .map((c) => c.toUpperCase()),
      );
      return {
        disponibile: true,
        testo: text,
        proposte: proposals.map((p) => ({
          codice: p.code,
          titolo: p.description,
          percorso: p.path,
          frase: p.phrase,
          inizio: p.start,
          fine: p.end,
          nome: { codice: p.name.code, testo: p.name.text, tipo: p.name.kind },
          giaFraIProblemi: openCodes.has(p.code.toUpperCase()),
        })),
        servizio: CODE_PROPOSAL_SERVICE,
        versioni: versions,
      };
    },
  );
}
