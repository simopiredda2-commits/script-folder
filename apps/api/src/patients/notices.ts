import {
  consentKind,
  italianDate,
  NOTICE_KINDS,
  noticeKind,
  noticeParagraphs,
  type NoticeInput,
  type NoticeKey,
  type PaperSize,
  type PrintLayout,
} from '@mmg/domain';
import { and, desc, eq, lte, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { appUser, consent, studioNotice, type patient } from '../db/schema';
import type { Tx } from '../db/tx';
import { HttpError } from '../http/errors';
import { studioDate } from '../prescriptions/rules-check';
import { renderTemplatePdf } from '../templates/pdf';

/**
 * Informative per i pazienti (D317, requisito lombardo F2.1): tre testi dello studio, a versioni,
 * che si stampano per il paziente dalla pagina Privacy; e il modulo di un consenso registrato,
 * con l'informativa che era in vigore quando è stato registrato. Il testo è dello studio: il
 * programma mette i dati del paziente e del consenso, in righe, e le righe per le firme.
 */

export interface NoticeVersion {
  id: string;
  titolo: string;
  testo: string;
  autore: string;
  il: Date;
}

type Reader = Database | Tx;

async function versionsOf(db: Reader, studioId: string, kind: NoticeKey) {
  return db
    .select({
      id: studioNotice.id,
      titolo: studioNotice.title,
      testo: studioNotice.text,
      autore: appUser.displayName,
      il: studioNotice.createdAt,
    })
    .from(studioNotice)
    .innerJoin(appUser, eq(appUser.id, studioNotice.authorUserId))
    .where(and(eq(studioNotice.studioId, studioId), eq(studioNotice.kind, kind)))
    .orderBy(desc(studioNotice.seq));
}

/** Un'informativa si stampa solo se l'ultima versione ha il testo. */
const printable = (v: NoticeVersion | undefined): v is NoticeVersion => !!v?.testo.trim();

/**
 * Le informative dello studio: per ognuna l'ultima versione (anche vuota: la modifica parte da
 * lei) e quelle di prima, dalla più recente.
 */
export async function noticesOf(db: Reader, studioId: string) {
  return Promise.all(
    NOTICE_KINDS.map(async (k) => {
      const [current, ...older] = await versionsOf(db, studioId, k.key);
      return {
        tipo: k.key,
        nome: k.label,
        aiuto: k.help,
        attuale: current ?? null,
        stampabile: printable(current),
        versioniPrecedenti: older,
      };
    }),
  );
}

/** Le informative che si possono stampare oggi, per la pagina Privacy. */
export async function printableNotices(db: Reader, studioId: string) {
  return (await noticesOf(db, studioId)).map((n) => ({
    tipo: n.tipo,
    nome: n.nome,
    titolo: n.stampabile ? n.attuale!.titolo : null,
    del: n.stampabile ? studioDate(n.attuale!.il) : null,
  }));
}

/**
 * Salva una versione nuova, se nessuno l'ha cambiata nel frattempo: la modifica dice da quale
 * versione è partita. Lo stesso titolo e lo stesso testo non fanno una versione nuova.
 */
export async function saveNotice(
  tx: Tx,
  studioId: string,
  kind: NoticeKey,
  authorUserId: string,
  body: NoticeInput,
  /** L'ora dell'applicazione, la stessa dei consensi: il modulo confronta le due. */
  at: Date,
): Promise<{ id: string; nuova: boolean }> {
  // Due salvataggi insieme: il secondo aspetta il primo e poi lo vede.
  await tx.execute(sql`select 1 from studio where id = ${studioId} for update`);
  const [current] = await versionsOf(tx, studioId, kind);
  if ((current?.id ?? null) !== body.versione)
    throw new HttpError(
      409,
      `L’informativa è stata cambiata nel frattempo${current ? ` da ${current.autore}` : ''}: ricarica la pagina e riparti dalla versione nuova`,
    );
  const text = body.testo.replace(/\r\n?/g, '\n');
  if (current && current.titolo === body.titolo && current.testo === text)
    return { id: current.id, nuova: false };
  const [row] = await tx
    .insert(studioNotice)
    .values({ studioId, kind, title: body.titolo, text, authorUserId, createdAt: at })
    .returning({ id: studioNotice.id });
  return { id: row!.id, nuova: true };
}

/** L'informativa in vigore a un certo momento: l'ultima versione scritta fino ad allora. */
async function noticeAt(db: Reader, studioId: string, kind: NoticeKey, at: Date) {
  const [v] = await db
    .select({ titolo: studioNotice.title, testo: studioNotice.text, il: studioNotice.createdAt })
    .from(studioNotice)
    .where(
      and(
        eq(studioNotice.studioId, studioId),
        eq(studioNotice.kind, kind),
        lte(studioNotice.createdAt, at),
      ),
    )
    .orderBy(desc(studioNotice.seq))
    .limit(1);
  return v?.testo.trim() ? v : null;
}

type PatientRow = typeof patient.$inferSelect;

/** Chi è il paziente, in una riga: per sapere di chi è il foglio firmato. */
export const patientLine = (p: PatientRow) =>
  `Paziente: ${p.lastName} ${p.firstName}, data di nascita ${italianDate(p.birthDate)}, codice fiscale ${p.fiscalCode}`;

/** Luogo e data, sulla pagina delle firme; senza luogo nell'impaginazione, solo la data. */
export const placeDate = (layout: PrintLayout, on: string) =>
  layout.place ? `Luogo e data: ${layout.place}, ${italianDate(on)}` : `Data: ${italianDate(on)}`;

export interface PrintSetup {
  layout: PrintLayout;
  paper: PaperSize;
  /** Il giorno della stampa, nel fuso dello studio. */
  today: string;
  /** Il momento della stampa: data del documento PDF. */
  at: Date;
}

/**
 * Il PDF dell'informativa per un paziente: il testo dello studio con la sua versione, il paziente,
 * luogo e data, e la firma di chi rappresenta il paziente oggi (D316), uno per uno, oppure del
 * paziente. Nessuna firma del medico: l'informativa la consegna lo studio, la firma il paziente.
 */
export async function noticePdf(
  db: Reader,
  args: {
    studioId: string;
    kind: NoticeKey;
    patient: PatientRow;
    representatives: { etichetta: string }[];
  } & PrintSetup,
): Promise<Uint8Array> {
  const [current] = await versionsOf(db, args.studioId, args.kind);
  if (!printable(current))
    throw new HttpError(
      404,
      `${noticeKind(args.kind)!.label}: lo studio non l’ha ancora scritta. Si scrive in Strumenti › Informative per i pazienti`,
    );
  return renderTemplatePdf({
    title: current.titolo,
    paragraphs: [patientLine(args.patient), ...noticeParagraphs(current.testo)],
    signature: null,
    layout: args.layout,
    createdAt: args.at,
    paper: args.paper,
    parts: {
      reference: `Versione del ${italianDate(studioDate(current.il))}`,
      notes: [],
      placeDate: placeDate(args.layout, args.today),
      otherSignatures: args.representatives.length
        ? args.representatives.map((r) => `Firma di ${r.etichetta}`)
        : ['Firma del paziente'],
    },
  });
}

/**
 * Il modulo di un consenso registrato, da firmare: il paziente, il consenso con la sua fonte, la
 * scelta con le date, chi l'ha espresso, le note, l'informativa in vigore quando è stato
 * registrato. Sono i dati della cartella, in righe: nessuna formula scritta dal programma.
 */
export async function consentPdf(
  db: Reader,
  args: {
    studioId: string;
    patient: PatientRow;
    consentId: string;
  } & PrintSetup,
): Promise<Uint8Array> {
  const [c] = await db
    .select()
    .from(consent)
    .where(and(eq(consent.id, args.consentId), eq(consent.patientId, args.patient.id)));
  if (!c) throw new HttpError(404, 'Consenso non trovato');
  const kind = consentKind(c.kind);
  const on = (d: string | null) => (d ? ` il ${italianDate(d)}` : '');
  const choice =
    c.status === 'given'
      ? `Scelta: dato${on(c.givenOn)}`
      : c.status === 'refused'
        ? `Scelta: negato${on(c.givenOn)}`
        : `Scelta: dato${on(c.givenOn)}, revocato${on(c.revokedOn)}`;
  const notice =
    kind && c.recordedAt ? await noticeAt(db, args.studioId, kind.notice, c.recordedAt) : null;
  const lines = [
    patientLine(args.patient),
    kind?.key === 'altro' || !kind
      ? `Consenso: ${c.description ?? c.kind}`
      : `Consenso: ${kind.label}`,
    choice,
    `Espresso da: ${c.expressedBy ?? 'il paziente'}`,
    ...(c.notes ? [`Note: ${c.notes}`] : []),
    ...(notice
      ? [`Informativa: ${notice.titolo}, versione del ${italianDate(studioDate(notice.il))}`]
      : []),
  ];
  const signedOn = (c.status === 'revoked' ? c.revokedOn : c.givenOn) ?? args.today;
  return renderTemplatePdf({
    title: 'Modulo del consenso',
    paragraphs: lines,
    signature: 'Timbro e firma del medico',
    layout: args.layout,
    createdAt: args.at,
    paper: args.paper,
    parts: {
      reference: kind?.source ?? null,
      notes: [],
      placeDate: placeDate(args.layout, signedOn),
      otherSignatures: [c.expressedBy ? `Firma di ${c.expressedBy}` : 'Firma del paziente'],
    },
  });
}
