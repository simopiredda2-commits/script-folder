import {
  AVAILABILITY_NAME_PATTERN,
  BENEFITS,
  canCancelSickLeave,
  canRectify,
  CERTIFICATE_STATUS_LABELS,
  certificateTransition,
  checkSickLeave,
  checkSickLeaveAddress,
  DOCTOR_ROLES,
  healthUnitsOfRegion,
  INTERRUPTED_SEND_AFTER_MINUTES,
  NO_HOUSE_NUMBER,
  PAPER_RECTIFICATION_REASON,
  nextDay,
  prognosisDays,
  SICK_LEAVE_TYPE_LABELS,
  SICK_LEAVE_TYPES,
  VISIT_TYPE_LABELS,
  VISIT_TYPES,
  type Benefit,
  type CertificateErrorKind,
  type CertificateEvent,
  type DoctorRole,
  type SickLeaveIssue,
  type SickLeaveType,
  type VisitType,
} from '@mmg/domain';
import type {
  DeliveryResult,
  ReminderSender,
  SickLeaveAddress,
  SickLeaveDoctor,
  SickLeaveGateway,
  SickLeaveMessage,
  SickLeaveResult,
} from '@mmg/integrations';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { secondsText, studioSendTimeoutMs } from '../admin/studio-service';
import type { AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { createCredentialService } from '../credentials/service';
import type { Database } from '../db/client';
import {
  appUser,
  certificateDelivery,
  certificateSubmission,
  doctorProfile,
  patient,
  sickLeaveCertificate,
  studio,
} from '../db/schema';
import { withActor } from '../db/tx';
import { HttpError } from '../http/errors';
import { guardPatient } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import type { ReferenceData } from '../reference/lookup';
import { doctorPrintLayout } from '../templates/service';
import {
  renderEmployerCertificate,
  renderPaperAttestation,
  renderPaperCertificate,
  renderWorkerCopy,
  type CertificateAddress,
  type CertificatePrintData,
  type PaperPrintData,
} from './pdf';

/**
 * Certificati di malattia telematici (tappa 8). Il medico prepara, controlla e invia all'INPS
 * tramite il Sistema TS (simulato); poi stampa o manda al lavoratore la copia (allegato A) e
 * l'attestato (allegato B). Rettifica entro la fine della prognosi, annullamento entro il giorno
 * dopo il rilascio (disciplinare del DM 18/4/2012, 3.3 e 3.4). Al datore di lavoro solo il
 * protocollo, se il lavoratore lo chiede (D88). Se la trasmissione non è possibile, il medico lo
 * rilascia su carta, da firmare e timbrare (D325). Tutto passa dalla guardia e finisce nel registro
 * degli accessi.
 */

type Row = typeof sickLeaveCertificate.$inferSelect;
type PatientRow = typeof patient.$inferSelect;
interface Availability {
  name: string | null;
  address: CertificateAddress | null;
}
/** Il certificato rettificato: il protocollo, che quello su carta non ha, e la data di rilascio. */
interface Rectified {
  protocol: string | null;
  releaseDate: string;
}
/**
 * I dati di copia e attestato come partono con il certificato. Le fotografie di prima (D325) hanno
 * anche il luogo, che il fac-simile del 2012 non ha più, e non hanno i codici di regione e ASL.
 */
interface Snapshot {
  worker: CertificatePrintData['worker'];
  doctor: CertificatePrintData['doctor'];
  /**
   * Su carta (D325): intestazione, timbro e luogo del medico, e la descrizione del codice della
   * diagnosi nel catalogo ICD-9-CM in vigore, come al rilascio: la stampa resta la stessa.
   */
  paper?: {
    header: string[];
    headerAlign: 'left' | 'center';
    stamp: string[];
    place: string | null;
    diagnosisTitle: string | null;
  };
}

export interface CertificateDeps {
  db: Database;
  gateway: SickLeaveGateway;
  sender: ReminderSender;
  credentials: Pick<ReturnType<typeof createCredentialService>, 'authFor' | 'authRefused'>;
  /**
   * Banca dati dei comuni, per la provincia di nascita sulla copia; catalogo delle diagnosi, per la
   * descrizione del codice sul certificato su carta (D325).
   */
  reference?: Pick<ReferenceData, 'municipality'> & Partial<Pick<ReferenceData, 'diagnosis'>>;
  now?: () => Date;
  /**
   * Tempo massimo di attesa dell'INPS (D105). Per difetto lo stesso delle ricette: l'impostazione
   * dello studio, letta a ogni chiamata (`studio.sendTimeoutSeconds`, 8 secondi per difetto); un
   * valore dato qui (lo usano le prove) vale sopra quello dello studio.
   */
  sendTimeoutMs?: number;
}

const addressBody = z
  .object({
    via: z.string().trim().max(50),
    civico: z.string().trim().max(15).optional(),
    cap: z.string().trim().max(5),
    comune: z.string().trim().max(25),
    provincia: z.string().trim().max(2),
  })
  .strict();

const fields = {
  tipo: z.enum(SICK_LEAVE_TYPES).optional(),
  visita: z.enum(VISIT_TYPES).optional(),
  ruolo: z.enum(DOCTOR_ROLES).optional(),
  dataRilascio: z.iso.date().optional(),
  dataInizio: z.iso.date().optional(),
  dataFine: z.iso.date().optional(),
  codiceDiagnosi: z.string().trim().max(10).nullish(),
  noteDiagnosi: z.string().trim().max(1000).nullish(),
  giornataLavorata: z.boolean().optional(),
  trauma: z.boolean().optional(),
  agevolazioni: z.enum(BENEFITS).nullish(),
  residenza: addressBody.optional(),
  reperibilita: z
    .object({ nominativo: z.string().trim().max(24).nullish(), indirizzo: addressBody.nullish() })
    .strict()
    .nullish(),
};
const createBody = z.object({ ...fields, continuaDa: z.uuid().optional() }).strict();
const updateBody = z.object(fields).strict();
const rectifyBody = z.object({ dataFine: z.iso.date() }).strict();
const cancelBody = z.object({ motivo: z.string().trim().min(3).max(500) }).strict();
/**
 * Rilascio su carta (D325): perché la trasmissione non è stata possibile e, dopo un invio rimasto
 * senza risposta, che l'INPS ha detto che il certificato non è arrivato.
 */
const paperBody = z
  .object({
    motivo: z.string().trim().min(3).max(500),
    nonArrivato: z.literal(true).optional(),
  })
  .strict();
/** Esito di un invio rimasto senza risposta, come lo dice l'INPS al medico (D233). */
const settleBody = z.discriminatedUnion('esito', [
  z.object({ esito: z.literal('non_arrivato') }).strict(),
  z
    .object({
      esito: z.literal('arrivato'),
      protocollo: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9]{1,40}$/, 'Il protocollo ha solo lettere e cifre, al più 40'),
    })
    .strict(),
]);
/** Ambiente degli esiti segnati a mano dal medico, fra gli invii all'INPS (D233). */
const MANUAL_ENVIRONMENT = 'manuale';
const deliverBody = z
  .object({
    canale: z.enum(['email', 'sms', 'email_datore']),
    /** Al datore di lavoro solo se lo chiede il lavoratore (D88). */
    richiestaDelLavoratore: z.literal(true).optional(),
  })
  .strict();

const toAddress = (a: z.infer<typeof addressBody>): CertificateAddress => ({
  street: a.via,
  number: a.civico ?? '',
  postalCode: a.cap,
  town: a.comune,
  province: a.provincia.toUpperCase(),
});
const fromAddress = (a: CertificateAddress | null | undefined) =>
  a
    ? { via: a.street, civico: a.number, cap: a.postalCode, comune: a.town, provincia: a.province }
    : null;
const toAvailability = (r: z.infer<typeof fields.reperibilita>): Availability | null =>
  r && (r.nominativo || r.indirizzo)
    ? { name: r.nominativo || null, address: r.indirizzo ? toAddress(r.indirizzo) : null }
    : null;
/** Per l'INPS: senza numero civico vale «SNC» (specifiche, elemento civico). */
const forInps = (a: CertificateAddress): SickLeaveAddress => ({
  ...a,
  number: a.number.trim() || NO_HOUSE_NUMBER,
});
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function createCertificateService(deps: CertificateDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const today = () => studioDate(now());

  /** Un certificato «in invio» da più di INTERRUPTED_SEND_AFTER_MINUTES: l'invio si è interrotto. */
  const interrupted = (c: { status: string; signedAt: Date | null }) =>
    c.status === 'sending' &&
    c.signedAt !== null &&
    now().getTime() - c.signedAt.getTime() >= INTERRUPTED_SEND_AFTER_MINUTES * 60_000;

  async function load(id: string, studioId: string): Promise<Row> {
    const [row] = await db
      .select({ c: sickLeaveCertificate })
      .from(sickLeaveCertificate)
      .innerJoin(patient, eq(patient.id, sickLeaveCertificate.patientId))
      .where(and(eq(sickLeaveCertificate.id, id), eq(patient.studioId, studioId)));
    if (!row) throw new HttpError(404, 'Certificato non trovato');
    return row.c;
  }

  /** I certificati contengono la diagnosi: solo il medico, con il registro degli accessi. */
  const guard = (actor: Actor, patientId: string, act: AccessAction) =>
    guardPatient(db, actor, patientId, 'certificate.sign_send', act);

  function check(c: Row, event: CertificateEvent, extra: { notArrived?: boolean } = {}) {
    const r = certificateTransition(c.status, event, {
      lastErrorKind: c.lastErrorKind,
      ...extra,
    });
    if (!r.ok) throw new HttpError(409, r.reason);
    return r.to;
  }

  async function patientRow(id: string): Promise<PatientRow> {
    const [p] = await db.select().from(patient).where(eq(patient.id, id));
    return p!;
  }

  async function profileOf(userId: string) {
    const [p] = await db.select().from(doctorProfile).where(eq(doctorProfile.userId, userId));
    return p ?? null;
  }

  const residenceOf = (p: PatientRow): CertificateAddress => ({
    street: p.residenceStreet ?? '',
    number: p.residenceNumber ?? '',
    postalCode: p.residencePostalCode ?? '',
    town: p.residenceTown ?? '',
    province: (p.residenceProvince ?? '').toUpperCase(),
  });

  /**
   * I certificati rettificati: il protocollo del telematico e, per quello su carta, che non ne ha
   * uno, la data di rilascio (D325).
   */
  async function rectifiedOf(ids: (string | null)[]) {
    const wanted = ids.filter((x): x is string => !!x);
    if (!wanted.length) return new Map<string, Rectified>();
    const rows = await db
      .select({
        id: sickLeaveCertificate.id,
        protocol: sickLeaveCertificate.protocol,
        releaseDate: sickLeaveCertificate.releaseDate,
      })
      .from(sickLeaveCertificate)
      .where(inArray(sickLeaveCertificate.id, wanted));
    return new Map(rows.map((r) => [r.id, { protocol: r.protocol, releaseDate: r.releaseDate }]));
  }

  /** Su carta solo se la trasmissione non è stata possibile (D325). */
  const paperPossible = (c: Row) =>
    c.status === 'error' &&
    (c.lastErrorKind === 'unreachable' ||
      c.lastErrorKind === 'timeout' ||
      c.lastErrorKind === 'auth');

  function view(c: Row, rectified: Rectified | null) {
    const t = today();
    const cancel = certificateTransition(c.status, 'cancel', {
      lastErrorKind: c.lastErrorKind,
    });
    const availability = c.availability as Availability | null;
    return {
      id: c.id,
      stato: c.status,
      etichettaStato: CERTIFICATE_STATUS_LABELS[c.status],
      tipo: c.type,
      etichettaTipo: SICK_LEAVE_TYPE_LABELS[c.type as SickLeaveType],
      visita: c.visit,
      etichettaVisita: VISIT_TYPE_LABELS[c.visit as VisitType],
      ruolo: c.role,
      dataRilascio: c.releaseDate,
      dataInizio: c.startDate,
      dataFine: c.endDate,
      giorni: prognosisDays(c.startDate, c.endDate),
      codiceDiagnosi: c.diagnosisCode,
      noteDiagnosi: c.diagnosisNotes,
      giornataLavorata: c.workedDay,
      trauma: c.trauma,
      agevolazioni: c.benefits,
      residenza: fromAddress(c.residence as CertificateAddress),
      reperibilita: availability
        ? { nominativo: availability.name, indirizzo: fromAddress(availability.address) }
        : null,
      protocollo: c.protocol,
      ricevutoIl: c.receivedAt,
      rettificaDi: rectified?.protocol ?? null,
      /** Rettifica su carta: la data di rilascio del certificato su carta rettificato (D325). */
      rettificaDelCartaceoDel: rectified && !rectified.protocol ? rectified.releaseDate : null,
      /** Rilasciato su carta (D325): quando e perché; resta anche dopo rettifica o annullamento. */
      cartaceo: c.paperIssuedAt ? { il: c.paperIssuedAt, motivo: c.paperReason } : null,
      /** Si può rilasciare su carta; dopo un invio senza risposta, se l'INPS dice che non c'è. */
      suCarta: paperPossible(c),
      suCartaDopoRispostaMancata: paperPossible(c) && c.lastErrorKind === 'timeout',
      annullamento: c.cancelledAt
        ? { protocollo: c.cancelProtocol, il: c.cancelledAt, motivo: c.cancelReason }
        : null,
      errore:
        c.status === 'error'
          ? { tipo: c.lastErrorKind, codice: c.lastErrorCode, messaggio: c.lastErrorMessage }
          : null,
      // Annullamento: all'INPS entro il giorno dopo il rilascio; su carta, nel programma, con lo
      // stesso termine (D325).
      annullabile:
        c.status === 'sent' || c.status === 'paper'
          ? canCancelSickLeave({ releaseDate: c.releaseDate }, t).ok
          : cancel.ok,
      rettificabile: c.status === 'sent' && t <= c.endDate,
      rettificabileSuCarta: c.status === 'paper' && t <= c.endDate,
      continuabile: c.status === 'sent' || c.status === 'paper',
      /** «In invio» da più di INTERRUPTED_SEND_AFTER_MINUTES: l'esito lo segna il medico (D233). */
      invioInterrotto: interrupted(c),
      inviatoIl: c.signedAt,
    };
  }

  async function viewOne(c: Row) {
    const rectified = await rectifiedOf([c.rectifiesId]);
    return view(c, c.rectifiesId ? (rectified.get(c.rectifiesId) ?? null) : null);
  }

  /** Certificati del paziente, con i recapiti per le consegne (presenti o no). */
  async function list(actor: Actor, patientId: string) {
    const { patient: p } = await guard(actor, patientId, 'lettura_certificati');
    const rows = await db
      .select()
      .from(sickLeaveCertificate)
      .where(eq(sickLeaveCertificate.patientId, patientId))
      .orderBy(desc(sickLeaveCertificate.releaseDate), desc(sickLeaveCertificate.createdAt));
    const rectified = await rectifiedOf(rows.map((r) => r.rectifiesId));
    return {
      certificati: rows.map((r) =>
        view(r, r.rectifiesId ? (rectified.get(r.rectifiesId) ?? null) : null),
      ),
      residenza: fromAddress(residenceOf(p)),
      recapiti: { email: !!p.email, telefono: !!p.phone, emailDatore: !!p.employerEmail },
    };
  }

  async function get(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'lettura_certificati');
    return viewOne(c);
  }

  async function create(actor: Actor, patientId: string, body: unknown) {
    const { patient: p } = await guard(actor, patientId, 'certificato_bozza');
    const b = createBody.parse(body ?? {});
    let base: Partial<Row> = {};
    if (b.continuaDa) {
      const prev = await load(b.continuaDa, actor.studioId);
      if (prev.patientId !== patientId)
        throw new HttpError(400, 'Il certificato da continuare è di un altro paziente');
      // Anche un certificato su carta si continua: la continuazione si trasmette (D325).
      if (prev.status !== 'sent' && prev.status !== 'paper')
        throw new HttpError(409, 'Si continua solo un certificato inviato o rilasciato su carta');
      // Continuazione: dal giorno dopo la fine della prognosi precedente, con gli stessi dati.
      base = {
        type: 'C',
        visit: prev.visit,
        startDate: nextDay(prev.endDate),
        endDate: nextDay(prev.endDate),
        diagnosisCode: prev.diagnosisCode,
        diagnosisNotes: prev.diagnosisNotes,
        benefits: prev.benefits,
        residence: prev.residence,
        availability: prev.availability,
      };
    }
    const t = today();
    const start = b.dataInizio ?? base.startDate ?? t;
    const [row] = await withActor(db, actor.userId, (tx) =>
      tx
        .insert(sickLeaveCertificate)
        .values({
          patientId,
          archiveId: p.archiveId,
          preparedBy: actor.userId,
          type: b.tipo ?? base.type ?? 'I',
          visit: b.visita ?? base.visit ?? 'A',
          role: b.ruolo ?? 'S',
          releaseDate: b.dataRilascio ?? t,
          startDate: start,
          endDate: b.dataFine ?? base.endDate ?? start,
          diagnosisCode: b.codiceDiagnosi ?? base.diagnosisCode ?? null,
          diagnosisNotes: b.noteDiagnosi ?? base.diagnosisNotes ?? null,
          workedDay: b.giornataLavorata ?? false,
          trauma: b.trauma ?? false,
          benefits: b.agevolazioni ?? base.benefits ?? null,
          residence: b.residenza ? toAddress(b.residenza) : (base.residence ?? residenceOf(p)),
          availability:
            b.reperibilita !== undefined
              ? toAvailability(b.reperibilita)
              : (base.availability ?? null),
        })
        .returning(),
    );
    return viewOne(row!);
  }

  async function update(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'certificato_modifica');
    const to = check(c, 'edit');
    const b = updateBody.parse(body ?? {});
    const set: Partial<typeof sickLeaveCertificate.$inferInsert> = {
      status: to,
      updatedAt: now(),
      ...(c.status === 'error'
        ? { lastErrorKind: null, lastErrorCode: null, lastErrorMessage: null }
        : {}),
      ...(b.tipo ? { type: b.tipo } : {}),
      ...(b.visita ? { visit: b.visita } : {}),
      ...(b.ruolo ? { role: b.ruolo } : {}),
      ...(b.dataRilascio ? { releaseDate: b.dataRilascio } : {}),
      ...(b.dataInizio ? { startDate: b.dataInizio } : {}),
      ...(b.dataFine ? { endDate: b.dataFine } : {}),
      ...(b.codiceDiagnosi !== undefined ? { diagnosisCode: b.codiceDiagnosi || null } : {}),
      ...(b.noteDiagnosi !== undefined ? { diagnosisNotes: b.noteDiagnosi || null } : {}),
      ...(b.giornataLavorata !== undefined ? { workedDay: b.giornataLavorata } : {}),
      ...(b.trauma !== undefined ? { trauma: b.trauma } : {}),
      ...(b.agevolazioni !== undefined ? { benefits: b.agevolazioni ?? null } : {}),
      ...(b.residenza ? { residence: toAddress(b.residenza) } : {}),
      ...(b.reperibilita !== undefined ? { availability: toAvailability(b.reperibilita) } : {}),
    };
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(sickLeaveCertificate)
        .set(set)
        .where(and(eq(sickLeaveCertificate.id, c.id), eq(sickLeaveCertificate.status, c.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return viewOne(rows[0]!);
  }

  /** I controlli dell'INPS ripetuti qui, con i suoi codici: l'errore si vede prima dell'invio. */
  /**
   * Codici della regione e dell'ASL del medico, come li vuole il certificato (codiceRegione e
   * codiceAsl: disciplinare del DM 18/4/2012, 5.2; specifiche 3.2 del Sistema TS, 5.3.1): la
   * regione dello studio e l'ASL del medico, nell'elenco delle aziende sanitarie del Ministero.
   */
  async function healthUnitCodes(studioId: string, profile: Awaited<ReturnType<typeof profileOf>>) {
    const [st] = await db
      .select({ region: studio.regionName })
      .from(studio)
      .where(eq(studio.id, studioId));
    const units = healthUnitsOfRegion(st?.region);
    const aslCode = profile?.aslCode?.trim() || null;
    return {
      regionCode: units?.[0]?.regionCode ?? null,
      aslCode,
      known: !!(units && aslCode && units.some((u) => u.code === aslCode)),
    };
  }
  type HealthUnitCodes = Awaited<ReturnType<typeof healthUnitCodes>>;

  /** I rifiuti del SAC sui codici del medico (221, 222, 223), ripetuti prima dell'invio. */
  function healthUnitIssues(u: HealthUnitCodes): SickLeaveIssue[] {
    if (!u.regionCode)
      return [
        {
          code: '221',
          message:
            'Manca la regione dello studio, o non è fra quelle dell’elenco delle aziende sanitarie del Ministero della Salute: il certificato vuole il codice della regione. La scrive l’amministratore in Strumenti › Dati dello studio',
        },
      ];
    if (!u.aslCode)
      return [
        {
          code: '222',
          message:
            'Manca il codice dell’ASL del medico: il certificato lo vuole. Lo scrive l’amministratore nei dati del medico, in Strumenti › Utenti e ruoli',
        },
      ];
    if (!u.known)
      return [
        {
          code: '223',
          message: `Il codice dell’ASL del medico (${u.aslCode}) non è fra le aziende della regione dello studio nell’elenco del Ministero della Salute: lo corregge l’amministratore nei dati del medico, in Strumenti › Utenti e ruoli`,
        },
      ];
    return [];
  }

  function issuesOf(
    c: Row,
    p: PatientRow,
    profile: Awaited<ReturnType<typeof profileOf>>,
    unit: HealthUnitCodes,
  ): SickLeaveIssue[] {
    const issues = checkSickLeave(
      {
        type: c.type as SickLeaveType,
        visit: c.visit as VisitType,
        releaseDate: c.releaseDate,
        startDate: c.startDate,
        endDate: c.endDate,
        diagnosisCode: c.diagnosisCode,
        diagnosisNotes: c.diagnosisNotes,
        workedDay: c.workedDay,
      },
      { today: today(), workerBirthDate: p.birthDate },
    );
    if (c.endDate < c.startDate)
      issues.push({
        code: '543',
        message: 'Data di fine prognosi: non può essere prima dell’inizio',
      });
    issues.push(...checkSickLeaveAddress(c.residence as CertificateAddress, 'residenza'));
    const availability = c.availability as Availability | null;
    if (availability?.name && !AVAILABILITY_NAME_PATTERN.test(availability.name))
      issues.push({
        code: '491',
        message:
          'Nominativo presso l’abitazione: da 2 a 24 lettere, spazi o apostrofo, senza accenti (reperibilità)',
      });
    if (availability?.address)
      issues.push(...checkSickLeaveAddress(availability.address, 'reperibilita'));
    if (!profile?.fiscalCode)
      issues.push({ code: '233', message: 'Manca il codice fiscale del medico nel profilo' });
    issues.push(...healthUnitIssues(unit));
    return issues;
  }

  async function checkOnly(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'certificato_controllo');
    const profile = await profileOf(actor.userId);
    const issues = issuesOf(
      c,
      await patientRow(c.patientId),
      profile,
      await healthUnitCodes(actor.studioId, profile),
    );
    return { problemi: issues };
  }

  /**
   * I dati che vanno sulla copia e sull'attestato, fissati all'invio: il lavoratore e il medico
   * che firma (chi invia ora, oppure chi aveva firmato l'invio rimasto senza risposta, D233).
   */
  async function snapshotOf(
    c: Row,
    p: PatientRow,
    studioId: string,
    doctor: { userId: string; displayName: string },
  ): Promise<Snapshot> {
    const profile = await profileOf(doctor.userId);
    let birthProvince: string | null = null;
    if (p.birthPlaceCode && deps.reference) {
      try {
        birthProvince =
          (await deps.reference.municipality(p.birthPlaceCode, today()))?.provinceAbbr ?? null;
      } catch {
        birthProvince = null;
      }
    }
    const unit = await healthUnitCodes(studioId, profile);
    return {
      worker: {
        lastName: p.lastName,
        firstName: p.firstName,
        fiscalCode: p.fiscalCode,
        birthDate: p.birthDate,
        birthPlace: p.birthPlaceName,
        birthProvince,
      },
      doctor: {
        name: doctor.displayName,
        regionCode: unit.regionCode,
        aslCode: unit.aslCode,
      },
    };
  }

  /**
   * Il medico come lo vuole il Sistema TS in ogni richiesta, invio, rettifica e annullamento: con
   * i codici di regione e ASL, che si controllano qui come li controlla il SAC.
   */
  async function doctorOf(actor: Actor): Promise<SickLeaveDoctor> {
    const profile = await profileOf(actor.userId);
    const unit = await healthUnitCodes(actor.studioId, profile);
    const problems = healthUnitIssues(unit);
    if (problems.length || !unit.regionCode || !unit.aslCode)
      throw new HttpError(422, problems.map((i) => `${i.code}: ${i.message}`).join('\n'), {
        problemi: problems,
      });
    return {
      userId: actor.userId,
      name: actor.displayName,
      fiscalCode: profile?.fiscalCode ?? '',
      regionCode: unit.regionCode,
      aslCode: unit.aslCode,
    };
  }

  /** Risposta entro il tempo massimo dello studio, altrimenti esito incerto. */
  async function inTime(
    actor: Actor,
    call: () => Promise<SickLeaveResult>,
  ): Promise<SickLeaveResult> {
    const ms = deps.sendTimeoutMs ?? (await studioSendTimeoutMs(db, actor.studioId));
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        call(),
        new Promise<SickLeaveResult>((ok) => {
          timer = setTimeout(
            () =>
              ok({
                outcome: 'timeout',
                message: `Nessuna risposta entro ${secondsText(ms)}: non si sa se è arrivato all’INPS`,
              }),
            ms,
          );
        }),
      ]);
    } catch (err) {
      return { outcome: 'timeout', message: `Errore dell'adattatore: ${String(err)}` };
    } finally {
      clearTimeout(timer);
    }
  }

  async function record(
    actor: Actor,
    certificateId: string,
    operation: 'invio' | 'rettifica' | 'annullamento',
    request: unknown,
    result: SickLeaveResult,
    started: number,
  ) {
    await db.insert(certificateSubmission).values({
      certificateId,
      operation,
      environment: deps.gateway.environment,
      userId: actor.userId,
      request,
      response: 'raw' in result ? result.raw : null,
      outcome: result.outcome,
      errorCode: result.outcome === 'rejected' ? result.code : null,
      errorMessage: result.outcome === 'accepted' ? null : result.message,
      durationMs: Date.now() - started,
    });
  }

  /** Esito non riuscito di rettifica o annullamento, detto in chiaro. */
  async function refused(actor: Actor, result: Exclude<SickLeaveResult, { outcome: 'accepted' }>) {
    if (result.outcome === 'rejected' && result.authProblem) {
      await deps.credentials.authRefused(
        actor,
        'certificato_inps',
        result.authProblem,
        `${result.code}: ${result.message}`,
      );
      throw new HttpError(
        422,
        `${result.message}. Controlla utente, password e PIN del Sistema TS in «Credenziali dei servizi».`,
        { codice: 'CREDENZIALI_RIFIUTATE', servizio: 'sistema-ts' },
      );
    }
    if (result.outcome === 'rejected')
      throw new HttpError(409, `L’INPS ha rifiutato (${result.code}): ${result.message}`);
    throw new HttpError(503, result.message);
  }

  async function send(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'certificato_invio');
    const p = await patientRow(c.patientId);
    const profile = await profileOf(actor.userId);
    const issues = issuesOf(c, p, profile, await healthUnitCodes(actor.studioId, profile));
    if (issues.length)
      throw new HttpError(422, issues.map((i) => `${i.code}: ${i.message}`).join('\n'), {
        problemi: issues,
      });
    check(c, 'start_sending');
    const auth = await deps.credentials.authFor(actor.userId, 'certificato_inps');
    // I dati di copia e attestato come partono: restano con il certificato dalla firma, per l'esito
    // segnato a mano se il servizio si ferma prima della risposta (D239).
    const snapshot = await snapshotOf(c, p, actor.studioId, actor);
    // L'ora della firma segna questo invio: l'esito si scrive solo se è ancora lui (D233).
    const claimedAt = now();
    const claimed = await withActor(db, actor.userId, (tx) =>
      tx
        .update(sickLeaveCertificate)
        .set({
          status: 'sending',
          signedBy: actor.userId,
          signedAt: claimedAt,
          snapshot,
          updatedAt: now(),
        })
        .where(and(eq(sickLeaveCertificate.id, c.id), eq(sickLeaveCertificate.status, c.status)))
        .returning({ id: sickLeaveCertificate.id }),
    );
    if (!claimed.length)
      throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');

    const availability = c.availability as Availability | null;
    const message: SickLeaveMessage = {
      localId: c.id,
      doctor: await doctorOf(actor),
      workerFiscalCode: p.fiscalCode,
      residence: forInps(c.residence as CertificateAddress),
      availability: availability
        ? {
            name: availability.name,
            address: availability.address ? forInps(availability.address) : null,
          }
        : null,
      sickness: {
        role: c.role as DoctorRole,
        releaseDate: c.releaseDate,
        startDate: c.startDate,
        endDate: c.endDate,
        visit: c.visit as VisitType,
        type: c.type as SickLeaveType,
        diagnosisCode: c.diagnosisCode,
        diagnosisNotes: c.diagnosisNotes,
        workedDay: c.workedDay,
        trauma: c.trauma,
        benefits: c.benefits as Benefit | null,
      },
    };
    const started = Date.now();
    let result = await inTime(actor, () => deps.gateway.send(message, auth));
    const authProblem = result.outcome === 'rejected' ? (result.authProblem ?? null) : null;
    if (result.outcome === 'rejected' && authProblem) {
      await deps.credentials.authRefused(
        actor,
        'certificato_inps',
        authProblem,
        `${result.code}: ${result.message}`,
      );
      result = {
        ...result,
        message: `${result.message}. Controlla utente, password e PIN del Sistema TS in «Credenziali dei servizi» e rimanda.`,
      };
    }
    await record(actor, c.id, 'invio', message, result, started);
    const kind: CertificateErrorKind | null =
      result.outcome === 'accepted'
        ? null
        : authProblem
          ? 'auth'
          : result.outcome === 'rejected'
            ? 'rejected'
            : result.outcome;
    // Se intanto il medico ha segnato a mano l'esito di questo invio, rimasto senza risposta per
    // più di INTERRUPTED_SEND_AFTER_MINUTES, la risposta arrivata ora resta fra gli invii
    // all'INPS e non cambia più il certificato (D233).
    const applied = await withActor(db, actor.userId, (tx) =>
      tx
        .update(sickLeaveCertificate)
        .set(
          result.outcome === 'accepted'
            ? {
                status: 'sent',
                protocol: result.protocol,
                receivedAt: new Date(result.receivedAt),
                snapshot,
                lastErrorKind: null,
                lastErrorCode: null,
                lastErrorMessage: null,
                updatedAt: now(),
              }
            : {
                status: 'error',
                lastErrorKind: kind,
                lastErrorCode: result.outcome === 'rejected' ? result.code : null,
                lastErrorMessage: result.message,
                snapshot: null,
                updatedAt: now(),
              },
        )
        .where(
          and(
            eq(sickLeaveCertificate.id, c.id),
            eq(sickLeaveCertificate.status, 'sending'),
            eq(sickLeaveCertificate.signedBy, actor.userId),
            eq(sickLeaveCertificate.signedAt, claimedAt),
          ),
        )
        .returning({ id: sickLeaveCertificate.id }),
    );
    if (!applied.length)
      throw new HttpError(
        409,
        'Nel frattempo l’esito di questo invio è stato segnato a mano: la risposta arrivata ora resta fra gli invii all’INPS. Ricarica la pagina per vedere il certificato',
      );
    return {
      esito: kind ?? 'accepted',
      protocollo: result.outcome === 'accepted' ? result.protocol : null,
      ricevutoIl: result.outcome === 'accepted' ? result.receivedAt : null,
      messaggio: result.outcome === 'accepted' ? null : result.message,
    };
  }

  /**
   * Esito di un invio rimasto senza risposta (D233): il servizio si è fermato mentre aspettava
   * l'INPS. Il medico gli ha chiesto se il certificato è arrivato e segna la risposta: non
   * arrivato, e torna da inviare come quando l'INPS non risponde; arrivato, con il protocollo.
   * Come data di ricezione vale l'ora in cui era partito l'invio. Il certificato resta bloccato
   * finché l'esito non è scritto: due esiti insieme non passano tutti e due, e l'invio di prima, se
   * poi risponde, non scrive sopra.
   */
  async function settleInterrupted(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'certificato_esito_invio');
    const input = settleBody.parse(body ?? {});
    check(c, input.esito === 'arrivato' ? 'settle_arrived' : 'settle_not_arrived');
    if (!interrupted(c))
      throw new HttpError(
        409,
        `L’invio è cominciato da meno di ${INTERRUPTED_SEND_AFTER_MINUTES} minuti: potrebbe essere ancora in corso. Aspetta, poi segna l’esito`,
      );
    const signedAt = c.signedAt!;
    const arrived = input.esito === 'arrivato' ? input : null;
    // Copia e attestato con i dati partiti con quell'invio, fotografati alla firma (D239); per un
    // certificato firmato prima della fotografia, con i dati di chi l'aveva firmato.
    let snapshot: Snapshot | null = null;
    if (arrived) {
      snapshot = c.snapshot as Snapshot | null;
      if (!snapshot) {
        const [signer] = await db
          .select({ displayName: appUser.displayName })
          .from(appUser)
          .where(eq(appUser.id, c.signedBy!));
        snapshot = await snapshotOf(c, await patientRow(c.patientId), actor.studioId, {
          userId: c.signedBy!,
          displayName: signer?.displayName ?? '',
        });
      }
    }
    const notArrived = 'Non arrivato all’INPS, secondo l’INPS: si può rimandare';
    await withActor(db, actor.userId, async (tx) => {
      const [row] = await tx
        .select({ status: sickLeaveCertificate.status, signedAt: sickLeaveCertificate.signedAt })
        .from(sickLeaveCertificate)
        .where(eq(sickLeaveCertificate.id, c.id))
        .for('update', { of: sickLeaveCertificate });
      if (row?.status !== 'sending' || row.signedAt?.getTime() !== signedAt.getTime())
        throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica la pagina');
      await tx.insert(certificateSubmission).values({
        certificateId: c.id,
        operation: 'esito',
        environment: MANUAL_ENVIRONMENT,
        userId: actor.userId,
        request: arrived
          ? { esito: 'arrivato', protocollo: arrived.protocollo }
          : { esito: 'non_arrivato' },
        response: null,
        outcome: arrived ? 'accepted' : 'unreachable',
        errorCode: null,
        errorMessage: arrived ? null : notArrived,
        durationMs: null,
      });
      await tx
        .update(sickLeaveCertificate)
        .set(
          arrived
            ? {
                status: 'sent',
                protocol: arrived.protocollo,
                receivedAt: signedAt,
                snapshot,
                lastErrorKind: null,
                lastErrorCode: null,
                lastErrorMessage: null,
                updatedAt: now(),
              }
            : {
                status: 'error',
                lastErrorKind: 'unreachable',
                lastErrorCode: null,
                lastErrorMessage: notArrived,
                snapshot: null,
                updatedAt: now(),
              },
        )
        .where(eq(sickLeaveCertificate.id, c.id));
    });
    return {
      stato: arrived ? ('sent' as const) : ('error' as const),
      protocollo: arrived?.protocollo ?? null,
      messaggio: arrived ? null : notArrived,
    };
  }

  /** Rettifica: anticipa la fine della prognosi; certificato nuovo con protocollo nuovo (3.3). */
  async function rectify(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'certificato_rettifica');
    const { dataFine } = rectifyBody.parse(body ?? {});
    check(c, 'rectify');
    const allowed = canRectify({ endDate: c.endDate }, dataFine, today());
    if (!allowed.ok) throw new HttpError(409, allowed.reason);
    if (dataFine < c.releaseDate || dataFine < c.startDate)
      throw new HttpError(
        422,
        '24: La nuova fine della prognosi non può essere prima del rilascio né dell’inizio della malattia',
      );
    const auth = await deps.credentials.authFor(actor.userId, 'certificato_inps');
    const p = await patientRow(c.patientId);
    const request = {
      protocol: c.protocol!,
      endDate: dataFine,
      workerFiscalCode: p.fiscalCode,
      doctor: await doctorOf(actor),
    };
    const started = Date.now();
    const result = await inTime(actor, () => deps.gateway.rectify(request, auth));
    await record(actor, c.id, 'rettifica', request, result, started);
    if (result.outcome !== 'accepted') return refused(actor, result);
    const [created] = await withActor(db, actor.userId, async (tx) => {
      const rows = await tx
        .insert(sickLeaveCertificate)
        .values({
          ...c,
          id: undefined,
          status: 'sent',
          endDate: dataFine,
          protocol: result.protocol,
          receivedAt: new Date(result.receivedAt),
          rectifiesId: c.id,
          preparedBy: actor.userId,
          signedBy: actor.userId,
          signedAt: now(),
          createdAt: now(),
          updatedAt: now(),
        })
        .returning();
      await tx
        .update(sickLeaveCertificate)
        .set({ status: 'rectified', updatedAt: now() })
        .where(eq(sickLeaveCertificate.id, c.id));
      return rows;
    });
    return { esito: 'accepted' as const, protocollo: result.protocol, certificato: created!.id };
  }

  /**
   * La fotografia per la carta (D325): i dati di lavoratore e medico come per l'invio, con
   * intestazione, timbro e luogo di chi lo rilascia e la descrizione del codice della diagnosi nel
   * catalogo ICD-9-CM in vigore alla data di rilascio (la diagnosi «in chiaro» della guida INPS).
   */
  async function paperSnapshotOf(c: Row, p: PatientRow, actor: Actor): Promise<Snapshot> {
    const base = await snapshotOf(c, p, actor.studioId, actor);
    const layout = await doctorPrintLayout(db, actor.userId, actor.studioId);
    const code = c.diagnosisCode?.trim();
    let diagnosisTitle: string | null = null;
    if (code && deps.reference?.diagnosis) {
      try {
        diagnosisTitle = (await deps.reference.diagnosis(code, c.releaseDate))?.description ?? null;
      } catch {
        diagnosisTitle = null;
      }
    }
    return {
      ...base,
      paper: {
        header: layout.header,
        headerAlign: layout.headerAlign === 'center' ? 'center' : 'left',
        stamp: layout.stamp
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
        place: layout.place.trim() || null,
        diagnosisTitle,
      },
    };
  }

  /**
   * Rilascio su carta (D325). La guida dell'INPS riconosce il certificato cartaceo «nell'ipotesi
   * eccezionale in cui il medico non ha potuto redigere il certificato telematico», con i dati
   * obbligatori dell'art. 8 del DPCM 26/3/2008: qui dopo un invio non riuscito perché il servizio non
   * si raggiunge, le credenziali sono rifiutate o, dopo averlo chiesto all'INPS, l'invio senza
   * risposta non è arrivato. Il certificato passa gli stessi controlli dell'invio; dopo, non si
   * trasmette più: «un certificato cartaceo si può correggere solo in modalità cartacea» (FAQ).
   */
  async function issueOnPaper(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'certificato_cartaceo');
    const b = paperBody.parse(body ?? {});
    check(c, 'issue_on_paper', { notArrived: b.nonArrivato === true });
    const p = await patientRow(c.patientId);
    const profile = await profileOf(actor.userId);
    const issues = issuesOf(c, p, profile, await healthUnitCodes(actor.studioId, profile));
    if (issues.length)
      throw new HttpError(422, issues.map((i) => `${i.code}: ${i.message}`).join('\n'), {
        problemi: issues,
      });
    const snapshot = await paperSnapshotOf(c, p, actor);
    const at = now();
    await withActor(db, actor.userId, async (tx) => {
      const rows = await tx
        .update(sickLeaveCertificate)
        .set({
          status: 'paper',
          paperIssuedAt: at,
          paperIssuedBy: actor.userId,
          paperReason: b.motivo,
          snapshot,
          updatedAt: at,
        })
        .where(
          and(
            eq(sickLeaveCertificate.id, c.id),
            eq(sickLeaveCertificate.status, 'error'),
            eq(sickLeaveCertificate.lastErrorKind, c.lastErrorKind!),
          ),
        )
        .returning({ id: sickLeaveCertificate.id });
      if (!rows.length)
        throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica la pagina');
      // Dopo un invio senza risposta, la risposta dell'INPS si registra fra gli invii, come
      // l'esito segnato a mano del D233.
      if (c.lastErrorKind === 'timeout')
        await tx.insert(certificateSubmission).values({
          certificateId: c.id,
          operation: 'esito',
          environment: MANUAL_ENVIRONMENT,
          userId: actor.userId,
          request: { esito: 'non_arrivato' },
          response: null,
          outcome: 'unreachable',
          errorCode: null,
          errorMessage: 'Non arrivato all’INPS, secondo l’INPS: rilasciato su carta',
          durationMs: null,
        });
    });
    return viewOne(await load(c.id, actor.studioId));
  }

  /**
   * Rettifica su carta di un certificato rilasciato su carta (D325): come quella del telematico,
   * solo per anticipare la fine della prognosi ed entro la sua fine (DM 18/4/2012, 3.3), con un
   * certificato nuovo su carta che dice quale rettifica.
   */
  async function rectifyOnPaper(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'certificato_rettifica_cartacea');
    const { dataFine } = rectifyBody.parse(body ?? {});
    check(c, 'rectify_on_paper');
    const allowed = canRectify({ endDate: c.endDate }, dataFine, today());
    if (!allowed.ok) throw new HttpError(409, allowed.reason);
    if (dataFine < c.releaseDate || dataFine < c.startDate)
      throw new HttpError(
        422,
        '24: La nuova fine della prognosi non può essere prima del rilascio né dell’inizio della malattia',
      );
    const snapshot = await paperSnapshotOf(c, await patientRow(c.patientId), actor);
    const at = now();
    const created = await withActor(db, actor.userId, async (tx) => {
      const old = await tx
        .update(sickLeaveCertificate)
        .set({ status: 'rectified', updatedAt: at })
        .where(and(eq(sickLeaveCertificate.id, c.id), eq(sickLeaveCertificate.status, 'paper')))
        .returning({ id: sickLeaveCertificate.id });
      if (!old.length)
        throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica la pagina');
      const [row] = await tx
        .insert(sickLeaveCertificate)
        .values({
          ...c,
          id: undefined,
          status: 'paper',
          endDate: dataFine,
          rectifiesId: c.id,
          preparedBy: actor.userId,
          // Non è mai partito per l'INPS: niente firma d'invio né errori di trasmissione.
          signedBy: null,
          signedAt: null,
          lastErrorKind: null,
          lastErrorCode: null,
          lastErrorMessage: null,
          snapshot,
          paperIssuedAt: at,
          paperIssuedBy: actor.userId,
          paperReason: PAPER_RECTIFICATION_REASON,
          createdAt: at,
          updatedAt: at,
        })
        .returning({ id: sickLeaveCertificate.id });
      return row!;
    });
    return { esito: 'accepted' as const, certificato: created.id };
  }

  /** Annullamento: prima dell'invio è locale; dopo, solo entro il giorno successivo al rilascio. */
  async function cancel(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'certificato_annullamento');
    const { motivo } = cancelBody.parse(body ?? {});
    const to = check(c, 'cancel');
    const local = {
      status: to,
      cancelledAt: now(),
      cancelledBy: actor.userId,
      cancelReason: motivo,
      updatedAt: now(),
    };
    // Su carta (D325): all'INPS non è mai arrivato, si annulla solo nel programma, con il termine
    // del telematico. Il foglio già consegnato al lavoratore resta com'è.
    if (c.status === 'paper') {
      const allowed = canCancelSickLeave({ releaseDate: c.releaseDate }, today());
      if (!allowed.ok) throw new HttpError(409, allowed.reason);
    }
    if (c.status !== 'sent') {
      // Solo se è ancora com'era: una rettifica su carta nel frattempo lo ha già chiuso.
      const rows = await withActor(db, actor.userId, (tx) =>
        tx
          .update(sickLeaveCertificate)
          .set(local)
          .where(and(eq(sickLeaveCertificate.id, c.id), eq(sickLeaveCertificate.status, c.status)))
          .returning({ id: sickLeaveCertificate.id }),
      );
      if (!rows.length)
        throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica la pagina');
      return { esito: 'accepted' as const, protocollo: null };
    }
    const allowed = canCancelSickLeave({ releaseDate: c.releaseDate }, today());
    if (!allowed.ok) throw new HttpError(409, allowed.reason);
    const auth = await deps.credentials.authFor(actor.userId, 'certificato_inps');
    const p = await patientRow(c.patientId);
    const request = {
      protocol: c.protocol!,
      workerFiscalCode: p.fiscalCode,
      doctor: await doctorOf(actor),
    };
    const started = Date.now();
    const result = await inTime(actor, () => deps.gateway.cancel(request, auth));
    await record(actor, c.id, 'annullamento', request, result, started);
    if (result.outcome !== 'accepted') return refused(actor, result);
    await withActor(db, actor.userId, (tx) =>
      tx
        .update(sickLeaveCertificate)
        .set({ ...local, cancelProtocol: result.protocol })
        .where(eq(sickLeaveCertificate.id, c.id)),
    );
    return { esito: 'accepted' as const, protocollo: result.protocol };
  }

  async function printData(c: Row): Promise<CertificatePrintData> {
    if (c.status !== 'sent' || !c.protocol || !c.receivedAt || !c.snapshot)
      throw new HttpError(
        409,
        'Copia e attestato si stampano solo per un certificato inviato e ancora valido',
      );
    const snapshot = c.snapshot as Snapshot;
    const availability = c.availability as Availability | null;
    const rectified = await rectifiedOf([c.rectifiesId]);
    return {
      protocol: c.protocol,
      releaseDate: c.releaseDate,
      receivedAt: c.receivedAt.toISOString(),
      rectifiedProtocol: c.rectifiesId ? (rectified.get(c.rectifiesId)?.protocol ?? null) : null,
      doctor: snapshot.doctor,
      role: c.role as DoctorRole,
      type: c.type as SickLeaveType,
      visit: c.visit as VisitType,
      startDate: c.startDate,
      endDate: c.endDate,
      diagnosisCode: c.diagnosisCode,
      diagnosisNotes: c.diagnosisNotes,
      workedDay: c.workedDay,
      trauma: c.trauma,
      benefits: c.benefits as Benefit | null,
      worker: snapshot.worker,
      // La copia riporta i dati come li ha ricevuti l'INPS: senza civico, «SNC».
      residence: forInps(c.residence as CertificateAddress),
      availability: availability
        ? {
            name: availability.name,
            address: availability.address ? forInps(availability.address) : null,
          }
        : null,
    };
  }

  /** Certificato e attestato su carta, con i dati come al rilascio (D325). */
  async function paperPrintData(c: Row): Promise<PaperPrintData> {
    if (c.status !== 'paper' || !c.snapshot || !c.paperIssuedAt)
      throw new HttpError(
        409,
        'Certificato e attestato su carta si stampano solo per un certificato rilasciato su carta e ancora valido',
      );
    const snapshot = c.snapshot as Snapshot;
    const availability = c.availability as Availability | null;
    const rectified = c.rectifiesId
      ? ((await rectifiedOf([c.rectifiesId])).get(c.rectifiesId) ?? null)
      : null;
    return {
      releaseDate: c.releaseDate,
      issuedAt: c.paperIssuedAt.toISOString(),
      reason: c.paperReason ?? '',
      rectifiedPaperDate: rectified && !rectified.protocol ? rectified.releaseDate : null,
      doctor: snapshot.doctor,
      role: c.role as DoctorRole,
      type: c.type as SickLeaveType,
      visit: c.visit as VisitType,
      startDate: c.startDate,
      endDate: c.endDate,
      diagnosisCode: c.diagnosisCode,
      diagnosisNotes: c.diagnosisNotes,
      diagnosisTitle: snapshot.paper?.diagnosisTitle ?? null,
      workedDay: c.workedDay,
      trauma: c.trauma,
      benefits: c.benefits as Benefit | null,
      worker: snapshot.worker,
      residence: c.residence as CertificateAddress,
      availability: availability
        ? { name: availability.name, address: availability.address }
        : null,
      header: snapshot.paper?.header ?? [],
      headerAlign: snapshot.paper?.headerAlign ?? 'left',
      stamp: snapshot.paper?.stamp ?? [],
      place: snapshot.paper?.place ?? null,
    };
  }

  async function deliveryRow(
    actor: Actor,
    c: Row,
    channel: string,
    recipient: string | null,
    outcome: string,
    extra: { messageId?: string | null; errorMessage?: string | null; environment?: string } = {},
  ) {
    await db.insert(certificateDelivery).values({
      certificateId: c.id,
      userId: actor.userId,
      channel,
      recipient,
      environment: extra.environment ?? null,
      outcome,
      messageId: extra.messageId ?? null,
      errorMessage: extra.errorMessage ?? null,
    });
  }

  /**
   * Copia per il lavoratore (allegato A) o attestato (allegato B), in PDF. Aprirlo non è una
   * consegna (audit D259): resta nel registro degli accessi; la consegna su carta la segna chi ha
   * dato il foglio (`paperDelivered`).
   */
  async function pdf(actor: Actor, id: string, which: 'copia' | 'attestato') {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'stampa_certificato');
    // Su carta (D325): il certificato per l'INPS e l'attestato per il datore di lavoro.
    if (c.status === 'paper') {
      const paper = await paperPrintData(c);
      return {
        bytes:
          which === 'copia'
            ? await renderPaperCertificate(paper)
            : await renderPaperAttestation(paper),
        name: `${which === 'copia' ? 'certificato' : 'attestato'}-cartaceo-${c.releaseDate}.pdf`,
      };
    }
    const data = await printData(c);
    const bytes =
      which === 'copia' ? await renderWorkerCopy(data) : await renderEmployerCertificate(data);
    return {
      bytes,
      name: `${which === 'copia' ? 'certificato' : 'attestato'}-${c.protocol}.pdf`,
    };
  }

  /** Copia o attestato stampati e dati al lavoratore: lo segna chi l'ha fatto (audit D259). */
  async function paperDelivered(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'consegna_certificato');
    const { documento } = z
      .object({ documento: z.enum(['copia', 'attestato']) })
      .strict()
      .parse(body ?? {});
    // Solo per un certificato inviato, o rilasciato su carta (D325), e ancora valido, come la stampa.
    if (c.status === 'paper') await paperPrintData(c);
    else await printData(c);
    await deliveryRow(
      actor,
      c,
      documento === 'copia' ? 'stampa_copia' : 'stampa_attestato',
      null,
      'consegnato',
    );
    return { consegnato: true };
  }

  /**
   * Consegna (DM 18/4/2012, disciplinare 4.2 e 3.6; circolare INPS 117/2011): al lavoratore copia
   * e attestato in PDF per email, oppure per SMS il solo numero di protocollo (PUC), con cui vede
   * l'attestato sul sito dell'INPS. L'SMS con i dati dell'attestato era del disciplinare del 2010 e
   * quello del 2012 non l'ha più (D325). Al datore di lavoro protocollo e nome del lavoratore, se il
   * lavoratore lo chiede (D88, D108).
   */
  async function deliver(actor: Actor, id: string, body: unknown) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'consegna_certificato');
    const b = deliverBody.parse(body ?? {});
    if (c.status === 'paper')
      throw new HttpError(
        409,
        'Il certificato su carta si consegna su carta, firmato e timbrato: non si manda per email o SMS',
      );
    const data = await printData(c);
    const p = await patientRow(c.patientId);
    const worker = `${data.worker.firstName} ${data.worker.lastName}`;
    let to: string | null;
    let channel: string;
    let result: DeliveryResult;
    if (b.canale === 'email_datore') {
      if (!b.richiestaDelLavoratore)
        throw new HttpError(
          400,
          'Al datore di lavoro si manda il protocollo solo se lo chiede il lavoratore',
        );
      to = p.employerEmail;
      channel = 'email_datore';
      if (!to) throw new HttpError(422, 'Nessuna email del datore di lavoro in anagrafica');
      result = await deps.sender.sendEmail({
        to,
        subject: `Certificato di malattia telematico: protocollo ${c.protocol}`,
        // Protocollo e nome del lavoratore, come nell'attestato che il datore riceve dall'INPS
        // (allegato B); mai la diagnosi (D108). Il nome solo nel testo, non nell'oggetto.
        text: `Certificato di malattia telematico di ${worker}: protocollo ${c.protocol}.\nIl lavoratore ha chiesto di comunicarlo; l’attestato di malattia è a disposizione presso l’INPS.`,
        attachments: [],
      });
    } else if (b.canale === 'email') {
      to = p.email;
      channel = 'email_lavoratore';
      if (!to) throw new HttpError(422, 'Nessuna email del lavoratore in anagrafica');
      const [copy, attestato] = await Promise.all([
        renderWorkerCopy(data),
        renderEmployerCertificate(data),
      ]);
      result = await deps.sender.sendEmail({
        to,
        subject: `Certificato di malattia telematico: protocollo ${c.protocol}`,
        text: `In allegato la copia del certificato di malattia telematico e l’attestato di malattia, protocollo ${c.protocol}, rilasciato il ${ddmmyyyy(c.releaseDate)} da ${data.doctor.name}.\nL’attestato è a disposizione del datore di lavoro presso l’INPS.`,
        attachments: [
          {
            filename: `certificato-${c.protocol}.pdf`,
            contentType: 'application/pdf',
            content: copy,
          },
          {
            filename: `attestato-${c.protocol}.pdf`,
            contentType: 'application/pdf',
            content: attestato,
          },
        ],
      });
    } else {
      to = p.phone;
      channel = 'sms_lavoratore';
      if (!to) throw new HttpError(422, 'Nessun telefono del lavoratore in anagrafica');
      result = await deps.sender.sendSms({
        to,
        text: `Certificato di malattia telematico: numero di protocollo (PUC) ${c.protocol}. Con il codice fiscale e questo numero si vede l’attestato sul sito dell’INPS.`,
      });
    }
    await deliveryRow(
      actor,
      c,
      channel,
      to,
      result.outcome === 'sent'
        ? 'consegnato'
        : result.outcome === 'rejected'
          ? 'rifiutato'
          : 'non_raggiungibile',
      {
        environment: deps.sender.environment,
        messageId: result.outcome === 'sent' ? result.messageId : null,
        errorMessage: result.outcome === 'sent' ? null : result.message,
      },
    );
    if (result.outcome !== 'sent')
      throw new HttpError(502, `Consegna non riuscita: ${result.message}`);
    return { esito: 'consegnato', recapito: to };
  }

  async function deliveries(actor: Actor, id: string) {
    const c = await load(id, actor.studioId);
    await guard(actor, c.patientId, 'lettura_consegne_certificato');
    const rows = await db
      .select({
        il: certificateDelivery.at,
        canale: certificateDelivery.channel,
        recapito: certificateDelivery.recipient,
        esito: certificateDelivery.outcome,
        errore: certificateDelivery.errorMessage,
        da: appUser.displayName,
      })
      .from(certificateDelivery)
      .innerJoin(appUser, eq(appUser.id, certificateDelivery.userId))
      .where(eq(certificateDelivery.certificateId, c.id))
      .orderBy(asc(certificateDelivery.at));
    return { consegne: rows };
  }

  return {
    list,
    get,
    create,
    update,
    checkOnly,
    send,
    rectify,
    cancel,
    settleInterrupted,
    issueOnPaper,
    rectifyOnPaper,
    pdf,
    paperDelivered,
    deliver,
    deliveries,
  };
}
