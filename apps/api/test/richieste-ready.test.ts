import { buildFiscalCode } from '@mmg/domain';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { matchTherapies, therapyTerms } from '../src/agenda/request-assist';
import { doctorPhrase } from '../src/agenda/service';
import { accessLog, patientRequest, prescription, therapy } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Item {
  id: string;
  stato: string;
  messaggi: { da: string; autore: string | null; testo: string }[];
  presaInCaricoDa: string | null;
  perIlMedico: string | null;
  preparate: { da: string; ricette: string[]; farmaci: string[] }[];
}

interface Tab {
  scheda: string;
  conteggi: { da_trattare: number; per_medico: number; attesa: number };
  medici: string[];
  richieste: Item[];
}

interface Proposal {
  tipo: string;
  solite: boolean;
  terapie: {
    id: string;
    farmaco: string;
    ripetibile: boolean;
    motivo: string | null;
    parole: string[];
    proposta: boolean;
  }[];
}

describe('il pulsante dell’IA riconosce le terapie nel testo (D462)', () => {
  const t = (id: string, drugName: string, activeIngredient: string | null = null) => ({
    id,
    drugName,
    activeIngredient,
  });
  const list = [
    t('a', 'CARDIOASPIRIN 100 mg compresse gastroresistenti', 'acido acetilsalicilico'),
    t('b', 'Ramipril dimostrativo 5 mg', 'ramipril'),
    t('c', 'Farmaco di prova 5 mg', 'principio di prova'),
    t('d', 'EUTIROX 50 microgrammi compresse', 'levotiroxina sodica'),
  ];

  it('il nome del farmaco, anche con la fine diversa o una lettera sbagliata', () => {
    const { found, usual } = matchTherapies('Vorrei la cardioaspirina e il ramipil', list);
    expect([...found.keys()]).toEqual(['a', 'b']);
    expect(found.get('a')).toEqual(['cardioaspirina']);
    expect(found.get('b')).toEqual(['ramipil']);
    expect(usual).toBe(false);
    // Il principio attivo vale come il nome; il sale no.
    expect([...matchTherapies('la levotiroxina', list).found.keys()]).toEqual(['d']);
    expect(matchTherapies('il sodio', list).found.size).toBe(0);
    expect(therapyTerms(list[0]!)).toEqual(['cardioaspirin', 'acetilsalicilico']);
  });

  it('le parole d’uso comune non nominano un farmaco', () => {
    expect(matchTherapies('Mi servono i farmaci, le ricette e le compresse', list).found.size).toBe(
      0,
    );
    // Parole corte o diverse per più di una lettera: nessuna proposta.
    expect(matchTherapies('rami e aspirina', list).found.size).toBe(0);
  });

  it('«le solite» propone tutte le terapie, solo se non ne nomina nessuna', () => {
    expect(matchTherapies('Le solite ricette, grazie', list).usual).toBe(true);
    expect(matchTherapies('Tutte le mie terapie', list).usual).toBe(true);
    expect(matchTherapies('Le solite, e la cardioaspirina', list).usual).toBe(false);
  });

  it('il medico come lo dice Ready!: dal sesso del codice fiscale', () => {
    const d = { nome: 'Anna', cognome: 'Bianchi', utente: 'anna.bianchi' };
    const cf = (sex: 'M' | 'F') =>
      buildFiscalCode({
        surname: 'Bianchi',
        name: 'Anna',
        sex,
        birthDate: '1980-01-01',
        placeCode: 'X001',
      });
    expect(doctorPhrase({ ...d, codiceFiscale: cf('F') })).toBe('la Dott.ssa Bianchi');
    expect(doctorPhrase({ ...d, codiceFiscale: cf('M') })).toBe('il Dott. Bianchi');
    expect(doctorPhrase({ ...d, codiceFiscale: null })).toBe('il medico Anna Bianchi');
  });
});

describe('le richieste come in Ready! e il pulsante dell’IA (D461, D462)', () => {
  let t: TestDatabase;
  let s: Scenario;
  const cookies: Record<string, string> = {};
  const call = (who: string, method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({
      method,
      url,
      headers: { cookie: cookies[who]! },
      ...(payload ? { payload } : {}),
    });
  const tab = async (query: string, who = 'segreteria') => {
    const res = await call(who, 'GET', `/api/richieste?${query}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Tab>();
  };
  const add = async (pazienteId: string, tipo: string, testo: string) => {
    const res = await call('segreteria', 'POST', '/api/richieste', { pazienteId, tipo, testo });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  let pid: string;
  const therapyIds: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    for (const who of ['titolare', 'segreteria', 'amministratore'] as const)
      cookies[who] = await login(s, who);
    pid = s.patients.titolare[3]!;
    const rows = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(therapy)
        .values(
          (
            [
              ['Cardioaspirin dimostrativo 100 mg', 'acido acetilsalicilico', 'chronic', false],
              ['Ramipril dimostrativo 5 mg', 'ramipril', 'chronic', false],
              ['Paracetamolo dimostrativo 500 mg', 'paracetamolo', 'as_needed', false],
              ['Riservato dimostrativo 10 mg', 'riservatina', 'chronic', true],
            ] as const
          ).map(([drugName, activeIngredient, kind, reserved]) => ({
            patientId: pid,
            drugName,
            activeIngredient,
            kind,
            reserved,
            startOn: '2026-01-01',
            createdBy: s.users.titolare.id,
          })),
        )
        .returning({ id: therapy.id, name: therapy.drugName }),
    );
    for (const r of rows) therapyIds[r.name.split(' ')[0]!] = r.id;
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('schede, filtri e numeri; la domanda e la risposta allo sportello; la presa in carico', async () => {
    const id = await add(pid, 'certificate', 'Il certificato per la palestra');
    const first = await tab('scheda=da_trattare');
    expect(first.richieste.map((r) => r.id)).toContain(id);
    expect(first.conteggi.da_trattare).toBeGreaterThan(0);
    expect(first.medici.length).toBeGreaterThan(0);
    // I filtri di Ready!: tipo, testo, paziente, con allegati.
    expect((await tab('scheda=da_trattare&tipo=certificate&testo=palestra')).richieste).toEqual([
      expect.objectContaining({ id }),
    ]);
    expect((await tab('scheda=da_trattare&tipo=appointment&testo=palestra')).richieste).toEqual([]);
    expect((await tab('scheda=da_trattare&allegati=1&testo=palestra')).richieste).toEqual([]);
    expect((await call('segreteria', 'GET', '/api/richieste?scheda=altro')).statusCode).toBe(400);

    // Presa in carico: chi la tratta; lo stato resta.
    expect(
      (await call('segreteria', 'POST', `/api/richieste/${id}/presa-in-carico`)).statusCode,
    ).toBe(200);
    const taken = (await tab('scheda=da_trattare&testo=palestra')).richieste[0]!;
    expect(taken).toMatchObject({ stato: 'open', presaInCaricoDa: expect.any(String) });

    // Allo sportello: la domanda fatta al paziente, poi la sua risposta.
    const ask = await call('segreteria', 'POST', `/api/richieste/${id}/domanda`, {
      testo: 'Serve il modulo della palestra',
    });
    expect(ask.statusCode, ask.body).toBe(200);
    expect((await tab('scheda=attesa&testo=palestra')).richieste.map((r) => r.id)).toEqual([id]);
    expect(
      (await call('segreteria', 'POST', `/api/richieste/${id}/domanda`, { testo: 'Ancora' }))
        .statusCode,
    ).toBe(409);
    await call('segreteria', 'POST', `/api/richieste/${id}/risposta-del-paziente`, {
      testo: 'Lo porto domani',
    });
    const back = (await tab('scheda=da_trattare&testo=palestra')).richieste[0]!;
    expect(back.messaggi.map((m) => [m.da, m.testo])).toEqual([
      ['studio', 'Serve il modulo della palestra'],
      ['paziente', 'Lo porto domani'],
    ]);
    expect(back.messaggi[0]!.autore).not.toBeNull();

    // Per il medico, solo da trattare; il numero della scheda cresce.
    const before = (await tab('scheda=per_medico')).conteggi.per_medico;
    await call('segreteria', 'POST', `/api/richieste/${id}/stato`, { stato: 'for_doctor' });
    const forDoctor = await tab('scheda=per_medico');
    expect(forDoctor.conteggi.per_medico).toBe(before + 1);
    expect(forDoctor.richieste.find((r) => r.id === id)?.perIlMedico).toMatch(
      /^(il Dott\.|la Dott\.ssa|il medico) /,
    );
    expect(
      (await call('segreteria', 'POST', `/api/richieste/${id}/stato`, { stato: 'for_doctor' }))
        .statusCode,
    ).toBe(409);
    await call('titolare', 'POST', `/api/richieste/${id}/stato`, {
      stato: 'done',
      esito: 'Certificato pronto allo sportello',
    });
    expect((await tab('scheda=trattate&testo=palestra')).richieste.map((r) => r.id)).toEqual([id]);
    // Lo storico del paziente: tutte le sue richieste.
    expect((await tab(`scheda=tutte&pazienteId=${pid}`)).richieste.map((r) => r.id)).toContain(id);

    // I numeri senza dati dei pazienti, a chi gestisce le richieste.
    const counts = await call('segreteria', 'GET', '/api/richieste/conteggi');
    expect(Object.keys(counts.json())).toEqual(['da_trattare', 'per_medico', 'attesa']);
    expect((await call('amministratore', 'GET', '/api/richieste/conteggi')).statusCode).toBe(403);
  });

  it('IA: propone le terapie nominate e prepara le ricette per il medico, una volta', async () => {
    const id = await add(pid, 'therapy_repeat', 'Vorrei la cardioaspirina e il ramipil');
    const res = await call('segreteria', 'POST', `/api/richieste/${id}/ia`);
    expect(res.statusCode, res.body).toBe(200);
    const p = res.json<Proposal>();
    expect(p.tipo).toBe('ricetta');
    // La segreteria non vede la terapia riservata e non ripete quella al bisogno.
    expect(p.terapie.map((x) => x.farmaco).sort()).toEqual([
      'Cardioaspirin dimostrativo 100 mg',
      'Paracetamolo dimostrativo 500 mg',
      'Ramipril dimostrativo 5 mg',
    ]);
    const proposed = p.terapie.filter((x) => x.proposta).map((x) => x.id);
    expect(proposed.sort()).toEqual([therapyIds.Cardioaspirin, therapyIds.Ramipril].sort());
    expect(p.terapie.find((x) => x.id === therapyIds.Paracetamolo)).toMatchObject({
      ripetibile: false,
      motivo: 'non è cronica: la prescrive il medico',
    });

    const before = await t.db.select({ id: prescription.id }).from(prescription);
    const made = await call('segreteria', 'POST', `/api/richieste/${id}/ia/ricette`, {
      terapie: proposed,
    });
    expect(made.statusCode, made.body).toBe(200);
    const { ricette } = made.json<{ ricette: string[] }>();
    expect(ricette.length).toBeGreaterThan(0);
    const after = await t.db.select({ id: prescription.id }).from(prescription);
    expect(after.length).toBe(before.length + ricette.length);
    const item = (await tab(`scheda=per_medico&pazienteId=${pid}`)).richieste.find(
      (r) => r.id === id,
    )!;
    expect(item.stato).toBe('for_doctor');
    expect(item.presaInCaricoDa).not.toBeNull();
    expect(item.preparate).toEqual([
      expect.objectContaining({
        ricette,
        farmaci: expect.arrayContaining(['Cardioaspirin dimostrativo 100 mg']),
      }),
    ]);
    // Una seconda volta solo confermando; la terapia al bisogno non la ripete la segreteria.
    expect(
      (await call('segreteria', 'POST', `/api/richieste/${id}/ia/ricette`, { terapie: proposed }))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await call('segreteria', 'POST', `/api/richieste/${id}/ia/ricette`, {
          terapie: [therapyIds.Paracetamolo],
          ancora: true,
        })
      ).statusCode,
    ).toBe(403);
    // Nel registro la proposta e le ricette, senza i nomi dei farmaci.
    const logs = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.patientId, pid), eq(accessLog.action, 'richiesta_ia')));
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(logs.map((l) => l.details))).not.toMatch(/Cardioaspirin|Ramipril/);
  });

  it('IA: «le solite» propone tutte le terapie da ripetere; il medico vede anche la riservata', async () => {
    const id = await add(pid, 'therapy_repeat', 'Le solite ricette, grazie');
    const p = (await call('titolare', 'POST', `/api/richieste/${id}/ia`)).json<Proposal>();
    expect(p.solite).toBe(true);
    expect(p.terapie.map((x) => x.farmaco)).toContain('Riservato dimostrativo 10 mg');
    expect(p.terapie.filter((x) => x.proposta).length).toBeGreaterThanOrEqual(3);
    // Per le altre richieste l'IA non propone terapie: dice solo degli allegati.
    const other = await add(pid, 'other', 'Una domanda sull’orario');
    expect((await call('segreteria', 'POST', `/api/richieste/${other}/ia`)).json()).toMatchObject({
      tipo: 'altro',
      terapie: [],
      allegati: [],
    });
    expect(
      (
        await call('segreteria', 'POST', `/api/richieste/${other}/ia/ricette`, {
          terapie: [therapyIds.Ramipril],
        })
      ).statusCode,
    ).toBe(409);
    // Chi non gestisce le richieste non usa il pulsante.
    expect((await call('amministratore', 'POST', `/api/richieste/${id}/ia`)).statusCode).toBe(403);
    const [row] = await t.db.select().from(patientRequest).where(eq(patientRequest.id, id));
    expect(row!.assisted).toBeNull();
  });
});
