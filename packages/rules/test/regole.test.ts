import { describe, expect, it } from 'vitest';
import {
  checkPrescription,
  loadRegionalRulesets,
  loadRulesets,
  packsCoverage,
  RULE_IDS,
  rulesetAt,
  specialistValidityDays,
  substitutionReasons,
  type DrugFacts,
  type LineContext,
  type Rule,
  type RuleContext,
  type Ruleset,
  type SentLineContext,
  type ServiceCatalogEntry,
  type ExemptionServiceEntry,
} from '../src';
import { blocks, CF, ctx, line, of, run } from './helpers/contesto';

describe('dati delle regole', () => {
  const [ruleset] = loadRulesets();

  it("ogni versione è valida e contiene R1–R17 una volta ciascuna; R18 dalla .3, R19 e R20 dalla 2026-11-19.2, R21 dalla 2026-11-19.3, R22 dalla 2026-11-20.1, R23 dalla 2026-11-25.1, R24 e R25 dalla 2026-11-25.2; la 2026-11-26.1 senza le parti della regione; la 2026-12-02.1 con le decisioni fuori dai titoli delle fonti; R26 dalla 2026-12-03.1; R27, R28 e R29 dalla 2026-12-03.2; R1 con il termine nazionale della specialistica e R17 con le basi di legge dalla 2026-12-03.3; R10 e R18 con le specifiche della prescrizione dell'8/7/2026 dalla 2026-12-03.4; R17 con le voci dell'allegato 8 dalla 2026-12-03.5; R1 senza i giorni dei farmaci per i presidi dalla 2026-12-04.1; le fonti con il produttore del programma dalla 2026-12-07.1; R30 e R31 e i limiti delle confezioni sulla legge dalla 2026-12-08.1; R32 dalla 2026-12-09.1; R33 dalla 2026-12-10.1, con i medicinali a prescrizione limitativa sempre bloccati dalla 2026-12-10.2", () => {
    const all = loadRulesets();
    expect(all.map((r) => r.version)).toEqual([
      '2026-11-18.1',
      '2026-11-18.2',
      '2026-11-18.3',
      '2026-11-19.1',
      '2026-11-19.2',
      '2026-11-19.3',
      '2026-11-20.1',
      '2026-11-24.1',
      '2026-11-25.1',
      '2026-11-25.2',
      '2026-11-26.1',
      '2026-12-02.1',
      '2026-12-03.1',
      '2026-12-03.2',
      '2026-12-03.3',
      '2026-12-03.4',
      '2026-12-03.5',
      '2026-12-04.1',
      '2026-12-07.1',
      '2026-12-08.1',
      '2026-12-09.1',
      '2026-12-10.1',
      '2026-12-10.2',
    ]);
    const later = [
      'R18',
      'R19',
      'R20',
      'R21',
      'R22',
      'R23',
      'R24',
      'R25',
      'R26',
      'R27',
      'R28',
      'R29',
      'R30',
      'R31',
      'R32',
      'R33',
    ];
    const upTo17 = RULE_IDS.filter((id) => !later.includes(id));
    for (const rs of all.slice(0, 2)) {
      expect(rs.rules.map((r) => r.id).sort()).toEqual([...upTo17].sort());
    }
    for (const rs of all.slice(2, 4)) {
      expect(rs.rules.map((r) => r.id).sort(), rs.version).toEqual([...upTo17, 'R18'].sort());
    }
    expect(all[4]!.rules.map((r) => r.id).sort()).toEqual([...upTo17, 'R18', 'R19', 'R20'].sort());
    expect(all[5]!.rules.map((r) => r.id).sort()).toEqual(
      [...upTo17, 'R18', 'R19', 'R20', 'R21'].sort(),
    );
    const upTo22 = RULE_IDS.filter(
      (id) =>
        !['R23', 'R24', 'R25', 'R26', 'R27', 'R28', 'R29', 'R30', 'R31', 'R32', 'R33'].includes(id),
    );
    for (const rs of all.slice(6, 8)) {
      expect(rs.rules.map((r) => r.id).sort(), rs.version).toEqual([...upTo22].sort());
    }
    expect(all[8]!.rules.map((r) => r.id).sort()).toEqual([...upTo22, 'R23'].sort());
    for (const rs of all.slice(9, 12)) {
      expect(rs.rules.map((r) => r.id).sort(), rs.version).toEqual(
        [...upTo22, 'R23', 'R24', 'R25'].sort(),
      );
    }
    expect(all[12]!.rules.map((r) => r.id).sort()).toEqual(
      [...upTo22, 'R23', 'R24', 'R25', 'R26'].sort(),
    );
    const upTo29 = RULE_IDS.filter((id) => !['R30', 'R31', 'R32', 'R33'].includes(id));
    for (const rs of all.slice(13, -4)) {
      expect(rs.rules.map((r) => r.id).sort(), rs.version).toEqual([...upTo29].sort());
    }
    expect(
      all
        .at(-4)!
        .rules.map((r) => r.id)
        .sort(),
    ).toEqual([...upTo29, 'R30', 'R31'].sort());
    expect(
      all
        .at(-3)!
        .rules.map((r) => r.id)
        .sort(),
    ).toEqual([...upTo29, 'R30', 'R31', 'R32'].sort());
    for (const rs of all.slice(-2)) {
      expect(rs.rules.map((r) => r.id).sort(), rs.version).toEqual([...RULE_IDS].sort());
    }
  });

  it('dalla 2026-11-25.1 R23 sugli stupefacenti con gli elenchi del Ministero (D272) e R13 con i codici della motivazione (D273); il resto come la 2026-11-24.1', () => {
    const all = loadRulesets();
    const v8 = all.find((r) => r.version === '2026-11-24.1')!;
    const v9 = all.find((r) => r.version === '2026-11-25.1')!;
    expect(v9.effectiveFrom).toBe('2026-11-25');
    expect(
      rulesetAt(
        '2026-11-25',
        all.filter((r) => r.version !== '2026-11-25.2'),
      ).version,
    ).toBe('2026-11-25.1');
    expect(v9.rules).toHaveLength(v8.rules.length + 1);
    for (const r of v9.rules) {
      if (r.id === 'R23') {
        expect(r.behavior).toBe('block');
        expect(r.status).toBe('active');
        expect(r.lists!.painTherapyExemptions).toEqual(['TDL', 'TDL01']);
        expect(r.lists!.padOnlyIngredients).toEqual(['METADONE']);
        expect(r.lists!.sectionAAics).toHaveLength(19);
        expect(r.lists!.annexIIIbisAics).toHaveLength(165);
        // Codici AIC di 9 cifre, senza doppioni, mai in tutti e due gli elenchi.
        const all9 = [...r.lists!.sectionAAics!, ...r.lists!.annexIIIbisAics!];
        expect(all9.every((x) => /^\d{9}$/.test(x))).toBe(true);
        expect(new Set(all9).size).toBe(all9.length);
        expect(r.sources[0]!.title).toMatch(/Nota STUP/);
        expect(r.sources[1]!.title).toMatch(/5351 del 14\/05\/2020/);
        expect(r.sources.at(-1)!.title).toMatch(/D271/);
      } else if (r.id === 'R13') {
        const before = v8.rules.find((x) => x.id === 'R13')!;
        expect({ ...r, text: before.text, sources: before.sources, lists: undefined }).toEqual({
          ...before,
          lists: undefined,
        });
        expect(r.lists!.substitutionReasons!.map((x) => x.split('=')[0])).toEqual([
          '1',
          '2',
          '3',
          '4',
        ]);
        expect(r.sources.map((x) => x.title).join(' ')).toMatch(
          /principio attivo.*codMotivazione/s,
        );
        expect(r.sources.at(-1)!.title).toMatch(/D273/);
      } else {
        expect(r, r.id).toEqual(v8.rules.find((x) => x.id === r.id));
      }
    }
  });

  it('dal 19/11/2026 R6 e R11 contano le ricette di altri programmi (D181); il resto come la .3', () => {
    const all = loadRulesets();
    const v3 = all.find((r) => r.version === '2026-11-18.3')!;
    const v4 = all.find((r) => r.version === '2026-11-19.1')!;
    expect(v4.effectiveFrom).toBe('2026-11-19');
    for (const r of v4.rules) {
      const before = v3.rules.find((x) => x.id === r.id)!;
      if (r.id === 'R6' || r.id === 'R11') {
        expect(r.values, r.id).toEqual({ ...before.values, countOtherPrograms: 1 });
        expect(r.behavior, r.id).toBe(before.behavior);
        expect(r.sources.at(-1)!.title, r.id).toMatch(/D181/);
      } else {
        expect(r, r.id).toEqual(before);
      }
    }
    expect(
      rulesetAt(
        '2026-11-19',
        all.filter((r) => !['2026-11-19.2', '2026-11-19.3'].includes(r.version)),
      ).version,
    ).toBe('2026-11-19.1');
  });

  it('dalla 2026-11-19.2 R19 blocca e R20 avvisa (D199); il resto come la 2026-11-19.1', () => {
    const all = loadRulesets();
    const v4 = all.find((r) => r.version === '2026-11-19.1')!;
    const v5 = all.find((r) => r.version === '2026-11-19.2')!;
    expect(v5.effectiveFrom).toBe('2026-11-19');
    expect(
      rulesetAt(
        '2026-11-19',
        all.filter((r) => r.version !== '2026-11-19.3'),
      ).version,
    ).toBe('2026-11-19.2');
    for (const r of v5.rules) {
      if (r.id === 'R19' || r.id === 'R20') {
        expect(r.behavior, r.id).toBe(r.id === 'R19' ? 'block' : 'warn');
        expect(r.sources[0]!.title, r.id).toMatch(/D199/);
      } else {
        expect(r, r.id).toEqual(v4.rules.find((x) => x.id === r.id));
      }
    }
  });

  it('dalla 2026-11-19.3 R21 informa sui farmaci carenti (D202); il resto come la 2026-11-19.2', () => {
    const all = loadRulesets();
    const v5 = all.find((r) => r.version === '2026-11-19.2')!;
    const v6 = all.find((r) => r.version === '2026-11-19.3')!;
    expect(v6.effectiveFrom).toBe('2026-11-19');
    expect(rulesetAt('2026-11-19').version).toBe('2026-11-19.3');
    expect(
      rulesetAt(
        '2026-11-20',
        all.filter((r) => r.version !== '2026-11-20.1'),
      ).version,
    ).toBe('2026-11-19.3');
    for (const r of v6.rules) {
      if (r.id === 'R21') {
        expect(r.behavior).toBe('inform');
        expect(r.sources[0]!.url).toBe('https://www.aifa.gov.it/liste-dei-farmaci');
        expect(r.sources.at(-1)!.title).toMatch(/D202/);
      } else {
        expect(r, r.id).toEqual(v5.rules.find((x) => x.id === r.id));
      }
    }
  });

  it('dalla 2026-11-20.1 R22 informa sulla confezione sospesa (D210); il resto come la 2026-11-19.3', () => {
    const all = loadRulesets();
    const v6 = all.find((r) => r.version === '2026-11-19.3')!;
    const v7 = all.find((r) => r.version === '2026-11-20.1')!;
    expect(v7.effectiveFrom).toBe('2026-11-20');
    expect(rulesetAt('2026-11-20').version).toBe('2026-11-20.1');
    expect(v7.rules).toHaveLength(v6.rules.length + 1);
    for (const r of v7.rules) {
      if (r.id === 'R22') {
        expect(r.behavior).toBe('inform');
        expect(r.status).toBe('active');
        expect(r.sources[0]!.url).toBe('https://www.aifa.gov.it/liste-dei-farmaci');
        expect(r.sources[0]!.title).toMatch(/STATO_AMMINISTRATIVO/);
        expect(r.sources.at(-1)!.title).toMatch(/D210/);
      } else {
        expect(r, r.id).toEqual(v6.rules.find((x) => x.id === r.id));
      }
    }
  });

  it('la versione .2 rende R11 solo informativo (seconda fermata); la .1 resta com’era', () => {
    const [v1, v2] = loadRulesets();
    expect(v1!.rules.find((r) => r.id === 'R11')!.behavior).toBe('warn');
    expect(v2!.rules.find((r) => r.id === 'R11')!.behavior).toBe('inform');
  });

  it('dalla 2026-12-02.1 i titoli delle fonti, che il medico legge come «Fonte», non citano le decisioni: stanno accanto (D323); le regole sono quelle della 2026-11-26.1', () => {
    const all = loadRulesets();
    const before = all.find((r) => r.version === '2026-11-26.1')!;
    const now = all.find((r) => r.version === '2026-12-02.1')!;
    const DECISION_CODE = /\bD\d{1,3}\b/;
    // Le stesse regole, con le fonti negli stessi indirizzi: cambiano solo i titoli e le decisioni.
    const plainRule = (r: Rule) => ({
      ...r,
      sources: r.sources.map((s) => ({ url: s.url })),
    });
    expect(now.rules.map(plainRule)).toEqual(before.rules.map(plainRule));
    for (const rs of all.filter((r) => r.effectiveFrom >= '2026-12-02')) {
      for (const r of rs.rules)
        for (const s of r.sources)
          expect(s.title, `${rs.version} ${r.id}: ${s.title}`).not.toMatch(DECISION_CODE);
    }
    // Le decisioni tolte dai titoli restano accanto, una per una.
    const fromTitles = (rs: Ruleset) =>
      rs.rules
        .flatMap((r) => r.sources.flatMap((s) => s.title.match(/\bD\d{1,3}\b/g) ?? []))
        .sort();
    const beside = now.rules.flatMap((r) => r.sources.flatMap((s) => s.decisions ?? [])).sort();
    expect(beside).toEqual(fromTitles(before));
    expect(beside.length).toBeGreaterThan(0);
    // Le versioni di prima sono storia: restano come erano.
    expect(fromTitles(before).length).toBeGreaterThan(0);
  });

  it('dalla 2026-12-03.1 R26 informa sulla nota AIFA abolita o fuori dall’elenco delle note AIFA, letto il 3/12/2026 (D326); le altre regole sono quelle della 2026-12-02.1', () => {
    const all = loadRulesets();
    const before = all.find((r) => r.version === '2026-12-02.1')!;
    const now = all.find((r) => r.version === '2026-12-03.1')!;
    expect(now.effectiveFrom).toBe('2026-12-03');
    expect(now.rules.filter((r) => r.id !== 'R26')).toEqual(before.rules);
    const r26 = now.rules.find((r) => r.id === 'R26')!;
    expect(r26.behavior).toBe('inform');
    expect(r26.status).toBe('active');
    expect(r26.sources[0]!.url).toBe('https://www.aifa.gov.it/elenco-note-aifa');
    // Gli elenchi come li dice la pagina dell'AIFA il 3/12/2026: 30 note in vigore, 11 abolite.
    const inForce = r26.lists!.notesInForce!;
    const abolished = r26.lists!.abolishedNotes!;
    expect(inForce).toHaveLength(30);
    expect(abolished).toEqual(['1', '2', '4', '8', '11', '41', '48', '84', '92', '93', '101']);
    expect(inForce).toContain('N01');
    expect(inForce.filter((n) => abolished.includes(n))).toEqual([]);
    expect(new Set(inForce).size).toBe(inForce.length);
  });

  it('dalla 2026-12-03.2 R25 sulla legge letta, e R27, R28 e R29 su branche e cicli (D327); le altre regole sono quelle della 2026-12-03.1', () => {
    const all = loadRulesets();
    const before = all.find((r) => r.version === '2026-12-03.1')!;
    const now = all.find((r) => r.version === '2026-12-03.2')!;
    expect(now.effectiveFrom).toBe('2026-12-03');
    const changed = ['R25', 'R27', 'R28', 'R29'];
    expect(now.rules.filter((r) => !changed.includes(r.id))).toEqual(
      before.rules.filter((r) => r.id !== 'R25'),
    );
    const rule = (id: string) => now.rules.find((r) => r.id === id)!;
    // La legge letta su Normattiva, con le sue parole, è la prima fonte di R25, R27 e R28.
    const law = 'https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:1989-11-25;382';
    expect(rule('R25').sources[0]).toMatchObject({ url: law });
    expect(rule('R25').sources[0]!.title).toMatch(/otto prestazioni della medesima branca/);
    expect(rule('R27').sources[0]).toMatchObject({ url: law });
    expect(rule('R27').sources[0]!.title).toMatch(
      /branche specialistiche diverse devono essere formulate su ricette distinte/,
    );
    expect(rule('R28').sources[0]).toMatchObject({ url: law });
    expect(rule('R28').sources[0]!.title).toMatch(/fino a tre cicli/);
    expect(rule('R29').sources[0]!.url).toBe(
      'https://www.gazzettaufficiale.it/eli/id/1999/01/05/099A0007/sg',
    );
    expect(rule('R25')).toMatchObject({ behavior: 'block', values: { maxSameBranch: 8 } });
    expect(rule('R27')).toMatchObject({ behavior: 'block', values: {} });
    expect(rule('R28')).toMatchObject({ behavior: 'block', values: { maxCycles: 3 } });
    expect(rule('R29')).toMatchObject({ behavior: 'warn', values: { maxCycles: 6 } });
    // I nomi delle branche come li scrive l'allegato 4 del DPCM LEA.
    expect(rule('R25').lists).toEqual({
      otherBranches: ['Altre'],
      cycleBranches: ['Medicina fisica e riabilitazione'],
    });
    expect(rule('R27').lists).toEqual({ otherBranches: ['Altre'] });
    expect(rule('R28').lists).toEqual({ cycleBranches: ['Medicina fisica e riabilitazione'] });
    for (const id of changed) {
      expect(rule(id).status, id).toBe('active');
      expect(
        rule(id).sources.some((x) => x.decisions?.includes('D327')),
        id,
      ).toBe(true);
    }
  });

  it('dalla 2026-12-03.3 R1 con il termine nazionale della ricetta specialistica e R17 con le basi di legge, lette sulla fonte (D328); le altre regole sono quelle della 2026-12-03.2', () => {
    const all = loadRulesets();
    const before = all.find((r) => r.version === '2026-12-03.2')!;
    const now = all.find((r) => r.version === '2026-12-03.3')!;
    expect(now.effectiveFrom).toBe('2026-12-03');
    const changed = ['R1', 'R17'];
    expect(now.rules.filter((r) => !changed.includes(r.id))).toEqual(
      before.rules.filter((r) => !changed.includes(r.id)),
    );
    const rule = (id: string) => now.rules.find((r) => r.id === id)!;
    const old = (id: string) => before.rules.find((r) => r.id === id)!;
    // R1: i 30 giorni della ricetta SSN restano, con la loro fonte; il termine della specialistica
    // viene dal decreto sulle tariffe, letto con le sue parole.
    expect(rule('R1')).toMatchObject({
      behavior: 'inform',
      status: 'active',
      values: { validityDays: 30, specialistMaxDays: 180 },
    });
    expect(rule('R1').sources[0]).toEqual(old('R1').sources[0]);
    expect(rule('R1').sources[1]!.title).toMatch(
      /^Decreto del Ministro della salute 7 agosto 2026.*art\. 5, comma 4.*«La validità delle ricette emesse dal 30 dicembre 2024 resta stabilita in massimo centottanta giorni dalla data di prescrizione, fatte salve eventuali scadenze inferiori definite a livello regionale/,
    );
    expect(rule('R1').sources[1]!.url).toBe(
      'https://www.salute.gov.it/new/sites/default/files/DM_tariffe_RM_signed.pdf',
    );
    // R17: blocca come prima; le fonti sono la legge sulla ricetta in esenzione e l'art. 53 del DPCM.
    expect(rule('R17')).toMatchObject({ behavior: 'block', status: 'active', values: {} });
    expect(rule('R17').text).toBe(old('R17').text);
    expect(rule('R17').sources.map((x) => x.url)).toEqual([
      'https://www.normattiva.it/uri-res/N2Ls?urn:nir:ministero.sanita:decreto:1999-05-28;329~art3',
      'https://www.salute.gov.it/new/sites/default/files/Testo%20del%20DPCM%2012%20gennaio%202017%20aggiornato.pdf',
      'https://www.normattiva.it/uri-res/N2Ls?urn:nir:ministero.sanita:decreto:2001-05-18;279~art7',
      undefined,
    ]);
    expect(rule('R17').sources[0]!.title).toMatch(
      /ciascuna ricetta non può contestualmente recare la prescrizione di prestazioni erogabili in regime di esenzione/,
    );
    expect(rule('R17').sources[1]!.title).toMatch(/^DPCM 12 gennaio 2017.*art\. 53.*allegato 8/);
    expect(rule('R17').toComplete.join(' ')).toMatch(/allegato 8/);
    expect(rule('R17').toComplete.join(' ')).toMatch(/malattie rare/);
    for (const id of changed)
      expect(
        rule(id).sources.some((x) => x.decisions?.includes('D328')),
        id,
      ).toBe(true);
    // La versione nazionale non ha fonti della regione (D296).
    for (const id of changed)
      for (const x of rule(id).sources) expect(x.title, id).not.toMatch(/^Regione /);
  });

  it("dalla 2026-12-03.4 R10 e R18 citano le specifiche della prescrizione del Sistema TS dell'8/7/2026, uguali alle pagine citate a quelle del 5/12/2024 (D331); le altre regole sono quelle della 2026-12-03.3", () => {
    const all = loadRulesets();
    const before = all.find((r) => r.version === '2026-12-03.3')!;
    const now = all.find((r) => r.version === '2026-12-03.4')!;
    expect(now.effectiveFrom).toBe('2026-12-03');
    const changed = ['R10', 'R18'];
    expect(now.rules.filter((r) => !changed.includes(r.id))).toEqual(
      before.rules.filter((r) => !changed.includes(r.id)),
    );
    const oldHead =
      /^Sistema TS, Specifiche tecniche ricetta dematerializzata, prescrizione \(5\/12\/2024\), pp\. 28 e 40–42: /;
    const newHead =
      /^Sistema TS, «Web services per la trasmissione delle ricette dematerializzate – parte 1: prescrizione», 08\/07\/2026, pp\. 28 e 40–42, uguali a quelle della versione del 5\/12\/2024: /;
    for (const id of changed) {
      const rule = now.rules.find((r) => r.id === id)!;
      const old = before.rules.find((r) => r.id === id)!;
      // Cambia solo la prima fonte, con la versione in vigore; valori, testi e altre fonti restano.
      expect({ ...rule, sources: rule.sources.slice(1) }, id).toEqual({
        ...old,
        sources: old.sources.slice(1),
      });
      expect(old.sources[0]!.title, id).toMatch(oldHead);
      expect(rule.sources[0]!.title, id).toMatch(newHead);
      // Che cosa si controlla resta scritto come prima.
      expect(rule.sources[0]!.title.replace(newHead, ''), id).toBe(
        old.sources[0]!.title.replace(oldHead, ''),
      );
      expect(rule.sources[0]!.url, id).toBe(
        'https://sistemats1.sanita.finanze.it/portale/documents/20182/81804/20260708_Specifiche%20tecniche%20ricetta%20dematerializzata%20-%20prescrizione/6ed04c7b-471c-a133-0de1-2525abb195b5',
      );
    }
    // Nessuna fonte della versione in vigore cita più come letta la versione del 5/12/2024.
    expect(JSON.stringify(now.rules)).not.toMatch(/prescrizione \(5\/12\/2024\)|20241205_/);
    expect(now.valuesSource).toMatch(
      /Dalla 2026-12-03\.4 .*\(D331\); le altre regole come nella 2026-12-03\.3$/,
    );
  });

  it("dalla 2026-12-03.5 R17 ha le voci dell'allegato 8 e le malattie rare, con le fonti lette (D338); le altre regole sono quelle della 2026-12-03.4", () => {
    const all = loadRulesets();
    const before = all.find((r) => r.version === '2026-12-03.4')!;
    const now = all.find((r) => r.version === '2026-12-03.5')!;
    expect(now.effectiveFrom).toBe('2026-12-03');
    expect(rulesetAt('2026-12-03').version).toBe('2026-12-03.5');
    expect(now.rules.filter((r) => r.id !== 'R17')).toEqual(
      before.rules.filter((r) => r.id !== 'R17'),
    );
    const r17 = now.rules.find((r) => r.id === 'R17')!;
    const old = before.rules.find((r) => r.id === 'R17')!;
    expect(r17).toMatchObject({ behavior: 'block', status: 'active', values: { annexEntries: 1 } });
    expect(old.values).toEqual({});
    // Le fonti di prima restano, nell'ordine; si aggiungono l'allegato 8 e l'art. 6 del DM 279/2001.
    const titles = r17.sources.map((x) => x.title);
    for (const x of old.sources) expect(titles).toContain(x.title);
    expect(titles.join(' ')).toMatch(/allegato 8, terza parte.*29\/9\/2026.*VISITA DI CONTROLLO/);
    const art6 = r17.sources.find((x) => /279.*art\. 6, comma 1/.test(x.title))!;
    expect(art6.title).toMatch(
      /letto su Normattiva il 3\/12\/2026: «L'assistito riconosciuto esente/,
    );
    expect(art6.url).toBe(
      'https://www.normattiva.it/uri-res/N2Ls?urn:nir:ministero.sanita:decreto:2001-05-18;279~art6',
    );
    expect(r17.sources.some((x) => x.decisions?.includes('D338'))).toBe(true);
    for (const x of r17.sources) expect(x.title).not.toMatch(/^Regione /);
    // Non resta da fare la trascrizione della terza parte: resta da controllarla.
    expect(r17.toComplete.join(' ')).toMatch(/da controllare/);
    expect(r17.toComplete.join(' ')).not.toMatch(/non ancora le prestazioni/);
    expect(now.valuesSource).toMatch(
      /dalla 2026-12-03\.5 R17 .*\(D338\); le altre regole come nella 2026-12-03\.4$/,
    );
  });

  it('dalla 2026-12-04.1 cambia solo R1: il termine dei presidi è vuoto, da completare; le altre regole sono quelle della 2026-12-03.5 (D345)', () => {
    const all = loadRulesets();
    const before = all.find((r) => r.version === '2026-12-03.5')!;
    const now = all.find((r) => r.version === '2026-12-04.1')!;
    expect(now.effectiveFrom).toBe('2026-12-04');
    expect(now.rules.filter((r) => r.id !== 'R1')).toEqual(
      before.rules.filter((r) => r.id !== 'R1'),
    );
    const r1 = now.rules.find((r) => r.id === 'R1')!;
    const old = before.rules.find((r) => r.id === 'R1')!;
    // I giorni dei farmaci e della specialistica restano; si aggiunge il termine dei presidi, vuoto.
    expect(r1.values).toEqual({ ...old.values, devicesValidityDays: null });
    expect(r1.behavior).toBe(old.behavior);
    const titles = r1.sources.map((x) => x.title);
    for (const x of old.sources) expect(titles).toContain(x.title);
    expect(r1.toComplete.join(' ')).toMatch(
      /^Termine della ricetta dei presidi: nessuna fonte letta/,
    );
    expect(now.valuesSource).toMatch(
      /dalla 2026-12-04\.1 .*\(D345\); le altre regole come nella 2026-12-03\.5$/,
    );
  });

  it('dalla 2026-12-07.1 le fonti nominano il produttore del programma al posto della persona che ha fatto la scelta: stesse regole, stessi valori, stesse decisioni della 2026-12-04.1 (D394)', () => {
    const all = loadRulesets();
    const before = all.find((r) => r.version === '2026-12-04.1')!;
    const now = all.find((r) => r.version === '2026-12-07.1')!;
    expect(now.effectiveFrom).toBe('2026-12-07');
    const named = (title: string) =>
      title
        .replace(/^Scelta di Simone del /, 'Scelta del produttore del programma, del ')
        .replace(/^Richiesta di Simone del /, 'Richiesta del produttore del programma, del ');
    expect(now.rules).toEqual(
      before.rules.map((r) => ({
        ...r,
        sources: r.sources.map((s) => ({ ...s, title: named(s.title) })),
      })),
    );
    const titles = now.rules.flatMap((r) => r.sources.map((s) => s.title));
    expect(
      titles.filter((x) => x.startsWith('Scelta del produttore del programma, del ')),
    ).toHaveLength(10);
    expect(
      titles.filter((x) => x.startsWith('Richiesta del produttore del programma, del ')),
    ).toHaveLength(1);
    expect(now.valuesSource).toMatch(
      /dalla 2026-12-07\.1 .*\(D394\); le altre regole come nella 2026-12-04\.1$/,
    );
    expect(run(ctx({ date: '2026-12-07' })).rulesVersion).toBe('2026-12-07.1');
  });

  it('dalla 2026-12-07.1 nessuna fonte e nessuna provenienza nomina la persona che ha fatto la scelta, nelle versioni nazionali e nelle aggiunte delle regioni (D394)', () => {
    const later = [...loadRulesets(), ...loadRegionalRulesets()].filter(
      (r) => r.effectiveFrom >= '2026-12-07',
    );
    expect(later.length).toBeGreaterThanOrEqual(2);
    for (const r of later) {
      expect(r.valuesSource, r.version).not.toMatch(/Simone/);
      for (const x of r.rules)
        for (const s of x.sources ?? [])
          expect(s.title, `${r.version} ${x.id}`).not.toMatch(/Simone/);
    }
  });

  it('i giorni della ricetta specialistica di ogni regione non superano il termine nazionale, in ogni data in cui valgono insieme (D328)', () => {
    const national = loadRulesets();
    const regional = loadRegionalRulesets();
    expect(regional.length).toBeGreaterThan(0);
    for (const added of regional) {
      const dates = [
        added.effectiveFrom,
        ...national.map((n) => n.effectiveFrom).filter((d) => d > added.effectiveFrom),
      ];
      for (const date of dates) {
        const r1 = rulesetAt(date, national, added.region, [added]).rules.find(
          (r) => r.id === 'R1',
        )!;
        const max = r1.values.specialistMaxDays;
        if (max === undefined || max === null) continue;
        for (const key of ['specialistFirstAccessDays', 'specialistOtherAccessDays']) {
          const days = r1.values[key];
          if (days !== undefined && days !== null)
            expect(days, `${added.region}@${added.version} ${date} ${key}`).toBeLessThanOrEqual(
              max,
            );
        }
      }
    }
  });

  it('ogni regola ha una fonte; le regole che bloccano hanno valori non vuoti', () => {
    for (const r of ruleset!.rules) {
      expect(r.sources.length, r.id).toBeGreaterThan(0);
      for (const v of Object.values(r.values)) expect(v, r.id).not.toBeNull();
    }
  });

  it('R12 è fuori perimetro, come dicono i requisiti', () => {
    expect(ruleset!.rules.find((r) => r.id === 'R12')!.status).toBe('out_of_scope');
  });

  it('i valori sono quelli della tabella dei requisiti', () => {
    const v = (id: string) => ruleset!.rules.find((r) => r.id === id)!.values;
    expect(v('R1')).toEqual({ validityDays: 30 });
    expect(v('R2')).toEqual({ maxPacks: 2 });
    expect(v('R3')).toEqual({ maxPacks: 6 });
    expect(v('R4')).toEqual({ maxPacks: 6, minTreatmentMonths: 6, maxTherapyDays: 180 });
    expect(v('R5')).toEqual({ expiryWarningDays: 30 });
    expect(v('R11')).toEqual({ coverageThreshold: 0.8 });
  });

  it('si usa la versione in vigore alla data della ricetta', () => {
    // A parità di data vale la versione con il numero più alto.
    expect(rulesetAt('2026-11-18').version).toBe('2026-11-18.3');
    expect(() => rulesetAt('2026-11-17')).toThrow(/Nessuna versione/);
    const later = { ...ruleset!, version: '2027-01-01.1', effectiveFrom: '2027-01-01' };
    expect(rulesetAt('2026-12-31', [ruleset!, later]).version).toBe('2026-11-18.1');
    expect(rulesetAt('2027-01-01', [ruleset!, later]).version).toBe('2027-01-01.1');
  });

  it('la versione usata resta nel risultato', () => {
    expect(run(ctx()).rulesVersion).toBe('2026-11-18.3');
  });
});

describe('R1 · validità di 30 giorni', () => {
  it('indica fino a quando vale, contando il giorno di compilazione', () => {
    expect(of(ctx(), 'R1')[0]!.message).toContain('17/12/2026');
  });
  it('non riguarda la ricetta bianca', () => {
    expect(of(ctx({ prescription: { kind: 'white' } }), 'R1')).toHaveLength(0);
  });
});

describe('R1 · termine nazionale della ricetta specialistica (DM 7/8/2026, art. 5, comma 4; D328)', () => {
  const specialist = (accessType: 'first' | 'subsequent' | null, date = '2026-12-03') =>
    of(ctx({ date, prescription: { kind: 'specialist_ssn', accessType } }), 'R1');

  it('senza i termini della regione la specialistica vale 180 giorni per ogni accesso, con la fonte del decreto', () => {
    for (const type of ['first', 'subsequent', null] as const) {
      const [issue, ...rest] = specialist(type);
      expect(rest, String(type)).toEqual([]);
      expect(issue!.severity).toBe('info');
      expect(issue!.message, String(type)).toBe(
        'La ricetta vale 180 giorni, fino al 31/05/2027 compreso; se la prestazione si prenota è il termine per prenotare, e la ricetta prenotata in tempo vale fino all’erogazione',
      );
      expect(issue!.source).toMatch(/^Decreto del Ministro della salute 7 agosto 2026/);
    }
  });

  it('la ricetta dei farmaci resta a 30 giorni, con la fonte di prima', () => {
    const [issue] = of(ctx({ date: '2026-12-03' }), 'R1');
    expect(issue!.message).toBe('La ricetta vale 30 giorni: fino al 01/01/2027 compreso');
    expect(issue!.source).toBe('Tabella AIFA di classificazione dei medicinali');
  });

  it('la ricetta dei presidi non prende più i 30 giorni dei farmaci: termine da completare (D345)', () => {
    const devices = (date: string) => of(ctx({ date, prescription: { kind: 'devices' } }), 'R1');
    expect(devices('2026-12-04')).toEqual([]);
    expect(run(ctx({ date: '2026-12-04' })).rulesVersion).toBe('2026-12-04.1');
    // La ricetta dei farmaci resta come prima, con la sua fonte.
    expect(of(ctx({ date: '2026-12-04' }), 'R1')[0]!.message).toBe(
      'La ricetta vale 30 giorni: fino al 02/01/2027 compreso',
    );
    // Con le versioni di prima i presidi avevano i giorni dei farmaci.
    expect(devices('2026-12-03')[0]!.message).toBe(
      'La ricetta vale 30 giorni: fino al 01/01/2027 compreso',
    );
  });

  it('con le versioni di prima la specialistica di una regione senza termini valeva 30 giorni', () => {
    expect(specialist('first', '2026-12-02')[0]!.message).toBe(
      'La ricetta vale 30 giorni: fino al 31/12/2026 compreso',
    );
  });

  it('il promemoria prende il termine nazionale dalla versione in vigore', () => {
    expect(specialistValidityDays('2026-12-03', 'first')).toBe(180);
    expect(specialistValidityDays('2026-12-03', 'subsequent')).toBe(180);
    expect(specialistValidityDays('2026-12-02', 'first')).toBeNull();
  });
});

describe('R2, R3, R4 · confezioni per ricetta', () => {
  it('2 confezioni passano, 3 bloccano e propongono di dividere', () => {
    expect(blocks(ctx({ prescription: { lines: [line({ quantity: 2 })] } }), 'R2')).toBe(false);
    const c = ctx({ prescription: { lines: [line({ quantity: 3 })] } });
    expect(blocks(c, 'R2')).toBe(true);
    expect(of(c, 'R2')[0]!.message).toMatch(/Dividi in 2 ricette/);
  });
  it('il limite conta tutte le righe della ricetta', () => {
    const c = ctx({ prescription: { lines: [line({ id: 'a' }), line({ id: 'b', quantity: 2 })] } });
    expect(blocks(c, 'R2')).toBe(true);
  });
  it('R3: antibiotici monodose da iniettare fino a 6, non 7 (dalla 2026-12-08.1, D402)', () => {
    const facts = {
      atc: 'J01DD04',
      form: 'Polvere per soluzione iniettabile',
      containersPerPack: 1,
    };
    const at = (quantity: number) =>
      ctx({ date: '2026-12-08', facts, prescription: { lines: [line({ quantity })] } });
    expect(run(at(6)).blocking).toHaveLength(0);
    expect(blocks(at(7), 'R3')).toBe(true);
  });

  const chronic = (startOn: string, unitsPerDay = 1) =>
    line({
      quantity: 6,
      therapy: {
        id: 't1',
        kind: 'chronic',
        startOn,
        unitsPerDay,
        multiPrescription: true,
        therapeuticPlanId: null,
      },
    });
  const r4 = (l: LineContext, unitsPerPack = 28, exemption = true) =>
    ctx({
      facts: { unitsPerPack },
      prescription: { lines: [l], exemptionCode: exemption ? '0A31' : null },
      exemptions: [{ code: '0A31', validFrom: '2020-01-01', validTo: null }],
    });

  it('R4: cronica da almeno 6 mesi, con esenzione e entro 180 giorni: fino a 6', () => {
    expect(run(r4(chronic('2026-05-18'))).blocking).toHaveLength(0);
  });
  it('R4: 7 confezioni bloccano anche con tutte le condizioni', () => {
    // Due unità al giorno: 7 × 28 / 2 = 98 giorni, entro i 180; supera solo il limite di 6.
    const c = r4({ ...chronic('2026-05-18', 2), quantity: 7 });
    expect(blocks(c, 'R4')).toBe(true);
  });
  it('R4: in trattamento da meno di 6 mesi resta il limite di 2', () => {
    const c = r4(chronic('2026-05-19'));
    expect(blocks(c, 'R2')).toBe(true);
    expect(of(c, 'R2')[0]!.message).toMatch(/almeno 6 mesi/);
  });
  it('R4: oltre 180 giorni di terapia resta il limite di 2', () => {
    // 6 confezioni da 28 unità, mezza unità al giorno: 336 giorni.
    expect(blocks(r4(chronic('2026-01-01', 0.5)), 'R2')).toBe(true);
  });
  it('R4: senza esenzione valida o senza «Multiprescrizione» resta il limite di 2', () => {
    expect(blocks(r4(chronic('2026-01-01'), 28, false), 'R2')).toBe(true);
    const noMulti = chronic('2026-01-01');
    noMulti.therapy!.multiPrescription = false;
    expect(of(r4(noMulti), 'R2')[0]!.message).toMatch(/Multiprescrizione/);
  });
  it('R4: senza unità per confezione (banca dati) i giorni non si calcolano: limite di 2', () => {
    const c = ctx({
      facts: {},
      prescription: { lines: [chronic('2026-01-01')], exemptionCode: '0A31' },
      exemptions: [{ code: '0A31', validFrom: '2020-01-01', validTo: null }],
    });
    expect(of(c, 'R2')[0]!.message).toMatch(/unità per confezione/);
  });
});

describe('R5, R6 · piano terapeutico', () => {
  const plan = (expiresOn: string, packsAuthorized: number | null = null) => ({
    id: 'pt1',
    drugAic: 'AIC-PROVA-1',
    activeIngredient: null,
    grantedOn: '2026-01-01',
    expiresOn,
    packsAuthorized,
  });

  it('farmaco con piano obbligatorio e piano assente: blocca la ricetta SSN', () => {
    expect(blocks(ctx({ facts: { requiresPlan: true } }), 'R5')).toBe(true);
  });
  it('piano che scade oggi: vale, con l’avviso della scadenza', () => {
    const c = ctx({ facts: { requiresPlan: true }, plans: [plan('2026-11-18')] });
    expect(blocks(c, 'R5')).toBe(false);
    expect(of(c, 'R5')[0]!.message).toMatch(/scade il 18\/11\/2026/);
  });
  it('piano scaduto ieri: blocca, con la data', () => {
    const c = ctx({ facts: { requiresPlan: true }, plans: [plan('2026-11-17')] });
    expect(of(c, 'R5')[0]!.message).toMatch(/scaduto il 17\/11\/2026/);
    expect(blocks(c, 'R5')).toBe(true);
  });
  it('avviso 30 giorni prima, non 31', () => {
    expect(
      of(ctx({ facts: { requiresPlan: true }, plans: [plan('2026-12-18')] }), 'R5'),
    ).toHaveLength(1);
    expect(
      of(ctx({ facts: { requiresPlan: true }, plans: [plan('2026-12-19')] }), 'R5'),
    ).toHaveLength(0);
  });
  it('senza banca dati vale il piano collegato alla terapia', () => {
    const l = line({
      therapy: {
        id: 't',
        kind: 'chronic',
        startOn: '2026-01-01',
        unitsPerDay: 1,
        multiPrescription: false,
        therapeuticPlanId: 'pt1',
      },
    });
    expect(blocks(ctx({ prescription: { lines: [l] }, plans: [plan('2026-11-01')] }), 'R5')).toBe(
      true,
    );
  });
  it('sulla ricetta bianca non blocca', () => {
    expect(
      blocks(ctx({ facts: { requiresPlan: true }, prescription: { kind: 'white' } }), 'R5'),
    ).toBe(false);
  });
  it('R6: oltre le confezioni del piano blocca e mostra il residuo', () => {
    const sent = [
      {
        therapyId: null,
        drugAic: 'AIC-PROVA-1',
        activeIngredient: null,
        quantity: 3,
        sentOn: '2026-10-01',
      },
    ];
    const base = { facts: { requiresPlan: true }, plans: [plan('2027-01-01', 4)], sentLines: sent };
    expect(blocks(ctx({ ...base, prescription: { lines: [line({ quantity: 1 })] } }), 'R6')).toBe(
      false,
    );
    const over = ctx({ ...base, prescription: { lines: [line({ quantity: 2 })] } });
    expect(of(over, 'R6')[0]!.message).toMatch(/residuo 1/);
  });

  // Ricette fatte con altri programmi (D176), importate: senza terapia collegata.
  const other = (extra: Partial<SentLineContext> = {}): SentLineContext => ({
    therapyId: null,
    drugAic: 'AIC-PROVA-1',
    activeIngredient: null,
    quantity: 2,
    sentOn: '2026-10-15',
    otherProgram: { name: 'Programma di prova' },
    ...extra,
  });

  it('R6 dalla versione del 19/11/2026: le ricette di altri programmi contano, e il messaggio lo dice', () => {
    const sent = [
      {
        therapyId: null,
        drugAic: 'AIC-PROVA-1',
        activeIngredient: null,
        quantity: 1,
        sentOn: '2026-10-01',
      },
      other(),
    ];
    const c = ctx({
      date: '2026-11-25',
      facts: { requiresPlan: true },
      plans: [plan('2027-01-01', 4)],
      sentLines: sent,
      prescription: { lines: [line({ quantity: 2 })] },
    });
    // In vigore il 25/11/2026: la 2026-11-25.2, con R6 come nella 2026-11-19.1 (D181).
    expect(run(c).rulesVersion).toBe('2026-11-25.2');
    expect(blocks(c, 'R6')).toBe(true);
    expect(of(c, 'R6')[0]!.message).toBe(
      'Farmaco di prova 5 mg: il piano autorizza 4 confezioni, già prescritte 3, di cui 2 con un altro programma; residuo 1',
    );
    // Stesso principio attivo scritto diversamente: è lo stesso farmaco.
    const byIngredient = ctx({
      date: '2026-11-25',
      facts: { requiresPlan: true },
      plans: [{ ...plan('2027-01-01', 4), drugAic: null, activeIngredient: 'principio di prova' }],
      sentLines: [
        other({ drugAic: 'AIC-ALTRO', activeIngredient: ' Principio  di PROVA ', quantity: 3 }),
      ],
      prescription: { lines: [line({ quantity: 2 })] },
    });
    expect(of(byIngredient, 'R6')[0]!.message).toMatch(
      /già prescritte 3, di cui 3 con un altro programma; residuo 1/,
    );
  });

  it('R6 con le versioni di prima: le ricette di altri programmi non contano', () => {
    const c = ctx({
      date: '2026-11-18',
      facts: { requiresPlan: true },
      plans: [plan('2027-01-01', 4)],
      sentLines: [other({ quantity: 3 })],
      prescription: { lines: [line({ quantity: 2 })] },
    });
    expect(run(c).rulesVersion).toBe('2026-11-18.3');
    expect(of(c, 'R6')).toEqual([]);
  });

  it('R6: una ricetta di un altro programma senza confezioni non si conta, e lo si dice', () => {
    const c = ctx({
      date: '2026-11-25',
      facts: { requiresPlan: true },
      plans: [plan('2027-01-01', 4)],
      sentLines: [other({ quantity: null })],
      prescription: { lines: [line({ quantity: 1 })] },
    });
    expect(blocks(c, 'R6')).toBe(false);
    const [info] = of(c, 'R6');
    expect(info!.severity).toBe('info');
    expect(info!.message).toBe(
      'Farmaco di prova 5 mg: la ricetta del 15/10/2026 fatta con un altro programma (Programma di prova) non dice quante confezioni: il residuo del piano non la conta',
    );
  });
});

describe('R7 · nota AIFA', () => {
  it('nota non confermata: blocca e chiede la conferma', () => {
    const c = ctx({ prescription: { lines: [line({ aifaNote: '13' })] } });
    expect(of(c, 'R7')[0]!.needs).toBe('aifa_confirmation');
    expect(blocks(c, 'R7')).toBe(true);
  });
  it('nota confermata dal medico: passa e la conferma resta nel risultato', () => {
    const c = ctx({
      prescription: { lines: [line({ aifaNote: '13' })] },
      confirmedAifaNotes: new Set(['l1']),
    });
    expect(blocks(c, 'R7')).toBe(false);
    expect(run(c).confirmedAifaNotes).toEqual(['l1']);
  });
  it('vale anche la nota della banca dati', () => {
    expect(blocks(ctx({ facts: { aifaNote: '79' } }), 'R7')).toBe(true);
  });
});

describe('R26 · nota AIFA abolita o fuori dall’elenco delle note AIFA (D326)', () => {
  // La R26 c'è dalla versione 2026-12-03.1: le ricette di quel giorno in poi.
  const on = (aifaNote: string | null, extra: Parameters<typeof ctx>[0] = {}) =>
    ctx({ date: '2026-12-03', prescription: { lines: [line({ aifaNote })] }, ...extra });

  it('nota abolita: informa con le parole dell’elenco, senza fermare; la R7 resta', () => {
    const c = on('01');
    const [issue] = of(c, 'R26');
    expect(issue!.severity).toBe('info');
    expect(issue!.message).toBe(
      'Farmaco di prova 5 mg: la nota AIFA 01 è abolita secondo l’elenco delle note AIFA: controlla la nota della riga',
    );
    expect(issue!.source).toMatch(/^AIFA, «Elenco Note AIFA», letto il 3\/12\/2026/);
    expect(blocks(c, 'R26')).toBe(false);
    expect(blocks(c, 'R7')).toBe(true);
    // Le versioni del 3/12/2026: R26 c'è dalla 2026-12-03.1.
    expect(run(c).rulesVersion).toMatch(/^2026-12-03\./);
  });

  it('nota in vigore, scritta in tanti modi: niente', () => {
    for (const n of ['13', 'Nota 13', 'nota 013', ' 79 ', 'N01', 'n01', 'Nota N01', '100'])
      expect(of(on(n), 'R26'), n).toEqual([]);
  });

  it('nota che l’elenco non ha: informa che non c’è', () => {
    expect(of(on('Nota 200'), 'R26')[0]!.message).toBe(
      'Farmaco di prova 5 mg: la nota AIFA Nota 200 non è nell’elenco delle note AIFA: controlla la nota della riga',
    );
    // «N1» non è la N01, e la nota 01 abolita non è la N01 in vigore.
    expect(of(on('N1'), 'R26')).toHaveLength(1);
  });

  it('vale anche la nota della banca dati; più note nello stesso campo si guardano una per una', () => {
    expect(of(on(null, { facts: { aifaNote: '48' } }), 'R26')[0]!.message).toMatch(
      /la nota AIFA 48 è abolita/,
    );
    const two = of(on('13, 48'), 'R26');
    expect(two.map((i) => i.message)).toEqual([
      'Farmaco di prova 5 mg: la nota AIFA 48 è abolita secondo l’elenco delle note AIFA: controlla la nota della riga',
    ]);
    expect(of(on('4/48'), 'R26')).toHaveLength(2);
    expect(of(on('13 - 79'), 'R26')).toEqual([]);
  });

  it('senza nota, sulla ricetta bianca e con le versioni di prima: niente', () => {
    expect(of(on(null), 'R26')).toEqual([]);
    expect(
      of(on('01', { prescription: { kind: 'white', lines: [line({ aifaNote: '01' })] } }), 'R26'),
    ).toEqual([]);
    const before = ctx({ date: '2026-12-02', prescription: { lines: [line({ aifaNote: '01' })] } });
    expect(of(before, 'R26')).toEqual([]);
    expect(run(before).rulesVersion).toBe('2026-12-02.1');
  });
});

describe('R8 · classe e regime di fornitura', () => {
  it('farmaco non in banca dati: non verificabile, senza bloccare', () => {
    const i = of(ctx(), 'R8');
    expect(i[0]!.severity).toBe('info');
  });
  it('non a carico del SSN o non prescrivibile dal medico di famiglia: blocca', () => {
    expect(blocks(ctx({ facts: { reimbursableSsn: false } }), 'R8')).toBe(true);
    expect(blocks(ctx({ facts: { reimbursableSsn: true, mmgPrescribable: false } }), 'R8')).toBe(
      true,
    );
    expect(blocks(ctx({ facts: { reimbursableSsn: true, mmgPrescribable: true } }), 'R8')).toBe(
      false,
    );
  });
  it('fuori dagli elenchi di classe A e H in vigore: informa, senza bloccare (D59, D261)', () => {
    const i = of(ctx({ facts: { listedClass: null } }), 'R8');
    expect(i).toEqual([
      expect.objectContaining({
        severity: 'info',
        lineId: 'l1',
        message: expect.stringMatching(
          /: non è negli elenchi AIFA dei farmaci di classe A e H in vigore; la banca dati non dice se è a carico del SSN\. Se non lo è, si prescrive su ricetta bianca$/,
        ),
      }),
    ]);
    expect(blocks(ctx({ facts: { listedClass: null } }), 'R8')).toBe(false);
    // Classe A o H negli elenchi, o nessun elenco in vigore: niente da dire.
    expect(of(ctx({ facts: { listedClass: 'A', reimbursableSsn: true } }), 'R8')).toEqual([]);
    expect(of(ctx({ facts: { listedClass: 'H' } }), 'R8')).toEqual([]);
    expect(of(ctx({ facts: {} }), 'R8')).toEqual([]);
    // Sulla ricetta bianca la R8 non guarda la classe.
    expect(
      of(ctx({ prescription: { kind: 'white' }, facts: { listedClass: null } }), 'R8'),
    ).toEqual([]);
  });
});

describe('R9 · esenzione valida', () => {
  const ex = (validTo: string | null) => [{ code: '048', validFrom: '2026-01-01', validTo }];
  it('valida fino a oggi: passa; scaduta ieri: blocca', () => {
    expect(
      blocks(ctx({ prescription: { exemptionCode: '048' }, exemptions: ex('2026-11-18') }), 'R9'),
    ).toBe(false);
    const c = ctx({ prescription: { exemptionCode: '048' }, exemptions: ex('2026-11-17') });
    expect(of(c, 'R9')[0]!.message).toMatch(/scaduta il 17\/11\/2026/);
  });
  it('non registrata per il paziente o inesistente nel catalogo: blocca', () => {
    expect(of(ctx({ prescription: { exemptionCode: '048' } }), 'R9')[0]!.message).toMatch(
      /non è registrata/,
    );
    const c = ctx({
      prescription: { exemptionCode: 'XXX' },
      exemptions: [{ code: 'XXX', validFrom: '2020-01-01', validTo: null }],
      exemptionExists: () => false,
    });
    expect(of(c, 'R9')[0]!.message).toMatch(/non esiste/);
  });
});

describe('R10 · controlli formali', () => {
  it('codice fiscale non valido: blocca', () => {
    const c = ctx();
    c.patient.fiscalCode = `${CF.slice(0, 15)}${CF[15] === 'A' ? 'B' : 'A'}`;
    expect(blocks(c, 'R10')).toBe(true);
  });
  it('quantità zero o riga di specialistica senza codice: blocca', () => {
    expect(blocks(ctx({ prescription: { lines: [line({ quantity: 0 })] } }), 'R10')).toBe(true);
    const spec = ctx({
      prescription: {
        kind: 'specialist_ssn',
        accessType: 'subsequent',
        diagnosticQuestion: 'Controllo',
        lines: [line({ serviceCode: null })],
      },
    });
    expect(blocks(spec, 'R10')).toBe(true);
  });
});

describe('R10 e R18 · i due codici della specialistica (D154)', () => {
  // Sistema TS, prescrizione (8/7/2026): codProdPrest (nomenclatore) e codCatalogoPrescr
  // (catalogo regionale) obbligatori; il Sistema TS controlla la coppia sul catalogo della Regione.
  const catalog = new Map([['90271.0', { nationalCode: '90.27.1' }]]);
  const spec = (extra: Partial<LineContext>, over: Partial<RuleContext> = {}) =>
    ctx({
      prescription: {
        kind: 'specialist_ssn',
        accessType: 'subsequent',
        diagnosticQuestion: 'Controllo',
        lines: [line({ drugAic: null, drugName: null, activeIngredient: null, ...extra })],
      },
      serviceCatalog: (code) => catalog.get(code) ?? null,
      ...over,
    });

  it('dal catalogo in uso il codice del nomenclatore si ricava: niente blocco', () => {
    expect(blocks(spec({ serviceCode: '90271.0' }), 'R10')).toBe(false);
    expect(of(spec({ serviceCode: '90271.0' }), 'R18')).toEqual([]);
  });

  it('codice del nomenclatore diverso da quello del catalogo: blocca', () => {
    const c = spec({ serviceCode: '90271.0', serviceNationalCode: '90.27.2' });
    expect(blocks(c, 'R10')).toBe(true);
    expect(of(c, 'R10')[0]!.message).toMatch(
      /non corrisponde a quello del catalogo in uso \(90\.27\.1\)/,
    );
    // Punti e spazi non contano.
    expect(blocks(spec({ serviceCode: '90271.0', serviceNationalCode: '90271' }), 'R10')).toBe(
      false,
    );
  });

  it('codice scritto a mano, fuori dal catalogo in uso: R10 vuole il codice del nomenclatore', () => {
    expect(blocks(spec({ serviceCode: '99999.9' }), 'R10')).toBe(true);
    expect(blocks(spec({ serviceCode: '99999.9', serviceNationalCode: '99.99.9' }), 'R10')).toBe(
      false,
    );
  });

  it('R18: fuori dal catalogo in uso avvisa e chiede un motivo; con il motivo lo registra', () => {
    const manual = { serviceCode: '99999.9', serviceNationalCode: '99.99.9' };
    const warn = of(spec(manual), 'R18');
    expect(warn).toHaveLength(1);
    expect(warn[0]).toMatchObject({ severity: 'warn', needs: 'reason' });
    expect(blocks(spec(manual), 'R18')).toBe(true);
    const ok = spec(manual, {
      reasons: { R18: 'Codice nuovo, catalogo del programma non ancora aggiornato' },
    });
    expect(blocks(ok, 'R18')).toBe(false);
    expect(of(ok, 'R18')[0]!.message).toMatch(/motivo registrato: Codice nuovo/);
  });

  it('senza un catalogo importato R18 tace e R10 vuole il codice sulla riga', () => {
    const none = spec({ serviceCode: '90271.0' }, { serviceCatalog: undefined });
    expect(of(none, 'R18')).toEqual([]);
    expect(blocks(none, 'R10')).toBe(true);
  });

  it('le ricette controllate con la versione precedente restano com’erano', () => {
    const before = rulesetAt(
      '2026-11-18',
      loadRulesets().filter((r) => r.version !== '2026-11-18.3'),
    );
    expect(before.rules.some((r) => r.id === 'R18')).toBe(false);
    expect(before.rules.find((r) => r.id === 'R10')!.values).toEqual({});
  });
});

describe('R11 · contatore delle confezioni (esempio dei requisiti)', () => {
  // 28 compresse, una al giorno, ricetta del 21/10: copre fino al 17/11 compreso. Nel 2027,
  // perché questa versione delle regole vale dal 18/11/2026 (ottobre ha 31 giorni in entrambi).
  const therapy = {
    id: 't1',
    kind: 'chronic' as const,
    startOn: '2026-01-01',
    unitsPerDay: 1,
    multiPrescription: false,
    therapeuticPlanId: null,
  };
  const at = (date: string, reasons: Record<string, string> = {}) =>
    ctx({
      date,
      facts: { unitsPerPack: 28 },
      prescription: { lines: [line({ therapy })] },
      sentLines: [
        {
          therapyId: 't1',
          drugAic: 'AIC-PROVA-1',
          activeIngredient: null,
          quantity: 1,
          sentOn: '2027-10-21',
        },
      ],
      reasons,
    });

  it('in anticipo (prima dell’80% della copertura): informa, senza chiedere un motivo', () => {
    const issue = of(at('2027-11-11'), 'R11')[0]!;
    expect(issue.severity).toBe('info');
    expect(issue.needs).toBeUndefined();
    expect(issue.message).toMatch(/copre fino al 17\/11\/2027 compreso/);
    expect(run(at('2027-11-11')).blocking.filter((i) => i.ruleId === 'R11')).toHaveLength(0);
  });
  it('al giorno 22 (sotto 22,4) informa; al giorno 23 no', () => {
    expect(of(at('2027-11-12'), 'R11')).toHaveLength(1);
    expect(of(at('2027-11-13'), 'R11')).toHaveLength(0);
  });
  it('se il medico scrive un motivo, resta registrato', () => {
    const r = run(at('2027-11-11', { R11: 'Partenza per un viaggio' }));
    expect(r.reasonsUsed).toEqual({ R11: 'Partenza per un viaggio' });
  });
  it('dal 19/11/2026 conta anche una ricetta più recente fatta con un altro programma (D181)', () => {
    const c = ctx({
      date: '2027-11-11',
      facts: { unitsPerPack: 28 },
      prescription: { lines: [line({ therapy })] },
      sentLines: [
        {
          therapyId: 't1',
          drugAic: 'AIC-PROVA-1',
          activeIngredient: null,
          quantity: 1,
          sentOn: '2027-09-01',
        },
        {
          therapyId: null,
          drugAic: 'AIC-PROVA-1',
          activeIngredient: null,
          quantity: 1,
          sentOn: '2027-10-21',
          otherProgram: { name: null },
        },
      ],
    });
    const [issue] = of(c, 'R11');
    expect(issue!.severity).toBe('info');
    expect(issue!.message).toBe(
      'Farmaco di prova 5 mg: la ricetta del 21/10/2027, fatta con un altro programma, copre fino al 17/11/2027 compreso',
    );
    // Con la versione di prima conta solo la ricetta di questo programma, che copre fino al 28/9.
    const v3 = loadRulesets().find((r) => r.version === '2026-11-18.3')!;
    expect(checkPrescription(c, [v3]).issues.filter((i) => i.ruleId === 'R11')).toEqual([]);
  });
  it('una ricetta di un altro programma senza confezioni: il contatore non la conta, e lo dice', () => {
    const c = ctx({
      date: '2027-11-11',
      facts: { unitsPerPack: 28 },
      prescription: { lines: [line({ therapy })] },
      sentLines: [
        {
          therapyId: null,
          drugAic: null,
          activeIngredient: 'Principio di prova',
          quantity: null,
          sentOn: '2027-11-01',
          otherProgram: { name: 'Programma di prova' },
        },
      ],
    });
    expect(of(c, 'R11').map((i) => [i.severity, i.message])).toEqual([
      [
        'info',
        'Farmaco di prova 5 mg: la ricetta del 01/11/2027 fatta con un altro programma (Programma di prova) non dice quante confezioni: il contatore non la conta',
      ],
    ]);
  });
  it('con la versione .1 (avviso) il motivo era obbligatorio: le ricette di allora restano verificabili', () => {
    const [v1] = loadRulesets();
    const r = checkPrescription(at('2027-11-11'), [v1!]);
    expect(r.rulesVersion).toBe('2026-11-18.1');
    expect(r.blocking.find((i) => i.ruleId === 'R11')?.needs).toBe('reason');
  });
});

describe('R12 · fuori perimetro', () => {
  it('nessun giudizio su dosi, interazioni o allergie', () => {
    expect(of(ctx({ prescription: { lines: [line({ quantity: 1 })] } }), 'R12')).toHaveLength(0);
  });
});

describe('R13 · principio attivo e non sostituibilità', () => {
  it('non sostituibile senza motivazione: blocca; con motivazione passa', () => {
    expect(
      blocks(ctx({ prescription: { lines: [line({ notSubstitutable: true })] } }), 'R13'),
    ).toBe(true);
    expect(
      blocks(
        ctx({
          prescription: {
            lines: [
              line({
                notSubstitutable: true,
                notSubstitutableReason: 'Intolleranza a un eccipiente',
              }),
            ],
          },
        }),
        'R13',
      ),
    ).toBe(false);
  });
  it('senza principio attivo: blocca', () => {
    expect(
      blocks(ctx({ prescription: { lines: [line({ activeIngredient: null })] } }), 'R13'),
    ).toBe(true);
  });

  describe('dalla 2026-11-25.1: il codice della motivazione delle linee guida del Sistema TS', () => {
    const at = (extra: Partial<LineContext>) =>
      ctx({
        date: '2026-11-25',
        prescription: { lines: [line({ notSubstitutable: true, ...extra })] },
      });
    const messages = (c: RuleContext) => of(c, 'R13').map((i) => i.message);

    it('i quattro codici, con la loro descrizione, solo dalla versione nuova', () => {
      expect(substitutionReasons('2026-11-25').map((r) => r.code)).toEqual(['1', '2', '3', '4']);
      expect(substitutionReasons('2026-11-25')[1]!.label).toBe(
        'Obiettive difficoltà di assunzione',
      );
      expect(substitutionReasons('2026-11-24')).toEqual([]);
    });
    it('con il codice e l’AIC passa, anche senza il testo', () => {
      for (const code of ['1', '2', '3', '4'])
        expect(blocks(at({ notSubstitutableCode: code }), 'R13')).toBe(false);
    });
    it('senza codice blocca, anche con il testo', () => {
      const c = at({ notSubstitutableReason: 'Intolleranza a un eccipiente' });
      expect(blocks(c, 'R13')).toBe(true);
      expect(messages(c).join(' ')).toMatch(/codice della motivazione \(1, 2, 3, 4\)/);
    });
    it('con un codice che non è nelle linee guida blocca', () => {
      const c = at({ notSubstitutableCode: '7' });
      expect(blocks(c, 'R13')).toBe(true);
      expect(messages(c).join(' ')).toMatch(/«7» non è fra quelli/);
    });
    it('per principio attivo, o senza AIC, la non sostituibilità non vale: blocca', () => {
      const pa = at({ notSubstitutableCode: '1', byActiveIngredient: true });
      expect(messages(pa).join(' ')).toMatch(/non per una prescrizione per principio attivo/);
      expect(blocks(at({ notSubstitutableCode: '1', drugAic: null }), 'R13')).toBe(true);
    });
    it('senza la clausola il codice non serve', () => {
      expect(
        blocks(
          ctx({
            date: '2026-11-25',
            prescription: { lines: [line({ byActiveIngredient: true })] },
          }),
          'R13',
        ),
      ).toBe(false);
    });
    it('prima della versione nuova vale ancora la motivazione scritta', () => {
      const old = (extra: Partial<LineContext>) =>
        ctx({
          date: '2026-11-24',
          prescription: { lines: [line({ notSubstitutable: true, ...extra })] },
        });
      expect(blocks(old({ notSubstitutableReason: 'Intolleranza a un eccipiente' }), 'R13')).toBe(
        false,
      );
      expect(blocks(old({ notSubstitutableCode: '1' }), 'R13')).toBe(true);
    });
  });
});

describe('R14 · ricetta specialistica', () => {
  const spec = (p: Partial<RuleContext['prescription']>) =>
    ctx({ prescription: { kind: 'specialist_ssn', lines: [line({ serviceCode: '89.7' })], ...p } });
  it('tipo di accesso, priorità per il primo accesso e quesito', () => {
    expect(blocks(spec({ diagnosticQuestion: 'Controllo' }), 'R14')).toBe(true);
    expect(blocks(spec({ accessType: 'first', diagnosticQuestion: 'Controllo' }), 'R14')).toBe(
      true,
    );
    expect(
      blocks(spec({ accessType: 'first', priority: 'P', diagnosticQuestion: 'Controllo' }), 'R14'),
    ).toBe(false);
    expect(blocks(spec({ accessType: 'subsequent', diagnosticQuestion: 'Controllo' }), 'R14')).toBe(
      false,
    );
    expect(blocks(spec({ accessType: 'subsequent', diagnosticQuestion: '  ' }), 'R14')).toBe(true);
  });
});

describe('R15, R16 · promemoria al paziente', () => {
  it('canale senza scelta registrata del paziente: blocca', () => {
    const c = ctx({
      prescription: { reminderChannel: 'email', reminderContact: 'lina.rota@example.org' },
    });
    expect(blocks(c, 'R15')).toBe(true);
  });
  it('canale scelto e registrato con recapito: passa; cartaceo: passa sempre', () => {
    const c = ctx({
      prescription: { reminderChannel: 'email', reminderContact: 'lina.rota@example.org' },
    });
    c.patient.reminderChannel = 'email';
    c.patient.reminderChannelChosenOn = '2026-01-10';
    expect(blocks(c, 'R15')).toBe(false);
    expect(blocks(ctx({ prescription: { reminderChannel: 'paper' } }), 'R15')).toBe(false);
  });
  it('R16: recapito di un delegato attivo sì, di uno revocato o di un estraneo no', () => {
    const delegate: RuleContext['delegations'][number] = {
      email: 'figlio@example.org',
      phone: null,
      validFrom: '2026-01-01',
      validTo: null,
      revokedOn: null,
    };
    const send = (to: string, d = [delegate]) =>
      ctx({ prescription: { reminderContact: to }, delegations: d });
    expect(blocks(send('figlio@example.org'), 'R16')).toBe(false);
    expect(
      blocks(send('figlio@example.org', [{ ...delegate, revokedOn: '2026-06-01' }]), 'R16'),
    ).toBe(true);
    expect(blocks(send('altro@example.org'), 'R16')).toBe(true);
    expect(blocks(send('Lina.Rota@example.org'), 'R16')).toBe(false);
  });
});

describe('blocchi spiegati (seconda fermata)', () => {
  it('R15 e R16 dicono perché bloccano, da quale norma e che cosa fare', () => {
    const c = ctx({
      prescription: { reminderChannel: 'email', reminderContact: 'estraneo@example.org' },
    });
    const r15 = of(c, 'R15');
    const r16 = of(c, 'R16')[0]!;
    expect(r15.length).toBeGreaterThan(0);
    for (const i of [...r15, r16]) expect(i.remedy).toMatch(/promemoria|recapito|delega/);
    expect(r15[0]!.source).toBe('DM MEF 25/03/2020 e norme successive');
    expect(r16.source).toMatch(/Privacy \(GDPR\)/);
  });
  it('ogni problema che blocca porta la fonte della sua regola', () => {
    const c = ctx({
      prescription: {
        reminderChannel: 'email',
        reminderContact: 'estraneo@example.org',
        lines: [line({ quantity: 3, activeIngredient: null, aifaNote: '13' })],
      },
    });
    const blocking = run(c).blocking;
    expect(blocking.length).toBeGreaterThan(3);
    for (const i of blocking) expect(i.source, i.ruleId).toBeTruthy();
  });
});

describe('R17 · voci dell’allegato 8 del DPCM LEA (D338)', () => {
  const VISIT = 'VISITA DI CONTROLLO necessaria al monitoraggio della malattia (* NOTA)';
  const BIOLOGIC = 'In trattamento con farmaci biologici, in aggiunta alle precedenti:';
  const annex: ExemptionServiceEntry[] = [
    { kind: 'visita_controllo', serviceCode: null, description: VISIT, condition: null },
    { kind: 'prestazione', serviceCode: '90.27.1', description: 'GLUCOSIO', condition: null },
    { kind: 'prestazione', serviceCode: '99.12.3', description: 'FARMACI', condition: BIOLOGIC },
  ];
  // Voci di un catalogo di prova: codici regionali inventati e codici del nomenclatore veri.
  const catalog: Record<string, ServiceCatalogEntry> = {
    'GLU.1': { nationalCode: '90.27.1', description: 'GLUCOSIO' },
    'VCV.1': { nationalCode: '89.01.6', description: 'VISITA CHIRURGICA VASCOLARE DI CONTROLLO' },
    'SEN.1': { nationalCode: '89.26.2', description: 'VISITA SENOLOGICA DI CONTROLLO' },
    'PVA.1': { nationalCode: '89.7A.1', description: 'PRIMA VISITA ANESTESIOLOGICA' },
    'BIO.1': { nationalCode: '99.12.3', description: 'SOMMINISTRAZIONE DI FARMACI' },
    'ECO.1': { nationalCode: '88.71.4', description: 'ECOGRAFIA DI PROVA' },
  };
  const spec = (
    code: string,
    serviceCodes: (string | Partial<LineContext>)[],
    list: readonly ExemptionServiceEntry[] | undefined = annex,
    date = '2026-12-03',
  ) =>
    ctx({
      date,
      prescription: {
        kind: 'specialist_ssn',
        accessType: 'subsequent',
        diagnosticQuestion: 'Controllo',
        exemptionCode: code,
        lines: serviceCodes.map((x, i) =>
          line({
            id: `r${i}`,
            drugAic: null,
            drugName: null,
            activeIngredient: null,
            ...(typeof x === 'string' ? { serviceCode: x } : x),
          }),
        ),
      },
      exemptions: [{ code, validFrom: '2026-01-01', validTo: null }],
      exemptionServices: (c) => (c === '013' ? list : undefined),
      serviceCatalog: (c) => catalog[c] ?? null,
    });

  it('passano la prestazione con il codice e le visite di controllo: codici 89.01 o «DI CONTROLLO» nel catalogo', () => {
    expect(of(spec('013', ['GLU.1', 'VCV.1', 'SEN.1']), 'R17')).toEqual([]);
  });

  it('una malattia della condizione usa le voci della condizione (013.250 → 013)', () => {
    expect(of(spec('013.250', ['GLU.1']), 'R17')).toEqual([]);
    const c = spec('013.250', ['GLU.1', 'ECO.1']);
    expect(blocks(c, 'R17')).toBe(true);
    expect(of(c, 'R17')).toEqual([
      expect.objectContaining({
        lineId: 'r1',
        message:
          "ECO.1: non è tra le prestazioni dell'esenzione 013.250. Spostala su una ricetta senza esenzione o usa un'altra esenzione valida",
      }),
    ]);
  });

  it('la prima visita non è la visita di controllo: blocca', () => {
    expect(blocks(spec('013', ['PVA.1']), 'R17')).toBe(true);
  });

  it('la prestazione con una condizione si segnala con la condizione, senza bloccare', () => {
    const c = spec('013', ['BIO.1']);
    expect(blocks(c, 'R17')).toBe(false);
    expect(of(c, 'R17')).toEqual([
      expect.objectContaining({
        severity: 'info',
        lineId: 'r0',
        message:
          'BIO.1: l’esenzione 013 la comprende solo «In trattamento con farmaci biologici, in aggiunta alle precedenti». Il programma non può verificarlo',
      }),
    ]);
  });

  it('la visita di controllo solo con una condizione (come nella 054): si segnala con le condizioni', () => {
    const visits: ExemptionServiceEntry[] = [
      {
        kind: 'visita_controllo',
        serviceCode: null,
        description: VISIT,
        condition: 'Nelle forme precoci:',
      },
      {
        kind: 'visita_controllo',
        serviceCode: null,
        description: VISIT,
        condition: 'Nelle forme evidenti:',
      },
    ];
    const [issue, ...rest] = of(spec('013', ['VCV.1'], visits), 'R17');
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ severity: 'info', lineId: 'r0' });
    expect(issue!.message).toBe(
      'VCV.1: l’esenzione 013 comprende la visita di controllo solo «Nelle forme precoci» o «Nelle forme evidenti». Il programma non può verificarlo',
    );
  });

  it('senza la descrizione del catalogo non si sa se è una visita di controllo: si segnala, senza bloccare', () => {
    const c = spec('013', [{ serviceCode: 'X.1', serviceNationalCode: '89.03' }]);
    expect(blocks(c, 'R17')).toBe(false);
    expect(of(c, 'R17')[0]!.message).toBe(
      'X.1: l’esenzione 013 comprende la visita di controllo, e il programma non sa se questa lo è. Il programma non può verificarlo',
    );
    // Con il codice del gruppo 89.01 è una visita di controllo anche senza il catalogo.
    expect(
      of(spec('013', [{ serviceCode: 'X.2', serviceNationalCode: '89.01.6' }]), 'R17'),
    ).toEqual([]);
  });

  it('le voci scritte senza codice non fermano la ricetta: si segnalano con il loro testo', () => {
    const open: ExemptionServiceEntry[] = [
      {
        kind: 'testo',
        serviceCode: null,
        description: 'LE PRESTAZIONI SANITARIE APPROPRIATE PER IL MONITORAGGIO DELLA MALATTIA',
        condition: null,
      },
      {
        kind: 'testo',
        serviceCode: null,
        description: 'EVENTUALI ULTERIORI PRESTAZIONI SPECIALISTICHE',
        condition: 'Limitatamente a specifiche esigenze cliniche esplicitamente documentate:',
      },
    ];
    const c = spec('013', ['ECO.1'], open);
    expect(blocks(c, 'R17')).toBe(false);
    expect(of(c, 'R17')[0]!.message).toBe(
      'ECO.1: l’esenzione 013 comprende anche «LE PRESTAZIONI SANITARIE APPROPRIATE PER IL MONITORAGGIO DELLA MALATTIA» o «Limitatamente a specifiche esigenze cliniche esplicitamente documentate: EVENTUALI ULTERIORI PRESTAZIONI SPECIALISTICHE», scritto senza codice. Il programma non può verificarlo',
    );
  });

  it('i codici si confrontano con i punti: 8977.5 non è 89.77.5', () => {
    const list: ExemptionServiceEntry[] = [
      { kind: 'prestazione', serviceCode: '89.77.5', description: 'PROVA', condition: null },
    ];
    expect(of(spec('013', [{ serviceCode: ' 89.77.5 ' }], list), 'R17')).toEqual([]);
    expect(blocks(spec('013', [{ serviceCode: '8977.5' }], list), 'R17')).toBe(true);
  });

  it('per le malattie rare non c’è un elenco (DM 279/2001, art. 6, comma 1): informa, senza bloccare', () => {
    const [issue, ...rest] = of(spec('RF0100', ['ECO.1'], undefined), 'R17');
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ severity: 'info' });
    expect(issue!.message).toBe(
      'Esenzione RF0100: per le malattie rare l’esente ha diritto alle prestazioni efficaci e appropriate per il trattamento e il monitoraggio della malattia (DM 279/2001, art. 6, comma 1), senza un elenco, quindi il programma non le controlla; la ricetta in esenzione non può portare altre prestazioni',
    );
  });

  it('prima della 2026-12-03.5 come prima: la visita di controllo senza codice blocca, le rare senza il testo nuovo', () => {
    const before = spec('013', ['GLU.1', 'VCV.1'], annex, '2026-12-02');
    expect(run(before).rulesVersion).toBe('2026-12-02.1');
    expect(of(before, 'R17').map((i) => i.lineId)).toEqual(['r0', 'r1']);
    expect(of(spec('013.250', ['GLU.1'], annex, '2026-12-02'), 'R17')[0]!.message).toMatch(
      /non ha l’elenco/,
    );
    expect(of(spec('RF0100', ['ECO.1'], undefined, '2026-12-02'), 'R17')[0]!.message).toMatch(
      /non ha l’elenco/,
    );
  });
});

describe('R17 · esenzione e prestazioni', () => {
  const spec = (services?: readonly ExemptionServiceEntry[]) =>
    ctx({
      prescription: {
        kind: 'specialist_ssn',
        accessType: 'subsequent',
        diagnosticQuestion: 'Controllo',
        exemptionCode: '013',
        lines: [
          line({ id: 'a', serviceCode: '90.27.1' }),
          line({ id: 'b', serviceCode: '88.71.4' }),
        ],
      },
      exemptions: [{ code: '013', validFrom: '2026-01-01', validTo: null }],
      exemptionServices: services ? () => services : undefined,
    });
  it('senza l’elenco delle prestazioni dell’esenzione: informa che il controllo non si fa, senza bloccare', () => {
    const [issue, ...rest] = of(spec(), 'R17');
    expect(rest).toEqual([]);
    expect(issue!.severity).toBe('info');
    expect(issue!.message).toBe(
      'Esenzione 013: il programma non ha l’elenco delle prestazioni di questa esenzione, quindi non le controlla; la ricetta in esenzione non può portare prestazioni che l’esenzione non copre',
    );
  });
  it('prestazione non coperta dall’esenzione: blocca e propone di spostarla', () => {
    const c = spec([
      { kind: 'prestazione', serviceCode: '90.27.1', description: null, condition: null },
    ]);
    const i = of(c, 'R17');
    expect(i).toHaveLength(1);
    expect(i[0]!.lineId).toBe('b');
    expect(i[0]!.message).toMatch(/Spostala/);
  });
});

describe('R19 e R20 · stato del paziente alla ricetta (D199)', () => {
  const withStatus = (
    status: 'active' | 'revoked' | 'deceased' | 'temporary',
    over: Partial<Omit<RuleContext, 'prescription' | 'patient'>> & {
      deceasedOn?: string | null;
    } = {},
  ) => {
    const { deceasedOn = null, ...rest } = over;
    const base = ctx({ date: '2026-11-20', ...rest });
    return { ...base, patient: { ...base.patient, status, deceasedOn } };
  };
  const choice = (chosenOn: string, expiresOn: string | null, endedOn: string | null = null) => ({
    chosenOn,
    expiresOn,
    endedOn,
  });

  it('in carico: nessun problema, con o senza scelte', () => {
    expect(of(withStatus('active'), 'R19')).toEqual([]);
    expect(of(withStatus('active'), 'R20')).toEqual([]);
    expect(
      of(withStatus('active', { choices: [choice('2020-01-01', '2021-01-01')] }), 'R20'),
    ).toEqual([]);
  });

  it('R19: deceduto, la ricetta non si fa, per ogni tipo di ricetta, con la data e il rimedio', () => {
    const dead = withStatus('deceased', { deceasedOn: '2026-11-17' });
    expect(blocks(dead, 'R19')).toBe(true);
    expect(of(dead, 'R19')[0]).toMatchObject({
      severity: 'block',
      message: 'Il paziente risulta deceduto il 17/11/2026: la ricetta non si fa',
    });
    expect(of(dead, 'R19')[0]!.remedy).toMatch(/Dati amministrativi/);
    expect(of(dead, 'R19')[0]!.source).toMatch(/D199/);
    for (const kind of ['specialist_ssn', 'white', 'devices'] as const) {
      const other = withStatus('deceased', { prescription: { kind, lines: [line()] } } as never);
      expect(blocks({ ...other, prescription: { ...other.prescription, kind } }, 'R19'), kind).toBe(
        true,
      );
    }
    // Un motivo non lo supera: è un blocco.
    expect(blocks(withStatus('deceased', { reasons: { R19: 'Prova' } }), 'R19')).toBe(true);
    expect(of(withStatus('deceased'), 'R19')[0]!.message).toBe(
      'Il paziente risulta deceduto: la ricetta non si fa',
    );
  });

  it('R20: revocato, serve un motivo; con il motivo si procede e il motivo resta', () => {
    const revoked = withStatus('revoked', {
      choices: [choice('2020-01-01', null, '2026-11-10'), choice('2026-12-01', null)],
    });
    expect(of(revoked, 'R20')[0]).toMatchObject({
      severity: 'warn',
      needs: 'reason',
      message:
        'Paziente revocato: la scelta del medico è cessata il 10/11/2026. Serve un motivo per procedere',
    });
    expect(blocks(revoked, 'R20')).toBe(true);
    const ok = { ...revoked, reasons: { R20: 'Visita occasionale' } };
    expect(blocks(ok, 'R20')).toBe(false);
    expect(of(ok, 'R20')[0]!.message).toMatch(/motivo registrato: Visita occasionale$/);
    expect(run(ok).reasonsUsed).toEqual({ R20: 'Visita occasionale' });
    expect(of(withStatus('revoked'), 'R20')[0]!.message).toMatch(
      /^Paziente revocato: non è più in carico\./,
    );
  });

  it('R20: temporaneo con la scelta che vale, nessun avviso; fino al giorno della scadenza compreso', () => {
    const valid = withStatus('temporary', { choices: [choice('2026-11-01', '2027-05-01')] });
    expect(of(valid, 'R20')).toEqual([]);
    const lastDay = withStatus('temporary', {
      date: '2027-05-01',
      choices: [choice('2026-11-01', '2027-05-01')],
    });
    expect(of(lastDay, 'R20')).toEqual([]);
  });

  it('R20: temporaneo con la scelta scaduta, cessata, futura o mancante: avviso con il perché', () => {
    const expired = withStatus('temporary', { choices: [choice('2026-05-01', '2026-11-19')] });
    expect(of(expired, 'R20')[0]!.message).toBe(
      'Paziente temporaneo: la scelta è scaduta il 19/11/2026. Serve un motivo per procedere',
    );
    expect(blocks(expired, 'R20')).toBe(true);
    const ended = withStatus('temporary', {
      choices: [choice('2026-05-01', '2027-05-01', '2026-11-15')],
    });
    expect(of(ended, 'R20')[0]!.message).toMatch(/^Paziente temporaneo senza una scelta in corso/);
    const future = withStatus('temporary', { choices: [choice('2026-12-01', '2027-06-01')] });
    expect(blocks(future, 'R20')).toBe(true);
    expect(of(withStatus('temporary'), 'R20')[0]!.message).toBe(
      'Paziente temporaneo senza una scelta in corso. Serve un motivo per procedere',
    );
  });

  it('le ricette controllate con la versione precedente restano com’erano', () => {
    const before = loadRulesets().filter(
      (r) => !['2026-11-19.2', '2026-11-19.3', '2026-11-20.1', '2026-11-24.1'].includes(r.version),
    );
    const dead = withStatus('deceased');
    expect(checkPrescription(dead, before).issues.some((i) => i.ruleId === 'R19')).toBe(false);
  });
});

describe('R21 · farmaco carente secondo l’elenco AIFA (D202)', () => {
  const shortage = (over: Partial<NonNullable<DrugFacts['shortage']>> = {}): DrugFacts => ({
    shortage: {
      since: '2026-10-01',
      expectedEnd: '2027-01-31',
      equivalentAvailable: true,
      reason: 'Problemi produttivi',
      ...over,
    },
  });

  it('farmaco carente: informazione con inizio, motivo, fine presunta ed equivalente, senza fermare', () => {
    const c = ctx({ date: '2026-11-20', facts: shortage() });
    const [i] = of(c, 'R21');
    expect(i).toMatchObject({ severity: 'info', lineId: 'l1' });
    expect(i!.message).toBe(
      'Farmaco di prova 5 mg: nell’elenco AIFA dei farmaci carenti dal 01/10/2026 (Problemi produttivi); fine presunta 31/01/2027; equivalente secondo l’elenco: sì',
    );
    expect(run(c).blocking.some((x) => x.ruleId === 'R21')).toBe(false);
  });

  it('carenza che comincia dopo la data della ricetta: «prevista»; senza fine né equivalente detti', () => {
    const c = ctx({
      date: '2026-11-20',
      facts: shortage({
        since: '2026-12-07',
        expectedEnd: null,
        equivalentAvailable: null,
        reason: null,
      }),
    });
    expect(of(c, 'R21')[0]!.message).toBe(
      'Farmaco di prova 5 mg: nell’elenco AIFA dei farmaci carenti, carenza prevista dal 07/12/2026',
    );
    const sameDay = ctx({
      date: '2026-11-20',
      facts: shortage({ since: '2026-11-20', equivalentAvailable: false }),
    });
    expect(of(sameDay, 'R21')[0]!.message).toMatch(
      /carenti dal 20\/11\/2026 .*equivalente secondo l’elenco: no$/,
    );
  });

  it('vale anche per la ricetta bianca; nessuna informazione se il farmaco non è fra i carenti', () => {
    expect(
      of(ctx({ date: '2026-11-20', facts: shortage(), prescription: { kind: 'white' } }), 'R21'),
    ).toHaveLength(1);
    expect(of(ctx({ date: '2026-11-20', facts: {} }), 'R21')).toEqual([]);
    expect(of(ctx({ date: '2026-11-20', facts: undefined }), 'R21')).toEqual([]);
  });

  it('le ricette controllate con le versioni di prima non hanno la R21', () => {
    const before = loadRulesets().filter(
      (r) => !['2026-11-19.3', '2026-11-20.1'].includes(r.version),
    );
    const c = ctx({ date: '2026-11-20', facts: shortage() });
    expect(checkPrescription(c, before).issues.some((i) => i.ruleId === 'R21')).toBe(false);
  });
});

describe('R22 · confezione sospesa secondo l’anagrafica AIFA (D210)', () => {
  it('confezione sospesa: informazione sulla riga con le parole dell’anagrafica, senza fermare né chiedere un motivo', () => {
    const c = ctx({ date: '2026-11-20', facts: { suspended: true } });
    const [i, ...more] = of(c, 'R22');
    expect(more).toEqual([]);
    expect(i).toEqual({
      ruleId: 'R22',
      severity: 'info',
      lineId: 'l1',
      message:
        'Farmaco di prova 5 mg: confezione sospesa secondo l’anagrafica AIFA delle confezioni',
      source: expect.stringMatching(/^AIFA, anagrafica delle confezioni .*STATO_AMMINISTRATIVO/),
    });
    expect(run(c).blocking.some((x) => x.ruleId === 'R22')).toBe(false);
    expect(run(c).issues.some((x) => x.ruleId === 'R22' && x.needs === 'reason')).toBe(false);
  });

  it('una informazione per ogni riga sospesa; senza nome del farmaco la riga si chiama con l’AIC', () => {
    const c = ctx({
      date: '2026-11-20',
      drugFacts: (aic) => (aic === '012345678' || aic === '011111111' ? { suspended: true } : {}),
      prescription: {
        lines: [
          line({ id: 'l1', drugAic: '012345678', drugName: null }),
          line({ id: 'l2', drugAic: '087654321' }),
          line({ id: 'l3', drugAic: '011111111', drugName: 'Altro farmaco di prova' }),
        ],
      },
    });
    expect(of(c, 'R22').map((i) => [i.lineId, i.message])).toEqual([
      ['l1', '012345678: confezione sospesa secondo l’anagrafica AIFA delle confezioni'],
      [
        'l3',
        'Altro farmaco di prova: confezione sospesa secondo l’anagrafica AIFA delle confezioni',
      ],
    ]);
  });

  it('vale anche per la ricetta bianca; nulla se l’anagrafica non dice «Sospesa»', () => {
    expect(
      of(
        ctx({ date: '2026-11-20', facts: { suspended: true }, prescription: { kind: 'white' } }),
        'R22',
      ),
    ).toHaveLength(1);
    expect(of(ctx({ date: '2026-11-20', facts: { suspended: false } }), 'R22')).toEqual([]);
    expect(of(ctx({ date: '2026-11-20', facts: {} }), 'R22')).toEqual([]);
    expect(of(ctx({ date: '2026-11-20', facts: undefined }), 'R22')).toEqual([]);
  });

  it('le ricette controllate con le versioni di prima non hanno la R22', () => {
    const before = loadRulesets().filter((r) => r.version !== '2026-11-20.1');
    const c = ctx({ date: '2026-11-20', facts: { suspended: true } });
    expect(checkPrescription(c, before).rulesVersion).toBe('2026-11-19.3');
    expect(checkPrescription(c, before).issues.some((i) => i.ruleId === 'R22')).toBe(false);
    expect(
      run(ctx({ date: '2026-11-19', facts: { suspended: true } })).issues.some(
        (i) => i.ruleId === 'R22',
      ),
    ).toBe(false);
  });
});

describe('R23 · stupefacenti sulla ricetta farmaceutica del SSN (D272)', () => {
  // Codici degli elenchi della circolare del 14/05/2020: RITALIN (sezione A, fuori dalla ricetta
  // dematerializzata) e TEMGESIC (allegato III-bis, solo per la terapia del dolore).
  const SECTION_A = '035040017';
  const ANNEX = '025215043';
  const day = '2026-11-25';
  const narcotic = (over: Partial<LineContext> = {}, exemptionCode: string | null = 'TDL01') =>
    ctx({
      date: day,
      doctorPhone: '011 0000000',
      prescription: {
        exemptionCode,
        lines: [
          line({ drugAic: ANNEX, drugName: 'TEMGESIC', posologyText: '1 cpr ogni 8 ore', ...over }),
        ],
      },
    });

  it('allegato III-bis con il codice TDL01, la posologia e il telefono: nessun blocco', () => {
    expect(of(narcotic(), 'R23')).toEqual([]);
    expect(of(narcotic({}, 'tdl'), 'R23')).toEqual([]);
  });

  it('allegato III-bis senza il codice della terapia del dolore: blocca e dice dove va', () => {
    const [i, ...more] = of(narcotic({}, '048'), 'R23');
    expect(more).toEqual([]);
    expect(i).toMatchObject({ ruleId: 'R23', severity: 'block', lineId: 'l1' });
    expect(i!.message).toBe(
      "TEMGESIC: farmaco dell'allegato III-bis: con la ricetta del SSN solo per la terapia del dolore, con il codice TDL o TDL01 nell'esenzione; altrimenti si prescrive sul ricettario ministeriale a ricalco (DM 10/3/2006)",
    );
    expect(blocks(narcotic({}, null), 'R23')).toBe(true);
  });

  it('allegato III-bis con il TDL ma senza posologia o senza telefono: blocca e dice che cosa manca', () => {
    expect(of(narcotic({ posologyText: '  ' }), 'R23').map((i) => i.message)).toEqual([
      'TEMGESIC: per la terapia del dolore la ricetta riporta posologia e modalità di somministrazione (nota STUP): scrivile nella riga',
    ]);
    const noPhone = { ...narcotic(), doctorPhone: null };
    expect(of(noPhone, 'R23').map((i) => i.message)).toEqual([
      'TEMGESIC: per la terapia del dolore la ricetta riporta il telefono del medico (nota STUP): scrivilo nei dati del medico o dello studio',
    ]);
    // Senza il telefono nel contesto (non noto) la regola non lo chiede.
    const unknown: RuleContext = { ...narcotic() };
    delete unknown.doctorPhone;
    expect(of(unknown, 'R23')).toEqual([]);
  });

  it("sezione A dell'elenco del Ministero: sempre sul ricettario a ricalco, anche con il TDL", () => {
    const c = narcotic({ drugAic: SECTION_A, drugName: 'RITALIN' });
    expect(of(c, 'R23').map((i) => [i.severity, i.message])).toEqual([
      [
        'block',
        "RITALIN: nell'elenco degli stupefacenti della sezione A esclusi dalla ricetta dematerializzata: si prescrive sul ricettario ministeriale a ricalco (DM 10/3/2006), non con la ricetta del SSN",
      ],
    ]);
  });

  it('metadone: sul ricettario a ricalco anche con il TDL, dal principio attivo', () => {
    const c = ctx({
      date: day,
      doctorPhone: '011 0000000',
      facts: { ministerialPad: true },
      prescription: {
        exemptionCode: 'TDL01',
        lines: [
          line({
            drugName: 'METADONE DI PROVA',
            activeIngredient: 'Metadone cloridrato',
            posologyText: '10 ml',
          }),
        ],
      },
    });
    expect(of(c, 'R23').map((i) => i.message)).toEqual([
      'METADONE DI PROVA: a base di metadone: si prescrive sul ricettario ministeriale a ricalco (DM 10/3/2006), non con la ricetta del SSN',
    ]);
  });

  it("confezione a ricalco secondo l'anagrafica AIFA, fuori dagli elenchi: senza TDL blocca, con il TDL informa", () => {
    const pad = (exemptionCode: string | null) =>
      ctx({
        date: day,
        doctorPhone: '011 0000000',
        facts: { ministerialPad: true },
        prescription: { exemptionCode, lines: [line({ posologyText: '1 cpr la sera' })] },
      });
    const [b] = of(pad(null), 'R23');
    expect(b!.severity).toBe('block');
    expect(b!.message).toMatch(
      /^Farmaco di prova 5 mg: stupefacente della sezione A \(ricetta ministeriale a ricalco secondo l'anagrafica AIFA\)/,
    );
    const issues = of(pad('TDL'), 'R23');
    expect(issues.map((i) => i.severity)).toEqual(['info']);
    expect(issues[0]!.message).toMatch(/non è negli elenchi del Ministero del 2020/);
    expect(blocks(pad('TDL'), 'R23')).toBe(false);
  });

  it("il codice TDL01 non è un'esenzione del paziente: la R9 non lo controlla dalla 2026-11-25.1", () => {
    const c = narcotic();
    expect(of(c, 'R9')).toEqual([]);
    expect(of({ ...c, exemptionExists: () => false }, 'R9')).toEqual([]);
    // Con le versioni di prima la R9 lo trattava come un'esenzione qualunque.
    expect(of({ ...c, date: '2026-11-24' }, 'R9')).toHaveLength(1);
    // Sulla ricetta specialistica il TDL01 resta un codice di esenzione da controllare.
    expect(
      of({ ...c, prescription: { ...c.prescription, kind: 'specialist_ssn' } }, 'R9'),
    ).toHaveLength(1);
  });

  it('solo la ricetta farmaceutica del SSN; gli altri farmaci e le versioni di prima non hanno la R23', () => {
    const white = narcotic({}, null);
    expect(of({ ...white, prescription: { ...white.prescription, kind: 'white' } }, 'R23')).toEqual(
      [],
    );
    expect(of(narcotic({ drugAic: '012345678' }, null), 'R23')).toEqual([]);
    const before = narcotic({}, null);
    expect(run({ ...before, date: '2026-11-24' }).issues.some((i) => i.ruleId === 'R23')).toBe(
      false,
    );
  });
});

describe('R10, R24 e R25 · sedute, nota del nomenclatore e branca (D276)', () => {
  // Codici di prova, non del catalogo vero.
  const catalog = new Map([
    [
      'CICLO.1',
      { nationalCode: 'CICLO.1', branches: ['Branca di prova'], cycle: true, sessions: 10 },
    ],
    [
      'CICLO.2',
      {
        nationalCode: 'CICLO.2',
        branches: ['Branca di prova', 'Altra branca'],
        cycle: true,
        sessions: 4,
      },
    ],
    ['PROVA.1', { nationalCode: 'PROVA.1', branches: ['Branca di prova'] }],
    ['PROVA.C', { nationalCode: 'PROVA.C', branches: ['Branca di prova'] }],
    ['PROVA.A', { nationalCode: 'PROVA.A', branches: ['Altra branca'] }],
  ]);
  const notes = new Map([
    [
      'PROVA.C',
      {
        note: '3',
        kind: 'condizione' as const,
        text: 'A) Condizione di prova; B) Altra condizione',
      },
    ],
    ['PROVA.A', { note: '40', kind: 'appropriatezza' as const, text: 'Indicazione di prova' }],
  ]);
  const spec = (lines: Partial<LineContext>[], over: Partial<RuleContext> = {}) =>
    ctx({
      date: '2026-11-25',
      prescription: {
        kind: 'specialist_ssn',
        accessType: 'subsequent',
        diagnosticQuestion: 'Controllo',
        lines: lines.map((l, i) =>
          line({ id: `l${i + 1}`, drugAic: null, drugName: null, activeIngredient: null, ...l }),
        ),
      },
      serviceCatalog: (code) => catalog.get(code) ?? null,
      serviceNotes: (code) => notes.get(code) ?? null,
      ...over,
    });
  const messages = (c: RuleContext, id: string) => of(c, id).map((i) => i.message);

  it('la 2026-11-25.2 vale dal 25/11/2026: R10 con le sedute, R24 e R25; il resto come la 2026-11-25.1', () => {
    const all = loadRulesets();
    const v9 = all.find((r) => r.version === '2026-11-25.1')!;
    const v10 = all.find((r) => r.version === '2026-11-25.2')!;
    expect(rulesetAt('2026-11-25').version).toBe('2026-11-25.2');
    expect(v10.rules).toHaveLength(v9.rules.length + 2);
    for (const r of v10.rules) {
      const before = v9.rules.find((x) => x.id === r.id);
      if (r.id === 'R10') {
        expect(r.values).toEqual({ ...before!.values, checkCycleSessions: 1 });
        expect(r.sources.slice(0, -1)).toEqual(before!.sources);
        expect(r.sources.at(-1)!.title).toMatch(/numsedute/);
      } else if (r.id === 'R24') {
        expect(r).toMatchObject({ behavior: 'block', status: 'active', values: {} });
        expect(r.sources[0]!.title).toMatch(/numero della nota ed il quesito/);
      } else if (r.id === 'R25') {
        expect(r).toMatchObject({
          behavior: 'block',
          status: 'active',
          values: { maxSameBranch: 8 },
        });
        expect(r.sources[0]!.title).toMatch(/otto prestazioni della medesima branca/);
      } else {
        expect(r, r.id).toEqual(before);
      }
    }
  });

  it('R10: sedute solo sulle prestazioni a ciclo e non oltre il massimo, un ciclo per riga', () => {
    expect(of(spec([{ serviceCode: 'CICLO.1', sessions: 10 }]), 'R10')).toEqual([]);
    // Le sedute sono facoltative.
    expect(of(spec([{ serviceCode: 'CICLO.1' }]), 'R10')).toEqual([]);
    expect(messages(spec([{ serviceCode: 'CICLO.1', sessions: 11 }]), 'R10')).toEqual([
      'CICLO.1: 11 sedute, oltre le 10 del ciclo nel catalogo',
    ]);
    expect(messages(spec([{ serviceCode: 'CICLO.1', quantity: 2 }]), 'R10')).toEqual([
      'CICLO.1: prestazione a ciclo: quantità 1, e una riga per ogni ciclo',
    ]);
    expect(messages(spec([{ serviceCode: 'PROVA.1', sessions: 3 }]), 'R10')).toEqual([
      'PROVA.1: le sedute si indicano solo per le prestazioni a ciclo',
    ]);
    expect(blocks(spec([{ serviceCode: 'PROVA.1', sessions: 3 }]), 'R10')).toBe(true);
    // Fuori dal catalogo in uso le sedute le controlla il servizio che riceve la ricetta.
    const manual = { serviceCode: 'NUOVO.1', serviceNationalCode: '99.99.9', sessions: 30 };
    expect(of(spec([manual]), 'R10')).toEqual([]);
    // La versione di prima non le guardava.
    expect(
      of(spec([{ serviceCode: 'PROVA.1', sessions: 3 }], { date: '2026-11-24' }), 'R10'),
    ).toEqual([]);
  });

  it('R24: condizione di erogabilità senza il numero della nota: blocca, e dice come procedere', () => {
    const c = spec([{ serviceCode: 'PROVA.C' }]);
    expect(blocks(c, 'R24')).toBe(true);
    expect(of(c, 'R24')).toEqual([
      expect.objectContaining({
        lineId: 'l1',
        message:
          'PROVA.C: prestazione con condizione di erogabilità (nota 3): in ricetta va il numero della nota',
        remedy:
          'Indica la nota 3 se ricorre la condizione; se non ricorre, la prestazione non è erogabile dal SSN',
      }),
    ]);
    expect(
      of(spec([{ serviceCode: 'PROVA.C', serviceNote: '3', serviceNoteLetter: 'B' }]), 'R24'),
    ).toEqual([]);
    // Senza l'elenco delle note in uso, R24 tace.
    expect(of(spec([{ serviceCode: 'PROVA.C' }], { serviceNotes: undefined }), 'R24')).toEqual([]);
  });

  it('R24: con l’indicazione di appropriatezza la nota è facoltativa; una nota diversa o di troppo blocca', () => {
    expect(of(spec([{ serviceCode: 'PROVA.A' }]), 'R24')).toEqual([]);
    expect(of(spec([{ serviceCode: 'PROVA.A', serviceNote: '40' }]), 'R24')).toEqual([]);
    expect(messages(spec([{ serviceCode: 'PROVA.A', serviceNote: '41' }]), 'R24')).toEqual([
      'PROVA.A: la nota 41 non è quella della prestazione nel nomenclatore (nota 40)',
    ]);
    expect(messages(spec([{ serviceCode: 'PROVA.1', serviceNote: '3' }]), 'R24')).toEqual([
      'PROVA.1: la prestazione PROVA.1 non ha note nel nomenclatore: la nota 3 non va in ricetta',
    ]);
  });

  it('R25: al più otto prestazioni della stessa branca, contando le quantità', () => {
    expect(of(spec([{ serviceCode: 'PROVA.1', quantity: 8 }]), 'R25')).toEqual([]);
    const nine = spec([
      { serviceCode: 'PROVA.1', quantity: 5 },
      { serviceCode: 'PROVA.C', serviceNote: '3', quantity: 4 },
    ]);
    expect(blocks(nine, 'R25')).toBe(true);
    expect(of(nine, 'R25')).toEqual([
      expect.objectContaining({
        message: '9 prestazioni della branca «Branca di prova» sulla stessa ricetta: al più 8',
        remedy: 'Dividi le prestazioni su più ricette, al più 8 della stessa branca su ognuna',
      }),
    ]);
    // Una voce in due branche può contare nell'altra: non si conta.
    expect(
      of(spec([{ serviceCode: 'PROVA.1', quantity: 8 }, { serviceCode: 'CICLO.2' }]), 'R25'),
    ).toEqual([]);
    // Prima della 2026-11-25.2 R25 non c'era.
    expect(
      of(spec([{ serviceCode: 'PROVA.1', quantity: 9 }], { date: '2026-11-24' }), 'R25'),
    ).toEqual([]);
  });
});

describe('R25, R27, R28 e R29 · branche diverse, otto prestazioni e cicli, sulla legge letta (D327)', () => {
  // Codici di prova, non del catalogo vero; le branche scritte come le scrive il catalogo della
  // regione, con le maiuscole, che l'allegato 4 del DPCM LEA non ha.
  const MFR = 'Medicina Fisica E Riabilitazione';
  const catalog = new Map<string, ServiceCatalogEntry>([
    ['CARD.1', { nationalCode: 'CARD.1', branches: ['Cardiologia'] }],
    ['LAB.1', { nationalCode: 'LAB.1', branches: ['Laboratorio'] }],
    ['NEURO.1', { nationalCode: 'NEURO.1', branches: ['Neurologia'] }],
    ['VISITA.A', { nationalCode: 'VISITA.A', branches: ['Altre'] }],
    ['VISITA.AG', { nationalCode: 'VISITA.AG', branches: ['Altre', 'Gastroenterologia'] }],
    ['DUE.1', { nationalCode: 'DUE.1', branches: ['Neurologia', MFR] }],
    ['MFR.1', { nationalCode: 'MFR.1', branches: [MFR] }],
    ['CICLO.M', { nationalCode: 'CICLO.M', branches: [MFR], cycle: true, sessions: 10 }],
    [
      'CICLO.MO',
      { nationalCode: 'CICLO.MO', branches: [MFR, 'Ortopedia'], cycle: true, sessions: 4 },
    ],
    ['ORTO.1', { nationalCode: 'ORTO.1', branches: ['Ortopedia'] }],
    ['CICLO.N', { nationalCode: 'CICLO.N', branches: ['Nefrologia'], cycle: true, sessions: 13 }],
  ]);
  const spec = (lines: Partial<LineContext>[], over: Partial<RuleContext> = {}) =>
    ctx({
      date: '2026-12-03',
      prescription: {
        kind: 'specialist_ssn',
        accessType: 'subsequent',
        diagnosticQuestion: 'Controllo',
        lines: lines.map((l, i) =>
          line({ id: `l${i + 1}`, drugAic: null, drugName: null, activeIngredient: null, ...l }),
        ),
      },
      serviceCatalog: (code) => catalog.get(code) ?? null,
      ...over,
    });
  const messages = (c: RuleContext, id: string) => of(c, id).map((i) => i.message);
  const codes = (...list: string[]) => list.map((serviceCode) => ({ serviceCode }));
  const cycles = (n: number, code = 'CICLO.M') =>
    Array.from({ length: n }, () => ({ serviceCode: code }));

  it('R27: branche diverse sulla stessa ricetta bloccano, e dicono come dividerla', () => {
    const c = spec(codes('CARD.1', 'LAB.1', 'LAB.1'));
    expect(blocks(c, 'R27')).toBe(true);
    expect(of(c, 'R27')).toEqual([
      expect.objectContaining({
        message:
          'Prestazioni di branche diverse sulla stessa ricetta («Cardiologia», «Laboratorio»): vanno su ricette distinte',
        remedy:
          'Dividi le prestazioni su più ricette, una per branca; le visite della categoria «Altre» vanno con le prestazioni della branca a cui si riferiscono',
      }),
    ]);
    expect(of(spec(codes('LAB.1', 'LAB.1')), 'R27')).toEqual([]);
    expect(run(spec(codes('CARD.1'))).rulesVersion).toBe('2026-12-03.5');
  });

  it('R27: le visite «Altre» vanno con qualunque branca, e una voce in più branche con una delle sue', () => {
    expect(of(spec(codes('CARD.1', 'VISITA.A')), 'R27')).toEqual([]);
    expect(of(spec(codes('VISITA.A', 'VISITA.AG')), 'R27')).toEqual([]);
    expect(of(spec(codes('LAB.1', 'VISITA.AG')), 'R27')).toEqual([]);
    expect(of(spec(codes('DUE.1', 'NEURO.1')), 'R27')).toEqual([]);
    expect(of(spec(codes('DUE.1', 'MFR.1')), 'R27')).toEqual([]);
    // Il ciclo di medicina fisica che sta anche in ortopedia va con l'ortopedia (Sistema TS).
    expect(of(spec(codes('CICLO.MO', 'ORTO.1')), 'R27')).toEqual([]);
    expect(messages(spec(codes('DUE.1', 'CARD.1', 'VISITA.A')), 'R27')).toEqual([
      `Prestazioni di branche diverse sulla stessa ricetta («Neurologia» o «${MFR}», «Cardiologia»): vanno su ricette distinte`,
    ]);
    // Le branche si confrontano senza maiuscole.
    const lower = new Map([['NEURO.2', { nationalCode: 'NEURO.2', branches: ['neurologia'] }]]);
    expect(
      of(
        spec(codes('DUE.1', 'NEURO.2'), {
          serviceCatalog: (code) => lower.get(code) ?? catalog.get(code) ?? null,
        }),
        'R27',
      ),
    ).toEqual([]);
  });

  it('R27: tace senza il catalogo, per i codici che il catalogo non ha, per i farmaci e prima della 2026-12-03.2', () => {
    expect(of(spec(codes('CARD.1', 'NUOVO.1')), 'R27')).toEqual([]);
    expect(of(spec(codes('CARD.1', 'LAB.1'), { serviceCatalog: undefined }), 'R27')).toEqual([]);
    expect(
      of(ctx({ date: '2026-12-03', serviceCatalog: (code) => catalog.get(code) ?? null }), 'R27'),
    ).toEqual([]);
    expect(of(spec(codes('CARD.1', 'LAB.1'), { date: '2026-12-02' }), 'R27')).toEqual([]);
  });

  it('R25: le visite «Altre» e le voci in più branche contano nella branca comune', () => {
    const lab = (n: number) => ({ serviceCode: 'LAB.1', quantity: n });
    expect(of(spec([lab(7), { serviceCode: 'VISITA.A' }]), 'R25')).toEqual([]);
    const nine = spec([lab(8), { serviceCode: 'VISITA.A' }]);
    expect(blocks(nine, 'R25')).toBe(true);
    expect(of(nine, 'R25')).toEqual([
      expect.objectContaining({
        message: '9 prestazioni della branca «Laboratorio» sulla stessa ricetta: al più 8',
        remedy: 'Dividi le prestazioni su più ricette, al più 8 della stessa branca su ognuna',
      }),
    ]);
    expect(
      messages(
        spec([
          { serviceCode: 'DUE.1', quantity: 5 },
          { serviceCode: 'NEURO.1', quantity: 4 },
        ]),
        'R25',
      ),
    ).toEqual(['9 prestazioni della branca «Neurologia» sulla stessa ricetta: al più 8']);
    expect(messages(spec([{ serviceCode: 'DUE.1', quantity: 9 }]), 'R25')).toEqual([
      `9 prestazioni della branca «Neurologia» o «${MFR}» sulla stessa ricetta: al più 8`,
    ]);
  });

  it('R25: i cicli di medicina fisica si contano a parte (R28); con branche diverse si conta per branca', () => {
    expect(of(spec([...cycles(3), { serviceCode: 'MFR.1', quantity: 8 }]), 'R25')).toEqual([]);
    const mixed = spec([{ serviceCode: 'LAB.1', quantity: 9 }, { serviceCode: 'CARD.1' }]);
    expect(blocks(mixed, 'R27')).toBe(true);
    expect(messages(mixed, 'R25')).toEqual([
      '9 prestazioni della branca «Laboratorio» sulla stessa ricetta: al più 8',
    ]);
  });

  it('R28 e R29: fino a tre cicli; da quattro a sei serve la condizione del decreto del 1998 come motivo', () => {
    expect(of(spec(cycles(3)), 'R28')).toEqual([]);
    expect(of(spec(cycles(3)), 'R29')).toEqual([]);
    const four = spec(cycles(4));
    expect(of(four, 'R28')).toEqual([]);
    expect(blocks(four, 'R29')).toBe(true);
    const [asked] = of(four, 'R29');
    expect(asked).toMatchObject({
      severity: 'warn',
      needs: 'reason',
      message:
        '4 cicli di medicina fisica e riabilitazione sulla stessa ricetta: oltre 3 solo per le condizioni del decreto del 20/10/1998, fino a 6. Serve un motivo per procedere: la condizione del decreto',
    });
    // La fonte è il decreto, non la legge di R28.
    expect(asked!.source).toMatch(/^Decreto del Ministro della sanità 20 ottobre 1998/);
    const given = spec(cycles(6), { reasons: { R29: 'Lettera b), primi trenta giorni' } });
    expect(blocks(given, 'R29')).toBe(false);
    expect(messages(given, 'R29')).toEqual([
      '6 cicli di medicina fisica e riabilitazione sulla stessa ricetta: oltre 3 solo per le condizioni del decreto del 20/10/1998, fino a 6; motivo registrato: Lettera b), primi trenta giorni',
    ]);
    expect(run(given).reasonsUsed).toEqual({ R29: 'Lettera b), primi trenta giorni' });
  });

  it('R28: oltre sei cicli blocca; contano anche i cicli in più branche, non quelli di altre branche', () => {
    const seven = spec([...cycles(5), ...cycles(2, 'CICLO.MO')]);
    expect(blocks(seven, 'R28')).toBe(true);
    expect(of(seven, 'R28')).toEqual([
      expect.objectContaining({
        message:
          '7 cicli di medicina fisica e riabilitazione sulla stessa ricetta: al più 3, o 6 per le condizioni del decreto del 20/10/1998',
        remedy: 'Dividi i cicli su più ricette',
      }),
    ]);
    expect(of(seven, 'R29')).toEqual([]);
    // Il motivo non basta oltre sei.
    expect(blocks(spec(cycles(7), { reasons: { R29: 'Lettera a)' } }), 'R28')).toBe(true);
    // Le sedute di un'altra branca non sono cicli di medicina fisica (Sistema TS, N.SEDUTE).
    expect(of(spec(cycles(5, 'CICLO.N')), 'R28')).toEqual([]);
    expect(of(spec(cycles(5, 'CICLO.N')), 'R29')).toEqual([]);
    // Una riga con quantità 2 conta due cicli (e R10 la ferma).
    expect(of(spec([{ serviceCode: 'CICLO.M', quantity: 2 }, ...cycles(2)]), 'R29')).toHaveLength(
      1,
    );
    // Prima della 2026-12-03.2 i cicli non si contavano.
    expect(of(spec(cycles(7), { date: '2026-12-02' }), 'R28')).toEqual([]);
  });
});

describe('fin quando bastano le confezioni prescritte (D376, D389)', () => {
  const therapy = {
    id: 't1',
    kind: 'chronic',
    unitsPerDay: 1,
    drugAic: 'AIC-PROVA-1',
    activeIngredient: 'Principio di prova',
  };
  const ours = (sentOn: string, quantity: number | null): SentLineContext => ({
    therapyId: 't1',
    drugAic: 'AIC-PROVA-1',
    activeIngredient: null,
    quantity,
    sentOn,
  });
  const r11 = (date: string) => rulesetAt(date).rules.find((r) => r.id === 'R11');
  const coverage = (
    over: Partial<Parameters<typeof packsCoverage>[0]> = {},
  ): ReturnType<typeof packsCoverage> =>
    packsCoverage({
      date: '2027-11-11',
      rule: r11('2027-11-11'),
      therapy,
      unitsPerPack: 28,
      sentLines: [ours('2027-10-01', 2), ours('2027-09-01', 1)],
      ...over,
    });

  it("l'ultima ricetta contata: confezioni × unità per confezione ÷ unità al giorno, giorno compreso", () => {
    // 2 × 28 ÷ 1 = 56 giorni dal 1/10/2027: fino al 25/11/2027 compreso.
    expect(coverage()).toEqual({
      lastOn: '2027-10-01',
      quantity: 2,
      until: '2027-11-25',
      otherProgram: false,
    });
    // Tre unità al giorno: 56 ÷ 3 = 18,7 giorni, arrotondati per eccesso a 19.
    expect(coverage({ therapy: { ...therapy, unitsPerDay: 3 } })!.until).toBe('2027-10-19');
  });

  it('senza unità al giorno, unità per confezione, ricette contate o cronicità: nessuna data', () => {
    expect(coverage({ therapy: { ...therapy, unitsPerDay: null } })).toBeNull();
    expect(coverage({ unitsPerPack: undefined })).toBeNull();
    expect(coverage({ sentLines: [] })).toBeNull();
    expect(coverage({ therapy: { ...therapy, kind: 'as_needed' } })).toBeNull();
    // Le ricette dopo il giorno del conto e quelle di altre terapie non contano.
    expect(coverage({ sentLines: [ours('2027-12-01', 2)] })).toBeNull();
    expect(coverage({ sentLines: [{ ...ours('2027-10-01', 2), therapyId: 't2' }] })).toBeNull();
    // Una ricetta senza confezioni non conta: vale quella di prima.
    expect(coverage({ sentLines: [ours('2027-10-01', null), ours('2027-09-01', 1)] })!.lastOn).toBe(
      '2027-09-01',
    );
  });

  it('le ricette di altri programmi contano solo con la regola che le conta, come nel contatore', () => {
    const other: SentLineContext = {
      therapyId: null,
      drugAic: 'AIC-PROVA-1',
      activeIngredient: null,
      quantity: 1,
      sentOn: '2027-10-21',
      otherProgram: { name: 'Programma di prova' },
    };
    const sentLines = [ours('2027-09-01', 1), other];
    expect(coverage({ sentLines })).toEqual({
      lastOn: '2027-10-21',
      quantity: 1,
      until: '2027-11-17',
      otherProgram: true,
    });
    // Con la versione .3 del 18/11/2026 le ricette di altri programmi non si contavano.
    const v3 = loadRulesets().find((r) => r.version === '2026-11-18.3')!;
    const old = v3.rules.find((r) => r.id === 'R11');
    expect(coverage({ sentLines, rule: old })!.lastOn).toBe('2027-09-01');
    // Senza la regola, nessuna ricetta di altri programmi: solo le nostre.
    expect(coverage({ sentLines, rule: undefined })!.lastOn).toBe('2027-09-01');
    // Un altro farmaco di un altro programma non conta.
    expect(coverage({ sentLines: [{ ...other, drugAic: 'AIC-ALTRO' }] })).toBeNull();
  });
});
