import {
  checkDeathCertificate,
  CONTRIBUTING_ROWS,
  DEATH_CERTIFICATE_STATUS_LABELS,
  DEATH_FORM_LABELS,
  deathCertificateTransition,
  deathDeclarationDeadline,
  deathDeclarationState,
  DURATION_UNITS,
  INFANT_AGE_UNITS,
  italianDate,
  romeDay,
  SEQUENCE_ROWS,
  type DeathCause,
  type DeathCertificateEvent,
  type DeathCertificateInput,
  type DeathCertificateStatus,
} from '@mmg/domain';
import { and, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { logAccess, type AccessAction } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { deathCertificate, doctorProfile, patient, studio } from '../db/schema';
import { withActor, type Tx } from '../db/tx';
import { HttpError } from '../http/errors';
import { guardPatient } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import { renderTemplatePdf } from '../templates/pdf';
import { doctorPrintLayout } from '../templates/service';
import { deathCertificateParagraphs } from './printout';

/**
 * Scheda di morte dell'ISTAT (D430): la denuncia della causa di morte al comune, entro 24 ore
 * dall'accertamento del decesso (DPR 285/1990, art. 1), sul modello di carta dell'ISTAT, D4 o D4bis.
 * Il medico la scrive nella cartella; il programma prende dalla cartella la persona, la controlla
 * con le istruzioni dell'ISTAT e prepara i dati della parte A da ricopiare sul modello. Il medico
 * consegna il modello e qui registra quando e a chi. Contiene le cause di morte: solo il medico, con
 * il registro degli accessi. Una scheda per persona: una bozza sbagliata si scarta, poi se ne fa
 * un'altra.
 */

type Row = typeof deathCertificate.$inferSelect;
type PatientRow = typeof patient.$inferSelect;
type Content = DeathCertificateInput;

export interface DeathCertificateDeps {
  db: Database;
  now?: () => Date;
}

/** Lo studio non compila la scheda di morte: lo dice l'impostazione di Strumenti › Studio (D434). */
export const DEATH_CERTIFICATES_DISABLED =
  'Lo studio non compila la scheda di morte: la accende l’amministratore in Strumenti › Studio';
/** Un minuto di tolleranza fra l'orologio della postazione e quello del servizio. */
const CLOCK_SLACK_MS = 60_000;

// --------------------------------------------------------------------------- corpo delle richieste

/** Le righe del modello sono brevi: qui solo un tetto tecnico largo. */
const TEXT_CAP = 2_000;
const opt = (max: number) => z.string().max(max).nullish();
const optDay = z.iso.date().nullish();
/** Un numero come lo scrive la pagina: interi e limiti li controlla il dominio. */
const num = z.number().min(-1_000_000).max(1_000_000).nullish();
const causeBody = z.strictObject({
  text: opt(TEXT_CAP),
  duration: num,
  unit: z.enum(DURATION_UNITS).nullish(),
});
/**
 * La scheda come la vuole il dominio (packages/domain, `DeathCertificateInput`), senza la persona
 * e il nome del medico, che il programma prende dalla cartella e dal profilo. Una bozza può essere
 * incompleta: i controlli dicono che cosa manca.
 */
const contentBody = z.strictObject({
  deathDate: optDay,
  ascertainedAt: z.iso.datetime({ offset: true }).nullish(),
  infantAge: z.strictObject({ value: num, unit: z.enum(INFANT_AGE_UNITS).nullish() }),
  place: z.strictObject({
    code: opt(2),
    other: opt(200),
    municipality: opt(200),
    province: opt(10),
    aslCode: opt(10),
  }),
  diagnosticCheck: z.boolean().nullish(),
  pregnancy: opt(2),
  infant: z.strictObject({
    birthWeightGrams: num,
    gestationalWeeks: num,
    parity: num,
    motherAge: num,
  }),
  sequence: z.array(causeBody).max(SEQUENCE_ROWS),
  contributing: z.array(causeBody).max(CONTRIBUTING_ROWS),
  injury: z.strictObject({
    present: z.boolean().nullish(),
    event: opt(TEXT_CAP),
    manner: opt(2),
    atWork: z.boolean().nullish(),
    transport: z.boolean().nullish(),
    vehicle: opt(200),
    role: opt(2),
    accidentType: opt(200),
    counterpart: opt(200),
    date: optDay,
    time: opt(5),
    placeCode: opt(2),
    placeOther: opt(200),
  }),
  doctor: z.strictObject({ role: opt(2), phone: opt(40), date: optDay }),
});
const deliveryBody = z.strictObject({
  consegnataIl: z.iso.datetime({ offset: true }),
  consegnataA: z.string().trim().min(3).max(300),
});
const aslBody = z.strictObject({
  il: z.iso.date(),
  testo: z.string().trim().min(3).max(TEXT_CAP),
});
const discardBody = z.strictObject({ motivo: z.string().trim().min(3).max(500) });

/** Un testo vuoto come null. */
const orNull = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);
const emptyCause = (): DeathCause => ({ text: null, duration: null, unit: null });
const isBlankCause = (r: DeathCause) => !r.text && r.duration === null && r.unit === null;

/** Le righe con il numero del modello: quelle in più vuote. */
function rows(list: DeathCause[] | undefined, n: number): DeathCause[] {
  const out = (list ?? []).slice(0, n).map((r) => ({ ...emptyCause(), ...r }));
  while (out.length < n) out.push(emptyCause());
  return out;
}

/** Una scheda vuota: la base della proposta e dei dati scritti a metà. */
function emptyContent(): Content {
  return {
    deceased: { lastName: null, firstName: null, sex: null, birthDate: null },
    deathDate: null,
    ascertainedAt: null,
    infantAge: { value: null, unit: null },
    place: { code: null, other: null, municipality: null, province: null, aslCode: null },
    diagnosticCheck: null,
    pregnancy: null,
    infant: { birthWeightGrams: null, gestationalWeeks: null, parity: null, motherAge: null },
    sequence: rows([], SEQUENCE_ROWS),
    contributing: rows([], CONTRIBUTING_ROWS),
    injury: {
      present: null,
      event: null,
      manner: null,
      atWork: null,
      transport: null,
      vehicle: null,
      role: null,
      accidentType: null,
      counterpart: null,
      date: null,
      time: null,
      placeCode: null,
      placeOther: null,
    },
    doctor: { lastName: null, firstName: null, role: null, phone: null, date: null },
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
    deceased: { ...e.deceased, ...c.deceased },
    infantAge: { ...e.infantAge, ...c.infantAge },
    place: { ...e.place, ...c.place },
    infant: { ...e.infant, ...c.infant },
    sequence: rows(c.sequence, SEQUENCE_ROWS),
    contributing: rows(c.contributing, CONTRIBUTING_ROWS),
    injury: { ...e.injury, ...c.injury },
    doctor: { ...e.doctor, ...c.doctor },
  };
}

const causeOf = (r: z.infer<typeof causeBody>): DeathCause => ({
  text: orNull(r.text),
  duration: r.duration ?? null,
  unit: r.unit ?? null,
});

/**
 * La scheda come la scrive la pagina, con la persona dalla cartella e il medico dal profilo. Si
 * tiene solo quello che il modello chiede: i quesiti da 5 a 9 senza traumatismo, il 7 senza
 * incidente da trasporto, il 6.1 se non è accidentale, l'«altro» senza la casella 9. Le righe della
 * parte II si compattano: sono indipendenti l'una dall'altra.
 */
function contentOf(
  b: z.infer<typeof contentBody>,
  deceased: Content['deceased'],
  doctor: { lastName: string | null; firstName: string | null },
): Content {
  const j = b.injury;
  const present = j.present ?? null;
  const transport = present ? (j.transport ?? null) : null;
  const manner = present ? orNull(j.manner) : null;
  const placeCode = present ? orNull(j.placeCode) : null;
  return {
    deceased,
    deathDate: b.deathDate ?? null,
    ascertainedAt: b.ascertainedAt ? new Date(b.ascertainedAt).toISOString() : null,
    infantAge: { value: b.infantAge.value ?? null, unit: b.infantAge.unit ?? null },
    place: {
      code: orNull(b.place.code),
      other: b.place.code === '9' ? orNull(b.place.other) : null,
      municipality: orNull(b.place.municipality),
      province: orNull(b.place.province)?.toUpperCase() ?? null,
      aslCode: orNull(b.place.aslCode)?.replace(/\s/g, '') ?? null,
    },
    diagnosticCheck: b.diagnosticCheck ?? null,
    pregnancy: orNull(b.pregnancy),
    infant: {
      birthWeightGrams: b.infant.birthWeightGrams ?? null,
      gestationalWeeks: b.infant.gestationalWeeks ?? null,
      parity: b.infant.parity ?? null,
      motherAge: b.infant.motherAge ?? null,
    },
    sequence: rows(b.sequence.map(causeOf), SEQUENCE_ROWS),
    contributing: rows(
      b.contributing.map(causeOf).filter((r) => !isBlankCause(r)),
      CONTRIBUTING_ROWS,
    ),
    injury: {
      present,
      event: present ? orNull(j.event) : null,
      manner,
      atWork: manner === '1' ? (j.atWork ?? null) : null,
      transport,
      vehicle: transport ? orNull(j.vehicle) : null,
      role: transport ? orNull(j.role) : null,
      accidentType: transport ? orNull(j.accidentType) : null,
      counterpart: transport ? orNull(j.counterpart) : null,
      date: present ? (j.date ?? null) : null,
      time: present ? orNull(j.time) : null,
      placeCode,
      placeOther: placeCode === '9' ? orNull(j.placeOther) : null,
    },
    doctor: {
      lastName: doctor.lastName,
      firstName: doctor.firstName,
      role: orNull(b.doctor.role),
      phone: orNull(b.doctor.phone),
      date: b.doctor.date ?? null,
    },
  };
}

/**
 * Si tolgono le risposte del modello che non vale: il quesito 3 e l'età sono diversi. Il modello
 * viene dalle date della scheda, controllate adesso: con le date sbagliate non si sa, e i controlli
 * lo dicono.
 */
function forForm(c: Content, at: Date): Content {
  const form = checkDeathCertificate(c, { now: at }).form;
  if (form === 'D4')
    return { ...c, infantAge: emptyContent().infantAge, infant: emptyContent().infant };
  if (form === 'D4bis') return { ...c, pregnancy: null, injury: { ...c.injury, atWork: null } };
  return c;
}

// --------------------------------------------------------------------------- servizio

export function createDeathCertificateService(deps: DeathCertificateDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const today = () => studioDate(now());

  async function load(id: string, studioId: string): Promise<Row> {
    const [row] = await db
      .select({ r: deathCertificate })
      .from(deathCertificate)
      .innerJoin(patient, eq(patient.id, deathCertificate.patientId))
      .where(and(eq(deathCertificate.id, id), eq(patient.studioId, studioId)));
    if (!row) throw new HttpError(404, 'Scheda di morte non trovata');
    return row.r;
  }

  /** La scheda contiene le cause di morte: solo il medico, con il registro degli accessi. */
  async function guard(actor: Actor, patientId: string, act: AccessAction) {
    return (await guardPatient(db, actor, patientId, 'certificate.sign_send', act)).patient;
  }

  /**
   * La scheda è del medico che l'ha scritta: è lui che dichiara le cause. Gli altri medici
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
        details: { motivo: 'la scheda è di un altro medico', scheda: r.id },
      });
      throw new HttpError(403, 'La scheda di morte è del medico che l’ha scritta');
    }
    return guard(actor, r.patientId, act);
  }

  const can_ = (r: Row, event: DeathCertificateEvent) =>
    deathCertificateTransition(r.status, event);

  function check(r: Row, event: DeathCertificateEvent): DeathCertificateStatus {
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

  async function patientOf(id: string): Promise<PatientRow> {
    const [p] = await db.select().from(patient).where(eq(patient.id, id));
    return p!;
  }

  const deceasedOf = (p: PatientRow): Content['deceased'] => ({
    lastName: p.lastName,
    firstName: p.firstName,
    sex: p.sex,
    birthDate: p.birthDate,
  });

  /**
   * La scheda composta: per una bozza la persona dalla cartella e il medico dal profilo, fissati
   * alla consegna.
   */
  async function inputOf(r: Row, p?: PatientRow): Promise<Content> {
    const c = contentOfRow(r);
    if (r.status !== 'draft') return c;
    const who = p ?? (await patientOf(r.patientId));
    return {
      ...c,
      deceased: deceasedOf(who),
      doctor: { ...c.doctor, ...(await doctorNames(r.doctorUserId)) },
    };
  }

  /** I controlli, con la data del decesso dell'anagrafica per l'avviso se è diversa. */
  function checkOf(c: Content, p: PatientRow) {
    return checkDeathCertificate(c, { now: now(), registryDeathDate: p.deceasedOn });
  }

  async function view(r: Row) {
    const p = await patientOf(r.patientId);
    const c = await inputOf(r, p);
    const { form, ageYears } = checkOf(c, p);
    const deadline = deathDeclarationDeadline(c.ascertainedAt);
    return {
      id: r.id,
      pazienteId: r.patientId,
      medicoId: r.doctorUserId,
      stato: r.status,
      etichettaStato: DEATH_CERTIFICATE_STATUS_LABELS[r.status],
      creatoIl: r.createdAt.toISOString(),
      scheda: c,
      modello: form,
      etichettaModello: form ? DEATH_FORM_LABELS[form] : null,
      anniCompiuti: ageYears,
      /** Le 24 ore dall'accertamento: adesso per una bozza, alla consegna per una consegnata. */
      termine: {
        entro: deadline,
        stato: deathDeclarationState(deadline, r.deliveredAt ?? now()),
      },
      consegna: r.deliveredAt ? { il: r.deliveredAt.toISOString(), a: r.deliveredTo } : null,
      comunicazioniAsl: (r.aslNotices ?? []) as { il: string; testo: string }[],
      scarto: r.discardedAt ? { il: r.discardedAt.toISOString(), motivo: r.discardReason } : null,
      /** Che cosa dice l'anagrafica: se il paziente non è segnato come deceduto, la pagina lo dice. */
      anagrafica: { deceduto: p.status === 'deceased', decedutoIl: p.deceasedOn },
      modificabile: can_(r, 'edit').ok,
      consegnabile: can_(r, 'record_delivery').ok,
      scartabile: can_(r, 'discard').ok,
      comunicabile: can_(r, 'notify_asl').ok,
    };
  }

  /** Le schede del paziente, dalla più recente. */
  async function list(actor: Actor, patientId: string) {
    await guard(actor, patientId, 'lettura_schede_morte');
    const rows_ = await db
      .select()
      .from(deathCertificate)
      .where(eq(deathCertificate.patientId, patientId))
      .orderBy(desc(deathCertificate.createdAt));
    const out = [];
    for (const r of rows_) out.push(await view(r));
    return { schede: out };
  }

  async function get(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    await guard(actor, r.patientId, 'lettura_schede_morte');
    return view(r);
  }

  /**
   * La bozza proposta dalla cartella: il giorno del decesso dell'anagrafica, se c'è; il codice
   * dell'ASL del medico, dove muore di solito chi assiste (si cambia se il decesso è avvenuto
   * altrove); il telefono del medico o dello studio; la qualifica «MMG o PLS»; la data di oggi.
   * Luogo, cause e il resto li scrive il medico.
   */
  async function proposal(actor: Actor, p: PatientRow): Promise<Content> {
    const [profile] = await db
      .select({ aslCode: doctorProfile.aslCode, phone: doctorProfile.phone })
      .from(doctorProfile)
      .where(eq(doctorProfile.userId, actor.userId));
    const [s] = await db
      .select({ phone: studio.phone })
      .from(studio)
      .where(eq(studio.id, actor.studioId));
    const e = emptyContent();
    return {
      ...e,
      deceased: deceasedOf(p),
      deathDate: p.deceasedOn,
      place: { ...e.place, aslCode: orNull(profile?.aslCode) },
      doctor: {
        ...(await doctorNames(actor.userId)),
        role: '1',
        phone: orNull(profile?.phone) ?? orNull(s?.phone),
        date: today(),
      },
    };
  }

  /**
   * La scheda di morte la compila lo studio che l'ha accesa in Strumenti › Studio (D434): spenta
   * per difetto. Nella transazione la riga dello studio resta letta fino alla fine: chi intanto la
   * spegne aspetta, e poi trova la scheda nuova da consegnare.
   */
  async function requireEnabled(q: Database | Tx, studioId: string, lock = false) {
    const query = q
      .select({ on: studio.deathCertificates })
      .from(studio)
      .where(eq(studio.id, studioId));
    const [s] = lock ? await query.for('share') : await query;
    if (!s?.on) throw new HttpError(409, DEATH_CERTIFICATES_DISABLED);
  }

  async function create(actor: Actor, patientId: string) {
    // Prima dell'accesso alla cartella: con l'impostazione spenta non si legge niente.
    await requireEnabled(db, actor.studioId);
    const p = await guard(actor, patientId, 'bozza_scheda_morte');
    const [open] = await db
      .select({ id: deathCertificate.id })
      .from(deathCertificate)
      .where(
        and(
          eq(deathCertificate.patientId, patientId),
          // Una sola scheda aperta o consegnata per persona: l'indice lo garantisce anche qui.
          ne(deathCertificate.status, 'discarded'),
        ),
      );
    if (open)
      throw new HttpError(409, 'C’è già una scheda di morte per questo paziente: si usa quella');
    const content = await proposal(actor, p);
    const [row] = await withActor(db, actor.userId, async (tx) => {
      await requireEnabled(tx, actor.studioId, true);
      return tx
        .insert(deathCertificate)
        .values({
          patientId,
          archiveId: p.archiveId,
          doctorUserId: actor.userId,
          content,
          ascertainedAt: null,
          preparedBy: actor.userId,
        })
        .returning();
    });
    return view(row!);
  }

  async function update(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    const p = await guardOwn(actor, r, 'modifica_scheda_morte');
    const to = check(r, 'edit');
    const b = contentBody.parse((body as { scheda?: unknown } | null)?.scheda ?? null);
    const content = forForm(contentOf(b, deceasedOf(p), await doctorNames(r.doctorUserId)), now());
    const rows_ = await withActor(db, actor.userId, (tx) =>
      tx
        .update(deathCertificate)
        .set({
          status: to,
          content,
          ascertainedAt: content.ascertainedAt ? new Date(content.ascertainedAt) : null,
          updatedAt: now(),
        })
        .where(and(eq(deathCertificate.id, r.id), eq(deathCertificate.status, r.status)))
        .returning(),
    );
    if (!rows_.length) throw new HttpError(409, 'La scheda è cambiata nel frattempo: ricarica');
    return view(rows_[0]!);
  }

  async function checkOnly(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    const p = await guard(actor, r.patientId, 'controllo_scheda_morte');
    const { problems, warnings } = checkOf(await inputOf(r, p), p);
    return { problemi: problems, avvisi: warnings };
  }

  /**
   * La consegna del modello di carta: quando e a chi (l'ufficio di stato civile, o i familiari
   * che lo portano). Si registra su una scheda senza problemi; la scheda resta com'è, con la
   * persona e il medico fissati.
   */
  async function recordDelivery(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    const p = await guardOwn(actor, r, 'consegna_scheda_morte');
    const to = check(r, 'record_delivery');
    const b = deliveryBody.parse(body ?? {});
    const at = new Date(b.consegnataIl);
    if (at.getTime() > now().getTime() + CLOCK_SLACK_MS)
      throw new HttpError(400, 'La consegna non può essere dopo adesso');
    const c = await inputOf(r, p);
    if (c.ascertainedAt && at.getTime() < Date.parse(c.ascertainedAt))
      throw new HttpError(400, 'La consegna non può essere prima dell’accertamento del decesso');
    const { problems } = checkOf(c, p);
    if (problems.length)
      throw new HttpError(409, 'La scheda ha dati da correggere: «Salva e controlla» dice quali', {
        problemi: problems,
      });
    const rows_ = await withActor(db, actor.userId, (tx) =>
      tx
        .update(deathCertificate)
        .set({
          status: to,
          deliveredAt: at,
          deliveredTo: b.consegnataA,
          deliveryRecordedAt: now(),
          deliveryRecordedBy: actor.userId,
          content: c,
          updatedAt: now(),
        })
        .where(and(eq(deathCertificate.id, r.id), eq(deathCertificate.status, r.status)))
        .returning(),
    );
    if (!rows_.length) throw new HttpError(409, 'La scheda è cambiata nel frattempo: ricarica');
    return view(rows_[0]!);
  }

  /**
   * Dopo la consegna, le informazioni nuove sulla causa di morte (per esempio da un riscontro
   * diagnostico) si comunicano all'ASL (istruzioni dell'ISTAT): qui si registra quando e che cosa.
   */
  async function notifyAsl(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'comunicazione_asl_scheda_morte');
    const to = check(r, 'notify_asl');
    const b = aslBody.parse(body ?? {});
    if (b.il > today()) throw new HttpError(400, 'La comunicazione non può essere dopo oggi');
    if (r.deliveredAt && b.il < romeDay(r.deliveredAt))
      throw new HttpError(400, 'La comunicazione non può essere prima della consegna');
    const notice = {
      il: b.il,
      testo: b.testo,
      registrataIl: now().toISOString(),
      registrataDa: actor.userId,
    };
    const rows_ = await withActor(db, actor.userId, (tx) =>
      tx
        .update(deathCertificate)
        .set({
          status: to,
          aslNotices: [...((r.aslNotices ?? []) as unknown[]), notice],
          updatedAt: now(),
        })
        .where(and(eq(deathCertificate.id, r.id), eq(deathCertificate.updatedAt, r.updatedAt)))
        .returning(),
    );
    if (!rows_.length) throw new HttpError(409, 'La scheda è cambiata nel frattempo: ricarica');
    return view(rows_[0]!);
  }

  async function discard(actor: Actor, id: string, body: unknown) {
    const r = await load(id, actor.studioId);
    await guardOwn(actor, r, 'scarto_scheda_morte');
    const to = check(r, 'discard');
    const { motivo } = discardBody.parse(body ?? {});
    const rows_ = await withActor(db, actor.userId, (tx) =>
      tx
        .update(deathCertificate)
        .set({
          status: to,
          discardReason: motivo,
          discardedAt: now(),
          discardedBy: actor.userId,
          updatedAt: now(),
        })
        .where(and(eq(deathCertificate.id, r.id), eq(deathCertificate.status, r.status)))
        .returning(),
    );
    if (!rows_.length) throw new HttpError(409, 'La scheda è cambiata nel frattempo: ricarica');
    return view(rows_[0]!);
  }

  /**
   * I dati della parte A nell'ordine del modello, con i codici delle caselle, da ricopiare sul
   * modello di carta dell'ISTAT: i problemi e gli avvisi ancora aperti in testa per una bozza, la
   * consegna per una consegnata. Non è il modello: il modello è quello di carta copiativa.
   */
  async function scheda(actor: Actor, id: string) {
    const r = await load(id, actor.studioId);
    const p = await guard(actor, r.patientId, 'stampa_scheda_morte');
    if (r.status === 'discarded') throw new HttpError(409, 'La scheda è stata scartata');
    const c = await inputOf(r, p);
    const checked = checkOf(c, p);
    const layout = await doctorPrintLayout(db, r.doctorUserId, actor.studioId);
    const at = r.deliveredAt ?? r.createdAt;
    const pdf = await renderTemplatePdf({
      title: checked.form
        ? `Scheda di morte dell’ISTAT, modello ${checked.form === 'D4' ? 'D4' : 'D4bis'}: dati della parte A`
        : 'Scheda di morte dell’ISTAT: dati della parte A',
      paragraphs: deathCertificateParagraphs(c, {
        status: r.status,
        form: checked.form,
        ageYears: checked.ageYears,
        problems: r.status === 'draft' ? checked.problems : [],
        warnings: r.status === 'draft' ? checked.warnings : [],
        deadline: deathDeclarationDeadline(c.ascertainedAt),
        delivered: r.deliveredAt ? { at: r.deliveredAt, to: r.deliveredTo ?? '' } : null,
        aslNotices: (r.aslNotices ?? []) as { il: string; testo: string }[],
      }),
      signature: null,
      layout,
      createdAt: at,
      paper: 'A4',
      parts: {
        reference:
          'Modelli dell’ISTAT D4 e D4bis, edizione 2026; DPR 10 settembre 1990, n. 285, art. 1: la scheda si consegna al comune entro 24 ore dall’accertamento del decesso. Si ricopia sul modello di carta, che si firma e si timbra.',
        notes: [],
        placeDate: [layout.place, italianDate(c.doctor.date ?? romeDay(at))]
          .filter(Boolean)
          .join(', '),
        otherSignatures: [],
      },
    });
    return { name: `scheda-di-morte-${romeDay(at)}`, pdf };
  }

  return {
    list,
    get,
    create,
    update,
    checkOnly,
    recordDelivery,
    notifyAsl,
    discard,
    scheda,
  };
}
