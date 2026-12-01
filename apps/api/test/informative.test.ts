import { and, desc, eq, sql } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, patient, studioNotice } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { buildExport } from '../src/export/export';
import { studioDate } from '../src/prescriptions/rules-check';
import { pdfText } from './helpers/pdf-text';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Version {
  id: string;
  titolo: string;
  testo: string;
  autore: string;
}
interface Notice {
  tipo: string;
  nome: string;
  attuale: Version | null;
  stampabile: boolean;
  versioniPrecedenti: Version[];
}

/**
 * Informative per i pazienti e modulo del consenso (D317, requisito lombardo F2.1): testi dello
 * studio a versioni, scritti dai titolari e dall'amministratore; stampe per il paziente con
 * l'impaginazione del titolare dell'archivio. Studio, pazienti e testi inventati.
 */
describe('Informative per i pazienti e modulo del consenso (D317)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let substitute: string;
  let colleague: string;
  let admin: string;
  let today: string;
  let pid: string;
  const req = (method: 'GET' | 'POST' | 'PUT', url: string, cookie: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const notices = async (cookie = doctor) => {
    const res = await req('GET', '/api/studio/informative', cookie);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ informative: Notice[]; puoScrivere: boolean }>();
  };
  const noticeOf = async (tipo: string) =>
    (await notices()).informative.find((n) => n.tipo === tipo)!;
  const write = (tipo: string, body: object, cookie = doctor) =>
    req('PUT', `/api/studio/informative/${tipo}`, cookie, body);
  const pdf = async (url: string, cookie = doctor) => {
    const res = await req('GET', url, cookie);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    return new Uint8Array(res.rawPayload);
  };
  const flat = async (bytes: Uint8Array) => (await pdfText(bytes)).replace(/\s+/g, ' ');
  const itDate = (iso: string) => iso.split('-').reverse().join('/');
  const lastLog = async (action: string) =>
    (
      await t.db
        .select()
        .from(accessLog)
        .where(and(eq(accessLog.action, action as never), eq(accessLog.studioId, s.studioId)))
        .orderBy(desc(accessLog.at))
        .limit(1)
    )[0];

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    substitute = await login(s, 'sostituto');
    colleague = await login(s, 'collega');
    admin = await login(s, 'amministratore');
    today = studioDate(s.clock.now());
    pid = s.patients.titolare[0]!;
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  describe('I testi dello studio, a versioni', () => {
    it('tre informative, vuote per difetto: senza testo non si stampano', async () => {
      const { informative, puoScrivere } = await notices();
      expect(informative.map((n) => [n.tipo, n.attuale, n.stampabile])).toEqual([
        ['studio', null, false],
        ['fascicolo', null, false],
        ['aft', null, false],
      ]);
      expect(puoScrivere).toBe(true);
      const res = await req('GET', `/api/pazienti/${pid}/informative/studio/pdf`, doctor);
      expect(res.statusCode).toBe(404);
      expect(res.json<{ errore: string }>().errore).toContain(
        'Strumenti › Informative per i pazienti',
      );
    });

    it('le scrivono i titolari e l’amministratore; segreteria e sostituto no, e resta nel registro', async () => {
      expect((await notices(secretary)).puoScrivere).toBe(false);
      expect((await notices(substitute)).puoScrivere).toBe(false);
      expect((await notices(admin)).puoScrivere).toBe(true);
      for (const cookie of [secretary, substitute]) {
        const res = await write('studio', { titolo: 'X', testo: 'Y', versione: null }, cookie);
        expect(res.statusCode).toBe(403);
        expect(res.json<{ errore: string }>().errore).toContain('titolari');
      }
      const denied = await lastLog('amministrazione');
      expect(denied).toMatchObject({ outcome: 'negato' });
      expect(denied!.details).toMatchObject({ area: 'informative', permesso: 'studio.notices' });
      expect((await noticeOf('studio')).attuale).toBeNull();
    });

    it('ogni salvataggio è una versione; chi parte da una versione vecchia si ferma (409)', async () => {
      const first = await write('studio', {
        titolo: 'Informativa dello studio di prova',
        testo: 'Primo paragrafo di prova.\n\nSecondo paragrafo:\n- voce uno\n- voce due',
        versione: null,
      });
      expect(first.statusCode, first.body).toBe(200);
      const v1 = first.json<{ id: string; nuovaVersione: boolean }>();
      expect(v1.nuovaVersione).toBe(true);
      // Un altro aveva aperto la pagina prima: parte da nessuna versione.
      const stale = await write(
        'studio',
        { titolo: 'Altro titolo', testo: 'Altro testo', versione: null },
        admin,
      );
      expect(stale.statusCode).toBe(409);
      expect(stale.json<{ errore: string }>().errore).toContain('cambiata nel frattempo');
      // Lo stesso testo non fa una versione nuova.
      const same = await write('studio', {
        titolo: 'Informativa dello studio di prova',
        testo: 'Primo paragrafo di prova.\n\nSecondo paragrafo:\n- voce uno\n- voce due',
        versione: v1.id,
      });
      expect(same.json()).toEqual({ id: v1.id, nuovaVersione: false });
      const second = await write(
        'studio',
        {
          titolo: 'Informativa dello studio di prova',
          testo: 'Primo paragrafo di prova, rivisto.\n\nSecondo paragrafo:\n- voce uno\n- voce due',
          versione: v1.id,
        },
        admin,
      );
      expect(second.statusCode, second.body).toBe(200);
      const n = await noticeOf('studio');
      expect(n.stampabile).toBe(true);
      expect(n.attuale).toMatchObject({ testo: expect.stringContaining('rivisto') });
      expect(n.versioniPrecedenti.map((v) => v.id)).toEqual([v1.id]);
      const ok = await lastLog('amministrazione');
      expect(ok).toMatchObject({ outcome: 'riuscito' });
      expect(ok!.details).toMatchObject({
        area: 'informative',
        azione: 'modifica',
        tipo: 'studio',
      });
    });

    it('il titolo serve se c’è il testo; il tipo deve essere uno dei tre', async () => {
      const current = (await noticeOf('fascicolo')).attuale?.id ?? null;
      const noTitle = await write('fascicolo', { titolo: '', testo: 'Testo', versione: current });
      expect(noTitle.statusCode).toBe(400);
      expect(noTitle.json<{ errore: string }>().errore).toContain('Titolo: manca');
      const unknown = await write('ricetta', { titolo: 'T', testo: 'X', versione: null });
      expect(unknown.statusCode).toBe(400);
      // Il permesso viene prima: chi non può scrivere non sa se il tipo andava bene.
      const denied = await write('ricetta', { titolo: 'T', testo: 'X', versione: null }, secretary);
      expect(denied.statusCode).toBe(403);
    });

    it('le versioni non si cambiano e non si cancellano, nemmeno dal database', async () => {
      const [row] = await t.db.select().from(studioNotice).limit(1);
      await expect(
        withActor(t.db, s.users.titolare.id, (tx) =>
          tx.update(studioNotice).set({ text: 'cambiato' }).where(eq(studioNotice.id, row!.id)),
        ),
      ).rejects.toThrow();
      await expect(
        withActor(t.db, s.users.titolare.id, (tx) =>
          tx.delete(studioNotice).where(eq(studioNotice.id, row!.id)),
        ),
      ).rejects.toThrow();
    });
  });

  describe('La stampa dell’informativa per il paziente', () => {
    it('il testo dello studio con la versione, il paziente, la firma del paziente; niente firma del medico', async () => {
      const text = await flat(await pdf(`/api/pazienti/${pid}/informative/studio/pdf`));
      const [p] = await t.db.select().from(patient).where(eq(patient.id, pid));
      expect(text).toContain('Informativa dello studio di prova');
      expect(text).toContain(`Versione del ${itDate(today)}`);
      expect(text).toContain(`Paziente: ${p!.lastName} ${p!.firstName}`);
      expect(text).toContain(`codice fiscale ${p!.fiscalCode}`);
      expect(text).toContain('Primo paragrafo di prova, rivisto.');
      expect(text).toContain('- voce uno');
      expect(text).toContain('Firma del paziente');
      expect(text).not.toContain('Timbro e firma del medico');
      expect(await lastLog('stampa_informativa')).toMatchObject({
        outcome: 'consentito',
        patientId: pid,
      });
    });

    it('per un minorenne firma chi lo rappresenta, uno per uno (D316)', async () => {
      const minor = s.patients.titolare[1]!;
      const born = `${Number(today.slice(0, 4)) - 12}${today.slice(4)}`;
      await withActor(t.db, s.users.titolare.id, (tx) =>
        tx.update(patient).set({ birthDate: born }).where(eq(patient.id, minor)),
      );
      for (const [ruolo, nome] of [
        ['madre', 'Maria'],
        ['padre', 'Paolo'],
      ] as const) {
        const res = await req('POST', `/api/pazienti/${minor}/familiari`, doctor, {
          ruolo,
          cognome: 'Esempio',
          nome,
        });
        expect(res.statusCode, res.body).toBe(201);
      }
      const text = await flat(await pdf(`/api/pazienti/${minor}/informative/studio/pdf`));
      expect(text).toContain('Firma di Maria Esempio (madre)');
      expect(text).toContain('Firma di Paolo Esempio (padre)');
      expect(text).not.toContain('Firma del paziente');
    });

    it('la stampa anche la segreteria, con l’intestazione del titolare; collega e amministratore no', async () => {
      const layout = await req('PUT', '/api/profilo/impaginazione', doctor, {
        carattere: 'sans',
        dimensione: 11,
        intestazione: ['Dott.ssa Titolare di Prova', 'Via delle Prove 1'],
        allineamento: 'left',
        margini: 20,
        luogo: 'Paese di Prova',
        timbro: '',
      });
      expect(layout.statusCode, layout.body).toBe(200);
      const text = await flat(await pdf(`/api/pazienti/${pid}/informative/studio/pdf`, secretary));
      expect(text).toContain('Dott.ssa Titolare di Prova');
      expect(text).toContain(`Luogo e data: Paese di Prova, ${itDate(today)}`);
      for (const cookie of [colleague, admin]) {
        const res = await req('GET', `/api/pazienti/${pid}/informative/studio/pdf`, cookie);
        expect(res.statusCode).toBe(403);
      }
      expect(await lastLog('stampa_informativa')).toMatchObject({ outcome: 'negato' });
    });

    it('la pagina Privacy dice quali informative si stampano', async () => {
      const res = await req('GET', `/api/pazienti/${pid}/privacy`, secretary);
      expect(res.statusCode, res.body).toBe(200);
      expect(
        res.json<{ informative: { tipo: string; titolo: string | null; del: string | null }[] }>()
          .informative,
      ).toEqual([
        {
          tipo: 'studio',
          nome: 'Informativa dello studio',
          titolo: 'Informativa dello studio di prova',
          del: today,
        },
        {
          tipo: 'fascicolo',
          nome: 'Informativa sul Fascicolo sanitario elettronico',
          titolo: null,
          del: null,
        },
        {
          tipo: 'aft',
          nome: 'Informativa sulla condivisione con i medici dell’AFT',
          titolo: null,
          del: null,
        },
      ]);
    });
  });

  describe('Il modulo del consenso', () => {
    const consentOf = async (body: object) => {
      const res = await req('POST', `/api/pazienti/${pid}/consensi`, secretary, body);
      expect(res.statusCode, res.body).toBe(201);
      return res.json<{ id: string }>().id;
    };

    it('i dati del consenso in righe, la fonte, l’informativa in vigore quando è stato registrato', async () => {
      const fse = await write('fascicolo', {
        titolo: 'Informativa sul Fascicolo di prova',
        testo: 'Testo di prova sul Fascicolo.',
        versione: null,
      });
      expect(fse.statusCode, fse.body).toBe(200);
      const id = await consentOf({ tipo: 'fse_cura', stato: 'dato', data: today });
      // L'informativa cambia dopo: il modulo dice quella di quando il consenso è stato registrato.
      s.clock.advance(60_000);
      const later = await write('fascicolo', {
        titolo: 'Informativa sul Fascicolo, versione nuova',
        testo: 'Altro testo di prova.',
        versione: fse.json<{ id: string }>().id,
      });
      expect(later.statusCode, later.body).toBe(200);
      const text = await flat(await pdf(`/api/pazienti/${pid}/consensi/${id}/modulo`, secretary));
      expect(text).toContain('Modulo del consenso');
      expect(text).toContain('DM 7 settembre 2023, art. 8, c. 1');
      expect(text).toContain('Consenso: Fascicolo: consultazione per finalità di cura');
      expect(text).toContain(`Scelta: dato il ${itDate(today)}`);
      expect(text).toContain('Espresso da: il paziente');
      expect(text).toContain(
        `Informativa: Informativa sul Fascicolo di prova, versione del ${itDate(today)}`,
      );
      expect(text).not.toContain('versione nuova');
      expect(text).toContain('Firma del paziente');
      expect(text).toContain('Timbro e firma del medico');
      expect(text).toContain('Dott.ssa Titolare di Prova');
      expect(await lastLog('stampa_modulo_consenso')).toMatchObject({
        outcome: 'consentito',
        patientId: pid,
      });
    });

    it('espresso da chi rappresenta il paziente: firma lui; la revoca con la sua data', async () => {
      const id = await consentOf({
        tipo: 'aft_condivisione',
        stato: 'dato',
        data: today,
        espressoDa: 'Laura Esempio (amministratore di sostegno)',
        note: 'Nota di prova',
      });
      const revoke = await req('POST', `/api/pazienti/${pid}/consensi/${id}/revoca`, doctor, {
        data: today,
      });
      expect(revoke.statusCode, revoke.body).toBe(200);
      const text = await flat(await pdf(`/api/pazienti/${pid}/consensi/${id}/modulo`));
      expect(text).toContain(`Scelta: dato il ${itDate(today)}, revocato il ${itDate(today)}`);
      expect(text).toContain('Espresso da: Laura Esempio (amministratore di sostegno)');
      expect(text).toContain('Note: Nota di prova');
      expect(text).toContain('Firma di Laura Esempio (amministratore di sostegno)');
      // Nessuna informativa sull'AFT scritta: la riga non c'è.
      expect(text).not.toContain('Informativa:');
    });

    it('«Altro consenso» con quello che si consente; il consenso di un altro paziente no (404)', async () => {
      const id = await consentOf({
        tipo: 'altro',
        descrizione: 'Invio di promemoria per email',
        stato: 'negato',
        data: today,
      });
      const text = await flat(await pdf(`/api/pazienti/${pid}/consensi/${id}/modulo`));
      expect(text).toContain('Consenso: Invio di promemoria per email');
      expect(text).toContain(`Scelta: negato il ${itDate(today)}`);
      expect(text).toContain('Informativa: Informativa dello studio di prova');
      const other = s.patients.titolare[2]!;
      const res = await req('GET', `/api/pazienti/${other}/consensi/${id}/modulo`, doctor);
      expect(res.statusCode).toBe(404);
    });

    it('la carta della postazione: A5 se è la preferenza dello studio', async () => {
      const set = await req('PUT', '/api/stampa/impostazioni', admin, {
        postazione: null,
        tipo: 'informativa_consenso',
        stampante: null,
        carta: 'A5',
        copie: null,
        variante: null,
      });
      expect(set.statusCode, set.body).toBe(200);
      const doc = await PDFDocument.load(await pdf(`/api/pazienti/${pid}/informative/studio/pdf`));
      const { width, height } = doc.getPages()[0]!.getSize();
      expect([Math.round(width), Math.round(height)]).toEqual([420, 595]);
    });
  });

  it('esportazione: tutte le versioni delle informative dello studio', async () => {
    const exp = await buildExport(t.db, s.archives.titolare, s.clock.now());
    const rows = exp.tabelle.studio_notice as { kind: string; title: string }[];
    expect(rows.map((r) => [r.kind, r.title])).toEqual([
      ['studio', 'Informativa dello studio di prova'],
      ['studio', 'Informativa dello studio di prova'],
      ['fascicolo', 'Informativa sul Fascicolo di prova'],
      ['fascicolo', 'Informativa sul Fascicolo, versione nuova'],
    ]);
    const count = await t.db.execute<{ n: number }>(
      sql`select count(*)::int as n from studio_notice where studio_id = ${s.studioId}`,
    );
    expect(count.rows[0]!.n).toBe(4);
  });
});
