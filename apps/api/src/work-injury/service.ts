import { createHash } from 'node:crypto';
import {
  can as allowed,
  checkWorkInjury,
  checkWorkInjuryTables,
  fiscalCodeFacts,
  INAIL_ITALY,
  italianDate,
  INAIL_PROTOCOL_PATTERN,
  WORK_INJURY_FILE_MAX,
  WORK_INJURY_STATUS_LABELS,
  WORK_INJURY_TYPE_LABELS,
  WORK_INJURY_TYPES,
  workInjuryDeadline,
  workInjuryDeadlineState,
  INTERRUPTED_SEND_AFTER_MINUTES,
  workInjuryPrognosisDays,
  workInjuryTransition,
  type WorkInjuryAddress,
  type WorkInjuryErrorKind,
  type WorkInjuryEvent,
  type WorkInjuryInput,
  type WorkInjuryIssue,
  type WorkInjuryPhone,
  type WorkInjuryStatus,
  type WorkInjuryType,
} from '@mmg/domain';
import {
  buildWorkInjuryXml,
  cmiDateToIso,
  cmiRequestOf,
  decodeInailMessage,
  INAIL_DUPLICATE_CERTIFICATE,
  inailRoleLabel,
  inailTracking,
  WorkInjuryFileError,
  type InailCmiGateway,
  type InailRole,
  type InailSendResult,
} from '@mmg/integrations';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { logAccess, logAccessForPatients, type AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { createCredentialService } from '../credentials/service';
import type { Database } from '../db/client';
import {
  doctorProfile,
  patient,
  studio,
  workInjuryCertificate,
  workInjuryFile,
  workInjuryFileItem,
  workInjurySubmission,
} from '../db/schema';
import { withActor, type Tx } from '../db/tx';
import { HttpError } from '../http/errors';
import { guardPatient } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import type { ReferenceData } from '../reference/lookup';
import { recordedWork } from '../clinical/work';
import { renderTemplatePdf } from '../templates/pdf';
import { doctorPrintLayout } from '../templates/service';
import {
  employerSlipParagraphs,
  NO_NAMES,
  visitPlace,
  workerCopyParagraphs,
  type InailNames,
} from './printout';

/**
 * Certificato medico di infortunio sul lavoro all'INAIL (D318). Il medico che presta la prima
 * assistenza lo scrive, il programma lo controlla come le specifiche dello schema 2.1 e, con le
 * tabelle di decodifica importate, come l'INAIL controlla i codici; poi il medico lo mette in un
 * file XML che carica sul sito dell'INAIL con le sue credenziali («Invio tramite file») e riporta
 * qui il protocollo che il sito gli dà. L'invio diretto con il servizio di cooperazione applicativa
 * è un pezzo a sé (D319). Il certificato contiene la diagnosi: solo il medico, con il registro
 * degli accessi.
 */

type Row = typeof workInjuryCertificate.$inferSelect;
type PatientRow = typeof patient.$inferSelect;
/** Il certificato senza identificativo, tipo e data della visita, che stanno nelle colonne. */
type Content = Omit<WorkInjuryInput, 'identifier' | 'type' | 'visitDate'>;

export interface WorkInjuryDeps {
  db: Database;
  /** Le tabelle di decodifica dell'INAIL e i comuni: proposte e controlli dei codici. */
  reference?: Pick<
    ReferenceData,
    | 'inailTables'
    | 'inailBirthPlace'
    | 'inailActiveMunicipalities'
    | 'inailMunicipalityCodes'
    | 'inailNationNames'
  >;
  now?: () => Date;
  /**
   * Invio dal programma con il servizio dei gestionali dell'INAIL (D319): il colloquio (simulatore
   * o adattatore vero), il codice del programma per il tracciamento e il tempo massimo di un invio.
   * Senza, resta l'invio tramite file.
   */
  inail?: { gateway: InailCmiGateway; software: string; timeoutMs?: number };
  /** Utente, password e PIN del Sistema TS del medico, per la sessione dell'INAIL. */
  credentials?: Pick<ReturnType<typeof createCredentialService>, 'authFor' | 'authRefused'>;
}

/** Tempo massimo di un invio all'INAIL, se la configurazione non ne dice un altro. */
const INAIL_TIMEOUT_MS = 30_000;

// --------------------------------------------------------------------------- corpo delle richieste

const LONG = 2000;
const str = (max: number) => z.string().max(max);
const opt = (max: number) => z.string().max(max).nullish();
const optDay = z.iso.date().nullish();
const placeBody = z.strictObject({
  nation: str(10),
  istatCode: opt(10),
  foreignTown: opt(200),
});
const addressFields = {
  street: opt(200),
  number: opt(20),
  postalCode: opt(10),
  place: placeBody.nullish(),
  asl: opt(10),
};
const addressBody = z.strictObject(addressFields);
const phoneBody = z.strictObject({ prefix: str(10), number: str(30) });
export const prognosisBody = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('normal'), start: optDay, end: optDay }),
  z.strictObject({ kind: z.literal('absent') }),
  z.strictObject({ kind: z.literal('reserved'), start: optDay }),
  z.strictObject({ kind: z.literal('none') }),
]);
/** Il lavoratore come lo vuole il dominio: vale anche per la malattia professionale (D320). */
export const inailWorkerBody = z.strictObject({
  fiscalCode: str(16),
  lastName: str(100),
  firstName: str(100),
  sex: z.enum(['M', 'F']),
  birthDate: z.iso.date(),
  citizenship: str(10),
  birthPlace: placeBody,
  email: opt(200),
  pec: opt(200),
  phone: phoneBody.nullish(),
  mobile: phoneBody.nullish(),
  residence: addressBody,
  domicile: addressBody.nullish(),
  careDomicile: z.strictObject({ ...addressFields, careOf: opt(200) }).nullish(),
});
/**
 * Il certificato come lo vuole il dominio (packages/domain, `WorkInjuryInput`), senza il medico,
 * che il programma prende dal suo profilo. Una bozza può essere incompleta: i controlli dicono che
 * cosa manca prima del file.
 */
const contentBody = z.strictObject({
  visitIstat: str(10),
  infectiousDisease: z.boolean(),
  deathDate: optDay,
  judicialAutopsy: z.boolean().nullish(),
  diagnosticFinding: z.boolean().nullish(),
  priorInjuries: z.boolean().nullish(),
  priorInjuriesNotes: opt(LONG),
  objectiveExam: opt(LONG),
  diagnosis: str(LONG),
  prognosis: prognosisBody,
  prescriptions: opt(LONG),
  doctorNotes: opt(LONG),
  recognizedDisabilities: z.boolean().nullish(),
  recognizedDisabilitiesNotes: opt(LONG),
  hospitalized: z.boolean().nullish(),
  hospital: opt(LONG),
  event: z.strictObject({
    date: str(10),
    time: opt(5),
    place: str(LONG),
    location: placeBody,
    street: opt(200),
    number: opt(20),
    leftWorkDate: optDay,
    leftWorkTime: opt(5),
    causes: str(LONG),
    examsDone: opt(LONG),
  }),
  employer: z.strictObject({
    name: opt(200),
    street: opt(200),
    number: opt(20),
    postalCode: opt(10),
    istatCode: opt(10),
    asl: opt(10),
    task: opt(200),
  }),
  worker: inailWorkerBody,
});
const typeBody = z.enum(WORK_INJURY_TYPES as unknown as [WorkInjuryType, ...WorkInjuryType[]]);
const createBody = z
  .strictObject({ tipo: typeBody.optional(), continuaDa: z.uuid().optional() })
  .optional();
const updateBody = z.strictObject({
  tipo: typeBody.optional(),
  dataVisita: z.iso.date().optional(),
  certificato: contentBody.optional(),
});
const fileBody = z.strictObject({
  certificati: z.array(z.uuid()).min(1).max(WORK_INJURY_FILE_MAX),
});
const protocolBody = z.strictObject({
  protocollo: z.string().trim().max(60),
  inviatoIl: z.iso.date(),
});
const discardBody = z.strictObject({ motivo: z.string().trim().min(3).max(500) });
const settingsBody = z.strictObject({ primoNumero: z.int().min(1).max(999_999_999).nullable() });
const sessionCodeBody = z.strictObject({ codice: z.string().trim().min(1).max(200) });
const roleBody = z.strictObject({ profilo: z.string().min(1).max(4000) });

/** I codici dell'INAIL salvati con il certificato (errori o avvisi). */
const codesOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

// --------------------------------------------------------------------------- proposte dalla cartella

/**
 * Il telefono dell'anagrafica come lo vuole l'INAIL: prefisso internazionale senza zeri e numero
 * di sole cifre. Un numero senza prefisso è italiano (39); con un prefisso diverso da +39 non si
 * indovina dove finisca il prefisso, e il medico lo scrive. Cellulare se il numero italiano comincia
 * con 3, fisso se comincia con 0.
 */
export function phoneFromRegistry(
  raw: string | null | undefined,
): { kind: 'phone' | 'mobile'; phone: WorkInjuryPhone } | null {
  const text = raw?.trim() ?? '';
  if (!text) return null;
  const international = /^(?:\+|00)/.test(text);
  let digits = text.replace(/\D/g, '');
  if (international) {
    digits = digits.replace(/^00/, '');
    if (!digits.startsWith('39')) return null;
    digits = digits.slice(2);
  }
  if (!/^\d{6,15}$/.test(digits)) return null;
  if (digits.startsWith('3')) return { kind: 'mobile', phone: { prefix: '39', number: digits } };
  if (digits.startsWith('0')) return { kind: 'phone', phone: { prefix: '39', number: digits } };
  return null;
}

/** Un testo vuoto come null, per le parti facoltative della bozza. */
const orNull = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

/** Le banche dati che le proposte dalla cartella usano: tabelle dell'INAIL e comuni. */
type ProposalReference = Pick<
  ReferenceData,
  'inailBirthPlace' | 'inailActiveMunicipalities' | 'inailMunicipalityCodes'
>;

/**
 * Il comune dello studio nelle tabelle dell'INAIL (codice ISTAT), se ce n'è uno solo con quel nome:
 * il comune della visita dell'infortunio e del rilascio della malattia professionale (D320).
 */
export async function inailStudioTown(
  db: Database,
  ref: ProposalReference | undefined,
  studioId: string,
  at: string,
): Promise<string> {
  const [s] = await db
    .select({ municipality: studio.municipality, province: studio.province })
    .from(studio)
    .where(eq(studio.id, studioId));
  const towns =
    ref && s?.municipality
      ? await ref.inailActiveMunicipalities(s.municipality, s.province, at)
      : undefined;
  return towns?.length === 1 ? towns[0]!.istatCode : '';
}

/**
 * Il lavoratore proposto dalla cartella: anagrafica, luogo di nascita valido alla data di nascita e
 * comune di residenza dalle tabelle dell'INAIL, ASL quando il comune ne ha una sola, recapiti. Vale
 * per l'infortunio e per la malattia professionale (D320).
 */
export async function inailWorkerProposal(
  p: PatientRow,
  ref: ProposalReference | undefined,
  t: string,
): Promise<WorkInjuryInput['worker']> {
  const birthCode = p.birthPlaceCode?.trim() || fiscalCodeFacts(p.fiscalCode)?.placeCode || '';
  const birth = ref && birthCode ? await ref.inailBirthPlace(birthCode, p.birthDate, t) : null;
  const towns =
    ref && p.residenceTown
      ? await ref.inailActiveMunicipalities(p.residenceTown, p.residenceProvince, t)
      : undefined;
  const town = towns?.length === 1 ? towns[0]! : null;
  const codes = town && ref ? await ref.inailMunicipalityCodes(town.istatCode, t) : undefined;
  const phone = phoneFromRegistry(p.phone);
  const residence: WorkInjuryAddress = {
    street: orNull(p.residenceStreet),
    number: orNull(p.residenceNumber),
    postalCode: orNull(p.residencePostalCode),
    place: town ? { nation: INAIL_ITALY, istatCode: town.istatCode } : null,
    asl: codes?.asl.length === 1 ? codes.asl[0]!.code : null,
  };
  return {
    fiscalCode: p.fiscalCode,
    lastName: p.lastName,
    firstName: p.firstName,
    sex: p.sex === 'F' ? 'F' : 'M',
    birthDate: p.birthDate,
    citizenship: '',
    birthPlace: birth
      ? birth.istatCode
        ? { nation: INAIL_ITALY, istatCode: birth.istatCode }
        : { nation: birth.nation, foreignTown: null }
      : { nation: '', istatCode: null },
    email: orNull(p.email),
    phone: phone?.kind === 'phone' ? phone.phone : null,
    mobile: phone?.kind === 'mobile' ? phone.phone : null,
    residence,
  };
}

/** Il contenuto senza il medico, come lo scrive la pagina. */
function withoutDoctor(content: Content): Omit<Content, 'doctor'> {
  const rest: Partial<Content> = { ...content };
  delete rest.doctor;
  return rest as Omit<Content, 'doctor'>;
}

/** Il certificato composto: colonne e contenuto, con il medico del profilo. */
function inputOf(c: Row, doctor: WorkInjuryInput['doctor']): WorkInjuryInput {
  const content = c.content as Content;
  return {
    ...content,
    doctor,
    identifier: c.identifier,
    type: c.type as WorkInjuryType,
    visitDate: c.visitDate,
  };
}

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

// --------------------------------------------------------------------------- servizio

export function createWorkInjuryService(deps: WorkInjuryDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const today = () => studioDate(now());

  async function load(id: string, studioId: string): Promise<Row> {
    const [row] = await db
      .select({ c: workInjuryCertificate })
      .from(workInjuryCertificate)
      .innerJoin(patient, eq(patient.id, workInjuryCertificate.patientId))
      .where(and(eq(workInjuryCertificate.id, id), eq(patient.studioId, studioId)));
    if (!row) throw new HttpError(404, 'Certificato di infortunio non trovato');
    return row.c;
  }

  /** Il certificato contiene la diagnosi: solo il medico, con il registro degli accessi. */
  const guard = (actor: Actor, patientId: string, act: AccessAction) =>
    guardPatient(db, actor, patientId, 'certificate.sign_send', act);

  /**
   * Il certificato è del medico che lo ha scritto: suo l'identificativo, sue le credenziali con cui
   * il file arriva all'INAIL. Gli altri medici dell'archivio lo leggono, non lo cambiano: il
   * tentativo va nel registro come negato, con il motivo.
   */
  async function guardOwn(actor: Actor, c: Row, act: AccessAction) {
    if (c.doctorUserId !== actor.userId) {
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: c.patientId,
        action: act,
        outcome: 'negato',
        workstation: actor.workstation,
        details: { motivo: 'il certificato è di un altro medico', certificato: c.id },
      });
      throw new HttpError(403, 'Il certificato di infortunio è del medico che lo ha scritto');
    }
    return guard(actor, c.patientId, act);
  }

  /** Le impostazioni e i file sono dei medici: la segreteria non scrive certificati. */
  function doctorOnly(actor: Actor) {
    if (!actor.roles.some((r) => r === 'owner_doctor' || r === 'substitute_doctor'))
      throw new HttpError(403, 'I certificati di infortunio sono del medico');
  }

  /**
   * Il passo è ammesso? Dopo un invio non riuscito conta che errore era, e se l'INAIL ha detto che
   * il certificato ce l'ha già (D319).
   */
  const can = (c: Row, event: WorkInjuryEvent) =>
    workInjuryTransition(c.status, event, {
      lastErrorKind: c.lastErrorKind,
      duplicate: codesOf(c.lastErrors).includes(INAIL_DUPLICATE_CERTIFICATE),
    });

  /**
   * Un certificato «in invio» da più di INTERRUPTED_SEND_AFTER_MINUTES: l'invio si è interrotto e
   * l'esito lo segna il medico, come per le ricette e i certificati di malattia (D233).
   */
  const interrupted = (c: Row) =>
    c.status === 'sending' &&
    c.sendStartedAt !== null &&
    now().getTime() - c.sendStartedAt.getTime() >= INTERRUPTED_SEND_AFTER_MINUTES * 60_000;

  function check(c: Row, event: WorkInjuryEvent): WorkInjuryStatus {
    const r = can(c, event);
    if (!r.ok) throw new HttpError(409, r.reason);
    return r.to;
  }

  async function doctorOf(userId: string): Promise<WorkInjuryInput['doctor']> {
    const [p] = await db.select().from(doctorProfile).where(eq(doctorProfile.userId, userId));
    return {
      fiscalCode: p?.fiscalCode ?? '',
      lastName: p?.lastName ?? '',
      firstName: p?.firstName ?? '',
    };
  }

  function view(c: Row, doctor: WorkInjuryInput['doctor']) {
    const content = c.content as Content;
    const open = c.status !== 'sent' && c.status !== 'discarded';
    const p = content.prognosis;
    return {
      id: c.id,
      pazienteId: c.patientId,
      medicoId: c.doctorUserId,
      stato: c.status,
      etichettaStato: WORK_INJURY_STATUS_LABELS[c.status],
      identificativo: c.identifier,
      tipo: c.type,
      etichettaTipo: WORK_INJURY_TYPE_LABELS[c.type as WorkInjuryType],
      dataVisita: c.visitDate,
      /** Termine di invio: le 24 del giorno dopo la visita (art. 53 del DPR 1124/1965). */
      termine: {
        il: workInjuryDeadline(c.visitDate),
        stato: open ? workInjuryDeadlineState(c.visitDate, today()) : null,
      },
      giorniPrognosi:
        p?.kind === 'normal' && p.start && p.end ? workInjuryPrognosisDays(p.start, p.end) : null,
      // Il certificato da modificare, senza il medico: quello lo dà il profilo, e dal file in poi
      // resta com'era nel file.
      certificato: withoutDoctor(content),
      medico: c.status === 'file' || c.status === 'sent' ? content.doctor : doctor,
      primoId: c.firstId,
      fileId: c.fileId,
      protocollo: c.protocol,
      inviatoIl: c.sentOn,
      scarto: c.discardedAt ? { il: c.discardedAt, motivo: c.discardReason } : null,
      modificabile: can(c, 'edit').ok,
      riapribile: can(c, 'reopen').ok,
      scartabile: can(c, 'discard').ok,
      // Dal file; dall'invio rimasto senza risposta; da un invio senza risposta in tempo o che
      // l'INAIL dice già ricevuto (D319).
      protocolloDaSegnare:
        c.status === 'file' ||
        interrupted(c) ||
        (c.status === 'error' && can(c, 'record_protocol').ok),
      continuabile: c.status === 'sent',
      /** Invio dal programma (D319): se si può mandare, com'è andato l'ultimo invio. */
      inviabile: Boolean(deps.inail) && can(c, 'start_sending').ok,
      invioInterrotto: interrupted(c),
      invio: {
        canale: c.sentChannel,
        idInail: c.inailCertificateId,
        sede: c.inailOffice,
        partitoIl: c.sendStartedAt,
        tipoErrore: c.lastErrorKind,
        messaggio: c.lastErrorMessage,
        errori: codesOf(c.lastErrors).map(decodeInailMessage),
        avvisi: codesOf(c.lastWarnings).map(decodeInailMessage),
        /** L'INAIL ha risposto «Certificato duplicato»: ce l'ha già. */
        giaRicevuto:
          c.status === 'error' && codesOf(c.lastErrors).includes(INAIL_DUPLICATE_CERTIFICATE),
      },
    };
  }

  /** I certificati del paziente, dal più recente. */
  async function list(actor: Actor, patientId: string) {
    await guard(actor, patientId, 'lettura_certificati_infortunio');
    const rows = await db
      .select()
      .from(workInjuryCertificate)
      .where(eq(workInjuryCertificate.patientId, patientId))
      .orderBy(desc(workInjuryCertificate.visitDate), desc(workInjuryCertificate.createdAt));
    const doctors = new Map<string, WorkInjuryInput['doctor']>();
    for (const id of new Set(rows.map((r) => r.doctorUserId))) doctors.set(id, await doctorOf(id));
    return { certificati: rows.map((r) => view(r, doctors.get(r.doctorUserId)!)) };
  }

  async function get(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'lettura_certificati_infortunio');
    return view(c, await doctorOf(c.doctorUserId));
  }

  /**
   * La bozza proposta dalla cartella: lavoratore dall'anagrafica, luogo di nascita valido alla data
   * di nascita e comuni di residenza e dello studio dalle tabelle dell'INAIL, ASL quando il comune
   * ne ha una sola. Il datore di lavoro dall'attività in corso, o dalla più recente, delle voci
   * «Lavoro ed esposizioni» (D420), con l'ASL della sede quando il comune ne ha una sola; senza
   * voci, la mansione dalla professione. Il resto lo scrive il medico.
   */
  async function proposal(
    p: PatientRow,
    studioId: string,
    reservedAllowed: boolean,
  ): Promise<Content> {
    const t = today();
    const [work] = await recordedWork(db, p.id, reservedAllowed);
    const codes =
      work?.istatCode && deps.reference
        ? await deps.reference.inailMunicipalityCodes(work.istatCode, t)
        : undefined;
    return {
      visitIstat: await inailStudioTown(db, deps.reference, studioId, t),
      infectiousDisease: false,
      diagnosis: '',
      prognosis: { kind: 'none' },
      event: {
        date: '',
        place: '',
        location: { nation: INAIL_ITALY, istatCode: null },
        causes: '',
      },
      employer: work
        ? {
            name: work.employer,
            street: work.street,
            number: work.number,
            postalCode: work.postalCode,
            istatCode: work.istatCode,
            asl: codes?.asl.length === 1 ? codes.asl[0]!.code : null,
            task: work.task ?? orNull(p.occupation),
          }
        : { task: orNull(p.occupation) },
      doctor: { fiscalCode: '', lastName: '', firstName: '' },
      worker: await inailWorkerProposal(p, deps.reference, t),
    };
  }

  /** Il prossimo identificativo del medico: dopo il più alto usato, e non sotto il primo numero. */
  async function nextIdentifier(tx: Tx, doctorUserId: string): Promise<string> {
    // Un identificativo alla volta per medico: due bozze insieme non prendono lo stesso numero.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`infortunio:${doctorUserId}`}, 0))`,
    );
    const [last] = await tx
      .select({
        n: sql<number | null>`max(${workInjuryCertificate.identifier}::bigint)`,
      })
      .from(workInjuryCertificate)
      .where(eq(workInjuryCertificate.doctorUserId, doctorUserId));
    const [profile] = await tx
      .select({ first: doctorProfile.workInjuryFirstNumber })
      .from(doctorProfile)
      .where(eq(doctorProfile.userId, doctorUserId));
    return String(Math.max(Number(last?.n ?? 0) + 1, profile?.first ?? 1));
  }

  async function create(actor: Actor, patientId: string, body: unknown) {
    const { patient: p, context } = await guard(actor, patientId, 'bozza_certificato_infortunio');
    const b = createBody.parse(body ?? undefined) ?? {};
    let content: Content;
    let type: WorkInjuryType = b.tipo ?? 'P';
    let firstId: string | null = null;
    if (b.continuaDa) {
      const prev = await load(b.continuaDa, actor.studioId);
      if (prev.patientId !== patientId)
        throw new HttpError(400, 'Il certificato da continuare è di un altro paziente');
      if (prev.status !== 'sent')
        throw new HttpError(409, 'Si continua solo un certificato inviato all’INAIL');
      // Lo stesso infortunio: evento, lavoratore e datore come prima; la prognosi è nuova.
      content = { ...(prev.content as Content), prognosis: { kind: 'none' } };
      type = b.tipo ?? 'C';
      firstId = prev.firstId ?? prev.id;
    } else
      content = await proposal(
        p,
        actor.studioId,
        allowed(actor, 'reserved.read', { ...context, now: now() }).allowed,
      );
    const row = await withActor(db, actor.userId, async (tx) => {
      const identifier = await nextIdentifier(tx, actor.userId);
      const [r] = await tx
        .insert(workInjuryCertificate)
        .values({
          patientId,
          archiveId: p.archiveId,
          doctorUserId: actor.userId,
          identifier,
          type,
          visitDate: today(),
          firstId,
          content,
          preparedBy: actor.userId,
        })
        .returning();
      return r!;
    });
    return view(row, await doctorOf(actor.userId));
  }

  async function update(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guardOwn(actor, c, 'modifica_certificato_infortunio');
    const to = check(c, 'edit');
    const b = updateBody.parse(body ?? {});
    if (b.dataVisita && b.dataVisita > today())
      throw new HttpError(400, 'La data della visita non può essere dopo oggi');
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(workInjuryCertificate)
        .set({
          status: to,
          updatedAt: now(),
          ...(b.tipo ? { type: b.tipo } : {}),
          ...(b.dataVisita ? { visitDate: b.dataVisita } : {}),
          ...(b.certificato
            ? { content: { ...b.certificato, doctor: (c.content as Content).doctor } }
            : {}),
        })
        .where(and(eq(workInjuryCertificate.id, c.id), eq(workInjuryCertificate.status, c.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!, await doctorOf(c.doctorUserId));
  }

  /**
   * I controlli prima del file: quelli dello schema 2.1 e, con le tabelle dell'INAIL importate,
   * quelli dei codici. Senza le tabelle i codici non si controllano, e lo si dice.
   */
  async function issuesOf(input: WorkInjuryInput): Promise<{
    issues: WorkInjuryIssue[];
    tablesMissing: boolean;
  }> {
    const issues = checkWorkInjury(input, { today: today() });
    const places = [
      input.worker.birthPlace,
      input.worker.residence?.place,
      input.worker.domicile?.place,
      input.worker.careDomicile?.place,
      input.event.location,
    ];
    const tables = deps.reference
      ? await deps.reference.inailTables(
          {
            istat: [
              input.visitIstat,
              input.employer.istatCode ?? '',
              ...places.map((p) => p?.istatCode ?? ''),
            ],
            nations: [input.worker.citizenship, ...places.map((p) => p?.nation ?? '')],
          },
          today(),
        )
      : undefined;
    if (tables) issues.push(...checkWorkInjuryTables(input, tables));
    return { issues, tablesMissing: !tables };
  }

  async function checkOnly(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'controllo_certificato_infortunio');
    const { issues, tablesMissing } = await issuesOf(inputOf(c, await doctorOf(c.doctorUserId)));
    return {
      problemi: issues,
      avvisi: tablesMissing
        ? [
            'Le tabelle di decodifica dell’INAIL non sono nelle banche dati: comuni, ASL, CAP e nazioni non sono controllati',
          ]
        : [],
    };
  }

  /**
   * Il file per l'«Invio tramite file»: certificati dello stesso medico e dello stesso archivio,
   * senza problemi, in bozza o già in un file. Il medico lo carica sul sito dell'INAIL; i
   * certificati restano «Nel file» finché non segna il protocollo.
   */
  async function prepareFile(actor: Actor, body: unknown) {
    doctorOnly(actor);
    const { certificati } = fileBody.parse(body ?? {});
    const ids = [...new Set(certificati)];
    const rows = await db
      .select({ c: workInjuryCertificate })
      .from(workInjuryCertificate)
      .innerJoin(patient, eq(patient.id, workInjuryCertificate.patientId))
      .where(and(inArray(workInjuryCertificate.id, ids), eq(patient.studioId, actor.studioId)));
    if (rows.length !== ids.length)
      throw new HttpError(404, 'Certificato di infortunio non trovato');
    const byId = new Map(rows.map((r) => [r.c.id, r.c]));
    const list = ids.map((id) => byId.get(id)!);
    for (const c of list) await guardOwn(actor, c, 'file_certificati_infortunio');
    if (new Set(list.map((c) => c.archiveId)).size > 1)
      throw new HttpError(
        400,
        'Un file porta i certificati di un archivio solo: fai un file per ogni archivio',
      );
    for (const c of list) check(c, 'prepare_file');
    const doctor = await doctorOf(actor.userId);
    const inputs = list.map((c) => inputOf(c, doctor));
    const problems: {
      certificatoId: string;
      identificativo: string;
      problemi: WorkInjuryIssue[];
    }[] = [];
    for (const [i, input] of inputs.entries()) {
      const { issues } = await issuesOf(input);
      if (issues.length)
        problems.push({
          certificatoId: list[i]!.id,
          identificativo: input.identifier,
          problemi: issues,
        });
    }
    if (problems.length)
      throw new HttpError(422, 'Ci sono problemi da correggere prima del file', {
        certificati: problems,
      });
    let xml: string;
    try {
      xml = buildWorkInjuryXml(inputs, { today: today() });
    } catch (e) {
      if (e instanceof WorkInjuryFileError)
        throw new HttpError(422, 'Il file non si può scrivere', { problemi: e.issues });
      throw e;
    }
    const day = today();
    const file = await withActor(db, actor.userId, async (tx) => {
      // Un numero per i file dello stesso giorno: il nome dice data e progressivo.
      const [{ n } = { n: 0 }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(workInjuryFile)
        .where(
          and(
            eq(workInjuryFile.doctorUserId, actor.userId),
            sql`(${workInjuryFile.createdAt} at time zone 'Europe/Rome')::date = ${day}::date`,
          ),
        );
      const [f] = await tx
        .insert(workInjuryFile)
        .values({
          studioId: actor.studioId,
          archiveId: list[0]!.archiveId,
          doctorUserId: actor.userId,
          fileName: `certificati-infortunio-${day}-${n + 1}.xml`,
          xml,
          sha256: sha256(xml),
          bytes: Buffer.byteLength(xml, 'utf8'),
          certificates: list.length,
          createdBy: actor.userId,
        })
        .returning();
      await tx
        .insert(workInjuryFileItem)
        .values(list.map((c, i) => ({ fileId: f!.id, certificateId: c.id, position: i + 1 })));
      for (const c of list) {
        const done = await tx
          .update(workInjuryCertificate)
          .set({
            status: 'file',
            fileId: f!.id,
            // Il medico come era nel file: la copia resta uguale anche se il profilo cambia.
            content: { ...(c.content as Content), doctor },
            updatedAt: now(),
          })
          .where(
            and(eq(workInjuryCertificate.id, c.id), eq(workInjuryCertificate.status, c.status)),
          )
          .returning({ id: workInjuryCertificate.id });
        if (!done.length)
          throw new HttpError(409, 'Un certificato è cambiato nel frattempo: ricarica');
      }
      return f!;
    });
    return fileView(file);
  }

  function fileView(f: typeof workInjuryFile.$inferSelect) {
    return {
      id: f.id,
      nome: f.fileName,
      sha256: f.sha256,
      byte: f.bytes,
      certificati: f.certificates,
      creatoIl: f.createdAt,
    };
  }

  /** Il file come è stato scritto, per caricarlo sul sito dell'INAIL; solo per il suo medico. */
  async function downloadFile(actor: Actor, fileId: string) {
    const [f] = await db
      .select()
      .from(workInjuryFile)
      .where(and(eq(workInjuryFile.id, fileId), eq(workInjuryFile.studioId, actor.studioId)));
    if (!f) throw new HttpError(404, 'File per l’INAIL non trovato');
    const items = await db
      .select({ patientId: workInjuryCertificate.patientId })
      .from(workInjuryFileItem)
      .innerJoin(
        workInjuryCertificate,
        eq(workInjuryCertificate.id, workInjuryFileItem.certificateId),
      )
      .where(eq(workInjuryFileItem.fileId, f.id))
      .orderBy(asc(workInjuryFileItem.position));
    const patients = [...new Set(items.map((i) => i.patientId))];
    if (f.doctorUserId !== actor.userId) {
      await logAccessForPatients(db, patients, {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'scaricamento_file_infortunio',
        outcome: 'negato',
        workstation: actor.workstation,
        details: { motivo: 'il file è di un altro medico', file: f.id },
      });
      throw new HttpError(403, 'Il file per l’INAIL è del medico che lo ha preparato');
    }
    for (const patientId of patients) await guard(actor, patientId, 'scaricamento_file_infortunio');
    return { name: f.fileName, xml: f.xml };
  }

  /** I file del medico, dal più recente, senza dati dei pazienti. */
  async function files(actor: Actor) {
    doctorOnly(actor);
    const rows = await db
      .select()
      .from(workInjuryFile)
      .where(
        and(
          eq(workInjuryFile.studioId, actor.studioId),
          eq(workInjuryFile.doctorUserId, actor.userId),
        ),
      )
      .orderBy(desc(workInjuryFile.createdAt))
      .limit(50);
    return { file: rows.map(fileView) };
  }

  /** Il protocollo che il sito dell'INAIL ha dato al certificato del file: il certificato è inviato. */
  async function recordProtocol(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guardOwn(actor, c, 'protocollo_certificato_infortunio');
    const b = protocolBody.parse(body ?? {});
    if (!INAIL_PROTOCOL_PATTERN.test(b.protocollo))
      throw new HttpError(
        400,
        'Protocollo dell’INAIL: come «E.INAIL.21520.13/05/2026.0000001» (sede, data dell’invio, numero)',
      );
    if (b.inviatoIl > today())
      throw new HttpError(400, 'La data dell’invio non può essere dopo oggi');
    if (b.inviatoIl < c.visitDate)
      throw new HttpError(400, 'La data dell’invio non può essere prima della visita');
    // Un invio dal programma ancora in corso aspetta la risposta dell'INAIL (D319).
    if (c.status === 'sending' && !interrupted(c))
      throw new HttpError(
        409,
        `L’invio all’INAIL è in corso: il protocollo si segna a mano solo dopo ${INTERRUPTED_SEND_AFTER_MINUTES} minuti senza risposta`,
      );
    const to = check(c, 'record_protocol');
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(workInjuryCertificate)
        .set({
          status: to,
          protocol: b.protocollo,
          sentOn: b.inviatoIl,
          // Dal file, il file; altrimenti l'invio dal programma di cui si è persa la risposta.
          sentChannel: c.status === 'file' ? 'file' : 'servizio',
          lastErrorKind: null,
          lastErrors: null,
          lastErrorMessage: null,
          protocolRecordedAt: now(),
          protocolRecordedBy: actor.userId,
          updatedAt: now(),
        })
        .where(and(eq(workInjuryCertificate.id, c.id), eq(workInjuryCertificate.status, c.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!, await doctorOf(c.doctorUserId));
  }

  /** Di nuovo in bozza un certificato nel file: il file resta com'è, il certificato si cambia. */
  async function reopen(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guardOwn(actor, c, 'riapertura_certificato_infortunio');
    const to = check(c, 'reopen');
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(workInjuryCertificate)
        .set({ status: to, updatedAt: now() })
        .where(and(eq(workInjuryCertificate.id, c.id), eq(workInjuryCertificate.status, c.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!, await doctorOf(c.doctorUserId));
  }

  /** Un certificato mai arrivato all'INAIL si scarta con il motivo; i dati restano. */
  async function discard(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guardOwn(actor, c, 'scarto_certificato_infortunio');
    const { motivo } = discardBody.parse(body ?? {});
    const to = check(c, 'discard');
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(workInjuryCertificate)
        .set({
          status: to,
          discardReason: motivo,
          discardedAt: now(),
          discardedBy: actor.userId,
          updatedAt: now(),
        })
        .where(and(eq(workInjuryCertificate.id, c.id), eq(workInjuryCertificate.status, c.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!, await doctorOf(c.doctorUserId));
  }

  /** I nomi dei codici del certificato, dalle tabelle dell'INAIL in uso; senza tabelle i codici. */
  async function namesOf(input: WorkInjuryInput): Promise<InailNames> {
    const ref = deps.reference;
    if (!ref) return NO_NAMES;
    const w = input.worker;
    const places = [w.birthPlace, w.residence?.place, w.domicile?.place, w.careDomicile?.place];
    const istat = [
      input.visitIstat,
      input.employer?.istatCode ?? '',
      input.event.location?.istatCode ?? '',
      ...places.map((p) => p?.istatCode ?? ''),
    ];
    const nations = [
      w.citizenship,
      input.event.location?.nation ?? '',
      ...places.map((p) => p?.nation ?? ''),
    ];
    const [tables, nationNames] = await Promise.all([
      ref.inailTables({ istat, nations: [] }, today()),
      ref.inailNationNames(nations, today()),
    ]);
    return {
      municipalities: (c) => tables?.municipalities(c) ?? [],
      nation: (c) => nationNames.get(c.trim().toUpperCase()),
    };
  }

  /**
   * La copia del certificato per il lavoratore, con identificativo, data di rilascio e giorni di
   * prognosi in testa (circolare INAIL n. 10 del 2016, § 9), e il foglio per il datore di lavoro
   * con quei tre dati e senza la diagnosi (§ 10). Dal file in poi: prima il certificato può ancora
   * cambiare. Impaginazione del medico che lo ha scritto, carta A4.
   */
  async function printout(actor: Actor, id: string, per: 'lavoratore' | 'datore') {
    const c = await load(id, actor.studioId);
    await guard(
      actor,
      c.patientId,
      per === 'lavoratore' ? 'stampa_certificato_infortunio' : 'stampa_dati_infortunio_datore',
    );
    if (c.status !== 'file' && c.status !== 'sent')
      throw new HttpError(
        409,
        'La copia si stampa quando il certificato è nel file per l’INAIL o è inviato: prima può ancora cambiare',
      );
    const input = inputOf(c, (c.content as Content).doctor);
    const names = await namesOf(input);
    const layout = await doctorPrintLayout(db, c.doctorUserId, actor.studioId);
    const place = visitPlace(input, names) || layout.place;
    const pdf = await renderTemplatePdf({
      title:
        per === 'lavoratore'
          ? 'Certificato medico di infortunio – copia per il lavoratore'
          : 'Certificato medico di infortunio – dati per il datore di lavoro',
      paragraphs:
        per === 'lavoratore'
          ? workerCopyParagraphs(input, { protocol: c.protocol, sentOn: c.sentOn }, names)
          : employerSlipParagraphs(input),
      signature:
        per === 'lavoratore'
          ? `${input.doctor.firstName} ${input.doctor.lastName}`.trim() || 'Il medico'
          : null,
      layout,
      // La data del documento è quella del certificato: la stessa copia dà lo stesso file.
      createdAt: new Date(`${c.visitDate}T12:00:00Z`),
      paper: 'A4',
      parts: {
        reference: 'Art. 53 del DPR 1124/1965; circolare INAIL n. 10 del 2016',
        notes: [],
        placeDate: [place, italianDate(c.visitDate)].filter(Boolean).join(', '),
        otherSignatures: [],
      },
    });
    return {
      name: `${per === 'lavoratore' ? 'certificato-infortunio' : 'infortunio-datore'}-${c.identifier}`,
      pdf,
    };
  }

  /**
   * I certificati del medico non ancora arrivati all'INAIL (bozze, nel file, in invio, in errore),
   * con il termine: per Oggi e per la pagina del file. Nomi e date, senza la diagnosi.
   */
  async function pending(actor: Actor) {
    const rows = await db
      .select({
        id: workInjuryCertificate.id,
        pazienteId: workInjuryCertificate.patientId,
        nome: patient.firstName,
        cognome: patient.lastName,
        identificativo: workInjuryCertificate.identifier,
        tipo: workInjuryCertificate.type,
        stato: workInjuryCertificate.status,
        dataVisita: workInjuryCertificate.visitDate,
        archivio: workInjuryCertificate.archiveId,
      })
      .from(workInjuryCertificate)
      .innerJoin(patient, eq(patient.id, workInjuryCertificate.patientId))
      .where(
        and(
          eq(patient.studioId, actor.studioId),
          eq(workInjuryCertificate.doctorUserId, actor.userId),
          inArray(workInjuryCertificate.status, ['draft', 'file', 'sending', 'error']),
        ),
      )
      .orderBy(asc(workInjuryCertificate.visitDate), asc(patient.lastName), asc(patient.firstName));
    const t = today();
    return rows.map((r) => ({
      ...r,
      etichettaStato: WORK_INJURY_STATUS_LABELS[r.stato],
      termine: workInjuryDeadline(r.dataVisita),
      statoTermine: workInjuryDeadlineState(r.dataVisita, t),
    }));
  }

  /** Il primo numero dei certificati del medico e il prossimo che il programma darà. */
  async function settings(actor: Actor) {
    doctorOnly(actor);
    const [p] = await db
      .select({ first: doctorProfile.workInjuryFirstNumber })
      .from(doctorProfile)
      .where(eq(doctorProfile.userId, actor.userId));
    const [last] = await db
      .select({ n: sql<number | null>`max(${workInjuryCertificate.identifier}::bigint)` })
      .from(workInjuryCertificate)
      .where(eq(workInjuryCertificate.doctorUserId, actor.userId));
    return {
      primoNumero: p?.first ?? null,
      prossimoNumero: Math.max(Number(last?.n ?? 0) + 1, p?.first ?? 1),
    };
  }

  async function saveSettings(actor: Actor, body: unknown) {
    doctorOnly(actor);
    const { primoNumero } = settingsBody.parse(body ?? {});
    await withActor(db, actor.userId, (tx) =>
      tx
        .insert(doctorProfile)
        .values({ userId: actor.userId, workInjuryFirstNumber: primoNumero })
        .onConflictDoUpdate({
          target: doctorProfile.userId,
          set: { workInjuryFirstNumber: primoNumero },
        }),
    );
    return settings(actor);
  }

  // ---------------------------------------------------------- invio dal programma all'INAIL (D319)

  interface InailSession {
    /** Il codice fiscale con cui il medico è entrato: è l'utente del tracciamento. */
    fiscalCode: string;
    voucher: string;
    tokenTs: string;
    expiresAt: number;
    roles: InailRole[];
    /** Il profilo scelto dal medico, uguale a uno del Token TS. */
    role: string | null;
  }

  /**
   * Le sessioni dell'INAIL dei medici, solo nella memoria del servizio: il voucher vale un'ora e
   * non entra mai nel database, nel registro o nelle risposte. Se il servizio riparte, il medico la
   * riapre con un codice nuovo.
   */
  const sessions = new Map<string, InailSession>();

  function inailOf(): NonNullable<WorkInjuryDeps['inail']> {
    if (!deps.inail)
      throw new HttpError(
        503,
        'L’invio dal programma all’INAIL non è configurato: usa il file per l’INAIL',
      );
    return deps.inail;
  }

  function credentialsOf(): NonNullable<WorkInjuryDeps['credentials']> {
    if (!deps.credentials)
      throw new HttpError(503, 'Le credenziali dei servizi non sono configurate');
    return deps.credentials;
  }

  function liveSession(userId: string): InailSession | null {
    const s = sessions.get(userId);
    if (!s) return null;
    if (s.expiresAt <= now().getTime()) {
      sessions.delete(userId);
      return null;
    }
    return s;
  }

  /** Lo stato della sessione per la pagina: mai il voucher o il Token TS. */
  function sessionView(userId: string) {
    const s = liveSession(userId);
    return {
      configurato: Boolean(deps.inail),
      ambiente: deps.inail?.gateway.environment ?? null,
      attiva: Boolean(s),
      scade: s ? new Date(s.expiresAt).toISOString() : null,
      profili: (s?.roles ?? []).map((r) => ({ valore: r.value, etichetta: inailRoleLabel(r) })),
      profilo: s?.role ?? null,
    };
  }

  async function logSession(
    actor: Actor,
    outcome: 'consentito' | 'negato',
    details: Record<string, unknown>,
  ) {
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: null,
      action: 'sessione_inail',
      outcome,
      workstation: actor.workstation,
      details,
    });
  }

  async function signerOf(actor: Actor) {
    doctorOnly(actor);
    const doctor = await doctorOf(actor.userId);
    if (!doctor.fiscalCode)
      throw new HttpError(422, 'Manca il codice fiscale del medico nel suo profilo');
    return doctor;
  }

  function inailSession(actor: Actor) {
    doctorOnly(actor);
    return sessionView(actor.userId);
  }

  /**
   * Passo 1: l'ID-SESSIONE del Sistema TS per l'INAIL, con utente, password e PIN del medico. Arriva
   * per email; nel simulatore e nell'ambiente di prova anche nella risposta, come nel Sistema TS
   * di prova, perché si possa provare (in produzione mai).
   */
  async function requestInailCode(actor: Actor) {
    const inail = inailOf();
    const doctor = await signerOf(actor);
    const auth = await credentialsOf().authFor(actor.userId, 'certificato_infortunio');
    const r = await inail.gateway.requestSessionCode({ auth, fiscalCode: doctor.fiscalCode });
    if (r.outcome === 'unreachable') throw new HttpError(503, r.message);
    if (r.outcome === 'rejected') {
      if (r.authProblem === 'credentials')
        await credentialsOf().authRefused(
          actor,
          'certificato_infortunio',
          'credentials',
          `${r.code}: ${r.message}`,
        );
      await logSession(actor, 'negato', { passo: 'codice', codice: r.code });
      throw new HttpError(
        422,
        `${r.message}. Controlla utente, password e PIN del Sistema TS in «Credenziali dei servizi».`,
        { codice: 'CREDENZIALI_RIFIUTATE', servizio: 'sistema-ts' },
      );
    }
    await logSession(actor, 'consentito', { passo: 'codice' });
    return {
      inviato: true,
      codiceDiProva: inail.gateway.environment === 'production' ? null : r.testCode,
    };
  }

  /** Passi 2 e 3: con il codice, il Token TS e il voucher. Una sessione nuova chiude la vecchia. */
  async function openInailSession(actor: Actor, body: unknown) {
    const inail = inailOf();
    const { codice } = sessionCodeBody.parse(body ?? {});
    const doctor = await signerOf(actor);
    const auth = await credentialsOf().authFor(actor.userId, 'certificato_infortunio');
    const r = await inail.gateway.openSession({
      auth,
      fiscalCode: doctor.fiscalCode,
      sessionCode: codice,
    });
    if (r.outcome === 'unreachable') throw new HttpError(503, r.message);
    if (r.outcome === 'rejected') {
      // Un codice sbagliato non tocca il codice di sessione delle ricette: è un altro.
      if (r.authProblem === 'credentials')
        await credentialsOf().authRefused(
          actor,
          'certificato_infortunio',
          'credentials',
          `${r.code}: ${r.message}`,
        );
      await logSession(actor, 'negato', { passo: 'apertura', codice: r.code });
      throw new HttpError(
        422,
        r.authProblem === 'session'
          ? `${r.message}: chiedi un codice nuovo`
          : `${r.message}. Controlla utente, password e PIN del Sistema TS in «Credenziali dei servizi».`,
        r.authProblem === 'session'
          ? { codice: 'CODICE_INAIL' }
          : { codice: 'CREDENZIALI_RIFIUTATE', servizio: 'sistema-ts' },
      );
    }
    const old = sessions.get(actor.userId);
    if (old) await inail.gateway.revoke({ voucher: old.voucher, tokenTs: old.tokenTs });
    sessions.set(actor.userId, {
      fiscalCode: doctor.fiscalCode,
      voucher: r.voucher,
      tokenTs: r.tokenTs,
      expiresAt: Date.parse(r.expiresAt),
      roles: r.roles,
      role: r.roles.length === 1 ? r.roles[0]!.value : null,
    });
    await logSession(actor, 'consentito', {
      passo: 'apertura',
      scade: r.expiresAt,
      profili: r.roles.length,
    });
    return sessionView(actor.userId);
  }

  /** Il profilo con cui il medico manda i certificati: uno di quelli del Token TS. */
  function chooseInailRole(actor: Actor, body: unknown) {
    doctorOnly(actor);
    const s = liveSession(actor.userId);
    if (!s) throw new HttpError(409, 'La sessione con l’INAIL non è aperta');
    const { profilo } = roleBody.parse(body ?? {});
    if (!s.roles.some((r) => r.value === profilo))
      throw new HttpError(400, 'Il profilo non è fra quelli che il Sistema TS dà al medico');
    s.role = profilo;
    return sessionView(actor.userId);
  }

  /** Passo 5: il voucher si revoca e la sessione si chiude. */
  async function closeInailSession(actor: Actor) {
    doctorOnly(actor);
    const s = sessions.get(actor.userId);
    sessions.delete(actor.userId);
    if (s && deps.inail) {
      const r = await deps.inail.gateway.revoke({ voucher: s.voucher, tokenTs: s.tokenTs });
      await logSession(actor, 'consentito', { passo: 'chiusura', revoca: r.outcome });
    }
    return sessionView(actor.userId);
  }

  const seconds = (ms: number) => {
    const n = Math.max(1, Math.round(ms / 1000));
    return `${n} ${n === 1 ? 'secondo' : 'secondi'}`;
  };

  /** L'invio con il suo tempo massimo: oltre, nessuna risposta in tempo. */
  async function sendInTime(
    run: () => Promise<InailSendResult>,
    ms: number,
  ): Promise<InailSendResult> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        run(),
        new Promise<InailSendResult>((resolve) => {
          timer = setTimeout(
            () =>
              resolve({
                outcome: 'timeout',
                message: `Nessuna risposta dell’INAIL in ${seconds(ms)}`,
              }),
            ms,
          );
        }),
      ]);
    } catch (err) {
      return { outcome: 'unreachable', message: `Errore dell’adattatore: ${String(err)}` };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Passo 4: un certificato all'INAIL dal programma. Prima i controlli del file; poi il certificato
   * passa «in invio» con l'ora di partenza, e l'esito si scrive solo se è ancora quell'invio. Accettato:
   * il protocollo, l'identificativo e la sede dell'INAIL, gli avvisi. Rifiutato: i codici dell'INAIL,
   * in chiaro con la codifica ufficiale; il medico corregge e rimanda. Rete o tempo: si riprova.
   * Voucher scaduto o profilo non ammesso: la sessione si chiude e si riapre.
   */
  async function sendToInail(actor: Actor, id: string, from: { address?: string } = {}) {
    const inail = inailOf();
    const c = await load(id, actor.studioId);
    await guardOwn(actor, c, 'invio_certificato_infortunio');
    const s = liveSession(actor.userId);
    if (!s)
      throw new HttpError(422, 'Apri la sessione con l’INAIL: il codice arriva per email', {
        codice: 'SESSIONE_INAIL',
      });
    if (!s.role)
      throw new HttpError(422, 'Scegli il profilo con cui mandare i certificati all’INAIL', {
        codice: 'PROFILO_INAIL',
      });
    check(c, 'start_sending');
    const doctor = await signerOf(actor);
    const input = inputOf(c, doctor);
    const { issues } = await issuesOf(input);
    if (issues.length)
      throw new HttpError(422, 'Ci sono problemi da correggere prima dell’invio', {
        problemi: issues,
      });
    const startedAt = now();
    const claimed = await withActor(db, actor.userId, (tx) =>
      tx
        .update(workInjuryCertificate)
        .set({
          status: 'sending',
          sendStartedAt: startedAt,
          // Il medico come parte: copie e risposta restano con lui anche se il profilo cambia.
          content: { ...(c.content as Content), doctor },
          updatedAt: startedAt,
        })
        .where(and(eq(workInjuryCertificate.id, c.id), eq(workInjuryCertificate.status, c.status)))
        .returning({ id: workInjuryCertificate.id }),
    );
    if (!claimed.length)
      throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    const request = cmiRequestOf(input);
    const tracking = inailTracking({
      software: inail.software,
      fiscalCode: s.fiscalCode,
      role: s.role,
      hostname: actor.workstation ?? 'servizio',
      address: from.address ?? '',
      audience: inail.gateway.endpoint,
      now: startedAt,
    });
    const started = Date.now();
    const result = await sendInTime(
      () => inail.gateway.send({ voucher: s.voucher, tracking, request }),
      inail.timeoutMs ?? INAIL_TIMEOUT_MS,
    );
    const response = 'response' in result ? result.response : null;
    await db.insert(workInjurySubmission).values({
      certificateId: c.id,
      userId: actor.userId,
      environment: inail.gateway.environment,
      request,
      tracking,
      response: 'raw' in result ? result.raw : null,
      outcome: result.outcome,
      errorCodes: response?.errors.length ? response.errors : null,
      errorMessage: 'message' in result ? result.message : null,
      durationMs: Date.now() - started,
    });
    if (result.outcome === 'auth') sessions.delete(actor.userId);
    const kind: WorkInjuryErrorKind | null =
      result.outcome === 'accepted' ? null : result.outcome === 'auth' ? 'auth' : result.outcome;
    const accepted = result.outcome === 'accepted' ? result.response : null;
    const applied = await withActor(db, actor.userId, (tx) =>
      tx
        .update(workInjuryCertificate)
        .set(
          accepted
            ? {
                status: 'sent',
                protocol: accepted.protocollo,
                sentOn: cmiDateToIso(accepted.dataInvio) ?? today(),
                inailCertificateId: accepted.idCertificato,
                inailOffice: accepted.sedeInail,
                sentChannel: 'servizio',
                protocolRecordedAt: now(),
                protocolRecordedBy: actor.userId,
                lastErrorKind: null,
                lastErrors: null,
                lastErrorMessage: null,
                lastWarnings: accepted.warnings.length ? accepted.warnings : null,
                updatedAt: now(),
              }
            : {
                status: 'error',
                lastErrorKind: kind,
                lastErrors: response?.errors.length ? response.errors : null,
                lastErrorMessage: 'message' in result ? result.message : null,
                lastWarnings: response?.warnings.length ? response.warnings : null,
                updatedAt: now(),
              },
        )
        .where(
          and(
            eq(workInjuryCertificate.id, c.id),
            eq(workInjuryCertificate.status, 'sending'),
            eq(workInjuryCertificate.sendStartedAt, startedAt),
          ),
        )
        .returning(),
    );
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: c.patientId,
      action: 'invio_certificato_infortunio',
      outcome: accepted ? 'riuscito' : 'fallito',
      workstation: actor.workstation,
      details: {
        certificato: c.id,
        esito: result.outcome,
        ...(accepted ? { protocollo: accepted.protocollo } : {}),
        ...(response?.errors.length ? { codici: response.errors } : {}),
      },
    });
    // Se intanto il medico ha segnato l'esito a mano, la risposta resta fra gli invii e basta.
    const row = applied[0] ?? (await load(id, actor.studioId));
    return view(row, doctor);
  }

  /**
   * Un invio rimasto senza risposta per più di INTERRUPTED_SEND_AFTER_MINUTES che il medico segna
   * come non arrivato: si può rimandare. Se invece è arrivato, il medico segna il protocollo.
   */
  async function settleNotArrived(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guardOwn(actor, c, 'esito_invio_infortunio');
    if (!interrupted(c))
      throw new HttpError(
        409,
        `Si segna solo un invio all’INAIL rimasto senza risposta per più di ${INTERRUPTED_SEND_AFTER_MINUTES} minuti`,
      );
    const to = check(c, 'settle_not_arrived');
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(workInjuryCertificate)
        .set({
          status: to,
          lastErrorKind: 'timeout',
          lastErrors: null,
          lastErrorMessage: 'Segnato dal medico come non arrivato: nessuna risposta dell’INAIL',
          updatedAt: now(),
        })
        .where(
          and(
            eq(workInjuryCertificate.id, c.id),
            eq(workInjuryCertificate.status, 'sending'),
            eq(workInjuryCertificate.sendStartedAt, c.sendStartedAt!),
          ),
        )
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!, await doctorOf(c.doctorUserId));
  }

  return {
    list,
    get,
    create,
    update,
    checkOnly,
    prepareFile,
    downloadFile,
    files,
    recordProtocol,
    reopen,
    discard,
    pending,
    settings,
    saveSettings,
    printout,
    inailSession,
    requestInailCode,
    openInailSession,
    chooseInailRole,
    closeInailSession,
    sendToInail,
    settleNotArrived,
  };
}
