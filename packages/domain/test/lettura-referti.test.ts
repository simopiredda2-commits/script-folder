import { describe, expect, it } from 'vitest';
import { buildFiscalCode } from '../src/codice-fiscale';
import { placedFromOcr, placedFromPdf, readLabReport, type PlacedText } from '../src/lab-reading';

/* Referti inventati (D370): laboratorio, paziente, medico che firma e valori sono di prova. */

const H = 9;
const RIGHT = 567;
const width = (t: string) => t.length * H * 0.5;
type C = [number, string];
const at = (page: number, y: number, ...cells: C[]): PlacedText[] =>
  cells.map(([x, text]) => ({ page, x, y, width: width(text), height: H, text }));
/** Un intervallo allineato a destra, come lo stampano molti laboratori. */
const R = (text: string): C => [RIGHT - width(text), text];

const CF = buildFiscalCode({
  surname: 'Bianchi',
  name: 'Anna',
  birthDate: '1960-02-01',
  sex: 'F',
  placeCode: 'H501',
});
const SIGNER_CF = buildFiscalCode({
  surname: 'Rossi',
  name: 'Mario',
  birthDate: '1970-01-01',
  sex: 'M',
  placeCode: 'H501',
});

const header = (page: number) =>
  at(page, 170, [40, 'Esame'], [250, 'Esito'], [480, 'Valori di riferimento']);

const REFERTO: PlacedText[] = [
  ...at(1, 30, [200, 'Laboratorio di prova Alfa'], [420, 'srl']),
  ...at(1, 42, [200, 'Analisi cliniche']),
  ...at(1, 90, [330, 'Bianchi Anna']),
  ...at(1, 101, [330, 'Data di nascita: 01/02/1960']),
  ...at(1, 112, [330, `Codice fiscale: ${CF}`]),
  ...at(1, 123, [330, 'Prelievo del 10/11/2026 08:30']),
  ...header(1),
  ...at(1, 192, [40, 'EMOCROMO (Sangue)']),
  ...at(1, 203, [40, 'Contaglobuli automatico']),
  ...at(1, 214, [40, '.']),
  ...at(1, 225, [44, 'WBC Leucociti'], [250, '6,1 K/ul'], R('4,0 - 11,0')),
  ...at(1, 236, [44, 'NEU Neutrofili'], [250, '3,20 K/ul'], R('1,80 - 7,00')),
  ...at(1, 247, [40, '.']),
  ...at(1, 258, [44, 'NEU Neutrofili'], [250, '52,0 %'], R('40,0 - 75,0')),
  ...at(1, 269, [44, 'PLT Piastrine'], [250, '480 K/ul'], R('140 - 440')),
  ...at(1, 291, [40, 'COAGULAZIONE PT (Plasma)']),
  ...at(1, 302, [40, 'met. coagulativo']),
  ...at(1, 313, [44, 'Attività'], [250, '95,0 %'], R('70,0 - 100,0')),
  ...at(1, 324, [44, 'I.N.R.'], [250, '1,02'], R('Range in terapia:')),
  ...at(1, 335, R('Prevenzione 2.0-3.0')),
  ...at(1, 346, R('Protesi meccaniche 2.5-3.5')),
  ...at(1, 368, [40, 'GLUCOSIO (Siero)'], [250, '92 mg/dl'], R('60 - 100 (fonte)')),
  ...at(1, 379, [40, 'met. enzimatico']),
  ...at(1, 401, [40, 'COLESTEROLO totale (Siero)'], [250, '189 mg/dl'], R('desiderabile: < 200')),
  ...at(1, 412, [40, 'met. enzimatico'], R('attenzione: 200-239')),
  ...at(1, 423, R('alto: > 240')),
  ...at(1, 445, [40, 'GPT/ALT (Siero)'], [250, '21 UI/l'], R('< 45')),
  ...at(1, 456, [40, '(transaminasi)']),
  ...at(1, 478, [40, 'e-GFR (CKD-EPI)'], [250, '94,94'], R('> 60,00')),
  ...at(1, 489, [40, 'LIPASI (Siero)'], [250, '23 U/L'], R('≤ 64')),
  ...at(
    1,
    800,
    [40, 'Data accettazione: 10/11/2026; data referto: 11/11/2026'],
    [500, 'Pag. 1 / 2'],
  ),
  ...at(2, 30, [200, 'Laboratorio di prova Alfa']),
  ...at(2, 90, [330, 'Bianchi Anna']),
  ...at(2, 112, [330, `Codice fiscale: ${CF}`]),
  ...header(2),
  ...at(2, 192, [40, 'ESAME URINE']),
  ...at(2, 203, [40, 'Linee guida']),
  ...at(2, 214, [44, 'pH'], [250, '6,0'], R('5,0 - 9,0')),
  ...at(2, 225, [44, 'Peso specifico'], [250, '1,025'], R('1,000 - 1,035')),
  ...at(2, 236, [44, 'Proteine'], [250, 'Negative mg/dl'], R('< 50,000')),
  ...at(2, 247, [44, 'Esterasi'], [250, 'Negativa µl'], R('< 25')),
  ...at(2, 258, [40, 'ESAME DEL SEDIMENTO']),
  ...at(2, 269, [44, 'Osservazioni'], [250, 'Nulla di rilevante']),
  ...at(2, 291, [40, 'SANGUE OCCULTO FECI'], [250, '<25,00 ng/ml'], R('< 100,00 Negativo')),
  ...at(2, 302, [40, 'met. immunologico']),
  ...at(2, 313, [40, 'Interpretazione:'], [250, 'Negativo'], R('Negativo')),
  ...at(2, 345, [40, 'I risultati sono interpretabili solo nel contesto clinico']),
  ...at(2, 375, [330, 'Il Direttore']),
  ...at(2, 386, [40, `Firma: Dott. Rossi Mario - ${SIGNER_CF}`]),
  ...at(2, 800, [40, 'Data referto: 11/11/2026'], [500, 'Pag. 2 / 2']),
];

describe('lettura dei referti di laboratorio (D370)', () => {
  it('righe, gruppi, intervalli su più righe, unità, codice fiscale, data e laboratorio', () => {
    const r = readLabReport(REFERTO);
    const rows = r.righe.map((x) => [
      x.pagina,
      x.esame,
      x.valore,
      x.unita ?? '',
      x.minimo ?? '',
      x.massimo ?? '',
      x.intervallo ?? '',
    ]);
    expect(rows).toEqual([
      [1, 'EMOCROMO: WBC Leucociti', '6,1', 'K/ul', '4,0', '11,0', ''],
      [1, 'EMOCROMO: NEU Neutrofili (K/ul)', '3,20', 'K/ul', '1,80', '7,00', ''],
      [1, 'EMOCROMO: NEU Neutrofili (%)', '52,0', '%', '40,0', '75,0', ''],
      [1, 'EMOCROMO: PLT Piastrine', '480', 'K/ul', '140', '440', ''],
      [1, 'COAGULAZIONE PT: Attività', '95,0', '%', '70,0', '100,0', ''],
      [
        1,
        'COAGULAZIONE PT: I.N.R.',
        '1,02',
        '',
        '',
        '',
        'Range in terapia: Prevenzione 2.0-3.0; Protesi meccaniche 2.5-3.5',
      ],
      // La nota fra parentesi dopo l'intervallo resta sul referto allegato.
      [1, 'GLUCOSIO (Siero)', '92', 'mg/dl', '60', '100', ''],
      [
        1,
        'COLESTEROLO totale (Siero)',
        '189',
        'mg/dl',
        '',
        '',
        'desiderabile: < 200; attenzione: 200-239; alto: > 240',
      ],
      [1, 'GPT/ALT (Siero)', '21', 'UI/l', '', '45', ''],
      [1, 'e-GFR (CKD-EPI)', '94,94', '', '60,00', '', ''],
      [1, 'LIPASI (Siero)', '23', 'U/L', '', '64', ''],
      [2, 'ESAME URINE: pH', '6,0', '', '5,0', '9,0', ''],
      [2, 'ESAME URINE: Peso specifico', '1,025', '', '1,000', '1,035', ''],
      [2, 'ESAME URINE: Proteine', 'Negative', 'mg/dl', '', '50,000', ''],
      [2, 'ESAME URINE: Esterasi', 'Negativa', 'µl', '', '25', ''],
      [2, 'ESAME DEL SEDIMENTO: Osservazioni', 'Nulla di rilevante', '', '', '', ''],
      [2, 'SANGUE OCCULTO FECI', '<25,00', 'ng/ml', '', '', '< 100,00 Negativo'],
      [2, 'SANGUE OCCULTO FECI: Interpretazione', 'Negativo', '', '', '', 'Negativo'],
    ]);
    // Il codice fiscale del paziente, non quello di chi firma; la data del referto, non del prelievo.
    expect(r.codiceFiscale).toBe(CF);
    expect(r.dataReferto).toBe('2026-11-11');
    expect(r.laboratorio).toBe('Laboratorio di prova Alfa srl');
    expect(r.avvisi).toEqual([]);
    expect(r.righe.some((x) => x.incerto)).toBe(false);
  });

  it('colonna delle unità, data «Referto del», nessun codice fiscale: l’avviso', () => {
    const r = readLabReport([
      ...at(1, 30, [40, 'Poliambulatorio di prova Beta']),
      ...at(1, 60, [40, 'Referto del 03/12/2026']),
      ...at(1, 100, [40, 'Analisi'], [250, 'Risultato'], [340, 'Unità'], [420, 'Intervallo']),
      ...at(1, 124, [40, 'Emoglobina glicata'], [250, '6,4'], [340, '%'], [420, '4,0 - 6,0']),
      ...at(1, 135, [40, 'Ferritina'], [256, '15'], [340, 'ng/ml'], [420, '30 - 400']),
    ]);
    expect(r.righe).toEqual([
      {
        esame: 'Emoglobina glicata',
        valore: '6,4',
        unita: '%',
        minimo: '4,0',
        massimo: '6,0',
        pagina: 1,
      },
      { esame: 'Ferritina', valore: '15', unita: 'ng/ml', minimo: '30', massimo: '400', pagina: 1 },
    ]);
    expect(r.dataReferto).toBe('2026-12-03');
    expect(r.laboratorio).toBe('Poliambulatorio di prova Beta');
    expect(r.codiceFiscale).toBeNull();
    expect(r.avvisi).toEqual([
      'Il codice fiscale non è sul referto: controlla che sia di questo paziente.',
    ]);
  });

  it('senza la riga d’intestazione: nome e valore, con l’avviso; la riga intera divisa negli spazi', () => {
    const r = readLabReport([
      ...at(1, 50, [40, `C.F. ${CF}`]),
      ...at(1, 80, [40, 'Glicemia'], [200, '98'], [260, 'mg/dl'], [330, '70 - 99']),
      // Una riga sola allineata con gli spazi, come la scrivono alcune stampanti PDF.
      {
        page: 1,
        x: 40,
        y: 91,
        width: 400,
        height: H,
        text: 'Creatinina        1,4 mg/dl        0,6 - 1,2',
      },
      ...at(1, 102, [40, 'Note del laboratorio']),
    ]);
    expect(r.righe.map((x) => [x.esame, x.valore, x.unita, x.minimo, x.massimo])).toEqual([
      ['Glicemia', '98', 'mg/dl', '70', '99'],
      ['Creatinina', '1,4', 'mg/dl', '0,6', '1,2'],
    ]);
    expect(r.codiceFiscale).toBe(CF);
    expect(r.avvisi).toEqual([
      'Il referto non ha la riga «Esame, Esito, Valori di riferimento»: controlla con più attenzione nomi e valori.',
      'La data del referto non è stata trovata: scrivila a mano.',
    ]);
  });

  it('scansione: righe sulla linea di base, valori incerti, trattini e unità letti male', () => {
    const word = (text: string, x0: number, y1: number, confidence = 95) => ({
      text,
      confidence,
      bbox: { x0, y0: y1 - 30, x1: x0 + text.length * 15, y1 },
    });
    // La linea su cui poggia la riga, leggermente inclinata come in una scansione.
    const line = (y: number, ...words: ReturnType<typeof word>[]) => ({
      words,
      baseline: { x0: 0, y0: y, x1: 2000, y1: y + 6 },
    });
    const items = placedFromOcr(1, [
      line(400, word('Esame', 100, 400), word('Esito', 700, 405)),
      line(400, word('Valori', 1300, 405), word('di', 1400, 405), word('riferimento', 1440, 406)),
      // Le parentesi e la «g» scendono sotto la riga: restano sulla riga del nome.
      line(
        470,
        word('Glucosio', 100, 470),
        word('(Siero)', 240, 482),
        word('9?', 700, 475, 41),
        word('mg/dl', 760, 484),
      ),
      line(470, word('60', 1300, 476), word('-', 1345, 476), word('100', 1370, 476)),
      // Il trattino dell'intervallo non letto; «UI/I» per «UI/l».
      line(520, word('GPT', 100, 520), word('21', 700, 525), word('UI/I', 760, 525)),
      line(520, word('13', 1300, 526), word('49', 1370, 526)),
      line(570, word('Urea', 100, 570), word('34', 700, 575), word('mg/di', 760, 584)),
      line(570, word('49', 1300, 576), word('13', 1370, 576)),
      // La virgola persa: «17» con l'intervallo «0,0 - 6,0» è da controllare, anche se letto con fiducia.
      line(620, word('Eosinofili', 100, 620), word('17', 700, 625), word('%', 760, 625)),
      line(620, word('0,0', 1300, 626), word('-', 1345, 626), word('6,0', 1370, 626)),
      line(670, word('Basofili', 100, 670), word('0,5', 700, 675), word('%', 760, 675)),
      line(670, word('0,0', 1300, 676), word('-', 1345, 676), word('1,5', 1370, 676)),
      // La O al posto dello zero, nel limite e nel valore: si legge lo zero, da controllare.
      line(720, word('Colesterolo', 100, 720), word('212', 700, 725), word('mg/dl', 760, 734)),
      line(720, word('O', 1300, 726), word('-', 1345, 726), word('200', 1370, 726)),
      line(770, word('Ferritina', 100, 770), word('1O,5', 700, 775), word('ng/ml', 760, 784)),
      line(770, word('0,0', 1300, 776), word('-', 1345, 776), word('20,0', 1370, 776)),
      // La parola «o» resta una parola: l'intervallo resta un testo.
      line(820, word('Proteine', 100, 820), word('Assenti', 700, 825)),
      line(820, word('assenti', 1300, 826), word('o', 1420, 826), word('tracce', 1450, 826)),
      // Il gruppo sanguigno: la O seguita da altre parole non è un numero.
      line(
        870,
        word('Gruppo', 100, 870),
        word('O', 700, 875),
        word('Rh', 740, 875),
        word('positivo', 800, 875),
      ),
    ]);
    const r = readLabReport(items);
    expect(
      r.righe.map((x) => [
        x.esame,
        x.valore,
        x.unita,
        x.minimo,
        x.massimo,
        x.intervallo,
        x.incerto ?? false,
      ]),
    ).toEqual([
      ['Glucosio (Siero)', '9?', 'mg/dl', '60', '100', undefined, true],
      ['GPT', '21', 'UI/l', '13', '49', undefined, false],
      // Due numeri con il primo maggiore non sono un intervallo: restano un testo.
      ['Urea', '34', 'mg/dl', undefined, undefined, '49 13', false],
      ['Eosinofili', '17', '%', '0,0', '6,0', undefined, true],
      ['Basofili', '0,5', '%', '0,0', '1,5', undefined, false],
      ['Colesterolo', '212', 'mg/dl', '0', '200', undefined, true],
      ['Ferritina', '10,5', 'ng/ml', '0,0', '20,0', undefined, true],
      ['Proteine', 'Assenti', undefined, undefined, undefined, 'assenti o tracce', false],
      ['Gruppo', 'O Rh positivo', undefined, undefined, undefined, undefined, false],
    ]);
    expect(r.avvisi).toContain('4 valori letti non sono sicuri: sono segnati da controllare.');
    // Nel testo di un PDF i caratteri sono quelli stampati: lo stesso valore non è segnato.
    const text = readLabReport([
      ...header(1),
      ...at(1, 192, [40, 'Eosinofili'], [250, '17 %'], R('0,0 - 6,0')),
      ...at(1, 212, [40, 'Colesterolo'], [250, '212 mg/dl'], R('O - 200')),
    ]);
    expect(text.righe[0]?.incerto).toBeUndefined();
    // Nel testo di un PDF la O è quella stampata: non si cambia.
    expect(text.righe[1]).toMatchObject({ valore: '212', intervallo: 'O - 200' });
    expect(text.righe[1]?.minimo).toBeUndefined();
  });

  it('il codice fiscale di chi firma non vale; uno sbagliato è segnalato', () => {
    const signer = readLabReport([
      ...at(1, 50, [40, `Firmato da Dott. Rossi Mario ${SIGNER_CF}`]),
      ...header(1),
      ...at(1, 192, [40, 'Urea'], [250, '34 mg/dl'], R('13 - 49')),
    ]);
    expect(signer.codiceFiscale).toBeNull();
    const wrong = `${CF.slice(0, 15)}${CF.at(-1) === 'A' ? 'B' : 'A'}`;
    const bad = readLabReport([...at(1, 50, [40, `Codice fiscale: ${wrong}`]), ...header(1)]);
    expect(bad.codiceFiscale).toBe(wrong);
    expect(bad.avvisi).toContain(
      `Il codice fiscale letto (${wrong}) non è valido: controlla il referto.`,
    );
    expect(bad.avvisi).toContain('Nessun esame riconosciuto nel referto: scrivi i valori a mano.');
  });

  it('più di 100 esami: si tengono i primi, con l’avviso', () => {
    const many = Array.from({ length: 105 }, (_, i) =>
      at(1, 200 + i * 11, [40, `Esame di prova ${i + 1}`], [250, `${i + 1}`], R('1 - 200')),
    ).flat();
    const r = readLabReport([...header(1), ...many]);
    expect(r.righe).toHaveLength(100);
    expect(r.avvisi[0]).toBe(
      'Il referto ha 105 esami: si registrano i primi 100; gli altri si scrivono in un secondo momento.',
    );
  });

  it('dai pezzi di pdf.js: y dal basso diventa y dall’alto; i contenuti marcati si saltano', () => {
    expect(
      placedFromPdf(2, 842, [
        { str: 'Urea', transform: [9, 0, 0, 9, 40, 700], width: 18, height: 9 },
        { type: 'beginMarkedContent' },
        { str: '  ', transform: [9, 0, 0, 9, 80, 700], width: 4, height: 9 },
      ]),
    ).toEqual([{ page: 2, x: 40, y: 142, width: 18, height: 9, text: 'Urea' }]);
  });
});
