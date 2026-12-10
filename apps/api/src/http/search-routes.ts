import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { logAccess, logAccessForPatients } from '../audit/access-log';
import { toCsv } from '../export/csv';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { archive, patient, readyListArchive, savedPatientSearch } from '../db/schema';
import { APP_FISCAL_CODES_COLUMNS } from '../ready/app-list';
import { containsNre } from '../ready/requests';
import type { ReadyService } from '../ready/service';
import { visibleArchives } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import { patientSearchCriteria, runPatientSearch } from '../search/patient-search';
import { HttpError } from './errors';

const PERMISSION = 'patient_search.run' as const;
const idParams = z.object({ id: z.uuid() });
const savedBody = z
  .object({ nome: z.string().trim().min(1).max(100), criteri: patientSearchCriteria })
  .strict();
const runBody = z
  .object({
    criteri: patientSearchCriteria,
    /** Un archivio solo; senza, tutti quelli in cui si può cercare. */
    archivio: z.uuid().optional(),
    /** La ricerca salvata da cui vengono i criteri, per il registro. */
    ricerca: z.uuid().optional(),
  })
  .strict();
const messageBody = z
  .object({
    criteri: patientSearchCriteria,
    archivio: z.uuid().optional(),
    ricerca: z.uuid().optional(),
    testo: z.string().trim().min(1, 'Scrivi il messaggio').max(1000),
  })
  .strict();

/** Le tre uscite della ricerca, ognuna con la sua azione nel registro (D392, D394 punto 13). */
type SearchAction =
  | 'ricerca_pazienti'
  | 'stampa_ricerca_pazienti'
  | 'esportazione_ricerca_pazienti'
  | 'esportazione_codici_fiscali_app'
  | 'messaggio_gruppo_app';

/** Le colonne del CSV dei trovati: quelle della tabella sullo schermo, con l'archivio. */
export const PATIENT_SEARCH_CSV_COLUMNS = [
  'cognome',
  'nome',
  'data_nascita',
  'eta',
  'sesso',
  'archivio',
];

/**
 * La ricerca dei pazienti con i criteri scritti dal medico, anche salvata (D294, D383, D392). Solo
 * il titolare, sui suoi archivi: l'elenco ha i nomi. Il programma non propone criteri già pronti.
 * Ogni ricerca eseguita entra nel registro, una riga per paziente trovato; così ogni stampa e ogni
 * CSV dell'elenco, che il servizio rifà con gli stessi criteri (D394, punto 13).
 */
export function registerSearchRoutes(
  app: FastifyInstance,
  deps: { db: Database; now: () => Date; ready?: ReadyService },
) {
  const { db, now } = deps;

  /** Gli archivi in cui l'utente può cercare; nessuno: 403, e con `log` una riga nel registro. */
  async function archivesOf(actor: Actor, log: SearchAction | null): Promise<string[]> {
    const ids = await visibleArchives(db, actor, PERMISSION);
    if (ids.length) return ids;
    if (log)
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        action: log,
        outcome: 'negato',
        workstation: actor.workstation,
        details: { permesso: PERMISSION },
      });
    throw new HttpError(403, 'La ricerca dei pazienti la fa il titolare, sui suoi archivi');
  }

  async function ownSearch(actor: Actor, id: string) {
    const [row] = await db
      .select({ id: savedPatientSearch.id })
      .from(savedPatientSearch)
      .where(
        and(
          eq(savedPatientSearch.id, id),
          eq(savedPatientSearch.userId, actor.userId),
          eq(savedPatientSearch.studioId, actor.studioId),
        ),
      );
    if (!row) throw new HttpError(404, 'Ricerca non trovata');
    return row.id;
  }

  async function sameName(actor: Actor, name: string, except?: string) {
    const [row] = await db
      .select({ id: savedPatientSearch.id })
      .from(savedPatientSearch)
      .where(and(eq(savedPatientSearch.userId, actor.userId), eq(savedPatientSearch.name, name)));
    if (row && row.id !== except)
      throw new HttpError(409, `C’è già una ricerca salvata con il nome «${name}»`);
  }

  app.get('/api/ricerche', async (req) => {
    const actor = req.actor!;
    const ids = await archivesOf(actor, null);
    const archives = await db
      .select({ id: archive.id, nome: archive.name })
      .from(archive)
      .where(inArray(archive.id, ids))
      .orderBy(asc(archive.name));
    const saved = await db
      .select({
        id: savedPatientSearch.id,
        nome: savedPatientSearch.name,
        criteri: savedPatientSearch.criteria,
        aggiornataIl: savedPatientSearch.updatedAt,
      })
      .from(savedPatientSearch)
      .where(
        and(
          eq(savedPatientSearch.userId, actor.userId),
          eq(savedPatientSearch.studioId, actor.studioId),
        ),
      )
      .orderBy(asc(savedPatientSearch.name));
    return { archivi: archives, ricerche: saved };
  });

  app.post('/api/ricerche', async (req, reply) => {
    const actor = req.actor!;
    await archivesOf(actor, null);
    const body = savedBody.parse(req.body);
    await sameName(actor, body.nome);
    const [row] = await db
      .insert(savedPatientSearch)
      .values({
        studioId: actor.studioId,
        userId: actor.userId,
        name: body.nome,
        criteria: body.criteri,
      })
      .returning({ id: savedPatientSearch.id });
    return reply.status(201).send({ id: row!.id });
  });

  app.put('/api/ricerche/:id', async (req) => {
    const actor = req.actor!;
    await archivesOf(actor, null);
    const id = await ownSearch(actor, idParams.parse(req.params).id);
    const body = savedBody.parse(req.body);
    await sameName(actor, body.nome, id);
    await db
      .update(savedPatientSearch)
      .set({ name: body.nome, criteria: body.criteri, updatedAt: now() })
      .where(eq(savedPatientSearch.id, id));
    return { id };
  });

  app.delete('/api/ricerche/:id', async (req) => {
    const actor = req.actor!;
    const id = await ownSearch(actor, idParams.parse(req.params).id);
    await db.delete(savedPatientSearch).where(eq(savedPatientSearch.id, id));
    return { id };
  });

  /**
   * Esegue la ricerca e la registra con l'azione dell'uscita: l'elenco sullo schermo, la stampa o
   * il CSV. Una riga del registro per paziente trovato, con i criteri; nessuno trovato, una riga
   * sola senza paziente, perché resti chi ha cercato che cosa.
   */
  async function execute(actor: Actor, raw: unknown, action: SearchAction) {
    const allowed = await archivesOf(actor, action);
    const body = runBody.parse(raw);
    if (body.archivio && !allowed.includes(body.archivio)) {
      // Una ricerca rifiutata si registra come negata (D392), con l'archivio chiesto.
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        action,
        outcome: 'negato',
        workstation: actor.workstation,
        details: { archivio: body.archivio },
      });
      throw new HttpError(403, 'In questo archivio la ricerca non si può fare');
    }
    if (body.ricerca) await ownSearch(actor, body.ricerca);
    const archives = body.archivio ? [body.archivio] : allowed;
    const day = studioDate(now());
    const result = await runPatientSearch(db, archives, day, body.criteri);
    const entry = {
      studioId: actor.studioId,
      userId: actor.userId,
      action,
      outcome: 'consentito' as const,
      workstation: actor.workstation,
      details: {
        archivi: archives,
        criteri: body.criteri,
        ...(body.ricerca ? { ricerca: body.ricerca } : {}),
        trovati: result.pazienti.length,
      },
    };
    if (result.pazienti.length)
      await logAccessForPatients(
        db,
        result.pazienti.map((p) => p.pazienteId),
        entry,
      );
    else await logAccess(db, entry);
    return { data: day, archivi: archives, ...result };
  }

  app.post('/api/ricerche/esegui', async (req) =>
    execute(req.actor!, req.body, 'ricerca_pazienti'),
  );

  /** L'elenco da stampare, rifatto dal servizio e registrato come stampa (D394, punto 13). */
  app.post('/api/ricerche/stampa', async (req) =>
    execute(req.actor!, req.body, 'stampa_ricerca_pazienti'),
  );

  /** Il CSV dei trovati, rifatto dal servizio e registrato come esportazione (D394, punto 13). */
  app.post('/api/ricerche/csv', async (req, reply) => {
    const actor = req.actor!;
    const out = await execute(actor, req.body, 'esportazione_ricerca_pazienti');
    const names = new Map(
      (
        await db
          .select({ id: archive.id, name: archive.name })
          .from(archive)
          .where(inArray(archive.id, out.archivi))
      ).map((a) => [a.id, a.name]),
    );
    void reply.header('content-type', 'text/csv; charset=utf-8');
    void reply.header(
      'content-disposition',
      `attachment; filename="ricerca-pazienti-${out.data}.csv"`,
    );
    return toCsv(
      PATIENT_SEARCH_CSV_COLUMNS,
      out.pazienti.map((p) => ({
        cognome: p.cognome,
        nome: p.nome,
        data_nascita: p.dataNascita,
        eta: p.eta,
        sesso: p.sesso,
        archivio: names.get(p.archivioId) ?? p.archivioId,
      })),
    );
  });

  /**
   * I soli codici fiscali dei trovati, per un gruppo dell'app dello studio (Ready!, scambio 2,
   * D449, D451). La ricerca la fa solo il titolare: un elenco scelto con dati sanitari lo
   * costruisce solo il medico (D450). Il nome del file non dice il criterio, che resta nel
   * registro, con i pazienti trovati.
   */
  app.post('/api/ricerche/codici-fiscali', async (req, reply) => {
    const out = await execute(req.actor!, req.body, 'esportazione_codici_fiscali_app');
    const ids = out.pazienti.map((p) => p.pazienteId);
    const codes = ids.length
      ? await db
          .select({ code: patient.fiscalCode })
          .from(patient)
          .where(inArray(patient.id, ids))
          .orderBy(asc(patient.fiscalCode))
      : [];
    void reply.header('content-type', 'text/csv; charset=utf-8');
    void reply.header(
      'content-disposition',
      `attachment; filename="codici-fiscali-${out.data}.csv"`,
    );
    return toCsv(
      APP_FISCAL_CODES_COLUMNS,
      codes.map((c) => ({ 'codice fiscale': c.code.trim().toUpperCase() })),
    );
  });

  /**
   * Versione completa: un messaggio dell'app dello studio ai pazienti trovati (Ready!, D451). Come
   * i codici fiscali, solo il titolare sui suoi archivi; solo i pazienti degli archivi che mandano
   * l'elenco all'app. Il testo non porta un NRE. Nel registro la ricerca, una riga per paziente,
   * e l'invio, con il testo e quanti l'app ne ha presi.
   */
  app.post('/api/ricerche/messaggio-app', async (req) => {
    const actor = req.actor!;
    const { testo, ...search } = messageBody.parse(req.body);
    if (containsNre(testo))
      throw new HttpError(400, 'Il messaggio non porta il numero di una ricetta (NRE)');
    const link = deps.ready ? await deps.ready.linkOf(actor.studioId) : null;
    if (!deps.ready || !link?.enabled)
      throw new HttpError(409, 'Il collegamento con l’app è spento');
    const out = await execute(actor, search, 'messaggio_gruppo_app');
    const linked = new Set(
      out.archivi.length
        ? (
            await db
              .select({ id: readyListArchive.archiveId })
              .from(readyListArchive)
              .where(inArray(readyListArchive.archiveId, out.archivi))
          ).map((r) => r.id)
        : [],
    );
    const ids = out.pazienti.filter((p) => linked.has(p.archivioId)).map((p) => p.pazienteId);
    if (!ids.length)
      throw new HttpError(
        409,
        out.pazienti.length
          ? 'I pazienti trovati sono in archivi che non mandano l’elenco all’app'
          : 'Nessun paziente trovato',
      );
    const codes = [
      ...new Set(
        (
          await db
            .select({ code: patient.fiscalCode })
            .from(patient)
            .where(inArray(patient.id, ids))
        ).map((c) => c.code.trim().toUpperCase()),
      ),
    ].sort();
    const entry = {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'messaggio_gruppo_app' as const,
      workstation: actor.workstation,
    };
    try {
      const { destinatari } = await deps.ready.sendMessage(actor.studioId, codes, testo);
      await logAccess(db, {
        ...entry,
        outcome: 'riuscito',
        details: { archivi: out.archivi, testo, inviati: codes.length, destinatari },
      });
      return { trovati: out.pazienti.length, inviati: codes.length, destinatari };
    } catch (err) {
      await logAccess(db, {
        ...entry,
        outcome: 'fallito',
        details: {
          archivi: out.archivi,
          testo,
          inviati: codes.length,
          errore: err instanceof Error ? err.message : 'invio non riuscito',
        },
      });
      throw err;
    }
  });
}
