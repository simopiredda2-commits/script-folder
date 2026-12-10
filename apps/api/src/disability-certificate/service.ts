import {
  ACTIVE_PROBLEM_KINDS,
  ageOn,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_NAME_MAX,
  can,
  checkDisabilityCertificate,
  DISABILITY_ASSESSMENTS,
  DISABILITY_ASSOCIATIONS,
  DISABILITY_CERTIFICATE_KIND_LABELS,
  DISABILITY_CERTIFICATE_KINDS,
  DISABILITY_CERTIFICATE_STATUS_LABELS,
  DISABILITY_DECLARATIONS,
  DISABILITY_DOMICILE_KINDS,
  DISABILITY_PROCEDURES,
  DISABILITY_REPRESENTATIVE_ROLES,
  DISABILITY_SENDING_DOCUMENT_ROLES,
  DISABILITY_SENDING_DOCUMENT_TYPES,
  DISABILITY_TEXT_MAX,
  disabilityCertificateTransition,
  documentationFor,
  emptyPreReform,
  isElderly,
  isMinor,
  italianDate,
  oldProcedureDeadline,
  patientAge,
  PRE_REFORM_ANSWERS,
  PRE_REFORM_PURPOSES,
  romeDay,
  supplementaryFrom,
  type DisabilityAddress,
  type DisabilityCertificateEvent,
  type DisabilityCertificateInput,
  type DisabilityCertificateStatus,
  type DisabilityDocument,
  type DisabilityPreReform,
  type DisabilityRepresentative,
  type DisabilityRepresentativeRole,
  type DisabilitySendingDocumentRole,
  type WorkInjuryIssue,
} from '@mmg/domain';
import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { z } from 'zod';
import { logAccess, type AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import { decodeFile, fileBody, storeAttachment, type AttachmentOwner } from '../clinical/followup';
import { servedName, visiblePatientAttachments } from '../clinical/item-attachments';
import type { Database } from '../db/client';
import {
  attachment,
  attachmentContent,
  clinicalEntry,
  disabilityCertificate,
  doctorProfile,
  patient,
  patientRelative,
  problemDetail,
} from '../db/schema';
import { withActor } from '../db/tx';
import { HttpError } from '../http/errors';
import { guardPatient } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import type { ReferenceData } from '../reference/lookup';
import { renderTemplatePdf } from '../templates/pdf';
import { doctorPrintLayout } from '../templates/service';
import { certificateParagraphs, preReformParagraphs, serviceFields } from './printout';

/**
 * Certificato medico introduttivo per il riconoscimento della condizione di disabilità (D.Lgs.
 * 62/2024, art. 8; D427). Il medico lo scrive nella cartella, con i dati proposti dalla cartella;
 * il programma lo controlla con i campi obbligatori del servizio online dell'INPS, dice quale
 * documentazione del DM 10 aprile 2025, n. 94 serve per i codici scelti e prepara la scheda nell'
 * ordine dei passaggi del servizio. Il medico lo invia dal servizio dell'INPS, con le sue
 * credenziali, e qui registra il numero che l'INPS gli dà: il programma non lo manda. Contiene la
 * diagnosi: solo il medico, con il registro degli accessi.
 */

type Row = typeof disabilityCertificate.$inferSelect;
type PatientRow = typeof patient.$inferSelect;
type RelativeRow = typeof patientRelative.$inferSelect;
type Content = DisabilityCertificateInput;

export interface DisabilityCertificateDeps {
  db: Database;
  /** Il catalogo ICD-9-CM e la documentazione del DM 94/2025 in uso. */
  reference?: Pick<ReferenceData, 'diagnosis' | 'disabilityDocumentation'>;
  now?: () => Date;
}

/** Un minuto di tolleranza fra l'orologio della postazione e quello del servizio. */
const CLOCK_SLACK_MS = 60_000;

// --------------------------------------------------------------------------- corpo delle richieste

/**
 * I testi si controllano nel dominio (al più 1000 caratteri nel certificato della riforma): qui
 * solo un tetto largo, anche per il certificato di prima, dove il servizio non dice il massimo.
 */
const LONG = 4 * DISABILITY_TEXT_MAX;
const opt = (max: number) => z.string().max(max).nullish();
const optDay = z.iso.date().nullish();
const addressBody = z.strictObject({
  street: opt(200),
  number: opt(20),
  town: opt(200),
  province: opt(60),
  postalCode: opt(20),
});
const patientBody = z.strictObject({
  lastName: opt(200),
  firstName: opt(200),
  fiscalCode: opt(16),
  birthDate: optDay,
  birthPlace: opt(200),
  mobile: opt(40),
  email: opt(200),
  pec: opt(200),
  healthCardNumber: opt(40),
  document: z.strictObject({
    kind: opt(100),
    number: opt(60),
    issuedBy: opt(200),
    issuedOn: optDay,
    expiresOn: optDay,
  }),
  residence: addressBody,
  domicile: addressBody.extend({ facility: opt(200) }).nullable(),
});
const representativeBody = z.strictObject({
  role: z.enum(DISABILITY_REPRESENTATIVE_ROLES).nullable(),
  lastName: opt(200),
  firstName: opt(200),
  fiscalCode: opt(16),
  birthDate: optDay,
  birthPlace: opt(200),
});
/**
 * Il certificato come lo vuole il dominio (packages/domain, `DisabilityCertificateInput`), con i
 * documenti come allegati del paziente e senza il nome del medico, che il programma prende dal suo
 * profilo. Una bozza può essere incompleta: i controlli dicono che cosa manca.
 */
/** I campi del certificato di prima (D436). */
const preReformBody = z.strictObject({
  sex: z.enum(['M', 'F']).nullable(),
  asl: opt(200),
  objectivity: opt(LONG),
  furtherSpecification: opt(LONG),
  therapy: opt(LONG),
  purposes: z.array(z.enum(PRE_REFORM_PURPOSES)).max(PRE_REFORM_PURPOSES.length),
  walking: z.enum(PRE_REFORM_ANSWERS).nullable(),
  dailyLife: z.enum(PRE_REFORM_ANSWERS).nullable(),
  anffas: z.boolean().nullable(),
  intellectualDisability: z
    .strictObject({ code: z.string().max(10), description: opt(400) })
    .nullable(),
  commissionSpecialist: opt(300),
});
const contentBody = z.strictObject({
  /** Assente nelle pagine di prima del certificato di prima: quello della riforma. */
  procedure: z.enum(DISABILITY_PROCEDURES).optional(),
  /** Assenti nelle pagine di prima del certificato integrativo (D437): un introduttivo. */
  kind: z.enum(DISABILITY_CERTIFICATE_KINDS).optional(),
  integrates: z.strictObject({ inpsNumber: opt(60) }).nullish(),
  patient: patientBody,
  representative: representativeBody.nullable(),
  elderly: z.strictObject({
    chronicDisease: z.boolean().nullable(),
    functionalDecline: z.boolean().nullable(),
  }),
  informed: z.boolean(),
  assessments: z.array(z.enum(DISABILITY_ASSESSMENTS)).max(DISABILITY_ASSESSMENTS.length),
  alreadyDisabledFor: opt(300),
  history: opt(LONG),
  course: opt(LONG),
  diagnosis: opt(LONG),
  icd9: z.array(z.strictObject({ code: z.string().max(10), description: opt(400) })).max(20),
  declarations: z.array(z.enum(DISABILITY_DECLARATIONS)).max(DISABILITY_DECLARATIONS.length),
  recordsOnly: z.boolean(),
  proactiveServices: z.boolean(),
  domicileElection: z.strictObject({
    kind: z.enum(DISABILITY_DOMICILE_KINDS),
    association: z.enum(DISABILITY_ASSOCIATIONS).nullable(),
    name: opt(300),
    address: opt(300),
  }),
  documents: z.array(z.strictObject({ attachmentId: z.uuid() })).max(30),
  preReform: preReformBody.optional(),
  doctor: z.strictObject({ orderNumber: opt(20), place: opt(200), date: optDay }),
});
const sendingBody = z.strictObject({
  numero: z.string().trim().min(1).max(60),
  inviatoIl: z.iso.datetime({ offset: true }),
});
const discardBody = z.strictObject({ motivo: z.string().trim().min(3).max(500) });
const imageBody = z.strictObject({ allegatoId: z.uuid() });
const sendingDocumentBody = z.strictObject({
  ruolo: z.enum(DISABILITY_SENDING_DOCUMENT_ROLES),
  file: fileBody,
});

/** Un testo vuoto come null. */
const orNull = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

/** Il codice ICD-9-CM di un problema: il suo, o quello scelto per le uscite in ICD-10-IM (D311). */
const problemIcd9 = sql<string | null>`case
  when ${problemDetail.icdSystem} = 'ICD-9-CM' then ${problemDetail.icdCode}
  when ${problemDetail.icdSystem} = 'ICD-10-IM' then ${problemDetail.icd9OutputCode}
end`;

/** A4 in punti, con un centimetro di margine. */
const A4: [number, number] = [595.28, 841.89];
const MARGIN = 28.35;

/**
 * Un'immagine in un PDF di una pagina A4, intera e centrata: in orizzontale se è più larga che
 * alta. Nessun dato in più nel file: né il programma né l'autore.
 */
export async function imagePdf(bytes: Buffer, mediaType: string, title: string, at: Date) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreationDate(at);
  doc.setModificationDate(at);
  doc.setProducer('');
  doc.setCreator('');
  let image;
  try {
    image = mediaType === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch {
    throw new HttpError(400, 'L’immagine non si legge: va allegata di nuovo, in JPEG o PNG');
  }
  const [w, h] = image.width > image.height ? [A4[1], A4[0]] : A4;
  const scale = Math.min((w - 2 * MARGIN) / image.width, (h - 2 * MARGIN) / image.height);
  const iw = image.width * scale;
  const ih = image.height * scale;
  doc.addPage([w, h]).drawImage(image, { x: (w - iw) / 2, y: (h - ih) / 2, width: iw, height: ih });
  return Buffer.from(await doc.save());
}

/** Il nome del PDF dal nome dell'immagine. */
export function pdfName(filename: string) {
  const base = filename.replace(/\.(jpe?g|png)$/i, '').trim() || 'documento';
  return `${base.slice(0, ATTACHMENT_NAME_MAX - 4)}.pdf`;
}

/** La voce a cui appartiene un allegato: il PDF fatto da un'immagine va sulla stessa (D437). */
function ownerOf(a: typeof attachment.$inferSelect): AttachmentOwner {
  if (a.entryId) return { entryId: a.entryId };
  if (a.therapyId) return { therapyId: a.therapyId };
  if ((a.itemKind === 'farmaco' || a.itemKind === 'prestazione') && a.itemKey && a.itemLabel)
    return { itemKind: a.itemKind, itemKey: a.itemKey, itemLabel: a.itemLabel };
  throw new HttpError(409, 'L’allegato non è di una voce del paziente');
}

const emptyAddress = (): DisabilityAddress => ({
  street: null,
  number: null,
  town: null,
  province: null,
  postalCode: null,
});
const emptyRepresentative = (): DisabilityRepresentative => ({
  role: null,
  lastName: null,
  firstName: null,
  fiscalCode: null,
  birthDate: null,
  birthPlace: null,
});

/** Un certificato vuoto: la base della proposta e dei dati scritti a metà. */
function emptyContent(): Content {
  return {
    procedure: 'reform',
    kind: 'introductory',
    integrates: null,
    patient: {
      lastName: null,
      firstName: null,
      fiscalCode: null,
      birthDate: null,
      birthPlace: null,
      mobile: null,
      email: null,
      pec: null,
      healthCardNumber: null,
      document: { kind: null, number: null, issuedBy: null, issuedOn: null, expiresOn: null },
      residence: emptyAddress(),
      domicile: null,
    },
    representative: null,
    elderly: { chronicDisease: null, functionalDecline: null },
    informed: false,
    assessments: [],
    alreadyDisabledFor: null,
    history: null,
    course: null,
    diagnosis: null,
    icd9: [],
    declarations: [],
    recordsOnly: false,
    proactiveServices: false,
    domicileElection: { kind: 'nessuna', association: null, name: null, address: null },
    documents: [],
    preReform: emptyPreReform(),
    doctor: { lastName: null, firstName: null, orderNumber: null, place: null, date: null },
  };
}

/**
 * Il contenuto di una riga, con le parti che mancano vuote: una riga scritta da un'altra versione
 * del programma, o importata, si legge lo stesso.
 */
function contentOfRow(r: Row): Content {
  const c = (r.content ?? {}) as Partial<Content>;
  const e = emptyContent();
  const p = (c.patient ?? {}) as Partial<Content['patient']>;
  return {
    ...e,
    ...c,
    patient: {
      ...e.patient,
      ...p,
      document: { ...e.patient.document, ...p.document },
      residence: { ...emptyAddress(), ...p.residence },
      domicile: p.domicile
        ? { ...emptyAddress(), ...p.domicile, facility: p.domicile.facility ?? null }
        : null,
    },
    representative: c.representative ? { ...emptyRepresentative(), ...c.representative } : null,
    kind: c.kind ?? 'introductory',
    integrates: c.integrates
      ? {
          certificateId: c.integrates.certificateId ?? null,
          inpsNumber: c.integrates.inpsNumber ?? null,
        }
      : null,
    elderly: { ...e.elderly, ...c.elderly },
    assessments: c.assessments ?? [],
    icd9: c.icd9 ?? [],
    declarations: c.declarations ?? [],
    domicileElection: { ...e.domicileElection, ...c.domicileElection },
    documents: c.documents ?? [],
    preReform: { ...e.preReform, ...c.preReform },
    doctor: { ...e.doctor, ...c.doctor },
  };
}

const addressOf = (a: z.infer<typeof addressBody>): DisabilityAddress => ({
  street: orNull(a.street),
  number: orNull(a.number),
  town: orNull(a.town),
  province: orNull(a.province)?.toUpperCase() ?? null,
  postalCode: orNull(a.postalCode),
});
const filled = (a: DisabilityAddress) => Object.values(a).some((v) => v !== null);

function preReformOf(pr: z.infer<typeof preReformBody> | undefined): DisabilityPreReform {
  if (!pr) return emptyPreReform();
  const id = pr.intellectualDisability;
  const code = id?.code.trim().toUpperCase() ?? '';
  return {
    sex: pr.sex,
    asl: orNull(pr.asl),
    objectivity: orNull(pr.objectivity),
    furtherSpecification: orNull(pr.furtherSpecification),
    therapy: orNull(pr.therapy),
    purposes: PRE_REFORM_PURPOSES.filter((x) => pr.purposes.includes(x)),
    walking: pr.walking,
    dailyLife: pr.dailyLife,
    anffas: pr.anffas,
    intellectualDisability: code ? { code, description: orNull(id!.description) } : null,
    commissionSpecialist: orNull(pr.commissionSpecialist),
  };
}

/** Il certificato come lo scrive la pagina: i campi assenti come null, le scelte in ordine. */
function contentOf(
  b: z.infer<typeof contentBody>,
  doctor: { lastName: string | null; firstName: string | null },
  documents: DisabilityDocument[],
): Content {
  const p = b.patient;
  const domicile = p.domicile
    ? { ...addressOf(p.domicile), facility: orNull(p.domicile.facility) }
    : null;
  const r = b.representative;
  const representative: DisabilityRepresentative | null = r
    ? {
        role: r.role,
        lastName: orNull(r.lastName),
        firstName: orNull(r.firstName),
        fiscalCode: orNull(r.fiscalCode)?.toUpperCase() ?? null,
        birthDate: r.birthDate ?? null,
        birthPlace: orNull(r.birthPlace),
      }
    : null;
  const e = b.domicileElection;
  const kind = b.kind ?? 'introductory';
  return {
    procedure: b.procedure ?? 'reform',
    kind,
    // Il collegamento al certificato inviato lo fa solo «Prepara il certificato integrativo».
    integrates:
      kind === 'supplementary'
        ? { certificateId: null, inpsNumber: orNull(b.integrates?.inpsNumber) }
        : null,
    patient: {
      lastName: orNull(p.lastName),
      firstName: orNull(p.firstName),
      fiscalCode: orNull(p.fiscalCode)?.toUpperCase() ?? null,
      birthDate: p.birthDate ?? null,
      birthPlace: orNull(p.birthPlace),
      mobile: orNull(p.mobile),
      email: orNull(p.email),
      pec: orNull(p.pec),
      healthCardNumber: orNull(p.healthCardNumber),
      document: {
        kind: orNull(p.document.kind),
        number: orNull(p.document.number),
        issuedBy: orNull(p.document.issuedBy),
        issuedOn: p.document.issuedOn ?? null,
        expiresOn: p.document.expiresOn ?? null,
      },
      residence: addressOf(p.residence),
      domicile: domicile && (filled(domicile) || domicile.facility) ? domicile : null,
    },
    representative:
      representative && Object.values(representative).some((v) => v !== null)
        ? representative
        : null,
    elderly: {
      chronicDisease: b.elderly.chronicDisease,
      functionalDecline: b.elderly.functionalDecline,
    },
    informed: b.informed,
    assessments: DISABILITY_ASSESSMENTS.filter((a) => b.assessments.includes(a)),
    alreadyDisabledFor: orNull(b.alreadyDisabledFor),
    history: orNull(b.history),
    course: orNull(b.course),
    diagnosis: orNull(b.diagnosis),
    icd9: b.icd9
      .map((x) => ({ code: x.code.trim().toUpperCase(), description: orNull(x.description) }))
      .filter((x) => x.code),
    declarations: DISABILITY_DECLARATIONS.filter((d) => b.declarations.includes(d)),
    recordsOnly: b.recordsOnly,
    proactiveServices: b.proactiveServices,
    domicileElection: {
      kind: e.kind,
      association: e.kind === 'associazione' ? e.association : null,
      name: e.kind === 'nessuna' ? null : orNull(e.name),
      address: e.kind === 'nessuna' ? null : orNull(e.address),
    },
    documents,
    preReform: preReformOf(b.preReform),
    doctor: {
      lastName: doctor.lastName,
      firstName: doctor.firstName,
      orderNumber: orNull(b.doctor.orderNumber)?.replace(/\s/g, '') ?? null,
      place: orNull(b.doctor.place),
      date: b.doctor.date ?? null,
    },
  };
}

/** Il ruolo del familiare nel menu dell'INPS «in qualità di»; i genitori li sceglie il medico. */
const ROLE_OF: Partial<Record<RelativeRow['role'], DisabilityRepresentativeRole>> = {
  guardian: 'tutore',
  curator: 'curatore',
  support_administrator: 'amministratore_di_sostegno',
};

/**
 * Il rappresentante legale proposto dai familiari della cartella: il tutore; per un minore un
 * genitore; per un maggiorenne il curatore o l'amministratore di sostegno con la rappresentanza
 * in ambito sanitario. Il medico lo conferma o lo cambia.
 */
function representativeFor(rows: RelativeRow[], minor: boolean) {
  const pick =
    rows.find((r) => r.role === 'guardian') ??
    (minor
      ? rows.find((r) => r.role === 'mother' || r.role === 'father' || r.role === 'parent')
      : rows.find(
          (r) =>
            r.role === 'curator' || (r.role === 'support_administrator' && r.healthRepresentation),
        ));
  if (!pick) return null;
  const representative: DisabilityRepresentative = {
    role: ROLE_OF[pick.role] ?? null,
    lastName: pick.lastName,
    firstName: pick.firstName,
    fiscalCode: orNull(pick.fiscalCode)?.toUpperCase() ?? null,
    birthDate: null,
    birthPlace: null,
  };
  return { representative, phone: orNull(pick.phone), email: orNull(pick.email) };
}

// --------------------------------------------------------------------------- servizio

export function createDisabilityCertificateService(deps: DisabilityCertificateDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const today = () => studioDate(now());

  async function load(id: string, studioId: string): Promise<Row> {
    const [row] = await db
      .select({ r: disabilityCertificate })
      .from(disabilityCertificate)
      .innerJoin(patient, eq(patient.id, disabilityCertificate.patientId))
      .where(and(eq(disabilityCertificate.id, id), eq(patient.studioId, studioId)));
    if (!row) throw new HttpError(404, 'Certificato introduttivo non trovato');
    return row.r;
  }

  /**
   * Il certificato contiene la diagnosi: solo il medico, con il registro degli accessi. Dice anche
   * se chi guarda legge i dati riservati: i documenti da allegare si scelgono fra quelli che vede.
   */
  async function guard(actor: Actor, patientId: string, act: AccessAction) {
    const g = await guardPatient(db, actor, patientId, 'certificate.sign_send', act);
    const reservedAllowed = can(actor, 'reserved.read', { ...g.context, now: now() }).allowed;
    return { patient: g.patient, reservedAllowed };
  }

  /**
   * Il certificato è del medico che l'ha scritto: è lui il certificatore. Gli altri medici
   * dell'archivio lo leggono, non lo cambiano: il tentativo va nel registro come negato.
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
        details: { motivo: 'il certificato è di un altro medico', certificato: r.id },
      });
      throw new HttpError(403, 'Il certificato è del medico che l’ha scritto');
    }
    return guard(actor, r.patientId, act);
  }

  const can_ = (r: Row, event: DisabilityCertificateEvent) =>
    disabilityCertificateTransition(r.status, event);

  function check(r: Row, event: DisabilityCertificateEvent): DisabilityCertificateStatus {
    const t = can_(r, event);
    if (!t.ok) throw new HttpError(409, t.reason);
    return t.to;
  }

  /** Il nome del medico dal suo profilo. */
  async function doctorNames(userId: string) {
    const [p] = await db
      .select({ lastName: doctorProfile.lastName, firstName: doctorProfile.firstName })
      .from(doctorProfile)
      .where(eq(doctorProfile.userId, userId));
    return { lastName: orNull(p?.lastName), firstName: orNull(p?.firstName) };
  }

  /** Il certificato composto: il nome del medico dal profilo per una bozza, fissato all'invio. */
  async function inputOf(r: Row): Promise<Content> {
    const c = contentOfRow(r);
    if (r.status === 'sent') return c;
    return { ...c, doctor: { ...c.doctor, ...(await doctorNames(r.doctorUserId)) } };
  }

  /**
   * La documentazione del DM 94/2025 in uso alla data per i codici scelti: solo per il certificato
   * della riforma.
   */
  async function documentationOf(c: Content, day: string) {
    const codes = c.procedure === 'pre_reform' ? [] : c.icd9.map((x) => x.code);
    const ref = deps.reference ? await deps.reference.disabilityDocumentation(day) : undefined;
    if (!ref) return { disponibile: false, atto: null, controllataDa: null, patologie: [] };
    return {
      disponibile: true,
      atto: ref.act,
      controllataDa: ref.checkedBy,
      patologie: documentationFor(codes, ref.entries),
    };
  }

  async function view(r: Row) {
    const c = await inputOf(r);
    const sentDay = r.status === 'sent' && r.sentAt ? romeDay(r.sentAt) : null;
    const day = sentDay ?? today();
    const old = c.procedure === 'pre_reform';
    return {
      id: r.id,
      pazienteId: r.patientId,
      medicoId: r.doctorUserId,
      stato: r.status,
      etichettaStato: DISABILITY_CERTIFICATE_STATUS_LABELS[r.status],
      creatoIl: r.createdAt.toISOString(),
      certificato: c,
      /** Gli anni al giorno del certificato: dicono se servono il rappresentante e le due domande. */
      eta: patientAge(c, day),
      minorenne: isMinor(c, day),
      settantenne: isElderly(c, day),
      /**
       * Il certificato di prima (legge 50/2026, D436): dopo l'invio, la domanda amministrativa
       * entro 90 giorni.
       */
      procedura: {
        previgente: old,
        domandaEntro: old && sentDay ? oldProcedureDeadline(sentDay) : null,
      },
      documentazione: await documentationOf(c, day),
      /** I dati da copiare nel servizio dell'INPS, sezione per sezione (D437). */
      perIlServizio: r.status === 'discarded' ? [] : serviceFields(c, isMinor(c, day)),
      tipo: c.kind,
      etichettaTipo: DISABILITY_CERTIFICATE_KIND_LABELS[c.kind],
      integra:
        c.kind === 'supplementary'
          ? {
              certificatoId: c.integrates?.certificateId ?? null,
              numero: c.integrates?.inpsNumber ?? null,
            }
          : null,
      invio: sentDay ? { numero: r.inpsNumber, il: r.sentAt!.toISOString() } : null,
      /** Il certificato scaricato dal servizio dell'INPS e la ricevuta firmata (D437). */
      documentiInvio: await sendingDocumentsOf(r.id),
      scarto: r.discardedAt ? { il: r.discardedAt.toISOString(), motivo: r.discardReason } : null,
      modificabile: can_(r, 'edit').ok,
      scartabile: can_(r, 'discard').ok,
      inviabile: can_(r, 'record_sending').ok,
      documentiAllegabili: can_(r, 'sending_documents').ok,
      integrativoPreparabile: can_(r, 'prepare_supplementary').ok,
    };
  }

  /** I documenti dell'invio in vigore, uno per ruolo. */
  async function sendingDocumentsOf(certificateId: string) {
    const rows = await db
      .select()
      .from(attachment)
      .where(
        and(eq(attachment.disabilityCertificateId, certificateId), isNull(attachment.removedAt)),
      );
    const out: Record<
      DisabilitySendingDocumentRole,
      { id: string; nome: string; tipo: string; dimensione: number; il: string } | null
    > = { inps_certificate: null, signed_receipt: null };
    for (const a of rows)
      out[a.disabilityCertificateRole as DisabilitySendingDocumentRole] = {
        id: a.id,
        nome: a.filename,
        tipo: a.mediaType,
        dimensione: a.sizeBytes,
        il: a.createdAt.toISOString(),
      };
    return out;
  }

  /**
   * I certificati del paziente, dal più recente, con gli allegati che il medico vede: fra questi
   * sceglie la documentazione sanitaria (solo PDF per il servizio dell'INPS).
   */
  async function list(actor: Actor, patientId: string) {
    const { reservedAllowed } = await guard(actor, patientId, 'lettura_certificati_introduttivi');
    const rows = await db
      .select()
      .from(disabilityCertificate)
      .where(eq(disabilityCertificate.patientId, patientId))
      .orderBy(desc(disabilityCertificate.createdAt));
    const out = [];
    for (const r of rows) out.push(await view(r));
    const attachments = await visiblePatientAttachments(db, patientId, reservedAllowed);
    return {
      certificati: out,
      problemi: await problemsOf(patientId, reservedAllowed),
      allegati: attachments.map((a) => ({
        id: a.id,
        nome: a.filename,
        tipo: a.mediaType,
        dimensione: a.sizeBytes,
        il: a.createdAt.toISOString(),
      })),
    };
  }

  /**
   * I problemi attivi del paziente fra le diagnosi, con il codice ICD-9-CM: il medico ne prende i
   * codici per il certificato (D437). Le voci riservate solo per chi le legge. La descrizione è
   * quella del catalogo in uso, come al salvataggio; il problema si mostra com'è scritto.
   */
  async function problemsOf(patientId: string, reservedAllowed: boolean) {
    const rows = await db
      .select({ code: problemIcd9, problem: problemDetail.description })
      .from(problemDetail)
      .innerJoin(clinicalEntry, eq(clinicalEntry.id, problemDetail.entryId))
      .where(
        and(
          eq(clinicalEntry.patientId, patientId),
          eq(clinicalEntry.kind, 'problem'),
          eq(clinicalEntry.status, 'active'),
          inArray(problemDetail.state, ACTIVE_PROBLEM_KINDS),
          eq(problemDetail.category, 'diagnosis'),
          sql`${problemIcd9} is not null`,
          reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
        ),
      )
      .orderBy(asc(problemDetail.description), asc(problemDetail.entryId));
    const out: { codice: string; descrizione: string | null; problema: string }[] = [];
    for (const r of rows) {
      const code = r.code!.trim().toUpperCase();
      if (!code || out.some((x) => x.codice === code)) continue;
      const hit = deps.reference ? await deps.reference.diagnosis(code, today()) : undefined;
      out.push({ codice: code, descrizione: hit?.description ?? null, problema: r.problem });
    }
    return out;
  }

  async function get(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    await guard(actor, r.patientId, 'lettura_certificati_introduttivi');
    return view(r);
  }

  /**
   * La bozza proposta dalla cartella: il paziente con la residenza, il rappresentante legale dai
   * familiari (per un minore i recapiti sono i suoi, FAQ n. 5), il medico con il numero di
   * iscrizione all'ordine dell'ultimo certificato che ha scritto, il luogo delle sue stampe e la
   * data di oggi. Documento d'identità, tessera sanitaria e il resto li scrive il medico.
   */
  async function proposal(actor: Actor, p: PatientRow): Promise<Content> {
    const day = today();
    const minor = p.birthDate ? ageOn(p.birthDate, day) < 18 : false;
    const relatives = (
      await db
        .select()
        .from(patientRelative)
        .where(and(eq(patientRelative.patientId, p.id), isNull(patientRelative.removedAt)))
        .orderBy(patientRelative.createdAt)
    ).filter((r) => (!r.validFrom || r.validFrom <= day) && (!r.validTo || r.validTo >= day));
    const rep = representativeFor(relatives, minor);
    const [last] = await db
      .select({ n: sql<string | null>`${disabilityCertificate.content}->'doctor'->>'orderNumber'` })
      .from(disabilityCertificate)
      .where(
        and(
          eq(disabilityCertificate.doctorUserId, actor.userId),
          sql`coalesce(${disabilityCertificate.content}->'doctor'->>'orderNumber', '') <> ''`,
        ),
      )
      .orderBy(desc(disabilityCertificate.updatedAt))
      .limit(1);
    const layout = await doctorPrintLayout(db, actor.userId, actor.studioId);
    // Documento d'identità e tessera sanitaria dall'ultimo certificato del paziente non scartato
    // (D437): se il documento è scaduto, lo dicono i controlli.
    const [prev] = await db
      .select()
      .from(disabilityCertificate)
      .where(
        and(
          eq(disabilityCertificate.patientId, p.id),
          ne(disabilityCertificate.status, 'discarded'),
        ),
      )
      .orderBy(desc(disabilityCertificate.updatedAt))
      .limit(1);
    const before = prev ? contentOfRow(prev).patient : null;
    const e = emptyContent();
    return {
      ...e,
      patient: {
        ...e.patient,
        lastName: p.lastName,
        firstName: p.firstName,
        fiscalCode: orNull(p.fiscalCode)?.toUpperCase() ?? null,
        birthDate: p.birthDate,
        birthPlace: orNull(p.birthPlaceName),
        mobile: minor ? (rep?.phone ?? null) : orNull(p.phone),
        email: minor ? (rep?.email ?? null) : orNull(p.email),
        healthCardNumber: before?.healthCardNumber ?? null,
        document: before?.document ?? e.patient.document,
        residence: {
          street: orNull(p.residenceStreet),
          number: orNull(p.residenceNumber),
          town: orNull(p.residenceTown),
          province: orNull(p.residenceProvince)?.toUpperCase() ?? null,
          postalCode: orNull(p.residencePostalCode),
        },
      },
      representative: rep?.representative ?? null,
      // Per il certificato di prima: il sesso e l'ASL di appartenenza.
      preReform: { ...e.preReform, sex: p.sex, asl: orNull(p.asl) },
      doctor: {
        ...(await doctorNames(actor.userId)),
        orderNumber: last?.n ?? null,
        place: orNull(layout.place),
        date: day,
      },
    };
  }

  async function create(actor: Actor, patientId: string) {
    const { patient: p } = await guard(actor, patientId, 'bozza_certificato_introduttivo');
    const content = await proposal(actor, p);
    const [row] = await withActor(db, actor.userId, (tx) =>
      tx
        .insert(disabilityCertificate)
        .values({
          patientId,
          archiveId: p.archiveId,
          doctorUserId: actor.userId,
          content,
          preparedBy: actor.userId,
        })
        .returning(),
    );
    return view(row!);
  }

  /** I documenti scelti, fra gli allegati che il medico vede: nome, peso e tipo dal programma. */
  async function documentsOf(
    patientId: string,
    ids: string[],
    reservedAllowed: boolean,
  ): Promise<DisabilityDocument[]> {
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const byId = new Map(
      (await visiblePatientAttachments(db, patientId, reservedAllowed)).map((a) => [a.id, a]),
    );
    return unique.map((id) => {
      const a = byId.get(id);
      if (!a) throw new HttpError(400, 'Documento non trovato fra gli allegati del paziente');
      return { attachmentId: a.id, name: a.filename, size: a.sizeBytes, mimeType: a.mediaType };
    });
  }

  /**
   * I codici del catalogo ICD-9-CM in uso prendono la descrizione del catalogo, non quella mandata
   * dalla pagina. Un codice che non c'è resta, e i controlli lo dicono.
   */
  async function withCatalog(c: Content): Promise<Content> {
    const ref = deps.reference;
    if (!ref) return c;
    const lookup = async (x: { code: string; description: string | null }) => {
      const hit = await ref.diagnosis(x.code, today());
      return hit ? { code: hit.code, description: hit.description } : x;
    };
    const icd9 = [];
    for (const x of c.icd9) icd9.push(await lookup(x));
    const id = c.preReform.intellectualDisability;
    const preReform = id
      ? { ...c.preReform, intellectualDisability: await lookup(id) }
      : c.preReform;
    return { ...c, icd9, preReform };
  }

  async function update(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    const { reservedAllowed } = await guardOwn(actor, r, 'modifica_certificato_introduttivo');
    const to = check(r, 'edit');
    const b = contentBody.parse((body as { certificato?: unknown } | null)?.certificato ?? null);
    const documents = await documentsOf(
      r.patientId,
      b.documents.map((d) => d.attachmentId),
      reservedAllowed,
    );
    const edited = await withCatalog(contentOf(b, await doctorNames(r.doctorUserId), documents));
    // L'integrativo preparato da un certificato inviato (D437): tipo, certificato integrato,
    // procedura, anagrafica e rappresentante restano quelli del certificato inviato.
    const stored = contentOfRow(r);
    const content: Content =
      stored.kind === 'supplementary' && stored.integrates?.certificateId
        ? {
            ...edited,
            kind: 'supplementary',
            integrates: stored.integrates,
            procedure: stored.procedure,
            patient: stored.patient,
            representative: stored.representative,
          }
        : edited;
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(disabilityCertificate)
        .set({ status: to, content, updatedAt: now() })
        .where(and(eq(disabilityCertificate.id, r.id), eq(disabilityCertificate.status, r.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!);
  }

  /**
   * I controlli: quelli del servizio dell'INPS (packages/domain); con il catalogo ICD-9-CM in uso,
   * che i codici ci siano; che i documenti scelti siano ancora fra gli allegati del paziente (nel
   * certificato della riforma: quello di prima non ha i documenti).
   */
  async function issuesOf(
    c: Content,
    r: Row,
    reservedAllowed: boolean,
  ): Promise<{ problems: WorkInjuryIssue[]; warnings: WorkInjuryIssue[] }> {
    const day = today();
    const old = c.procedure === 'pre_reform';
    const codes = c.icd9.map((x) => x.code);
    if (old && c.preReform.intellectualDisability?.code)
      codes.push(c.preReform.intellectualDisability.code);
    let known: Set<string> | null = new Set();
    for (const code of codes) {
      const hit = deps.reference ? await deps.reference.diagnosis(code, day) : undefined;
      if (hit === undefined) {
        known = null;
        break;
      }
      if (hit) known.add(code.trim().toUpperCase());
    }
    const { problems, warnings } = checkDisabilityCertificate(c, { today: day, knownCodes: known });
    if (known === null && codes.length)
      warnings.push({
        field: 'icd9',
        message:
          'Il catalogo ICD-9-CM non è nelle banche dati: i codici non sono controllati con il catalogo',
      });
    if (!old && c.documents.length) {
      const visible = new Set(
        (await visiblePatientAttachments(db, r.patientId, reservedAllowed)).map((a) => a.id),
      );
      for (const f of c.documents)
        if (!visible.has(f.attachmentId))
          problems.push({
            field: 'documenti',
            message: `${f.name}: non è più fra gli allegati del paziente`,
          });
    }
    return { problems, warnings };
  }

  async function checkOnly(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    const { reservedAllowed } = await guard(
      actor,
      r.patientId,
      'controllo_certificato_introduttivo',
    );
    const { problems, warnings } = await issuesOf(await inputOf(r), r, reservedAllowed);
    return { problemi: problems, avvisi: warnings };
  }

  /**
   * L'invio, fatto dal medico nel servizio dell'INPS: il numero del certificato che l'INPS dà e
   * quando. Si registra su un certificato senza problemi; il certificato resta com'è, con il
   * medico fissato.
   */
  async function recordSending(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    const { reservedAllowed } = await guardOwn(actor, r, 'invio_certificato_introduttivo');
    const to = check(r, 'record_sending');
    const b = sendingBody.parse(body ?? {});
    const sentAt = new Date(b.inviatoIl);
    if (sentAt.getTime() > now().getTime() + CLOCK_SLACK_MS)
      throw new HttpError(400, 'L’invio non può essere dopo adesso');
    const c = await inputOf(r);
    if (c.doctor.date && romeDay(sentAt) < c.doctor.date)
      throw new HttpError(400, 'L’invio non può essere prima della data del certificato');
    const { problems } = await issuesOf(c, r, reservedAllowed);
    if (problems.length)
      throw new HttpError(
        409,
        'Il certificato ha dati da correggere: «Salva e controlla» dice quali',
        { problemi: problems },
      );
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(disabilityCertificate)
        .set({
          status: to,
          inpsNumber: b.numero,
          sentAt,
          sentRecordedAt: now(),
          sentRecordedBy: actor.userId,
          content: c,
          updatedAt: now(),
        })
        .where(and(eq(disabilityCertificate.id, r.id), eq(disabilityCertificate.status, r.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!);
  }

  async function discard(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'scarto_certificato_introduttivo');
    const to = check(r, 'discard');
    const { motivo } = discardBody.parse(body ?? {});
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(disabilityCertificate)
        .set({
          status: to,
          discardReason: motivo,
          discardedAt: now(),
          discardedBy: actor.userId,
          updatedAt: now(),
        })
        .where(and(eq(disabilityCertificate.id, r.id), eq(disabilityCertificate.status, r.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!);
  }

  /**
   * Il certificato integrativo preparato da un certificato inviato (D437): una bozza nuova dello
   * stesso medico con i dati di quello inviato e il suo numero dell'INPS; i giudizi restano vuoti.
   * L'integrativo di un integrativo integra lo stesso certificato introduttivo.
   */
  async function prepareSupplementary(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    const { patient: p } = await guardOwn(actor, r, 'integrativo_certificato_introduttivo');
    check(r, 'prepare_supplementary');
    const sent = contentOfRow(r);
    const content = supplementaryFrom(
      sent,
      { certificateId: r.id, inpsNumber: r.inpsNumber ?? '' },
      { ...sent.doctor, ...(await doctorNames(actor.userId)), date: today() },
    );
    const [row] = await withActor(db, actor.userId, (tx) =>
      tx
        .insert(disabilityCertificate)
        .values({
          patientId: r.patientId,
          archiveId: p.archiveId,
          doctorUserId: actor.userId,
          content,
          preparedBy: actor.userId,
        })
        .returning(),
    );
    return view(row!);
  }

  /**
   * Il certificato scaricato dal servizio dell'INPS (PDF) o la ricevuta firmata dal paziente (PDF o
   * immagine), su un certificato inviato (D437). Un file nuovo prende il posto di quello di prima,
   * che resta nello storico come tolto.
   */
  async function addSendingDocument(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'documento_certificato_introduttivo');
    check(r, 'sending_documents');
    const b = sendingDocumentBody.parse(body ?? {});
    const allowed: readonly string[] = DISABILITY_SENDING_DOCUMENT_TYPES[b.ruolo];
    if (!allowed.includes(b.file.tipo))
      throw new HttpError(
        400,
        b.ruolo === 'inps_certificate'
          ? 'Il certificato dell’INPS si allega in PDF'
          : 'La ricevuta si allega in PDF, JPEG o PNG',
      );
    const bytes = decodeFile(b.file);
    await withActor(db, actor.userId, async (tx) => {
      await tx
        .update(attachment)
        .set({
          removedAt: now(),
          removedBy: actor.userId,
          removeReason: 'Sostituito da un file nuovo',
        })
        .where(
          and(
            eq(attachment.disabilityCertificateId, r.id),
            eq(attachment.disabilityCertificateRole, b.ruolo),
            isNull(attachment.removedAt),
          ),
        );
      await storeAttachment(
        tx,
        r.patientId,
        { disabilityCertificateId: r.id, disabilityCertificateRole: b.ruolo },
        b.file,
        bytes,
        actor.userId,
      );
    });
    return view(r);
  }

  /** Un documento dell'invio, com'è arrivato. */
  async function readSendingDocument(actor: Actor, id: string, rawAttachmentId: unknown) {
    const r = await load(id, actor.studioId);
    await guard(actor, r.patientId, 'lettura_documento_certificato_introduttivo');
    const attachmentId = z.uuid().parse(rawAttachmentId);
    const [row] = await db
      .select({ a: attachment, c: attachmentContent })
      .from(attachment)
      .innerJoin(attachmentContent, eq(attachmentContent.attachmentId, attachment.id))
      .where(
        and(
          eq(attachment.id, attachmentId),
          eq(attachment.disabilityCertificateId, r.id),
          isNull(attachment.removedAt),
        ),
      );
    if (!row) throw new HttpError(404, 'Documento non trovato');
    return {
      name: servedName(row.a.filename, row.a.mediaType),
      mediaType: row.a.mediaType,
      content: row.c.content,
    };
  }

  /** «Togli» con il motivo: il documento resta nello storico. */
  async function removeSendingDocument(
    actor: Actor,
    id: string,
    rawAttachmentId: unknown,
    body: unknown,
  ) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'togli_documento_certificato_introduttivo');
    const attachmentId = z.uuid().parse(rawAttachmentId);
    const { motivo } = discardBody.parse(body ?? {});
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(attachment)
        .set({ removedAt: now(), removedBy: actor.userId, removeReason: motivo })
        .where(
          and(
            eq(attachment.id, attachmentId),
            eq(attachment.disabilityCertificateId, r.id),
            isNull(attachment.removedAt),
          ),
        )
        .returning({ id: attachment.id }),
    );
    if (!rows.length) throw new HttpError(404, 'Documento non trovato');
    return view(r);
  }

  /**
   * Un'immagine fra gli allegati che il medico vede, trasformata in PDF (D437): il servizio dell'
   * INPS accetta solo PDF. Il PDF è un allegato nuovo della stessa voce; l'immagine resta com'è.
   */
  async function pdfFromImage(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    const { reservedAllowed } = await guardOwn(
      actor,
      r,
      'pdf_da_immagine_certificato_introduttivo',
    );
    check(r, 'edit');
    const { allegatoId } = imageBody.parse(body ?? {});
    const a = (await visiblePatientAttachments(db, r.patientId, reservedAllowed)).find(
      (x) => x.id === allegatoId,
    );
    if (!a) throw new HttpError(404, 'Allegato non trovato fra quelli del paziente');
    if (a.mediaType !== 'image/jpeg' && a.mediaType !== 'image/png')
      throw new HttpError(400, 'Si trasformano in PDF solo le immagini JPEG e PNG');
    const owner = ownerOf(a);
    const [file] = await db
      .select({ content: attachmentContent.content })
      .from(attachmentContent)
      .where(eq(attachmentContent.attachmentId, a.id));
    if (!file) throw new HttpError(404, 'Il file dell’allegato non c’è');
    const at = now();
    const nome = pdfName(a.filename);
    const pdf = await imagePdf(file.content, a.mediaType, nome, at);
    if (pdf.length > ATTACHMENT_MAX_BYTES)
      throw new HttpError(
        400,
        'Il PDF supera il peso massimo degli allegati: l’immagine va ridotta',
      );
    const newId = await withActor(db, actor.userId, (tx) =>
      storeAttachment(
        tx,
        r.patientId,
        owner,
        { nome, tipo: 'application/pdf' },
        pdf,
        actor.userId,
        at,
      ),
    );
    return {
      id: newId,
      nome,
      tipo: 'application/pdf',
      dimensione: pdf.length,
      il: at.toISOString(),
    };
  }

  /**
   * La scheda: i dati nell'ordine dei passaggi del servizio dell'INPS, con i problemi e gli avvisi
   * ancora aperti in testa per una bozza e il numero dell'INPS per un certificato inviato. Serve a
   * ricopiare i dati nel servizio, o a tenerne copia: non è il certificato.
   */
  async function scheda(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    const { reservedAllowed } = await guard(actor, r.patientId, 'scheda_certificato_introduttivo');
    if (r.status === 'discarded') throw new HttpError(409, 'Il certificato è stato scartato');
    const c = await inputOf(r);
    const sentDay = r.status === 'sent' && r.sentAt ? romeDay(r.sentAt) : null;
    const day = sentDay ?? today();
    const { problems, warnings } =
      r.status === 'draft' ? await issuesOf(c, r, reservedAllowed) : { problems: [], warnings: [] };
    const documentation = await documentationOf(c, day);
    const layout = await doctorPrintLayout(db, r.doctorUserId, actor.studioId);
    // La data del documento: l'invio per un certificato inviato, la creazione per una bozza.
    const at = sentDay ? r.sentAt! : r.createdAt;
    const old = c.procedure === 'pre_reform';
    const state = {
      status: r.status,
      problems,
      warnings,
      sent: sentDay ? { at: r.sentAt!, number: r.inpsNumber ?? '' } : null,
      oldProcedure: old ? { deadline: sentDay ? oldProcedureDeadline(sentDay) : null } : null,
      documentation: documentation.patologie,
      documentationSource: documentation.atto ?? '',
      minor: isMinor(c, day),
    };
    const pdf = await renderTemplatePdf({
      title: old
        ? 'Certificato medico introduttivo di prima della riforma: dati per il servizio dell’INPS'
        : 'Certificato medico introduttivo: dati per il servizio dell’INPS',
      paragraphs: old ? preReformParagraphs(c, state) : certificateParagraphs(c, state),
      signature: null,
      layout,
      createdAt: at,
      paper: 'A4',
      parts: {
        reference: old
          ? 'Legge 20 aprile 2026, n. 50, e messaggio INPS n. 1377/2026: per chi ha almeno 70 anni con le due condizioni, fino al 31/12/2027; circolare INPS n. 42 del 17/2/2025, par. 1.1 e 1.3. Il certificato si invia dal servizio dell’INPS; la ricevuta, con il numero del certificato, si consegna al paziente.'
          : 'D.Lgs. 3 maggio 2024, n. 62, art. 8; servizio online dell’INPS «Certificato medico introduttivo» (tutorial per i medici certificatori del 25/05/2026). Il certificato si invia dal servizio dell’INPS.',
        notes: [],
        placeDate: [c.doctor.place ?? layout.place, italianDate(c.doctor.date ?? romeDay(at))]
          .filter(Boolean)
          .join(', '),
        otherSignatures: [],
      },
    });
    return { name: `certificato-introduttivo-${romeDay(at)}`, pdf };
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
    prepareSupplementary,
    addSendingDocument,
    readSendingDocument,
    removeSendingDocument,
    pdfFromImage,
  };
}
