import { deflateSync } from 'node:zlib';
import { buildFiscalCode, romeDay, type DisabilityCertificateInput } from '@mmg/domain';
import { and, eq, sql } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  attachment,
  attachmentContent,
  clinicalEntry,
  doctorProfile,
  patient,
  problemDetail,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { serviceFields } from '../src/disability-certificate/printout';
import { middayOf } from './helpers/dates';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/** Il CRC delle parti di un PNG. */
function crc32(buf: Buffer) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** Un PNG vero, grigio, della misura data. */
function png(width: number, height: number) {
  const part = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // 8 bit per campione, grigio, senza interlacciamento
  const raw = Buffer.alloc((width + 1) * height, 0x80);
  for (let y = 0; y < height; y++) raw[y * (width + 1)] = 0; // nessun filtro
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    part('IHDR', header),
    part('IDAT', deflateSync(raw)),
    part('IEND', Buffer.alloc(0)),
  ]);
}

/** Il rifiuto del database, con il messaggio della regola (Drizzle lo mette in `cause`). */
async function rejectsWith(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  try {
    await promise;
  } catch (err) {
    const e = err as { message: string; cause?: { message: string } };
    expect(e.cause?.message ?? e.message).toMatch(pattern);
    return;
  }
  throw new Error(`Doveva fallire con ${pattern}`);
}

const PDF = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
const file = (nome: string, tipo: string, bytes: Buffer) => ({
  nome,
  tipo,
  contenuto: bytes.toString('base64'),
});

/**
 * Le aggiunte al certificato introduttivo (D437): l'integrativo preparato da un certificato
 * inviato, i documenti dell'invio con le regole del database, i dati da copiare nel servizio
 * dell'INPS, i codici dai problemi attivi, il documento ripreso dall'ultimo certificato e le
 * immagini trasformate in PDF. Pazienti e studio inventati.
 */
describe('certificato introduttivo: integrativo, invio e preparazione (D437)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let titolare: string;
  let sostituto: string;
  let firstId = '';
  let supplementaryId = '';
  let draftId = '';
  let inpsDoc = '';
  let receipt = '';
  const files = { pdf: '', image: '', broken: '', other: '' };

  const req = (cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const base = (id: string) => `/api/certificati-introduttivi/${id}`;
  const listUrl = () => `/api/pazienti/${s.richPatient}/certificati-introduttivi`;
  const create = async () => {
    const res = await req(titolare, 'POST', listUrl());
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  };
  const document = {
    kind: 'Carta d’identità',
    number: 'CA00000XX',
    issuedBy: 'Comune di prova',
    issuedOn: '2022-03-01',
    expiresOn: '2032-03-01',
  };
  const complete = (c: DisabilityCertificateInput, documents: string[], over: object = {}) => ({
    certificato: {
      ...c,
      patient: { ...c.patient, healthCardNumber: '80380000000000000001', document },
      representative: null,
      informed: true,
      assessments: [],
      history: 'Anamnesi di prova.\nSeconda riga.',
      course: 'Decorso cronico.',
      diagnosis: 'Diagnosi di prova.',
      icd9: [{ code: '250.00', description: 'Scritta dalla pagina' }],
      proactiveServices: false,
      documents: documents.map((attachmentId) => ({ attachmentId })),
      doctor: { orderNumber: '12345', place: c.doctor.place, date: c.doctor.date },
      ...over,
    },
  });
  const send = (id: string, numero: string) =>
    req(titolare, 'POST', `${base(id)}/invio`, {
      numero,
      inviatoIl: s.clock.now().toISOString(),
    });

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: middayOf(new Date()) });
    const author = s.users.titolare.id;
    const [p] = await t.db
      .select({ lastName: patient.lastName, firstName: patient.firstName, sex: patient.sex })
      .from(patient)
      .where(eq(patient.id, s.richPatient));
    const birthDate = '1980-05-12';
    await t.db
      .update(patient)
      .set({
        birthDate,
        fiscalCode: buildFiscalCode({
          surname: p!.lastName,
          name: p!.firstName,
          birthDate,
          sex: p!.sex,
          placeCode: 'X001',
        }),
        birthPlaceName: 'Comune Uno (XX)',
        phone: '+39 333 0000001',
        email: 'paziente@example.invalid',
        residenceStreet: 'Via delle Prove',
        residenceNumber: '3',
        residencePostalCode: '10100',
        residenceTown: 'Comune di prova',
        residenceProvince: 'XX',
      })
      .where(eq(patient.id, s.richPatient));
    await t.db
      .update(doctorProfile)
      .set({ printPlace: 'Comune di prova' })
      .where(eq(doctorProfile.userId, author));
    const item = {
      itemKind: 'prestazione',
      itemKey: 'descrizione:Visita specialistica',
      itemLabel: 'Visita specialistica',
      storageKey: 'database',
      createdBy: author,
    };
    const stored = async (patientId: string, filename: string, mediaType: string, b: Buffer) =>
      withActor(t.db, author, async (tx) => {
        const [a] = await tx
          .insert(attachment)
          .values({
            ...item,
            patientId,
            filename,
            mediaType,
            sizeBytes: b.length,
            sha256: '0'.repeat(64),
          })
          .returning({ id: attachment.id });
        await tx.insert(attachmentContent).values({ attachmentId: a!.id, content: b });
        return a!.id;
      });
    files.pdf = await stored(s.richPatient, 'relazione.pdf', 'application/pdf', PDF('relazione'));
    // Più larga che alta: il PDF va in orizzontale.
    files.image = await stored(s.richPatient, 'foto-del-referto.PNG', 'image/png', png(3, 2));
    files.broken = await stored(
      s.richPatient,
      'rotta.png',
      'image/png',
      Buffer.concat([png(1, 1).subarray(0, 8), Buffer.from('non è un PNG')]),
    );
    files.other = await stored(s.patients.titolare[1]!, 'altra.png', 'image/png', png(1, 1));
    // I problemi del paziente: oltre a quello dello scenario (000.0), uno in ICD-10-IM con il codice
    // ICD-9-CM per le uscite, uno risolto, uno senza codice e uno riservato.
    await withActor(t.db, author, async (tx) => {
      const problem = async (
        d: Partial<typeof problemDetail.$inferInsert>,
        reserved = false,
      ): Promise<void> => {
        const [e] = await tx
          .insert(clinicalEntry)
          .values({
            patientId: s.richPatient,
            kind: 'problem',
            occurredOn: '2026-11-10',
            authorUserId: author,
            reserved,
          })
          .returning({ id: clinicalEntry.id });
        await tx
          .insert(problemDetail)
          .values({ entryId: e!.id, description: 'Problema senza descrizione', ...d });
      };
      await problem({
        icdSystem: 'ICD-10-IM',
        icdCode: 'I10',
        icd9OutputCode: '401.9',
        description: 'Ipertensione essenziale di prova',
      });
      await problem({ icdCode: '714.0', description: 'Problema risolto', state: 'resolved' });
      await problem({ icdCode: null, description: 'Problema senza codice' });
      await problem({ icdCode: '250.00', description: 'Diabete di prova, riservato' }, true);
    });
    titolare = await login(s, 'titolare');
    sostituto = await login(s, 'sostituto');
  }, 60_000);
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('la bozza: i codici dai problemi attivi e i dati da copiare, sezione per sezione', async () => {
    const v = await create();
    firstId = v.id;
    // Il primo certificato del paziente: documento e tessera li scrive il medico.
    expect(v.certificato.patient.healthCardNumber).toBeNull();
    expect(v.certificato.patient.document.number).toBeNull();
    const list = (await req(titolare, 'GET', listUrl())).json();
    expect(list.problemi).toEqual([
      { codice: '250.00', descrizione: null, problema: 'Diabete di prova, riservato' },
      { codice: '401.9', descrizione: null, problema: 'Ipertensione essenziale di prova' },
      { codice: '000.0', descrizione: null, problema: 'Problema di prova' },
    ]);
    // Nessuna immagine o PDF dei documenti dell'invio fra gli allegati da scegliere: solo i suoi.
    expect(list.allegati.map((a: { nome: string }) => a.nome).sort()).toEqual([
      'foto-del-referto.PNG',
      'relazione.pdf',
      'rotta.png',
    ]);
    const put = await req(titolare, 'PUT', base(firstId), complete(v.certificato, [files.pdf]));
    expect(put.statusCode, put.body).toBe(200);
    const groups = put.json().perIlServizio as {
      titolo: string;
      campi: { etichetta: string; valore: string }[];
    }[];
    expect(groups.map((g) => g.titolo)).toEqual([
      'Passaggio 1 – Anagrafica',
      'Passaggio 2 – Rappresentante legale',
      'Passaggio 3 – Diagnosi',
      'Passaggio 4 – Certificazione del medico',
      'Passaggio 5 – Documentazione sanitaria (PDF, al più 2 MB ciascuno)',
    ]);
    const field = (title: string, label: string) =>
      groups.find((g) => g.titolo === title)?.campi.find((c) => c.etichetta === label)?.valore;
    expect(field('Passaggio 1 – Anagrafica', 'Numero del documento')).toBe('CA00000XX');
    expect(
      field(
        'Passaggio 3 – Diagnosi',
        'Anamnesi e catamnesi (con gli esiti delle terapie farmacologiche, chirurgiche e riabilitative)',
      ),
    ).toBe('Anamnesi di prova.\nSeconda riga.');
    // Solo i campi scritti: la PEC non c'è.
    expect(field('Passaggio 1 – Anagrafica', 'PEC')).toBeUndefined();
  });

  it('l’integrativo: solo da un certificato inviato; anagrafica e procedura restano; quello di un integrativo integra lo stesso', async () => {
    const early = await req(titolare, 'POST', `${base(firstId)}/integrativo`);
    expect(early.statusCode).toBe(409);
    const sent = await send(firstId, 'INPS-7001');
    expect(sent.statusCode, sent.body).toBe(200);
    const sentPatient = sent.json().certificato.patient;
    expect((await req(sostituto, 'POST', `${base(firstId)}/integrativo`)).statusCode).toBe(403);
    const res = await req(titolare, 'POST', `${base(firstId)}/integrativo`);
    expect(res.statusCode, res.body).toBe(201);
    const v = res.json();
    supplementaryId = v.id;
    expect(v).toMatchObject({
      stato: 'draft',
      tipo: 'supplementary',
      etichettaTipo: 'Integrativo',
      integra: { certificatoId: firstId, numero: 'INPS-7001' },
    });
    expect(v.certificato).toMatchObject({ informed: false, declarations: [], recordsOnly: false });
    expect(v.certificato.patient).toEqual(sentPatient);
    expect(v.certificato.documents.map((d: { attachmentId: string }) => d.attachmentId)).toEqual([
      files.pdf,
    ]);
    // Tipo, certificato integrato e anagrafica non si cambiano dalla pagina.
    const body = complete(v.certificato, [files.pdf], { kind: 'introductory', integrates: null });
    body.certificato.patient = { ...body.certificato.patient, lastName: 'Cognome cambiato' };
    const put = await req(titolare, 'PUT', base(supplementaryId), body);
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json()).toMatchObject({
      tipo: 'supplementary',
      integra: { certificatoId: firstId, numero: 'INPS-7001' },
    });
    expect(put.json().certificato.patient).toEqual(sentPatient);
    expect(put.json().perIlServizio[0]).toEqual({
      titolo: 'Certificato integrativo',
      campi: [{ etichetta: 'Integra il certificato n.', valore: 'INPS-7001' }],
    });
    expect((await send(supplementaryId, 'INPS-7002')).statusCode).toBe(200);
    const again = await req(titolare, 'POST', `${base(supplementaryId)}/integrativo`);
    expect(again.statusCode, again.body).toBe(201);
    expect(again.json().integra).toEqual({ certificatoId: firstId, numero: 'INPS-7001' });
    // Un certificato nuovo riprende documento e tessera dall'ultimo del paziente.
    const fresh = await create();
    draftId = fresh.id;
    expect(fresh.certificato.patient.document).toEqual(document);
    expect(fresh.certificato.patient.healthCardNumber).toBe('80380000000000000001');
    expect(fresh.tipo).toBe('introductory');
  });

  it('i documenti dell’invio: il certificato in PDF, la ricevuta anche in immagine; il nuovo sostituisce il vecchio; togli con il motivo', async () => {
    const post = (id: string, ruolo: string, f: object, who = titolare) =>
      req(who, 'POST', `${base(id)}/documenti`, { ruolo, file: f });
    expect(
      (await post(draftId, 'inps_certificate', file('c.pdf', 'application/pdf', PDF('c'))))
        .statusCode,
    ).toBe(409);
    const image = await post(firstId, 'inps_certificate', file('c.png', 'image/png', png(1, 1)));
    expect(image.statusCode).toBe(400);
    expect(image.json().errore).toBe('Il certificato dell’INPS si allega in PDF');
    // Il tipo dichiarato deve essere quello del file.
    expect(
      (await post(firstId, 'signed_receipt', file('r.jpg', 'image/jpeg', PDF('r')))).statusCode,
    ).toBe(400);
    expect(
      (
        await post(
          firstId,
          'inps_certificate',
          file('c.pdf', 'application/pdf', PDF('c')),
          sostituto,
        )
      ).statusCode,
    ).toBe(403);
    let v = (
      await post(
        firstId,
        'inps_certificate',
        file('certificato-inps.pdf', 'application/pdf', PDF('1')),
      )
    ).json();
    const first = v.documentiInvio.inps_certificate.id;
    v = (await post(firstId, 'signed_receipt', file('ricevuta.jpg', 'image/jpeg', JPEG))).json();
    receipt = v.documentiInvio.signed_receipt.id;
    v = (
      await post(
        firstId,
        'inps_certificate',
        file('certificato-inps-2.pdf', 'application/pdf', PDF('2')),
      )
    ).json();
    inpsDoc = v.documentiInvio.inps_certificate.id;
    expect(v.documentiInvio.inps_certificate.nome).toBe('certificato-inps-2.pdf');
    expect(inpsDoc).not.toBe(first);
    const [old] = await t.db.select().from(attachment).where(eq(attachment.id, first));
    expect(old!.removeReason).toBe('Sostituito da un file nuovo');
    const read = await req(titolare, 'GET', `${base(firstId)}/documenti/${inpsDoc}`);
    expect(read.statusCode).toBe(200);
    expect(read.headers['content-type']).toBe('application/pdf');
    expect(read.headers['content-security-policy']).toBe('sandbox');
    expect(read.rawPayload.equals(PDF('2'))).toBe(true);
    expect((await req(titolare, 'GET', `${base(firstId)}/documenti/${first}`)).statusCode).toBe(
      404,
    );
    // Non sono fra gli allegati del paziente da scegliere.
    const names = (await req(titolare, 'GET', listUrl()))
      .json()
      .allegati.map((a: { nome: string }) => a.nome);
    expect(names).not.toContain('certificato-inps-2.pdf');
    expect(names).not.toContain('ricevuta.jpg');
    const togli = (motivo: string) =>
      req(titolare, 'POST', `${base(firstId)}/documenti/${receipt}/togli`, { motivo });
    expect((await togli('no')).statusCode).toBe(400);
    const removed = await togli('Ricevuta di un’altra pratica');
    expect(removed.statusCode, removed.body).toBe(200);
    expect(removed.json().documentiInvio.signed_receipt).toBeNull();
    const seen = (
      await t.db
        .select({ action: accessLog.action })
        .from(accessLog)
        .where(eq(accessLog.patientId, s.richPatient))
    ).map((a) => a.action);
    for (const a of [
      'integrativo_certificato_introduttivo',
      'documento_certificato_introduttivo',
      'lettura_documento_certificato_introduttivo',
      'togli_documento_certificato_introduttivo',
    ])
      expect(seen, a).toContain(a);
  });

  it('le regole del database sui documenti dell’invio (migrazione 0108)', async () => {
    const author = s.users.titolare.id;
    const row = (certificate: string, patientId = s.richPatient) => ({
      patientId,
      disabilityCertificateId: certificate,
      disabilityCertificateRole: 'signed_receipt',
      filename: 'r.pdf',
      mediaType: 'application/pdf',
      sizeBytes: 10,
      sha256: '0'.repeat(64),
      storageKey: 'database',
      createdBy: author,
    });
    const insert = (values: typeof attachment.$inferInsert) =>
      withActor(t.db, author, (tx) => tx.insert(attachment).values(values));
    await rejectsWith(insert(row(draftId)), /si allegano a un certificato inviato/);
    await rejectsWith(
      insert(row(firstId, s.patients.titolare[1])),
      /L'allegato e il certificato sono di pazienti diversi/,
    );
    // Un documento aperto per ruolo; i ruoli sono due; un allegato ha un solo proprietario.
    await rejectsWith(
      insert({ ...row(firstId), disabilityCertificateRole: 'inps_certificate' }),
      /attachment_sending_document_open/,
    );
    await rejectsWith(
      insert({ ...row(firstId), disabilityCertificateRole: 'altro' }),
      /attachment_one_owner/,
    );
    await rejectsWith(
      insert({ ...row(firstId), itemKind: 'prestazione', itemKey: 'x', itemLabel: 'x' }),
      /attachment_one_owner/,
    );
    await rejectsWith(
      withActor(t.db, author, (tx) =>
        tx
          .update(attachment)
          .set({ disabilityCertificateId: null, disabilityCertificateRole: null })
          .where(eq(attachment.id, inpsDoc)),
      ),
      /si cambiano solo il nome e lo stato/,
    );
    await rejectsWith(
      t.db.execute(sql`delete from attachment_content where attachment_id = ${inpsDoc}`),
      /Gli allegati non si modificano e non si cancellano/,
    );
    await rejectsWith(
      t.db.execute(sql`delete from attachment where id = ${inpsDoc}`),
      /I dati dei pazienti non si cancellano/,
    );
  });

  it('un’immagine fra gli allegati trasformata in PDF, sulla stessa voce, solo nella bozza', async () => {
    const convert = (id: string, allegatoId: string, who = titolare) =>
      req(who, 'POST', `${base(id)}/pdf-da-immagine`, { allegatoId });
    const res = await convert(draftId, files.image);
    expect(res.statusCode, res.body).toBe(201);
    const made = res.json();
    expect(made).toMatchObject({ nome: 'foto-del-referto.pdf', tipo: 'application/pdf' });
    const [a] = await t.db.select().from(attachment).where(eq(attachment.id, made.id));
    expect(a).toMatchObject({
      patientId: s.richPatient,
      itemKind: 'prestazione',
      itemKey: 'descrizione:Visita specialistica',
      itemLabel: 'Visita specialistica',
      mediaType: 'application/pdf',
      sizeBytes: made.dimensione,
    });
    const [c] = await t.db
      .select()
      .from(attachmentContent)
      .where(eq(attachmentContent.attachmentId, made.id));
    const pdf = await PDFDocument.load(c!.content, { updateMetadata: false });
    expect(pdf.getPageCount()).toBe(1);
    const { width, height } = pdf.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([842, 595]);
    expect(pdf.getProducer() ?? '').toBe('');
    // Il PDF è fra gli allegati e si sceglie fra i documenti.
    const draft = (await req(titolare, 'GET', base(draftId))).json();
    const put = await req(titolare, 'PUT', base(draftId), complete(draft.certificato, [made.id]));
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json().certificato.documents[0]).toMatchObject({
      attachmentId: made.id,
      name: 'foto-del-referto.pdf',
      mimeType: 'application/pdf',
    });
    const broken = await convert(draftId, files.broken);
    expect(broken.statusCode).toBe(400);
    expect(broken.json().errore).toBe(
      'L’immagine non si legge: va allegata di nuovo, in JPEG o PNG',
    );
    const notImage = await convert(draftId, files.pdf);
    expect(notImage.json().errore).toBe('Si trasformano in PDF solo le immagini JPEG e PNG');
    expect((await convert(draftId, files.other)).statusCode).toBe(404);
    expect((await convert(firstId, files.image)).statusCode).toBe(409);
    expect((await convert(draftId, files.image, sostituto)).statusCode).toBe(403);
    const logged = await t.db
      .select({ outcome: accessLog.outcome })
      .from(accessLog)
      .where(
        and(
          eq(accessLog.patientId, s.richPatient),
          eq(accessLog.action, 'pdf_da_immagine_certificato_introduttivo'),
        ),
      );
    expect(logged.map((l) => l.outcome)).toContain('negato');
    expect(logged.map((l) => l.outcome)).toContain('consentito');
  });

  it('scartato: niente dati da copiare', async () => {
    const res = await req(titolare, 'POST', `${base(draftId)}/scarta`, { motivo: 'Per prova' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().perIlServizio).toEqual([]);
    expect(romeDay(s.clock.now())).toBe(res.json().certificato.doctor.date);
  });

  it('l’integrativo di prima: la diagnosi, le risposte per l’accompagnamento e la visita domiciliare', async () => {
    const sent = (await req(titolare, 'GET', base(firstId))).json()
      .certificato as DisabilityCertificateInput;
    const c: DisabilityCertificateInput = {
      ...sent,
      procedure: 'pre_reform',
      kind: 'supplementary',
      integrates: { certificateId: null, inpsNumber: 'INPS-0009' },
      declarations: ['intrasportabilita'],
      preReform: { ...sent.preReform, walking: 'si', objectivity: 'Non si copia.' },
    };
    const groups = serviceFields(c, false);
    expect(groups.map((g) => g.titolo)).toEqual([
      'Certificato integrativo (circolare INPS n. 42/2025, par. 1.2)',
      'Sezione 1 – Dati del soggetto',
      'Sezione 2 – Elementi clinici',
      'Si certifica che la persona è',
      'Medico curante',
    ]);
    expect(groups[0]!.campi).toContainEqual({
      etichetta: 'Integra il certificato n.',
      valore: 'INPS-0009',
    });
    expect(groups[2]!.campi.map((f) => f.etichetta)).toEqual(['Diagnosi', 'Codici ICD-9-CM']);
    expect(groups[3]!.campi.map((f) => f.valore)).toEqual(['Sì', 'sì']);
  });
});
