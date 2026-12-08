import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  exemptionFamily,
  extractRecords,
  structureProblems,
  findReadWithoutData,
  findTranscriptions,
  loadMappings,
  mappingForTranscription,
  originsOf,
  readTable,
  TRANSCRIPTIONS_DIR,
} from '../src';

/**
 * Esenzioni del DPCM LEA (D190): l'allegato 8, malattie e condizioni croniche e invalidanti, dal
 * PDF della pagina del Ministero. Da controllare prima dell'uso (A8).
 */
const sheet = findTranscriptions(TRANSCRIPTIONS_DIR).found.find(
  (f) => f.path === 'lea/allegato-8-malattie-croniche.json',
)!;
const table = readTable(readFileSync(sheet.csvPath), 'allegato-8-malattie-croniche.csv');
const { records, problems, missingColumns } = extractRecords(
  mappingForTranscription(loadMappings(), 'esenzioni')!,
  table,
);
const byCode = new Map(records.map((r) => [String(r.code), String(r.description)]));
const column = (name: string) => table.slice(1).map((r) => r[table[0]!.indexOf(name)]!);

describe('allegato 8 del DPCM LEA: codici di esenzione delle malattie croniche (D190)', () => {
  it('una scheda intera, da controllare, dal 30/10/2026', () => {
    expect(sheet.sheet).toMatchObject({
      tipo: 'esenzioni',
      serie: 'lea-esenzioni-malattie-croniche',
      in_vigore_dal: '2026-10-30',
      controllato_da: null,
    });
    expect(sheet.sheet.solo_modifiche ?? false).toBe(false);
  });

  it('247 codici, ognuno una volta: 66 condizioni e 181 malattie della tabella di corrispondenza', () => {
    expect(missingColumns).toEqual([]);
    expect(problems).toEqual([]);
    expect(records).toHaveLength(247);
    expect(new Set(byCode.keys()).size).toBe(247);
    const bare = [...byCode.keys()].filter((c) => !c.includes('.'));
    expect(bare).toHaveLength(66);
    // Ogni codice con la malattia comincia con il codice di una condizione della prima parte.
    for (const c of byCode.keys())
      if (c.includes('.')) expect(bare, c).toContain(c.slice(0, c.indexOf('.')));
    const origins = Object.fromEntries(
      [...new Set(column('origine'))].map((o) => [
        o,
        column('origine').filter((x) => x === o).length,
      ]),
    );
    expect(origins).toEqual({
      'condizione della tabella di corrispondenza': 59,
      'prima parte': 4,
      'prima parte, su più righe': 3,
      'tabella di corrispondenza': 181,
    });
  });

  it('descrizioni ricomposte dalle celle che vanno a capo', () => {
    expect(byCode.get('013.250')).toBe('DIABETE MELLITO');
    expect(byCode.get('0031.402')).toBe(
      'IPERTENSIONE ARTERIOSA CON DANNO D’ORGANO: CARDIOPATIA IPERTENSIVA'.replace('’', "'"),
    );
    expect(byCode.get('016.070.33')).toBe(
      'EPATITE CRONICA (ATTIVA): EPATITE VIRALE B CRONICA SENZA MENZIONE DI COMA EPATICO, CON EPATITE DELTA',
    );
    expect(byCode.get('061.582.1')).toBe(
      'PATOLOGIE RENALI CRONICHE (con valori di cretinina clearance stabilmente inferiori a 85 ml/m): GLOMERULONEFRITE CRONICA CON LESIONI DI GLOMERULONEFRITE MEMBRANOSA (COMPRESA LA GLOMERULOSCLEROSI FOCALE)',
    );
    expect(byCode.get('049')).toMatch(
      /^SOGGETTI AFFETTI DA PLURIPATOLOGIE .* RISULTANTE DALL'APPLICAZIONE DI CONVALIDATE SCALE DI VALUTAZIONE$/,
    );
    expect(byCode.get('050')).toBe(
      'SOGGETTI IN ATTESA DI TRAPIANTO (RENE, CUORE, POLMONE, FEGATO, PANCREAS, CORNEA, MIDOLLO)',
    );
    // Le tre esenzioni nuove della versione 2026.
    expect(['068', '069', '070'].map((c) => byCode.has(c))).toEqual([true, true, true]);
  });

  it('le denominazioni del foglio D1 del DM 3/8/2026 sono già quelle nuove (D236)', () => {
    expect(byCode.get('039')).toBe('DEFICIT DI ORMONE DELLA CRESCITA [GH]');
    expect(byCode.get('039.253.3')).toBe('DEFICIT DI ORMONE DELLA CRESCITA [GH]');
    // Il PDF del Ministero scrive «SENSORIALI E NEUROPSICHICI», il foglio D1 «SENSORIALI,
    // NEUROPSICHICI»: si tiene il PDF, da controllare (docs/banche-dati.md).
    expect(byCode.get('051')).toBe(
      'SOGGETTI NATI CON CONDIZIONI DI GRAVI DEFICIT FISICI, SENSORIALI E NEUROPSICHICI E DEL NEUROSVILUPPO',
    );
  });

  it('HIV-2 non è un codice a parte: 020.042 con il codice aggiuntivo 079.53', () => {
    expect([...byCode.keys()].filter((c) => c.startsWith('020'))).toEqual([
      '020',
      '020.042',
      '020.V08',
    ]);
    expect(byCode.has('079.53')).toBe(false);
  });
});

/**
 * Allegato 7 del DPCM LEA: malattie rare (D195). Letto dal PDF cella per cella: una riga per
 * codice, con il nome della malattia o del gruppo, esempi, sinonimi e malattie del gruppo con un
 * codice proprio. Da controllare prima dell'uso (A8).
 */
describe('allegato 8 del DPCM LEA, terza parte: le prestazioni di ogni condizione (D338)', () => {
  const services = findTranscriptions(TRANSCRIPTIONS_DIR).found.find(
    (f) => f.path === 'lea/allegato-8-prestazioni.json',
  )!;
  const servicesTable = readTable(readFileSync(services.csvPath), 'allegato-8-prestazioni.csv');
  const out = extractRecords(
    mappingForTranscription(loadMappings(), 'esenzioni_prestazioni')!,
    servicesTable,
  );
  const of = (code: string) => out.records.filter((r) => r.exemptionCode === code);
  const printed = (name: string) => {
    const i = servicesTable[0]!.indexOf(name);
    return servicesTable.slice(1).map((r) => r[i]!);
  };

  it('una scheda intera, da controllare, dal 30/10/2026, dallo stesso PDF della prima parte', () => {
    expect(services.sheet).toMatchObject({
      tipo: 'esenzioni_prestazioni',
      serie: 'lea-esenzioni-prestazioni',
      in_vigore_dal: '2026-10-30',
      controllato_da: null,
      chiave: sheet.sheet.chiave,
      sha256_origine: sheet.sheet.sha256_origine,
    });
    expect(services.sheet.solo_modifiche ?? false).toBe(false);
  });

  it('966 voci delle 66 condizioni della prima parte: 889 prestazioni, 49 visite di controllo e 28 testi', () => {
    expect(out.missingColumns).toEqual([]);
    expect(out.problems).toEqual([]);
    expect(structureProblems('esenzioni_prestazioni', out.records)).toEqual([]);
    expect(out.records).toHaveLength(966);
    const kinds = out.records.map((r) => r.entryType);
    expect(kinds.filter((k) => k === 'prestazione')).toHaveLength(889);
    expect(kinds.filter((k) => k === 'visita_controllo')).toHaveLength(49);
    expect(kinds.filter((k) => k === 'testo')).toHaveLength(28);
    const conditions = new Set(out.records.map((r) => String(r.exemptionCode)));
    expect(conditions.size).toBe(66);
    for (const c of conditions) expect(byCode.get(c), c).toBeTruthy();
    // Le prestazioni hanno il codice, le voci senza codice la descrizione.
    for (const r of out.records)
      expect(r.entryType === 'prestazione', JSON.stringify(r)).toBe(r.serviceCode !== null);
  });

  it('i due codici corretti hanno il codice stampato accanto, che non si importa', () => {
    const corrected = printed('come_nel_pdf')
      .map((v, i) => [v, servicesTable[i + 1]!] as const)
      .filter(([v]) => v)
      .map(([v, row]) => `${row[0]} ${v} → ${row[2]}`);
    expect(corrected).toEqual(['009 92.12.3 → 99.12.3', '054 91.49.02 → 91.49.2']);
    expect(out.records.every((r) => !('come_nel_pdf' in r))).toBe(true);
  });

  it('le voci di 0A31 come nel PDF: la visita di controllo con la nota e la frequenza della visita oculistica', () => {
    expect(of('0A31').map((r) => r.serviceCode ?? r.entryType)).toEqual([
      'visita_controllo',
      '90.16.3',
      '91.49.2',
      '89.52',
      '95.02',
    ]);
    expect(of('0A31')[0]!.note).toMatch(
      /^\* NOTA: il prescrittore identifica la tipologia di visita/,
    );
    expect(of('0A31')[4]!.frequency).toBe("non più di 1 volta l'anno");
  });

  it('condizioni, simboli e alternative come stampati', () => {
    const biologic = of('009').find((r) => r.serviceCode === '99.12.3')!;
    expect(biologic).toMatchObject({
      marker: 'H',
      condition: 'In trattamento con farmaci biologici, in aggiunta alle precedenti prestazioni:',
    });
    expect(new Set(out.records.map((r) => r.marker ?? ''))).toEqual(
      new Set(['', 'H', 'R', '$', '($)', '(§)']),
    );
    expect(
      of('054')
        .filter((r) => r.entryType === 'visita_controllo')
        .map((r) => r.condition),
    ).toEqual([
      'Nelle forme precoci, NON radiologicamente evidenti (spondiloartrite assiale non radiografica):',
      'Nelle forme radiologicamente evidenti:',
    ]);
    expect(
      out.records
        .filter((r) => r.entryType === 'testo')
        .every((r) => /^[A-Z(]/.test(String(r.description))),
    ).toBe(true);
    expect(out.records.filter((r) => r.alternative)).toHaveLength(65);
  });

  it('una prestazione senza il codice o una voce senza descrizione ferma l’importazione', () => {
    expect(
      structureProblems('esenzioni_prestazioni', [
        { exemptionCode: '013', entryType: 'prestazione' },
        { exemptionCode: '013', entryType: 'testo' },
      ]).map((p) => p.field),
    ).toEqual(['serviceCode', 'description']);
    const header = servicesTable[0]!;
    const bad = extractRecords(mappingForTranscription(loadMappings(), 'esenzioni_prestazioni')!, [
      header,
      header.map((h) => (h === 'tipo' ? 'visita' : h === 'esenzione' ? '013' : 'x')),
    ]);
    expect(bad.records).toEqual([]);
    expect(bad.problems.map((p) => p.field)).toEqual(['entryType']);
  });
});

describe('allegato 7 del DPCM LEA: codici di esenzione delle malattie rare (D195)', () => {
  const rare = findTranscriptions(TRANSCRIPTIONS_DIR).found.find(
    (f) => f.path === 'lea/allegato-7-malattie-rare.json',
  )!;
  const rareTable = readTable(readFileSync(rare.csvPath), 'allegato-7-malattie-rare.csv');
  const rareRead = extractRecords(mappingForTranscription(loadMappings(), 'esenzioni')!, rareTable);
  const col = (name: string) => rareTable[0]!.indexOf(name);
  const row = (code: string) => rareTable.slice(1).find((r) => r[0] === code)!;

  it('una scheda intera, da controllare, dal 30/10/2026, in una serie sua', () => {
    expect(rare.sheet).toMatchObject({
      tipo: 'esenzioni',
      serie: 'lea-esenzioni-malattie-rare',
      in_vigore_dal: '2026-10-30',
      controllato_da: null,
    });
    expect(rare.sheet.solo_modifiche ?? false).toBe(false);
  });

  it('370 codici, ognuno una volta: 116 gruppi e 254 malattie, tutti della famiglia delle rare', () => {
    expect(rareRead.missingColumns).toEqual([]);
    expect(rareRead.problems).toEqual([]);
    const codes = rareRead.records.map((r) => String(r.code));
    expect(codes).toHaveLength(370);
    expect(new Set(codes).size).toBe(370);
    for (const c of codes) {
      expect(c, c).toMatch(/^R[A-Z][A-Z0-9]\d{3}$/);
      expect(exemptionFamily(c), c).toBe('rare');
    }
    expect(codes.filter((c) => c[2] === 'G')).toHaveLength(116);
    // Nessun codice è anche delle malattie croniche (allegato 8).
    expect(codes.filter((c) => byCode.has(c))).toEqual([]);
    expect(new Set(rareTable.slice(1).map((r) => r[col('sezione')]))).toHaveProperty('size', 16);
  });

  it('il nome è quello della malattia o del gruppo, non un esempio', () => {
    const name = (code: string) => row(code)[col('descrizione')];
    expect(name('RA0010')).toBe('HANSEN, MALATTIA DI');
    expect(name('RB0020')).toBe('RETINOBLASTOMA (ATTESTATO DI ESENZIONE RINNOVABILE DOPO 5 ANNI)');
    expect(name('RBG021')).toBe('CANCRO NON POLIPOSICO EREDITARIO DEL COLON');
    expect(name('RCG040')).toBe(
      'DIFETTI CONGENITI DEL METABOLISMO E DEL TRASPORTO DEGLI AMINOACIDI',
    );
    expect(row('RA0020')[col('sinonimi')]).toBe('LIPODISTROFIA INTESTINALE');
  });

  it('le modifiche dei fogli R1–R6 del DM 3/8/2026 sono già nella trascrizione (D236)', () => {
    const name = (code: string) => row(code)[col('descrizione')];
    // R1: malattie e gruppi nuovi.
    for (const c of ['RFG102', 'RG0041', 'RG0130', 'RI0090', 'RIG030', 'RN0071', 'RNG140'])
      expect(row(c), c).toBeTruthy();
    // R2: denominazioni nuove.
    expect(name('RC0040')).toBe(
      "PUBERTA' PRECOCE IDIOPATICA (Fino ai 14 anni compiuti per le femmine e a 15 anni compiuti per i maschi)",
    );
    expect(name('RC0080')).toMatch(/^SINDROMI LIPODISTROFICHE \(ESCLUSO: FORME SECONDARIE/);
    // R3: esempi nuovi; il foglio scrive «ALLAN-HERNDON-DURDLEY», il PDF del Ministero «Dudley».
    expect(row('RBG010')[col('esempi')]).toMatch(/NEUROFIBROMATOSI TIPO 3/i);
    expect(row('RFG102')[col('esempi')]).toMatch(/Allan-Herndon-Dudley/);
    // R4: malattie spostate nel gruppo nuovo, con il loro codice.
    expect(row('RFG102')[col('comprende_con_codice_proprio')]).toContain(
      'DRAVET, SINDROME DI (RF0061)',
    );
  });

  it('le malattie del gruppo con un codice proprio, e le lettere spaziate ricomposte', () => {
    expect(row('RCG071')[col('comprende_con_codice_proprio')]).toContain(
      'SMITH-LEMLI-OPITZ, SINDROME DI (codice RN1200)',
    );
    expect(row('RNG262')[col('esempi')]?.split(' | ')[0]).toBe('DISGENESIA GONADICA');
  });
});

/**
 * Allegato 3 del DPCM LEA (D218): il nomenclatore dei presidi per persone affette da patologia
 * diabetica e da malattie rare, dalla Gazzetta del 2017 (i decreti del 2026 non lo toccano, D216).
 * Da controllare prima dell'uso (A8).
 */
describe('allegato 3 del DPCM LEA: presidi per diabete e malattie rare (D218)', () => {
  const sheet3 = findTranscriptions(TRANSCRIPTIONS_DIR).found.find(
    (f) => f.path === 'lea/allegato-3-presidi.json',
  )!;
  const table3 = readTable(readFileSync(sheet3.csvPath), 'allegato-3-presidi.csv');
  const read3 = extractRecords(mappingForTranscription(loadMappings(), 'presidi')!, table3);
  const of = (type: string) => read3.records.filter((r) => r.entryType === type);

  it('una scheda intera, da controllare, in vigore dal giorno dopo la Gazzetta del 2017', () => {
    expect(sheet3.sheet).toMatchObject({
      tipo: 'presidi',
      serie: 'lea-presidi-diabete-malattie-rare',
      in_vigore_dal: '2017-03-19',
      controllato_da: null,
    });
    expect(sheet3.sheet.solo_modifiche ?? false).toBe(false);
  });

  it('il tipo della voce è «presidio» o «malattia_rara»: un altro valore è un problema (D232)', () => {
    const header = 'tipo;codice;descrizione;gruppo;allegato;quantita;intestazione_quantita';
    const bad = readTable(
      Buffer.from(`${header}\nmalattia rara;RCG060;Malattia di prova;Malattie rare;3;;\n`, 'utf8'),
      'prova.csv',
    );
    const read = extractRecords(mappingForTranscription(loadMappings(), 'presidi')!, bad);
    expect(read.records).toEqual([]);
    expect(JSON.stringify(read.problems)).toMatch(/«presidio» o «malattia_rara»/);
  });

  it('18 presidi in 10 gruppi e le 12 malattie rare dell’art. 13, tutti dell’allegato 3', () => {
    expect(read3.missingColumns).toEqual([]);
    expect(read3.problems).toEqual([]);
    expect(read3.records).toHaveLength(30);
    expect(of('presidio')).toHaveLength(18);
    expect(new Set(read3.records.map((r) => r.annex))).toEqual(new Set(['3']));
    expect([...new Set(of('presidio').map((r) => r.group))]).toEqual([
      'Strisce reattive per la determinazione del glucosio e dei corpi chetonici nelle urine',
      'Strisce reattive per la determinazione della glicemia nel sangue',
      'Strisce reattive per la determinazione della chetonemia',
      'Compresse reattive',
      'Lancette pungidito',
      'Penna pungidito',
      'Siringhe',
      'Aghi',
      'Apparecchi per la misurazione della glicemia',
      'Microinfusori per la somministrazione programmata dell’insulina',
    ]);
    expect(of('malattia_rara').map((r) => r.code)).toEqual([
      'RCG060',
      'RCG074',
      'RN1080',
      'RN0710',
      'RCG162',
      'RN0730',
      'RN1380',
      'RN1290',
      'RN1370',
      'RCG061',
      'RNG092',
      'RCG040',
    ]);
    for (const r of of('malattia_rara')) expect(exemptionFamily(String(r.code))).toBe('rare');
  });

  it('i codici come nell’allegato: lo stesso per più presidi, due nella stessa cella', () => {
    const code = (description: string) =>
      of('presidio').find((r) => r.description === description)?.code;
    expect(of('presidio').filter((r) => r.code === 'W0101060201')).toHaveLength(4);
    expect(code('Strisce reattive per determinazione glicemia')).toBe('W0101060101');
    expect(code('Ago per penna da insulina')).toBe('A01010102');
    expect(code('Ago a farfalla per microinfusori')).toBe('A010102');
    expect(code('Apparecchio per la misurazione della glicemia')).toBe('W0201060102 / Z12040115');
    expect(code('Apparecchio per la misurazione della chetonemia')).toBe('W020106019099');
    expect(code('Microinfusori')).toBe('Z1204021601');
  });

  it('il testo come stampato, compresa la parentesi non chiusa di RCG074', () => {
    const rare = (c: string) => of('malattia_rara').find((r) => r.code === c)?.description;
    expect(rare('RCG074')).toMatch(/\(es\. Deficit di 3 Idrossiacil Coa Deidrogenasi a catena$/);
    expect(rare('RN1370')).toBe('ALSTRÖM, SINDROME DI');
    expect(rare('RCG162')).toBe('SINDROMI DA NEOPLASIE ENDOCRINE MULTIPLE (es MEN2)');
  });

  it('l’allegato 3 ha le stesse colonne, vuote: non stampa quantità', () => {
    expect(table3[0]).toEqual([
      'tipo',
      'codice',
      'descrizione',
      'gruppo',
      'allegato',
      'quantita',
      'intestazione_quantita',
      'pagina_gu',
    ]);
    for (const r of read3.records)
      expect([r.quantity ?? '', r.quantityHeading ?? '']).toEqual(['', '']);
  });
});

/**
 * Allegato 2 del DPCM LEA (D236): gli ausili monouso, dal PDF della pagina del Ministero
 * (29/9/2026), con le modifiche dell'allegato M del DM 3/8/2026. Da controllare prima dell'uso (A8).
 */
describe('allegato 2 del DPCM LEA: ausili monouso (D236)', () => {
  const sheet2 = findTranscriptions(TRANSCRIPTIONS_DIR).found.find(
    (f) => f.path === 'lea/allegato-2-ausili-monouso.json',
  )!;
  const table2 = readTable(readFileSync(sheet2.csvPath), 'allegato-2-ausili-monouso.csv');
  const read2 = extractRecords(mappingForTranscription(loadMappings(), 'presidi')!, table2);
  const item = (code: string) => read2.records.find((r) => r.code === code)!;
  const cell = (code: string, name: string) =>
    table2.find((r) => r[1] === code)![table2[0]!.indexOf(name)];

  it('una scheda intera, da controllare, in vigore dal 30/10/2026 come il DM 3/8/2026', () => {
    expect(sheet2.sheet).toMatchObject({
      tipo: 'presidi',
      serie: 'lea-presidi-ausili-monouso',
      in_vigore_dal: '2026-10-30',
      controllato_da: null,
    });
    expect(sheet2.sheet.solo_modifiche ?? false).toBe(false);
    expect(sheet2.sheet.atto).toMatch(
      /allegato 2: ausili monouso, aggiornato dal DM 3 agosto 2026/,
    );
  });

  it('87 presidi dell’allegato 2 in 21 gruppi, nell’ordine dell’allegato, ogni codice una volta', () => {
    expect(read2.missingColumns).toEqual([]);
    expect(read2.problems).toEqual([]);
    expect(read2.records).toHaveLength(87);
    expect(new Set(read2.records.map((r) => r.entryType))).toEqual(new Set(['presidio']));
    expect(new Set(read2.records.map((r) => r.annex))).toEqual(new Set(['2']));
    const codes = read2.records.map((r) => String(r.code));
    expect(new Set(codes).size).toBe(87);
    for (const c of codes) expect(c).toMatch(/^(?:04|09)\.\d{2}\.\d{2}\.\d{3}$/);
    expect([...new Set(read2.records.map((r) => r.group))]).toEqual([
      '09.15 ausili per tracheostomia/laringectomia',
      '09.18.04 sacche per stomia, a un pezzo, a fondo chiuso',
      '09.18.05 sacche per stomia, a più pezzi, a fondo chiuso',
      '09.18.07 sacche per stomia, a un pezzo, a fondo aperto con valvola anti-reflusso',
      '09.18.08 sacche per stomia, a più pezzi, a fondo aperto con valvola anti-reflusso',
      "09.18.24 ausili per l'irrigazione dell'intestino",
      '09.18.30 protettori dello stoma e cute peristomale',
      '04.49 prodotti per il trattamento delle lesioni cutanee',
      'lubrificante per cateterismo',
      '09.24.03 cateteri vescicali a permanenza (o autostatici)',
      '09.24.06 cateteri vescicali a intermittenza',
      '09.24.21 catetere maschile esterno per urina',
      '09.27 raccoglitori di urina',
      "09.30 ausili assorbenti l'urina (ed altre deiezioni)",
      '09.30.12 ausili assorbenti per bambini',
      '09.30.18 ausili assorbenti per adulti',
      '09.30.21 ausili assorbenti da indossare',
      '09.30.24 biancheria monouso protettiva per adulti',
      '09.30.39 sistema di fissaggio per pannolini ed assorbenti',
      '09.30.42 ausili assorbenti monuso non indossabili',
      '09.31.06 ausili per incontinenza fecale',
    ]);
    const count = (group: string) => read2.records.filter((r) => r.group === group).length;
    expect(count('04.49 prodotti per il trattamento delle lesioni cutanee')).toBe(19);
    expect(count('09.24.06 cateteri vescicali a intermittenza')).toBe(8);
  });

  it('le modifiche dell’allegato M del DM 3/8/2026: refusi (M1) e denominazioni (M2)', () => {
    expect(item('09.15.03.021').description).toBe('adesivi stomali per laringectomizzati');
    expect(item('09.15.03.024').description).toBe('filtri umidificatori per laringectomizzati');
    expect(item('09.15.03.003').group).toBe('09.15 ausili per tracheostomia/laringectomia');
    expect(item('09.24.21.003')).toMatchObject({
      description: 'guaina (catetere maschile esterno)',
      group: '09.24.21 catetere maschile esterno per urina',
    });
    const text = read2.records.map((r) => `${r.description} ${r.group}`).join('\n');
    expect(text).not.toMatch(/condom|guaina in materiale ipoallergenico|tracheostomia$/m);
  });

  it('le voci che dicono solo una misura hanno davanti la loro etichetta, senza note', () => {
    expect(item('04.49.03.103').description).toBe(
      'medicazioni in alginato (classe M040402 - Cnd): cm 15 x 15 (corrispondente ad una superficie attiva di 225 cm² +/- 10%)',
    );
    expect(item('09.27.04.003').description).toBe(
      "sacca di raccolta dell'urina, da gamba: monouso",
    );
    expect(item('09.30.39.003').description).toBe(
      'mutanda di fissaggio, elasticizzata, riutilizzabile, priva di lattice: extra-grande',
    );
    expect(item('09.30.18.048').description).toMatch(
      /^assorbente .*\(sagomato, .*\): misura grande$/,
    );
    // Le due serie dei 09.30.21 si distinguono anche nel nome, non solo nel codice.
    for (const c of ['003', '006', '009'])
      expect(item(`09.30.21.${c}`).description).not.toMatch(/più elevata capacità/);
    for (const c of ['012', '015', '018'])
      expect(item(`09.30.21.${c}`).description).toMatch(
        /\) \[…\] allo scopo di realizzare una più elevata capacità di assorbimento: taglia /,
      );
    const descriptions = read2.records.map((r) => String(r.description));
    expect(new Set(descriptions).size).toBe(87);
    // Niente note, righe o spazi doppi; l'esponente è «cm²», non «cm2» o «cm 2».
    for (const d of descriptions) expect(d).not.toMatch(/\bNOTA\b|\n|\s{2}|cm ?2 \+\/-/);
    expect(descriptions.filter((d) => d.includes('cm² +/- 10%'))).toHaveLength(14);
    // Il campo «Prodotto» della prescrizione ne tiene 500: la voce più lunga ne ha 401.
    expect(Math.max(...descriptions.map((d) => d.length))).toBe(401);
    expect(item('09.30.24.063').description).toMatch(/al momento del cambio\.$/);
  });

  it('il testo come stampato, compresi i refusi dell’allegato', () => {
    expect(item('09.30.42.003').group).toMatch(/monuso non indossabili$/);
    expect(item('09.30.24.063').description).toMatch(/morbido e ipoallegenico/);
    expect(item('09.30.04.060').description).toMatch(/con moderate perdita di urina\.$/);
    expect(item('09.18.05.006').description).toMatch(/in una cicatrice \+ sacca a fondo chiuso\)$/);
    expect(item('09.21.18.003')).toMatchObject({
      description: 'lubrificante per cateterismo',
      group: 'lubrificante per cateterismo',
    });
  });

  it('quantità e intestazione della loro colonna, come stampate, si importano (D237)', () => {
    expect(table2[0]).toEqual([
      'tipo',
      'codice',
      'descrizione',
      'gruppo',
      'allegato',
      'quantita',
      'intestazione_quantita',
      'pagina_pdf',
    ]);
    expect(item('09.15.03.003')).toMatchObject({ quantity: '4', quantityHeading: 'quantità/anno' });
    expect(item('09.18.05.003')).toMatchObject({
      quantity: '20 + 60',
      quantityHeading: 'quantità erogabile',
    });
    expect(item('09.31.06.006').quantity).toBe('2/anno');
    expect(item('09.30.12.045').quantity).toBe('120');
    // 09.30.12, 09.30.21 e 09.30.24 non hanno un'intestazione loro: quella sopra, della classe 09.30.
    for (const c of ['09.30.04.060', '09.30.12.042', '09.30.21.018', '09.30.24.063'])
      expect(item(c).quantityHeading, c).toBe('quantità massima erogabile');
    const counts = Object.fromEntries(
      ['quantità erogabile', 'quantità massima erogabile', 'quantità/anno', ''].map((h) => [
        h,
        read2.records.filter((r) => (r.quantityHeading ?? '') === h).length,
      ]),
    );
    expect(counts).toEqual({
      'quantità erogabile': 36,
      'quantità massima erogabile': 14,
      'quantità/anno': 8,
      '': 29,
    });
    // Senza colonna delle quantità (09.18.24, 09.18.30, 04.49, lubrificante) niente quantità; le
    // due voci 09.15 aggiunte dal foglio M1 hanno la colonna ma la cella vuota.
    for (const r of read2.records.filter((x) => !x.quantityHeading))
      expect(r.quantity ?? '').toBe('');
    expect(cell('09.15.03.021', 'quantita')).toBe('');
    expect(cell('09.31.06.009', 'pagina_pdf')).toBe('10');
  });
});

describe('famiglie dei codici di esenzione (D190)', () => {
  it('cronici con le cifre, rari con R e una lettera, gli altri per le lettere iniziali', () => {
    expect(
      ['013', '013.250', '0A31', 'RA0010', 'rbg010', 'E01', 'M50', 'T01', 'DEMO'].map(
        exemptionFamily,
      ),
    ).toEqual(['croniche', 'croniche', 'croniche', 'rare', 'rare', 'E', 'M', 'T', 'DEMO']);
  });
});

describe('allegati 4 e 4D del DPCM LEA: note del nomenclatore (D276)', () => {
  const noteSheet = findTranscriptions(TRANSCRIPTIONS_DIR).found.find(
    (f) => f.path === 'lea/allegato-4-note.json',
  )!;
  const noteTable = readTable(readFileSync(noteSheet.csvPath), 'allegato-4-note.csv');
  const notes = extractRecords(
    mappingForTranscription(loadMappings(), 'note_prestazioni')!,
    noteTable,
  );
  const byNational = new Map(notes.records.map((r) => [String(r.nationalCode), r]));

  it('una scheda intera, da controllare, dal 30/10/2026, in una serie sua', () => {
    expect(noteSheet.sheet).toMatchObject({
      tipo: 'note_prestazioni',
      serie: 'lea-note-nomenclatore',
      in_vigore_dal: '2026-10-30',
      controllato_da: null,
    });
    expect(noteSheet.sheet.solo_modifiche ?? false).toBe(false);
  });

  it('374 codici, una nota ciascuno: 221 condizioni di erogabilità e 153 indicazioni di appropriatezza', () => {
    expect(notes.missingColumns).toEqual([]);
    expect(notes.problems).toEqual([]);
    expect(notes.records).toHaveLength(374);
    expect(byNational.size).toBe(374);
    const kinds = notes.records.map((r) => r.noteKind);
    expect(kinds.filter((k) => k === 'condizione')).toHaveLength(221);
    expect(kinds.filter((k) => k === 'appropriatezza')).toHaveLength(153);
    expect(new Set(notes.records.map((r) => r.note)).size).toBe(112);
  });

  it('il testo come stampato nell’allegato 4D, con le righe unite', () => {
    expect(byNational.get('22.71.1')).toMatchObject({
      note: '2',
      noteKind: 'condizione',
      noteText: 'Generalità della popolazione',
    });
    expect(byNational.get('23.01')).toMatchObject({
      note: '3',
      noteText:
        'A) 0-14 anni. B) Condizioni di vulnerabilità sanitaria; C) Condizioni di vulnerabilità sociale',
    });
    // Il rimando della nota 1 è il testo della nota.
    expect(byNational.get('11.99.2')).toMatchObject({ note: '1', noteText: 'allegato 4 B' });
    expect(notes.records.every((r) => !/\n|\s{2}/.test(String(r.noteText)))).toBe(true);
  });

  it('un tipo che non è «condizione» o «appropriatezza» è un problema, non una nota', () => {
    const header = noteTable[0]!;
    const bad = extractRecords(mappingForTranscription(loadMappings(), 'note_prestazioni')!, [
      header,
      header.map((h) =>
        h === 'tipo_nota'
          ? 'condizione di erogabilità'
          : h === 'codice_nomenclatore'
            ? '22.71.1'
            : h === 'numero_nota'
              ? '2'
              : 'testo',
      ),
    ]);
    expect(bad.records).toEqual([]);
    expect(bad.problems.map((p) => p.field)).toEqual(['noteKind']);
  });
});

/** Il DM 3/8/2026: la parte 3 mandata da Simone e il PDF solo della pagina del Ministero (D415). */
const DM_2026_PDFS = [
  'cf7286f73af4df3079c76a6575b1e3c47fd2f0a24832b802fe5b2708cef427a5',
  'b971d3e67eca7aefa6a65a9aa8dc0a88d4e26b5d79e89c6eec380050582b29d4',
];

describe('file d’origine dei LEA (D327): i PDF della pagina del Ministero, con l’impronta registrata', () => {
  const lea = join(TRANSCRIPTIONS_DIR, 'lea');
  const sheets = findTranscriptions(lea);
  const read = findReadWithoutData(lea);
  const provenances = readFileSync(
    join(import.meta.dirname, '../../../docs/provenienze.md'),
    'utf8',
  );
  const transcribed = new Set(
    sheets.found.flatMap((f) => originsOf(f.sheet).map((o) => `${o.fonte}/${o.chiave}`)),
  );

  it('ogni scheda dice da quali PDF viene, con impronte registrate nelle provenienze', () => {
    expect(sheets.invalid).toEqual([]);
    expect(sheets.found.map((f) => f.path).sort()).toEqual([
      'allegato-10-maternita.json',
      'allegato-2-ausili-monouso.json',
      'allegato-3-presidi.json',
      'allegato-4-note.json',
      'allegato-4a-densitometria.json',
      'allegato-7-malattie-rare.json',
      'allegato-8-malattie-croniche.json',
      'allegato-8-prestazioni.json',
      'allegato-9-assistenza-termale-2026.json',
      'allegato-9-assistenza-termale.json',
    ]);
    for (const f of sheets.found) {
      const origins = originsOf(f.sheet);
      // L'allegato 9 dal 30/10/2026 è l'allegato F del DM 3/8/2026, che non è fra i PDF della
      // pagina (D415): nessuna origine in sync; la nota dice da quali PDF, con l'impronta registrata.
      if (f.path === 'allegato-9-assistenza-termale-2026.json') {
        expect(origins).toEqual([]);
        for (const h of DM_2026_PDFS) {
          expect(f.sheet.nota, h).toContain(h);
          expect(provenances, h).toContain(h);
        }
        continue;
      }
      expect(origins.length, f.path).toBeGreaterThan(0);
      for (const o of origins) {
        expect(o.fonte, f.path).toBe('salute_lea_allegati');
        expect(provenances, `${f.path}: ${o.chiave}`).toContain(o.sha256);
      }
    }
    // Le note del nomenclatore vengono da due PDF: l'allegato 4 e l'allegato 4D.
    const notes = sheets.found.find((f) => f.path === 'allegato-4-note.json')!;
    expect(originsOf(notes.sheet).map((o) => o.chiave)).toEqual([
      'Allegato_4_Nomenclatore_prestazioni_di_assistenza_specialistica_ambulatoriale.pdf',
      'Allegato_4_D_Elenco_note_e_corrispondenti_condizioni_di_erogabilit_-indicazioni_appropriatezza_prescrittiva.pdf',
    ]);
  });

  it('dieci PDF letti e senza dati, con l’impronta letta, nessuno anche trascritto', () => {
    expect(read.invalid).toEqual([]);
    expect(read.found).toHaveLength(10);
    for (const d of read.found) {
      expect(d.fonte, d.chiave).toBe('salute_lea_allegati');
      expect(provenances, d.chiave).toContain(d.sha256_origine);
      expect(transcribed.has(`${d.fonte}/${d.chiave}`), d.chiave).toBe(false);
      // Il testo si legge nel rapporto dell'importazione: niente codici delle decisioni né percorsi.
      for (const text of [d.documento, d.motivo])
        expect(text, d.chiave).not.toMatch(/\bD\d{2,3}\b|\.(md|json|csv|pdf)\b|docs\//);
    }
    // Tutti i diciannove PDF della pagina: gli allegati 4A, 9 e 10 sono trascritti dal 4/12/2026 (D350).
    expect(new Set([...transcribed, ...read.found.map((d) => `${d.fonte}/${d.chiave}`)]).size).toBe(
      19,
    );
  });
});

describe('allegati 4A, 9 e 10 del DPCM LEA (D350)', () => {
  const found = findTranscriptions(TRANSCRIPTIONS_DIR).found;
  const mapping = mappingForTranscription(loadMappings(), 'lea_elenchi')!;
  const load = (base: string) => {
    const f = found.find((x) => x.path === `lea/${base}.json`)!;
    const t = readTable(readFileSync(f.csvPath), `${base}.csv`);
    return { sheet: f.sheet, table: t, ...extractRecords(mapping, t) };
  };
  const a4 = load('allegato-4a-densitometria');
  const a9 = load('allegato-9-assistenza-termale');
  const a9f = load('allegato-9-assistenza-termale-2026');
  const a10 = load('allegato-10-maternita');
  const kinds = (r: typeof a9.records) =>
    r.reduce<Record<string, number>>((m, x) => {
      m[String(x.entryType)] = (m[String(x.entryType)] ?? 0) + 1;
      return m;
    }, {});

  it('quattro schede intere, da controllare: il 4A e il 9 dal 2017, il 10 e il 9 dell’allegato F dal 30/10/2026', () => {
    for (const [x, serie, fonte, from] of [
      [a4, 'lea-allegato-4a', 'salute_lea_allegati', '2017-03-19'],
      [a9, 'lea-allegato-9', 'salute_lea_allegati', '2017-03-19'],
      [a9f, 'lea-allegato-9', null, '2026-10-30'],
      [a10, 'lea-allegato-10', 'salute_lea_allegati', '2026-10-30'],
    ] as const) {
      expect(x.sheet).toMatchObject({
        tipo: 'lea_elenchi',
        serie,
        fonte,
        in_vigore_dal: from,
        controllato_da: null,
      });
      expect(x.missingColumns).toEqual([]);
      expect(x.problems).toEqual([]);
      expect(structureProblems('lea_elenchi', x.records)).toEqual([]);
      // L'ordine del PDF, senza buchi.
      expect(x.records.map((r) => r.position)).toEqual(x.records.map((_, i) => i + 1));
    }
  });

  it('il 4A: 44 voci, i fattori maggiori e i minori, con le due note', () => {
    expect(a4.records).toHaveLength(44);
    expect(kinds(a4.records)).toEqual({ testo: 2, criterio: 42 });
    expect(new Set(a4.records.map((r) => r.annex))).toEqual(new Set(['4A']));
    expect(a4.records.filter((r) => r.note).map((r) => String(r.note).slice(0, 18))).toEqual([
      '1 La Chemioterapia',
      '2 La Radioterapia ',
    ]);
  });

  it('il 9, del 2017 e dell’allegato F: 114 patologie con il codice ICD-9-CM, 23 forme cliniche e 35 prestazioni', () => {
    for (const x of [a9, a9f]) {
      expect(kinds(x.records)).toEqual({
        testo: 2,
        diagnosi: 114,
        forma_clinica: 23,
        prestazione: 35,
      });
      const codes = x.records.filter((r) => r.entryType === 'diagnosi').map((r) => r.code);
      expect(new Set(codes).size).toBe(codes.length);
      // Ogni forma clinica segue la sua patologia, che dice «limitatamente alle seguenti forme cliniche».
      x.records.forEach((r, i) => {
        if (r.entryType !== 'forma_clinica') return;
        const parent = String(r.code).slice(0, -1);
        const before = x.records
          .slice(0, i)
          .reverse()
          .find((y) => y.entryType === 'diagnosi')!;
        expect(before.code, String(r.code)).toBe(parent);
        expect(String(before.description), parent).toMatch(
          /limitatamente alle seguenti forme cliniche:$/,
        );
      });
    }
  });

  it('l’allegato F è il 9 del 2017 con quattro descrizioni cambiate, come stampate (D415)', () => {
    const head = a9.table[0]!;
    expect(a9f.table[0]).toEqual(head);
    expect(a9f.table).toHaveLength(a9.table.length);
    const at = (name: string) => head.indexOf(name);
    const changed: string[][] = [];
    a9.table.slice(1).forEach((row, i) => {
      const next = a9f.table[i + 1]!;
      head.forEach((name, j) => {
        if (name !== 'pagina_pdf' && row[j] !== next[j])
          changed.push([row[at('codice')]!, name, row[j]!, next[j]!]);
      });
    });
    expect(changed.map(([code, name]) => [code, name])).toEqual([
      ['719.34', 'descrizione'],
      ['716.50', 'descrizione'],
      ['691', 'descrizione'],
      ['89.93.4', 'descrizione'],
    ]);
    const now = Object.fromEntries(changed.map(([code, , , text]) => [code, text]));
    expect(now['719.34']).toMatch(/articolazioni interfalangeee della mano$/);
    expect(now['716.50']).toBe('Poliartropatia o poliartrite non specificata sede non specificata');
    expect(now['691']).toBe('Dermatite seborroica non specificata');
    expect(now['89.93.4']).toMatch(/^Ciclo di ventilazione polmonare controllate comprendente:/);
    // Le pagine sono quelle dell'allegato F nella parte 3 del DM.
    const pages = a9f.table.slice(1).map((r) => r[at('pagina_pdf')]);
    expect([...new Set(pages)]).toEqual(['65', '66', '67', '68', '69', '70']);
  });

  it('il 10: 10A, 10B e 10C in ordine; il codice corretto ha accanto quello stampato', () => {
    expect([...new Set(a10.records.map((r) => r.annex))]).toEqual(['10A', '10B', '10C']);
    expect(a10.records).toHaveLength(94);
    const i = a10.table[0]!.indexOf('come_nel_pdf');
    const corrected = a10.table.slice(1).filter((r) => r[i]);
    expect(corrected.map((r) => [r[a10.table[0]!.indexOf('codice')], r[i]])).toEqual([
      ['91.23.F', '91.23.7'],
    ]);
  });

  it('una diagnosi, una forma clinica o una prestazione senza il codice giusto ferma l’importazione', () => {
    const base = { annex: '9', section: 'S', description: 'D', position: 1 };
    expect(
      structureProblems('lea_elenchi', [
        { ...base, entryType: 'diagnosi', code: null },
        { ...base, entryType: 'forma_clinica', code: '654.6' },
        { ...base, entryType: 'prestazione', code: 'abc' },
        { ...base, entryType: 'criterio', code: 'c.' },
        { ...base, entryType: 'diagnosi', code: '715.90' },
      ]).map((p) => p.index),
    ).toEqual([0, 1, 2]);
  });
});
