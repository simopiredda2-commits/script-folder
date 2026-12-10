import { Readable } from 'node:stream';
import { unseenLockCount } from '../auth/account-locks';
import {
  ACTIVE_PROBLEM_KINDS,
  ADVANCE_DIRECTIVE_ACT_DB,
  ADVANCED_DRESSING_CODE,
  BLOOD_GROUP_LOINC,
  can,
  keyOf,
  problemStatusDef,
  problemStatusFromKind,
  ROLE_LABELS,
} from '@mmg/domain';
import { maternityExemptions, painTherapyCodes, substitutionReasons } from '@mmg/rules';
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import type { RegionalPrescription, RegistryNames } from '@mmg/integrations';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { logAccess } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import {
  accessLog,
  advanceDirectiveDetail,
  allergyDetail,
  appUser,
  archive,
  clinicalEntry,
  diaryDetail,
  doctorProfile,
  exemption,
  labResultDetail,
  patient,
  problemDetail,
  studio,
  therapeuticPlan,
  therapy,
} from '../db/schema';
import { withActor, type Tx } from '../db/tx';
import { advancedCodesOf } from '../clinical/supplies';
import { buildExport } from '../export/export';
import { exportJsonBytes, exportZipBytes } from '../export/stream';
import {
  PRINTED_EXTENSIONS,
  PRINTED_FORMATS,
  PRINTED_MEDIA_TYPES,
  buildPrintedRecords,
  printedRecordsZip,
  renderPrintedRecord,
} from '../export/printed-record';
import { therapyAttachmentCounts } from '../clinical/item-attachments';
import { packsCoverages } from '../prescriptions/coverage';
import { guardPatient, loadArchiveContext, visibleArchives } from '../patients/access';
import { patientNoteBody, readPatientNote, savePatientNote } from '../patients/note';
import { caregiversOf, representativesOf } from '../patients/relatives';
import { latestAnticoagulation } from '../clinical/anticoagulation';
import { labResults, latestMeasurements, timeline } from '../patients/timeline';
import { studioDate } from '../prescriptions/rules-check';
import { archiveRegion } from '../regions/region';
import {
  ReferenceData,
  type AifaChange,
  type DrugInfo,
  type DrugShortage,
} from '../reference/lookup';
import { HttpError } from './errors';
import { unreadNotesFor } from '../service-info/release-notes';

/** I pezzi dell'esportazione come Buffer, per la risposta (D441). */
async function* buffers(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Buffer> {
  for await (const c of chunks) yield Buffer.from(c.buffer, c.byteOffset, c.byteLength);
}

const idParams = z.object({ id: z.uuid() });

/** Campi dell'anagrafica modificabili (la segreteria li gestisce). */
const registryPatch = z
  .object({
    phone: z.string().max(40).nullable(),
    email: z.email().nullable(),
    residenceStreet: z.string().max(200).nullable(),
    residenceNumber: z.string().max(20).nullable(),
    residenceTown: z.string().max(100).nullable(),
    residenceProvince: z.string().max(2).nullable(),
    domicile: z.string().max(300).nullable(),
    occupation: z.string().max(200).nullable(),
    employerEmail: z.email().nullable(),
  })
  .partial()
  .strict();

export interface PatientRouteDeps {
  /** Banche dati, per i farmaci carenti delle terapie in corso (D202); senza, nessuna carenza. */
  reference?: ReferenceData;
  now?: () => Date;
  /**
   * La ricetta SSN della regione dello studio (D300): le pagine ne prendono il nome del servizio,
   * con l'articolo e le preposizioni. Senza, le parole generiche dell'interfaccia.
   */
  prescriptionOf?: (studioId: string) => Promise<RegionalPrescription | null>;
  /**
   * Il nome dell'anagrafe regionale della regione dello studio (D302), con l'articolo e le
   * preposizioni. Senza, o se la regione non ce l'ha, le parole generiche dell'interfaccia.
   */
  registryNamesOf?: (studioId: string) => Promise<RegistryNames | null>;
}

export function registerPatientRoutes(
  app: FastifyInstance,
  db: Database,
  deps: PatientRouteDeps = {},
) {
  const now = deps.now ?? (() => new Date());
  const reference = deps.reference ?? new ReferenceData(db);

  /**
   * Le esenzioni in corso oggi, per la testata della cartella (D244): iniziate e non scadute, con
   * la descrizione del catalogo in vigore. Le altre restano nei dati amministrativi e nelle scelte
   * della ricetta, come prima.
   */
  async function currentExemptions(rows: { codice: string; dal: string; al: string | null }[]) {
    const today = studioDate(now());
    // Lo stesso codice due volte (un rinnovo che si sovrappone): resta quello che dura di più.
    const byCode = new Map<string, { codice: string; al: string | null }>();
    for (const e of rows) {
      if (e.dal > today || (e.al !== null && e.al < today)) continue;
      const seen = byCode.get(e.codice);
      if (!seen || (seen.al !== null && (e.al === null || e.al > seen.al))) byCode.set(e.codice, e);
    }
    const current = [...byCode.values()].sort((a, b) => a.codice.localeCompare(b.codice));
    const descriptions = await reference.exemptionDescriptions(
      current.map((e) => e.codice),
      today,
    );
    return current.map((e) => ({
      codice: e.codice,
      descrizione: descriptions.get(e.codice.trim()) ?? null,
      al: e.al,
    }));
  }

  app.get('/api/io', async (req) => {
    const actor = req.actor!;
    // L'archivio di cui l'utente è titolare: impostazioni ed esportazione dall'interfaccia.
    const [own] = await db
      .select({ id: archive.id, nome: archive.name })
      .from(archive)
      .where(and(eq(archive.studioId, actor.studioId), eq(archive.ownerUserId, actor.userId)));
    // Il nome utente serve al modulo del cambio della password (gestori di password).
    const [me] = await db
      .select({ username: appUser.username, pending: doctorProfile.pendingFiscalCode })
      .from(appUser)
      .leftJoin(doctorProfile, eq(doctorProfile.userId, appUser.id))
      .where(eq(appUser.id, actor.userId));
    return {
      id: actor.userId,
      nome: actor.displayName,
      nomeUtente: me?.username ?? null,
      ruoli: actor.roles.map((r) => ({ codice: r, nome: ROLE_LABELS[r] })),
      postazione: actor.workstation,
      archivio: own ?? null,
      // Password temporanea: l'interfaccia mostra solo il cambio della password (tappa 14).
      devoCambiarePassword: actor.mustChangePassword,
      // Correzione del codice fiscale dell'amministratore che aspetta il medico (D181).
      codiceFiscaleDaConfermare: !!me?.pending,
      // Blocchi del conto ancora da vedere: i propri e, per un titolare, dello studio (D188).
      blocchiDaVedere: await unseenLockCount(db, actor),
      // Dallo studio: i minuti di inattività, allo scadere dei quali la pagina si copre da sola
      // (D259), se lo studio compila la scheda di morte (D434), se propone i codici (D446) e se cerca
      // nelle fonti (D460).
      ...(await (async () => {
        const [s] = await db
          .select({
            minutes: studio.idleLockMinutes,
            death: studio.deathCertificates,
            codes: studio.codeProposals,
            sources: studio.sourceSearch,
          })
          .from(studio)
          .where(eq(studio.id, actor.studioId));
        return {
          minutiInattivita: s?.minutes ?? null,
          schedaDiMorte: s?.death ?? false,
          // I codici proposti dalle parole del medico, se lo studio li ha accesi (D446).
          propostaCodici: s?.codes ?? false,
          // «Cerca nelle fonti», se lo studio l'ha accesa (D460).
          ricercaFonti: s?.sources ?? false,
        };
      })()),
      // Il servizio delle ricette SSN della regione dello studio, con le sue parole (D300).
      servizioRicette: await (async () => {
        const r = (await deps.prescriptionOf?.(actor.studioId)) ?? null;
        if (!r) return null;
        const w = r.texts.service;
        return {
          via: r.route === 'gateway' ? ('servizio' as const) : ('modulo' as const),
          nome: w.name,
          il: w.the,
          al: w.to,
          dal: w.from,
          del: w.of,
          ricettaRossaDpcm: r.route === 'gateway' && !!r.dpcm && !!r.nreLots,
        };
      })(),
      // L'anagrafe regionale degli assistiti della regione dello studio, con le sue parole (D302).
      anagrafeRegionale: await (async () => {
        const n = (await deps.registryNamesOf?.(actor.studioId)) ?? null;
        if (!n) return null;
        return { nome: n.name, il: n.the, in: n.in, da: n.from, con: n.with, di: n.of, su: n.on };
      })(),
      // Le «Novità» non ancora lette, al primo accesso dopo un aggiornamento (D406).
      novita: await unreadNotesFor(db, actor.userId),
    };
  });

  /** Elenco e ricerca: nome, cognome, codice fiscale, anno di nascita, telefono. */
  app.get('/api/pazienti', async (req) => {
    const actor = req.actor!;
    const q = z
      .object({ q: z.string().max(100).optional() })
      .parse(req.query)
      .q?.trim();
    const archives = await visibleArchives(db, actor, 'registry.read');
    // Quanti archivi vede chi chiede: con nessuno, l'interfaccia spiega il perché (l'amministratore
    // dello studio non apre le cartelle; un sostituto vede solo con un'autorizzazione in corso).
    if (archives.length === 0) return { pazienti: [], archivi: 0 };
    const like = q ? `%${q}%` : undefined;
    const rows = await db
      .select({
        id: patient.id,
        nome: patient.firstName,
        cognome: patient.lastName,
        dataNascita: patient.birthDate,
        codiceFiscale: patient.fiscalCode,
        stato: patient.status,
      })
      .from(patient)
      .where(
        and(
          eq(patient.studioId, actor.studioId),
          inArray(patient.archiveId, archives),
          like
            ? or(
                ilike(patient.lastName, like),
                ilike(patient.firstName, like),
                ilike(sql`${patient.lastName} || ' ' || ${patient.firstName}`, like),
                ilike(patient.fiscalCode, like),
                ilike(patient.phone, like),
                ilike(sql`${patient.birthDate}::text`, like),
              )
            : undefined,
        ),
      )
      .orderBy(patient.lastName, patient.firstName)
      .limit(100);
    return { pazienti: rows, archivi: archives.length };
  });

  /** Apertura della cartella: anagrafica e, per chi può, il riepilogo clinico. */
  app.get('/api/pazienti/:id', { config: { patientScoped: true } }, async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    const { patient: p, context } = await guardPatient(
      db,
      actor,
      id,
      'registry.read',
      'apertura_cartella',
    );
    const summaryAllowed = can(actor, 'clinical.summary.read', {
      ...context,
      now: new Date(),
    }).allowed;
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: new Date() }).allowed;
    const summary = summaryAllowed
      ? {
          allergie: await db
            .select({ sostanza: allergyDetail.substance, reazione: allergyDetail.reaction })
            .from(allergyDetail)
            .innerJoin(clinicalEntry, eq(clinicalEntry.id, allergyDetail.entryId))
            .where(
              and(
                eq(clinicalEntry.patientId, id),
                eq(clinicalEntry.status, 'active'),
                reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
              ),
            ),
          // I problemi in corso: attivi, sospetti, ricorrenti, intermittenti, con lo stato (D313).
          problemiAttivi: (
            await db
              .select({
                id: problemDetail.entryId,
                descrizione: problemDetail.description,
                codice: problemDetail.icdCode,
                dal: problemDetail.onsetOn,
                stato: problemDetail.state,
              })
              .from(problemDetail)
              .innerJoin(clinicalEntry, eq(clinicalEntry.id, problemDetail.entryId))
              .where(
                and(
                  eq(clinicalEntry.patientId, id),
                  eq(clinicalEntry.status, 'active'),
                  inArray(problemDetail.state, ACTIVE_PROBLEM_KINDS),
                  reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
                ),
              )
              .orderBy(asc(problemDetail.description), asc(problemDetail.entryId))
          ).map((r) => {
            const stato = problemStatusFromKind(r.stato);
            return { ...r, stato, statoNome: problemStatusDef(stato).label };
          }),
          pianiTerapeutici: await db
            .select({ farmaco: therapeuticPlan.drugName, scadenza: therapeuticPlan.expiresOn })
            .from(therapeuticPlan)
            .where(
              and(
                eq(therapeuticPlan.patientId, id),
                eq(therapeuticPlan.status, 'active'),
                reservedAllowed ? undefined : eq(therapeuticPlan.reserved, false),
              ),
            ),
          esenzioni: await db
            .select({ codice: exemption.code, dal: exemption.validFrom, al: exemption.validTo })
            .from(exemption)
            .where(and(eq(exemption.patientId, id), isNull(exemption.annulledAt))),
          parametri: await latestMeasurements(db, id, reservedAllowed),
          // Il gruppo sanguigno (D420): l'ultimo esame con il codice LOINC 882-1, com'è scritto.
          gruppoSanguigno:
            (
              await db
                .select({ valore: labResultDetail.value, data: clinicalEntry.occurredOn })
                .from(labResultDetail)
                .innerJoin(clinicalEntry, eq(clinicalEntry.id, labResultDetail.entryId))
                .where(
                  and(
                    eq(clinicalEntry.patientId, id),
                    eq(clinicalEntry.status, 'active'),
                    eq(labResultDetail.loincCode, BLOOD_GROUP_LOINC),
                    reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
                  ),
                )
                .orderBy(desc(clinicalEntry.occurredOn), desc(clinicalEntry.createdAt))
                .limit(1)
            )[0] ?? null,
          // Le DAT (D421): vale l'ultima dichiarazione non annullata. Se è riservata e chi legge
          // non vede le voci riservate, niente: una dichiarazione più vecchia sarebbe sbagliata.
          dat: await latestAdvanceDirective(db, id, reservedAllowed),
          // L'ultimo controllo della TAO (D422), con l'INR e il prossimo controllo.
          tao: await latestAnticoagulation(db, id, reservedAllowed),
        }
      : null;
    return {
      paziente: {
        ...p,
        // Chi rappresenta il paziente oggi, per la fascia: genitori di un minore, tutore,
        // amministratore di sostegno con la rappresentanza in ambito sanitario (D316). Con i dati
        // del paziente: ogni pagina che mostra la fascia li ha già.
        rappresentanti: await representativesOf(db, id, p.birthDate, studioDate(now())),
        // Chi assiste il paziente (D421), con il telefono.
        assistenti: await caregiversOf(db, id, p.birthDate, studioDate(now())),
      },
      riepilogo: summary && {
        ...summary,
        esenzioniInCorso: await currentExemptions(summary.esenzioni),
      },
      // La cartella stampata del paziente si scarica come l'esportazione: solo il titolare (D388).
      puoEsportare: can(actor, 'data.export', { ...context, now: new Date() }).allowed,
      // Codici della terapia del dolore della regola R23 in vigore oggi: la ricetta farmaceutica
      // del SSN li offre accanto alle esenzioni del paziente (D272).
      codiciTerapiaDolore: painTherapyCodes(studioDate(now())),
      // Codici della tutela della maternità della regola R32 in vigore oggi, dal pacchetto della
      // regione dello studio: la ricetta specialistica li offre accanto alle esenzioni del
      // paziente; il codice della gravidanza vuole la settimana (D425).
      codiciMaternita: maternityCodes(
        maternityExemptions(studioDate(now()), await archiveRegion(db, p.archiveId)),
      ),
      // Codici della motivazione di non sostituibilità della regola R13 in vigore oggi, con la
      // descrizione delle linee guida del Sistema TS: la ricetta e la scheda della terapia li
      // offrono quando il farmaco è non sostituibile (D273).
      motivazioniNonSostituibilita: substitutionReasons(studioDate(now())).map((r) => ({
        codice: r.code,
        descrizione: r.label,
      })),
    };
  });

  app.get('/api/pazienti/:id/diario', { config: { patientScoped: true } }, async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.diary.read', 'lettura_diario');
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: new Date() }).allowed;
    const notes = await db
      .select({
        id: clinicalEntry.id,
        data: clinicalEntry.occurredOn,
        contatto: diaryDetail.contactType,
        testo: diaryDetail.text,
        stato: clinicalEntry.status,
      })
      .from(diaryDetail)
      .innerJoin(clinicalEntry, eq(clinicalEntry.id, diaryDetail.entryId))
      .where(
        and(
          eq(clinicalEntry.patientId, id),
          reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
        ),
      )
      .orderBy(desc(clinicalEntry.occurredOn));
    return { diario: notes };
  });

  app.get('/api/pazienti/:id/cronologia', { config: { patientScoped: true } }, async (req) => {
    const { id } = idParams.parse(req.params);
    return timeline(db, req.actor!, id, req.query);
  });

  /** La nota del paziente (D315): l'ultima versione e quelle di prima, con chi e quando. */
  app.get('/api/pazienti/:id/nota', { config: { patientScoped: true } }, async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.diary.read', 'lettura_nota');
    return {
      ...(await readPatientNote(db, id)),
      puoScrivere: can(actor, 'clinical.write', { ...context, now: new Date() }).allowed,
    };
  });

  /** Una versione nuova della nota; si ferma se qualcuno l'ha cambiata nel frattempo (D315). */
  app.put('/api/pazienti/:id/nota', { config: { patientScoped: true } }, async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    await guardPatient(db, actor, id, 'clinical.write', 'modifica_nota');
    const body = patientNoteBody.parse(req.body);
    const saved = await withActor(db, actor.userId, (tx) =>
      savePatientNote(tx, id, actor.userId, body),
    );
    return { id: saved?.id ?? null };
  });

  app.get('/api/pazienti/:id/esami', { config: { patientScoped: true } }, async (req) => {
    const { id } = idParams.parse(req.params);
    return labResults(db, req.actor!, id);
  });

  app.get('/api/pazienti/:id/terapie', { config: { patientScoped: true } }, async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    const { patient: owner, context } = await guardPatient(
      db,
      actor,
      id,
      'therapy.read',
      'lettura_terapie',
    );
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: new Date() }).allowed;
    const rows = await db
      .select()
      .from(therapy)
      .where(
        and(eq(therapy.patientId, id), reservedAllowed ? undefined : eq(therapy.reserved, false)),
      )
      .orderBy(therapy.drugName);
    // Avviso di carenza sui farmaci in terapia (requisiti, «Banche dati»; D202): per le terapie
    // non concluse con l'AIC, dall'elenco AIFA in vigore oggi.
    const shortages = deps.reference
      ? await deps.reference.shortages(
          rows.filter((r) => r.status !== 'ended' && r.drugAic).map((r) => r.drugAic!),
          studioDate(now()),
        )
      : new Map<string, DrugShortage>();
    // Scheda tecnica e foglio illustrativo sul sito dell'AIFA (D391), per le stesse terapie.
    const documents = deps.reference
      ? await deps.reference.documents(
          rows.filter((r) => r.status !== 'ended' && r.drugAic).map((r) => r.drugAic!),
          studioDate(now()),
        )
      : new Map<string, DrugInfo['documents']>();
    // Le altre variazioni AIFA (A7, D205), per le stesse terapie.
    const changes = deps.reference
      ? await deps.reference.aifaChanges(
          rows
            .filter((r) => r.status !== 'ended' && r.drugAic)
            .map((r) => ({
              id: r.id,
              drugAic: r.drugAic,
              drugClass: r.drugClass,
              aifaNote: r.aifaNote,
              activeIngredient: r.activeIngredient,
              atc: r.atc,
              hasPlan: r.therapeuticPlanId !== null,
            })),
          studioDate(now()),
        )
      : new Map<string, AifaChange[]>();
    // Fin quando bastano le confezioni prescritte, con il conto del contatore R11 (D376).
    const coverage = await packsCoverages(db, reference, id, owner.archiveId, rows, now());
    const attachments = await therapyAttachmentCounts(db, id, reservedAllowed);
    // Le note del medico sulla terapia: a chi legge il diario clinico (D376, D389).
    const notesAllowed = can(actor, 'clinical.diary.read', {
      ...context,
      now: new Date(),
    }).allowed;
    return {
      terapie: rows.map(({ doctorNotes, ...r }) => ({
        ...r,
        doctorNotes: notesAllowed ? doctorNotes : null,
        shortage: (r.status !== 'ended' && r.drugAic && shortages.get(r.drugAic)) || null,
        documenti: (r.status !== 'ended' && r.drugAic && documents.get(r.drugAic)) || null,
        aifaChanges: changes.get(r.id) ?? [],
        confezioni: coverage.get(r.id) ?? null,
        allegati: attachments.get(r.id) ?? 0,
      })),
      puoLeggereNote: notesAllowed,
    };
  });

  app.patch('/api/pazienti/:id/anagrafica', { config: { patientScoped: true } }, async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    await guardPatient(db, actor, id, 'registry.write', 'modifica_anagrafica');
    const patch = registryPatch.parse(req.body);
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'Nessun campo da modificare');
    const [updated] = await withActor(db, actor.userId, (tx) =>
      tx
        .update(patient)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(patient.id, id))
        .returning(),
    );
    return { paziente: updated };
  });

  /** Quante righe del registro si mostrano alla volta: le più recenti (audit D259). */
  const ACCESS_LOG_ROWS = 300;

  app.get('/api/pazienti/:id/registro', { config: { patientScoped: true } }, async (req) => {
    const actor = req.actor!;
    const { id } = idParams.parse(req.params);
    await guardPatient(db, actor, id, 'access_log.read', 'lettura_registro');
    const rows = await db
      .select({
        quando: accessLog.at,
        utente: accessLog.userId,
        // Il nome di chi ha fatto l'accesso e il motivo scritto con l'accesso (audit D259).
        nome: appUser.displayName,
        azione: accessLog.action,
        esito: accessLog.outcome,
        postazione: accessLog.workstation,
        motivo: sql<string | null>`${accessLog.details}->>'motivo'`,
      })
      .from(accessLog)
      .leftJoin(appUser, eq(appUser.id, accessLog.userId))
      .where(eq(accessLog.patientId, id))
      .orderBy(desc(accessLog.seq))
      .limit(ACCESS_LOG_ROWS + 1);
    return { registro: rows.slice(0, ACCESS_LOG_ROWS), altri: rows.length > ACCESS_LOG_ROWS };
  });

  /**
   * Registro degli accessi alle cartelle di un archivio (audit D259): lo legge il titolare, come
   * quello del singolo paziente (ruoli-permessi.md). Le righe più recenti, con il paziente; anche
   * questa lettura resta nel registro.
   */
  app.get('/api/archivi/:id/registro', async (req) => {
    const actor = req.actor!;
    const { id } = archiveParams.parse(req.params);
    const ctx = await loadArchiveContext(db, id);
    const decision = can(actor, 'access_log.read', { ...ctx, now: new Date() });
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'lettura_registro_archivio',
      outcome: decision.allowed ? 'consentito' : 'negato',
      workstation: actor.workstation,
      details: { archivio: id, motivo: decision.reason },
    });
    if (!decision.allowed) throw new HttpError(403, decision.reason);
    const rows = await db
      .select({
        quando: accessLog.at,
        nome: appUser.displayName,
        pazienteId: patient.id,
        paziente: sql<string>`${patient.lastName} || ' ' || ${patient.firstName}`,
        azione: accessLog.action,
        esito: accessLog.outcome,
        postazione: accessLog.workstation,
        motivo: sql<string | null>`${accessLog.details}->>'motivo'`,
      })
      .from(accessLog)
      .innerJoin(patient, eq(patient.id, accessLog.patientId))
      .leftJoin(appUser, eq(appUser.id, accessLog.userId))
      .where(and(eq(patient.archiveId, id), eq(patient.studioId, actor.studioId)))
      .orderBy(desc(accessLog.seq))
      .limit(ACCESS_LOG_ROWS + 1);
    return { registro: rows.slice(0, ACCESS_LOG_ROWS), altri: rows.length > ACCESS_LOG_ROWS };
  });

  const archiveParams = z.object({ id: z.uuid() });
  const settingsBody = z
    .object({
      segreteriaLeggeDiario: z.boolean(),
      segreteriaLeggeRiepilogo: z.boolean(),
      /**
       * Le voci del gruppo 04.49 dell'allegato 2 che il titolare considera medicazioni avanzate,
       * con la regola dello specialista (D237). L'elenco intero: sostituisce quello di prima.
       */
      medicazioniAvanzate: z
        .array(
          z
            .string()
            .trim()
            .regex(
              ADVANCED_DRESSING_CODE,
              'Solo voci del gruppo 04.49 dell’allegato 2 del DPCM LEA',
            ),
        )
        .max(50),
    })
    .partial()
    .strict();

  /**
   * Che cosa vede la segreteria di questo archivio (D30) e quali voci sono medicazioni avanzate
   * (D238): lo decide il titolare. Nel registro la consultazione e la modifica restano distinte, la
   * modifica con i nomi dei campi (mai i valori) e con l'esito vero: «fallito» se la richiesta non
   * va bene, «consentito» scritto insieme alla modifica (D239).
   */
  const logArchiveSettings = (
    on: Database | Tx,
    actor: Actor,
    archiveId: string,
    fase: 'lettura' | 'modifica',
    outcome: 'consentito' | 'negato' | 'fallito',
    motivo: string,
    campi: string[] = [],
  ) =>
    logAccess(on, {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'impostazioni_archivio',
      outcome,
      workstation: actor.workstation,
      details: { archivio: archiveId, fase, ...(campi.length ? { campi } : {}), motivo },
    });
  const guardArchiveSettings = async (
    actor: Actor,
    archiveId: string,
    fase: 'lettura' | 'modifica',
    campi: string[] = [],
  ) => {
    const ctx = await loadArchiveContext(db, archiveId);
    const decision = can(actor, 'archive.settings', { ...ctx, now: new Date() });
    // La modifica consentita si registra dopo, con il suo esito.
    if (!decision.allowed || fase === 'lettura')
      await logArchiveSettings(
        db,
        actor,
        archiveId,
        fase,
        decision.allowed ? 'consentito' : 'negato',
        decision.reason,
        campi,
      );
    if (!decision.allowed) throw new HttpError(403, decision.reason);
    return { ctx, reason: decision.reason };
  };

  app.get('/api/archivi/:id/impostazioni', async (req) => {
    const { id } = archiveParams.parse(req.params);
    const { ctx } = await guardArchiveSettings(req.actor!, id, 'lettura');
    return {
      segreteriaLeggeDiario: ctx.settings.secretaryCanReadDiary,
      segreteriaLeggeRiepilogo: ctx.settings.secretaryCanReadSummary,
      medicazioniAvanzate: await advancedCodesOf(db, id),
    };
  });

  app.patch('/api/archivi/:id/impostazioni', async (req) => {
    const actor = req.actor!;
    const { id } = archiveParams.parse(req.params);
    const parsed = settingsBody.safeParse(req.body);
    const campi = parsed.success ? Object.keys(parsed.data) : [];
    const { reason } = await guardArchiveSettings(actor, id, 'modifica', campi);
    // Una richiesta che non va bene non cambia niente, e il registro lo dice (D239).
    const refuse = async (motivo: string, error: Error): Promise<never> => {
      await logArchiveSettings(db, actor, id, 'modifica', 'fallito', motivo, campi);
      throw error;
    };
    if (!parsed.success) return refuse('Richiesta non valida', parsed.error);
    const body = parsed.data;
    if (campi.length === 0)
      return refuse(
        'Nessuna impostazione da cambiare',
        new HttpError(400, 'Nessuna impostazione da cambiare'),
      );
    const advanced = body.medicazioniAvanzate && [...new Set(body.medicazioniAvanzate)].sort();
    // Le voci che si possono aggiungere sono quelle del nomenclatore in uso (D237).
    const known = advanced?.length
      ? new Set(
          (await new ReferenceData(db).supplyCatalog(studioDate(now())))
            .filter((i) => i.entryType === 'presidio' && i.annex === '2')
            .map((i) => i.code),
        )
      : new Set<string>();
    const outcome = await withActor(db, actor.userId, async (tx) => {
      const [locked] = await tx
        .select({ codes: archive.advancedDressingCodes })
        .from(archive)
        .where(eq(archive.id, id))
        .for('update');
      // Solo le voci aggiunte: una voce già scelta che una versione nuova del nomenclatore non ha
      // più resta nell'elenco, e il titolare la può togliere (D239).
      const unknown = (advanced ?? []).filter(
        (c) => !(locked?.codes ?? []).includes(c) && !known.has(c),
      );
      if (unknown.length) return { ok: false as const, unknown };
      const [row] = await tx
        .update(archive)
        .set({
          ...(body.segreteriaLeggeDiario !== undefined
            ? { secretaryCanReadDiary: body.segreteriaLeggeDiario }
            : {}),
          ...(body.segreteriaLeggeRiepilogo !== undefined
            ? { secretaryCanReadSummary: body.segreteriaLeggeRiepilogo }
            : {}),
          ...(advanced !== undefined ? { advancedDressingCodes: advanced } : {}),
        })
        .where(eq(archive.id, id))
        .returning();
      await logArchiveSettings(tx, actor, id, 'modifica', 'consentito', reason, campi);
      return { ok: true as const, row: row! };
    });
    if (!outcome.ok)
      return refuse(
        'Voci che il nomenclatore in uso non ha',
        new HttpError(
          400,
          `Non sono voci del nomenclatore dell’allegato 2 in uso: ${outcome.unknown.join(', ')}`,
        ),
      );
    return {
      segreteriaLeggeDiario: outcome.row.secretaryCanReadDiary,
      segreteriaLeggeRiepilogo: outcome.row.secretaryCanReadSummary,
      medicazioniAvanzate: outcome.row.advancedDressingCodes,
    };
  });

  /** Esportazione completa dell'archivio del medico titolare. */
  app.get('/api/esportazione', async (req, reply) => {
    const actor = req.actor!;
    // Con i file degli allegati, per difetto, o solo l'elenco con le impronte (D380).
    const { formato: format, allegati: files } = z
      .object({
        formato: z.enum(['json', 'csv']).default('json'),
        allegati: z.enum(['con-file', 'senza-file']).default('con-file'),
      })
      .parse(req.query);
    const own = await db
      .select({ id: archive.id })
      .from(archive)
      .where(and(eq(archive.studioId, actor.studioId), eq(archive.ownerUserId, actor.userId)));
    const target = own[0];
    const decision = target
      ? can(actor, 'data.export', { ...(await loadArchiveContext(db, target.id)), now: new Date() })
      : { allowed: false, reason: 'Nessun archivio di cui sei titolare' };
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'esportazione',
      outcome: decision.allowed ? 'consentito' : 'negato',
      workstation: actor.workstation,
      details: {
        archivio: target?.id ?? null,
        formato: format,
        allegati: files,
        motivo: decision.reason,
      },
    });
    if (!target || !decision.allowed) throw new HttpError(403, decision.reason);
    // Senza il contenuto dei file: si legge un file per volta mentre si scrive (D441).
    const doc = await buildExport(db, target.id, new Date(), {
      attachmentFiles: files === 'con-file',
      contents: false,
    });
    const day = doc.generato_il.slice(0, 10);
    if (format === 'csv') {
      reply.header('content-type', 'application/zip');
      const name = `esportazione-${day}${files === 'senza-file' ? '-senza-file' : ''}-csv.zip`;
      reply.header('content-disposition', `attachment; filename="${name}"`);
      return reply.send(Readable.from(buffers(exportZipBytes(db, doc))));
    }
    const name = `esportazione-${day}${files === 'senza-file' ? '-senza-file' : ''}.json`;
    reply.header('content-type', 'application/json; charset=utf-8');
    reply.header('content-disposition', `attachment; filename="${name}"`);
    return reply.send(Readable.from(buffers(exportJsonBytes(db, doc))));
  });

  /**
   * La cartella del paziente stampata, in HTML, testo, Word o PDF (D388): solo il titolare, come
   * l'esportazione, e l'apertura resta nel registro. La rilegge l'importazione delle cartelle
   * stampate (D379, D386).
   */
  app.get(
    '/api/pazienti/:id/cartella-stampata',
    { config: { patientScoped: true } },
    async (req, reply) => {
      const actor = req.actor!;
      const { id } = idParams.parse(req.params);
      // Prima il controllo, che scrive il registro anche per una richiesta sbagliata.
      const { patient: p } = await guardPatient(db, actor, id, 'data.export', 'esportazione');
      const { formato: format } = z.object({ formato: z.enum(PRINTED_FORMATS) }).parse(req.query);
      const [record] = await buildPrintedRecords(db, p.archiveId, new Date(), [p.id]);
      reply.header('content-type', PRINTED_MEDIA_TYPES[format]);
      reply.header(
        'content-disposition',
        `attachment; filename="${record!.fileName}.${PRINTED_EXTENSIONS[format]}"`,
      );
      return reply.send(Buffer.from(await renderPrintedRecord(record!, format)));
    },
  );

  /** Le cartelle stampate di tutto l'archivio del titolare, una per paziente, in uno ZIP (D388). */
  app.get('/api/esportazione/cartelle', async (req, reply) => {
    const actor = req.actor!;
    const { formato: format } = z.object({ formato: z.enum(PRINTED_FORMATS) }).parse(req.query);
    const own = await db
      .select({ id: archive.id })
      .from(archive)
      .where(and(eq(archive.studioId, actor.studioId), eq(archive.ownerUserId, actor.userId)));
    const target = own[0];
    const decision = target
      ? can(actor, 'data.export', { ...(await loadArchiveContext(db, target.id)), now: new Date() })
      : { allowed: false, reason: 'Nessun archivio di cui sei titolare' };
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'esportazione',
      outcome: decision.allowed ? 'consentito' : 'negato',
      workstation: actor.workstation,
      details: {
        archivio: target?.id ?? null,
        formato: `cartelle-${format}`,
        motivo: decision.reason,
      },
    });
    if (!target || !decision.allowed) throw new HttpError(403, decision.reason);
    const now = new Date();
    const records = await buildPrintedRecords(db, target.id, now);
    reply.header('content-type', 'application/zip');
    reply.header(
      'content-disposition',
      `attachment; filename="cartelle-${studioDate(now)}-${format}.zip"`,
    );
    return reply.send(Buffer.from(await printedRecordsZip(records, format)));
  });
}

/** L'ultima dichiarazione di DAT non annullata del paziente (D421), per la fascia della cartella. */
async function latestAdvanceDirective(db: Database, patientId: string, reservedAllowed: boolean) {
  const [r] = await db
    .select({
      data: clinicalEntry.occurredOn,
      riservata: clinicalEntry.reserved,
      atto: advanceDirectiveDetail.act,
      reperibili: advanceDirectiveDetail.whereKept,
      fiduciarioCognome: advanceDirectiveDetail.fiduciaryLastName,
      fiduciarioNome: advanceDirectiveDetail.fiduciaryFirstName,
      fiduciarioTelefono: advanceDirectiveDetail.fiduciaryPhone,
    })
    .from(advanceDirectiveDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, advanceDirectiveDetail.entryId))
    .where(and(eq(clinicalEntry.patientId, patientId), eq(clinicalEntry.status, 'active')))
    .orderBy(desc(clinicalEntry.occurredOn), desc(clinicalEntry.createdAt))
    .limit(1);
  if (!r || (r.riservata && !reservedAllowed)) return null;
  return {
    data: r.data,
    atto: keyOf(ADVANCE_DIRECTIVE_ACT_DB, r.atto) ?? null,
    reperibili: r.reperibili,
    fiduciarioCognome: r.fiduciarioCognome,
    fiduciarioNome: r.fiduciarioNome,
    fiduciarioTelefono: r.fiduciarioTelefono,
  };
}

/**
 * I codici della tutela della maternità per la ricetta specialistica (R32, D425): il codice e la
 * descrizione; per il codice della gravidanza `settimana` vero, perché va scritta la settimana.
 */
function maternityCodes(
  e: ReturnType<typeof maternityExemptions>,
): { codice: string; descrizione: string; settimana: boolean }[] {
  return [
    ...e.preconception.map((i) => ({ codice: i.code, descrizione: i.label, settimana: false })),
    ...e.pregnancyWeek.map((i) => ({ codice: i.code, descrizione: i.label, settimana: true })),
    ...e.risk.map((i) => ({ codice: i.code, descrizione: i.label, settimana: false })),
    ...e.partner.map((i) => ({ codice: i.code, descrizione: i.label, settimana: false })),
  ];
}
