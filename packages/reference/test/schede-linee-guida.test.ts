import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { loadGuidelineCards, GUIDELINE_CARDS_DIR } from '../src/guideline-cards';

const cards = loadGuidelineCards();
const card = (key: string) => cards.find((c) => c.chiave === key)!;
const provenienze = readFileSync(
  join(import.meta.dirname, '..', '..', '..', 'docs', 'provenienze.md'),
  'utf8',
);

/** I numeri scritti nei valori di una fascia («< 130», «100–125», «tra 49 e 58», «≥ 90»). */
const numbers = (s: string) => [...s.matchAll(/\d+/g)].map((m) => Number(m[0]));

describe('schede delle linee guida (D367, D372–D374, D445, D453, D454)', () => {
  it('ci sono le sei schede, con le fasce nell’ordine della fonte', () => {
    expect(cards.map((c) => `${c.chiave} ${c.forma}`)).toEqual([
      'filtrato-kdigo-2024 banda',
      'glicemia-digiuno-iss banda',
      'hba1c-diagnosi-oms-2011 banda',
      'hba1c-obiettivi-sid-amd obiettivi',
      'ldl-nota13 obiettivi',
      'pressione-esh-2023 pressione',
    ]);
    expect(card('ldl-nota13').fasce.map((f) => ('valori' in f ? f.valori : ''))).toEqual([
      '< 130',
      '< 115',
      '< 100',
      '< 70',
    ]);
    expect(card('filtrato-kdigo-2024').fasce.map((f) => f.nome)).toEqual([
      'G5',
      'G4',
      'G3b',
      'G3a',
      'G2',
      'G1',
    ]);
    const bp = card('pressione-esh-2023');
    expect(
      bp.forma === 'pressione' && bp.fasce.map((f) => `${f.sistolica}|${f.diastolica}`),
    ).toEqual([
      '< 120|< 80',
      '120–129|80–84',
      '130–139|85–89',
      '140–159|90–99',
      '160–179|100–109',
      '≥ 180|≥ 110',
    ]);
  });

  it('la glicata nella diagnosi: soglia dell’OMS in mmol/mol, accanto agli obiettivi (D453)', () => {
    const d = card('hba1c-diagnosi-oms-2011');
    const o = card('hba1c-obiettivi-sid-amd');
    expect(d.forma).toBe('banda');
    if (d.forma === 'pressione' || o.forma === 'pressione')
      throw new Error('non è una scheda d’esame');
    expect(d.fasce.map((f) => ('valori' in f ? `${f.valori} ${f.nome}` : ''))).toEqual([
      '< 48 ',
      '≥ 48 diabete',
    ]);
    // La fascia del diabete non dà un limite: il limite si sceglie sotto la soglia.
    expect(d.fasce.map((f) => ('limite' in f ? (f.limite?.testo ?? null) : null))).toEqual([
      '< 48 mmol/mol',
      null,
    ]);
    // Stessi esami della scheda degli obiettivi: il referto della glicata le mostra tutte e due.
    expect(d.esami).toEqual(o.esami);
    // La soglia viene dall'OMS, i mmol/mol dalla linea guida SID e AMD letta per gli obiettivi.
    expect(d.fonti.map((f) => f.atto)).toEqual(['WHO/NMH/CHP/CPM/11.1', o.fonti[0]!.atto]);
    expect(d.fonti[1]!.sha256).toBe(o.fonti[0]!.sha256);
    expect('motivo' in d.passo).toBe(true);
    // La gravidanza non è nella fonte: le note che vede il medico non la nominano.
    expect(d.note.join(' ')).not.toMatch(/gravidanza/u);
  });

  it('ogni documento ha l’impronta, scritta anche in docs/provenienze.md, e nessuno ha controllato', () => {
    for (const c of cards) {
      expect(c.controllato_da).toBeNull();
      expect(c.licenza.length).toBeGreaterThan(20);
      for (const f of c.fonti) {
        expect(f.sha256, `${c.chiave}: ${f.titolo}`).toBeTruthy();
        expect(provenienze.includes(f.sha256!), `${c.chiave}: ${f.sha256}`).toBe(true);
      }
    }
  });

  it('il passo si riproduce solo dalla Nota 13, atto pubblico; per le altre il motivo', () => {
    expect(cards.filter((c) => 'testo' in c.passo).map((c) => c.chiave)).toEqual(['ldl-nota13']);
  });

  it('nessuna scheda rimanda a condizioni d’uso da leggere (M8, D454)', () => {
    for (const c of cards) {
      const text = `${c.licenza} ${'motivo' in c.passo ? c.passo.motivo : ''}`;
      expect(text, c.chiave).not.toMatch(/M8|da leggere|non rispond/u);
    }
  });

  it('il limite di ogni fascia ha i numeri scritti nella fascia', () => {
    for (const c of cards) {
      if (c.forma === 'pressione') continue;
      for (const f of c.fasce) {
        if (!f.limite) continue;
        const n = numbers(f.valori);
        const l = f.limite;
        const label = `${c.chiave} ${f.chiave}`;
        if (l.op === 'tra') expect([l.min, l.max], label).toEqual(n);
        else if (l.op === '<') expect([l.max], label).toEqual(n);
        // «100–125» con il limite «≤ 125»; «60–89» con il limite «≥ 60».
        else if (l.op === '≤') expect(n.at(-1), label).toBe(l.max);
        else expect(n[0], label).toBe(l.min);
        expect(l.testo, label).toContain(c.esami.unita);
      }
    }
  });

  it('le tinte vanno da 1 a 6, una per fascia, nell’ordine delle classi', () => {
    for (const c of cards) {
      const t = c.fasce.map((f) => f.tinta);
      expect(new Set(t).size, c.chiave).toBe(t.length);
    }
  });

  it('rifiuta un limite senza i suoi numeri e un’espressione del nome sbagliata', () => {
    const dir = mkdtempSync(join(tmpdir(), 'schede-'));
    const base = JSON.parse(readFileSync(join(GUIDELINE_CARDS_DIR, 'ldl-nota13.json'), 'utf8'));
    base.fasce[0].limite = { op: '<', min: 1, testo: '< 1 mg/dL', nome: 'x' };
    writeFileSync(join(dir, 'a.json'), JSON.stringify(base));
    expect(() => loadGuidelineCards(dir)).toThrow(/il limite non ha i numeri del suo segno/);
    const bad = JSON.parse(readFileSync(join(GUIDELINE_CARDS_DIR, 'ldl-nota13.json'), 'utf8'));
    bad.esami.nomi = ['(ldl'];
    writeFileSync(join(dir, 'a.json'), JSON.stringify(bad));
    expect(() => loadGuidelineCards(dir)).toThrow(/espressione regolare non valida/);
  });
});
