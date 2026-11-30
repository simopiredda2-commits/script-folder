import { can, fiscalCodeFacts } from '@mmg/domain';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Actor } from '../auth/service';
import { logAccess, logAccessForPatients, type AccessAction } from '../audit/access-log';
import type { Database } from '../db/client';
import { registryDoctorChange, registryNewPatient } from '../db/schema';
import { withActor } from '../db/tx';
import { guardPatient, loadArchiveContext, visibleArchives } from '../patients/access';
import { createPatientIn, settleNewPatientError, updateAdmin } from '../patients/admin';
import { studioDate } from '../prescriptions/rules-check';
import type { ReferenceData } from '../reference/lookup';
import { adminBodyFor, REGISTRY_FIELD_KEYS } from '../regional-registry/demographics';
import { newPatientBody } from '../regional-registry/new-patients';
import type { RegistryService } from '../regional-registry/service';
import { HttpError } from './errors';

const idParams = z.object({ id: z.uuid() });
/** Il cambio di medico come l'ha visto chi decide (D200): se l'anagrafe nel frattempo cambia, si ricarica. */
const seenBody = z
  .object({ medico: z.uuid(), sceltaDal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
  .strict();
const changesQuery = z.object({ giorni: z.coerce.number().int().min(1).max(90).default(7) });
/** Per ogni differenza: il valore dell'anagrafe che si è visto, e se usarlo o no. */
const choicesBody = z
  .object({
    scelte: z
      .array(
        z
          .object({
            campo: z.enum(REGISTRY_FIELD_KEYS),
            inAnagrafe: z.string().trim().min(1).max(300),
            usa: z.boolean(),
          })
          .strict(),
      )
      .min(1)
      .max(REGISTRY_FIELD_KEYS.length),
  })
  .strict();

/** La prima lettera maiuscola, per le frasi che cominciano con il nome dell'anagrafe. */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * L'anagrafe regionale degli assistiti della regione dello studio (D197, D302): stato del
 * collegamento e variazioni di un paziente, controllo subito («Aggiorna»), variazioni recenti dello
 * studio, nuovi assistiti e cambi di medico. Il nome dell'anagrafe e le sue parole li dà il pacchetto
 * della regione. Ogni rotta su un paziente passa dalla guardia dell'archivio e lascia la sua riga nel
 * registro.
 */
export function registerRegistryRoutes(
  app: FastifyInstance,
  deps: { db: Database; registry: RegistryService; now: () => Date; reference?: ReferenceData },
): void {
  const { db, registry, now, reference } = deps;
  const scoped = { config: { patientScoped: true } };

  /** Un nuovo assistito dello studio di chi chiede (D199); 404 se non c'è. */
  async function candidate(actor: Actor, id: string) {
    const [c] = await db
      .select()
      .from(registryNewPatient)
      .where(and(eq(registryNewPatient.id, id), eq(registryNewPatient.studioId, actor.studioId)));
    if (!c) throw new HttpError(404, 'Nuovo assistito non trovato');
    return c;
  }

  /** Prima il permesso: scrivere l'anagrafica nell'archivio del medico scelto. Un no si registra. */
  async function guardCandidate(
    actor: Actor,
    c: typeof registryNewPatient.$inferSelect,
    action: AccessAction,
  ) {
    const decision = can(actor, 'registry.write', {
      ...(await loadArchiveContext(db, c.archiveId)),
      now: now(),
    });
    if (decision.allowed) return;
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action,
      outcome: 'negato',
      workstation: actor.workstation,
      details: { permesso: 'registry.write', nuovoAssistito: c.id, motivo: decision.reason },
    });
    throw new HttpError(403, decision.reason);
  }

  /**
   * Nuovi assistiti segnalati dall'anagrafe (D199): chi ha scelto un medico dello studio e non è
   * ancora nel suo archivio, negli archivi dove chi legge può registrare pazienti. La lettura si
   * registra.
   */
  app.get('/api/anagrafe/nuovi', async (req) => {
    const actor = req.actor!;
    const archives = await visibleArchives(db, actor, 'registry.write');
    const rows = await registry.newPatientsFor(actor.studioId, archives);
    if (rows.length)
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'lettura_nuovi_assistiti_anagrafe_regionale',
        outcome: 'consentito',
        workstation: actor.workstation,
        details: { nuoviAssistiti: rows.map((r) => r.c.id) },
      });
    return {
      disponibile: await registry.available(actor.studioId),
      nuovi: rows.map(({ c, doctor }) => ({
        id: c.id,
        cognome: c.lastName,
        nome: c.firstName,
        nascita: c.birthDate,
        codiceFiscale: c.fiscalCode,
        medico: doctor,
        sceltaDal: c.chosenOn,
        scadenza: c.expiresOn,
        segnalatoIl: c.notifiedAt.toISOString(),
      })),
    };
  });

  /**
   * «Registra» (D199): il paziente entra nell'archivio del medico con i dati dell'anagrafe e i
   * controlli di «Nuovo paziente», poi si collega all'anagrafe, che porta esenzioni e scelte. Un assistito alla
   * volta, insieme alle notifiche: due clic non registrano due volte. Chi arriva mentre un altro
   * registra non aspetta il blocco (terrebbe occupata una connessione al database): lo si dice.
   *
   * Una transazione sola (D226): il paziente e l'assistito «registrato» entrano insieme o per niente.
   * Il comune di nascita si legge prima, dalla banca dati; dentro, tutto passa da `tx`. I rifiuti
   * entrano nel registro dopo il ritorno indietro.
   */
  app.post('/api/anagrafe/nuovi/:id/registra', async (req, reply) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    const first = await candidate(actor, id);
    const names = await registry.namesOf(actor.studioId);
    await guardCandidate(actor, first, 'nuovo_paziente');
    const at = now();
    const facts = fiscalCodeFacts(first.fiscalCode);
    const place = facts ? await reference?.municipality(facts.placeCode, studioDate(at)) : null;
    let created: { id: string; avvisi: string[] };
    try {
      created = await withActor(db, actor.userId, async (tx) => {
        const lock = await tx.execute<{ preso: boolean }>(
          sql`select pg_try_advisory_xact_lock(hashtextextended(${`anagrafe-nuovo:${first.registryId}`}, 0)) as preso`,
        );
        if (!lock.rows[0]?.preso)
          throw new HttpError(409, 'Registrazione già in corso: ricarica la pagina tra poco');
        // Bloccato fino alla fine: «Non registrare» aspetta e poi trova l'assistito registrato,
        // invece di uscire dall'elenco mentre il paziente entra (D232).
        const [c] = await tx
          .select()
          .from(registryNewPatient)
          .where(eq(registryNewPatient.id, id))
          .for('update');
        if (c!.status !== 'da_registrare')
          throw new HttpError(
            409,
            c!.status === 'registrato'
              ? 'Già registrato'
              : 'Non è più fra i nuovi assistiti: ricarica la pagina',
            c!.patientId ? { paziente: { id: c!.patientId } } : undefined,
          );
        // Il comune di nascita viene dal codice fiscale letto prima: se l'anagrafe l'ha cambiato, si
        // ricarica.
        if (c!.fiscalCode !== first.fiscalCode)
          throw new HttpError(
            409,
            `${cap(names.the)} ha cambiato il codice fiscale: ricarica la pagina`,
          );
        const p = await createPatientIn(tx, actor, newPatientBody(c!, place?.name ?? null), at, {
          details: { fonte: names.name, nuovoAssistito: c!.id },
          choiceFromRegistry: true,
        });
        const done = await tx
          .update(registryNewPatient)
          .set({ status: 'registrato', patientId: p.id, decidedBy: actor.userId, decidedAt: at })
          .where(and(eq(registryNewPatient.id, id), eq(registryNewPatient.status, 'da_registrare')))
          .returning({ id: registryNewPatient.id });
        if (!done.length)
          throw new HttpError(409, 'Non è più fra i nuovi assistiti: ricarica la pagina');
        return p;
      });
    } catch (thrown) {
      const err = await settleNewPatientError(db, thrown);
      // Il codice fiscale c'è già nello studio: l'assistito esce dall'elenco, e lo si dice.
      const details = err instanceof HttpError ? (err.details as { paziente?: unknown }) : null;
      if (err instanceof HttpError && err.statusCode === 409 && details && 'paziente' in details)
        await withActor(db, actor.userId, (tx) =>
          tx
            .update(registryNewPatient)
            .set({ status: 'superato' })
            .where(
              and(eq(registryNewPatient.id, id), eq(registryNewPatient.status, 'da_registrare')),
            ),
        );
      throw err;
    }
    const sync = await registry.syncPatient(created.id, 'manuale', actor.userId);
    void reply.code(201);
    return {
      id: created.id,
      avvisi: created.avvisi,
      anagrafe: { esito: sync.outcome, messaggio: sync.message, variazioni: sync.changes },
    };
  });

  /**
   * «Non registrare» (D199): esce dall'elenco e non si ripropone finché l'anagrafe non manda una
   * scelta nuova.
   */
  app.post('/api/anagrafe/nuovi/:id/non-registrare', async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    const c = await candidate(actor, id);
    await guardCandidate(actor, c, 'nuovo_assistito_non_registrato');
    const at = now();
    // La riga dell'assistito è bloccata da un «Registra» in corso: si aspetta, e poi si vede com'è.
    // La scelta e la sua riga del registro entrano insieme (D232). Vale solo per l'archivio e il
    // medico su cui si è controllato il permesso: se intanto l'anagrafe ha cambiato la scelta, non passa
    // (D239).
    await withActor(db, actor.userId, async (tx) => {
      const done = await tx
        .update(registryNewPatient)
        .set({ status: 'non_registrato', decidedBy: actor.userId, decidedAt: at })
        .where(
          and(
            eq(registryNewPatient.id, id),
            eq(registryNewPatient.status, 'da_registrare'),
            eq(registryNewPatient.archiveId, c.archiveId),
            eq(registryNewPatient.doctorUserId, c.doctorUserId),
          ),
        )
        .returning({ id: registryNewPatient.id });
      if (done.length === 0)
        throw new HttpError(
          409,
          'Non è più fra i nuovi assistiti di questo medico: ricarica la pagina',
        );
      await logAccess(tx, {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'nuovo_assistito_non_registrato',
        outcome: 'riuscito',
        workstation: actor.workstation,
        details: { nuovoAssistito: id, archivio: c.archiveId },
      });
    });
    return { id, stato: 'non_registrato' };
  });

  /** Un cambio di medico dello studio di chi chiede (D200); 404 se non c'è. */
  async function doctorChange(actor: Actor, id: string) {
    const [c] = await db
      .select()
      .from(registryDoctorChange)
      .where(
        and(eq(registryDoctorChange.id, id), eq(registryDoctorChange.studioId, actor.studioId)),
      );
    if (!c) throw new HttpError(404, 'Cambio di medico non trovato');
    return c;
  }

  /** Decide solo il titolare dell'archivio dove il paziente sta (archive.transfer). Un no si registra. */
  async function guardDoctorChange(
    actor: Actor,
    c: typeof registryDoctorChange.$inferSelect,
    action: AccessAction,
  ) {
    const decision = can(actor, 'archive.transfer', {
      ...(await loadArchiveContext(db, c.fromArchiveId)),
      now: now(),
    });
    if (decision.allowed) return;
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: c.patientId,
      action,
      outcome: 'negato',
      workstation: actor.workstation,
      details: { permesso: 'archive.transfer', cambio: c.id, motivo: decision.reason },
    });
    throw new HttpError(403, decision.reason);
  }

  /**
   * Cambi di medico dentro lo studio (D200): per il titolare dell'archivio dove il paziente sta,
   * quelli da decidere; per il medico scelto, chi l'ha scelto e chi decide, senza il collegamento
   * alla cartella (non è nel suo archivio). Le letture restano nel registro, paziente per paziente.
   */
  app.get('/api/anagrafe/cambi-medico', async (req) => {
    const actor = req.actor!;
    const own = new Set(await visibleArchives(db, actor, 'archive.transfer'));
    const rows = await registry.pendingDoctorChanges(actor.studioId);
    const toDecide = rows.filter((r) => own.has(r.c.fromArchiveId));
    const incoming = rows.filter(
      (r) => !own.has(r.c.fromArchiveId) && r.c.toDoctorUserId === actor.userId,
    );
    await logAccessForPatients(
      db,
      [...new Set([...toDecide, ...incoming].map((r) => r.c.patientId))],
      {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'lettura_cambi_medico',
        outcome: 'consentito',
        workstation: actor.workstation,
      },
    );
    return {
      disponibile: await registry.available(actor.studioId),
      daDecidere: toDecide.map((r) => ({
        id: r.c.id,
        paziente: { id: r.c.patientId, cognome: r.lastName, nome: r.firstName },
        medico: r.toName,
        medicoId: r.c.toDoctorUserId,
        sceltaDal: r.c.chosenOn,
      })),
      inArrivo: incoming.map((r) => ({
        id: r.c.id,
        paziente: { cognome: r.lastName, nome: r.firstName },
        daMedico: r.fromName,
        sceltaDal: r.c.chosenOn,
      })),
    };
  });

  /** «Sposta» (D200): il paziente passa nell'archivio del medico scelto nell'anagrafe. */
  app.post('/api/anagrafe/cambi-medico/:id/sposta', async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    const c = await doctorChange(actor, id);
    // Prima la guardia: anche una richiesta sbagliata lascia la sua riga nel registro.
    await guardDoctorChange(actor, c, 'spostamento_archivio');
    const seen = seenBody.parse(req.body);
    const r = await registry.moveToChosenDoctor(id, actor, {
      doctorUserId: seen.medico,
      chosenOn: seen.sceltaDal,
    });
    return {
      id,
      stato: 'spostato',
      paziente: { id: r.patientId, archivio: r.archiveId },
      statoPaziente: r.status,
    };
  });

  /** «Non spostare» (D200): resta nell'archivio, e non si ripropone senza una scelta nuova. */
  app.post('/api/anagrafe/cambi-medico/:id/non-spostare', async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    const c = await doctorChange(actor, id);
    await guardDoctorChange(actor, c, 'cambio_medico_non_spostato');
    const seen = seenBody.parse(req.body);
    await registry.keepInArchive(id, actor, {
      doctorUserId: seen.medico,
      chosenOn: seen.sceltaDal,
    });
    return { id, stato: 'non_spostato' };
  });

  app.get('/api/pazienti/:id/anagrafe', scoped, async (req) => {
    const { id } = idParams.parse(req.params);
    await guardPatient(db, req.actor!, id, 'registry.read', 'lettura_dati_amministrativi');
    return registry.patientState(id);
  });

  app.post('/api/pazienti/:id/anagrafe', scoped, async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    await guardPatient(db, actor, id, 'registry.write', 'aggiornamento_anagrafe_regionale');
    const off = (await registry.forStudio(actor.studioId)).off;
    if (off) throw new HttpError(409, off);
    const r = await registry.syncPatient(id, 'manuale', actor.userId);
    return {
      esito: r.outcome,
      messaggio: r.message,
      variazioni: r.changes,
      stato: await registry.patientState(id),
    };
  });

  /**
   * Anagrafica dall'anagrafe (D198): medico o segreteria usano il valore dell'anagrafe (con i
   * controlli del pannello amministrativo) o scelgono di non usarlo. Si risponde solo alle
   * differenze di adesso, con il valore che si è visto: se l'anagrafe nel frattempo ha cambiato, si
   * ricarica.
   */
  app.post('/api/pazienti/:id/anagrafe/differenze', scoped, async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    // Prima la guardia: anche una richiesta sbagliata lascia la sua riga nel registro.
    const { patient, context } = await guardPatient(
      db,
      actor,
      id,
      'registry.write',
      'modifica_dati_amministrativi',
    );
    const { scelte } = choicesBody.parse(req.body);
    const names = await registry.namesOf(actor.studioId);
    const current = await registry.differences(id);
    const chosen = scelte.map((s) => {
      const d = current.find((c) => c.campo === s.campo);
      if (!d || d.inAnagrafe !== s.inAnagrafe)
        throw new HttpError(
          409,
          `I dati ${names.of} sono cambiati, o la differenza non c’è più: ricarica il pannello`,
        );
      return { ...d, usa: s.usa };
    });
    const used = chosen.filter((c) => c.usa);
    const notUsed = chosen.filter((c) => !c.usa);
    const r = used.length
      ? await updateAdmin(db, actor, patient, context, adminBodyFor(used), now(), {
          fonte: names.name,
        })
      : { campi: [] };
    if (notUsed.length) {
      await registry.dismiss(id, notUsed);
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: id,
        action: 'aggiornamento_anagrafe_regionale',
        outcome: 'riuscito',
        workstation: actor.workstation,
        details: { nonUsati: notUsed.map((c) => c.campo) },
      });
    }
    return {
      campi: r.campi,
      nonUsati: notUsed.map((c) => c.campo),
      stato: await registry.patientState(id),
    };
  });

  /**
   * Variazioni arrivate dall'anagrafe negli ultimi giorni e anagrafiche da confermare (il decesso
   * per primo), dei pazienti che l'utente può vedere.
   */
  app.get('/api/anagrafe/variazioni', async (req) => {
    const actor = req.actor!;
    const { giorni } = changesQuery.parse(req.query);
    const archives = await visibleArchives(db, actor, 'registry.read');
    const rows = await registry.recentChanges(actor.studioId, archives, giorni);
    const pending = await registry.pendingForArchives(actor.studioId, archives);
    const shown = [...rows.map((r) => r.pazienteId), ...pending.map((r) => r.pazienteId)];
    await logAccessForPatients(db, [...new Set(shown)], {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'lettura_variazioni_anagrafe_regionale',
      outcome: 'consentito',
      workstation: actor.workstation,
      details: { giorni },
    });
    return {
      disponibile: await registry.available(actor.studioId),
      giorni,
      variazioni: rows.map((r) => ({
        quando: r.quando.toISOString(),
        tipo: r.tipo,
        variazione: r.variazione,
        descrizione: r.descrizione,
        paziente: { id: r.pazienteId, cognome: r.cognome, nome: r.nome },
      })),
      daConfermare: pending.map((r) => ({
        paziente: { id: r.pazienteId, cognome: r.cognome, nome: r.nome },
        campi: r.campi,
        decesso: r.decesso,
      })),
    };
  });
}
