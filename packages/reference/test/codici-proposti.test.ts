import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyChanges,
  type DataRecord,
  type DiagnosisRow,
  extractRecords,
  findTranscriptions,
  includedTerms,
  indexDiagnoses,
  loadMappings,
  mappingForTranscription,
  nameWords,
  parseChanges,
  proposeDiagnoses,
  readTable,
  TRANSCRIPTIONS_DIR,
} from '../src';

/**
 * Codici ICD-9-CM proposti dalle parole del medico (D446). Sul catalogo che il programma porta con
 * sé (versione italiana 2007 con le aggiunte COVID-19) e su quello di prova delle banche dati
 * d'esempio, che usano la dimostrazione e le prove nel browser. I testi sono inventati.
 */
const mapping = mappingForTranscription(loadMappings(), 'diagnosi')!;
const asRows = (records: DataRecord[]): DiagnosisRow[] =>
  records.map((r) => ({
    code: String(r.code),
    description: String(r.description),
    parentCode: (r.parentCode as string | null) ?? null,
    includedTerms: (r.includedTerms as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    chapter: (r.chapter as string | null) ?? null,
    section: (r.section as string | null) ?? null,
  }));
function catalogue(dir: string, base: string, changes: string) {
  const { found } = findTranscriptions(dir);
  const table = (name: string) => {
    const t = found.find((f) => f.path === `${name}.json`)!;
    return readTable(readFileSync(t.csvPath), `${name}.csv`);
  };
  const list = extractRecords(mapping, table(base));
  return indexDiagnoses(
    asRows(
      applyChanges('diagnosi', list.records, parseChanges(mapping, table(changes)).changes).records,
    ),
  );
}
const real = catalogue(
  join(TRANSCRIPTIONS_DIR, 'icd9cm'),
  'icd9cm-2007-elenco-sistematico',
  'dm-2020-10-28-covid19',
);
const example = catalogue(
  join(import.meta.dirname, '..', '..', '..', 'fixtures', 'banche-dati', 'trascrizioni', 'icd9cm'),
  'diagnosi-prova',
  'covid19-prova',
);
const pairs = (text: string, index = real) =>
  proposeDiagnoses(index, text).map((p) => [p.code, p.phrase]);

const NOTE =
  'Controllo. Diabete mellito tipo 2 in buon compenso con dieta e metformina. Ipertensione arteriosa nota, valori a domicilio nella norma.';

describe('codici proposti dalle parole del medico (D446)', () => {
  it('la nota della bozza: diabete e ipertensione, con le parole del medico e dove sono', () => {
    for (const index of [real, example]) {
      const found = proposeDiagnoses(index, NOTE);
      expect(found.map((p) => [p.code, p.phrase])).toEqual([
        ['250.00', 'Diabete mellito tipo 2'],
        ['401.9', 'Ipertensione arteriosa'],
      ]);
      for (const p of found) expect(NOTE.slice(p.start, p.end)).toBe(p.phrase);
      expect(found[1]!.name).toEqual({
        code: '401',
        text: 'ipertensione (arteriosa) (essenziale) (primaria) (sistemica)',
        kind: 'termine incluso',
      });
    }
  });

  it('il tipo, scritto in cifre o in numeri romani, e le parole che scelgono il sottocodice', () => {
    expect(pairs('Diabete mellito tipo 1. Ipertensione maligna.')).toEqual([
      ['250.01', 'Diabete mellito tipo 1'],
      ['401.0', 'Ipertensione maligna'],
    ]);
    expect(pairs('Diabete mellito tipo II')).toEqual([['250.00', 'Diabete mellito tipo II']]);
    expect(pairs('Diabete mellito')).toEqual([['250.00', 'Diabete mellito']]);
    expect(pairs('Asma con riacutizzazione')).toEqual([['493.92', 'Asma con riacutizzazione']]);
  });

  it('«non specificato», «SAI», «senza menzione di …»: il codice quando il testo non dice di più', () => {
    expect(
      pairs(
        'Fibrillazione atriale, ipotiroidismo, obesità, gotta ed emicrania. Artrosi. Osteoporosi. Depressione.',
      ),
    ).toEqual([
      ['427.31', 'Fibrillazione atriale'],
      ['244.9', 'ipotiroidismo'],
      ['278.00', 'obesità'],
      ['274.9', 'gotta'],
      ['346.90', 'emicrania'],
      ['715.90', 'Artrosi'],
      ['733.00', 'Osteoporosi'],
      ['311', 'Depressione'],
    ]);
    expect(
      pairs(
        'Bronchite cronica ostruttiva. Insufficienza renale cronica. Anemia sideropenica. Carenza di vitamina D.',
      ),
    ).toEqual([
      ['491.20', 'Bronchite cronica ostruttiva'],
      ['585.9', 'Insufficienza renale cronica'],
      ['280.9', 'Anemia sideropenica'],
      ['268.9', 'Carenza di vitamina D'],
    ]);
  });

  it('niente codici dalle frasi con una negazione, un dubbio o un familiare', () => {
    expect(
      pairs(
        'Padre con diabete mellito. Non ipertensione. Sospetta fibrillazione atriale. Asma esclusa. Gotta? Familiarità per cardiopatia ischemica.',
      ),
    ).toEqual([]);
    // La negazione vale nella sua frase: la virgola e il punto la chiudono.
    expect(pairs('Nega allergie. Ipertensione arteriosa, esclusa forma secondaria.')).toEqual([
      ['401.9', 'Ipertensione arteriosa'],
    ]);
  });

  it('niente codici se mancano parole del nome, o se il codice chiede parole non scritte', () => {
    expect(
      pairs(
        'Visita di controllo. Esami nella norma. Dolore lombare dopo sforzo. Gastrite. Ipercolesterolemia. Infezione.',
      ),
    ).toEqual([]);
  });

  it('non si propongono cause esterne, complicazioni delle cure e motivi del contatto', () => {
    // 997.91 «Ipertensione» è una complicazione delle cure; V67.9 una visita di controllo.
    expect(pairs('Ipertensione')).toEqual([['401.9', 'Ipertensione']]);
    expect(pairs('Visita di controllo non specificata')).toEqual([]);
    // I termini dopo «Escl.:» non sono della voce: l'ipertensione polmonare non è la 401.
    expect(pairs('Ipertensione polmonare').map(([c]) => c)).not.toContain('401.9');
  });

  it('un codice una volta sola, alla prima frase', () => {
    expect(pairs('Diabete mellito. Diabete mellito tipo 2 in terapia.')).toEqual([
      ['250.00', 'Diabete mellito'],
    ]);
  });

  it('le parole di un nome: facoltative fra parentesi e prima di «o non specificato»', () => {
    const w = (t: string) => {
      const { required, optional } = nameWords(t);
      return { required: [...required], optional: [...optional] };
    };
    expect(
      w(
        'Diabete mellito, tipo II o non specificato, non definito se scompensato, senza menzione di complicazioni',
      ),
    ).toEqual({ required: ['diabete', 'mellito'], optional: ['tipo:2'] });
    expect(w('ipertensione (arteriosa) (essenziale)')).toEqual({
      required: ['ipertensione'],
      optional: ['arteriosa', 'essenziale'],
    });
    expect(w('Ipotiroidismo primario o SAI')).toEqual({
      required: ['ipotiroidismo'],
      optional: ['primario'],
    });
    expect(w('Asma, tipo non specificato')).toEqual({ required: ['asma'], optional: [] });
    expect(w('Carenza non specificata di vitamina D')).toEqual({
      required: ['carenza', 'vitamina', 'd'],
      optional: [],
    });
  });

  it('i termini dopo i due punti completano quello prima', () => {
    expect(
      includedTerms(
        "Iposonnia, insonnia o incapacita' a dormire associate a: | ansia | depressione (maggiore) (minore)",
        'Incl.: alta pressione sanguigna | ipertensione (arteriosa) | Escl.: elevata pressione sanguigna (796.2)',
      ),
    ).toEqual([
      "Iposonnia, insonnia o incapacita' a dormire associate a ansia",
      "Iposonnia, insonnia o incapacita' a dormire associate a depressione (maggiore) (minore)",
      'alta pressione sanguigna',
      'ipertensione (arteriosa)',
    ]);
  });
});
