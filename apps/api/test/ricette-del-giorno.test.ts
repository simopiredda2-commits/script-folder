import { and, count, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, historicalPrescription, therapy } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Day {
  il: string;
  paziente: { id: string; nome: string; cognome: string } | null;
  pazienti: {
    paziente: { id: string; nome: string; cognome: string };
    ricette: {
      id: string;
      stato: string;
      ora: string | null;
      nre: string | null;
      programma: string | null;
      farmaci: { farmaco: string; confezioni: number | null }[];
    }[];
  }[];
  totali: { pazienti: number; ricette: number; confezioni: number; senzaQuantita: number };
}

/**
 * I farmaci prescritti in un giorno, nella pagina «Ricette» (D356, proposta di Simone del
 * 5/12/2026). Contano solo le ricette prescritte davvero, nel giorno dello studio; ognuno vede i
 * pazienti di cui legge la terapia, senza le righe riservate se non le legge; ogni paziente mostrato
 * finisce nel registro. Pazienti e farmaci inventati.
 */
describe('farmaci prescritti nel giorno (D356)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let colleague: string;
  const ids: Record<string, string> = {};

  const get = (url: string, cookie: string) =>
    s.app.inject({ method: 'GET', url, headers: { cookie } });
  const day = async (q: string, cookie = doctor) => {
    const res = await get(`/api/ricette/del-giorno${q}`, cookie);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Day>();
  };
  const drugsOf = (d: Day, patientId: string) =>
    d.pazienti
      .find((g) => g.paziente.id === patientId)
      ?.ricette.flatMap((r) => r.farmaci.map((f) => f.farmaco)) ?? [];

  beforeAll(async () => {
    t = await createTestDatabase();
    // Le 23:30 del 4 dicembre a Roma (22:30 UTC): un'ora dopo, nello studio, è già il 5.
    s = await createScenario(t.db, {}, { clockAt: new Date('2026-12-04T22:30:00Z') });
    doctor = await login(s, 'titolare');
    const post = async (url: string, payload: object) => {
      const res = await s.app.inject({ method: 'POST', url, headers: { cookie: doctor }, payload });
      expect(res.statusCode, res.body).toBeLessThan(300);
      return res.json<{ id: string }>().id;
    };
    const pharma = (lines: object[]) =>
      post(`/api/pazienti/${s.richPatient}/ricette`, { kind: 'pharma_ssn', lines });
    const send = (id: string) => post(`/api/ricette/${id}/firma-e-invia`, {});
    const [reserved] = await t.db
      .select()
      .from(therapy)
      .where(and(eq(therapy.patientId, s.richPatient), eq(therapy.reserved, true)));

    ids.evening = await pharma([
      {
        drugName: 'Farmaco della sera 10 mg',
        activeIngredient: 'principio della sera',
        quantity: 1,
      },
    ]);
    await send(ids.evening);
    // Dopo un'ora la sessione è bloccata per inattività: si rientra.
    s.clock.advance(60 * 60_000);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    colleague = await login(s, 'collega');
    ids.morning = await pharma([
      {
        therapyId: reserved!.id,
        drugName: 'Farmaco riservato di prova',
        activeIngredient: 'principio riservato',
        quantity: 1,
      },
      {
        drugName: 'Farmaco del mattino 20 mg',
        activeIngredient: 'principio del mattino',
        quantity: 1,
      },
    ]);
    // Ogni accesso sposta l'orologio di qualche secondo: l'ora dell'invio si legge qui.
    ids.morningAt = s.clock.now().toISOString();
    await send(ids.morning);
    // Una bozza dello stesso giorno, mai partita: non è una prescrizione.
    await pharma([{ drugName: 'Farmaco mai partito', activeIngredient: 'principio', quantity: 1 }]);

    // Ricette fatte con un altro programma il 5: due farmaci con lo stesso NRE, uno che rivela la
    // terapia riservata, uno annullato; e una del paziente del collega.
    const recorded = {
      patientId: s.richPatient,
      archiveId: s.archives.titolare,
      kind: 'farmaco',
      prescribedOn: '2026-12-05',
      recordedBy: s.users.titolare.id,
      sourceProgram: 'Programma di prova',
    };
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx.insert(historicalPrescription).values([
        { ...recorded, drugName: 'Farmaco di prima A', quantity: 3, nre: '0101A4000000123' },
        { ...recorded, drugName: 'Farmaco di prima B', quantity: null, nre: '0101A4000000123' },
        {
          ...recorded,
          drugName: 'Farmaco riservato di prova',
          quantity: 1,
          nre: '0101A4000000124',
        },
        {
          ...recorded,
          drugName: 'Farmaco annullato',
          quantity: 1,
          annulledAt: new Date(),
          annulReason: 'Registrata per sbaglio',
        },
      ]),
    );
    await withActor(t.db, s.users.collega.id, (tx) =>
      tx.insert(historicalPrescription).values({
        ...recorded,
        patientId: s.patients.collega[0]!,
        archiveId: s.archives.collega,
        recordedBy: s.users.collega.id,
        drugName: 'Farmaco del collega',
        quantity: 1,
      }),
    );
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('il giorno dello studio, da mezzanotte a mezzanotte di Roma; senza giorno, oggi', async () => {
    expect(drugsOf(await day('?il=2026-12-04'), s.richPatient)).toEqual([
      'Farmaco della sera 10 mg',
    ]);
    const fifth = await day('?il=2026-12-05');
    const ricette = fifth.pazienti[0]!.ricette;
    // Prima la ricetta di questo programma, con l'ora dell'invio; poi quelle fatte con l'altro.
    expect(ricette[0]).toMatchObject({
      id: ids.morning,
      stato: 'sent',
      ora: ids.morningAt,
      programma: null,
    });
    expect(ricette[0]!.farmaci.map((f) => f.farmaco)).toEqual([
      'Farmaco riservato di prova',
      'Farmaco del mattino 20 mg',
    ]);
    expect(ricette.slice(1).map((r) => [r.stato, r.nre, r.programma, r.ora])).toEqual(
      expect.arrayContaining([
        ['altro_programma', '0101A4000000123', 'Programma di prova', null],
        ['altro_programma', '0101A4000000124', 'Programma di prova', null],
      ]),
    );
    expect(drugsOf(fifth, s.richPatient).slice(2).sort()).toEqual([
      'Farmaco di prima A',
      'Farmaco di prima B',
      'Farmaco riservato di prova',
    ]);
    expect(fifth.totali).toEqual({ pazienti: 1, ricette: 3, confezioni: 6, senzaQuantita: 1 });
    expect((await day('')).pazienti).toEqual(fifth.pazienti);
  });

  it('le bozze, le ricette passate annullate e i giorni vuoti non contano', async () => {
    const all = [
      ...(await day('?il=2026-12-04')).pazienti,
      ...(await day('?il=2026-12-05')).pazienti,
    ];
    const names = all.flatMap((g) => g.ricette.flatMap((r) => r.farmaci.map((f) => f.farmaco)));
    expect(names).not.toContain('Farmaco mai partito');
    expect(names).not.toContain('Farmaco annullato');
    expect(await day('?il=2026-12-06')).toEqual({
      il: '2026-12-06',
      paziente: null,
      pazienti: [],
      totali: { pazienti: 0, ricette: 0, confezioni: 0, senzaQuantita: 0 },
    });
  });

  it('ognuno vede i pazienti degli archivi di cui legge la terapia', async () => {
    const pazienti = async (cookie: string) =>
      (await day('?il=2026-12-05', cookie)).pazienti.map((g) => g.paziente.id).sort();
    expect(await pazienti(doctor)).toEqual([s.richPatient]);
    expect(await pazienti(colleague)).toEqual([s.patients.collega[0]]);
    // La segreteria lavora sui due archivi (D181); l'amministratore non legge le terapie.
    expect(await pazienti(secretary)).toEqual([s.richPatient, s.patients.collega[0]].sort());
    expect(await pazienti(await login(s, 'amministratore'))).toEqual([]);
  });

  it('senza le terapie riservate: né le righe né le ricette passate che le rivelano', async () => {
    const fifth = await day('?il=2026-12-05', secretary);
    expect(drugsOf(fifth, s.richPatient).sort()).toEqual([
      'Farmaco del mattino 20 mg',
      'Farmaco di prima A',
      'Farmaco di prima B',
    ]);
    // La ricetta con la riga riservata resta, con l'altro farmaco; la ricetta passata no.
    expect(fifth.pazienti.find((g) => g.paziente.id === s.richPatient)!.ricette).toHaveLength(2);
  });

  it('un paziente solo passa dalla sua guardia: chi non lo vede riceve un no registrato', async () => {
    const only = await day(`?il=2026-12-05&paziente=${s.richPatient}`);
    expect(only.paziente?.id).toBe(s.richPatient);
    expect(only.pazienti.map((g) => g.paziente.id)).toEqual([s.richPatient]);
    const res = await get(
      `/api/ricette/del-giorno?il=2026-12-05&paziente=${s.richPatient}`,
      colleague,
    );
    expect(res.statusCode).toBe(403);
    const [last] = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.patientId, s.richPatient),
          eq(accessLog.action, 'lettura_ricette_del_giorno'),
        ),
      )
      .orderBy(sql`${accessLog.seq} desc`)
      .limit(1);
    expect(last).toMatchObject({ outcome: 'negato', userId: s.users.collega.id });
  });

  it('il registro: una riga per paziente mostrato, con il giorno', async () => {
    const rows = async (patientId: string) =>
      (
        await t.db
          .select({ n: count() })
          .from(accessLog)
          .where(
            and(
              eq(accessLog.patientId, patientId),
              eq(accessLog.userId, s.users.segreteria.id),
              eq(accessLog.action, 'lettura_ricette_del_giorno'),
              eq(accessLog.outcome, 'consentito'),
              sql`${accessLog.details}->>'il' = '2026-12-05'`,
            ),
          )
      )[0]!.n;
    const before = [await rows(s.richPatient), await rows(s.patients.collega[0]!)];
    await day('?il=2026-12-05', secretary);
    expect([await rows(s.richPatient), await rows(s.patients.collega[0]!)]).toEqual(
      before.map((n) => n + 1),
    );
  });

  it('la data «Ultima ricetta» di ogni farmaco porta a un giorno dove il farmaco c’è', async () => {
    const res = await get(`/api/pazienti/${s.richPatient}/farmaci-prescritti`, doctor);
    const farmaci = res
      .json<{ farmaci: { farmaco: string; ultimaPrescrizione: { il: string } | null }[] }>()
      .farmaci.filter((f) => f.ultimaPrescrizione);
    expect(farmaci.length).toBeGreaterThanOrEqual(4);
    for (const f of farmaci) {
      const d = await day(`?il=${f.ultimaPrescrizione!.il}&paziente=${s.richPatient}`);
      expect(drugsOf(d, s.richPatient), f.farmaco).toContain(f.farmaco);
    }
  });

  it('giorno o parametri sbagliati: 400', async () => {
    for (const q of ['?il=2026-02-30', '?il=5-12-2026', '?paziente=abc', '?altro=1'])
      expect((await get(`/api/ricette/del-giorno${q}`, doctor)).statusCode, q).toBe(400);
  });
});
