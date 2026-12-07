import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refDrug, refDrugClass, referenceDataset, therapy } from '../src/db/schema';
import {
  canonicalNumber,
  rankProposals,
  writtenDrug,
  type DrugProposals,
} from '../src/reference/drug-proposal';
import type { DrugInfo } from '../src/reference/lookup';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Il farmaco scritto senza codice AIC, come arriva da una cartella stampata da un altro programma
 * (D379, punto 6; D387): la proposta dalla lista dell'AIFA per nome e confezione, che il medico
 * conferma. Farmaci e codici AIC inventati.
 */

const drug = (aic: string, name: string, pack: string, over: Partial<DrugInfo> = {}) =>
  ({ aic, name, pack, activeIngredient: null, adminState: 'Autorizzata', ...over }) as DrugInfo;

describe('farmaco scritto: confronto con la lista (D387)', () => {
  it('i numeri in un modo solo', () => {
    expect(
      ['1,5', '1.5', '1.000', '10.000.000', '1.000,5', '05', '0,50', '0.125'].map(canonicalNumber),
    ).toEqual(['1.5', '1.5', '1000', '10000000', '1000.5', '5', '0.5', '0.125']);
  });

  it('il nome prima dei numeri o dell’asterisco, e i numeri della confezione', () => {
    expect(writtenDrug('PROVAFARM*28 cpr 5 mg')).toEqual({
      name: 'PROVAFARM',
      numbers: ['28', '5'],
    });
    expect(writtenDrug('Farmaco di prova Beta 5 mg compresse')).toEqual({
      name: 'FARMACO DI PROVA BETA',
      numbers: ['5'],
    });
    // Una lettera e un numero insieme sono parte del nome; i numeri attaccati alle unità contano.
    expect(writtenDrug('Vitamina B12 Prova 1000mcg/2ml 5 fiale')).toEqual({
      name: 'VITAMINA B12 PROVA',
      numbers: ['1000', '2', '5'],
    });
    expect(writtenDrug('Provàfarm (principio)')).toEqual({
      name: 'PROVAFARM PRINCIPIO',
      numbers: [],
    });
    expect(writtenDrug('5-prova')).toEqual({ name: '', numbers: ['5'] });
  });

  const list = [
    drug('090100018', 'PROVAFARM', '5 MG COMPRESSE- 28 COMPRESSE'),
    drug('090100020', 'PROVAFARM', '10 MG COMPRESSE- 28 COMPRESSE'),
    drug('090100032', 'PROVAFARM', '5 MG COMPRESSE- 14 COMPRESSE'),
    drug('090100044', 'PROVAFARM FORTE', '5 MG COMPRESSE- 28 COMPRESSE'),
    drug('090100057', 'ALTROFARM', '5 MG COMPRESSE- 28 COMPRESSE', {
      activeIngredient: 'PROVAFARMINA',
    }),
  ];
  const aics = (p: DrugProposals) => [p.proposta?.aic ?? null, p.altre.map((d) => d.aic)];

  it('la proposta: lo stesso nome e tutti i numeri, senza un altro alla pari', () => {
    expect(aics(rankProposals(writtenDrug('PROVAFARM*28 cpr 5 mg'), list))).toEqual([
      '090100018',
      // Il nome che comincia con quello scritto è dopo, alla pari di numeri; poi i più vicini.
      ['090100044', '090100020', '090100032'],
    ]);
  });

  it('due alla pari, o nessuno con tutti i numeri: nessuna proposta, i vicini da scegliere', () => {
    const tie = [
      ...list,
      drug('090100069', 'PROVAFARM', '5 MG COMPRESSE- 28 COMPRESSE IN BLISTER'),
    ];
    expect(aics(rankProposals(writtenDrug('Provafarm 5 mg 28 cpr'), tie))[0]).toBeNull();
    expect(aics(rankProposals(writtenDrug('PROVAFARM 20 mg 28 cpr'), list))).toEqual([
      null,
      ['090100018', '090100020', '090100044', '090100032'],
    ]);
    // Senza numeri non si propone niente: solo il nome non basta.
    expect(aics(rankProposals(writtenDrug('Provafarm'), list))[0]).toBeNull();
  });

  it('la confezione sospesa dall’AIFA dopo quella autorizzata', () => {
    const suspended = [
      drug('090100071', 'PROVAFARM', '5 MG COMPRESSE- 28 COMPRESSE', { adminState: 'Sospesa' }),
      drug('090100083', 'PROVAFARM', '5 MG COMPRESSE- 28 COMPRESSE'),
    ];
    expect(aics(rankProposals(writtenDrug('PROVAFARM*28 cpr 5 mg'), suspended))).toEqual([
      '090100083',
      ['090100071'],
    ]);
  });

  it('senza nessuno con quel nome, per principio attivo; senza niente, niente', () => {
    expect(aics(rankProposals(writtenDrug('Provafarmina 5 mg 28 compresse'), list))).toEqual([
      '090100057',
      [],
    ]);
    expect(aics(rankProposals(writtenDrug('Inesistente 5 mg'), list))).toEqual([null, []]);
    expect(aics(rankProposals(writtenDrug('5 mg'), list))).toEqual([null, []]);
  });
});

describe('farmaco scritto: proposta e conferma del medico (D387)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let patientId: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    patientId = s.patients.titolare[0]!;
    const version = async (kind: string, series: string) => {
      const [d] = await t.db
        .insert(referenceDataset)
        .values({
          kind,
          series,
          title: series,
          mappingVersion: 'prova',
          origin: 'sync',
          sha256: `prova-${kind}`,
          bytes: 1,
          validFrom: '2026-01-01',
          validFromBasis: 'scaricamento',
          rows: 0,
          importedBy: 'prova',
        })
        .returning();
      return d!.id;
    };
    const drugs = await version('farmaci', 'aifa-anagrafica');
    const base = { datasetId: drugs, activeIngredient: 'PROVAFARMINA', atc: 'X09AA01' };
    await t.db.insert(refDrug).values([
      { ...base, aic: '090100018', name: 'PROVAFARM', pack: '5 MG COMPRESSE- 28 COMPRESSE' },
      { ...base, aic: '090100020', name: 'PROVAFARM', pack: '10 MG COMPRESSE- 28 COMPRESSE' },
      { ...base, aic: '090100032', name: 'PROVAFARM', pack: '5 MG COMPRESSE- 14 COMPRESSE' },
      { ...base, aic: '090100095', name: 'GENERICO DOC', pack: '2 MG COMPRESSE- 30 COMPRESSE' },
      { ...base, aic: '090100107', name: 'GENERICO EG', pack: '2 MG COMPRESSE- 30 COMPRESSE' },
    ]);
    const classA = await version('farmaci_classe', 'aifa-classe-a');
    await t.db
      .insert(refDrugClass)
      .values({ datasetId: classA, aic: '090100018', drugClass: 'A', equivalenceGroup: 'P01' });
  }, 60_000);
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const call = (cookie: string, method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

  async function writtenTherapy(drugName: string, extra: object = {}) {
    const r = await call(doctor, 'POST', `/api/pazienti/${patientId}/terapie`, {
      drugName,
      kind: 'chronic',
      startOn: '2026-02-01',
      packsPerPrescription: 2,
      dose: '1',
      doseUnit: 'compressa',
      frequency: 'una volta al giorno',
      ...extra,
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json<{ id: string }>().id;
  }
  const url = (id: string, what: 'proposte-farmaco' | 'conferma-farmaco') =>
    `/api/pazienti/${patientId}/terapie/${id}/${what}`;

  it('proposta per nome e confezione; il medico la conferma e la scheda prende i dati', async () => {
    const id = await writtenTherapy('PROVAFARM*28 cpr 5 mg');
    const r = await call(doctor, 'GET', url(id, 'proposte-farmaco'));
    expect(r.statusCode, r.body).toBe(200);
    const p = r.json<{ scritto: string; proposta: DrugInfo | null; altre: DrugInfo[] }>();
    expect(p.scritto).toBe('PROVAFARM*28 cpr 5 mg');
    expect(p.proposta?.aic).toBe('090100018');
    expect(p.altre.map((d) => d.aic)).toEqual(['090100020', '090100032']);

    const ok = await call(doctor, 'POST', url(id, 'conferma-farmaco'), { aic: '090100018' });
    expect(ok.statusCode, ok.body).toBe(200);
    const [row] = await t.db.select().from(therapy).where(eq(therapy.id, id));
    expect(row).toMatchObject({
      drugAic: '090100018',
      drugName: 'PROVAFARM 5 MG COMPRESSE- 28 COMPRESSE',
      activeIngredient: 'PROVAFARMINA',
      atc: 'X09AA01',
      drugClass: 'A',
      equivalenceGroup: 'P01',
      // Come si prende e come va in ricetta restano.
      dose: '1',
      frequency: 'una volta al giorno',
      packsPerPrescription: 2,
    });
    // Con il codice AIC non si propone più e non si conferma di nuovo.
    const after = await call(doctor, 'GET', url(id, 'proposte-farmaco'));
    expect(after.json()).toMatchObject({ proposta: null, altre: [] });
    const again = await call(doctor, 'POST', url(id, 'conferma-farmaco'), { aic: '090100020' });
    expect(again.statusCode).toBe(409);
  });

  it('due farmaci alla pari: nessuna proposta, si sceglie fra i due', async () => {
    const id = await writtenTherapy('Generico 2 mg 30 compresse');
    const p = (await call(doctor, 'GET', url(id, 'proposte-farmaco'))).json<{
      proposta: DrugInfo | null;
      altre: DrugInfo[];
    }>();
    expect(p.proposta).toBeNull();
    expect(p.altre.map((d) => d.aic)).toEqual(['090100095', '090100107']);
    const ok = await call(doctor, 'POST', url(id, 'conferma-farmaco'), { aic: '090100107' });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({
      drugAic: '090100107',
      scritto: 'Generico 2 mg 30 compresse',
    });
  });

  it('solo il medico; un codice che le banche dati non hanno non entra; la terapia conclusa no', async () => {
    const id = await writtenTherapy('PROVAFARM 10 mg 28 cpr');
    expect((await call(secretary, 'GET', url(id, 'proposte-farmaco'))).statusCode).toBe(403);
    expect(
      (await call(secretary, 'POST', url(id, 'conferma-farmaco'), { aic: '090100020' })).statusCode,
    ).toBe(403);
    const unknown = await call(doctor, 'POST', url(id, 'conferma-farmaco'), { aic: '099999999' });
    expect(unknown.statusCode).toBe(404);
    const bad = await call(doctor, 'POST', url(id, 'conferma-farmaco'), { aic: '12' });
    expect(bad.statusCode).toBe(400);
    const [row] = await t.db.select().from(therapy).where(eq(therapy.id, id));
    expect(row!.drugAic).toBeNull();

    const ended = await writtenTherapy('PROVAFARM 5 mg 14 cpr', {
      concluded: true,
      endOn: '2026-03-01',
    });
    expect((await call(doctor, 'GET', url(ended, 'proposte-farmaco'))).json()).toMatchObject({
      proposta: null,
      altre: [],
    });
    expect(
      (await call(doctor, 'POST', url(ended, 'conferma-farmaco'), { aic: '090100032' })).statusCode,
    ).toBe(409);
  });
});
