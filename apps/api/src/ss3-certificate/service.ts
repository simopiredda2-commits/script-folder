import {
  checkSs3Certificate,
  italianDate,
  romeDay,
  SS3_CERTIFICATE_STATUS_LABELS,
  ss3CertificateTransition,
  ss3Deadline,
  type Ss3CertificateEvent,
  type Ss3CertificateInput,
  type Ss3CertificateStatus,
} from '@mmg/domain';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { logAccess, type AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { disabilityCertificate, doctorProfile, patient, ss3Certificate } from '../db/schema';
import { withActor } from '../db/tx';
import { HttpError } from '../http/errors';
import { guardPatient } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import { renderTemplatePdf } from '../templates/pdf';
import { doctorPrintLayout } from '../templates/service';
import { ss3Paragraphs } from './printout';

/**
 * Certificato medico mod. SS3 dell'INPS per la domanda di invalidità o di inabilità in ambito
 * previdenziale (D428). Il medico lo scrive nella cartella, con i dati del paziente proposti dalla
 * cartella; il programma lo controlla con i campi obbligatori del modello SS3 e del servizio online
 * dell'INPS e prepara la scheda. Il medico lo invia dal servizio dell'INPS, con le sue credenziali,
 * e qui registra il numero che l'INPS gli dà: il programma non lo manda. Contiene la diagnosi:
 * solo il medico, con il registro degli accessi.
 */

type Row = typeof ss3Certificate.$inferSelect;
type PatientRow = typeof patient.$inferSelect;
type Content = Ss3CertificateInput;

export interface Ss3CertificateDeps {
  db: Database;
  now?: () => Date;
}

/** Un minuto di tolleranza fra l'orologio della postazione e quello del servizio. */
const CLOCK_SLACK_MS = 60_000;

// --------------------------------------------------------------------------- corpo delle richieste

/** Il manuale del servizio dell'INPS non dà un limite ai testi: qui solo un tetto tecnico largo. */
const TEXT_CAP = 20_000;
const opt = (max: number) => z.string().max(max).nullish();
const optDay = z.iso.date().nullish();
/**
 * Il certificato come lo vuole il dominio (packages/domain, `Ss3CertificateInput`), senza il nome
 * del medico, che il programma prende dal suo profilo. Una bozza può essere incompleta: i controlli
 * dicono che cosa manca.
 */
const contentBody = z.strictObject({
  patient: z.strictObject({
    lastName: opt(200),
    firstName: opt(200),
    fiscalCode: opt(16),
    sex: z.enum(['M', 'F']).nullish(),
    birthDate: optDay,
    birthPlace: opt(200),
    document: z.strictObject({
      kind: opt(100),
      number: opt(60),
      issuedBy: opt(200),
      issuedOn: optDay,
    }),
  }),
  workHistory: opt(TEXT_CAP),
  medicalHistory: opt(TEXT_CAP),
  examination: opt(TEXT_CAP),
  therapy: opt(TEXT_CAP),
  diagnosis: opt(TEXT_CAP),
  doctor: z.strictObject({ orderNumber: opt(20), place: opt(200), date: optDay }),
});
const sendingBody = z.strictObject({
  numero: z.string().trim().min(1).max(60),
  inviatoIl: z.iso.datetime({ offset: true }),
});
const discardBody = z.strictObject({ motivo: z.string().trim().min(3).max(500) });

/** Un testo vuoto come null. */
const orNull = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

/** Un certificato vuoto: la base della proposta e dei dati scritti a metà. */
function emptyContent(): Content {
  return {
    patient: {
      lastName: null,
      firstName: null,
      fiscalCode: null,
      sex: null,
      birthDate: null,
      birthPlace: null,
      document: { kind: null, number: null, issuedBy: null, issuedOn: null },
    },
    workHistory: null,
    medicalHistory: null,
    examination: null,
    therapy: null,
    diagnosis: null,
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
    patient: { ...e.patient, ...p, document: { ...e.patient.document, ...p.document } },
    doctor: { ...e.doctor, ...c.doctor },
  };
}

/** Il certificato come lo scrive la pagina: i campi assenti come null. */
function contentOf(
  b: z.infer<typeof contentBody>,
  doctor: { lastName: string | null; firstName: string | null },
): Content {
  const p = b.patient;
  return {
    patient: {
      lastName: orNull(p.lastName),
      firstName: orNull(p.firstName),
      fiscalCode: orNull(p.fiscalCode)?.toUpperCase() ?? null,
      sex: p.sex ?? null,
      birthDate: p.birthDate ?? null,
      birthPlace: orNull(p.birthPlace),
      document: {
        kind: orNull(p.document.kind),
        number: orNull(p.document.number),
        issuedBy: orNull(p.document.issuedBy),
        issuedOn: p.document.issuedOn ?? null,
      },
    },
    workHistory: orNull(b.workHistory),
    medicalHistory: orNull(b.medicalHistory),
    examination: orNull(b.examination),
    therapy: orNull(b.therapy),
    diagnosis: orNull(b.diagnosis),
    doctor: {
      lastName: doctor.lastName,
      firstName: doctor.firstName,
      orderNumber: orNull(b.doctor.orderNumber)?.replace(/\s/g, '') ?? null,
      place: orNull(b.doctor.place),
      date: b.doctor.date ?? null,
    },
  };
}

// --------------------------------------------------------------------------- servizio

export function createSs3CertificateService(deps: Ss3CertificateDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const today = () => studioDate(now());

  async function load(id: string, studioId: string): Promise<Row> {
    const [row] = await db
      .select({ r: ss3Certificate })
      .from(ss3Certificate)
      .innerJoin(patient, eq(patient.id, ss3Certificate.patientId))
      .where(and(eq(ss3Certificate.id, id), eq(patient.studioId, studioId)));
    if (!row) throw new HttpError(404, 'Certificato mod. SS3 non trovato');
    return row.r;
  }

  /** Il certificato contiene la diagnosi: solo il medico, con il registro degli accessi. */
  async function guard(actor: Actor, patientId: string, act: AccessAction) {
    return (await guardPatient(db, actor, patientId, 'certificate.sign_send', act)).patient;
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

  const can_ = (r: Row, event: Ss3CertificateEvent) => ss3CertificateTransition(r.status, event);

  function check(r: Row, event: Ss3CertificateEvent): Ss3CertificateStatus {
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

  async function view(r: Row) {
    const c = await inputOf(r);
    const sentDay = r.status === 'sent' && r.sentAt ? romeDay(r.sentAt) : null;
    return {
      id: r.id,
      pazienteId: r.patientId,
      medicoId: r.doctorUserId,
      stato: r.status,
      etichettaStato: SS3_CERTIFICATE_STATUS_LABELS[r.status],
      creatoIl: r.createdAt.toISOString(),
      certificato: c,
      /** Il giorno entro cui il paziente presenta la domanda, 90 giorni dopo l'invio. */
      invio: sentDay
        ? { numero: r.inpsNumber, il: r.sentAt!.toISOString(), domandaEntro: ss3Deadline(sentDay) }
        : null,
      scarto: r.discardedAt ? { il: r.discardedAt.toISOString(), motivo: r.discardReason } : null,
      modificabile: can_(r, 'edit').ok,
      scartabile: can_(r, 'discard').ok,
      inviabile: can_(r, 'record_sending').ok,
    };
  }

  /** I certificati del paziente, dal più recente. */
  async function list(actor: Actor, patientId: string) {
    await guard(actor, patientId, 'lettura_certificati_ss3');
    const rows = await db
      .select()
      .from(ss3Certificate)
      .where(eq(ss3Certificate.patientId, patientId))
      .orderBy(desc(ss3Certificate.createdAt));
    const out = [];
    for (const r of rows) out.push(await view(r));
    return { certificati: out };
  }

  async function get(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    await guard(actor, r.patientId, 'lettura_certificati_ss3');
    return view(r);
  }

  /**
   * Il numero di iscrizione all'ordine dell'ultimo certificato del medico: un mod. SS3, se c'è,
   * altrimenti un certificato introduttivo. Lo stesso medico ha lo stesso numero.
   */
  async function lastOrderNumber(userId: string): Promise<string | null> {
    const [ss3] = await db
      .select({ n: sql<string | null>`${ss3Certificate.content}->'doctor'->>'orderNumber'` })
      .from(ss3Certificate)
      .where(
        and(
          eq(ss3Certificate.doctorUserId, userId),
          sql`coalesce(${ss3Certificate.content}->'doctor'->>'orderNumber', '') <> ''`,
        ),
      )
      .orderBy(desc(ss3Certificate.updatedAt))
      .limit(1);
    if (ss3?.n) return ss3.n;
    const [introductory] = await db
      .select({
        n: sql<string | null>`${disabilityCertificate.content}->'doctor'->>'orderNumber'`,
      })
      .from(disabilityCertificate)
      .where(
        and(
          eq(disabilityCertificate.doctorUserId, userId),
          sql`coalesce(${disabilityCertificate.content}->'doctor'->>'orderNumber', '') <> ''`,
        ),
      )
      .orderBy(desc(disabilityCertificate.updatedAt))
      .limit(1);
    return introductory?.n ?? null;
  }

  /**
   * La bozza proposta dalla cartella: il paziente come nell'archivio dell'INPS, che il servizio
   * compila da sé (cognome, nome, codice fiscale, sesso, nascita); il medico con il numero di
   * iscrizione all'ordine dell'ultimo certificato che ha scritto, il luogo delle sue stampe e la
   * data di oggi. Il documento di riconoscimento e i dati del certificato li scrive il medico.
   */
  async function proposal(actor: Actor, p: PatientRow): Promise<Content> {
    const layout = await doctorPrintLayout(db, actor.userId, actor.studioId);
    const e = emptyContent();
    return {
      ...e,
      patient: {
        ...e.patient,
        lastName: p.lastName,
        firstName: p.firstName,
        fiscalCode: orNull(p.fiscalCode)?.toUpperCase() ?? null,
        sex: p.sex,
        birthDate: p.birthDate,
        birthPlace: orNull(p.birthPlaceName),
      },
      doctor: {
        ...(await doctorNames(actor.userId)),
        orderNumber: await lastOrderNumber(actor.userId),
        place: orNull(layout.place),
        date: today(),
      },
    };
  }

  async function create(actor: Actor, patientId: string) {
    const p = await guard(actor, patientId, 'bozza_certificato_ss3');
    const content = await proposal(actor, p);
    const [row] = await withActor(db, actor.userId, (tx) =>
      tx
        .insert(ss3Certificate)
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

  async function update(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'modifica_certificato_ss3');
    const to = check(r, 'edit');
    const b = contentBody.parse((body as { certificato?: unknown } | null)?.certificato ?? null);
    const content = contentOf(b, await doctorNames(r.doctorUserId));
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(ss3Certificate)
        .set({ status: to, content, updatedAt: now() })
        .where(and(eq(ss3Certificate.id, r.id), eq(ss3Certificate.status, r.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!);
  }

  async function checkOnly(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    await guard(actor, r.patientId, 'controllo_certificato_ss3');
    const { problems, warnings } = checkSs3Certificate(await inputOf(r), { today: today() });
    return { problemi: problems, avvisi: warnings };
  }

  /**
   * L'invio, fatto dal medico nel servizio dell'INPS: il numero del certificato che l'INPS dà e
   * quando. Si registra su un certificato senza problemi; il certificato resta com'è, con il
   * medico fissato.
   */
  async function recordSending(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'invio_certificato_ss3');
    const to = check(r, 'record_sending');
    const b = sendingBody.parse(body ?? {});
    const sentAt = new Date(b.inviatoIl);
    if (sentAt.getTime() > now().getTime() + CLOCK_SLACK_MS)
      throw new HttpError(400, 'L’invio non può essere dopo adesso');
    const c = await inputOf(r);
    if (c.doctor.date && romeDay(sentAt) < c.doctor.date)
      throw new HttpError(400, 'L’invio non può essere prima della data del certificato');
    const { problems } = checkSs3Certificate(c, { today: today() });
    if (problems.length)
      throw new HttpError(
        409,
        'Il certificato ha dati da correggere: «Salva e controlla» dice quali',
        { problemi: problems },
      );
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(ss3Certificate)
        .set({
          status: to,
          inpsNumber: b.numero,
          sentAt,
          sentRecordedAt: now(),
          sentRecordedBy: actor.userId,
          content: c,
          updatedAt: now(),
        })
        .where(and(eq(ss3Certificate.id, r.id), eq(ss3Certificate.status, r.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!);
  }

  async function discard(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'scarto_certificato_ss3');
    const to = check(r, 'discard');
    const { motivo } = discardBody.parse(body ?? {});
    const rows = await withActor(db, actor.userId, (tx) =>
      tx
        .update(ss3Certificate)
        .set({
          status: to,
          discardReason: motivo,
          discardedAt: now(),
          discardedBy: actor.userId,
          updatedAt: now(),
        })
        .where(and(eq(ss3Certificate.id, r.id), eq(ss3Certificate.status, r.status)))
        .returning(),
    );
    if (!rows.length) throw new HttpError(409, 'Il certificato è cambiato nel frattempo: ricarica');
    return view(rows[0]!);
  }

  /**
   * La scheda: i dati nell'ordine del servizio dell'INPS, con i problemi e gli avvisi ancora aperti
   * in testa per una bozza e il numero dell'INPS per un certificato inviato. Serve a ricopiare i
   * dati nel servizio, o a tenerne copia: non è il certificato.
   */
  async function scheda(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    await guard(actor, r.patientId, 'scheda_certificato_ss3');
    if (r.status === 'discarded') throw new HttpError(409, 'Il certificato è stato scartato');
    const c = await inputOf(r);
    const sentDay = r.status === 'sent' && r.sentAt ? romeDay(r.sentAt) : null;
    const { problems, warnings } =
      r.status === 'draft'
        ? checkSs3Certificate(c, { today: today() })
        : { problems: [], warnings: [] };
    const layout = await doctorPrintLayout(db, r.doctorUserId, actor.studioId);
    // La data del documento: l'invio per un certificato inviato, la creazione per una bozza.
    const at = sentDay ? r.sentAt! : r.createdAt;
    const pdf = await renderTemplatePdf({
      title: 'Certificato medico mod. SS3: dati per il servizio dell’INPS',
      paragraphs: ss3Paragraphs(c, {
        status: r.status,
        problems,
        warnings,
        sent: sentDay
          ? { at: r.sentAt!, number: r.inpsNumber ?? '', deadline: ss3Deadline(sentDay) }
          : null,
      }),
      signature: null,
      layout,
      createdAt: at,
      paper: 'A4',
      parts: {
        reference:
          'Modello SS3 dell’INPS (cod. AP42); servizio online dell’INPS «Certificato SS3 - Istanza di invalidità» (circolare n. 91 del 2 luglio 2012). Il certificato si invia dal servizio dell’INPS; la domanda si presenta entro 90 giorni dall’invio.',
        notes: [],
        placeDate: [c.doctor.place ?? layout.place, italianDate(c.doctor.date ?? romeDay(at))]
          .filter(Boolean)
          .join(', '),
        otherSignatures: [],
      },
    });
    return { name: `certificato-ss3-${romeDay(at)}`, pdf };
  }

  return { list, get, create, update, checkOnly, recordSending, discard, scheda };
}
