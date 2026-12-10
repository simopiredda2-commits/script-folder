import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type AbbreviationRow,
  type AlphabeticRow,
  applyChanges,
  type DataRecord,
  type DiagnosisRow,
  extractRecords,
  findTranscriptions,
  includedTerms,
  indexDiagnoses,
  indexTermForms,
  loadMappings,
  mappingForTranscription,
  nameWords,
  normalizeSearchText,
  parseChanges,
  proposeDiagnoses,
  readTable,
  stem,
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
const alphabeticMapping = mappingForTranscription(loadMappings(), 'diagnosi_indice')!;
const asAlphabetic = (records: DataRecord[]): AlphabeticRow[] =>
  records.map((r) => ({
    identifier: String(r.identifier),
    parentIdentifier: (r.parentIdentifier as string | null) ?? null,
    level: Number(r.level),
    term: String(r.term),
    codes: (r.codes as string | null) ?? null,
    reference: (r.reference as string | null) ?? null,
    tableName: (r.tableName as string | null) ?? null,
  }));
const abbreviationMapping = mappingForTranscription(loadMappings(), 'diagnosi_sigle')!;
const asAbbreviations = (records: DataRecord[]): AbbreviationRow[] =>
  records.map((r) => ({
    abbreviation: String(r.abbreviation),
    words: String(r.words),
    indexIdentifier: String(r.indexIdentifier),
    indexCode: String(r.indexCode),
    code: String(r.code),
  }));
function catalogue(
  dir: string,
  base: string,
  changes: string,
  alphabetic?: string,
  abbreviations?: string,
) {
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
    alphabetic ? asAlphabetic(extractRecords(alphabeticMapping, table(alphabetic)).records) : [],
    abbreviations
      ? asAbbreviations(extractRecords(abbreviationMapping, table(abbreviations)).records)
      : [],
  );
}
const REAL_DIR = join(TRANSCRIPTIONS_DIR, 'icd9cm');
const EXAMPLE_DIR = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'fixtures',
  'banche-dati',
  'trascrizioni',
  'icd9cm',
);
const real = catalogue(REAL_DIR, 'icd9cm-2007-elenco-sistematico', 'dm-2020-10-28-covid19');
const example = catalogue(EXAMPLE_DIR, 'diagnosi-prova', 'covid19-prova');
/** Con l'indice alfabetico (D455), come nel programma quando è importato. */
const realIndex = catalogue(
  REAL_DIR,
  'icd9cm-2007-elenco-sistematico',
  'dm-2020-10-28-covid19',
  'icd9cm-2007-indice-alfabetico',
);
const exampleIndex = catalogue(EXAMPLE_DIR, 'diagnosi-prova', 'covid19-prova', 'indice-prova');
/** Con l'elenco delle sigle (D459), come nel programma quando è importato. */
const realAbbreviations = catalogue(
  REAL_DIR,
  'icd9cm-2007-elenco-sistematico',
  'dm-2020-10-28-covid19',
  'icd9cm-2007-indice-alfabetico',
  'sigle-diagnosi',
);
const exampleAbbreviations = catalogue(
  EXAMPLE_DIR,
  'diagnosi-prova',
  'covid19-prova',
  'indice-prova',
  'sigle-prova',
);
const pairs = (text: string, index = real) =>
  proposeDiagnoses(index, text).map((p) => [p.code, p.phrase]);

const NOTE =
  'Controllo. Diabete mellito tipo 2 in buon compenso con dieta e metformina. Ipertensione arteriosa nota, valori a domicilio nella norma.';

describe('codici proposti dalle parole del medico (D446)', () => {
  beforeAll(() => {
    // L'indice vero si prepara una volta, in qualche secondo.
    proposeDiagnoses(realIndex, '');
  }, 60_000);

  it('la nota della bozza: diabete e ipertensione, con le parole del medico e dove sono', () => {
    for (const index of [real, example, realIndex, exampleIndex]) {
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

describe('codici proposti con l’indice alfabetico (D455)', () => {
  const withIndex = (text: string, index = realIndex) => pairs(text, index);

  it('le parole che il catalogo non ha come nome: la voce dell’indice, con il codice terminale', () => {
    expect(
      withIndex('Ipercolesterolemia. Cistite. Faringite. Ansia. Psoriasi. Gastrite. Infezione.'),
    ).toEqual([
      ['272.0', 'Ipercolesterolemia'],
      ['595.9', 'Cistite'],
      ['462', 'Faringite'],
      ['300.00', 'Ansia'],
      ['696.1', 'Psoriasi'],
      ['535.50', 'Gastrite'],
      ['136.9', 'Infezione'],
    ]);
    // Senza l'indice il catalogo non ha queste parole da sole.
    expect(pairs('Ipercolesterolemia. Cistite. Gastrite. Infezione.')).toEqual([]);
    expect(proposeDiagnoses(realIndex, 'Ipercolesterolemia')[0]!.name).toEqual({
      code: '272.0',
      text: 'Ipercolesterolemia 272.0',
      kind: 'indice alfabetico',
    });
  });

  it('l’indice prima dei titoli che valgono solo sotto il loro padre', () => {
    // Senza l'indice: la prostatite da trichomonas e l'anemia in gravidanza.
    expect(pairs('Prostatite. Anemia.')).toEqual([
      ['131.03', 'Prostatite'],
      ['648.20', 'Anemia'],
    ]);
    expect(withIndex('Prostatite. Anemia.')).toEqual([
      ['601.9', 'Prostatite'],
      ['285.9', 'Anemia'],
    ]);
  });

  it('le voci sotto la principale, anche accordate al femminile e al plurale', () => {
    expect(
      withIndex(
        'Infezione urinaria. Bronchite acuta con broncospasmo. Anemia in insufficienza renale cronica. Gastrite cronica. Congiuntivite allergica.',
      ),
    ).toEqual([
      ['599.0', 'Infezione urinaria'],
      ['466.0', 'Bronchite acuta con broncospasmo'],
      ['285.21', 'Anemia in insufficienza renale cronica'],
      ['535.10', 'Gastrite cronica'],
      ['372.14', 'Congiuntivite allergica'],
    ]);
    expect(proposeDiagnoses(realIndex, 'Infezione urinaria')[0]!.name.text).toBe(
      'Infezione, infetto/a, infettivo/a › Urinario (tratto) NIA 599.0',
    );
  });

  it('i rimandi «V.» danno il codice della voce a cui portano', () => {
    const [a] = proposeDiagnoses(realIndex, 'Abactio');
    expect([a!.code, a!.name.text]).toEqual([
      '637.90',
      'Abactio - V. aborto, indotto: Aborto › Indotto 637.9',
    ]);
    expect(withIndex('Contusione cerebrale')).toEqual([['851.80', 'Contusione cerebrale']]);
  });

  it('se il medico dice di più di quanto dica la voce, non il suo codice generico', () => {
    // L'indice ha «Dolore › Regione lombare» e «Infezione › Urinario (tratto)»: il dolore
    // generalizzato (780.96) e l'infezione SAI (136.9) non valgono.
    expect(
      withIndex(
        'Dolore lombare dopo sforzo. Infezione delle vie urinarie. Frattura scomposta del polso.',
      ),
    ).toEqual([]);
    expect(withIndex('Dolore')).toEqual([['780.96', 'Dolore']]);
    // «Depressione maggiore» e «Cefalea tensiva» sono nomi di altri codici del catalogo (296.2
    // «Depressione maggiore, episodio singolo», 307.81 «Cefalea da tensione»): non 311 e 784.0.
    // «Emicrania senza aura»: «Con aura» è sotto l'altra riga della stessa voce principale.
    expect(withIndex('Depressione maggiore. Cefalea tensiva. Emicrania senza aura.')).toEqual([]);
    // Una parola che l'indice non distingue lascia il codice della voce, come nell'indice.
    expect(withIndex('Tosse secca. Febbre alta. Anemia lieve.')).toEqual([
      ['786.2', 'Tosse'],
      ['780.6', 'Febbre'],
      ['285.9', 'Anemia'],
    ]);
    // «SAI» nel catalogo: non vale se subito dopo c'è una parola che non è del termine.
    expect(pairs('Neoplasia')).toEqual([['239.9', 'Neoplasia']]);
    expect(pairs('Neoplasia maligna del polmone').map(([c]) => c)).not.toContain('239.9');
  });

  it('niente codici dalle negazioni, dai dubbi e dai familiari, anche con l’indice', () => {
    expect(
      withIndex('Non ipercolesterolemia. Madre con diabete. Sospetta cistite. Gastrite?'),
    ).toEqual([]);
  });

  it('le tabelle dell’ipertensione e delle neoplasie non danno nomi: la colonna la sceglie il medico', () => {
    const [h] = proposeDiagnoses(realIndex, 'Ipertensione');
    expect([h!.code, h!.name.kind]).toEqual(['401.9', 'termine incluso']);
    expect(withIndex('Carcinoma della mammella')).toEqual([]);
  });

  it('le regole su un catalogo inventato: precedenza, tabelle, rimandi, voci sotto', () => {
    const row = (code: string, description: string, parentCode: string | null = null) => ({
      code,
      description,
      parentCode,
      includedTerms: null,
      notes: null,
      chapter: 'Prova',
      section: 'Prova',
    });
    const entry = (
      identifier: string,
      term: string,
      over: Partial<AlphabeticRow> = {},
    ): AlphabeticRow => ({
      identifier,
      parentIdentifier: null,
      level: 0,
      term,
      codes: null,
      reference: null,
      tableName: null,
      ...over,
    });
    const tiny = indexDiagnoses(
      [
        row('100', 'Zeta'),
        row('100.1', 'Zeta alfa grave', '100'),
        row('100.9', 'Zeta, non specificata', '100'),
        row('200', 'Altra prova'),
      ],
      [
        entry('00001', 'Zeta', { codes: '100' }),
        entry('00002', 'Alfa grave', { parentIdentifier: '00001', level: 1, codes: '200' }),
        entry('00003', 'Gamma', { codes: '100 - -', tableName: 'ipertensione' }),
        entry('00004', 'Delta', { reference: 'V. anche zeta, alfa grave' }),
        entry('00005', 'Epsilon', { reference: 'V. zeta, alfa grave' }),
      ],
    );
    const tinyPairs = (text: string) =>
      proposeDiagnoses(tiny, text).map((p) => [p.code, p.phrase, p.name.kind]);
    // Il titolo del catalogo e la voce dell'indice usano le stesse parole: vince l'indice.
    expect(tinyPairs('Zeta alfa grave')).toEqual([['200', 'Zeta alfa grave', 'indice alfabetico']]);
    // Le voci sotto dicono di più: «Zeta alfa» non è la voce «Zeta».
    expect(tinyPairs('Zeta alfa')).toEqual([]);
    expect(tinyPairs('Zeta')).toEqual([['100.9', 'Zeta', 'indice alfabetico']]);
    // La tabella non dà nomi; «V. anche» non è un sinonimo, «V.» sì.
    expect(tinyPairs('Gamma. Delta. Epsilon.')).toEqual([['200', 'Epsilon', 'indice alfabetico']]);
  });

  it('le forme di una voce: varianti, «o», parentesi aperte, «NIA», desinenze, radici', () => {
    expect(indexTermForms('Diabete, diabetico (compensato)')).toEqual([
      'Diabete (compensato)',
      'diabetico (compensato)',
    ]);
    expect(indexTermForms('Diabete, diabetico (compensato)', true)).toEqual([
      'Diabete (compensato)',
    ]);
    expect(indexTermForms('Abrami, malattia di (ittero emolitico acquisito)')).toEqual([
      'Abrami, malattia di (ittero emolitico acquisito)',
    ]);
    expect(indexTermForms('Acuta o subacuta')).toEqual(['Acuta', 'subacuta']);
    expect(indexTermForms('Bronchite (diffusa) (ipostatica) (infettiva')).toEqual([
      'Bronchite (diffusa) (ipostatica) (infettiva)',
    ]);
    expect(indexTermForms('Ipotiroidismo NIA')).toEqual(['Ipotiroidismo']);
    expect(indexTermForms('Infezione, infetto/a, infettivo/a (opportunistica)', true)).toEqual([
      'Infezione (opportunistica)',
    ]);
    expect([stem('urinaria'), stem('urinarie'), stem('croniche'), stem('parte')]).toEqual([
      'urinari',
      'urinari',
      'cronic',
      'parte',
    ]);
  });

  it('la dimostrazione: l’indice di prova porta ai codici dell’elenco di prova', () => {
    const text = 'Ipercolesterolemia. Faringite. Gastroenterite acuta. Dislipidemia.';
    expect(pairs(text, example)).toEqual([]);
    expect(withIndex(text, exampleIndex)).toEqual([
      ['272.0', 'Ipercolesterolemia'],
      ['462', 'Faringite'],
      ['558.9', 'Gastroenterite acuta'],
      ['272.4', 'Dislipidemia'],
    ]);
    expect(withIndex(text)).toEqual(withIndex(text, exampleIndex));
  });
});

describe('sigle delle diagnosi (D459)', () => {
  beforeAll(() => {
    // Anche quando si provano solo queste: l'indice con le sigle si prepara una volta.
    proposeDiagnoses(realIndex, '');
    proposeDiagnoses(realAbbreviations, '');
  }, 60_000);
  const list = () => {
    const { found } = findTranscriptions(REAL_DIR);
    const t = found.find((f) => f.path === 'sigle-diagnosi.json')!;
    return extractRecords(
      abbreviationMapping,
      readTable(readFileSync(t.csvPath), 'sigle-diagnosi.csv'),
    ).records;
  };

  it('l’elenco: parole davanti alla sigla nella citazione, una riga per sigla, codice terminale', () => {
    const rows = list();
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.abbreviation)).size).toBe(rows.length);
    for (const r of rows) {
      const sigla = String(r.abbreviation);
      expect(String(r.quote), sigla).toContain(`(${sigla})`);
      expect(normalizeSearchText(String(r.quote)), sigla).toContain(
        `${normalizeSearchText(String(r.words))} ${sigla.toLowerCase()}`,
      );
      expect(String(r.code).startsWith(String(r.indexCode)), sigla).toBe(true);
    }
  });

  it('ogni sigla dell’elenco porta al suo codice, attraverso la voce dell’indice', () => {
    for (const r of list()) {
      const sigla = String(r.abbreviation);
      const [p] = proposeDiagnoses(realAbbreviations, `${sigla}.`);
      expect([p?.code, p?.phrase, p?.name.kind], sigla).toEqual([r.code, sigla, 'sigla']);
    }
    expect(proposeDiagnoses(realAbbreviations, 'BPCO')[0]!.name).toEqual({
      code: '496',
      text: 'BPCO, Broncopneumopatia cronica ostruttiva: Malattia, malato › Polmone NIA › Ostruttiva (cronica) (COPD) 496',
      kind: 'sigla',
    });
    // Senza l'elenco l'indice non ha le sigle.
    expect(pairs('BPCO. IMA. TVP.', realIndex)).toEqual([]);
    expect(pairs('TVP. IMA. BPCO.', realAbbreviations)).toEqual([
      ['453.40', 'TVP'],
      ['410.90', 'IMA'],
      ['496', 'BPCO'],
    ]);
  });

  it('solo scritte in maiuscolo, mai negate o dei familiari, né quando il medico dice di più', () => {
    expect(pairs('Bpco. bpco. Ima.', realAbbreviations)).toEqual([]);
    expect(pairs('Non BPCO. Padre con IMA. Sospetta TVP. OSAS?', realAbbreviations)).toEqual([]);
    // L'indice ha «Ostruttiva (cronica) (COPD) › Con › …» e le sedi dell'infarto sotto la voce.
    expect(pairs('BPCO con esacerbazione acuta. IMA inferiore.', realAbbreviations)).toEqual([]);
  });

  it('la dimostrazione: la sigla di prova porta al codice dell’elenco di prova', () => {
    expect(pairs('BPCO', exampleIndex)).toEqual([]);
    expect(pairs('BPCO', exampleAbbreviations)).toEqual([['496', 'BPCO']]);
  });
});
