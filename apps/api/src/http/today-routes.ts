import {
  attachmentsToAnalyze,
  attachmentsUnchosen,
  refreshQuickly,
  type AppCalendar,
} from '../agenda/service';
import {
  INTERRUPTED_SEND_AFTER_MINUTES,
  WORK_INJURY_STATUS_LABELS,
  workInjuryDeadline,
  workInjuryDeadlineState,
  art139Due,
  occupationalDiseaseDeadline,
  OCCUPATIONAL_DISEASE_TYPE_LABELS,
  type OccupationalDiseaseInput,
  type OccupationalDiseaseType,
  infectiousDeadline,
  infectiousDeadlineState,
  type InfectiousDiseaseInput,
  deathDeclarationDeadline,
  deathDeclarationState,
} from '@mmg/domain';
import { rulesetAt, value } from '@mmg/rules';
import {
  and,
  asc,
  count,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { logAccessForPatients } from '../audit/access-log';
import { doctorReminders } from '../clinical/doctor-reminders';
import { readingsToConfirm } from '../clinical/lab-readings';
import { documentsToAnalyze } from '../clinical/item-attachments';
import type { Database } from '../db/client';
import {
  appointment,
  exemption,
  patient,
  patientRequest,
  prescription,
  studio,
  supplyPrescription,
  therapeuticPlan,
  therapy,
  workInjuryCertificate,
  occupationalDiseaseCertificate,
  disabilityCertificate,
  infectiousDiseaseReport,
  sickLeaveCertificate,
  ss3Certificate,
  deathCertificate,
} from '../db/schema';
import { visibleArchives } from '../patients/access';
import { countRedToFollow } from '../prescriptions/dpcm';
import { studioDate } from '../prescriptions/rules-check';
import type { AifaChange, DrugShortage, ReferenceData } from '../reference/lookup';
import { HttpError } from './errors';

/** Un farmaco carente in terapia, con i pazienti che lo prendono (A7, D202). */
interface ShortDrug {
  aic: string;
  farmaco: string;
  testo: string;
  pazienti: { id: string; nome: string; cognome: string }[];
}

/** Una variazione AIFA su un farmaco in terapia, con i pazienti interessati (A7, D205). */
interface ChangedDrug extends ShortDrug {
  tipo: AifaChange['kind'];
}

const MS_PER_DAY = 86_400_000;

/** Il giorno AAAA-MM-GG `days` giorni dopo `date` (prima, se negativo). */
const plusDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10);

/** Mezzanotte del giorno AAAA-MM-GG nel fuso dello studio, come istante. */
export function startOfStudioDay(date: string): Date {
  // Alle 00:00 UTC del giorno l'ora di Roma ha ancora lo scarto della sua mezzanotte: i cambi
  // d'ora avvengono alle 2 o alle 3 di notte, ora locale.
  const probe = new Date(`${date}T00:00:00Z`);
  const name = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Rome',
    timeZoneName: 'longOffset',
  })
    .formatToParts(probe)
    .find((p) => p.type === 'timeZoneName')!.value;
  const offset = name === 'GMT' ? '+00:00' : name.slice(3);
  return new Date(`${date}T00:00:00${offset}`);
}

/**
 * «Oggi»: appuntamenti del giorno e code di lavoro. Le code non sono tabelle ma viste calcolate,
 * come dicono i requisiti; l'anagrafica dei pazienti in agenda non apre la cartella.
 */
/** Al più tanti promemoria per tipo nell'elenco di tutti i promemoria (D391). */
export const REMINDER_LIST_LIMIT = 1000;

export function registerTodayRoutes(
  app: FastifyInstance,
  db: Database,
  now: () => Date,
  reference?: ReferenceData,
  /** Il calendario dell'app dello studio, riletto all'apertura di Oggi (D451). */
  appCalendar?: AppCalendar,
) {
  /**
   * Tutti i promemoria del medico non ancora fatti, anche futuri (D314, D391): la stessa lettura
   * dello scadenzario di Oggi, senza il limite del giorno; «fino» la ferma a un giorno. Al più
   * REMINDER_LIST_LIMIT per tipo: oltre, l'elenco arriva al giorno prima del primo escluso e lo dice
   * (`completoFinoA`). L'elenco ha i nomi e i testi delle voci: una riga del registro per paziente.
   */
  app.get('/api/promemoria', async (req) => {
    const actor = req.actor!;
    const { fino } = z
      .object({ fino: z.iso.date().optional() })
      .strict()
      .parse(req.query ?? {});
    const found = await doctorReminders(db, actor, { upTo: fino, limit: REMINDER_LIST_LIMIT });
    if (!found) throw new HttpError(403, 'I promemoria del medico li vede chi legge le voci');
    await logAccessForPatients(db, [...new Set(found.rows.map((r) => r.pazienteId))], {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'elenco_promemoria',
      outcome: 'consentito',
      workstation: actor.workstation,
      details: fino ? { fino } : {},
    });
    return {
      oggi: studioDate(now()),
      fino: fino ?? null,
      promemoria: found.rows,
      // Il giorno da cui l'elenco non è più completo, o null se lo è.
      completoFinoA: found.cutFrom,
    };
  });

  app.get('/api/oggi', async (req) => {
    const actor = req.actor!;
    const date = studioDate(now());
    const from = startOfStudioDay(date);
    // Il giorno dopo da calendario: nei giorni del cambio dell'ora la giornata dura 23 o 25 ore.
    const to = startOfStudioDay(plusDays(date, 1));
    const registry = await visibleArchives(db, actor, 'registry.read');
    const doctor =
      actor.roles.includes('owner_doctor') || actor.roles.includes('substitute_doctor');
    const calendar = await refreshQuickly(appCalendar, actor.studioId, date, date);

    const appointments = await db
      .select({
        id: appointment.id,
        inizio: appointment.startsAt,
        fine: appointment.endsAt,
        tipo: appointment.kind,
        stato: appointment.status,
        note: appointment.notes,
        pazienteId: patient.id,
        nome: patient.firstName,
        cognome: patient.lastName,
        dataNascita: patient.birthDate,
        archivio: patient.archiveId,
      })
      .from(appointment)
      .leftJoin(patient, eq(patient.id, appointment.patientId))
      .where(
        and(
          eq(appointment.studioId, actor.studioId),
          gte(appointment.startsAt, from),
          lt(appointment.startsAt, to),
          doctor ? eq(appointment.doctorUserId, actor.userId) : undefined,
        ),
      )
      .orderBy(asc(appointment.startsAt));

    const signArchives = await visibleArchives(db, actor, 'prescription.sign_send');
    const draftArchives = await visibleArchives(db, actor, 'prescription.draft_repeat');
    const countStatus = async (archives: string[], status: 'to_sign' | 'error') =>
      archives.length
        ? ((
            await db
              .select({ n: count() })
              .from(prescription)
              .where(
                and(inArray(prescription.archiveId, archives), eq(prescription.status, status)),
              )
          )[0]?.n ?? 0)
        : null;
    // Le bozze di chi guarda, nelle cartelle che vede ancora (audit, D259).
    const draftScope = [...new Set([...signArchives, ...draftArchives])];
    const countMyDrafts = async () =>
      draftScope.length
        ? ((
            await db
              .select({ n: count() })
              .from(prescription)
              .where(
                and(
                  inArray(prescription.archiveId, draftScope),
                  eq(prescription.status, 'draft'),
                  eq(prescription.preparedBy, actor.userId),
                ),
              )
          )[0]?.n ?? 0)
        : null;
    // Ricette «in invio» da più di INTERRUPTED_SEND_AFTER_MINUTES: l'esito lo segna il medico (D233).
    const interruptedBefore = new Date(now().getTime() - INTERRUPTED_SEND_AFTER_MINUTES * 60_000);
    const countInterrupted = async (archives: string[]) =>
      archives.length
        ? ((
            await db
              .select({ n: count() })
              .from(prescription)
              .where(
                and(
                  inArray(prescription.archiveId, archives),
                  eq(prescription.status, 'sending'),
                  lt(prescription.signedAt, interruptedBefore),
                ),
              )
          )[0]?.n ?? 0)
        : null;

    const requestArchives = await visibleArchives(db, actor, 'patient_request.manage');
    // Le richieste da trattare e quelle passate al medico, come le schede di Ready! (D461).
    const requestCounts = requestArchives.length
      ? await db
          .select({ status: patientRequest.status, n: count() })
          .from(patientRequest)
          .innerJoin(patient, eq(patient.id, patientRequest.patientId))
          .where(
            and(
              inArray(patient.archiveId, requestArchives),
              inArray(patientRequest.status, ['open', 'for_doctor']),
            ),
          )
          .groupBy(patientRequest.status)
      : null;
    const requestCount = (s: string) =>
      requestCounts ? (requestCounts.find((c) => c.status === s)?.n ?? 0) : null;
    const openRequests = requestCount('open');
    // Le richieste con allegati dall'app lasciati da analizzare dal medico, in ogni stato della
    // richiesta (D472, al posto del segno automatico di D471).
    const requestsToAnalyze = requestArchives.length
      ? ((
          await db
            .select({ n: count() })
            .from(patientRequest)
            .innerJoin(patient, eq(patient.id, patientRequest.patientId))
            .where(and(inArray(patient.archiveId, requestArchives), attachmentsToAnalyze))
        )[0]?.n ?? 0)
      : null;
    // Quelle chiuse, anche nell'app, con allegati senza la scelta (D472): da lavorare.
    const closedUnchosen = requestArchives.length
      ? ((
          await db
            .select({ n: count() })
            .from(patientRequest)
            .innerJoin(patient, eq(patient.id, patientRequest.patientId))
            .where(
              and(
                inArray(patient.archiveId, requestArchives),
                inArray(patientRequest.status, ['done', 'rejected']),
                attachmentsUnchosen,
              ),
            )
        )[0]?.n ?? 0)
      : null;

    // Piani che scadono entro i giorni di avviso di R5, letti dalle regole in vigore oggi.
    const r5 = rulesetAt(date).rules.find((r) => r.id === 'R5');
    const warnDays = r5 ? value(r5, 'expiryWarningDays') : null;
    const summaryArchives = await visibleArchives(db, actor, 'clinical.summary.read');
    // I piani riservati, come le terapie riservate, solo a chi le legge (tappa 9).
    const reservedArchives = await visibleArchives(db, actor, 'reserved.read');
    const plans =
      warnDays !== null && summaryArchives.length
        ? await db
            .select({
              pazienteId: patient.id,
              nome: patient.firstName,
              cognome: patient.lastName,
              farmaco: therapeuticPlan.drugName,
              scadenza: therapeuticPlan.expiresOn,
            })
            .from(therapeuticPlan)
            .innerJoin(patient, eq(patient.id, therapeuticPlan.patientId))
            .where(
              and(
                inArray(patient.archiveId, summaryArchives),
                eq(therapeuticPlan.status, 'active'),
                reservedArchives.length
                  ? or(
                      eq(therapeuticPlan.reserved, false),
                      inArray(patient.archiveId, reservedArchives),
                    )
                  : eq(therapeuticPlan.reserved, false),
                gte(therapeuticPlan.expiresOn, date),
                lte(
                  therapeuticPlan.expiresOn,
                  new Date(Date.parse(`${date}T12:00:00Z`) + warnDays * MS_PER_DAY)
                    .toISOString()
                    .slice(0, 10),
                ),
              ),
            )
            .orderBy(asc(therapeuticPlan.expiresOn))
        : [];

    // A7 dei requisiti, per le carenze (D202): i farmaci delle terapie in corso che sono
    // nell'elenco AIFA dei carenti in vigore oggi, con i pazienti interessati. A chi legge le
    // terapie dell'archivio (anche la segreteria, che prepara le ripetizioni), e le terapie
    // riservate solo a chi le legge.
    const therapyArchives = reference ? await visibleArchives(db, actor, 'therapy.read') : [];
    const inTherapy =
      reference && therapyArchives.length
        ? await db
            .select({
              id: therapy.id,
              aic: therapy.drugAic,
              farmaco: therapy.drugName,
              drugClass: therapy.drugClass,
              aifaNote: therapy.aifaNote,
              activeIngredient: therapy.activeIngredient,
              atc: therapy.atc,
              planId: therapy.therapeuticPlanId,
              pazienteId: patient.id,
              nome: patient.firstName,
              cognome: patient.lastName,
            })
            .from(therapy)
            .innerJoin(patient, eq(patient.id, therapy.patientId))
            .where(
              and(
                inArray(patient.archiveId, therapyArchives),
                eq(therapy.status, 'active'),
                isNotNull(therapy.drugAic),
                reservedArchives.length
                  ? or(eq(therapy.reserved, false), inArray(patient.archiveId, reservedArchives))
                  : eq(therapy.reserved, false),
              ),
            )
            // A parità di paziente, il nome del farmaco: lo stesso elenco a ogni lettura.
            .orderBy(asc(patient.lastName), asc(patient.firstName), asc(therapy.drugName))
        : [];
    const shortages = reference
      ? await reference.shortages(
          inTherapy.map((t) => t.aic!),
          date,
        )
      : new Map<string, DrugShortage>();
    const shortDrugs = new Map<string, ShortDrug>();
    for (const t of inTherapy) {
      const s = shortages.get(t.aic!);
      if (!s) continue;
      const entry: ShortDrug = shortDrugs.get(t.aic!) ?? {
        aic: t.aic!,
        farmaco: t.farmaco,
        testo: s.text,
        pazienti: [],
      };
      // Lo stesso paziente con due terapie dello stesso farmaco compare una volta.
      if (!entry.pazienti.some((p) => p.id === t.pazienteId))
        entry.pazienti.push({ id: t.pazienteId, nome: t.nome, cognome: t.cognome });
      shortDrugs.set(t.aic!, entry);
    }
    // Le altre variazioni di A7 (D205): confezione sospesa o uscita dall'anagrafica, classe, nota
    // e piano. Una voce per farmaco e variazione, con i pazienti.
    const changes = reference
      ? await reference.aifaChanges(
          inTherapy.map((t) => ({
            id: t.id,
            drugAic: t.aic,
            drugClass: t.drugClass,
            aifaNote: t.aifaNote,
            activeIngredient: t.activeIngredient,
            atc: t.atc,
            hasPlan: t.planId !== null,
          })),
          date,
        )
      : new Map<string, AifaChange[]>();
    const changedDrugs = new Map<string, ChangedDrug>();
    for (const t of inTherapy) {
      for (const c of changes.get(t.id) ?? []) {
        const key = `${t.aic}\u0000${c.kind}\u0000${c.text}`;
        const entry: ChangedDrug = changedDrugs.get(key) ?? {
          aic: t.aic!,
          farmaco: t.farmaco,
          tipo: c.kind,
          testo: c.text,
          pazienti: [],
        };
        if (!entry.pazienti.some((p) => p.id === t.pazienteId))
          entry.pazienti.push({ id: t.pazienteId, nome: t.nome, cognome: t.cognome });
        changedDrugs.set(key, entry);
      }
    }

    // Lo scadenzario del medico (F6.4.5, D306, D314): le date «Promemoria il» scritte dal medico
    // sulle voci e sulle terapie, dal loro giorno finché il medico non le segna come fatte (D391:
    // la stessa lettura dell'elenco di tutti i promemoria). Null a chi non legge le voci.
    const reminders = await doctorReminders(db, actor, { upTo: date });
    const writeArchives = await visibleArchives(db, actor, 'clinical.write');

    // Dallo studio: i giorni di preavviso (D314; vuoti, valori da completare) e se compila la
    // scheda di morte (D434).
    const [warning] = await db
      .select({
        presidi: studio.supplyWarningDays,
        esenzioni: studio.exemptionWarningDays,
        schedaDiMorte: studio.deathCertificates,
      })
      .from(studio)
      .where(eq(studio.id, actor.studioId));
    const supplyDays = warning?.presidi ?? null;
    const exemptionDays = warning?.esenzioni ?? null;

    // Presidi in scadenza (F6.5.2, D314): le prescrizioni in corso, cioè né rinnovate né concluse
    // né annullate, già finite (da rinnovare) o che finiscono entro i giorni di preavviso. A chi
    // legge le terapie, anche alla segreteria; le riservate a chi le legge.
    const supplyArchives = await visibleArchives(db, actor, 'therapy.read');
    const supplies = supplyArchives.length
      ? await db
          .select({
            id: supplyPrescription.id,
            prodotto: supplyPrescription.product,
            al: supplyPrescription.endOn,
            pazienteId: patient.id,
            nome: patient.firstName,
            cognome: patient.lastName,
          })
          .from(supplyPrescription)
          .innerJoin(patient, eq(patient.id, supplyPrescription.patientId))
          .where(
            and(
              inArray(patient.archiveId, supplyArchives),
              eq(supplyPrescription.status, 'active'),
              lte(
                supplyPrescription.endOn,
                supplyDays === null ? plusDays(date, -1) : plusDays(date, supplyDays),
              ),
              reservedArchives.length
                ? or(
                    eq(supplyPrescription.reserved, false),
                    inArray(patient.archiveId, reservedArchives),
                  )
                : eq(supplyPrescription.reserved, false),
            ),
          )
          .orderBy(
            asc(supplyPrescription.endOn),
            asc(patient.lastName),
            asc(patient.firstName),
            asc(supplyPrescription.product),
            asc(supplyPrescription.id),
          )
      : [];

    // Esenzioni in scadenza (requisiti, «Code di lavoro»; D314): quelle che finiscono entro i giorni
    // di preavviso, se lo studio li ha scelti, e che non hanno un'altra esenzione dello stesso
    // codice che dura di più (rinnovata). A chi legge l'anagrafica, anche alla segreteria.
    const renewal = alias(exemption, 'rinnovo');
    const exemptions =
      exemptionDays !== null && registry.length
        ? await db
            .select({
              id: exemption.id,
              codice: exemption.code,
              scadenza: exemption.validTo,
              pazienteId: patient.id,
              nome: patient.firstName,
              cognome: patient.lastName,
            })
            .from(exemption)
            .innerJoin(patient, eq(patient.id, exemption.patientId))
            .where(
              and(
                inArray(patient.archiveId, registry),
                isNull(exemption.annulledAt),
                gte(exemption.validTo, date),
                lte(exemption.validTo, plusDays(date, exemptionDays)),
                notExists(
                  db
                    .select({ id: renewal.id })
                    .from(renewal)
                    .where(
                      and(
                        eq(renewal.patientId, exemption.patientId),
                        eq(renewal.code, exemption.code),
                        ne(renewal.id, exemption.id),
                        isNull(renewal.annulledAt),
                        or(isNull(renewal.validTo), gt(renewal.validTo, exemption.validTo)),
                      ),
                    ),
                ),
              ),
            )
            .orderBy(
              asc(exemption.validTo),
              asc(patient.lastName),
              asc(patient.firstName),
              asc(exemption.code),
              asc(exemption.id),
            )
        : [];
    const exemptionNames = reference
      ? await reference.exemptionDescriptions(
          exemptions.map((e) => e.codice),
          date,
        )
      : new Map<string, string>();

    // Certificati di infortunio del medico non ancora arrivati all'INAIL, con il termine delle 24
    // del giorno dopo la visita (D318): i suoi, perché sono le sue credenziali a mandarli.
    const injuries = doctor
      ? await db
          .select({
            id: workInjuryCertificate.id,
            pazienteId: workInjuryCertificate.patientId,
            nome: patient.firstName,
            cognome: patient.lastName,
            identificativo: workInjuryCertificate.identifier,
            stato: workInjuryCertificate.status,
            dataVisita: workInjuryCertificate.visitDate,
          })
          .from(workInjuryCertificate)
          .innerJoin(patient, eq(patient.id, workInjuryCertificate.patientId))
          .where(
            and(
              eq(patient.studioId, actor.studioId),
              eq(workInjuryCertificate.doctorUserId, actor.userId),
              inArray(workInjuryCertificate.status, ['draft', 'file', 'error']),
            ),
          )
          .orderBy(
            asc(workInjuryCertificate.visitDate),
            asc(patient.lastName),
            asc(patient.firstName),
          )
      : null;

    // Certificati di malattia professionale del medico (D320): le bozze, con il termine delle 24
    // del giorno dopo il rilascio, e gli inviati con una malattia dell'elenco ancora senza la
    // denuncia dell'art. 139 all'ASL e all'Ispettorato del lavoro.
    const od = occupationalDiseaseCertificate;
    const occupational = doctor
      ? await db
          .select({
            id: od.id,
            pazienteId: od.patientId,
            nome: patient.firstName,
            cognome: patient.lastName,
            tipo: od.type,
            stato: od.status,
            dataRilascio: od.issueDate,
            inviatoIl: od.sentOn,
            content: od.content,
          })
          .from(od)
          .innerJoin(patient, eq(patient.id, od.patientId))
          .where(
            and(
              eq(patient.studioId, actor.studioId),
              eq(od.doctorUserId, actor.userId),
              or(eq(od.status, 'draft'), and(eq(od.status, 'sent'), isNull(od.art139SentOn))),
            ),
          )
          .orderBy(asc(od.issueDate), asc(patient.lastName), asc(patient.firstName))
      : null;

    // Segnalazioni delle malattie infettive del medico ancora da mandare all'ASL (D426), con il
    // termine di 12 o 48 ore da quando il caso è stato rilevato. Nomi e ore, senza la malattia.
    const idr = infectiousDiseaseReport;
    const infectious = doctor
      ? await db
          .select({
            id: idr.id,
            pazienteId: idr.patientId,
            nome: patient.firstName,
            cognome: patient.lastName,
            rilevatoIl: idr.detectedAt,
            content: idr.content,
          })
          .from(idr)
          .innerJoin(patient, eq(patient.id, idr.patientId))
          .where(
            and(
              eq(patient.studioId, actor.studioId),
              eq(idr.doctorUserId, actor.userId),
              eq(idr.status, 'draft'),
            ),
          )
          .orderBy(asc(idr.detectedAt), asc(patient.lastName), asc(patient.firstName))
      : null;

    // Certificati medici introduttivi del medico ancora da inviare dal servizio dell'INPS (D427).
    // Nomi e date, senza la diagnosi.
    const dc = disabilityCertificate;
    const introductory = doctor
      ? await db
          .select({
            id: dc.id,
            pazienteId: dc.patientId,
            nome: patient.firstName,
            cognome: patient.lastName,
            creatoIl: dc.createdAt,
          })
          .from(dc)
          .innerJoin(patient, eq(patient.id, dc.patientId))
          .where(
            and(
              eq(patient.studioId, actor.studioId),
              eq(dc.doctorUserId, actor.userId),
              eq(dc.status, 'draft'),
            ),
          )
          .orderBy(asc(dc.createdAt), asc(patient.lastName), asc(patient.firstName))
      : null;

    // Certificati medici mod. SS3 del medico ancora da inviare dal servizio dell'INPS (D428).
    // Nomi e date, senza la diagnosi.
    const s3 = ss3Certificate;
    const ss3Drafts = doctor
      ? await db
          .select({
            id: s3.id,
            pazienteId: s3.patientId,
            nome: patient.firstName,
            cognome: patient.lastName,
            creatoIl: s3.createdAt,
          })
          .from(s3)
          .innerJoin(patient, eq(patient.id, s3.patientId))
          .where(
            and(
              eq(patient.studioId, actor.studioId),
              eq(s3.doctorUserId, actor.userId),
              eq(s3.status, 'draft'),
            ),
          )
          .orderBy(asc(s3.createdAt), asc(patient.lastName), asc(patient.firstName))
      : null;

    // Schede di morte del medico ancora da consegnare al comune (D430), con il termine di 24 ore
    // dall'accertamento del decesso. Nomi e ore, senza le cause. Solo se lo studio compila la
    // scheda di morte (D434).
    const dth = deathCertificate;
    const deathDrafts =
      doctor && warning?.schedaDiMorte
        ? await db
            .select({
              id: dth.id,
              pazienteId: dth.patientId,
              nome: patient.firstName,
              cognome: patient.lastName,
              accertatoIl: dth.ascertainedAt,
              creatoIl: dth.createdAt,
            })
            .from(dth)
            .innerJoin(patient, eq(patient.id, dth.patientId))
            .where(
              and(
                eq(patient.studioId, actor.studioId),
                eq(dth.doctorUserId, actor.userId),
                eq(dth.status, 'draft'),
              ),
            )
            .orderBy(asc(dth.createdAt), asc(patient.lastName), asc(patient.firstName))
        : null;

    // Certificati di malattia non arrivati all'INPS (D324, procedura delle emergenze): in errore, o
    // «in invio» da più di INTERRUPTED_SEND_AFTER_MINUTES, quando il medico ne segna l'esito.
    // Dopo un guasto si ritrovano qui, non solo nella cartella di ogni paziente. Null a chi non
    // firma i certificati.
    const certificateArchives = await visibleArchives(db, actor, 'certificate.sign_send');
    const slc = sickLeaveCertificate;
    const sickLeave = certificateArchives.length
      ? await db
          .select({
            id: slc.id,
            pazienteId: slc.patientId,
            nome: patient.firstName,
            cognome: patient.lastName,
            stato: slc.status,
            dataRilascio: slc.releaseDate,
          })
          .from(slc)
          .innerJoin(patient, eq(patient.id, slc.patientId))
          .where(
            and(
              eq(patient.studioId, actor.studioId),
              inArray(slc.archiveId, certificateArchives),
              or(
                eq(slc.status, 'error'),
                and(eq(slc.status, 'sending'), lt(slc.signedAt, interruptedBefore)),
              ),
            ),
          )
          .orderBy(asc(slc.releaseDate), asc(patient.lastName), asc(patient.firstName))
      : null;

    return {
      // Il calendario dell'app non riletto: lo si dice, gli appuntamenti sono quelli di prima.
      calendarioApp: calendar?.errore ?? null,
      data: date,
      appuntamenti: appointments
        .filter((a) => !a.pazienteId || registry.includes(a.archivio!))
        .map(({ archivio: _a, ...rest }) => rest),
      // Null a chi non legge le voci: niente scadenzario, non uno vuoto.
      scadenzario: reminders?.rows ?? null,
      code: {
        daFirmare: await countStatus(signArchives, 'to_sign'),
        inBozza: await countMyDrafts(),
        nonInviate: await countStatus(signArchives.length ? signArchives : draftArchives, 'error'),
        senzaRisposta: await countInterrupted(signArchives),
        // Le letture dei referti preparate per il medico (D371), dalla più vecchia. Null a chi non
        // scrive in cartella: le conferma solo il medico.
        refertiDaConfermare: writeArchives.length
          ? (await readingsToConfirm(db, writeArchives)).map((r) => ({
              letturaId: r.id,
              pazienteId: r.pazienteId,
              nome: r.nome,
              cognome: r.cognome,
              data: r.data,
              laboratorio: r.laboratorio,
              esami: r.esami,
              daControllare: r.daControllare,
              preparataDa: r.preparataDa.nome,
              preparataIl: r.preparataIl,
            }))
          : null,
        // Le ricette rosse del medico che chiedono un'occhiata (D270): le sue, se firma.
        ricetteRosse: signArchives.length ? await countRedToFollow(db, actor.userId, now()) : null,
        richiesteAperte: openRequests,
        richiestePerIlMedico: requestCount('for_doctor'),
        richiesteAllegatiDaAnalizzare: requestsToAnalyze,
        richiesteChiuseSenzaScelta: closedUnchosen,
        // I documenti sulle voci lasciati da analizzare dal medico (D472), dal più vecchio. Null a
        // chi non scrive in cartella: il segno lo toglie solo il medico.
        documentiDaAnalizzare: writeArchives.length
          ? await documentsToAnalyze(db, writeArchives, reservedArchives)
          : null,
        pianiInScadenza: plans,
        giorniAvvisoPiani: warnDays,
        // Presidi ed esenzioni in scadenza, con i giorni di preavviso dello studio (D314). Null a
        // chi non legge terapie o anagrafica.
        presidiInScadenza:
          supplyArchives.length === 0 ? null : supplies.map((s) => ({ ...s, finito: s.al < date })),
        giorniPreavvisoPresidi: supplyDays,
        esenzioniInScadenza:
          registry.length === 0
            ? null
            : exemptions.map((e) => ({
                ...e,
                scadenza: e.scadenza!,
                descrizione: exemptionNames.get(e.codice.trim()) ?? null,
              })),
        giorniPreavvisoEsenzioni: exemptionDays,
        // Null a chi non firma i certificati di malattia (D324).
        certificatiMalattiaDaInviare:
          sickLeave?.map((c) => ({ ...c, stato: c.stato as 'error' | 'sending' })) ?? null,
        // Dopo quanti minuti un invio «in invio» si considera senza risposta (D233).
        minutiSenzaRisposta: INTERRUPTED_SEND_AFTER_MINUTES,
        // Null a chi non è medico: i certificati di infortunio li manda il medico (D318).
        infortuniDaInviare:
          injuries?.map((c) => ({
            ...c,
            etichettaStato: WORK_INJURY_STATUS_LABELS[c.stato],
            termine: workInjuryDeadline(c.dataVisita),
            statoTermine: workInjuryDeadlineState(c.dataVisita, date),
          })) ?? null,
        // Null a chi non è medico, come per l'infortunio (D320).
        malattieProfessionali: occupational
          ? {
              bozze: occupational
                .filter((c) => c.stato === 'draft')
                .map(({ content: _c, ...c }) => ({
                  ...c,
                  etichettaTipo:
                    OCCUPATIONAL_DISEASE_TYPE_LABELS[c.tipo as OccupationalDiseaseType],
                  termine: occupationalDiseaseDeadline(c.dataRilascio),
                  statoTermine: workInjuryDeadlineState(c.dataRilascio, date),
                })),
              denunce139: occupational
                .filter(
                  (c) =>
                    c.stato === 'sent' &&
                    art139Due(c.content as Pick<OccupationalDiseaseInput, 'diseases'>),
                )
                .map(({ content: _c, ...c }) => c),
            }
          : null,
        // Null a chi non è medico, come per gli altri certificati con la diagnosi (D426).
        malattieInfettive: infectious
          ? {
              bozze: infectious.map(({ content, rilevatoIl, ...c }) => {
                const termine = infectiousDeadline(
                  rilevatoIl.toISOString(),
                  (content as Pick<InfectiousDiseaseInput, 'disease'>).disease?.alert,
                );
                return {
                  ...c,
                  rilevatoIl: rilevatoIl.toISOString(),
                  termine: { ore: termine.hours, entro: termine.by },
                  statoTermine: infectiousDeadlineState(termine, now()),
                };
              }),
            }
          : null,
        // Null a chi non è medico, come per gli altri certificati con la diagnosi (D427).
        certificatiIntroduttivi: introductory
          ? {
              bozze: introductory.map(({ creatoIl, ...c }) => ({
                ...c,
                creatoIl: creatoIl.toISOString(),
              })),
            }
          : null,
        // Null a chi non è medico, come per il certificato introduttivo (D428).
        certificatiSs3: ss3Drafts
          ? {
              bozze: ss3Drafts.map(({ creatoIl, ...c }) => ({
                ...c,
                creatoIl: creatoIl.toISOString(),
              })),
            }
          : null,
        // Null a chi non è medico, come per gli altri certificati con le cause (D430). Il termine
        // si sa quando la bozza dice quando è stato accertato il decesso.
        schedeMorte: deathDrafts
          ? {
              bozze: deathDrafts.map(({ creatoIl, accertatoIl, ...c }) => {
                const entro = deathDeclarationDeadline(accertatoIl?.toISOString() ?? null);
                return {
                  ...c,
                  creatoIl: creatoIl.toISOString(),
                  accertatoIl: accertatoIl?.toISOString() ?? null,
                  termine: { entro, stato: deathDeclarationState(entro, now()) },
                };
              }),
            }
          : null,
        farmaciCarenti: [...shortDrugs.values()].sort((a, b) =>
          a.farmaco.localeCompare(b.farmaco, 'it'),
        ),
        variazioniAifa: [...changedDrugs.values()].sort(
          (a, b) =>
            a.farmaco.localeCompare(b.farmaco, 'it') ||
            a.tipo.localeCompare(b.tipo) ||
            a.testo.localeCompare(b.testo, 'it'),
        ),
      },
    };
  });
}
