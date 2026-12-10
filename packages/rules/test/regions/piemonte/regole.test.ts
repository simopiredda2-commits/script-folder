import { describe, expect, it } from 'vitest';
import {
  loadRegionalRulesets,
  loadRulesets,
  rulesetAt,
  specialistValidityDays,
  type RegionalRuleset,
  type Rule,
} from '../../../src';
import { ctx, of, run } from '../../helpers/contesto';

/**
 * Le regole di prescrizione del Piemonte (D260, D288, D296): fino alla versione nazionale
 * 2026-11-25.2 stavano fra quelle nazionali; dalla 2026-11-26 sono le aggiunte del pacchetto della
 * Regione (`packages/regions/piemonte/data/regole/`), per gli studi del Piemonte.
 */
const PIEMONTE = 'piemonte';

/** Una regola senza le notizie delle aggiunte, per confrontarla con quelle di prima. */
const plain = (r: Rule | undefined) => (r ? { ...r, regional: undefined } : r);

describe('aggiunte del Piemonte alle regole (D296)', () => {
  const added = loadRegionalRulesets().filter((r) => r.region === PIEMONTE);
  const before = loadRulesets().find((r) => r.version === '2026-11-25.2')!;
  const now = rulesetAt('2026-11-26', undefined, PIEMONTE);
  const rule = (id: string) => now.rules.find((r) => r.id === id);
  const old = (id: string) => before.rules.find((r) => r.id === id)!;

  it('la prima versione vale dal 26/11/2026, sopra la versione nazionale 2026-11-26.1; la seconda dal 2/12/2026, la terza dal 3/12/2026, la quarta dal 7/12/2026, la quinta dal 9/12/2026', () => {
    expect(added.map((r) => [r.version, r.effectiveFrom])).toEqual([
      ['2026-11-26.1', '2026-11-26'],
      ['2026-12-02.1', '2026-12-02'],
      ['2026-12-03.1', '2026-12-03'],
      ['2026-12-07.1', '2026-12-07'],
      ['2026-12-09.1', '2026-12-09'],
    ]);
    expect(now.version).toBe('2026-11-26.1+piemonte@2026-11-26.1');
    expect(rulesetAt('2026-11-26').version).toBe('2026-11-26.1');
    // Prima del 26/11/2026 le parti della Regione sono nella versione nazionale di allora.
    expect(rulesetAt('2026-11-25', undefined, PIEMONTE).version).toBe('2026-11-25.2');
    expect(run(ctx({ date: '2026-11-26', region: PIEMONTE })).rulesVersion).toBe(now.version);
  });

  it('per uno studio del Piemonte le regole sono quelle della 2026-11-25.2, salvo quello che D196, D294 e D296 cambiano', () => {
    expect(now.rules.map((r) => r.id)).toEqual(before.rules.map((r) => r.id));
    // Spostate senza cambiarle: testo, fonti nello stesso ordine, valori.
    for (const id of ['R1', 'R5', 'R18']) expect(plain(rule(id)), id).toEqual(old(id));
    // R17: in più l'allegato C della D.D. 1452/2023, che ha sostituito l'elenco della 1167 (D196).
    expect(rule('R17')!.sources.slice(0, -1)).toEqual(old('R17').sources);
    expect(rule('R17')!.sources.at(-1)!.title).toMatch(
      /^Regione Piemonte, D\.D\. 6 luglio 2023, n\. 1452.*D196/,
    );
    // R9: prima l'anagrafe regionale con le parole nazionali, poi AURA.
    expect(rule('R9')!.sources.map((s) => s.title)).toEqual([
      'Anagrafe regionale degli assistiti e catalogo delle esenzioni',
      "AURA, l'anagrafe degli assistiti della Regione Piemonte",
    ]);
    // R11: la fonte senza il consulente regolatorio (D294).
    expect(old('R11').sources[0]!.title).toMatch(/consulente regolatorio \(MDR\)/);
    expect(rule('R11')!.sources[0]!.title).toBe(
      'Buona pratica, da validare con la dottoressa del primo studio (fuori dal dispositivo medico, D294)',
    );
    // Che cosa manca: le parole della Regione dopo quelle nazionali.
    expect(rule('R4')!.toComplete.at(-1)).toMatch(/regole del Piemonte/);
    expect(rule('R23')!.toComplete.at(-1)).toMatch(/domanda per il CSI/);
    expect(rule('R10')!.toComplete[1]).toMatch(/servizio che riceve la ricetta/);
    for (const r of now.rules) {
      expect(r.behavior, r.id).toBe(old(r.id).behavior);
      expect(r.status, r.id).toBe(old(r.id).status);
      expect(r.values, r.id).toEqual(old(r.id).values);
      expect(r.lists, r.id).toEqual(old(r.id).lists);
      if (!['R4', 'R9', 'R10', 'R11', 'R17', 'R23'].includes(r.id))
        expect(plain(r), r.id).toEqual(old(r.id));
    }
  });

  it('dalla 2026-12-02.1 i titoli delle fonti della Regione non citano le decisioni, che stanno accanto (D323); le aggiunte sono quelle della 2026-11-26.1', () => {
    const first = added[0]!;
    const second = added[1]!;
    const DECISION_CODE = /\bD\d{1,3}\b/g;
    const plainRule = (r: RegionalRuleset['rules'][number]) => ({
      ...r,
      sources: r.sources?.map((s) => ({ url: s.url })),
    });
    expect(second.rules.map(plainRule)).toEqual(first.rules.map(plainRule));
    const titles = (rs: RegionalRuleset) =>
      rs.rules.flatMap((r) => (r.sources ?? []).map((s) => s.title));
    for (const t of titles(second)) expect(t).not.toMatch(DECISION_CODE);
    const beside = second.rules
      .flatMap((r) => (r.sources ?? []).flatMap((s) => s.decisions ?? []))
      .sort();
    expect(beside).toEqual(
      titles(first)
        .flatMap((t) => t.match(DECISION_CODE) ?? [])
        .sort(),
    );
    expect(beside.length).toBeGreaterThan(0);
    // Per uno studio del Piemonte, dal 2/12/2026, la versione nazionale e le aggiunte nuove.
    expect(rulesetAt('2026-12-02', undefined, PIEMONTE).version).toBe(
      '2026-12-02.1+piemonte@2026-12-02.1',
    );
  });

  it('dalla 2026-12-07.1 la fonte di R1 nomina il produttore del programma al posto della persona; il resto come nella 2026-12-03.1 (D394)', () => {
    const third = added[2]!;
    const fourth = added[3]!;
    expect(fourth.rules).toEqual(
      third.rules.map((r) => ({
        ...r,
        sources: r.sources?.map((s) => ({
          ...s,
          title: s.title.replace(
            /^Scelta di Simone del /,
            'Scelta del produttore del programma, del ',
          ),
        })),
      })),
    );
    const r1 = fourth.rules.find((r) => r.id === 'R1')!.sources!.map((s) => s.title);
    expect(
      r1.filter((x) => x.startsWith('Scelta del produttore del programma, del 24/11/2026')),
    ).toHaveLength(1);
    expect(fourth.valuesSource).toMatch(
      /Dalla 2026-12-07\.1 .*\(D394\); le altre parti come nella 2026-12-03\.1$/,
    );
    expect(rulesetAt('2026-12-07', undefined, PIEMONTE).version).toBe(
      '2026-12-07.1+piemonte@2026-12-07.1',
    );
  });

  it('dalla 2026-12-09.1 R32 con i codici della tutela della maternità e le loro fonti; le altre aggiunte come nella 2026-12-07.1 (D425)', () => {
    const fourth = added[3]!;
    const fifth = added[4]!;
    expect(fifth.rules.filter((r) => r.id !== 'R32')).toEqual(fourth.rules);
    const r32 = fifth.rules.find((r) => r.id === 'R32')!;
    expect(Object.keys(r32.lists!)).toEqual([
      'preconceptionExemptions',
      'pregnancyWeekExemptions',
      'riskPregnancyExemptions',
      'partnerExemptions',
      'partnerServices',
      'earlierPhaseExemptions',
    ]);
    expect(r32.sources!.map((s) => s.url)).toEqual([
      'https://www.salute.gov.it/new/it/tema/esenzioni-dal-ticket/esenzioni-gravidanza/',
      'https://www.regione.piemonte.it/web/media/13821/download',
      'https://www.regione.piemonte.it/web/media/48271/download',
    ]);
    expect(fifth.valuesSource).toMatch(
      /Dalla 2026-12-09\.1 R32 .*\(D425\); le altre parti come nella 2026-12-07\.1$/,
    );
    expect(rulesetAt('2026-12-09', undefined, PIEMONTE).version).toBe(
      '2026-12-09.1+piemonte@2026-12-09.1',
    );
  });

  it('dalla 2026-12-03.1 R1 con le delibere della Giunta e R17 con la D.G.R. 3-8294/2024, che rimanda all’allegato 8; le altre aggiunte come nella 2026-12-02.1 (D328)', () => {
    const second = added[1]!;
    const third = added[2]!;
    const part = (rs: RegionalRuleset, id: string) => rs.rules.find((r) => r.id === id)!;
    expect(third.rules.map((r) => r.id)).toEqual(second.rules.map((r) => r.id));
    for (const r of third.rules)
      if (!['R1', 'R17'].includes(r.id)) expect(r, r.id).toEqual(part(second, r.id));
    // R1: gli stessi giorni, con le delibere prima della determina e della scelta di Simone.
    expect(part(third, 'R1').values).toEqual(part(second, 'R1').values);
    const r1 = part(third, 'R1').sources!;
    expect(r1[0]!.title).toMatch(
      /^Regione Piemonte, D\.G\.R\. 2 novembre 2026, n\. 40-3255 .*punto 4: «di confermare.*60 giorni.*180 giorni.*articolo 5, comma 4, del DM 7 agosto 2026»$/,
    );
    expect(r1[0]!.url).toBe(
      'https://www.regione.piemonte.it/governo/bollettino/abbonati/2026/44/attach/dgr_03255_1050_02112026.pdf',
    );
    expect(r1[1]!.title).toMatch(
      /^Regione Piemonte, D\.G\.R\. 12 marzo 2024, n\. 3-8294 .*punto 5/,
    );
    expect(r1.slice(2).map((x) => x.title)).toEqual(
      part(second, 'R1').sources!.map((x) => x.title),
    );
    expect(r1[2]!.url).toBe(
      'https://www.regione.piemonte.it/governo/bollettino/abbonati/2026/44/attach/ddxst00000710_11200.pdf',
    );
    // R17: la delibera che rimanda all'allegato 8 al posto degli elenchi del 2022 e del 2023.
    const r17 = part(third, 'R17').sources!;
    expect(r17).toHaveLength(1);
    expect(r17[0]!.title).toMatch(
      /^Regione Piemonte, D\.G\.R\. 12 marzo 2024, n\. 3-8294 .*punto 6.*allegato 8/,
    );
    expect(r17[0]!.url).toBe(
      'https://www.regione.piemonte.it/governo/bollettino/abbonati/2024/12/attach/dgr_08294_1050_12032024.pdf',
    );
    expect(JSON.stringify(third.rules)).not.toMatch(/1167|1452/);
    // Per uno studio del Piemonte, dal 3/12/2026: la versione nazionale nuova e le aggiunte nuove.
    const at = rulesetAt('2026-12-03', undefined, PIEMONTE);
    expect(at.version).toBe('2026-12-03.5+piemonte@2026-12-03.1');
    const merged = (id: string) => at.rules.find((r) => r.id === id)!;
    // Le fonti nazionali prima, quelle della Regione dopo; i valori di tutte e due.
    expect(merged('R1').values).toEqual({
      validityDays: 30,
      specialistMaxDays: 180,
      specialistFirstAccessDays: 60,
      specialistOtherAccessDays: 180,
    });
    expect(merged('R1').text).toBe(part(third, 'R1').text);
    expect(merged('R17').sources.at(-1)).toEqual(r17[0]);
    expect(merged('R17').sources[0]!.url).toMatch(/1999-05-28;329~art3$/);
  });

  it('le fonti della Regione portano la versione delle aggiunte', () => {
    expect(rule('R1')!.regional).toEqual({
      region: PIEMONTE,
      version: '2026-11-26.1',
      sources: old('R1').sources.slice(1),
    });
    expect(rule('R2')!.regional).toBeUndefined();
  });
});

describe('R1 · validità della ricetta specialistica (D.D. 710/2026, D260)', () => {
  const specialist = (
    accessType: 'first' | 'subsequent' | null,
    date = '2026-11-24',
    region: string | null = null,
  ) => of(ctx({ date, region, prescription: { kind: 'specialist_ssn', accessType } }), 'R1');

  it('dalla 2026-11-24.1 R1 ha i giorni della specialistica della Regione; il resto come la 2026-11-20.1', () => {
    const all = loadRulesets();
    const v7 = all.find((r) => r.version === '2026-11-20.1')!;
    const v8 = all.find((r) => r.version === '2026-11-24.1')!;
    expect(v8.effectiveFrom).toBe('2026-11-24');
    expect(rulesetAt('2026-11-24').version).toBe('2026-11-24.1');
    expect(rulesetAt('2026-11-23').version).toBe('2026-11-20.1');
    expect(v8.rules).toHaveLength(v7.rules.length);
    for (const r of v8.rules) {
      if (r.id === 'R1') {
        expect(r.values).toEqual({
          validityDays: 30,
          specialistFirstAccessDays: 60,
          specialistOtherAccessDays: 180,
        });
        expect(r.behavior).toBe('inform');
        expect(r.sources[0]).toEqual(v7.rules.find((x) => x.id === 'R1')!.sources[0]);
        expect(r.sources[1]!.title).toMatch(/^Regione Piemonte, D\.D\. 30 ottobre 2026, n\. 710/);
        expect(r.sources[1]!.title).toMatch(/punto 4/);
        expect(r.sources.at(-1)!.title).toMatch(/D260/);
      } else {
        expect(r, r.id).toEqual(v7.rules.find((x) => x.id === r.id));
      }
    }
  });

  it('primo accesso: 60 giorni, contando il giorno di compilazione, con la fonte della Regione', () => {
    const [issue, ...rest] = specialist('first');
    expect(rest).toEqual([]);
    expect(issue!.severity).toBe('info');
    expect(issue!.message).toBe(
      'Primo accesso: la ricetta vale 60 giorni, fino al 22/01/2027 compreso; se la prestazione si prenota è il termine per prenotare, e la ricetta prenotata in tempo vale fino all’erogazione',
    );
    expect(issue!.source).toMatch(/^Regione Piemonte, D\.D\. 30 ottobre 2026, n\. 710.*punto 4/);
  });

  it('dal 26/11/2026 gli stessi giorni e la stessa fonte vengono dalle aggiunte della Regione', () => {
    const [issue, ...rest] = specialist('first', '2026-11-26', PIEMONTE);
    expect(rest).toEqual([]);
    expect(issue!.message).toMatch(
      /^Primo accesso: la ricetta vale 60 giorni, fino al 24\/01\/2027/,
    );
    expect(issue!.source).toMatch(/^Regione Piemonte, D\.D\. 30 ottobre 2026, n\. 710.*punto 4/);
    expect(specialist('subsequent', '2026-11-26', PIEMONTE)[0]!.message).toMatch(
      /^Altra tipologia di accesso: la ricetta vale 180 giorni/,
    );
    // Uno studio di una regione senza pacchetto ha il termine dei requisiti, come prima di D260.
    expect(specialist('first', '2026-11-26')[0]!.message).toBe(
      'La ricetta vale 30 giorni: fino al 25/12/2026 compreso',
    );
  });

  it('dal 3/12/2026 gli stessi giorni, con la D.G.R. 40-3255 come fonte; senza pacchetto il termine nazionale (D328)', () => {
    const [issue, ...rest] = specialist('first', '2026-12-03', PIEMONTE);
    expect(rest).toEqual([]);
    expect(issue!.message).toBe(
      'Primo accesso: la ricetta vale 60 giorni, fino al 31/01/2027 compreso; se la prestazione si prenota è il termine per prenotare, e la ricetta prenotata in tempo vale fino all’erogazione',
    );
    expect(issue!.source).toMatch(/^Regione Piemonte, D\.G\.R\. 2 novembre 2026, n\. 40-3255/);
    expect(specialist('subsequent', '2026-12-03', PIEMONTE)[0]!.message).toMatch(
      /^Altra tipologia di accesso: la ricetta vale 180 giorni, fino al 31\/05\/2027 compreso;/,
    );
    expect(specialist('first', '2026-12-03')[0]!.message).toMatch(
      /^La ricetta vale 180 giorni, fino al 31\/05\/2027 compreso;/,
    );
    expect(specialistValidityDays('2026-12-03', 'first', PIEMONTE)).toBe(60);
    expect(specialistValidityDays('2026-12-03', 'subsequent', PIEMONTE)).toBe(180);
  });

  it('altra tipologia di accesso (successivo o diretto): 180 giorni', () => {
    expect(specialist('subsequent')[0]!.message).toMatch(
      /^Altra tipologia di accesso: la ricetta vale 180 giorni, fino al 22\/05\/2027 compreso;/,
    );
  });

  it('senza tipo di accesso dice tutti e due i termini (R14 ferma comunque la ricetta)', () => {
    expect(specialist(null)[0]!.message).toMatch(
      /^La ricetta vale 60 giorni per il primo accesso e 180 per gli altri accessi;/,
    );
  });

  it('la ricetta dei farmaci resta a 30 giorni, con la fonte di prima', () => {
    for (const [date, region, until] of [
      ['2026-11-24', null, '23/12/2026'],
      ['2026-11-26', PIEMONTE, '25/12/2026'],
    ] as const) {
      const [issue] = of(ctx({ date, region }), 'R1');
      expect(issue!.message).toBe(`La ricetta vale 30 giorni: fino al ${until} compreso`);
      expect(issue!.source).toBe('Tabella AIFA di classificazione dei medicinali');
    }
  });

  it('con le versioni di prima anche la specialistica vale 30 giorni', () => {
    expect(specialist('first', '2026-11-23')[0]!.message).toBe(
      'La ricetta vale 30 giorni: fino al 22/12/2026 compreso',
    );
  });

  it('il promemoria prende gli stessi giorni dalla versione in vigore, con la regione dello studio', () => {
    expect(specialistValidityDays('2026-11-24', 'first')).toBe(60);
    expect(specialistValidityDays('2026-11-24', 'subsequent')).toBe(180);
    expect(specialistValidityDays('2026-11-23', 'first')).toBeNull();
    expect(specialistValidityDays('2026-11-26', 'first', PIEMONTE)).toBe(60);
    expect(specialistValidityDays('2026-11-26', 'subsequent', PIEMONTE)).toBe(180);
    expect(specialistValidityDays('2026-11-26', 'first')).toBeNull();
  });
});
