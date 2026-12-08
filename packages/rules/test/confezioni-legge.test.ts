import { describe, expect, it } from 'vitest';
import type { DrugFacts, LineContext } from '../src';
import { blocks, ctx, line, of, run } from './helpers/contesto';

/**
 * I limiti delle confezioni sulla legge letta su Normattiva l'8/12/2026 (D402) e i farmaci
 * dell'allegato III-bis riconosciuti dalla sostanza (D403), nella versione 2026-12-08.1. Farmaci,
 * codici AIC e pazienti inventati; forme, codici ATC e regimi come li scrive l'anagrafica AIFA.
 */
const day = '2026-12-08';
const before = '2026-12-07';
const OSP =
  'Medicinali soggetti a prescrizione medica limitativa, utilizzabili esclusivamente in ambiente ospedaliero o in una struttura ad esso assimilabile';
const USPL =
  'Medicinali soggetti a prescrizione medica limitativa, utilizzabili esclusivamente dallo specialista';
const RRL =
  'Medicinali soggetti a prescrizione medica limitativa, vendibili al pubblico su prescrizione di centri ospedalieri o di specialisti';

const therapy = (unitsPerDay: number): LineContext['therapy'] => ({
  id: 't1',
  kind: 'chronic',
  startOn: '2026-11-01',
  unitsPerDay,
  multiPrescription: false,
  therapeuticPlanId: null,
});

describe('R3 · sei pezzi secondo la legge (DL 347/2001, art. 9, c. 3; D402)', () => {
  const at = (facts: DrugFacts, quantity = 6, extra = {}, date = day) =>
    ctx({ date, facts, prescription: { lines: [line({ quantity })], ...extra } });
  const antibiotic = { atc: 'J01DD04', form: 'Polvere per soluzione iniettabile' };

  it('antibiotico da iniettare in confezione monodose: fino a 6', () => {
    expect(run(at({ ...antibiotic, containersPerPack: 1 })).blocking).toHaveLength(0);
  });
  it('antibiotico con dieci flaconcini, per bocca o senza i contenitori: il limite resta 2', () => {
    expect(blocks(at({ ...antibiotic, containersPerPack: 10 }), 'R2')).toBe(true);
    expect(blocks(at({ ...antibiotic }), 'R2')).toBe(true);
    const oral = { atc: 'J01XX01', form: 'Granulato per soluzione orale', containersPerPack: 1 };
    expect(blocks(at(oral), 'R2')).toBe(true);
  });
  it('medicinale solo per fleboclisi: fino a 6; iniettabile o per infusione no', () => {
    expect(run(at({ atc: 'B05BB01', form: 'Soluzione per infusione' })).blocking).toHaveLength(0);
    expect(
      run(at({ atc: 'B05BA02', form: 'Emulsione per infusione endovenosa' })).blocking,
    ).toEqual([]);
    expect(
      blocks(at({ atc: 'N02BE01', form: 'Soluzione iniettabile o per infusione' }), 'R2'),
    ).toBe(true);
  });
  it('interferone solo con l’esenzione valida dell’epatite cronica', () => {
    const interferon = { atc: 'L03AB11', form: 'Soluzione iniettabile' };
    const exemptions = [
      { code: '016.070.54', validFrom: '2020-01-01', validTo: null },
      { code: '013', validFrom: '2020-01-01', validTo: null },
    ];
    const withCode = (exemptionCode: string) =>
      ctx({
        date: day,
        facts: interferon,
        exemptions,
        prescription: { exemptionCode, lines: [line({ quantity: 6 })] },
      });
    expect(run(withCode('016.070.54')).blocking).toHaveLength(0);
    expect(blocks(withCode('013'), 'R2')).toBe(true);
  });
  it('7 confezioni bloccano con R3; con la versione di prima il limite resta 2', () => {
    expect(blocks(at({ ...antibiotic, containersPerPack: 1 }, 7), 'R3')).toBe(true);
    const old = at({ ...antibiotic, containersPerPack: 1 }, 6, {}, before);
    expect(blocks(old, 'R2')).toBe(true);
  });
});

describe('R30 · analgesici oppiacei per la terapia del dolore (DL 347/2001, art. 9, c. 4; D402)', () => {
  // Ossicodone in compresse, da rinnovare volta per volta: non a ricalco, allegato III-bis.
  const facts: DrugFacts = { unitsPerPack: 10, packUnit: 'compressa', form: 'Compressa' };
  const opioid = (over: Partial<LineContext> = {}) =>
    line({
      drugAic: 'AIC-PROVA-OSS',
      drugName: 'OSSICODONE DI PROVA 10 MG',
      activeIngredient: 'OSSICODONE CLORIDRATO',
      posologyText: '1 cpr al giorno',
      quantity: 3,
      therapy: therapy(1),
      ...over,
    });
  const at = (lines: LineContext[], exemptionCode: string | null = 'TDL', date = day) =>
    ctx({ date, facts, doctorPhone: '011 0000000', prescription: { exemptionCode, lines } });

  it('con il TDL: confezioni per 30 giorni di terapia vanno, oltre bloccano', () => {
    expect(run(at([opioid()])).blocking).toHaveLength(0);
    const over = at([opioid({ quantity: 4 })]);
    expect(blocks(over, 'R30')).toBe(true);
    expect(of(over, 'R30')[0]!.message).toMatch(/al più 30 giorni di terapia/);
  });
  it('senza posologia nella terapia i giorni non si calcolano: il limite resta 2', () => {
    const c = at([opioid({ therapy: null })]);
    expect(blocks(c, 'R2')).toBe(true);
    const message = of(c, 'R2')[0]!.message;
    expect(message).toMatch(/Per arrivare oltre \(R30\) manca: giorni di terapia/);
    // Ogni parte di ciò che manca comincia con la maiuscola, anche la seconda.
    expect(message).toMatch(/\. Per arrivare oltre \(R4\) manca: /);
    expect(message).not.toMatch(/\. per /);
  });
  it('al più due medicinali diversi', () => {
    const three = ['A', 'B', 'C'].map((x) =>
      opioid({ id: `l${x}`, drugAic: `AIC-PROVA-${x}`, quantity: 1 }),
    );
    expect(of(at(three), 'R30')[0]!.message).toMatch(/^3 medicinali/);
  });
  it('senza il codice della terapia del dolore, o con la versione di prima: il limite resta 2', () => {
    expect(blocks(at([opioid()], null), 'R2')).toBe(true);
    expect(blocks(at([opioid()], 'TDL', before), 'R2')).toBe(true);
  });
});

describe('R31 · tre pezzi per i malati cronici e rari esenti (DL 347/2001, art. 9, c. 1; D402)', () => {
  const exemptions = [
    { code: '013', validFrom: '2020-01-01', validTo: null },
    { code: 'E01', validFrom: '2020-01-01', validTo: null },
  ];
  const at = (exemptionCode: string, unitsPerPack: number, quantity = 3) =>
    ctx({
      date: day,
      facts: { unitsPerPack, packUnit: 'compressa' },
      exemptions,
      prescription: { exemptionCode, lines: [line({ quantity, therapy: therapy(1) })] },
    });

  it('esenzione per malattia cronica e 60 giorni di terapia: 3 confezioni vanno', () => {
    expect(run(at('013', 20)).blocking).toHaveLength(0);
  });
  it('oltre 60 giorni, con l’esenzione per reddito o con 4 confezioni: il limite resta 2', () => {
    expect(of(at('013', 28), 'R2')[0]!.message).toMatch(
      /Per arrivare a 3 \(R31\) manca: non più di 60 giorni di terapia/,
    );
    expect(of(at('E01', 20), 'R2')[0]!.message).toMatch(/malattia cronica o rara/);
    const four = of(at('013', 10, 4), 'R2')[0]!.message;
    expect(four).not.toMatch(/R31/);
    expect(four).toMatch(/R4/);
  });
});

describe('R8 · medicinali che non si vendono al pubblico (D.Lgs. 219/2006, artt. 92 e 94; D402)', () => {
  const at = (supplyRegime: string, date = day) =>
    ctx({ date, facts: { reimbursableSsn: true, listedClass: 'A', supplyRegime } });

  it('uso ospedaliero e uso dello specialista bloccano; la prescrizione limitativa no', () => {
    expect(blocks(at(OSP), 'R8')).toBe(true);
    expect(of(at(OSP), 'R8')[0]!.message).toMatch(/non si vende al pubblico/);
    expect(blocks(at(USPL), 'R8')).toBe(true);
    expect(blocks(at(RRL), 'R8')).toBe(false);
  });
  it('con la versione di prima non blocca', () => {
    expect(blocks(at(OSP, before), 'R8')).toBe(false);
  });
});

describe('R23 · allegato III-bis riconosciuto dalla sostanza (D403)', () => {
  const at = (
    over: Partial<LineContext>,
    facts: DrugFacts,
    exemptionCode: string | null = 'TDL',
    date = day,
  ) =>
    ctx({
      date,
      facts,
      doctorPhone: '011 0000000',
      prescription: {
        exemptionCode,
        lines: [line({ drugAic: 'AIC-PROVA-NUOVO', posologyText: '1 al giorno', ...over })],
      },
    });
  const pad: DrugFacts = { ministerialPad: true, form: 'Soluzione iniettabile' };

  it('a ricalco, fuori dagli elenchi del 2020, con una sostanza dell’allegato: va con il TDL', () => {
    expect(of(at({ activeIngredient: 'MORFINA CLORIDRATO' }, pad), 'R23')).toEqual([]);
  });
  it('a ricalco senza le sostanze dell’allegato: blocca anche con il TDL', () => {
    const [i] = of(at({ activeIngredient: 'METILFENIDATO CLORIDRATO' }, pad), 'R23');
    expect(i).toMatchObject({ severity: 'block' });
    expect(i!.message).toMatch(/senza le sostanze dell'allegato III-bis/);
  });
  it('con la versione di prima la stessa confezione informa soltanto', () => {
    const issues = of(at({ activeIngredient: 'MORFINA CLORIDRATO' }, pad, 'TDL', before), 'R23');
    expect(issues.map((x) => x.severity)).toEqual(['info']);
  });
  it('non a ricalco: con il TDL serve la posologia; senza il TDL la regola tace', () => {
    const tablets: DrugFacts = { form: 'Compressa a rilascio prolungato' };
    const tapentadol = { activeIngredient: 'TAPENTADOLO CLORIDRATO' };
    expect(of(at({ ...tapentadol, posologyText: null }, tablets), 'R23')[0]!.message).toMatch(
      /posologia/,
    );
    expect(of(at(tapentadol, tablets), 'R23')).toEqual([]);
    expect(of(at({ ...tapentadol, posologyText: null }, tablets, null), 'R23')).toEqual([]);
  });
  it('la prima parola del principio attivo; il sufentanil solo sublinguale', () => {
    const noPosology = { posologyText: null };
    const r23 = (activeIngredient: string, form: string) =>
      of(at({ activeIngredient, ...noPosology }, { form }), 'R23');
    expect(r23('APOMORFINA CLORIDRATO', 'Soluzione iniettabile')).toEqual([]);
    expect(r23('REMIFENTANIL CLORIDRATO', 'Polvere per concentrato')).toEqual([]);
    expect(r23('SUFENTANIL CITRATO', 'Soluzione iniettabile')).toEqual([]);
    expect(r23('SUFENTANIL CITRATO', 'Compressa sublinguale')).toHaveLength(1);
    expect(r23('PARACETAMOLO/CODEINA FOSFATO', 'Compressa')).toHaveLength(1);
  });
});
