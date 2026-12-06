import { describe, expect, it } from 'vitest';
import {
  splitSpecialistLines,
  type LineContext,
  type RuleContext,
  type ServiceCatalogEntry,
} from '../src';
import { ctx, line, run } from './helpers/contesto';

/**
 * Le prestazioni già prescritte, di nuovo in ricetta, divise sulle ricette che servono con le
 * regole in vigore (D375). Codici di prova, non del catalogo vero.
 */
describe('divisione delle prestazioni sulle ricette (D375)', () => {
  const MFR = 'Medicina Fisica E Riabilitazione';
  const labs = Array.from({ length: 12 }, (_, i) => `LAB.${i + 1}`);
  const catalog = new Map<string, ServiceCatalogEntry>([
    ...labs.map((c): [string, ServiceCatalogEntry] => [
      c,
      { nationalCode: c, branches: ['Laboratorio'] },
    ]),
    ['CARD.1', { nationalCode: 'CARD.1', branches: ['Cardiologia'] }],
    ['NEURO.1', { nationalCode: 'NEURO.1', branches: ['Neurologia'] }],
    ['VISITA.A', { nationalCode: 'VISITA.A', branches: ['Altre'] }],
    ['CICLO.M', { nationalCode: 'CICLO.M', branches: [MFR], cycle: true, sessions: 10 }],
  ]);
  const serviceCatalog = (code: string) => catalog.get(code) ?? null;
  let n = 0;
  const lines = (...codes: string[]): LineContext[] =>
    codes.map((serviceCode) =>
      line({
        id: `l${++n}`,
        drugAic: null,
        drugName: null,
        activeIngredient: null,
        serviceCode,
      }),
    );
  const split = (codes: string[], over: { current?: string[]; date?: string } = {}) =>
    splitSpecialistLines({
      date: over.date ?? '2026-12-06',
      lines: lines(...codes),
      ...(over.current ? { current: lines(...over.current) } : {}),
      serviceCatalog,
    });
  const codesOf = (groups: LineContext[][]) => groups.map((g) => g.map((l) => l.serviceCode));
  const spec = (group: LineContext[]): RuleContext =>
    ctx({
      date: '2026-12-06',
      prescription: {
        kind: 'specialist_ssn',
        accessType: 'subsequent',
        diagnosticQuestion: 'Controllo',
        lines: group,
      },
      serviceCatalog,
    });

  it('dodici esami della stessa branca: otto sulla prima ricetta, quattro sulla seconda (R25)', () => {
    expect(codesOf(split(labs))).toEqual([labs.slice(0, 8), labs.slice(8)]);
  });

  it('branche diverse su ricette distinte, nell’ordine della prima voce di ognuna (R27)', () => {
    expect(codesOf(split(['LAB.1', 'CARD.1', 'LAB.2', 'NEURO.1', 'LAB.3']))).toEqual([
      ['LAB.1', 'LAB.2', 'LAB.3'],
      ['CARD.1'],
      ['NEURO.1'],
    ]);
  });

  it('la visita della categoria «Altre» va con le prestazioni della branca a cui si riferisce', () => {
    expect(codesOf(split(['VISITA.A', 'CARD.1']))).toEqual([['VISITA.A', 'CARD.1']]);
  });

  it('al più tre cicli di medicina fisica e riabilitazione su ogni ricetta (R28, R29 chiede la condizione)', () => {
    expect(codesOf(split(['CICLO.M', 'CICLO.M', 'CICLO.M', 'CICLO.M']))).toEqual([
      ['CICLO.M', 'CICLO.M', 'CICLO.M'],
      ['CICLO.M'],
    ]);
  });

  it('ogni ricetta che ne esce passa le regole sulle branche e sui cicli', () => {
    const groups = split([...labs, 'CARD.1', 'VISITA.A', 'NEURO.1', 'CICLO.M', 'CICLO.M']);
    expect(groups).toHaveLength(5);
    for (const g of groups) {
      const blocking = run(spec(g)).blocking.map((i) => i.ruleId);
      expect(blocking.filter((id) => ['R25', 'R27', 'R28', 'R29'].includes(id))).toEqual([]);
    }
  });

  it('con una ricetta in corso: le righe nuove la raggiungono solo se le regole lo permettono', () => {
    expect(codesOf(split(['LAB.7', 'LAB.8', 'LAB.9'], { current: labs.slice(0, 6) }))).toEqual([
      ['LAB.7', 'LAB.8'],
      ['LAB.9'],
    ]);
    // La ricetta in corso resta com'è, anche vuota di righe nuove.
    expect(codesOf(split(['LAB.1', 'LAB.2'], { current: ['CARD.1'] }))).toEqual([
      [],
      ['LAB.1', 'LAB.2'],
    ]);
  });

  it('senza catalogo le branche non si conoscono: una ricetta sola', () => {
    const groups = splitSpecialistLines({ date: '2026-12-06', lines: lines(...labs) });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveLength(12);
  });

  it('valgono le regole in vigore alla data: prima di R25 nessuna divisione', () => {
    expect(split(labs, { date: '2026-11-24' })).toHaveLength(1);
  });
});
