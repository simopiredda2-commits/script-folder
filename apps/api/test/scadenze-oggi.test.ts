import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { archive, exemption, supplyPrescription } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { studioDayFrom } from './helpers/dates';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Reminder {
  voceId: string;
  pazienteId: string;
  data: string;
  tipo: string | null;
  etichetta: string;
  titolo: string;
  testo: string | null;
  note: string | null;
  puoSegnare: boolean;
}

interface Today {
  data: string;
  scadenzario: Reminder[] | null;
  code: {
    presidiInScadenza:
      { id: string; prodotto: string; al: string; finito: boolean; pazienteId: string }[] | null;
    giorniPreavvisoPresidi: number | null;
    esenzioniInScadenza:
      { id: string; codice: string; scadenza: string; pazienteId: string }[] | null;
    giorniPreavvisoEsenzioni: number | null;
  };
}

/**
 * Oggi (D314): lo scadenzario del medico con le date «Promemoria il» delle voci (F6.4.5, fermata
 * dell'1/12/2026), i presidi in scadenza (F6.5.2) e le esenzioni in scadenza (requisiti, «Code di
 * lavoro»), con i giorni di preavviso dello studio. Il programma non propone controlli (D294).
 */
describe('Oggi: scadenzario, presidi ed esenzioni in scadenza (D314)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let colleague: string;
  let admin: string;
  const day = (offset: number) => studioDayFrom(s.clock.now(), offset);
  const req = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT',
    url: string,
    cookie: string,
    payload?: object,
  ) => s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const today = async (cookie: string) => {
    const res = await req('GET', '/api/oggi', cookie);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Today>();
  };
  const entry = async (body: object, patient = s.richPatient, cookie = doctor) => {
    const res = await req('POST', `/api/pazienti/${patient}/voci`, cookie, body);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const patch = (id: string, body: object, cookie = doctor, patient = s.richPatient) =>
    req('PATCH', `/api/pazienti/${patient}/voci/${id}`, cookie, body);
  const mine = (list: Reminder[] | null, ids: string[]) =>
    (list ?? []).filter((r) => ids.includes(r.voceId)).map((r) => r.voceId);

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    colleague = await login(s, 'collega');
    admin = await login(s, 'amministratore');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  describe('scadenzario', () => {
    let due: string;
    let late: string;
    let future: string;
    let reserved: string;
    let annulled: string;
    let others: string;

    beforeAll(async () => {
      due = await entry({
        tipo: 'problema',
        data: day(-20),
        descrizione: 'Ipertensione di prova',
        codice: '401.9',
        dal: day(-20),
        note: 'Ricontrollare la pressione',
        promemoria: day(0),
      });
      late = await entry({
        tipo: 'misura',
        data: day(-30),
        parametro: 'peso',
        valore: '80',
        promemoria: day(-3),
      });
      future = await entry({
        tipo: 'diario',
        data: day(-1),
        contatto: 'studio',
        testo: 'Visita di prova.',
        promemoria: day(5),
      });
      reserved = await entry({
        tipo: 'diario',
        data: day(-2),
        contatto: 'telefono',
        testo: 'Nota riservata di prova.',
        riservata: true,
        promemoria: day(-1),
      });
      annulled = await entry({
        tipo: 'misura',
        data: day(-4),
        parametro: 'peso',
        valore: '81',
        promemoria: day(-1),
      });
      const res = await req(
        'POST',
        `/api/pazienti/${s.richPatient}/voci/${annulled}/annulla`,
        doctor,
        {
          motivo: 'Registrata due volte',
        },
      );
      expect(res.statusCode, res.body).toBe(200);
      // Una voce di un paziente dell'altro archivio, scritta dal suo titolare.
      others = await entry(
        {
          tipo: 'misura',
          data: day(-2),
          parametro: 'peso',
          valore: '70',
          promemoria: day(0),
        },
        s.patients.collega[0]!,
        colleague,
      );
    });

    it('dal giorno della data, dal più vecchio; né il futuro né le voci annullate', async () => {
      const ids = [due, late, future, reserved, annulled, others];
      const v = await today(doctor);
      expect(mine(v.scadenzario, ids)).toEqual([late, reserved, due]);
      const row = v.scadenzario!.find((r) => r.voceId === due)!;
      expect(row).toMatchObject({
        pazienteId: s.richPatient,
        data: day(0),
        tipo: 'problema',
        etichetta: 'Problema',
        titolo: 'Ipertensione di prova',
        note: 'Ricontrollare la pressione',
        puoSegnare: true,
      });
      expect(v.scadenzario!.find((r) => r.voceId === late)).toMatchObject({
        etichetta: 'Parametro',
        tipo: 'misura',
      });
    });

    it('ognuno vede gli archivi che legge: il collega il suo, la segreteria solo se può leggere le voci', async () => {
      const ids = [due, late, future, reserved, annulled, others];
      expect(mine((await today(colleague)).scadenzario, ids)).toEqual([others]);
      // La segreteria non legge il diario per difetto: niente scadenzario, non uno vuoto.
      expect((await today(secretary)).scadenzario).toBeNull();
      await t.db
        .update(archive)
        .set({ secretaryCanReadDiary: true })
        .where(eq(archive.id, s.archives.titolare));
      try {
        const v = await today(secretary);
        // Le riservate no, e «Fatto» lo segna chi scrive le voci.
        expect(mine(v.scadenzario, ids)).toEqual([late, due]);
        expect(v.scadenzario!.every((r) => !r.puoSegnare)).toBe(true);
        expect((await patch(due, { promemoriaFatto: true }, secretary)).statusCode).toBe(403);
      } finally {
        await t.db
          .update(archive)
          .set({ secretaryCanReadDiary: false })
          .where(eq(archive.id, s.archives.titolare));
      }
    });

    it('«Fatto» lo toglie da Oggi e resta sulla voce; di nuovo da fare, o una data nuova, lo riaprono', async () => {
      const res = await patch(due, { promemoriaFatto: true });
      expect(res.statusCode, res.body).toBe(200);
      expect(mine((await today(doctor)).scadenzario, [due])).toEqual([]);
      const list = await req('GET', `/api/pazienti/${s.richPatient}/voci?tipo=problema`, doctor);
      const view = list.json<{
        voci: { id: string; promemoria: string; promemoriaFattoIl: string }[];
      }>();
      expect(view.voci.find((v) => v.id === due)).toMatchObject({
        promemoria: day(0),
        promemoriaFattoIl: day(0),
      });
      // Due volte no.
      const twice = await patch(due, { promemoriaFatto: true });
      expect(twice.statusCode).toBe(409);
      expect(twice.json().errore).toMatch(/già segnato come fatto/);
      // Di nuovo da fare.
      expect((await patch(due, { promemoriaFatto: false })).statusCode).toBe(200);
      expect(mine((await today(doctor)).scadenzario, [due])).toEqual([due]);
      // Fatto, poi una data nuova: il «fatto» valeva per la data di prima.
      expect((await patch(due, { promemoriaFatto: true })).statusCode).toBe(200);
      expect((await patch(due, { promemoria: day(-1) })).statusCode).toBe(200);
      const back = (await today(doctor)).scadenzario!.find((r) => r.voceId === due);
      expect(back?.data).toBe(day(-1));
      // Chi l'ha segnato resta nello storico delle modifiche.
      const history = await t.db.execute<{ by: string | null }>(
        sql`select new_row ->> 'reminder_done_by' as by from change_history
            where table_name = 'clinical_entry' and row_id = ${due}
              and new_row ->> 'reminder_done_at' is not null`,
      );
      expect(history.rows.map((r) => r.by)).toContain(s.users.titolare.id);
    });

    it('controlli: una data e «fatto» insieme, una voce senza promemoria, una data prima della voce', async () => {
      const both = await patch(due, { promemoria: day(2), promemoriaFatto: true });
      expect(both.statusCode).toBe(400);
      expect(JSON.stringify(both.json())).toMatch(/o una data nuova o «fatto»/);
      const plain = await entry({ tipo: 'misura', data: day(0), parametro: 'peso', valore: '79' });
      const none = await patch(plain, { promemoriaFatto: true });
      expect(none.statusCode).toBe(409);
      expect(none.json().errore).toMatch(/non ha un promemoria/);
      const before = await patch(plain, { promemoria: day(-5) });
      expect(before.statusCode).toBe(400);
      // Togliere il promemoria lo toglie anche da Oggi.
      expect((await patch(late, { promemoria: null })).statusCode).toBe(200);
      expect(mine((await today(doctor)).scadenzario, [late])).toEqual([]);
    });

    it('un testo lungo si accorcia sull’ultima parola intera', async () => {
      const long = await entry({
        tipo: 'diario',
        data: day(0),
        contatto: 'studio',
        testo: `${'Parola '.repeat(40)}fine.`,
        promemoria: day(0),
      });
      const row = (await today(doctor)).scadenzario!.find((r) => r.voceId === long)!;
      expect(row).toMatchObject({ etichetta: 'Visita', titolo: 'Nota di visita' });
      expect(row.testo!.length).toBeLessThanOrEqual(141);
      expect(row.testo).toMatch(/Parola…$/);
    });
  });

  describe('presidi ed esenzioni in scadenza', () => {
    const ids: Record<string, string> = {};

    beforeAll(async () => {
      const supply = (product: string, endOn: string, extra: object = {}) => ({
        patientId: s.richPatient,
        category: 'diabetici' as const,
        product,
        monthlyQuantity: 50,
        unit: 'strisce',
        months: 3,
        startOn: day(-90),
        endOn,
        createdBy: s.users.titolare.id,
        ...extra,
      });
      const rows = await withActor(t.db, s.users.titolare.id, (tx) =>
        tx
          .insert(supplyPrescription)
          .values([
            supply('Strisce finite', day(-1)),
            supply('Strisce fra dieci giorni', day(10)),
            supply('Strisce fra sessanta giorni', day(60)),
            supply('Strisce rinnovate', day(-5), { status: 'ended' }),
            supply('Strisce annullate', day(-5), {
              status: 'annulled',
              annulledAt: new Date(),
              annulledBy: s.users.titolare.id,
              annulReason: 'Prova',
            }),
            supply('Strisce riservate', day(-2), { reserved: true }),
          ])
          .returning({ id: supplyPrescription.id, product: supplyPrescription.product }),
      );
      for (const r of rows) ids[r.product] = r.id;
      const exemptions = await withActor(t.db, s.users.titolare.id, (tx) =>
        tx
          .insert(exemption)
          .values([
            {
              patientId: s.richPatient,
              code: '013',
              validFrom: day(-300),
              validTo: day(5),
              source: 'manual' as const,
            },
            // Rinnovata: lo stesso codice dura di più.
            {
              patientId: s.richPatient,
              code: '048',
              validFrom: day(-300),
              validTo: day(7),
              source: 'manual' as const,
            },
            {
              patientId: s.richPatient,
              code: '048',
              validFrom: day(8),
              validTo: day(400),
              source: 'manual' as const,
            },
            {
              patientId: s.richPatient,
              code: '031',
              validFrom: day(-300),
              validTo: day(60),
              source: 'manual' as const,
            },
            {
              patientId: s.richPatient,
              code: '021',
              validFrom: day(-300),
              validTo: day(-1),
              source: 'manual' as const,
            },
            {
              patientId: s.richPatient,
              code: '056',
              validFrom: day(-300),
              validTo: day(3),
              source: 'manual' as const,
              annulledAt: new Date(),
              annulledBy: s.users.titolare.id,
              annulReason: 'Prova',
            },
          ])
          .returning({ id: exemption.id, code: exemption.code, to: exemption.validTo }),
      );
      for (const e of exemptions) ids[`${e.code}-${e.to}`] = e.id;
    });

    const supplies = (v: Today) =>
      (v.code.presidiInScadenza ?? [])
        .filter((p) => Object.values(ids).includes(p.id))
        .map((p) => `${p.prodotto}${p.finito ? ' (finito)' : ''}`);
    const exemptionCodes = (v: Today) =>
      (v.code.esenzioniInScadenza ?? [])
        .filter((e) => e.pazienteId === s.richPatient)
        .map((e) => `${e.codice} ${e.scadenza}`);
    const settings = (body: object, cookie = admin) => req('PUT', '/api/studio', cookie, body);

    it('senza giorni di preavviso: solo i presidi già finiti, e nessuna esenzione', async () => {
      const v = await today(doctor);
      expect(v.code.giorniPreavvisoPresidi).toBeNull();
      expect(supplies(v)).toEqual(['Strisce riservate (finito)', 'Strisce finite (finito)']);
      expect(v.code.esenzioniInScadenza).toEqual([]);
    });

    it('lo studio sceglie i giorni: i limiti, chi li cambia, che cosa resta da completare', async () => {
      const bad = await settings({ scadenze: { giorniPresidi: 0, giorniEsenzioni: 400 } });
      expect(bad.statusCode).toBe(400);
      expect(bad.json().dettagli.problemi).toEqual([
        'Giorni di preavviso dei presidi: un numero intero da 1 a 365 giorni',
        'Giorni di preavviso delle esenzioni: un numero intero da 1 a 365 giorni',
      ]);
      expect(
        (await settings({ scadenze: { giorniPresidi: 30, giorniEsenzioni: 30 } }, doctor))
          .statusCode,
      ).toBe(403);
      const half = await settings({ scadenze: { giorniPresidi: 30, giorniEsenzioni: null } });
      expect(half.statusCode, half.body).toBe(200);
      expect(half.json().scadenze).toEqual({
        giorniPresidi: 30,
        giorniEsenzioni: null,
        daCompletare: [
          'Giorni di preavviso delle esenzioni: in Oggi le esenzioni in scadenza non si vedono',
        ],
      });
      const ok = await settings({ scadenze: { giorniPresidi: 30, giorniEsenzioni: 30 } });
      expect(ok.json().scadenze.daCompletare).toEqual([]);
      // Nel registro delle azioni di amministrazione, con prima e dopo.
      const log = await t.db.execute<{ d: { campi: string[] } }>(
        sql`select details as d from access_log
            where action = 'amministrazione' and details ->> 'area' = 'studio'
            order by seq desc limit 1`,
      );
      expect(log.rows[0]!.d.campi).toEqual(['giorniEsenzioni']);
    });

    it('con i giorni: anche i presidi vicini alla fine e le esenzioni non rinnovate', async () => {
      const v = await today(doctor);
      expect(v.code).toMatchObject({ giorniPreavvisoPresidi: 30, giorniPreavvisoEsenzioni: 30 });
      expect(supplies(v)).toEqual([
        'Strisce riservate (finito)',
        'Strisce finite (finito)',
        'Strisce fra dieci giorni',
      ]);
      // La 048 è rinnovata, la 021 è già finita, la 056 è annullata, la 031 è lontana.
      expect(exemptionCodes(v)).toEqual([`013 ${day(5)}`]);
    });

    it('la segreteria li vede, senza i presidi riservati; il collega non vede l’altro archivio', async () => {
      const v = await today(secretary);
      expect(supplies(v)).toEqual(['Strisce finite (finito)', 'Strisce fra dieci giorni']);
      expect(exemptionCodes(v)).toEqual([`013 ${day(5)}`]);
      const c = await today(colleague);
      expect(supplies(c)).toEqual([]);
      expect(exemptionCodes(c)).toEqual([]);
      // L'amministratore non legge pazienti: né presidi né esenzioni.
      const a = await today(admin);
      expect(a.code.presidiInScadenza).toBeNull();
      expect(a.code.esenzioniInScadenza).toBeNull();
      expect(a.scadenzario).toBeNull();
    });

    it('rinnovato il presidio, esce da Oggi', async () => {
      await withActor(t.db, s.users.titolare.id, (tx) =>
        tx
          .update(supplyPrescription)
          .set({ status: 'ended' })
          .where(and(eq(supplyPrescription.id, ids['Strisce finite']!))),
      );
      expect(supplies(await today(doctor))).not.toContain('Strisce finite (finito)');
    });
  });

  it('cronologia: ogni voce con il suo tipo in italiano, anche la capacità motoria e il piano di cura', async () => {
    const motor = await entry({ tipo: 'capacita_motoria', data: day(0), capacita: 'autonomo' });
    const plan = await entry({
      tipo: 'piano_di_cura',
      data: day(0),
      attivita: 'visita',
      descrizione: 'Controllo di prova',
      codice: 'AMB',
      dal: day(10),
    });
    const res = await req('GET', `/api/pazienti/${s.richPatient}/cronologia`, doctor);
    expect(res.statusCode, res.body).toBe(200);
    const items = res.json<{
      cronologia: { id: string; tipo: string; etichetta: string; titolo: string }[];
    }>().cronologia;
    expect(items.find((i) => i.id === motor)).toMatchObject({
      etichetta: 'Capacità motoria',
      titolo: 'Capacità motoria: Autonomo',
    });
    expect(items.find((i) => i.id === plan)).toMatchObject({ etichetta: 'Piano di cura' });
    // Nessuna riga con il nome interno del tipo al posto delle parole.
    for (const i of items) expect(i.etichetta).not.toBe(i.tipo);
  });
});
