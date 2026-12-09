import {
  checkInfectiousDisease,
  INFECTIOUS_CASE_CLASSES,
  INFECTIOUS_DISEASE_STATUS_LABELS,
  INFECTIOUS_DOCTOR_ROLE,
  INFECTIOUS_SENDING_MEANS,
  INFECTIOUS_SENDING_MEANS_LABELS,
  INFECTIOUS_TEXT_MAX,
  infectiousDeadline,
  infectiousDeadlineState,
  infectiousDiseaseTransition,
  italianDate,
  romeDay,
  type InfectiousDiseaseEvent,
  type InfectiousDiseaseInput,
  type InfectiousDiseasePatient,
  type InfectiousDiseaseStatus,
  type InfectiousSendingMeans,
  type WorkInjuryIssue,
} from '@mmg/domain';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { logAccess, type AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { doctorProfile, infectiousDiseaseReport, patient, studio } from '../db/schema';
import { withActor } from '../db/tx';
import { HttpError } from '../http/errors';
import { guardPatient } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import type { ReferenceData } from '../reference/lookup';
import { studioPackage } from '../regions/region';
import { renderTemplatePdf } from '../templates/pdf';
import { doctorPrintLayout } from '../templates/service';
import { noticeDay, noticeParagraphs, reportParagraphs } from './printout';

/**
 * Segnalazione di malattia infettiva all'ASL (DM 7 marzo 2022, art. 4 e 5; D426). Il medico la
 * scrive nella cartella, con la malattia dall'elenco dell'allegato A o fuori elenco; il programma
 * la controlla, dà il termine di 12 o 48 ore da quando il caso è stato rilevato e prepara la
 * scheda con i dati dell'allegato B e l'informativa dell'allegato C. Il medico la manda alla
 * struttura preposta dell'ASL con il mezzo che l'ASL indica, e qui registra quando, come e a chi:
 * il programma non la manda. Contiene la diagnosi: solo il medico, con il registro degli accessi.
 */

type Row = typeof infectiousDiseaseReport.$inferSelect;
type PatientRow = typeof patient.$inferSelect;
/** La segnalazione senza l'istante del rilevamento, che sta nella colonna. */
type Content = Omit<InfectiousDiseaseInput, 'detectedAt'>;
type Doctor = InfectiousDiseaseInput['doctor'];

export interface InfectiousDiseaseDeps {
  db: Database;
  /** L'elenco delle malattie dell'allegato A: la malattia scelta si prende da lì. */
  reference?: Pick<ReferenceData, 'infectiousDiseaseByPremalCode'>;
  now?: () => Date;
}

/** Un minuto di tolleranza fra l'orologio della postazione e quello del servizio. */
const CLOCK_SLACK_MS = 60_000;

/**
 * Il destinatario nelle parole del decreto (art. 4, c. 3), quando la regione dello studio non ne dà
 * il nome nel suo pacchetto.
 */
export const NATIONAL_RECIPIENT =
  'Struttura preposta dell’Azienda sanitaria competente per territorio';

// --------------------------------------------------------------------------- corpo delle richieste

const LONG = INFECTIOUS_TEXT_MAX;
const opt = (max: number) => z.string().max(max).nullish();
const optDay = z.iso.date().nullish();
const diseaseBody = z.strictObject({
  listed: z.boolean(),
  premalCode: opt(10),
  icd9: opt(200),
  name: z.string().max(LONG),
  alert: z.boolean().nullable(),
});
const patientBody = z.strictObject({
  lastName: opt(200),
  firstName: opt(200),
  sex: z.enum(['M', 'F']).nullish(),
  birthDate: optDay,
  birthPlace: opt(200),
  fiscalCode: opt(16),
  otherId: opt(60),
  citizenship: opt(100),
  occupation: opt(300),
  residence: opt(300),
  residenceAsl: opt(200),
  domicile: opt(300),
  domicileAsl: opt(200),
  phone: opt(60),
});
/**
 * La segnalazione come la vuole il dominio (packages/domain, `InfectiousDiseaseInput`), senza
 * l'istante del rilevamento, che ha il suo campo, e senza il medico, che il programma prende dal
 * suo profilo. Una bozza può essere incompleta: i controlli dicono che cosa manca.
 */
const contentBody = z.strictObject({
  disease: diseaseBody.nullable(),
  caseClass: z.enum(INFECTIOUS_CASE_CLASSES).nullable(),
  outbreak: z.boolean().nullable(),
  patient: patientBody,
  symptomsOnset: optDay,
  symptomsPlace: opt(200),
  diagnosisDate: optDay,
  hospital: z.strictObject({
    admitted: z.boolean().nullish(),
    facility: opt(300),
    ward: opt(300),
    reason: opt(LONG),
    admittedOn: optDay,
    dischargedOn: optDay,
  }),
  clinicalInfo: opt(LONG),
  epidemiologicalInfo: opt(LONG),
  laboratory: z.strictObject({ kind: opt(LONG), sampleDate: optDay, detail: opt(LONG) }),
  notes: opt(LONG),
  notice: z.strictObject({
    given: z.boolean().nullish(),
    on: optDay,
    to: opt(300),
    reasonNot: opt(LONG),
    controller: opt(300),
    dpo: opt(300),
    dpoEmail: opt(200),
    contacts: opt(500),
  }),
});
const updateBody = z.strictObject({
  rilevatoIl: z.iso.datetime({ offset: true }).optional(),
  segnalazione: contentBody.optional(),
});
const sendingBody = z.strictObject({
  inviataIl: z.iso.datetime({ offset: true }),
  mezzo: z.enum(INFECTIOUS_SENDING_MEANS),
  destinatario: z.string().trim().min(3).max(300),
  nota: z.string().trim().max(500).optional(),
});
const discardBody = z.strictObject({ motivo: z.string().trim().min(3).max(500) });

/** Un testo vuoto come null. */
const orNull = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

/** La segnalazione come la scrive la pagina: i campi assenti come null. */
function contentOf(b: z.infer<typeof contentBody>, doctor: Doctor): Content {
  const p = b.patient;
  const h = b.hospital;
  const n = b.notice;
  return {
    disease: b.disease
      ? {
          listed: b.disease.listed,
          premalCode: orNull(b.disease.premalCode)?.toUpperCase() ?? null,
          icd9: orNull(b.disease.icd9),
          name: b.disease.name.trim(),
          alert: b.disease.alert,
        }
      : null,
    caseClass: b.caseClass,
    outbreak: b.outbreak,
    patient: {
      lastName: orNull(p.lastName),
      firstName: orNull(p.firstName),
      sex: p.sex ?? null,
      birthDate: p.birthDate ?? null,
      birthPlace: orNull(p.birthPlace),
      fiscalCode: orNull(p.fiscalCode)?.toUpperCase() ?? null,
      otherId: orNull(p.otherId),
      citizenship: orNull(p.citizenship),
      occupation: orNull(p.occupation),
      residence: orNull(p.residence),
      residenceAsl: orNull(p.residenceAsl),
      domicile: orNull(p.domicile),
      domicileAsl: orNull(p.domicileAsl),
      phone: orNull(p.phone),
    },
    symptomsOnset: b.symptomsOnset ?? null,
    symptomsPlace: orNull(b.symptomsPlace),
    diagnosisDate: b.diagnosisDate ?? null,
    hospital: {
      admitted: h.admitted ?? null,
      facility: orNull(h.facility),
      ward: orNull(h.ward),
      reason: orNull(h.reason),
      admittedOn: h.admittedOn ?? null,
      dischargedOn: h.dischargedOn ?? null,
    },
    clinicalInfo: orNull(b.clinicalInfo),
    epidemiologicalInfo: orNull(b.epidemiologicalInfo),
    laboratory: {
      kind: orNull(b.laboratory.kind),
      sampleDate: b.laboratory.sampleDate ?? null,
      detail: orNull(b.laboratory.detail),
    },
    notes: orNull(b.notes),
    notice: {
      given: n.given ?? null,
      on: n.given ? (n.on ?? null) : null,
      to: n.given ? orNull(n.to) : null,
      reasonNot: n.given === false ? orNull(n.reasonNot) : null,
      controller: orNull(n.controller),
      dpo: orNull(n.dpo),
      dpoEmail: orNull(n.dpoEmail),
      contacts: orNull(n.contacts),
    },
    doctor,
  };
}

/** Una segnalazione vuota: la base della proposta e dei dati scritti a metà. */
function emptyContent(): Content {
  return {
    disease: null,
    caseClass: null,
    outbreak: null,
    patient: {
      lastName: null,
      firstName: null,
      sex: null,
      birthDate: null,
      birthPlace: null,
      fiscalCode: null,
      otherId: null,
      citizenship: null,
      occupation: null,
      residence: null,
      residenceAsl: null,
      domicile: null,
      domicileAsl: null,
      phone: null,
    },
    symptomsOnset: null,
    symptomsPlace: null,
    diagnosisDate: null,
    hospital: {
      admitted: null,
      facility: null,
      ward: null,
      reason: null,
      admittedOn: null,
      dischargedOn: null,
    },
    clinicalInfo: null,
    epidemiologicalInfo: null,
    laboratory: { kind: null, sampleDate: null, detail: null },
    notes: null,
    notice: {
      given: null,
      on: null,
      to: null,
      reasonNot: null,
      controller: null,
      dpo: null,
      dpoEmail: null,
      contacts: null,
    },
    doctor: { lastName: '', firstName: '', role: '', phone: null, fax: null, email: null },
  };
}

/**
 * Il contenuto di una riga, con le parti che mancano vuote: una riga scritta da un'altra versione
 * del programma, o importata, si legge lo stesso.
 */
function contentOfRow(r: Row): Content {
  const c = (r.content ?? {}) as Partial<Content>;
  const e = emptyContent();
  return {
    ...e,
    ...c,
    patient: { ...e.patient, ...c.patient },
    hospital: { ...e.hospital, ...c.hospital },
    laboratory: { ...e.laboratory, ...c.laboratory },
    notice: { ...e.notice, ...c.notice },
    doctor: { ...e.doctor, ...c.doctor },
  };
}

/** La segnalazione senza il medico, come la scrive la pagina. */
function withoutDoctor(content: Content): Omit<Content, 'doctor'> {
  const rest: Partial<Content> = { ...content };
  delete rest.doctor;
  return rest as Omit<Content, 'doctor'>;
}

/** La segnalazione composta: colonna del rilevamento e contenuto, con il medico. */
function inputOf(r: Row, doctor: Doctor): InfectiousDiseaseInput {
  return { ...contentOfRow(r), detectedAt: r.detectedAt.toISOString(), doctor };
}

/** L'indirizzo di residenza scritto in una riga: via e numero, CAP, comune e provincia. */
function residenceOf(p: PatientRow): string | null {
  const street = [p.residenceStreet, p.residenceNumber].map(orNull).filter(Boolean).join(' ');
  const town = [p.residencePostalCode, p.residenceTown].map(orNull).filter(Boolean).join(' ');
  const where =
    town && orNull(p.residenceProvince) ? `${town} (${p.residenceProvince!.trim()})` : town;
  return [street, where].filter(Boolean).join(', ') || null;
}

/** Un codice STP o ENI al posto del codice fiscale: è il codice identificativo dello straniero. */
const FOREIGN_CODE = /^(?:STP|ENI)/i;

// --------------------------------------------------------------------------- servizio

export function createInfectiousDiseaseService(deps: InfectiousDiseaseDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const today = () => studioDate(now());

  async function load(id: string, studioId: string): Promise<Row> {
    const [row] = await db
      .select({ r: infectiousDiseaseReport })
      .from(infectiousDiseaseReport)
      .innerJoin(patient, eq(patient.id, infectiousDiseaseReport.patientId))
      .where(and(eq(infectiousDiseaseReport.id, id), eq(patient.studioId, studioId)));
    if (!row) throw new HttpError(404, 'Segnalazione di malattia infettiva non trovata');
    return row.r;
  }

  /** La segnalazione contiene la diagnosi: solo il medico, con il registro degli accessi. */
  const guard = (actor: Actor, patientId: string, act: AccessAction) =>
    guardPatient(db, actor, patientId, 'certificate.sign_send', act);

  /**
   * La segnalazione è del medico che l'ha scritta: è lui il segnalatore. Gli altri medici
   * dell'archivio la leggono, non la cambiano: il tentativo va nel registro come negato.
   */
  async function guardOwn(actor: Actor, r: Row, act: AccessAction) {
    if (r.doctorUserId !== actor.userId) {
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: r.patientId,
        action: act,
        outcome: 'negato',
        workstation: actor.workstation,
        details: { motivo: 'la segnalazione è di un altro medico', segnalazione: r.id },
      });
      throw new HttpError(403, 'La segnalazione è del medico che l’ha scritta');
    }
    return guard(actor, r.patientId, act);
  }

  const can = (r: Row, event: InfectiousDiseaseEvent) =>
    infectiousDiseaseTransition(r.status, event);

  function check(r: Row, event: InfectiousDiseaseEvent): InfectiousDiseaseStatus {
    const t = can(r, event);
    if (!t.ok) throw new HttpError(409, t.reason);
    return t.to;
  }

  /** Il medico segnalatore dal suo profilo: nome, telefono e posta elettronica. */
  async function doctorOf(userId: string): Promise<Doctor & { asl: string | null }> {
    const [p] = await db.select().from(doctorProfile).where(eq(doctorProfile.userId, userId));
    return {
      lastName: p?.lastName ?? '',
      firstName: p?.firstName ?? '',
      role: INFECTIOUS_DOCTOR_ROLE,
      phone: orNull(p?.phone),
      fax: null,
      email: orNull(p?.email) ?? orNull(p?.pec),
      asl: orNull(p?.asl),
    };
  }
  const plain = ({ asl: _asl, ...d }: Doctor & { asl: string | null }): Doctor => d;

  /**
   * Il destinatario proposto: il servizio che nomina il pacchetto della regione dello studio, con
   * l'ASL del medico; senza, le parole del decreto. Il medico lo cambia all'invio se serve.
   */
  async function recipientFor(studioId: string, asl: string | null): Promise<string> {
    const name = (await studioPackage(db, studioId))?.infectiousDiseaseRecipient;
    if (!name) return asl ? `${NATIONAL_RECIPIENT} (${asl})` : NATIONAL_RECIPIENT;
    return `${name} – ${asl ?? 'ASL competente per territorio'}`;
  }

  async function view(r: Row, studioId: string) {
    const content = contentOfRow(r);
    const profile = await doctorOf(r.doctorUserId);
    const detectedAt = r.detectedAt.toISOString();
    const deadline = infectiousDeadline(detectedAt, content.disease?.alert);
    return {
      id: r.id,
      pazienteId: r.patientId,
      medicoId: r.doctorUserId,
      stato: r.status,
      etichettaStato: INFECTIOUS_DISEASE_STATUS_LABELS[r.status],
      rilevatoIl: detectedAt,
      /**
       * Il termine: 12 ore con l'allerta, 48 senza, da quando il caso è stato rilevato (art. 5, c.
       * 1). Per una bozza a che punto è adesso; per una segnalazione inviata, se l'invio è stato
       * in tempo.
       */
      termine: {
        ore: deadline.hours,
        entro: deadline.by,
        stato:
          r.status === 'draft'
            ? infectiousDeadlineState(deadline, now())
            : r.status === 'sent' && r.sentAt
              ? infectiousDeadlineState(deadline, r.sentAt)
              : null,
      },
      segnalazione: withoutDoctor(content),
      // Il medico del profilo finché è una bozza; dall'invio, quello fissato con l'invio.
      medico: r.status === 'sent' ? content.doctor : plain(profile),
      destinatarioProposto: await recipientFor(studioId, profile.asl),
      invio:
        r.status === 'sent' && r.sentAt
          ? {
              il: r.sentAt.toISOString(),
              mezzo: r.sentMeans as InfectiousSendingMeans,
              etichettaMezzo:
                INFECTIOUS_SENDING_MEANS_LABELS[r.sentMeans as InfectiousSendingMeans],
              destinatario: r.recipient,
              nota: r.sentNote,
            }
          : null,
      scarto: r.discardedAt ? { il: r.discardedAt.toISOString(), motivo: r.discardReason } : null,
      modificabile: can(r, 'edit').ok,
      scartabile: can(r, 'discard').ok,
      inviabile: can(r, 'record_sending').ok,
    };
  }

  /** Le segnalazioni del paziente, dalla più recente. */
  async function list(actor: Actor, patientId: string) {
    await guard(actor, patientId, 'lettura_segnalazioni_malattia_infettiva');
    const rows = await db
      .select()
      .from(infectiousDiseaseReport)
      .where(eq(infectiousDiseaseReport.patientId, patientId))
      .orderBy(desc(infectiousDiseaseReport.detectedAt), desc(infectiousDiseaseReport.createdAt));
    const out = [];
    for (const r of rows) out.push(await view(r, actor.studioId));
    return { segnalazioni: out };
  }

  async function get(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    await guard(actor, r.patientId, 'lettura_segnalazioni_malattia_infettiva');
    return view(r, actor.studioId);
  }

  /**
   * La bozza proposta dalla cartella: il paziente come lo chiede l'allegato B, il titolare del
   * trattamento e i contatti dell'informativa dallo studio. La malattia, la classificazione e il
   * resto li scrive il medico; il caso è rilevato adesso, e il medico lo corregge se serve.
   */
  async function proposal(p: PatientRow, studioId: string): Promise<Content> {
    const [s] = await db.select().from(studio).where(eq(studio.id, studioId));
    const cf = orNull(p.fiscalCode);
    const foreign = cf !== null && FOREIGN_CODE.test(cf);
    const patientData: InfectiousDiseasePatient = {
      lastName: p.lastName,
      firstName: p.firstName,
      sex: p.sex === 'M' || p.sex === 'F' ? p.sex : null,
      birthDate: p.birthDate,
      birthPlace: orNull(p.birthPlaceName),
      fiscalCode: foreign ? null : cf,
      otherId: foreign ? cf : null,
      citizenship: null,
      occupation: orNull(p.occupation),
      residence: residenceOf(p),
      residenceAsl: orNull(p.asl),
      domicile: orNull(p.domicile),
      domicileAsl: null,
      phone: orNull(p.phone),
    };
    const e = emptyContent();
    return {
      ...e,
      patient: patientData,
      notice: {
        ...e.notice,
        controller: orNull(s?.name),
        contacts: orNull(s?.pec) ?? orNull(s?.email),
      },
    };
  }

  async function create(actor: Actor, patientId: string) {
    const { patient: p } = await guard(actor, patientId, 'bozza_segnalazione_malattia_infettiva');
    const content = await proposal(p, actor.studioId);
    const [row] = await withActor(db, actor.userId, (tx) =>
      tx
        .insert(infectiousDiseaseReport)
        .values({
          patientId,
          archiveId: p.archiveId,
          doctorUserId: actor.userId,
          detectedAt: now(),
          content,
          preparedBy: actor.userId,
        })
        .returning(),
    );
    return view(row!, actor.studioId);
  }

  /**
   * La malattia dell'elenco si prende dall'elenco in uso: nome, codici e allerta del decreto, non
   * quelli mandati dalla pagina. Un codice che non c'è resta, e i controlli lo dicono.
   */
  async function fromList(content: Content): Promise<Content> {
    const d = content.disease;
    if (!d?.listed || !d.premalCode || !deps.reference) return content;
    const row = await deps.reference.infectiousDiseaseByPremalCode(d.premalCode, today());
    if (!row) return content;
    return {
      ...content,
      disease: {
        listed: true,
        premalCode: row.premalCode,
        icd9: row.code,
        name: row.disease,
        alert: row.alert,
      },
    };
  }

  async function update(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'modifica_segnalazione_malattia_infettiva');
    const to = check(r, 'edit');
    const b = updateBody.parse(body ?? {});
    const detectedAt = b.rilevatoIl ? new Date(b.rilevatoIl) : null;
    if (detectedAt && detectedAt.getTime() > now().getTime() + CLOCK_SLACK_MS)
      throw new HttpError(400, 'Il caso non può essere rilevato dopo adesso');
    const content = b.segnalazione
      ? await fromList(contentOf(b.segnalazione, contentOfRow(r).doctor))
      : null;
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(infectiousDiseaseReport)
        .set({
          status: to,
          updatedAt: now(),
          ...(detectedAt ? { detectedAt } : {}),
          ...(content ? { content } : {}),
        })
        .where(
          and(eq(infectiousDiseaseReport.id, r.id), eq(infectiousDiseaseReport.status, r.status)),
        )
        .returning(),
    );
    if (!rows.length)
      throw new HttpError(409, 'La segnalazione è cambiata nel frattempo: ricarica');
    return view(rows[0]!, actor.studioId);
  }

  /**
   * I controlli: quelli del decreto e dell'allegato B; con l'elenco in uso, che la malattia scelta
   * ci sia. Senza l'elenco la malattia non si controlla con l'elenco, e lo si dice.
   */
  async function issuesOf(
    input: InfectiousDiseaseInput,
  ): Promise<{ problems: WorkInjuryIssue[]; warnings: string[] }> {
    const { problems, warnings } = checkInfectiousDisease(input, { now: now() });
    const out = warnings.map((w) => w.message);
    const d = input.disease;
    if (d?.listed && d.premalCode) {
      const row = deps.reference
        ? await deps.reference.infectiousDiseaseByPremalCode(d.premalCode, today())
        : undefined;
      if (row === undefined)
        out.push(
          'L’elenco delle malattie infettive non è nelle banche dati: la malattia non è controllata con l’elenco',
        );
      else if (row === null)
        problems.push({
          field: 'malattia',
          message: `Il codice ${d.premalCode} non è nell’elenco in uso: scegliere di nuovo la malattia`,
        });
    }
    return { problems, warnings: out };
  }

  async function checkOnly(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    await guard(actor, r.patientId, 'controllo_segnalazione_malattia_infettiva');
    const { problems, warnings } = await issuesOf(
      inputOf(r, plain(await doctorOf(r.doctorUserId))),
    );
    return { problemi: problems, avvisi: warnings };
  }

  /**
   * L'invio, fatto dal medico fuori dal programma con il mezzo che l'ASL indica: quando, come e a
   * chi. Si registra su una segnalazione senza problemi; l'informativa viene prima (art. 4, c. 3).
   * La segnalazione resta com'è, con il medico fissato.
   */
  async function recordSending(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'invio_segnalazione_malattia_infettiva');
    const to = check(r, 'record_sending');
    const b = sendingBody.parse(body ?? {});
    const sentAt = new Date(b.inviataIl);
    if (sentAt.getTime() > now().getTime() + CLOCK_SLACK_MS)
      throw new HttpError(400, 'L’invio non può essere dopo adesso');
    if (sentAt < r.detectedAt)
      throw new HttpError(400, 'L’invio non può essere prima di quando il caso è stato rilevato');
    const doctor = plain(await doctorOf(r.doctorUserId));
    const input = inputOf(r, doctor);
    const { problems } = await issuesOf(input);
    if (problems.length)
      throw new HttpError(
        409,
        'La segnalazione ha dati da correggere: «Salva e controlla» dice quali',
        { problemi: problems },
      );
    const notice = input.notice;
    if (notice.given && notice.on && notice.on > romeDay(sentAt))
      throw new HttpError(
        400,
        'L’informativa si dà prima della segnalazione (art. 4, c. 3): la sua data è dopo l’invio',
      );
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(infectiousDiseaseReport)
        .set({
          status: to,
          recipient: b.destinatario,
          sentAt,
          sentMeans: b.mezzo,
          sentNote: orNull(b.nota),
          sentRecordedAt: now(),
          sentRecordedBy: actor.userId,
          content: { ...contentOfRow(r), doctor },
          updatedAt: now(),
        })
        .where(
          and(eq(infectiousDiseaseReport.id, r.id), eq(infectiousDiseaseReport.status, r.status)),
        )
        .returning(),
    );
    if (!rows.length)
      throw new HttpError(409, 'La segnalazione è cambiata nel frattempo: ricarica');
    return view(rows[0]!, actor.studioId);
  }

  async function discard(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'scarto_segnalazione_malattia_infettiva');
    const to = check(r, 'discard');
    const { motivo } = discardBody.parse(body ?? {});
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(infectiousDiseaseReport)
        .set({
          status: to,
          discardReason: motivo,
          discardedAt: now(),
          discardedBy: actor.userId,
          updatedAt: now(),
        })
        .where(
          and(eq(infectiousDiseaseReport.id, r.id), eq(infectiousDiseaseReport.status, r.status)),
        )
        .returning(),
    );
    if (!rows.length)
      throw new HttpError(409, 'La segnalazione è cambiata nel frattempo: ricarica');
    return view(rows[0]!, actor.studioId);
  }

  /** Il medico della scheda: quello fissato all'invio, o quello del profilo per una bozza. */
  async function doctorFor(r: Row): Promise<Doctor> {
    return r.status === 'sent' ? contentOfRow(r).doctor : plain(await doctorOf(r.doctorUserId));
  }

  /**
   * La scheda della segnalazione: i dati dell'allegato B, con i problemi ancora aperti in testa
   * per una bozza e l'invio per una segnalazione inviata. Si stampa o si allega al messaggio per
   * l'ASL.
   */
  async function scheda(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    await guard(actor, r.patientId, 'scheda_segnalazione_malattia_infettiva');
    if (r.status === 'discarded') throw new HttpError(409, 'La segnalazione è stata scartata');
    const doctor = await doctorFor(r);
    const input = inputOf(r, doctor);
    const { problems } = r.status === 'draft' ? await issuesOf(input) : { problems: [] };
    const profile = await doctorOf(r.doctorUserId);
    const recipient =
      r.status === 'sent' && r.recipient
        ? r.recipient
        : await recipientFor(actor.studioId, profile.asl);
    const layout = await doctorPrintLayout(db, r.doctorUserId, actor.studioId);
    // La data del documento: l'invio per una segnalazione inviata, il rilevamento per una bozza; la
    // stessa scheda dà lo stesso file.
    const at = r.status === 'sent' && r.sentAt ? r.sentAt : r.detectedAt;
    const pdf = await renderTemplatePdf({
      title: 'Segnalazione di malattia infettiva',
      paragraphs: reportParagraphs(input, {
        status: r.status,
        recipient,
        sent:
          r.status === 'sent' && r.sentAt
            ? { at: r.sentAt, means: r.sentMeans as InfectiousSendingMeans, note: r.sentNote }
            : null,
        issues: problems,
      }),
      signature: null,
      layout,
      createdAt: at,
      paper: 'A4',
      parts: {
        reference:
          'DM 7 marzo 2022, art. 4 e 5 e allegato B (Gazzetta Ufficiale n. 82 del 7/4/2022); elenco delle malattie dell’allegato A del DM 7 agosto 2026 (Gazzetta Ufficiale n. 252 del 29/10/2026)',
        notes: [],
        placeDate: [layout.place, italianDate(romeDay(at))].filter(Boolean).join(', '),
        otherSignatures: [],
      },
    });
    return { name: `segnalazione-malattia-infettiva-${romeDay(at)}`, pdf };
  }

  /**
   * L'informativa al paziente sul modello dell'allegato C (art. 4, c. 3), con il titolare del
   * trattamento, il responsabile della protezione dei dati e i contatti scritti nella segnalazione;
   * dove mancano, gli spazi del modello.
   */
  async function informativa(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    await guard(actor, r.patientId, 'informativa_segnalazione_malattia_infettiva');
    if (r.status === 'discarded') throw new HttpError(409, 'La segnalazione è stata scartata');
    const notice = contentOfRow(r).notice;
    const layout = await doctorPrintLayout(db, r.doctorUserId, actor.studioId);
    const day = notice.given && notice.on ? notice.on : romeDay(r.detectedAt);
    const pdf = await renderTemplatePdf({
      title: 'Informativa (art. 13 e 14 del Regolamento (UE) 2016/679)',
      paragraphs: noticeParagraphs(notice),
      signature: null,
      layout,
      createdAt: new Date(`${day}T12:00:00Z`),
      paper: 'A4',
      parts: {
        reference:
          'Modello dell’allegato C del DM 7 marzo 2022 (Gazzetta Ufficiale n. 82 del 7/4/2022), art. 4, c. 3',
        notes: [],
        placeDate: [layout.place, noticeDay(notice, romeDay(r.detectedAt))]
          .filter(Boolean)
          .join(', '),
        otherSignatures: [],
      },
    });
    return { name: `informativa-segnalazione-${day}`, pdf };
  }

  return {
    list,
    get,
    create,
    update,
    checkOnly,
    recordSending,
    discard,
    scheda,
    informativa,
  };
}
