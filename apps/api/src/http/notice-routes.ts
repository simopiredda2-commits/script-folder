import { can, NOTICE_KEYS, noticeBody, noticeIssues } from '@mmg/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { printSettingsFor } from '../admin/print-service';
import { logAccess } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { withActor } from '../db/tx';
import { guardPatient } from '../patients/access';
import { consentPdf, noticePdf, noticesOf, saveNotice, type PrintSetup } from '../patients/notices';
import { representativesOf } from '../patients/relatives';
import { studioDate } from '../prescriptions/rules-check';
import { doctorPrintLayout } from '../templates/service';
import { HttpError } from './errors';

const kindParams = z.object({
  tipo: z.enum(NOTICE_KEYS, { error: 'Informativa: studio, fascicolo o aft' }),
});
const patientParams = z.object({ id: z.uuid() });

const DENIED = 'Le informative le scrivono i medici titolari e l’amministratore dello studio';

const pdfReply = (name: string) => ({
  'content-type': 'application/pdf',
  'content-disposition': `inline; filename="${name}.pdf"`,
  'cache-control': 'no-store',
});

/** Controlla un corpo: i problemi tutti insieme, ognuno detto in chiaro (400). */
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input ?? {});
  if (r.success) return r.data;
  const problems = [...new Set(r.error.issues.map((i) => i.message))];
  throw new HttpError(400, problems.join('. '), { problemi: problems });
}

/**
 * Informative per i pazienti (D317). I testi li leggono tutti nello studio e li scrivono i medici
 * titolari e l'amministratore (`studio.notices`): ogni scrittura, e ogni tentativo negato, va nel
 * registro di amministrazione. Le stampe per il paziente vogliono la lettura dell'anagrafica
 * (`registry.read`, segreteria compresa) e restano nel registro degli accessi; si stampano con
 * l'impaginazione del medico titolare dell'archivio e con la carta della postazione.
 */
export function registerNoticeRoutes(app: FastifyInstance, db: Database, now: () => Date) {
  app.get('/api/studio/informative', async (req) => {
    const actor = req.actor!;
    return {
      informative: await noticesOf(db, actor.studioId),
      puoScrivere: can(actor, 'studio.notices', { now: now() }).allowed,
    };
  });

  app.put('/api/studio/informative/:tipo', async (req) => {
    const actor = req.actor!;
    // Il permesso viene prima dei valori: chi non può scrivere non sa se andavano bene.
    const decision = can(actor, 'studio.notices', { now: now() });
    if (!decision.allowed) {
      const rawKind = (req.params as { tipo?: unknown }).tipo;
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: null,
        action: 'amministrazione',
        outcome: 'negato',
        workstation: actor.workstation,
        details: {
          area: 'informative',
          azione: 'modifica',
          tipo: typeof rawKind === 'string' ? rawKind : '',
          permesso: 'studio.notices',
          motivo: decision.reason,
        },
      });
      throw new HttpError(403, DENIED);
    }
    const { tipo } = parse(kindParams, req.params);
    const body = parse(noticeBody, req.body);
    const issues = noticeIssues(body);
    if (issues.length) throw new HttpError(400, issues.join('. '), { problemi: issues });
    return withActor(db, actor.userId, async (tx) => {
      const saved = await saveNotice(tx, actor.studioId, tipo, actor.userId, body, now());
      if (saved.nuova)
        await logAccess(tx, {
          studioId: actor.studioId,
          userId: actor.userId,
          patientId: null,
          action: 'amministrazione',
          outcome: 'riuscito',
          workstation: actor.workstation,
          details: {
            area: 'informative',
            azione: body.testo.trim() ? 'modifica' : 'tolta',
            tipo,
            versione: saved.id,
          },
        });
      return { id: saved.id, nuovaVersione: saved.nuova };
    });
  });

  const scoped = { config: { patientScoped: true } };

  /** Impaginazione del titolare dell'archivio, carta della postazione, giorno dello studio. */
  async function setupFor(
    actor: Pick<Actor, 'studioId' | 'workstation'>,
    ownerUserId: string,
  ): Promise<PrintSetup> {
    const at = now();
    return {
      layout: await doctorPrintLayout(db, ownerUserId, actor.studioId),
      paper: (await printSettingsFor(db, actor, 'informativa_consenso')).paper ?? 'A4',
      today: studioDate(at),
      at,
    };
  }

  app.get('/api/pazienti/:id/informative/:tipo/pdf', scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = patientParams.parse(req.params);
    const { patient, context } = await guardPatient(
      db,
      actor,
      id,
      'registry.read',
      'stampa_informativa',
    );
    const { tipo } = parse(kindParams, req.params);
    const setup = await setupFor(actor, context.archive.ownerUserId);
    const pdf = await noticePdf(db, {
      studioId: actor.studioId,
      kind: tipo,
      patient,
      representatives: await representativesOf(db, id, patient.birthDate, setup.today),
      ...setup,
    });
    return reply.headers(pdfReply(`informativa-${tipo}`)).send(Buffer.from(pdf));
  });

  app.get('/api/pazienti/:id/consensi/:consensoId/modulo', scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = patientParams.parse(req.params);
    const { patient, context } = await guardPatient(
      db,
      actor,
      id,
      'registry.read',
      'stampa_modulo_consenso',
    );
    const { consensoId } = parse(
      z.object({ consensoId: z.uuid({ error: 'Consenso non trovato' }) }),
      req.params,
    );
    const pdf = await consentPdf(db, {
      studioId: actor.studioId,
      patient,
      consentId: consensoId,
      ...(await setupFor(actor, context.archive.ownerUserId)),
    });
    return reply.headers(pdfReply('modulo-del-consenso')).send(Buffer.from(pdf));
  });
}
