import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  archive,
  clinicalEntry,
  patientNote,
  prescription,
  prescriptionLine,
  therapy,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Linked {
  id: string;
  descrizione: string;
  codice: string | null;
  classificazione: string | null;
}

interface Item {
  id: string;
  data: string;
  tipo: string;
  titolo: string;
  testo: string | null;
  problemi: Linked[];
}

interface Timeline {
  cronologia: Item[];
  filtri: {
    problemi: (Linked & { stato: string })[];
    diagnosi: { chiave: string; codice: string; classificazione: string; descrizione: string }[];
  };
}

interface Note {
  nota: { id: string; testo: string; autore: string; il: string } | null;
  versioniPrecedenti: { id: string; testo: string }[];
  puoScrivere: boolean;
}

/**
 * Cronologia per problema, diagnosi e periodo; nota del paziente (D315). Requisiti lombardi F3.2
 * (ordinare e filtrare gli episodi per data, tipo, diagnosi, problema) e F6.1.1 (note in un campo
 * unico, formattabile e aggiornabile).
 */
describe('Cronologia per problema e diagnosi, nota del paziente (D315)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let colleague: string;
  const req = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT',
    url: string,
    cookie: string,
    payload?: object,
  ) => s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const entry = async (body: object, cookie = doctor) => {
    const res = await req('POST', `/api/pazienti/${s.richPatient}/voci`, cookie, body);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const patch = (id: string, body: object, cookie = doctor) =>
    req('PATCH', `/api/pazienti/${s.richPatient}/voci/${id}`, cookie, body);
  const timeline = async (query = '', cookie = doctor) => {
    const res = await req('GET', `/api/pazienti/${s.richPatient}/cronologia${query}`, cookie);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Timeline>();
  };
  const ids = (v: Timeline) => v.cronologia.map((x) => x.id);

  // I problemi del paziente: quello dello scenario (000.0, con la terapia che lo ha come
  // indicazione), due nuovi con lo stesso codice e uno riservato.
  let scenarioProblem: string;
  let asthma: string;
  let asthmaAgain: string;
  let reservedProblem: string;
  let visit: string;
  let labs: string[];

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    colleague = await login(s, 'collega');
    const [found] = await t.db
      .select({ id: clinicalEntry.id })
      .from(clinicalEntry)
      .where(and(eq(clinicalEntry.patientId, s.richPatient), eq(clinicalEntry.kind, 'problem')));
    scenarioProblem = found!.id;
    const problem = (descrizione: string, data: string, extra: object = {}) =>
      entry({
        tipo: 'problema',
        data,
        descrizione,
        codice: '493.90',
        stato: 'attivo',
        ...extra,
      });
    asthma = await problem('Asma bronchiale', '2025-03-01', {
      stato: 'risolto',
      risoltoIl: '2025-06-01',
    });
    asthmaAgain = await problem('Asma, di nuovo', '2026-09-01');
    reservedProblem = await entry({
      tipo: 'problema',
      data: '2026-01-10',
      descrizione: 'Problema riservato di prova',
      codice: '300.00',
      stato: 'attivo',
      riservata: true,
    });
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  describe('Problemi collegati alle voci', () => {
    it('una visita, i parametri e un referto si collegano ai problemi del paziente', async () => {
      visit = await entry({
        tipo: 'diario',
        data: '2026-09-15',
        contatto: 'studio',
        testo: 'Dispnea da sforzo, ==ricontrollare== fra un mese.',
        problemi: [asthmaAgain, reservedProblem, asthmaAgain],
      });
      const measures = await req('POST', `/api/pazienti/${s.richPatient}/parametri`, doctor, {
        data: '2026-09-15',
        problemi: [asthmaAgain],
        misure: [{ parametro: 'saturazione', valore: '95' }],
      });
      expect(measures.statusCode, measures.body).toBe(201);
      const lab = await req('POST', `/api/pazienti/${s.richPatient}/esami`, doctor, {
        data: '2026-09-20',
        problemi: [scenarioProblem],
        risultati: [{ esame: 'Esame di prova', valore: '7' }],
      });
      expect(lab.statusCode, lab.body).toBe(201);
      labs = lab.json<{ ids: string[] }>().ids;
      const [row] = await t.db
        .select({ linked: clinicalEntry.linkedProblemIds })
        .from(clinicalEntry)
        .where(eq(clinicalEntry.id, visit));
      // Senza doppioni, nell'ordine scelto.
      expect(row!.linked).toEqual([asthmaAgain, reservedProblem]);
      const list = await req('GET', `/api/pazienti/${s.richPatient}/voci?tipo=diario`, doctor);
      const v = list.json<{ voci: { id: string; problemi: Linked[] }[] }>().voci;
      expect(v.find((x) => x.id === visit)!.problemi.map((p) => p.descrizione)).toEqual([
        'Asma, di nuovo',
        'Problema riservato di prova',
      ]);
    });

    it('si scelgono solo problemi del paziente, non annullati; un problema non si collega', async () => {
      const bad = async (body: object, message: RegExp) => {
        const res = await req('POST', `/api/pazienti/${s.richPatient}/voci`, doctor, {
          tipo: 'diario',
          data: '2026-09-15',
          contatto: 'studio',
          testo: 'Voce di prova',
          ...body,
        });
        expect(res.statusCode, res.body).toBe(400);
        expect(res.body).toMatch(message);
      };
      // Un problema di un altro paziente, una voce che non è un problema, un identificativo a caso.
      const [other] = await withActor(t.db, s.users.titolare.id, (tx) =>
        tx
          .insert(clinicalEntry)
          .values({
            patientId: s.patients.titolare[1]!,
            kind: 'problem',
            occurredOn: '2026-01-01',
            authorUserId: s.users.titolare.id,
          })
          .returning({ id: clinicalEntry.id }),
      );
      await bad({ problemi: [other!.id] }, /fra i problemi del paziente/);
      await bad({ problemi: [visit] }, /fra i problemi del paziente/);
      await bad({ problemi: ['00000000-0000-4000-8000-000000000000'] }, /fra i problemi/);
      const annulled = await entry({
        tipo: 'problema',
        data: '2026-02-01',
        descrizione: 'Problema scritto per errore',
        stato: 'attivo',
      });
      expect(
        (
          await req('POST', `/api/pazienti/${s.richPatient}/voci/${annulled}/annulla`, doctor, {
            motivo: 'Scritto per errore',
          })
        ).statusCode,
      ).toBe(200);
      await bad({ problemi: [annulled] }, /non annullati/);
      const problemWithLinks = await req('POST', `/api/pazienti/${s.richPatient}/voci`, doctor, {
        tipo: 'problema',
        data: '2026-02-01',
        descrizione: 'Problema con un collegamento',
        stato: 'attivo',
        problemi: [asthma],
      });
      expect(problemWithLinks.statusCode).toBe(400);
      expect(problemWithLinks.body).toMatch(/un problema non si collega/);
      expect((await patch(asthma, { problemi: [asthmaAgain] })).statusCode).toBe(400);
    });

    it('dalla scheda della voce i problemi si cambiano tutti insieme, e si tolgono', async () => {
      expect((await patch(visit, { problemi: [asthma, asthmaAgain] })).statusCode).toBe(200);
      const [row] = await t.db
        .select({ linked: clinicalEntry.linkedProblemIds })
        .from(clinicalEntry)
        .where(eq(clinicalEntry.id, visit));
      expect(row!.linked).toEqual([asthma, asthmaAgain]);
      // La segreteria non scrive le voci.
      expect((await patch(visit, { problemi: [] }, secretary)).statusCode).toBe(403);
      // Il cambio è nello storico delle modifiche, con chi l'ha fatto.
      const history = await t.db.execute<{ n: number }>(
        sql`select count(*)::int as n from change_history where table_name = 'clinical_entry' and row_id = ${visit} and operation = 'UPDATE'`,
      );
      expect(history.rows[0]!.n).toBe(1);
      expect((await patch(visit, { problemi: [visit] })).statusCode).toBe(400);
      expect((await patch(visit, { problemi: [asthmaAgain, reservedProblem] })).statusCode).toBe(
        200,
      );
    });
  });

  describe('Filtri della cronologia', () => {
    let sent: string;

    beforeAll(async () => {
      // Una ricetta inviata con il farmaco della terapia che ha il problema dello scenario come
      // indicazione: la ricetta riguarda quel problema.
      const [ther] = await t.db
        .select({ id: therapy.id })
        .from(therapy)
        .where(and(eq(therapy.patientId, s.richPatient), eq(therapy.reserved, false)));
      const [rx] = await withActor(t.db, s.users.titolare.id, async (tx) => {
        const rows = await tx
          .insert(prescription)
          .values({
            patientId: s.richPatient,
            archiveId: s.archives.titolare,
            kind: 'pharma_ssn',
            status: 'sent',
            preparedBy: s.users.titolare.id,
            signedBy: s.users.titolare.id,
            sentAt: new Date('2026-09-25T09:00:00Z'),
          })
          .returning({ id: prescription.id });
        await tx.insert(prescriptionLine).values({
          prescriptionId: rows[0]!.id,
          position: 1,
          therapyId: ther!.id,
          drugName: 'Farmaco di prova 5 mg',
          quantity: 1,
        });
        return rows;
      });
      sent = rx!.id;
    });

    it('ogni voce dice i suoi problemi: le ricette dalle indicazioni delle terapie', async () => {
      const v = await timeline();
      const item = (id: string) => v.cronologia.find((x) => x.id === id)!;
      expect(item(visit).problemi.map((p) => p.id)).toEqual([asthmaAgain, reservedProblem]);
      expect(item(sent).problemi.map((p) => p.id)).toEqual([scenarioProblem]);
      // Il problema riguarda sé stesso.
      expect(item(asthma).problemi.map((p) => p.id)).toEqual([asthma]);
    });

    it('per problema: il problema, le voci collegate e le ricette', async () => {
      expect(ids(await timeline(`?problema=${scenarioProblem}`)).sort()).toEqual(
        [scenarioProblem, sent, ...labs].sort(),
      );
      const forAsthma = ids(await timeline(`?problema=${asthmaAgain}`));
      expect(forAsthma).toContain(visit);
      expect(forAsthma).toContain(asthmaAgain);
      expect(forAsthma).not.toContain(asthma);
      // Con il tipo: solo le visite.
      expect(ids(await timeline(`?problema=${asthmaAgain}&tipo=ricette`))).toEqual([]);
    });

    it('per diagnosi: tutti i problemi con quel codice e le loro voci', async () => {
      const v = await timeline();
      expect(v.filtri.diagnosi.map((d) => d.chiave)).toEqual([
        'ICD-9-CM 000.0',
        'ICD-9-CM 300.00',
        'ICD-9-CM 493.90',
      ]);
      // La descrizione è quella del problema più recente con il codice.
      expect(v.filtri.diagnosi.find((d) => d.codice === '493.90')!.descrizione).toBe(
        'Asma, di nuovo',
      );
      const byCode = ids(await timeline('?diagnosi=ICD-9-CM%20493.90'));
      expect(byCode).toEqual(expect.arrayContaining([asthma, asthmaAgain, visit]));
      expect(byCode).not.toContain(sent);
    });

    it('per periodo, giorni compresi; «dal» dopo «al» è un errore', async () => {
      const v = await timeline('?dal=2026-09-15&al=2026-09-20');
      expect(v.cronologia.every((x) => x.data >= '2026-09-15' && x.data <= '2026-09-20')).toBe(
        true,
      );
      expect(ids(v)).toEqual(expect.arrayContaining([visit, ...labs]));
      expect(ids(v)).not.toContain(sent);
      const bad = await req(
        'GET',
        `/api/pazienti/${s.richPatient}/cronologia?dal=2026-10-01&al=2026-09-01`,
        doctor,
      );
      expect(bad.statusCode).toBe(400);
      expect(bad.body).toMatch(/«dal» viene dopo «al»/);
    });

    it('le scelte dei filtri: i problemi in corso prima; i riservati e gli annullati no', async () => {
      const v = await timeline();
      const names = v.filtri.problemi.map((p) => p.descrizione);
      expect(names).toContain('Problema riservato di prova');
      expect(names).not.toContain('Problema scritto per errore');
      // L'asma risolta viene dopo i problemi in corso.
      expect(names.indexOf('Asma bronchiale')).toBeGreaterThan(names.indexOf('Asma, di nuovo'));
      expect(names.indexOf('Asma bronchiale')).toBe(names.length - 1);
    });

    it('chi non legge le riservate non vede il problema riservato, né fra i filtri né sulle voci', async () => {
      await t.db
        .update(archive)
        .set({ secretaryCanReadDiary: true })
        .where(eq(archive.id, s.archives.titolare));
      try {
        const v = await timeline('', secretary);
        expect(v.filtri.problemi.map((p) => p.id)).not.toContain(reservedProblem);
        expect(v.filtri.diagnosi.map((d) => d.codice)).not.toContain('300.00');
        expect(v.cronologia.find((x) => x.id === visit)!.problemi.map((p) => p.id)).toEqual([
          asthmaAgain,
        ]);
        expect(ids(await timeline(`?problema=${reservedProblem}`, secretary))).toEqual([]);
      } finally {
        await t.db
          .update(archive)
          .set({ secretaryCanReadDiary: false })
          .where(eq(archive.id, s.archives.titolare));
      }
    });
  });

  describe('Nota del paziente', () => {
    const url = () => `/api/pazienti/${s.richPatient}/nota`;
    const read = async (cookie = doctor) => {
      const res = await req('GET', url(), cookie);
      expect(res.statusCode, res.body).toBe(200);
      return res.json<Note>();
    };
    const save = (testo: string, versione: string | null, cookie = doctor) =>
      req('PUT', url(), cookie, { testo, versione });

    it('all’inizio non c’è; il medico la scrive, con l’evidenza', async () => {
      expect(await read()).toEqual({ nota: null, versioniPrecedenti: [], puoScrivere: true });
      const res = await save(
        '**Preferisce** essere chiamato ==dopo le 18==.\r\n- Vive da solo  ',
        null,
      );
      expect(res.statusCode, res.body).toBe(200);
      const v = await read();
      // Le righe con la fine di Windows diventano normali; gli spazi in fondo si tolgono.
      expect(v.nota).toMatchObject({
        id: res.json<{ id: string }>().id,
        testo: '**Preferisce** essere chiamato ==dopo le 18==.\n- Vive da solo',
        autore: expect.any(String),
      });
    });

    it('ogni salvataggio è una versione; lo stesso testo no; le versioni di prima restano', async () => {
      const first = (await read()).nota!;
      const same = await save(first.testo, first.id);
      expect(same.json<{ id: string }>().id).toBe(first.id);
      const second = await save('Preferisce essere chiamato al mattino.', first.id);
      expect(second.statusCode).toBe(200);
      const v = await read();
      expect(v.nota!.testo).toBe('Preferisce essere chiamato al mattino.');
      expect(v.versioniPrecedenti.map((x) => x.id)).toEqual([first.id]);
    });

    it('se un altro l’ha cambiata nel frattempo il salvataggio si ferma', async () => {
      const v = await read();
      const stale = v.versioniPrecedenti[0]!.id;
      const res = await save('Testo scritto su una versione vecchia', stale);
      expect(res.statusCode).toBe(409);
      expect(res.body).toMatch(/è stata cambiata da .* mentre la scrivevi/);
      // Senza versione, come se la nota non ci fosse: anche questo si ferma.
      expect((await save('Testo nuovo', null)).statusCode).toBe(409);
      expect((await read()).nota!.id).toBe(v.nota!.id);
    });

    it('un testo vuoto toglie la nota; le versioni restano', async () => {
      const v = await read();
      expect((await save('', v.nota!.id)).statusCode).toBe(200);
      const after = await read();
      expect(after.nota!.testo).toBe('');
      expect(after.versioniPrecedenti).toHaveLength(2);
    });

    it('la segreteria non la scrive, e la legge solo se legge il diario; il collega no', async () => {
      expect((await req('GET', url(), secretary)).statusCode).toBe(403);
      await t.db
        .update(archive)
        .set({ secretaryCanReadDiary: true })
        .where(eq(archive.id, s.archives.titolare));
      try {
        const v = await read(secretary);
        expect(v.puoScrivere).toBe(false);
        expect((await save('Dalla segreteria', v.nota!.id, secretary)).statusCode).toBe(403);
      } finally {
        await t.db
          .update(archive)
          .set({ secretaryCanReadDiary: false })
          .where(eq(archive.id, s.archives.titolare));
      }
      expect((await req('GET', url(), colleague)).statusCode).toBe(403);
    });

    it('l’ultima versione è l’ultima scritta, anche se più versioni hanno la stessa ora', async () => {
      // Dieci versioni nella stessa transazione, come nella dimostrazione: la stessa ora per tutte.
      const other = s.patients.titolare[2]!;
      const texts = Array.from({ length: 10 }, (_, i) => `Versione ${i + 1}`);
      await withActor(t.db, s.users.titolare.id, async (tx) => {
        for (const text of texts)
          await tx
            .insert(patientNote)
            .values({ patientId: other, text, authorUserId: s.users.titolare.id });
      });
      const res = await req('GET', `/api/pazienti/${other}/nota`, doctor);
      expect(res.statusCode, res.body).toBe(200);
      const v = res.json<Note>();
      expect(v.nota!.testo).toBe('Versione 10');
      expect(v.versioniPrecedenti.map((x) => x.testo)).toEqual(texts.slice(0, 9).reverse());
    });

    it('le versioni non si cambiano e non si cancellano, nemmeno dal database', async () => {
      // L'errore del database è nella causa dell'errore di Drizzle.
      const rejectsWith = async (promise: Promise<unknown>, pattern: RegExp) => {
        const err = await promise.then(
          () => null,
          (e: { message: string; cause?: { message: string } }) => e,
        );
        expect(err, `doveva fallire con ${pattern}`).not.toBeNull();
        expect(err!.cause?.message ?? err!.message).toMatch(pattern);
      };
      await rejectsWith(
        t.db
          .update(patientNote)
          .set({ text: 'cambiata' })
          .where(eq(patientNote.patientId, s.richPatient)),
        /Le versioni della nota non si cambiano/,
      );
      await rejectsWith(
        t.db.delete(patientNote).where(eq(patientNote.patientId, s.richPatient)),
        /non si cancellano/,
      );
    });

    it('ogni lettura e ogni salvataggio sono nel registro degli accessi', async () => {
      const rows = await t.db.execute<{ action: string }>(
        sql`select action from access_log where patient_id = ${s.richPatient} and action in ('lettura_nota', 'modifica_nota') and outcome = 'consentito'`,
      );
      const actions = rows.rows.map((r) => r.action);
      expect(actions).toContain('lettura_nota');
      expect(actions).toContain('modifica_nota');
    });
  });
});
