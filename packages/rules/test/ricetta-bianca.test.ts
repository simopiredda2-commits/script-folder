import { describe, expect, it } from 'vitest';
import {
  checkPrescription,
  loadRulesets,
  rulesetAt,
  type DrugFacts,
  type LineContext,
} from '../src';
import { blocks, ctx, line, of } from './helpers/contesto';

/**
 * R33, la ricetta bianca elettronica come la vogliono le specifiche del Sistema TS del 12/11/2026
 * (D447). Farmaci inventati; i regimi di fornitura con le parole dell'anagrafica AIFA.
 */
const RR = 'Medicinali soggetti a prescrizione medica';
const RNR = 'Medicinali soggetti a prescrizione medica da rinnovare volta per volta';
const RRL =
  'Medicinali soggetti a prescrizione medica limitativa, vendibili al pubblico su prescrizione di centri ospedalieri o di specialisti';
const OSP =
  'Medicinali soggetti a prescrizione medica limitativa, utilizzabili esclusivamente in ambiente ospedaliero o in una struttura ad esso assimilabile';
const SOP = 'Medicinali non soggetti a prescrizione medica ma non da banco';
const OTC = 'Medicinali non soggetti a prescrizione medica, da banco.';
const RMR = 'Medicinali soggetti a prescrizione medica speciale con Ricetta Ministeriale a Ricalco';

const DATE = '2026-12-10';
const doctorOk = { missing: [], clinicalSpecialization: false };

function white(
  lines: LineContext[],
  facts: Record<string, DrugFacts>,
  whiteDoctor:
    { missing: readonly string[]; clinicalSpecialization: boolean } | undefined = doctorOk,
) {
  return ctx({
    date: DATE,
    prescription: { kind: 'white', lines },
    drugFacts: (aic) => (aic ? facts[aic] : undefined),
    ...(whiteDoctor ? { whiteDoctor } : {}),
  });
}

const drug = (id: string, extra: Partial<LineContext> = {}) =>
  line({ id, drugAic: id, drugName: `Farmaco ${id}`, ...extra });

describe('R33: ricetta bianca elettronica (specifiche del Sistema TS del 12/11/2026, D447)', () => {
  it('c’è dalla 2026-12-10.1, blocca, con le fonti e gli elenchi dei regimi di fornitura; dalla 2026-12-10.2 con la scelta sui medicinali a prescrizione limitativa (D448)', () => {
    const rs = loadRulesets();
    expect(rulesetAt('2026-12-09', rs).rules.some((r) => r.id === 'R33')).toBe(false);
    const r33 = rulesetAt(DATE, rs).rules.find((r) => r.id === 'R33')!;
    expect(r33.behavior).toBe('block');
    expect(r33.values).toEqual({ maxRepeats: 10 });
    expect(r33.sources[0]!.title).toMatch(/12\/11\/2026/);
    expect(r33.sources[0]!.decisions).toEqual(['D447']);
    expect(r33.sources.at(-1)!.decisions).toEqual(['D448']);
    expect(Object.keys(r33.lists!).sort()).toEqual([
      'limitativeRegimesNotForGp',
      'noPrescriptionRegimes',
      'nonRepeatableRegimes',
      'notSoldToPublicRegimes',
    ]);
    // I regimi che non si vendono al pubblico sono gli stessi della R8.
    const r8 = rulesetAt(DATE, rs).rules.find((r) => r.id === 'R8')!;
    expect(r33.lists!.notSoldToPublicRegimes).toEqual(r8.lists!.notSoldToPublicRegimes);
  });

  it('i dati del medico che mancano bloccano, con che cosa fare; senza i dati del medico non ne parla', () => {
    const facts = { A: { supplyRegime: RR } };
    const missing = of(
      white([drug('A')], facts, {
        missing: ['il numero di iscrizione all’albo'],
        clinicalSpecialization: false,
      }),
      'R33',
    );
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({
      severity: 'block',
      message:
        'Il Sistema TS vuole nella ricetta bianca dati del medico che mancano: il numero di iscrizione all’albo',
    });
    expect(missing[0]!.remedy).toMatch(/Recapiti di studio/);
    expect(of(white([drug('A')], facts), 'R33')).toEqual([]);
    // Controlla la segreteria: i dati del medico non si sanno, e la regola tace.
    expect(of(white([drug('A')], facts, undefined), 'R33')).toEqual([]);
  });

  it('niente stupefacenti della sezione A né medicinali che non si vendono al pubblico', () => {
    const facts = { A: { supplyRegime: RMR, ministerialPad: true }, H: { supplyRegime: OSP } };
    const issues = of(white([drug('A'), drug('H')], facts), 'R33');
    expect(issues.map((i) => [i.lineId, i.severity])).toEqual([
      ['A', 'block'],
      ['H', 'block'],
    ]);
    expect(issues[0]!.message).toMatch(/sezione A .*ricetta ministeriale a ricalco/);
    expect(issues[1]!.message).toMatch(/non si vende al pubblico e non va sulla ricetta bianca/);
  });

  it('SOP e OTC su una ricetta diversa dai medicinali con obbligo di prescrizione (NOTA 2)', () => {
    const facts = { S: { supplyRegime: SOP }, O: { supplyRegime: OTC }, R: { supplyRegime: RR } };
    const mixed = of(white([drug('S'), drug('O'), drug('R')], facts), 'R33');
    expect(mixed.map((i) => i.lineId)).toEqual(['S', 'O']);
    expect(mixed[0]!.remedy).toBe(
      'Fai due ricette: una con i farmaci senza obbligo di prescrizione, una con gli altri',
    );
    // Da soli vanno bene; il regime che la banca dati non dice non conta per l'obbligo.
    expect(of(white([drug('S'), drug('O')], facts), 'R33')).toEqual([]);
    const unknown = of(white([drug('S'), drug('X')], facts), 'R33');
    expect(unknown.map((i) => [i.lineId, i.severity])).toEqual([['X', 'info']]);
  });

  it('medicinali a prescrizione limitativa: dalla 2026-12-10.2 sempre bloccati, anche con la specializzazione clinica e quando controlla la segreteria (D448)', () => {
    const facts: Record<string, DrugFacts> = { L: { supplyRegime: RRL } };
    const secretary = ctx({
      date: DATE,
      prescription: { kind: 'white', lines: [drug('L')] },
      drugFacts: (aic) => (aic ? facts[aic] : undefined),
    });
    for (const c of [
      white([drug('L')], facts),
      white([drug('L')], facts, { missing: [], clinicalSpecialization: true }),
      secretary,
    ]) {
      const issues = of(c, 'R33');
      expect(issues.map((i) => [i.lineId, i.severity])).toEqual([['L', 'block']]);
      expect(issues[0]!.message).toBe(
        'Farmaco L: a prescrizione limitativa, la prescrivono i centri ospedalieri o gli specialisti; il medico di medicina generale non la prescrive sulla ricetta bianca, anche con una specializzazione clinica',
      );
    }
    // Nella 2026-12-10.1 bastava la specializzazione clinica del medico (D447).
    const before = loadRulesets().filter((r) => r.version !== '2026-12-10.2');
    const r33 = (c: ReturnType<typeof ctx>) =>
      checkPrescription(c, before).issues.filter((i) => i.ruleId === 'R33');
    expect(r33(white([drug('L')], facts))[0]!.message).toMatch(/la specializzazione clinica/);
    expect(r33(white([drug('L')], facts, { missing: [], clinicalSpecialization: true }))).toEqual(
      [],
    );
    expect(blocks(white([drug('L')], facts), 'R33')).toBe(true);
  });

  it('ripetibilità: non per i medicinali a ricetta non ripetibile, al massimo 10 volte, con una confezione', () => {
    const facts = { R: { supplyRegime: RR }, N: { supplyRegime: RNR } };
    expect(of(white([drug('R', { repeatCount: 10, validityMonths: 12 })], facts), 'R33')).toEqual(
      [],
    );
    const nonRepeatable = of(white([drug('N', { validityMonths: 3 })], facts), 'R33');
    expect(nonRepeatable).toHaveLength(1);
    expect(nonRepeatable[0]!.message).toMatch(/ricetta non ripetibile .*non si indicano/);
    const tooMany = of(white([drug('R', { repeatCount: 11 })], facts), 'R33');
    expect(tooMany.map((i) => i.message)).toEqual([
      'Farmaco R: la vendita si ripete al massimo 10 volte, anche quando il medico allunga la validità',
    ]);
    const packs = of(white([drug('R', { repeatCount: 2, quantity: 2 })], facts), 'R33');
    expect(packs.map((i) => i.message)).toEqual([
      'Farmaco R: con più di una confezione la ricetta non è ripetibile (decreto legislativo n. 219/2006, art. 88, comma 3)',
    ]);
    // Più confezioni senza ripetibilità vanno bene; zero ripetizioni non è ripetibilità.
    expect(of(white([drug('R', { quantity: 3, repeatCount: 0 })], facts), 'R33')).toEqual([]);
  });

  it('solo sulla ricetta bianca', () => {
    const facts = { A: { supplyRegime: RMR, ministerialPad: true } };
    const ssn = ctx({
      date: DATE,
      prescription: { kind: 'pharma_ssn', lines: [drug('A')] },
      drugFacts: (aic) => (aic ? facts[aic as 'A'] : undefined),
      whiteDoctor: { missing: ['il numero di iscrizione all’albo'], clinicalSpecialization: false },
    });
    expect(of(ssn, 'R33')).toEqual([]);
  });
});
