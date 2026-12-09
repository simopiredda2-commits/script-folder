import {
  art139Due,
  can as allowed,
  municipalityAt,
  WORK_SECTOR_LABELS,
  checkOccupationalDisease,
  checkOccupationalDiseaseTables,
  INSURED_KINDS,
  italianDate,
  OCCUPATIONAL_DISEASE_LISTS,
  OCCUPATIONAL_DISEASE_MAX_DISEASES,
  OCCUPATIONAL_DISEASE_MAX_PREVIOUS,
  OCCUPATIONAL_DISEASE_STATUS_LABELS,
  OCCUPATIONAL_DISEASE_TYPE_LABELS,
  OCCUPATIONAL_DISEASE_TYPES,
  occupationalDiseaseDeadline,
  occupationalDiseaseTransition,
  WORK_SECTORS,
  workInjuryDeadlineState,
  type OccupationalDiseaseEvent,
  type OccupationalDiseaseInput,
  type OccupationalDiseaseStatus,
  type OccupationalDiseaseType,
  type WorkInjuryIssue,
} from '@mmg/domain';
import { and, asc, desc, eq, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { logAccess, type AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { doctorProfile, occupationalDiseaseCertificate, patient } from '../db/schema';
import { withActor } from '../db/tx';
import { HttpError } from '../http/errors';
import { guardPatient } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import type { ReferenceData } from '../reference/lookup';
import { recordedWork, type RecordedWork } from '../clinical/work';
import { renderTemplatePdf } from '../templates/pdf';
import { doctorPrintLayout } from '../templates/service';
import { NO_NAMES, type InailNames } from '../work-injury/printout';
import {
  inailStudioTown,
  inailWorkerBody,
  inailWorkerProposal,
  prognosisBody,
} from '../work-injury/service';
import { schedaParagraphs, issuePlace } from './scheda';

/**
 * Certificato medico di malattia professionale all'INAIL (D320). Il medico lo scrive nella
 * cartella, il programma lo controlla con le regole del servizio online dell'INAIL e del Mod. 5 SS
 * bis e, con le tabelle importate, i codici dei comuni e quelli dell'elenco dell'art. 139; poi
 * prepara la scheda con i dati nell'ordine del servizio online, dove il medico lo compila con le
 * sue credenziali, e registra il numero che l'INAIL gli dà. Il certificato contiene la diagnosi:
 * solo il medico, con il registro degli accessi.
 */

type Row = typeof occupationalDiseaseCertificate.$inferSelect;
type PatientRow = typeof patient.$inferSelect;
/** Il certificato senza tipo e data del rilascio, che stanno nelle colonne. */
type Content = Omit<OccupationalDiseaseInput, 'type' | 'issueDate'>;

export interface OccupationalDiseaseDeps {
  db: Database;
  /** Tabelle dell'INAIL, comuni ed elenco dell'art. 139: proposte, controlli e nomi. */
  reference?: Pick<
    ReferenceData,
    | 'inailTables'
    | 'inailBirthPlace'
    | 'inailActiveMunicipalities'
    | 'inailMunicipalityCodes'
    | 'inailNationNames'
    | 'occupationalDiseasesByCode'
  >;
  now?: () => Date;
}

// --------------------------------------------------------------------------- corpo delle richieste

const LONG = 2000;
const str = (max: number) => z.string().max(max);
const opt = (max: number) => z.string().max(max).nullish();
const optDay = z.iso.date().nullish();
const listEnum = z.enum(OCCUPATIONAL_DISEASE_LISTS);
const employerBody = z.strictObject({
  name: str(200),
  from: optDay,
  to: optDay,
  street: opt(200),
  number: opt(20),
  postalCode: opt(10),
  istatCode: opt(10),
  sector: z.enum(WORK_SECTORS).nullish(),
  subsector: opt(300),
  task: opt(300),
});
const workplaceBody = z.strictObject({
  street: opt(200),
  number: opt(20),
  postalCode: opt(10),
  istatCode: opt(10),
  asl: opt(10),
});
const previousBody = z.strictObject({
  from: opt(7),
  to: opt(7),
  employer: str(200),
  town: opt(200),
  sector: opt(300),
  risk: opt(LONG),
  task: opt(300),
});
const diseaseBody = z.strictObject({
  inList: z.boolean(),
  list: listEnum.nullish(),
  code: opt(20),
  description: str(LONG),
  icd10: opt(60),
  firstDiagnosisDate: str(10),
});
/**
 * Il certificato come lo vuole il dominio (packages/domain, `OccupationalDiseaseInput`), senza il
 * medico, che il programma prende dal suo profilo. Una bozza può essere incompleta: i controlli
 * dicono che cosa manca.
 */
const contentBody = z.strictObject({
  issueIstat: str(10),
  worker: inailWorkerBody,
  deathDate: optDay,
  autopsy: z.boolean().nullish(),
  work: z.strictObject({
    currentlyWorking: z.boolean(),
    insuredKind: z.enum(INSURED_KINDS),
    insuredOther: opt(300),
    last: employerBody,
    workplace: workplaceBody.nullish(),
    lastIsCausing: z.boolean(),
    causing: employerBody.nullish(),
    otherCompany: z
      .strictObject({ name: str(200), istatCode: opt(10), postalCode: opt(10) })
      .nullish(),
    risk: str(LONG),
    riskList: listEnum.nullish(),
    previous: z.array(previousBody).max(OCCUPATIONAL_DISEASE_MAX_PREVIOUS),
  }),
  diseases: z.array(diseaseBody).max(OCCUPATIONAL_DISEASE_MAX_DISEASES),
  leftWorkDate: optDay,
  prognosis: prognosisBody,
  anamnesis: z.strictObject({
    remote: opt(LONG),
    priorSequelae: z.boolean().nullish(),
    priorSequelaeNotes: opt(LONG),
    civilInvalid: z.boolean().nullish(),
    inpsInvalid: z.boolean().nullish(),
    otherInvalidity: opt(LONG),
    recent: opt(LONG),
  }),
  objectiveExam: opt(LONG),
  specialistExams: opt(LONG),
  therapy: opt(LONG),
  permanentDisabilityPresumed: z.boolean().nullish(),
  hospital: opt(LONG),
  doctorNotes: opt(LONG),
});
const typeBody = z.enum(OCCUPATIONAL_DISEASE_TYPES);
const createBody = z
  .strictObject({ tipo: typeBody.optional(), continuaDa: z.uuid().optional() })
  .optional();
const updateBody = z.strictObject({
  tipo: typeBody.optional(),
  dataRilascio: z.iso.date().optional(),
  certificato: contentBody.optional(),
});
const protocolBody = z.strictObject({
  numero: z.string().trim().min(1).max(60),
  inviatoIl: z.iso.date(),
});
const discardBody = z.strictObject({ motivo: z.string().trim().min(3).max(500) });
const art139Body = z.strictObject({
  inviataIl: z.iso.date(),
  destinatari: z.string().trim().min(3).max(500),
});

/** Un testo vuoto come null, per le parti facoltative della bozza. */
const orNull = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

/** Il contenuto senza il medico, come lo scrive la pagina. */
function withoutDoctor(content: Content): Omit<Content, 'doctor'> {
  const rest: Partial<Content> = { ...content };
  delete rest.doctor;
  return rest as Omit<Content, 'doctor'>;
}

/** Il certificato composto: colonne e contenuto, con il medico. */
function inputOf(c: Row, doctor: OccupationalDiseaseInput['doctor']): OccupationalDiseaseInput {
  return {
    ...(c.content as Content),
    doctor,
    type: c.type as OccupationalDiseaseType,
    issueDate: c.issueDate,
  };
}

// --------------------------------------------------------------------------- servizio

export function createOccupationalDiseaseService(deps: OccupationalDiseaseDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const today = () => studioDate(now());

  async function load(id: string, studioId: string): Promise<Row> {
    const [row] = await db
      .select({ c: occupationalDiseaseCertificate })
      .from(occupationalDiseaseCertificate)
      .innerJoin(patient, eq(patient.id, occupationalDiseaseCertificate.patientId))
      .where(and(eq(occupationalDiseaseCertificate.id, id), eq(patient.studioId, studioId)));
    if (!row) throw new HttpError(404, 'Certificato di malattia professionale non trovato');
    return row.c;
  }

  /** Il certificato contiene la diagnosi: solo il medico, con il registro degli accessi. */
  const guard = (actor: Actor, patientId: string, act: AccessAction) =>
    guardPatient(db, actor, patientId, 'certificate.sign_send', act);

  /**
   * Il certificato è del medico che lo ha scritto: sue le credenziali con cui lo compila sul
   * servizio online dell'INAIL. Gli altri medici dell'archivio lo leggono, non lo cambiano: il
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
      throw new HttpError(
        403,
        'Il certificato di malattia professionale è del medico che lo ha scritto',
      );
    }
    return guard(actor, c.patientId, act);
  }

  const dueOf = (c: Row) => art139Due(c.content as Content);
  const can = (c: Row, event: OccupationalDiseaseEvent) =>
    occupationalDiseaseTransition(c.status, event, { art139Due: dueOf(c) });

  function check(c: Row, event: OccupationalDiseaseEvent): OccupationalDiseaseStatus {
    const r = can(c, event);
    if (!r.ok) throw new HttpError(409, r.reason);
    return r.to;
  }

  async function doctorOf(userId: string): Promise<OccupationalDiseaseInput['doctor']> {
    const [p] = await db.select().from(doctorProfile).where(eq(doctorProfile.userId, userId));
    return {
      fiscalCode: p?.fiscalCode ?? '',
      lastName: p?.lastName ?? '',
      firstName: p?.firstName ?? '',
    };
  }

  function view(c: Row, doctor: OccupationalDiseaseInput['doctor']) {
    const content = c.content as Content;
    const due = dueOf(c);
    return {
      id: c.id,
      pazienteId: c.patientId,
      medicoId: c.doctorUserId,
      stato: c.status,
      etichettaStato: OCCUPATIONAL_DISEASE_STATUS_LABELS[c.status],
      tipo: c.type,
      etichettaTipo: OCCUPATIONAL_DISEASE_TYPE_LABELS[c.type as OccupationalDiseaseType],
      dataRilascio: c.issueDate,
      /** Termine: le 24 del giorno dopo la prima assistenza (circolari INAIL 10/2016 e 25/2022). */
      termine: {
        il: occupationalDiseaseDeadline(c.issueDate),
        stato: c.status === 'draft' ? workInjuryDeadlineState(c.issueDate, today()) : null,
      },
      certificato: withoutDoctor(content),
      // Il medico del profilo finché è una bozza; dall'invio, quello fissato con il numero.
      medico: c.status === 'sent' ? content.doctor : doctor,
      primoId: c.firstId,
      numero: c.protocol,
      inviatoIl: c.sentOn,
      scarto: c.discardedAt ? { il: c.discardedAt, motivo: c.discardReason } : null,
      modificabile: can(c, 'edit').ok,
      scartabile: can(c, 'discard').ok,
      numeroDaSegnare: can(c, 'record_protocol').ok,
      continuabile: c.status === 'sent',
      /**
       * La denuncia dell'art. 139 all'ASL e all'Ispettorato del lavoro: dovuta con una malattia
       * dell'elenco, da registrare dopo l'invio (circolare INAIL n. 10 del 2016, § 6).
       */
      denuncia139: {
        dovuta: due,
        registrabile: can(c, 'record_art139').ok,
        inviataIl: c.art139SentOn,
        destinatari: c.art139Recipients,
      },
    };
  }

  /** I certificati del paziente, dal più recente. */
  async function list(actor: Actor, patientId: string) {
    await guard(actor, patientId, 'lettura_certificati_malattia_professionale');
    const rows = await db
      .select()
      .from(occupationalDiseaseCertificate)
      .where(eq(occupationalDiseaseCertificate.patientId, patientId))
      .orderBy(
        desc(occupationalDiseaseCertificate.issueDate),
        desc(occupationalDiseaseCertificate.createdAt),
      );
    const doctors = new Map<string, OccupationalDiseaseInput['doctor']>();
    for (const id of new Set(rows.map((r) => r.doctorUserId))) doctors.set(id, await doctorOf(id));
    return { certificati: rows.map((r) => view(r, doctors.get(r.doctorUserId)!)) };
  }

  async function get(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'lettura_certificati_malattia_professionale');
    return view(c, await doctorOf(c.doctorUserId));
  }

  /**
   * La bozza proposta dalla cartella: lavoratore come per l'infortunio, comune del rilascio dallo
   * studio. Il lavoro dalle voci «Lavoro ed esposizioni» (D420): l'attività in corso, o la più
   * recente, è l'ultimo datore; le altre sono le attività precedenti, per mesi, fino a sei, con le
   * esposizioni come rischio dell'attività. Il rischio per la patologia resta al medico. Senza
   * voci, la mansione dalla professione. Il resto lo scrive il medico.
   */
  async function proposal(
    p: PatientRow,
    studioId: string,
    reservedAllowed: boolean,
  ): Promise<Content> {
    const t = today();
    const [current, ...before] = await recordedWork(db, p.id, reservedAllowed);
    const earlier = before.slice(0, OCCUPATIONAL_DISEASE_MAX_PREVIOUS);
    const codes = earlier.flatMap((w) => (w.istatCode ? [w.istatCode] : []));
    const tables =
      codes.length && deps.reference
        ? await deps.reference.inailTables({ istat: codes, nations: [] }, t)
        : undefined;
    const townOf = (w: RecordedWork) =>
      (w.istatCode && tables
        ? municipalityAt(tables.municipalities(w.istatCode), w.to ?? t)?.name
        : null) ?? null;
    return {
      issueIstat: await inailStudioTown(db, deps.reference, studioId, t),
      worker: await inailWorkerProposal(p, deps.reference, t),
      work: current
        ? {
            currentlyWorking: current.to === null,
            insuredKind: current.insuredKind ?? 'dipendente',
            insuredOther: current.insuredKind === 'altro' ? current.insuredOther : null,
            last: {
              name: current.employer,
              from: current.from,
              to: current.to,
              street: current.street,
              number: current.number,
              postalCode: current.postalCode,
              istatCode: current.istatCode,
              sector: current.sector ?? null,
              subsector: current.subsector,
              task: current.task ?? orNull(p.occupation),
            },
            lastIsCausing: true,
            // Il rischio per la patologia è l'agente della malattia: arriva dall'elenco con la
            // malattia, o lo scrive il medico. Quale esposizione l'abbia causata non lo sceglie il
            // programma (D420).
            risk: '',
            previous: earlier.map((w) => ({
              from: w.from?.slice(0, 7) ?? null,
              to: w.to?.slice(0, 7) ?? null,
              employer: w.employer,
              town: townOf(w),
              sector: w.sector ? WORK_SECTOR_LABELS[w.sector] : null,
              risk: w.exposures,
              task: w.task,
            })),
          }
        : {
            currentlyWorking: true,
            insuredKind: 'dipendente',
            last: { name: '', task: orNull(p.occupation) },
            lastIsCausing: true,
            risk: '',
            previous: [],
          },
      diseases: [],
      prognosis: { kind: 'none' },
      anamnesis: {},
      doctor: { fiscalCode: '', lastName: '', firstName: '' },
    };
  }

  async function create(actor: Actor, patientId: string, body: unknown) {
    const { patient: p, context } = await guard(
      actor,
      patientId,
      'bozza_certificato_malattia_professionale',
    );
    const b = createBody.parse(body ?? undefined) ?? {};
    let content: Content;
    let type: OccupationalDiseaseType = b.tipo ?? 'primo';
    let firstId: string | null = null;
    if (b.continuaDa) {
      const prev = await load(b.continuaDa, actor.studioId);
      if (prev.patientId !== patientId)
        throw new HttpError(400, 'Il certificato da continuare è di un altro paziente');
      if (prev.status !== 'sent')
        throw new HttpError(409, 'Si continua solo un certificato inviato all’INAIL');
      // La stessa malattia: lavoratore, lavoro e malattie come prima; la prognosi è nuova.
      content = { ...(prev.content as Content), prognosis: { kind: 'none' } };
      type = b.tipo && b.tipo !== 'primo' ? b.tipo : 'continuativo';
      firstId = prev.firstId ?? prev.id;
    } else
      content = await proposal(
        p,
        actor.studioId,
        allowed(actor, 'reserved.read', { ...context, now: now() }).allowed,
      );
    const [row] = await withActor(db, actor.userId, (tx) =>
      tx
        .insert(occupationalDiseaseCertificate)
        .values({
          patientId,
          archiveId: p.archiveId,
          doctorUserId: actor.userId,
          type,
          issueDate: today(),
          firstId,
          content,
          preparedBy: actor.userId,
        })
        .returning(),
    );
    return view(row!, await doctorOf(actor.userId));
  }

  async function update(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guardOwn(actor, c, 'modifica_certificato_malattia_professionale');
    const to = check(c, 'edit');
    const b = updateBody.parse(body ?? {});
    if (b.dataRilascio && b.dataRilascio > today())
      throw new HttpError(400, 'La data del rilascio non può essere dopo oggi');
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(occupationalDiseaseCertificate)
        .set({
          status: to,
          updatedAt: now(),
          ...(b.tipo ? { type: b.tipo } : {}),
          ...(b.dataRilascio ? { issueDate: b.dataRilascio } : {}),
          ...(b.certificato
            ? { content: { ...b.certificato, doctor: (c.content as Content).doctor } }
            : {}),
        })
        .where(
          and(
            eq(occupationalDiseaseCertificate.id, c.id),
            eq(occupationalDiseaseCertificate.status, c.status),
          ),
        )
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!, await doctorOf(c.doctorUserId));
  }

  /**
   * I controlli: quelli del manuale e del modulo; con le tabelle dell'INAIL quelli dei comuni; con
   * l'elenco dell'art. 139 in uso, che ogni codice scritto ci sia e con la stessa lista. Senza le
   * tabelle o l'elenco quei codici non si controllano, e lo si dice.
   */
  async function issuesOf(input: OccupationalDiseaseInput): Promise<{
    issues: WorkInjuryIssue[];
    warnings: string[];
  }> {
    const t = today();
    const issues = checkOccupationalDisease(input, { today: t });
    const warnings: string[] = [];
    const ref = deps.reference;
    const w = input.worker;
    const places = [w.birthPlace, w.residence?.place, w.domicile?.place, w.careDomicile?.place];
    const work = input.work;
    const tables = ref
      ? await ref.inailTables(
          {
            istat: [
              input.issueIstat,
              work?.last?.istatCode ?? '',
              work?.workplace?.istatCode ?? '',
              work?.causing?.istatCode ?? '',
              work?.otherCompany?.istatCode ?? '',
              ...places.map((p) => p?.istatCode ?? ''),
            ],
            nations: [w.citizenship, ...places.map((p) => p?.nation ?? '')],
          },
          t,
        )
      : undefined;
    if (tables) issues.push(...checkOccupationalDiseaseTables(input, tables));
    else
      warnings.push(
        'Le tabelle di decodifica dell’INAIL non sono nelle banche dati: comuni, ASL, CAP e nazioni non sono controllati',
      );
    const listed = (input.diseases ?? []).map((d, i) => ({ d, i })).filter(({ d }) => d.inList);
    if (listed.length) {
      let missingList = false;
      for (const { d, i } of listed) {
        const code = d.code?.trim() ?? '';
        if (!code) continue;
        const rows = ref ? await ref.occupationalDiseasesByCode(code, t) : undefined;
        if (rows === undefined) {
          missingList = true;
          continue;
        }
        const field = `diagnosi[${i}].codMalattia`;
        const label = input.diseases.length > 1 ? `Malattia ${i + 1}` : 'Malattia';
        if (!rows.length)
          issues.push({ field, message: `${label}: il codice ${code} non è nell’elenco in uso` });
      }
      if (missingList)
        warnings.push(
          'L’elenco delle malattie dell’art. 139 non è nelle banche dati: i codici dell’elenco non sono controllati',
        );
    }
    return { issues, warnings };
  }

  async function checkOnly(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'controllo_certificato_malattia_professionale');
    const { issues, warnings } = await issuesOf(inputOf(c, await doctorOf(c.doctorUserId)));
    return { problemi: issues, avvisi: warnings };
  }

  /**
   * Il numero che il servizio online dell'INAIL ha dato al certificato, e il giorno dell'invio. Il
   * certificato resta come il medico l'ha compilato, con il medico fissato.
   */
  async function recordProtocol(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guardOwn(actor, c, 'protocollo_certificato_malattia_professionale');
    const to = check(c, 'record_protocol');
    const b = protocolBody.parse(body ?? {});
    if (b.inviatoIl > today()) throw new HttpError(400, 'Il giorno dell’invio non dopo oggi');
    if (b.inviatoIl < c.issueDate)
      throw new HttpError(400, 'Il giorno dell’invio non prima del rilascio del certificato');
    const doctor = await doctorOf(c.doctorUserId);
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(occupationalDiseaseCertificate)
        .set({
          status: to,
          protocol: b.numero,
          sentOn: b.inviatoIl,
          protocolRecordedAt: now(),
          protocolRecordedBy: actor.userId,
          content: { ...(c.content as Content), doctor },
          updatedAt: now(),
        })
        .where(
          and(
            eq(occupationalDiseaseCertificate.id, c.id),
            eq(occupationalDiseaseCertificate.status, c.status),
          ),
        )
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!, doctor);
  }

  async function discard(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guardOwn(actor, c, 'scarto_certificato_malattia_professionale');
    const to = check(c, 'discard');
    const { motivo } = discardBody.parse(body ?? {});
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(occupationalDiseaseCertificate)
        .set({
          status: to,
          discardReason: motivo,
          discardedAt: now(),
          discardedBy: actor.userId,
          updatedAt: now(),
        })
        .where(
          and(
            eq(occupationalDiseaseCertificate.id, c.id),
            eq(occupationalDiseaseCertificate.status, c.status),
          ),
        )
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!, await doctorOf(c.doctorUserId));
  }

  /**
   * La denuncia dell'art. 139 all'ASL e all'Ispettorato del lavoro: il giorno e a chi. Resta del
   * medico anche con l'invio telematico (circolare INAIL n. 10 del 2016, § 6); il servizio online
   * dà il modulo 92 bis da scaricare dopo l'invio (manuale V1.1, § 4.6).
   */
  async function recordArt139(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guardOwn(actor, c, 'denuncia_art139_malattia_professionale');
    check(c, 'record_art139');
    const b = art139Body.parse(body ?? {});
    if (b.inviataIl > today()) throw new HttpError(400, 'Il giorno della denuncia non dopo oggi');
    if (c.sentOn && b.inviataIl < c.sentOn)
      throw new HttpError(400, 'La denuncia non prima dell’invio del certificato all’INAIL');
    const [row] = await withActor(db, actor.userId, (tx) =>
      tx
        .update(occupationalDiseaseCertificate)
        .set({
          art139SentOn: b.inviataIl,
          art139Recipients: b.destinatari,
          art139RecordedAt: now(),
          art139RecordedBy: actor.userId,
          updatedAt: now(),
        })
        .where(eq(occupationalDiseaseCertificate.id, c.id))
        .returning(),
    );
    return view(row!, await doctorOf(c.doctorUserId));
  }

  async function namesOf(input: OccupationalDiseaseInput): Promise<InailNames> {
    const ref = deps.reference;
    if (!ref) return NO_NAMES;
    const w = input.worker;
    const places = [w.birthPlace, w.residence?.place, w.domicile?.place, w.careDomicile?.place];
    const work = input.work;
    const istat = [
      input.issueIstat,
      work?.last?.istatCode ?? '',
      work?.workplace?.istatCode ?? '',
      work?.causing?.istatCode ?? '',
      work?.otherCompany?.istatCode ?? '',
      ...places.map((p) => p?.istatCode ?? ''),
    ];
    const nations = [w.citizenship, ...places.map((p) => p?.nation ?? '')];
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
   * La scheda per il servizio online dell'INAIL: i dati del certificato nell'ordine delle pagine
   * del servizio (manuale V1.1, § 4.1–4.5), con i problemi ancora aperti in testa. Si stampa da
   * una bozza, per compilarlo, e dopo l'invio, con il numero dell'INAIL.
   */
  async function scheda(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'scheda_certificato_malattia_professionale');
    if (c.status === 'discarded') throw new HttpError(409, 'Il certificato è stato scartato');
    const doctor =
      c.status === 'sent' ? (c.content as Content).doctor : await doctorOf(c.doctorUserId);
    const input = inputOf(c, doctor);
    const names = await namesOf(input);
    const { issues } = c.status === 'draft' ? await issuesOf(input) : { issues: [] };
    const layout = await doctorPrintLayout(db, c.doctorUserId, actor.studioId);
    const place = issuePlace(input, names) || layout.place;
    const pdf = await renderTemplatePdf({
      title:
        'Certificato medico di malattia professionale – scheda per il servizio online dell’INAIL',
      paragraphs: schedaParagraphs(
        input,
        { status: c.status, protocol: c.protocol, sentOn: c.sentOn, issues },
        names,
      ),
      signature: null,
      layout,
      // La data del documento è quella del certificato: la stessa scheda dà lo stesso file.
      createdAt: new Date(`${c.issueDate}T12:00:00Z`),
      paper: 'A4',
      parts: {
        reference:
          'Art. 53 e art. 139 del DPR 1124/1965; d.lgs. 151/2015, art. 21; manuale INAIL «Certificati di malattia professionale online» V1.1',
        notes: [],
        placeDate: [place, italianDate(c.issueDate)].filter(Boolean).join(', '),
        otherSignatures: [],
      },
    });
    return { name: `malattia-professionale-${c.issueDate}`, pdf };
  }

  /**
   * Per Oggi: le bozze del medico con il termine, e i certificati inviati con una malattia
   * dell'elenco ancora senza la denuncia dell'art. 139. Nomi e date, senza la diagnosi.
   */
  async function pending(actor: Actor) {
    const t = occupationalDiseaseCertificate;
    const rows = await db
      .select({
        id: t.id,
        pazienteId: t.patientId,
        nome: patient.firstName,
        cognome: patient.lastName,
        tipo: t.type,
        stato: t.status,
        dataRilascio: t.issueDate,
        inviatoIl: t.sentOn,
        content: t.content,
      })
      .from(t)
      .innerJoin(patient, eq(patient.id, t.patientId))
      .where(
        and(
          eq(patient.studioId, actor.studioId),
          eq(t.doctorUserId, actor.userId),
          or(eq(t.status, 'draft'), and(eq(t.status, 'sent'), isNull(t.art139SentOn))),
        ),
      )
      .orderBy(asc(t.issueDate), asc(patient.lastName), asc(patient.firstName));
    const day = today();
    const drafts = rows
      .filter((r) => r.stato === 'draft')
      .map(({ content: _content, ...r }) => ({
        ...r,
        etichettaTipo: OCCUPATIONAL_DISEASE_TYPE_LABELS[r.tipo as OccupationalDiseaseType],
        termine: occupationalDiseaseDeadline(r.dataRilascio),
        statoTermine: workInjuryDeadlineState(r.dataRilascio, day),
      }));
    const art139 = rows
      .filter((r) => r.stato === 'sent' && art139Due(r.content as Content))
      .map(({ content: _content, ...r }) => r);
    return { bozze: drafts, denunce139: art139 };
  }

  return {
    list,
    get,
    create,
    update,
    checkOnly,
    recordProtocol,
    discard,
    recordArt139,
    scheda,
    pending,
  };
}
