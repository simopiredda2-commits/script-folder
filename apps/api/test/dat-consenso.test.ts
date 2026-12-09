import { ADVANCE_DIRECTIVE_MINOR, INFORMATION_DELEGATE_REASON } from '@mmg/domain';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  advanceDirectiveDetail,
  archive,
  attachment,
  attachmentContent,
  clinicalEntry,
  informedConsentDetail,
  patient,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { studioDate } from '../src/prescriptions/rules-check';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/** Un PDF minimo e un PNG minimo: bastano la firma del tipo e qualche byte (D376). */
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);
const png = (text: string) =>
  Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(text)]);
const file = (nome: string, bytes: Buffer, tipo = 'application/pdf') => ({
  nome,
  tipo,
  contenuto: bytes.toString('base64'),
});

interface Doc {
  id: string;
  nome: string;
  tipo: string;
}

/**
 * DAT con il fiduciario, consenso informato con il documento firmato, chi assiste il paziente e
 * l'incaricato (D421): legge 219/2017, art. 1, c. 3–5, e art. 4, letti su Normattiva il 9/12/2026.
 * Controlli formali, documenti delle voci, fascia della cartella, familiari, cronologia,
 * esportazione e reimportazione. Pazienti, fiduciari e familiari inventati (regola 1).
 */
describe('DAT, consenso informato e chi assiste il paziente (D421)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let day: (offset: number) => string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    day = (offset: number) => studioDate(new Date(s.clock.now().getTime() + offset * 86_400_000));
    // Il titolare lascia leggere il riepilogo alla segreteria (D30): le voci riservate no.
    await t.db
      .update(archive)
      .set({ secretaryCanReadSummary: true })
      .where(eq(archive.id, s.archives.titolare));
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (cookie: string, method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const base = () => `/api/pazienti/${s.richPatient}`;
  const entry = async (body: object) => {
    const res = await req(doctor, 'POST', `${base()}/voci`, { data: day(0), ...body });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const refused = async (body: object, message: RegExp | string) => {
    const res = await req(doctor, 'POST', `${base()}/voci`, { data: day(0), ...body });
    expect(res.statusCode, res.body).toBe(400);
    const errore = res.json<{ errore: string }>().errore;
    if (typeof message === 'string') expect(errore).toBe(message);
    else expect(errore).toMatch(message);
  };
  const list = async (tipo: 'dat' | 'consenso_informato') => {
    const res = await req(doctor, 'GET', `${base()}/voci?tipo=${tipo}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ voci: { id: string; dettaglio: Record<string, unknown> }[] }>().voci;
  };
  const documentsOf = async (tipo: 'dat' | 'consenso_informato', id: string) =>
    (await list(tipo)).find((v) => v.id === id)!.dettaglio.documenti as Doc[];
  const summaryDat = async (cookie: string) => {
    const res = await req(cookie, 'GET', base());
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ riepilogo: { dat: Record<string, unknown> | null } }>().riepilogo.dat;
  };
  const datCount = async () =>
    (
      await t.db
        .select({ id: clinicalEntry.id })
        .from(clinicalEntry)
        .where(
          and(
            eq(clinicalEntry.patientId, s.richPatient),
            eq(clinicalEntry.kind, 'advance_directive'),
          ),
        )
    ).length;

  let copy: string;
  let consent: string;
  let consentDoc: string;
  let procedure: string;

  it('controlli formali e dati non validi: niente si scrive', async () => {
    const before = await datCount();
    await refused(
      { tipo: 'dat', atto: 'espresse', forma: 'revoca_verbale' },
      /la dichiarazione verbale vale solo per la revoca \(art\. 4, c\. 6\)/,
    );
    await refused(
      {
        tipo: 'dat',
        atto: 'revocate',
        forma: 'atto_pubblico',
        fiduciarioCognome: 'Fida',
        fiduciarioNome: 'Anna',
      },
      /con la revoca non si indica il fiduciario/,
    );
    await refused(
      { tipo: 'dat', atto: 'espresse', forma: 'atto_pubblico', fiduciarioTelefono: '000 0000001' },
      /del fiduciario servono cognome e nome/,
    );
    await refused({ tipo: 'dat', atto: 'confermate', forma: 'atto_pubblico' }, 'Dati non validi');
    await refused(
      { tipo: 'consenso_informato', trattamento: 'Prova', esito: 'forse', modo: 'scritto' },
      'Dati non validi',
    );
    await refused(
      { tipo: 'consenso_informato', esito: 'accettato', modo: 'scritto' },
      'Dati non validi',
    );
    // Il file si controlla prima di scrivere la voce: con un file sbagliato, nessuna voce.
    await refused(
      {
        tipo: 'dat',
        atto: 'espresse',
        forma: 'atto_pubblico',
        copia: file('DAT.pdf', Buffer.from('non è un PDF')),
      },
      'Il file non è del tipo dichiarato: si accettano PDF, JPEG e PNG',
    );
    await refused(
      {
        tipo: 'dat',
        atto: 'espresse',
        forma: 'atto_pubblico',
        copia: { nome: 'DAT.pdf', tipo: 'application/pdf', contenuto: '' },
      },
      'Il file è vuoto',
    );
    expect(await datCount()).toBe(before);
    // La procedura collegata dev'essere una procedura attiva del paziente.
    const diary = await entry({ tipo: 'diario', testo: 'Nota di prova', contatto: 'studio' });
    for (const procedura of [diary, '00000000-0000-4000-8000-000000000000'])
      await refused(
        {
          tipo: 'consenso_informato',
          trattamento: 'Procedura di prova',
          esito: 'accettato',
          modo: 'scritto',
          procedura,
        },
        'La procedura collegata non è fra le voci del paziente',
      );
  });

  it('la DAT con la copia: i campi, il documento che si apre, la fascia della cartella', async () => {
    const dat = await entry({
      tipo: 'dat',
      data: day(-10),
      atto: 'espresse',
      forma: 'atto_pubblico',
      reperibili: 'Dal notaio di prova',
      fiduciarioCognome: 'Fida',
      fiduciarioNome: 'Anna',
      fiduciarioTelefono: '000 0000001',
      fiduciarioEmail: 'anna.fida@example.invalid',
      fiduciarioAccetta: true,
      copia: file('DAT.pdf', pdf('dat')),
    });
    const [listed] = (await list('dat')).filter((v) => v.id === dat);
    expect(listed!.dettaglio).toEqual({
      atto: 'espresse',
      forma: 'atto_pubblico',
      reperibili: 'Dal notaio di prova',
      fiduciarioCognome: 'Fida',
      fiduciarioNome: 'Anna',
      fiduciarioTelefono: '000 0000001',
      fiduciarioEmail: 'anna.fida@example.invalid',
      fiduciarioAccetta: true,
      documenti: [{ id: expect.any(String), nome: 'DAT.pdf', tipo: 'application/pdf' }],
    });
    copy = (listed!.dettaglio.documenti as Doc[])[0]!.id;
    const opened = await req(doctor, 'GET', `${base()}/allegati/${copy}`);
    expect(opened.statusCode, opened.body).toBe(200);
    expect(opened.headers['content-type']).toBe('application/pdf');
    expect(opened.rawPayload.equals(pdf('dat'))).toBe(true);
    // La segreteria non apre i documenti clinici.
    expect((await req(secretary, 'GET', `${base()}/allegati/${copy}`)).statusCode).toBe(403);

    // Nella fascia: l'ultima dichiarazione, con il fiduciario; la vede anche la segreteria.
    const expected = {
      data: day(-10),
      atto: 'espresse',
      reperibili: 'Dal notaio di prova',
      fiduciarioCognome: 'Fida',
      fiduciarioNome: 'Anna',
      fiduciarioTelefono: '000 0000001',
    };
    expect(await summaryDat(doctor)).toEqual(expected);
    expect(await summaryDat(secretary)).toEqual(expected);

    // La revoca prende il posto delle DAT.
    const revoked = {
      data: day(-5),
      atto: 'revocate',
      reperibili: null,
      fiduciarioCognome: null,
      fiduciarioNome: null,
      fiduciarioTelefono: null,
    };
    await entry({ tipo: 'dat', data: day(-5), atto: 'revocate', forma: 'revoca_verbale' });
    expect(await summaryDat(doctor)).toEqual(revoked);

    // Una dichiarazione riservata più nuova: il medico la vede; la segreteria niente, perché
    // la dichiarazione più vecchia sarebbe sbagliata.
    const reserved = await entry({
      tipo: 'dat',
      data: day(-1),
      atto: 'espresse',
      forma: 'stato_civile',
      riservata: true,
    });
    expect(await summaryDat(doctor)).toMatchObject({ data: day(-1), atto: 'espresse' });
    expect(await summaryDat(secretary)).toBeNull();
    // Annullata, torna a valere la revoca.
    const annul = await req(doctor, 'POST', `${base()}/voci/${reserved}/annulla`, {
      motivo: 'Inserita per errore',
    });
    expect(annul.statusCode, annul.body).toBe(200);
    expect(await summaryDat(doctor)).toEqual(revoked);
    expect(await summaryDat(secretary)).toEqual(revoked);
  });

  it('il consenso legato alla procedura, con il documento firmato, e la cronologia', async () => {
    procedure = await entry({
      tipo: 'procedura',
      data: day(-4),
      descrizione: 'Procedura di prova',
    });
    consent = await entry({
      tipo: 'consenso_informato',
      data: day(-4),
      trattamento: 'Procedura di prova',
      esito: 'accettato',
      modo: 'scritto',
      espressoDa: 'Anna Fida',
      rinunciaInformazioni: true,
      procedura: procedure,
      documento: file('Consenso.png', png('consenso'), 'image/png'),
    });
    const [listed] = (await list('consenso_informato')).filter((v) => v.id === consent);
    expect(listed!.dettaglio).toEqual({
      trattamento: 'Procedura di prova',
      esito: 'accettato',
      modo: 'scritto',
      espressoDa: 'Anna Fida',
      rinunciaInformazioni: true,
      procedura: procedure,
      documenti: [{ id: expect.any(String), nome: 'Consenso.png', tipo: 'image/png' }],
    });
    consentDoc = (listed!.dettaglio.documenti as Doc[])[0]!.id;
    const opened = await req(doctor, 'GET', `${base()}/allegati/${consentDoc}`);
    expect(opened.headers['content-type']).toBe('image/png');

    const res = await req(doctor, 'GET', `${base()}/cronologia`);
    expect(res.statusCode, res.body).toBe(200);
    const rows = res.json<{ cronologia: { id: string; titolo: string; testo: string | null }[] }>()
      .cronologia;
    expect(rows.find((r) => r.id === consent)).toMatchObject({
      titolo: 'Consenso informato: Procedura di prova',
      testo: 'Accettato · per iscritto · espresso da Anna Fida',
    });
    const dats = rows.filter((r) => r.titolo.startsWith('DAT:'));
    expect(dats.map((r) => [r.titolo, r.testo])).toEqual(
      expect.arrayContaining([
        ['DAT: espresse, rinnovate o modificate', 'Atto pubblico · fiduciario Anna Fida'],
        ['DAT: revocate', 'Revoca verbale in emergenza, raccolta da un medico con due testimoni'],
      ]),
    );
  });

  it('i documenti si aggiungono e si tolgono con il motivo, che resta, e il registro', async () => {
    const [dat] = (await list('dat')).filter((v) =>
      (v.dettaglio.documenti as Doc[]).some((d) => d.id === copy),
    );
    const url = `${base()}/voci/${dat!.id}/documenti`;
    const added = await req(doctor, 'POST', url, { file: file('DAT, pagina 2.pdf', pdf('p2')) });
    expect(added.statusCode, added.body).toBe(201);
    const second = added.json<{ id: string }>().id;
    expect((await documentsOf('dat', dat!.id)).map((d) => d.nome)).toEqual([
      'DAT.pdf',
      'DAT, pagina 2.pdf',
    ]);

    // Un file sbagliato non si scrive.
    const wrong = await req(doctor, 'POST', url, { file: file('x.pdf', png('x')) });
    expect(wrong.statusCode).toBe(400);
    expect(await documentsOf('dat', dat!.id)).toHaveLength(2);

    // La segreteria non aggiunge e non toglie.
    expect((await req(secretary, 'POST', url, { file: file('s.pdf', pdf('s')) })).statusCode).toBe(
      403,
    );
    const remove = (cookie: string, allegati: string[], voce = dat!.id) =>
      req(cookie, 'POST', `${base()}/voci/${voce}/documenti/togli`, {
        allegati,
        motivo: 'Copia sbagliata',
      });
    expect((await remove(secretary, [copy])).statusCode).toBe(403);

    // Lo stesso documento due volte: si toglie e si conta una volta.
    const removed = await remove(doctor, [copy, copy]);
    expect(removed.statusCode, removed.body).toBe(200);
    expect(removed.json()).toEqual({ allegati: 1 });
    expect((await documentsOf('dat', dat!.id)).map((d) => d.id)).toEqual([second]);
    const [row] = await t.db.select().from(attachment).where(eq(attachment.id, copy));
    expect(row!.removedAt).not.toBeNull();
    expect(row!.removedBy).toBe(s.users.titolare.id);
    expect(row!.removeReason).toBe('Copia sbagliata');
    // Il documento tolto resta nello storico: il medico lo apre ancora.
    expect((await req(doctor, 'GET', `${base()}/allegati/${copy}`)).statusCode).toBe(200);

    // Di nuovo, o il documento di un'altra voce: non è fra quelli della voce.
    for (const res of [await remove(doctor, [copy]), await remove(doctor, [consentDoc])]) {
      expect(res.statusCode).toBe(404);
      expect(res.json<{ errore: string }>().errore).toBe(
        'Documento non trovato fra quelli della voce',
      );
    }
    expect(await documentsOf('consenso_informato', consent)).toHaveLength(1);

    // Solo DAT e consensi attivi hanno documenti.
    const annulled = await entry({ tipo: 'dat', atto: 'espresse', forma: 'videoregistrazione' });
    await req(doctor, 'POST', `${base()}/voci/${annulled}/annulla`, { motivo: 'Prova' });
    for (const voce of [procedure, annulled]) {
      const res = await req(doctor, 'POST', `${base()}/voci/${voce}/documenti`, {
        file: file('x.pdf', pdf('x')),
      });
      expect(res.statusCode).toBe(404);
      expect(res.json<{ errore: string }>().errore).toBe(
        'Voce non trovata fra le DAT e i consensi del paziente',
      );
    }

    const log = await t.db
      .select({ action: accessLog.action, outcome: accessLog.outcome })
      .from(accessLog)
      .where(
        and(
          eq(accessLog.patientId, s.richPatient),
          inArray(accessLog.action, ['documento_voce', 'documento_tolto']),
        ),
      );
    expect(log.filter((l) => l.outcome === 'consentito').map((l) => l.action)).toEqual(
      expect.arrayContaining(['documento_voce', 'documento_tolto']),
    );
    expect(log.filter((l) => l.outcome !== 'consentito').length).toBeGreaterThanOrEqual(2);
  });

  it('chi assiste il paziente e l’incaricato: nella fascia, fra i rappresentanti e nei familiari', async () => {
    const relative = async (body: object) => {
      const res = await req(doctor, 'POST', `${base()}/familiari`, {
        ruolo: 'familiare',
        ...body,
      });
      expect(res.statusCode, res.body).toBe(201);
      return res.json<{ id: string }>().id;
    };
    const daughter = await relative({
      relazione: 'figlia',
      cognome: 'Fida',
      nome: 'Anna',
      telefono: '000 0000001',
      assiste: true,
      incaricato: true,
    });
    const neighbour = await relative({
      relazione: 'vicina di casa',
      cognome: 'Prova',
      nome: 'Bice',
      telefono: '000 0000002',
      assiste: true,
    });
    const record = async () => {
      const res = await req(doctor, 'GET', base());
      expect(res.statusCode, res.body).toBe(200);
      return res.json<{
        paziente: {
          assistenti: { id: string; etichetta: string; telefono: string | null }[];
          rappresentanti: { id: string; perche: string }[];
        };
      }>().paziente;
    };
    const p = await record();
    expect(p.assistenti.map((a) => [a.id, a.telefono])).toEqual(
      expect.arrayContaining([
        [daughter, '000 0000001'],
        [neighbour, '000 0000002'],
      ]),
    );
    expect(p.assistenti.find((a) => a.id === daughter)!.etichetta).toMatch(/Anna Fida/);
    // L'incaricato rappresenta il paziente maggiorenne; chi assiste soltanto no.
    expect(p.rappresentanti.find((r) => r.id === daughter)?.perche).toBe(
      INFORMATION_DELEGATE_REASON,
    );
    expect(p.rappresentanti.some((r) => r.id === neighbour)).toBe(false);

    const admin = await req(doctor, 'GET', `${base()}/amministrazione`);
    expect(admin.statusCode, admin.body).toBe(200);
    const relatives = admin.json<{ familiari: Record<string, unknown>[] }>().familiari;
    expect(relatives.find((r) => r.id === daughter)).toMatchObject({
      assiste: true,
      incaricato: true,
      rappresenta: true,
    });
    expect(relatives.find((r) => r.id === neighbour)).toMatchObject({
      assiste: true,
      incaricato: false,
      rappresenta: false,
    });

    // Tolta dai familiari, non assiste più.
    const out = await req(doctor, 'POST', `${base()}/familiari/${neighbour}/rimozione`, {});
    expect(out.statusCode, out.body).toBe(200);
    expect((await record()).assistenti.map((a) => a.id)).not.toContain(neighbour);
  });

  it('esportazione e reimportazione: le voci con i loro documenti, una volta sola', async () => {
    const exported = await req(doctor, 'GET', '/api/esportazione');
    expect(exported.statusCode).toBe(200);
    const [source] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));

    const target = await createScenario(t.db);
    try {
      const cookie = await login(target, 'titolare');
      const importInto = async () => {
        const up = await target.app.inject({
          method: 'POST',
          url: '/api/importazioni',
          headers: { cookie },
          payload: {
            nome: 'esportazione.json',
            contenuto: Buffer.from(exported.body).toString('base64'),
          },
        });
        expect(up.statusCode, up.body).toBe(201);
        const a = up.json<{ id: string; mappaturaProposta: unknown }>();
        let outcome: unknown = null;
        for (const step of ['prova', 'importa']) {
          const res = await target.app.inject({
            method: 'POST',
            url: `/api/importazioni/${a.id}/${step}`,
            headers: { cookie },
            payload: { mappatura: a.mappaturaProposta },
          });
          expect(res.statusCode, res.body).toBe(200);
          outcome = res.json<{ allegati: unknown }>().allegati;
        }
        return outcome as {
          scritti: number;
          giaImportati: number;
          scartati: { nome: string; motivo: string }[];
        };
      };
      const first = await importInto();
      // Le voci attive con i loro documenti attivi: la copia delle DAT (pagina 2) e il consenso.
      // Il documento tolto resta fuori.
      expect(first).toMatchObject({ scritti: 2, giaImportati: 0, scartati: [] });

      const [p] = await t.db
        .select({ id: patient.id })
        .from(patient)
        .where(
          and(eq(patient.studioId, target.studioId), eq(patient.fiscalCode, source!.fiscalCode)),
        );
      const docs = await t.db
        .select({ id: attachment.id, nome: attachment.filename, entryId: attachment.entryId })
        .from(attachment)
        .where(and(eq(attachment.patientId, p!.id), isNotNull(attachment.entryId)));
      expect(docs.map((d) => d.nome).sort()).toEqual(['Consenso.png', 'DAT, pagina 2.pdf']);
      const datDoc = docs.find((d) => d.nome === 'DAT, pagina 2.pdf')!;
      const [dat] = await t.db
        .select({
          lastName: advanceDirectiveDetail.fiduciaryLastName,
          status: clinicalEntry.status,
        })
        .from(advanceDirectiveDetail)
        .innerJoin(clinicalEntry, eq(clinicalEntry.id, advanceDirectiveDetail.entryId))
        .where(eq(advanceDirectiveDetail.entryId, datDoc.entryId!));
      expect(dat).toEqual({ lastName: 'Fida', status: 'active' });
      const consentDocRow = docs.find((d) => d.nome === 'Consenso.png')!;
      const [imported] = await t.db
        .select({ treatment: informedConsentDetail.treatment })
        .from(informedConsentDetail)
        .where(eq(informedConsentDetail.entryId, consentDocRow.entryId!));
      expect(imported).toEqual({ treatment: 'Procedura di prova' });
      const [content] = await t.db
        .select()
        .from(attachmentContent)
        .where(eq(attachmentContent.attachmentId, datDoc.id));
      expect(Buffer.from(content!.content).equals(pdf('p2'))).toBe(true);

      // La stessa esportazione una seconda volta: nessun doppione.
      const second = await importInto();
      expect(second).toMatchObject({ scritti: 0, giaImportati: 2, scartati: [] });
    } finally {
      await target.app.close();
    }
  });

  it('le DAT solo dal paziente maggiorenne nel giorno della voce; importate, la riga si scarta (D423)', async () => {
    // Un altro paziente dello scenario, maggiorenne da una decina di giorni (paziente inventato).
    // Niente 29 febbraio fra i giorni usati: diciotto anni prima potrebbe non esserci.
    const young = s.patients.titolare[1]!;
    const offset = [-10, -12].find((o) => ![day(o), day(o + 1)].some((d) => d.endsWith('-02-29')))!;
    const eighteenOn = (d: string) => `${Number(d.slice(0, 4)) - 18}${d.slice(4)}`;
    const setBirth = (birthDate: string) =>
      withActor(t.db, s.users.titolare.id, (tx) =>
        tx.update(patient).set({ birthDate }).where(eq(patient.id, young)),
      );
    await setBirth(eighteenOn(day(offset)));
    const post = (body: object) =>
      req(doctor, 'POST', `/api/pazienti/${young}/voci`, {
        tipo: 'dat',
        forma: 'atto_pubblico',
        ...body,
      });
    const refusedForAge = async (body: object) => {
      const res = await post(body);
      expect(res.statusCode, res.body).toBe(400);
      expect(res.json<{ errore: string }>().errore).toBe(ADVANCE_DIRECTIVE_MINOR);
    };
    // Il giorno prima dei diciotto anni no, anche per la revoca; il giorno dei diciotto anni sì.
    for (const atto of ['espresse', 'revocate'])
      await refusedForAge({ atto, data: day(offset - 1) });
    const ok = await post({ atto: 'espresse', data: day(offset) });
    expect(ok.statusCode, ok.body).toBe(201);

    // La data di nascita corretta dopo, nella cartella: quelle DAT ora sono di un minorenne, come
    // i dati di un altro programma. Una voce nuova di quel giorno non si scrive più; importate,
    // la loro riga si scarta con il motivo, e le altre del file vanno avanti.
    await setBirth(eighteenOn(day(offset + 1)));
    await refusedForAge({ atto: 'espresse', data: day(offset) });
    const exported = await req(doctor, 'GET', '/api/esportazione');
    expect(exported.statusCode).toBe(200);
    const target = await createScenario(t.db);
    try {
      const cookie = await login(target, 'titolare');
      const up = await target.app.inject({
        method: 'POST',
        url: '/api/importazioni',
        headers: { cookie },
        payload: {
          nome: 'esportazione.json',
          contenuto: Buffer.from(exported.body).toString('base64'),
        },
      });
      expect(up.statusCode, up.body).toBe(201);
      const a = up.json<{ id: string; mappaturaProposta: unknown }>();
      type Row = { destinazione: string; esito: string; motivi: string[] };
      let rows: Row[] = [];
      for (const step of ['prova', 'importa']) {
        const res = await target.app.inject({
          method: 'POST',
          url: `/api/importazioni/${a.id}/${step}`,
          headers: { cookie },
          payload: { mappatura: a.mappaturaProposta },
        });
        expect(res.statusCode, res.body).toBe(200);
        rows = (res.json<{ rapporto?: Row[] }>().rapporto ?? []).filter(
          (r) => r.destinazione === 'dat',
        );
      }
      // Una riga sola si scarta per l'età, con il motivo; le altre DAT si scrivono.
      expect(
        rows.filter((r) => r.motivi.includes(ADVANCE_DIRECTIVE_MINOR)).map((r) => r.esito),
      ).toEqual(['scartata']);
      expect(rows.filter((r) => r.esito === 'scritta').length).toBeGreaterThan(0);
    } finally {
      await target.app.close();
    }
  });
});
