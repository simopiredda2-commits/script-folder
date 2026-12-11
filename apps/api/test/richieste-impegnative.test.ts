import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { matchServices, serviceTerms } from '../src/agenda/request-assist';
import { accessLog, historicalPrescription, patient, patientRequest } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/** Visite ed esami inventati per le prove: codici di prova, non del catalogo. */
const SERVICES = [
  { id: 'a', codice: 'PR.11', descrizione: 'ECOGRAFIA DELL’ADDOME COMPLETO' },
  { id: 'b', codice: 'PR.12', descrizione: 'ECOGRAFIA DELLA TIROIDE' },
  { id: 'c', codice: 'PR.13', descrizione: 'VISITA CARDIOLOGICA. Incluso: ECG' },
  { id: 'd', codice: 'PR.14', descrizione: 'GLUCOSIO [S/U/dU/La]. Non associabile a PR.99' },
  { id: 'e', codice: 'PR.15', descrizione: 'CREATININA' },
  { id: 'f', codice: 'PR.16', descrizione: 'ANTIGENE PROSTATICO SPECIFICO (PSA)' },
  { id: 'g', codice: 'PR.17', descrizione: 'COLESTEROLO HDL' },
  { id: 'h', codice: 'PR.18', descrizione: 'COLESTEROLO TOTALE' },
  { id: 'i', codice: 'PR.19', descrizione: 'VISITA DERMATOLOGICA' },
];
const found = (text: string) => [...matchServices(text, SERVICES).found.keys()].sort();

describe('il pulsante dell’IA riconosce le visite e gli esami nel testo (D464)', () => {
  it('il nome della prestazione fino al primo punto; le parole che non la distinguono a parte', () => {
    expect(serviceTerms('VISITA CARDIOLOGICA. Incluso: ECG')).toEqual({
      names: ['cardiologica'],
      generic: ['visita'],
    });
    expect(serviceTerms('GLUCOSIO [S/U/dU/La]. Non associabile a PR.99').names).toEqual([
      'glucosio',
    ]);
    expect(serviceTerms('ANTIGENE PROSTATICO SPECIFICO (PSA)').names).toContain('psa');
  });

  it('la stessa radice, le sigle e il codice; la parola che nomina di più vince', () => {
    expect(found('Mi serve la visita dal cardiologo')).toEqual(['c']);
    expect(found('l’ecografia della tiroide, grazie')).toEqual(['b']);
    expect(found('devo rifare il psa')).toEqual(['f']);
    expect(found('Mi serve il PR.15 per favore')).toEqual(['e']);
    expect(found('Il PR.151 o il PR.15A')).toEqual([]);
    // «colesterolo» nomina tutte e due; «colesterolo HDL» solo una.
    expect(found('il colesterolo')).toEqual(['g', 'h']);
    expect(found('colesterolo HDL')).toEqual(['g']);
    // Un nome scritto con una lettera sbagliata.
    expect(found('la creatinna')).toEqual(['e']);
  });

  it('«visita», «esami del sangue» e le parole d’uso comune non nominano una prestazione', () => {
    expect(found('Vorrei prenotare una visita')).toEqual([]);
    expect(found('Buongiorno dottore, gli esami del sangue con l’impegnativa')).toEqual([]);
    // «per» e «con» non sono sigle; «ECG» nelle note del catalogo non conta.
    expect(found('per un ECG con urgenza')).toEqual([]);
  });

  it('«gli stessi esami», «per ripeterli»: le voci dell’ultima volta, solo se nessuna è nominata', () => {
    expect(matchServices('Gli stessi esami di marzo', SERVICES).usual).toBe(true);
    expect(
      matchServices('Allego gli esami: mi serve l’impegnativa per ripeterli', SERVICES).usual,
    ).toBe(true);
    expect(matchServices('Per ripetere la creatinina', SERVICES).usual).toBe(false);
  });
});

interface Proposal {
  tipo: string;
  solite: boolean;
  medico: boolean;
  deceduto: boolean;
  ultimaVolta: string | null;
  prestazioni: {
    codice: string | null;
    descrizione: string;
    ultimaIl: string | null;
    parole: string[];
    ultimaVolta: boolean;
    sceltaDa: string | null;
    motivo: string | null;
    proposta: boolean;
  }[];
}

describe('impegnative dal pulsante dell’IA delle richieste (D463, D464)', () => {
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
  const add = async (pazienteId: string, tipo: string, testo: string) => {
    const res = await call('segreteria', 'POST', '/api/richieste', { pazienteId, tipo, testo });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const propose = async (who: string, id: string) => {
    const res = await call(who, 'POST', `/api/richieste/${id}/ia`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Proposal>();
  };
  const proposed = (p: Proposal) =>
    p.prestazioni
      .filter((x) => x.proposta)
      .map((x) => x.codice)
      .sort();
  let pid: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    for (const who of ['titolare', 'segreteria', 'amministratore'] as const)
      cookies[who] = await login(s, who);
    pid = s.patients.titolare[4]!;
    const [row] = await t.db
      .select({ archiveId: patient.archiveId })
      .from(patient)
      .where(eq(patient.id, pid));
    // Ricette fatte con un altro programma (tappa 15): gli esami di settembre, le visite di maggio.
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx.insert(historicalPrescription).values(
        (
          [
            ['2026-09-01', 'PR.14', 'GLUCOSIO [S/U/dU/La]. Non associabile a PR.99'],
            ['2026-09-01', 'PR.15', 'CREATININA'],
            ['2026-05-10', 'PR.13', 'VISITA CARDIOLOGICA. Incluso: ECG'],
            ['2026-05-10', 'PR.11', 'ECOGRAFIA DELL’ADDOME COMPLETO'],
            ['2026-05-10', 'PR.12', 'ECOGRAFIA DELLA TIROIDE'],
            ['2026-04-02', null, 'Visita chirurgica'],
          ] as const
        ).map(([prescribedOn, serviceCode, serviceDescription]) => ({
          patientId: pid,
          archiveId: row!.archiveId,
          kind: 'prestazione',
          prescribedOn,
          serviceCode,
          serviceDescription,
          recordedBy: s.users.titolare.id,
        })),
      ),
    );
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('la segreteria vede le voci nominate e le sceglie per il medico; mai voci nuove', async () => {
    const id = await add(
      pid,
      'referral',
      'Buongiorno, mi serve l’impegnativa per la visita dal cardiologo e per l’ecografia della tiroide.',
    );
    const p = await propose('segreteria', id);
    expect(p).toMatchObject({ tipo: 'impegnativa', medico: false, solite: false, deceduto: false });
    expect(proposed(p)).toEqual(['PR.12', 'PR.13']);
    expect(p.prestazioni.find((x) => x.codice === 'PR.13')!.parole).toContain('cardiologo');
    // Dalla più recente; la voce senza codice c'è, ma non si sceglie.
    expect(p.prestazioni[0]!.ultimaIl).toBe('2026-09-01');
    expect(p.prestazioni.find((x) => x.codice === null)).toMatchObject({
      proposta: false,
      motivo: 'senza il codice del catalogo: si cerca nella ricetta',
    });

    // Una voce mai prescritta non si sceglie: la prescrive il medico nella ricetta.
    const fresh = await call('segreteria', 'POST', `/api/richieste/${id}/ia/impegnative`, {
      prestazioni: ['PR.13', 'PR.99'],
    });
    expect(fresh.statusCode).toBe(422);
    const res = await call('segreteria', 'POST', `/api/richieste/${id}/ia/impegnative`, {
      prestazioni: ['pr.13', 'PR.12', 'PR.13'],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ esito: 'scelte', stato: 'for_doctor' });
    const [row] = await t.db.select().from(patientRequest).where(eq(patientRequest.id, id));
    expect(row!.status).toBe('for_doctor');
    expect(row!.takenBy).toBe(s.users.segreteria.id);
    expect(row!.assisted).toEqual([
      expect.objectContaining({
        esito: 'scelte',
        ricette: [],
        prestazioni: [
          { codice: 'PR.13', descrizione: 'VISITA CARDIOLOGICA. Incluso: ECG' },
          { codice: 'PR.12', descrizione: 'ECOGRAFIA DELLA TIROIDE' },
        ],
      }),
    ]);

    // Il medico trova le voci scelte dalla segreteria, e le mette nella ricetta.
    const d = await propose('titolare', id);
    expect(d.medico).toBe(true);
    const chosen = d.prestazioni.filter((x) => x.sceltaDa);
    expect(chosen.map((x) => x.codice).sort()).toEqual(['PR.12', 'PR.13']);
    expect(chosen.every((x) => x.proposta)).toBe(true);
    const done = await call('titolare', 'POST', `/api/richieste/${id}/ia/impegnative`, {
      prestazioni: ['PR.13'],
    });
    expect(done.json()).toMatchObject({ esito: 'in_ricetta', stato: 'for_doctor' });

    // Il registro: il numero delle voci, mai i nomi.
    const logs = await t.db.select().from(accessLog).where(eq(accessLog.patientId, pid));
    const assisted = logs.filter((l) => l.action === 'richiesta_ia');
    expect(assisted.map((l) => l.details)).toContainEqual({
      richiestaId: id,
      prestazioni: 2,
      esito: 'scelte',
    });
    expect(JSON.stringify(assisted)).not.toContain('CARDIOLOGICA');
  });

  it('«per ripeterli»: le voci dell’ultima volta; le altre richieste e chi non lavora le richieste', async () => {
    const id = await add(
      pid,
      'referral',
      'Allego gli esami del sangue di ieri. Mi serve l’impegnativa per ripeterli fra tre mesi.',
    );
    const p = await propose('segreteria', id);
    expect(p.solite).toBe(true);
    expect(p.ultimaVolta).toBe('2026-09-01');
    expect(proposed(p)).toEqual(['PR.14', 'PR.15']);

    const other = await add(pid, 'other', 'Una domanda sull’orario');
    expect(
      (
        await call('segreteria', 'POST', `/api/richieste/${other}/ia/impegnative`, {
          prestazioni: ['PR.14'],
        })
      ).statusCode,
    ).toBe(409);
    expect((await call('amministratore', 'POST', `/api/richieste/${id}/ia`)).statusCode).toBe(403);
    expect(
      (
        await call('amministratore', 'POST', `/api/richieste/${id}/ia/impegnative`, {
          prestazioni: ['PR.14'],
        })
      ).statusCode,
    ).toBe(403);
    const [row] = await t.db.select().from(patientRequest).where(eq(patientRequest.id, id));
    expect(row!.assisted).toBeNull();
  });

  it('per un paziente deceduto l’impegnativa non si prepara', async () => {
    const id = await add(pid, 'referral', 'La visita cardiologica');
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(patient)
        .set({ status: 'deceased', deceasedOn: '2026-10-10' })
        .where(eq(patient.id, pid)),
    );
    expect((await propose('titolare', id)).deceduto).toBe(true);
    const res = await call('titolare', 'POST', `/api/richieste/${id}/ia/impegnative`, {
      prestazioni: ['PR.13'],
    });
    expect(res.statusCode).toBe(409);
    expect(res.json<{ errore: string }>().errore).toMatch(/deceduto/);
  });
});
