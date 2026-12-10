import { describe, expect, it } from 'vitest';
import {
  drugStems,
  foldText,
  hasFiscalCode,
  highlights,
  indexSources,
  loadRcpSections,
  loadSnlgCatalog,
  nameCandidates,
  questionTerms,
  rcpSectionsFor,
  searchSources,
  stemWord,
  type SourcePassage,
} from '../src';

/**
 * «Cerca nelle fonti» (D460): i dati delle fonti (le sezioni della scheda tecnica e l'elenco delle
 * linee guida dell'ISS) e il motore, con passi di prova scritti qui.
 */
describe('Dati di «Cerca nelle fonti» (D460)', () => {
  it('le linee guida concluse dell’ISS: quante ne conta la pagina, ognuna con il suo indirizzo', () => {
    const c = loadSnlgCatalog();
    expect(c.linee_guida).toHaveLength(c.totale);
    expect(c.fonti).toHaveLength(8);
    for (const f of c.fonti) expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(c.linee_guida.find((g) => g.titolo === 'Gestione dell’endometriosi')?.url).toBe(
      'https://www.iss.it/-/gestione-endometriosi',
    );
  });

  it('le sezioni della scheda tecnica: quelle dell’allegato 2, ogni parola porta a una sezione sola', () => {
    const r = loadRcpSections();
    expect(r.sezioni.map((s) => s.numero)).toEqual(
      ['4.1', '4.2', '4.3', '4.4', '4.5', '4.6', '4.7', '4.8', '4.9'].concat([
        '5.1',
        '5.2',
        '5.3',
        '6.1',
        '6.2',
        '6.3',
        '6.4',
        '6.5',
        '6.6',
      ]),
    );
    expect(r.sezioni.find((s) => s.numero === '4.3')?.titolo).toBe('Controindicazioni');
    const stemsOf = (words: readonly string[]) => [
      ...new Set(words.map((w) => stemWord(foldText(w)))),
    ];
    const stems = r.sezioni.flatMap((s) => stemsOf(s.parole));
    expect(new Set(stems).size).toBe(stems.length);
    // Nessuna parola che si toglie dalla domanda (e «guida», che sta in «linee guida»).
    for (const s of r.sezioni) {
      expect(questionTerms(s.parole.join(' '))).toHaveLength(stemsOf(s.parole).length);
    }
    expect(r.sezioni.flatMap((s) => s.parole)).not.toContain('guida');
  });
});

const passage = (
  id: string,
  titolo: string,
  testo: string,
  cercaAnche?: string,
): SourcePassage => ({
  id,
  tipo: 'atto',
  fonte: 'Atto di prova',
  titolo,
  dove: null,
  testo,
  motivo: null,
  cercaAnche: cercaAnche ?? null,
  data: '2026-01-01',
  etichettaData: 'in vigore dal',
  collegamenti: [],
});

const INDEX = indexSources([
  passage('renale', 'Esenzione 023', 'Insufficienza renale cronica', '023'),
  passage('epatica', 'Esenzione di prova', 'Insufficienza epatica'),
  passage('ecografia', 'Prestazione di prova', 'Ecografia renale'),
  passage('glicata', 'Prestazione 90.28.1', 'Hb - Emoglobina glicata', '90.28.1 nota 7'),
  passage('bpco', 'Esenzione 057', 'Broncopneumopatia cronica ostruttiva'),
  passage('sigla', 'Esenzione di prova', 'Spirometria nella BPCO'),
]);
const ids = (q: string, abbreviations?: ReadonlyMap<string, string>) =>
  searchSources(INDEX, questionTerms(q, abbreviations)).hits.map((h) => h.passage.id);

describe('Motore di «Cerca nelle fonti» (D460)', () => {
  it('radici: singolare e plurale, con e senza accenti, «-mente» tolto', () => {
    expect(stemWord('controindicazioni')).toBe(stemWord('controindicazione'));
    expect(stemWord('renale')).toBe(stemWord('renali'));
    expect(stemWord('esercizio')).toBe(stemWord('esercizi'));
    expect(stemWord('fianchi')).toBe(stemWord('fianco'));
    expect(questionTerms('Fertilità')[0]!.alternatives[0]).toEqual([stemWord('fertilita')]);
    expect(stemWord('frequentemente')).toBe(stemWord('frequente'));
  });

  it('le parole in qualunque forma, evidenziate dove sono', () => {
    const r = searchSources(INDEX, questionTerms('insufficienze renali'));
    expect(r.hits.map((h) => h.passage.id)).toEqual(['renale']);
    expect(r.hits[0]!.highlights.testo).toEqual([
      [0, 13],
      [14, 20],
    ]);
  });

  it('almeno tre parole su cinque di quelle che le fonti hanno; le altre non contano', () => {
    // Tre parole: bastano due. L'ecografia ne ha una sola.
    expect(ids('insufficienza renale epatica').sort()).toEqual(['epatica', 'renale']);
    const r = searchSources(INDEX, questionTerms('quando posso zzzz insufficienza epatica'));
    expect(r.unknown).toEqual(['zzzz']);
    expect(r.hits.map((h) => h.passage.id)).toEqual(['epatica']);
    expect(questionTerms('quando posso')).toEqual([]);
  });

  it('i codici solo uguali', () => {
    expect(ids('023')).toEqual(['renale']);
    expect(ids('90.28.1')).toEqual(['glicata']);
    expect(ids('90.28')).toEqual([]);
    expect(ids('nota 7')).toEqual(['glicata']);
    // Anche nelle evidenze: «90.28» non segna «90.28.1».
    expect(highlights('Prestazione 90.28.1', ['90.28'])).toEqual([]);
    expect(highlights('Prestazione 90.28.1', ['90.28.1'])).toEqual([[12, 19]]);
  });

  it('una sigla scritta in maiuscolo vale anche per le parole intere (D459)', () => {
    const sigle = new Map([['BPCO', 'Broncopneumopatia cronica ostruttiva']]);
    expect(ids('BPCO', sigle).sort()).toEqual(['bpco', 'sigla']);
    // In minuscolo no: è una parola come le altre.
    expect(ids('bpco', sigle)).toEqual(['sigla']);
  });

  it('le sezioni della scheda tecnica nominate e le parole che possono essere un principio attivo', () => {
    const sections = loadRcpSections().sezioni;
    const terms = questionTerms('Metformina: controindicazioni in gravidanza?');
    expect(rcpSectionsFor(terms, sections).map((s) => s.numero)).toEqual(['4.3', '4.6']);
    expect(drugStems(terms, sections)).toEqual([stemWord('metformina')]);
    expect(drugStems(questionTerms('acido 4.3 dose'), sections)).toEqual([]);
  });
});

describe('Dati dei pazienti nella domanda (D460)', () => {
  it('il codice fiscale, anche con l’omocodia, numerico, STP o ENI', () => {
    expect(hasFiscalCode('terapia di RSSMRA80A01H501U')).toBe(true);
    expect(hasFiscalCode('rssmra80a01h501u')).toBe(true);
    expect(hasFiscalCode('RSSMRA8LA01H5LMU')).toBe(true);
    expect(hasFiscalCode('codice 12345678901')).toBe(true);
    expect(hasFiscalCode('STP0010000000001')).toBe(true);
    expect(hasFiscalCode('nota 13, AIC 012345678, E11.9, 90.28.1')).toBe(false);
  });

  it('i nomi di una, due o tre parole, senza accenti', () => {
    const c = nameCandidates('Visita di De Luca Nicolò');
    expect(c).toEqual(expect.arrayContaining(['de luca', 'nicolo', 'de luca nicolo', 'visita']));
    expect(nameCandidates("D'Amico")).toEqual(['d', 'd amico', 'amico']);
  });
});
