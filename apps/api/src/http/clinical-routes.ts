import {
  ICD10IM_FROM,
  ALLERGY_AGENT_LABELS,
  ALLERGY_AGENTS,
  ALLERGY_CRITICALITIES,
  ALLERGY_KINDS,
  ANAMNESIS_LABELS,
  ANAMNESIS_SECTIONS,
  CONSENT_KINDS,
  CONTACT_LABELS,
  CONTACT_TYPES,
  ENTRY_TYPE_LABELS,
  ENTRY_TYPES,
  LAB_RESULTS_MAX,
  LIFESTYLE_FACTORS,
  MEASURES,
  MOTOR_CAPACITIES,
  PROBLEM_CATEGORIES,
  PROBLEM_STATUSES,
  PROBLEM_CATEGORY_LABELS,
  RELATIVES,
  THERAPY_ROUTES,
  VACCINE_DOSE_MAX,
  ACT_STATE_LABELS,
  ACT_STATES,
  CARE_PLAN_ACTIVITIES,
  CARE_PLAN_ACTIVITY_LABELS,
  ORGAN_DONATION_CHOICES,
  ORGAN_DONATION_LABELS,
  PREGNANCY_COUNTS,
  ABO_GROUPS,
  INSURED_KIND_LABELS,
  INSURED_KINDS,
  RH_FACTORS,
  SCREENING_PROGRAM_LABELS,
  SCREENING_PROGRAM_TESTS,
  SCREENING_PROGRAMS,
  SCREENING_RESULT_LABELS,
  SCREENING_RESULTS,
  SCREENING_TEST_LABELS,
  WORK_SECTOR_LABELS,
  WORK_SECTORS,
  PROCEDURE_STATES,
  ADVANCE_DIRECTIVE_ACT_LABELS,
  ADVANCE_DIRECTIVE_ACTS,
  ADVANCE_DIRECTIVE_FORM_LABELS,
  ADVANCE_DIRECTIVE_FORMS,
  INFORMED_CONSENT_MODE_LABELS,
  INFORMED_CONSENT_MODES,
  INFORMED_CONSENT_OUTCOME_LABELS,
  INFORMED_CONSENT_OUTCOMES,
  can,
  ANTICOAGULANT_DOSE_UNIT_LABELS,
  ANTICOAGULANT_DOSE_UNITS,
  INR_SOURCE_LABELS,
  INR_SOURCES,
} from '@mmg/domain';
import {
  FSE_DICTIONARIES,
  fseDictionary,
  icd9Procedures,
  loincCodes,
  searchDictionary,
} from '@mmg/integrations';
import { regionalDiseaseNetworks } from '@mmg/regions';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  annulBody,
  annulEntry,
  assertNoIssues,
  entryIssues,
  entryPatchBody,
  insertEntry,
  labResultEntries,
  listEntries,
  listQuery,
  loadEntry,
  measurementSeries,
  newEntryBody,
  newLabResultsBody,
  newMeasurementsBody,
  patchEntry,
  type NewEntry,
} from '../clinical/entries';
import { anticoagulationSheetPdf, anticoagulationSources } from '../clinical/anticoagulation';
import {
  GLUCOSE_FILE_BODY_LIMIT,
  glucoseFileBody,
  readGlucoseFile,
} from '../clinical/glucose-file';
import { documentEntry, removeEntryDocuments } from '../clinical/entry-documents';
import { printSettingsFor } from '../admin/print-service';
import { doctorPrintLayout } from '../templates/service';
import {
  decodeFile,
  FILE_BODY_LIMIT,
  fileBody,
  insertLabReport,
  storeAttachment,
} from '../clinical/followup';
import { measureLimitsOf } from '../clinical/measure-settings';
import type { Database } from '../db/client';
import { withActor } from '../db/tx';
import { HttpError } from './errors';
import { guardPatient } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import type { ReferenceData } from '../reference/lookup';
import { studioPackage } from '../regions/region';

const params = z.object({ id: z.uuid() });
const entryParams = z.object({ id: z.uuid(), voceId: z.uuid() });
const documentBody = z.object({ file: fileBody }).strict();
const removeDocumentsBody = z
  .object({
    allegati: z.array(z.uuid()).min(1).max(20),
    motivo: z.string().trim().min(3).max(300),
  })
  .strict();

/**
 * Voci cliniche dalla cartella (tappa 9): le scrive il medico (clinical.write), le legge chi
 * legge il diario. Ogni richiesta passa prima dalla guardia, che la registra; poi si valida.
 */
export function registerClinicalRoutes(
  app: FastifyInstance,
  db: Database,
  now: () => Date,
  reference?: Pick<ReferenceData, 'drugs'>,
) {
  const scoped = { config: { patientScoped: true } };
  const searchQuery = z.object({ q: z.string().trim().max(100).default('') });

  /** Il catalogo delle reti di patologia del pacchetto della regione dello studio (D309). */
  const networkCatalog = async (studioId: string) => {
    const pkg = await studioPackage(db, studioId);
    return pkg ? regionalDiseaseNetworks(pkg) : null;
  };

  /**
   * Le voci delle sezioni nuove del Profilo (D309) che il servizio completa: il farmaco o il vaccino
   * del piano di cura dalla banca dati AIFA in vigore (nome e ATC), la rete di patologia dal
   * catalogo della regione dello studio (sistema di codifica).
   */
  const completeEntry = async (body: NewEntry, studioId: string): Promise<NewEntry> => {
    // Il vaccino dalla banca dati (D310): nome e ATC dal servizio; l'ATC dev'essere di un vaccino.
    if (body.tipo === 'vaccinazione' && body.aic) {
      const drug = (await reference?.drugs([body.aic], studioDate(now())))?.get(body.aic);
      if (!drug) throw new HttpError(400, 'Vaccino: non è nella banca dati dei farmaci in vigore');
      if (!drug.atc?.startsWith('J07'))
        throw new HttpError(400, 'Vaccino: il farmaco scelto non è un vaccino (ATC J07)');
      return {
        ...body,
        vaccino: [drug.name, drug.pack].filter(Boolean).join(' ') || body.vaccino,
        atc: drug.atc,
      };
    }
    if (body.tipo === 'vaccinazione') return { ...body, atc: undefined };
    if (body.tipo === 'piano_di_cura' && body.attivita === 'terapia' && body.codice) {
      const drug = (await reference?.drugs([body.codice], studioDate(now())))?.get(body.codice);
      if (!drug)
        throw new HttpError(
          400,
          'Terapia o vaccinazione: il farmaco non è nella banca dati dei farmaci in vigore',
        );
      return {
        ...body,
        atc: drug.atc ?? undefined,
        nomeCodice: [drug.name, drug.pack].filter(Boolean).join(' ') || undefined,
      };
    }
    if (body.tipo === 'rete_di_patologia' && body.codiceRete) {
      const catalog = await networkCatalog(studioId);
      const network = catalog?.reti.find((r) => r.codice === body.codiceRete);
      if (!catalog?.sistema || !network)
        throw new HttpError(
          400,
          'Rete di patologia: il codice non è nel catalogo della regione; scrivi solo il nome',
        );
      return { ...body, sistemaRete: catalog.sistema, rete: body.rete || network.nome };
    }
    if (body.tipo === 'rete_di_patologia') return { ...body, sistemaRete: undefined };
    if (body.tipo === 'piano_di_cura') return { ...body, atc: undefined, nomeCodice: undefined };
    return body;
  };

  /** Protesi, impianti e ausili: la Classificazione Nazionale dei Dispositivi medici (D309). */
  app.get('/api/voci-cliniche/dispositivi', (req) => {
    const { q } = searchQuery.parse(req.query ?? {});
    return {
      voci: searchDictionary(fseDictionary(FSE_DICTIONARIES.devices), q).map((e) => ({
        codice: e.code,
        nome: e.description,
      })),
    };
  });

  /** Le procedure ICD-9-CM del dizionario del Ministero (D309). */
  app.get('/api/voci-cliniche/procedure', (req) => {
    const { q } = searchQuery.parse(req.query ?? {});
    return {
      voci: searchDictionary(icd9Procedures(), q).map((e) => ({
        codice: e.code,
        nome: e.description,
      })),
    };
  });

  /**
   * Gli esami nel dizionario LOINC del Ministero (D310), in inglese come nel file: le parole della
   * descrizione o il codice stampato sul referto.
   */
  app.get('/api/voci-cliniche/loinc', (req) => {
    const { q } = searchQuery.parse(req.query ?? {});
    return {
      voci: searchDictionary(loincCodes(), q).map((e) => ({ codice: e.code, nome: e.description })),
    };
  });

  /** Le unità di misura UCUM del Ministero (D310): il codice esatto, con maiuscole e minuscole. */
  app.get('/api/voci-cliniche/ucum', (req) => {
    const { q } = searchQuery.parse(req.query ?? {});
    return {
      voci: searchDictionary(fseDictionary(FSE_DICTIONARIES.ucum), q).map((e) => ({
        codice: e.code,
        nome: e.description,
      })),
    };
  });

  /** Le reti di patologia della regione dello studio: il catalogo o «da completare» (D309). */
  app.get('/api/voci-cliniche/reti-di-patologia', async (req) => {
    const catalog = await networkCatalog(req.actor!.studioId);
    // La nota del pacchetto è per chi lo cura (fonti, domande aperte): al medico un testo suo.
    return {
      stato: catalog?.stato ?? 'da completare',
      nota: catalog?.reti.length
        ? 'Scegli la rete dal catalogo della regione.'
        : 'La regione dello studio non ha ancora un catalogo delle reti di patologia con i codici: scrivi il nome della rete.',
      reti: catalog?.reti ?? [],
      nomi: catalog?.nomi ?? [],
    };
  });

  /** Tipi, parametri e consensi con i loro nomi: un'unica fonte, il dominio. */
  app.get('/api/voci-cliniche/catalogo', () => ({
    tipi: ENTRY_TYPES.map((k) => ({ chiave: k, nome: ENTRY_TYPE_LABELS[k] })),
    contatti: CONTACT_TYPES.map((k) => ({ chiave: k, nome: CONTACT_LABELS[k] })),
    sezioniAnamnesi: ANAMNESIS_SECTIONS.map((k) => ({ chiave: k, nome: ANAMNESIS_LABELS[k] })),
    parametri: MEASURES.map((m) => ({
      chiave: m.key,
      nome: m.label,
      unita: m.unit,
      massimo: 'max' in m ? m.max : null,
    })),
    fattori: [...LIFESTYLE_FACTORS],
    consensi: CONSENT_KINDS.map((k) => ({ chiave: k.key, nome: k.label, fonte: k.source })),
    // Per il Profilo Sanitario Sintetico (tappa 11): elenchi dai dizionari ufficiali.
    // Gli stati del problema, nell'ordine in cui si scelgono (D313).
    statiProblema: PROBLEM_STATUSES.map((st) => ({ chiave: st.key, nome: st.label })),
    categorieProblema: PROBLEM_CATEGORIES.map((k) => ({
      chiave: k,
      nome: PROBLEM_CATEGORY_LABELS[k],
    })),
    organiMancanti: fseDictionary(FSE_DICTIONARIES.missingOrgans).map((e) => ({
      codice: e.code,
      nome: e.description,
    })),
    // ICD-10-IM (D311): da quel giorno il modulo del problema la propone per difetto, se in uso.
    icd10imDal: ICD10IM_FROM,
    nature: ALLERGY_KINDS.map((k) => ({
      chiave: k,
      nome: k === 'allergia' ? 'Allergia' : 'Intolleranza',
    })),
    agenti: ALLERGY_AGENTS.map((k) => ({ chiave: k, nome: ALLERGY_AGENT_LABELS[k] })),
    criticita: ALLERGY_CRITICALITIES.map((k) => ({
      chiave: k,
      nome: k === 'bassa' ? 'Bassa' : k === 'moderata' ? 'Moderata' : 'Alta',
    })),
    allergeni: fseDictionary(FSE_DICTIONARIES.allergens).map((e) => ({
      codice: e.code,
      nome: e.description,
    })),
    parenti: RELATIVES.map((r) => ({ chiave: r.key, nome: r.label })),
    capacitaMotorie: MOTOR_CAPACITIES.map((m) => ({ chiave: m.key, nome: m.label })),
    vieSomministrazione: THERAPY_ROUTES.map((r) => r.label),
    // Limiti tecnici delle voci della tappa 15, perché l'interfaccia li dica prima di salvare.
    limiti: { doseVaccino: VACCINE_DOSE_MAX, risultatiReferto: LAB_RESULTS_MAX },
    // Le sezioni del Profilo che mancavano al caso 476 (D309).
    tipiIncontro: fseDictionary(FSE_DICTIONARIES.encounterTypes).map((e) => ({
      codice: e.code,
      nome: e.description,
    })),
    statiAtto: ACT_STATES.map((k) => ({ chiave: k, nome: ACT_STATE_LABELS[k] })),
    statiProcedura: PROCEDURE_STATES.map((k) => ({ chiave: k, nome: ACT_STATE_LABELS[k] })),
    attivitaPiano: CARE_PLAN_ACTIVITIES.map((k) => ({
      chiave: k,
      nome: CARE_PLAN_ACTIVITY_LABELS[k],
    })),
    scelteDonazione: ORGAN_DONATION_CHOICES.map((k) => ({
      chiave: k,
      nome: ORGAN_DONATION_LABELS[k],
    })),
    // I numeri della storia ostetrica, con i codici LOINC (D310).
    conteggiGravidanze: PREGNANCY_COUNTS.map((c) => ({ chiave: c.code, nome: c.label })),
    // Dati nuovi fuori dal dispositivo medico (D420): screening, lavoro, gruppo sanguigno.
    programmiScreening: SCREENING_PROGRAMS.map((k) => ({
      chiave: k,
      nome: SCREENING_PROGRAM_LABELS[k],
      test: SCREENING_PROGRAM_TESTS[k].map((t) => ({ chiave: t, nome: SCREENING_TEST_LABELS[t] })),
    })),
    esitiScreening: SCREENING_RESULTS.map((k) => ({ chiave: k, nome: SCREENING_RESULT_LABELS[k] })),
    assicurati: INSURED_KINDS.map((k) => ({ chiave: k, nome: INSURED_KIND_LABELS[k] })),
    settoriLavoro: WORK_SECTORS.map((k) => ({ chiave: k, nome: WORK_SECTOR_LABELS[k] })),
    gruppiSanguigni: ABO_GROUPS.map((k) => ({ chiave: k, nome: k })),
    // Volontà del paziente e consenso informato (D421): legge 219/2017.
    attiDat: ADVANCE_DIRECTIVE_ACTS.map((k) => ({
      chiave: k,
      nome: ADVANCE_DIRECTIVE_ACT_LABELS[k],
    })),
    formeDat: ADVANCE_DIRECTIVE_FORMS.map((k) => ({
      chiave: k,
      nome: ADVANCE_DIRECTIVE_FORM_LABELS[k],
    })),
    esitiConsenso: INFORMED_CONSENT_OUTCOMES.map((k) => ({
      chiave: k,
      nome: INFORMED_CONSENT_OUTCOME_LABELS[k],
    })),
    modiConsenso: INFORMED_CONSENT_MODES.map((k) => ({
      chiave: k,
      nome: INFORMED_CONSENT_MODE_LABELS[k],
    })),
    fattoriRh: RH_FACTORS.map((k) => ({ chiave: k, nome: `Rh (D) ${k}` })),
    // La TAO (D422).
    fontiInr: INR_SOURCES.map((k) => ({ chiave: k, nome: INR_SOURCE_LABELS[k] })),
    unitaDoseTao: ANTICOAGULANT_DOSE_UNITS.map((k) => ({
      chiave: k,
      nome: ANTICOAGULANT_DOSE_UNIT_LABELS[k],
    })),
  }));

  app.get('/api/pazienti/:id/voci', scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.diary.read', 'lettura_voci');
    const q = listQuery.parse(req.query ?? {});
    const at = { ...context, now: now() };
    const voci = await listEntries(db, id, {
      tipo: q.tipo,
      reservedAllowed: can(actor, 'reserved.read', at).allowed,
      includeAnnulled: q.annullate === 'si',
    });
    return { voci, puoScrivere: can(actor, 'clinical.write', at).allowed };
  });

  // Con il documento delle DAT e del consenso (D421): il corpo può portare un file.
  app.post(
    '/api/pazienti/:id/voci',
    { ...scoped, bodyLimit: FILE_BODY_LIMIT },
    async (req, reply) => {
      const actor = req.actor!;
      const { id } = params.parse(req.params);
      await guardPatient(db, actor, id, 'clinical.write', 'nuova_voce');
      const parsed = newEntryBody.parse(req.body);
      assertNoIssues(
        entryIssues(parsed, studioDate(now()), {
          smokingCode: 'required',
          // I limiti dei parametri scritti dallo studio (D312).
          measureLimits:
            parsed.tipo === 'misura' ? await measureLimitsOf(db, actor.studioId) : undefined,
        }),
      );
      const body = await completeEntry(parsed, actor.studioId);
      // La copia delle DAT o il consenso firmato: controllato prima di scrivere la voce.
      const document =
        parsed.tipo === 'dat'
          ? parsed.copia
          : parsed.tipo === 'consenso_informato'
            ? parsed.documento
            : undefined;
      const bytes = document ? decodeFile(document) : null;
      const entryId = await withActor(db, actor.userId, async (tx) => {
        const entryId = await insertEntry(tx, id, actor.userId, body);
        if (document && bytes)
          await storeAttachment(tx, id, { entryId }, document, bytes, actor.userId);
        return entryId;
      });
      return reply.status(201).send({ id: entryId });
    },
  );

  /** Un documento in più su una DAT o su un consenso già registrati (D421). */
  app.post(
    '/api/pazienti/:id/voci/:voceId/documenti',
    { ...scoped, bodyLimit: FILE_BODY_LIMIT },
    async (req, reply) => {
      const actor = req.actor!;
      const { id } = params.parse(req.params);
      const { context } = await guardPatient(db, actor, id, 'clinical.write', 'documento_voce');
      const { voceId } = entryParams.parse(req.params);
      const { file } = documentBody.parse(req.body);
      const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
      const bytes = decodeFile(file);
      const newId = await withActor(db, actor.userId, async (tx) => {
        await documentEntry(tx, id, voceId, reservedAllowed);
        return storeAttachment(tx, id, { entryId: voceId }, file, bytes, actor.userId);
      });
      return reply.status(201).send({ id: newId });
    },
  );

  /** Toglie documenti da una DAT o da un consenso, con il motivo, che resta (D421). */
  app.post('/api/pazienti/:id/voci/:voceId/documenti/togli', scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.write', 'documento_tolto');
    const { voceId } = entryParams.parse(req.params);
    const { allegati, motivo } = removeDocumentsBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    await withActor(db, actor.userId, (tx) =>
      removeEntryDocuments(
        tx,
        id,
        voceId,
        allegati,
        motivo,
        { userId: actor.userId, at: now() },
        reservedAllowed,
      ),
    );
    // Lo stesso documento due volte si toglie una volta sola, e si conta una volta.
    return { allegati: new Set(allegati).size };
  });

  /** Parametri della stessa visita, scritti insieme: una voce per parametro. */
  app.post('/api/pazienti/:id/parametri', scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardPatient(db, actor, id, 'clinical.write', 'nuovi_parametri');
    const body = newMeasurementsBody.parse(req.body);
    const today = studioDate(now());
    const entries = body.misure.map((m) => ({
      tipo: 'misura' as const,
      data: body.data,
      note: body.note,
      riservata: body.riservata,
      problemi: body.problemi,
      parametro: m.parametro,
      valore: m.valore,
      unita: m.unita,
    }));
    const measureLimits = await measureLimitsOf(db, actor.studioId);
    assertNoIssues(
      entries.flatMap((e) => entryIssues(e, today, { smokingCode: 'required', measureLimits })),
    );
    const ids = await withActor(db, actor.userId, async (tx) => {
      const out: string[] = [];
      for (const e of entries) out.push(await insertEntry(tx, id, actor.userId, e));
      return out;
    });
    return reply.status(201).send({ ids });
  });

  /**
   * Risultati dello stesso referto di laboratorio, scritti insieme (tappa 15): una voce per esame,
   * in una transazione sola. Scrive il medico, come le altre voci. Con il file del referto letto
   * nel browser, anche la voce «referto» con l'allegato (D370).
   */
  app.post(
    '/api/pazienti/:id/esami',
    { ...scoped, bodyLimit: FILE_BODY_LIMIT },
    async (req, reply) => {
      const actor = req.actor!;
      const { id } = params.parse(req.params);
      await guardPatient(db, actor, id, 'clinical.write', 'nuova_voce');
      const body = newLabResultsBody.parse(req.body);
      const entries = labResultEntries(body);
      const file = body.referto ? decodeFile(body.referto) : null;
      const today = studioDate(now());
      // La data è una per tutto il referto: il suo messaggio si dice una volta sola.
      assertNoIssues([...new Set(entries.flatMap((e) => entryIssues(e, today)))]);
      const saved = await withActor(db, actor.userId, async (tx) => {
        const out: string[] = [];
        for (const e of entries) out.push(await insertEntry(tx, id, actor.userId, e));
        const report =
          body.referto && file
            ? await insertLabReport(tx, id, actor.userId, body, body.referto, file)
            : null;
        return { ids: out, referto: report };
      });
      return reply.status(201).send(saved);
    },
  );

  app.get('/api/pazienti/:id/parametri', scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(
      db,
      actor,
      id,
      'clinical.diary.read',
      'lettura_parametri',
    );
    const at = { ...context, now: now() };
    return {
      parametri: await measurementSeries(db, id, can(actor, 'reserved.read', at).allowed),
      puoScrivere: can(actor, 'clinical.write', at).allowed,
    };
  });

  // Il diario della terapia anticoagulante (D422): gli esami dell'INR e le terapie del paziente,
  // da cui il medico sceglie; il programma non propone la dose.
  app.get('/api/pazienti/:id/tao', scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.diary.read', 'lettura_tao');
    const at = { ...context, now: now() };
    return {
      ...(await anticoagulationSources(db, id, can(actor, 'reserved.read', at).allowed)),
      puoScrivere: can(actor, 'clinical.write', at).allowed,
    };
  });

  // Il file che esporta il glucometro (D424): si legge e se ne restituiscono le righe, senza
  // scrivere niente; le colonne le sceglie il medico, e i valori entrano con la voce delle
  // glicemie. Lo legge chi scrive le voci.
  app.post(
    '/api/pazienti/:id/glicemie/file',
    { ...scoped, bodyLimit: GLUCOSE_FILE_BODY_LIMIT },
    async (req) => {
      const actor = req.actor!;
      const { id } = params.parse(req.params);
      await guardPatient(db, actor, id, 'clinical.write', 'lettura_file_glicemie');
      return readGlucoseFile(glucoseFileBody.parse(req.body));
    },
  );

  // La scheda della terapia per il paziente, con l'impaginazione del medico (D422).
  app.get('/api/pazienti/:id/voci/:voceId/scheda-tao', scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { patient, context } = await guardPatient(
      db,
      actor,
      id,
      'clinical.diary.read',
      'stampa_scheda_tao',
    );
    const { voceId } = entryParams.parse(req.params);
    const at = now();
    const pdf = await anticoagulationSheetPdf(db, {
      patient,
      entryId: voceId,
      reservedAllowed: can(actor, 'reserved.read', { ...context, now: at }).allowed,
      layout: await doctorPrintLayout(db, context.archive.ownerUserId, actor.studioId),
      paper: (await printSettingsFor(db, actor, 'scheda_tao')).paper ?? 'A4',
      today: studioDate(at),
      at,
    });
    return reply
      .headers({
        'content-type': 'application/pdf',
        'content-disposition': 'inline; filename="scheda-della-terapia-anticoagulante.pdf"',
        'cache-control': 'no-store',
      })
      .send(Buffer.from(pdf));
  });

  app.patch('/api/pazienti/:id/voci/:voceId', scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.write', 'modifica_voce');
    const { voceId } = entryParams.parse(req.params);
    const patch = entryPatchBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    await withActor(db, actor.userId, async (tx) => {
      const entry = await loadEntry(tx, id, voceId, reservedAllowed);
      await patchEntry(tx, entry, patch, studioDate(now()), { userId: actor.userId, at: now() });
    });
    return { id: voceId };
  });

  app.post('/api/pazienti/:id/voci/:voceId/annulla', scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.write', 'annullamento_voce');
    const { voceId } = entryParams.parse(req.params);
    const { motivo } = annulBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    await withActor(db, actor.userId, async (tx) => {
      const entry = await loadEntry(tx, id, voceId, reservedAllowed);
      await annulEntry(tx, entry, actor.userId, motivo, now());
    });
    return { id: voceId, stato: 'annullata' };
  });
}
