import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRINT_LAYOUT,
  fieldIssues,
  fillOfficialForm,
  fillTemplate,
  layoutIssues,
  missingData,
  templateIssues,
  usesPlace,
  type CertificateTemplate,
  type TemplateContext,
} from '../src/certificate-templates';

/** Un modello di prova: testo inventato, non quello di un atto. */
const sample = (): CertificateTemplate => ({
  key: 'modello-di-prova',
  title: 'Certificato di prova',
  version: '2026-11-18',
  official: true,
  source: {
    act: 'Atto di prova, allegato A',
    url: 'https://www.esempio.invalid/atto',
    checkedOn: '2026-11-18',
  },
  validityMonths: 12,
  forDoctor: ['Nota per il medico, non stampata.'],
  fields: [
    { key: 'data_esame', label: 'Data dell’esame', type: 'data', required: true },
    {
      key: 'esito',
      label: 'Esito',
      type: 'scelta',
      required: true,
      options: ['primo esito', 'secondo esito'],
    },
    { key: 'note', label: 'Note', type: 'testo_lungo', required: false, max: 20 },
  ],
  body: [
    'Si certifica che {{paziente.cognome}} {{paziente.nome}}, nato/a a {{paziente.nato_a}} il {{paziente.nato_il}}, ha eseguito l’esame il {{campo.data_esame}}: {{campo.esito}}.',
    '{{campo.note}}',
    '{{rilascio.luogo}}, {{rilascio.data}} – {{medico.nome_cognome}}',
  ],
  signature: 'Timbro e firma del medico',
});

const context = (): TemplateContext => ({
  patient: {
    cognome: 'Rossi',
    nome: 'Prova',
    sesso: 'F',
    nato_a: 'Comune di prova',
    nato_il: '01/02/1980',
    codice_fiscale: 'RSSPRV80B41X001X',
    residenza: 'Via di prova 1, Comune di prova',
    provincia_nascita: 'XX',
    comune_residenza: 'Comune di prova',
    provincia_residenza: 'XX',
    indirizzo: 'Via di prova',
    numero_civico: '1',
    cap: '10100',
    telefono: '',
    email: '',
  },
  doctor: {
    nome_cognome: 'Medica Inventata',
    codice_fiscale: 'X',
    codice_regionale: '',
    timbro: '',
  },
  issue: { luogo: 'Comune di prova', data: '18/11/2026' },
});

/**
 * Un modello sul modulo ufficiale di un ente (D321), di prova: nomi dei campi del PDF inventati,
 * come le scelte. Il PDF non serve qui: lo legge il servizio.
 */
const onForm = (): CertificateTemplate => ({
  key: 'modulo-di-prova',
  title: 'Modulo di prova',
  version: '2026-12-02',
  official: true,
  source: {
    act: 'Modulo di prova',
    url: 'https://www.esempio.invalid/modulo',
    checkedOn: '2026-12-02',
  },
  validityMonths: null,
  forDoctor: [],
  fields: [
    {
      key: 'richiesta',
      label: 'Richiesta',
      type: 'scelta',
      required: true,
      boxes: true,
      options: ['Prima', 'Seconda'],
    },
    { key: 'evento', label: 'Data dell’evento', type: 'data', required: true, notAfterIssue: true },
    {
      key: 'visita',
      label: 'Data della visita',
      type: 'data',
      required: true,
      notBefore: 'evento',
      notAfterIssue: true,
    },
    { key: 'altro', label: 'Altro', type: 'scelta', required: true, options: ['SI', 'NO'] },
    {
      key: 'quale',
      label: 'Quale',
      type: 'testo',
      required: true,
      onlyWhen: { field: 'altro', value: 'SI' },
    },
    {
      key: 'dettaglio',
      label: 'Dettaglio',
      type: 'scelta',
      required: false,
      requiredWhen: { field: 'richiesta', value: 'Seconda' },
      options: ['uno', 'due'],
    },
  ],
  body: [],
  signature: 'Firma del medico',
  officialForm: {
    file: 'moduli/modulo-di-prova.pdf',
    sha256: 'a'.repeat(64),
    texts: [
      { label: 'Cognome', fields: ['Cognome'], value: '{{paziente.cognome}}' },
      {
        label: 'Nato il',
        fields: ['Nascita'],
        value: '{{paziente.nato_il}}',
        dateFormat: 'GG/MM/AA',
      },
      { label: 'Telefono', fields: ['Tel'], value: '{{paziente.telefono}}', optional: true },
      { label: 'Evento', fields: ['Evento'], value: '{{campo.evento}}', dateFormat: 'GG/MM/AA' },
      { label: 'Visita', fields: ['Visita'], value: '{{campo.visita}}' },
      { label: 'Quale', fields: ['Quale1', 'Quale2'], value: '{{campo.quale}}', optional: true },
      { label: 'Data', fields: ['Data'], value: '{{rilascio.data}}', dateFormat: 'GG/MM/AA' },
      { label: 'Timbro', fields: ['Timbro'], value: '{{medico.timbro}}', optional: true },
    ],
    marks: [
      { when: { field: 'richiesta', value: 'Prima' }, boxes: [{ field: 'Gruppo', state: 'S1' }] },
      { when: { field: 'richiesta', value: 'Seconda' }, boxes: [{ field: 'Gruppo', state: 'S2' }] },
      { when: { field: 'altro', value: 'SI' }, boxes: [{ field: 'Gruppo', state: 'S3' }] },
      { when: { field: 'altro', value: 'NO' }, boxes: [{ field: 'Gruppo', state: 'S4' }] },
      {
        when: { field: 'dettaglio', value: 'uno' },
        boxes: [
          { field: 'Dettagli', state: 'D1' },
          { field: 'Sotto', state: 'A' },
        ],
      },
      {
        when: { field: 'dettaglio', value: 'due' },
        boxes: [
          { field: 'Dettagli', state: 'D1' },
          { field: 'Sotto', state: 'B' },
        ],
      },
    ],
  },
});

describe('modelli dei certificati (tappa 13)', () => {
  it('un modello ben fatto non ha problemi', () => {
    expect(templateIssues(sample())).toEqual([]);
  });

  it('segnaposto sconosciuti, campi non usati, ufficiale senza fonte, scelta senza opzioni', () => {
    const t = sample();
    t.body.push('{{paziente.indirizzo_segreto}} {{campo.non_dichiarato}}');
    t.fields.push({ key: 'avanzo', label: 'Avanzo', type: 'testo', required: false });
    t.fields.push({ key: 'senza', label: 'Senza opzioni', type: 'scelta', required: false });
    t.body.push('{{campo.senza}}');
    expect(templateIssues(t)).toEqual([
      'Campo «Senza opzioni»: una scelta ha bisogno delle opzioni',
      'Segnaposto sconosciuto: {{paziente.indirizzo_segreto}}',
      "Segnaposto di un campo che non c'è: {{campo.non_dichiarato}}",
      'Campo «avanzo» dichiarato ma non usato nel testo',
    ]);
    expect(templateIssues({ ...sample(), source: null })).toEqual([
      'Un modello ufficiale ha sempre la sua fonte',
    ]);
    // Un modello dello studio non ha una fonte.
    expect(templateIssues({ ...sample(), official: false, source: null })).toEqual([]);
    // Un giorno che non esiste non è una data (D431).
    expect(templateIssues({ ...sample(), version: '2026-02-30' })).toContain(
      'Versione del modello: serve la data AAAA-MM-GG',
    );
  });

  it('modello proposto (D160): testo nostro con la base di legge e che cosa resta da verificare', () => {
    const proposed = { ...sample(), official: false, proposal: 'Da verificare con il medico.' };
    expect(templateIssues(proposed)).toEqual([]);
    expect(templateIssues({ ...proposed, source: null })).toEqual([
      'Un modello proposto ha sempre la sua base di legge',
    ]);
    expect(templateIssues({ ...proposed, proposal: ' ' })).toEqual([
      'Modello proposto: manca che cosa resta da verificare',
    ]);
    expect(templateIssues({ ...proposed, official: true })).toEqual([
      'Un modello ufficiale ha il testo dell’atto: non è un modello proposto',
    ]);
  });

  it('i valori dei campi: obbligatori, date, scelte, lunghezza, campi sconosciuti', () => {
    expect(fieldIssues(sample(), { data_esame: '2026-11-10', esito: 'primo esito' })).toEqual([]);
    expect(fieldIssues(sample(), { data_esame: '2026-02-30', esito: 'primo esito' })).toEqual([
      'Data dell’esame: non è una data',
    ]);
    expect(
      fieldIssues(sample(), {
        data_esame: '10/11/2026',
        esito: 'un altro',
        note: 'x'.repeat(21),
        intruso: 'sì',
      }),
    ).toEqual([
      'Data dell’esame: non è una data',
      'Esito: scegli uno dei valori proposti',
      'Note: al massimo 20 caratteri',
      'Campo sconosciuto: «intruso»',
    ]);
    expect(fieldIssues(sample(), {})).toEqual([
      'Data dell’esame: da compilare',
      'Esito: da compilare',
    ]);
  });

  it('il testo: dati del paziente dalla cartella, date dei campi in italiano', () => {
    const filled = fillTemplate(sample(), context(), {
      data_esame: '2026-11-10',
      esito: 'primo esito',
    });
    expect(filled.title).toBe('Certificato di prova');
    expect(filled.paragraphs[0]).toBe(
      'Si certifica che Rossi Prova, nato/a a Comune di prova il 01/02/1980, ha eseguito l’esame il 10/11/2026: primo esito.',
    );
    expect(filled.paragraphs[2]).toBe('Comune di prova, 18/11/2026 – Medica Inventata');
  });

  it('i dati che mancano nella cartella o nel profilo si dicono prima', () => {
    const ctx = context();
    ctx.patient.nato_a = '';
    ctx.issue.luogo = ' ';
    expect(missingData(sample(), ctx)).toEqual([
      'Paziente: manca comune di nascita',
      'Rilascio: manca luogo del rilascio',
    ]);
  });

  it('struttura comune (D158): riferimento dalla fonte, note, luogo e data, altre firme', () => {
    // Il testo di prova scrive già luogo e data con i suoi segnaposto: la riga comune non si ripete.
    const filled = fillTemplate(sample(), context(), {
      data_esame: '2026-11-10',
      esito: 'primo esito',
    });
    expect(filled).toMatchObject({
      reference: 'Atto di prova, allegato A',
      notes: [],
      placeDate: null,
      otherSignatures: [],
    });
    // Senza segnaposto di luogo e data, la riga comune c'è; con la parola scelta dal modello.
    const t: CertificateTemplate = {
      ...sample(),
      body: ['{{paziente.cognome}}: {{campo.esito}}, {{campo.data_esame}}. {{campo.note}}'],
      source: { ...sample().source!, publication: 'Gazzetta di prova n. 1' },
      notes: ['(1) Nota del modello.'],
      otherSignatures: ['In fede, il dichiarante'],
    };
    expect(
      fillTemplate(t, context(), { data_esame: '2026-11-10', esito: 'primo esito' }),
    ).toMatchObject({
      reference: 'Atto di prova, allegato A (Gazzetta di prova n. 1)',
      notes: ['(1) Nota del modello.'],
      placeDate: 'Luogo e data: Comune di prova, 18/11/2026',
      otherSignatures: ['In fede, il dichiarante'],
    });
    const plain = { ...t, placeDateLabel: '', reference: 'Riferimento scritto nel modello' };
    expect(
      fillTemplate(plain, context(), { data_esame: '2026-11-10', esito: 'primo esito' }),
    ).toMatchObject({
      reference: 'Riferimento scritto nel modello',
      placeDate: 'Comune di prova, 18/11/2026',
    });
  });

  it('le scelte con le caselle si stampano come nel modello cartaceo, con la X sulla scelta', () => {
    const t = sample();
    t.fields[1] = { ...t.fields[1]!, boxes: true };
    const filled = fillTemplate(t, context(), { data_esame: '2026-11-10', esito: 'secondo esito' });
    expect(filled.paragraphs[0]).toContain(': [ ] primo esito   [X] secondo esito.');
  });

  it('caselle solo sulle scelte; note senza segnaposto e senza righe vuote', () => {
    const t = sample();
    t.fields[0] = { ...t.fields[0]!, boxes: true };
    t.notes = ['Nota con {{paziente.cognome}}', ' '];
    t.otherSignatures = [''];
    expect(templateIssues(t)).toEqual([
      'Campo «Data dell’esame»: le caselle sono per le scelte',
      'Le note hanno righe vuote',
      'Le note non hanno segnaposto: sono uguali in ogni certificato',
      'Una delle altre firme è vuota',
    ]);
  });

  it('modulo ufficiale (D321): un modello ben fatto, senza testo suo e senza luogo', () => {
    expect(templateIssues(onForm())).toEqual([]);
    expect(usesPlace(onForm())).toBe(false);
    expect(usesPlace(sample())).toBe(true);
    // Senza i segnaposto del rilascio nel testo, la riga comune «Luogo e data» stampa il luogo.
    expect(usesPlace({ ...sample(), body: ['Testo'] })).toBe(true);
    // Con la sola data nel testo, il luogo non si stampa.
    expect(usesPlace({ ...sample(), body: ['Il {{rilascio.data}}'] })).toBe(false);
    const withPlace = onForm();
    withPlace.officialForm!.texts.push({
      label: 'Luogo',
      fields: ['Luogo'],
      value: '{{rilascio.luogo}}',
    });
    expect(usesPlace(withPlace)).toBe(true);
  });

  it('modulo ufficiale (D321): file, impronta, campi del PDF, date e caselle si controllano', () => {
    const t = onForm();
    t.body = ['Un testo'];
    t.officialForm!.file = 'altro/modulo.doc';
    t.officialForm!.sha256 = 'abc';
    t.officialForm!.texts.push(
      { label: 'Doppio', fields: ['Cognome'], value: '{{paziente.nome}}' },
      {
        label: 'Non data',
        fields: ['Libero'],
        value: 'Il {{campo.evento}}',
        dateFormat: 'GG/MM/AA',
      },
      { label: 'Ignoto', fields: ['Ignoto'], value: '{{paziente.segreto}}' },
    );
    t.officialForm!.marks = t.officialForm!.marks.filter((m) => m.when.value !== 'due');
    t.officialForm!.marks.push({ when: { field: 'evento', value: 'x' }, boxes: [] });
    expect(templateIssues(t)).toEqual([
      'Un modello sul modulo ufficiale non ha un testo suo',
      'Modulo ufficiale: il file è un PDF della cartella «moduli»',
      'Modulo ufficiale: serve l’impronta SHA-256 del file',
      'Modulo ufficiale: il campo del PDF «Cognome» è ripetuto',
      'Modulo ufficiale, «Non data»: il formato della data è per una data sola',
      'Segnaposto sconosciuto: {{paziente.segreto}}',
      'Modulo ufficiale, caselle di «evento»: la condizione è su una scelta del modello, con uno dei suoi valori',
      'Modulo ufficiale, caselle di «evento»: servono il campo e lo stato',
      'Modulo ufficiale: il valore «due» di «dettaglio» non segna nessuna casella',
    ]);
    // Il modulo di un ente è solo dei modelli ufficiali.
    expect(templateIssues({ ...onForm(), official: false, source: null })).toEqual([
      'Il modulo ufficiale di un ente è solo dei modelli ufficiali',
    ]);
  });

  it('condizioni e limiti di data (D321): su una scelta del modello e su un’altra data', () => {
    const t = onForm();
    t.fields[4]!.onlyWhen = { field: 'quale', value: 'SI' };
    t.fields[5]!.requiredWhen = { field: 'richiesta', value: 'Terza' };
    t.fields[2]!.notBefore = 'altro';
    t.fields[3]!.notAfterIssue = true;
    expect(templateIssues(t)).toEqual([
      'Campo «Data della visita»: «non prima di» vuole un’altra data del modello',
      'Campo «Altro»: i limiti di data sono per le date',
      'Campo «Quale»: la condizione è su una scelta del modello, con uno dei suoi valori',
      'Campo «Dettaglio»: la condizione è su una scelta del modello, con uno dei suoi valori',
    ]);
  });

  it('valori (D321): campi che valgono solo con una scelta, obbligatori con una scelta, date', () => {
    const t = onForm();
    const ok = { richiesta: 'Prima', evento: '2026-11-01', visita: '2026-11-02', altro: 'NO' };
    expect(fieldIssues(t, ok, '2026-12-02')).toEqual([]);
    // «Quale» vale solo con «SI»: con «NO» resta vuoto; con «SI» è obbligatorio.
    expect(fieldIssues(t, { ...ok, quale: 'Qualcosa' }, '2026-12-02')).toEqual([
      'Quale: si compila solo con «SI» in «Altro»',
    ]);
    expect(fieldIssues(t, { ...ok, altro: 'SI' }, '2026-12-02')).toEqual(['Quale: da compilare']);
    expect(fieldIssues(t, { ...ok, altro: 'SI', quale: 'Qualcosa' }, '2026-12-02')).toEqual([]);
    // «Dettaglio» è facoltativo, ma obbligatorio con «Seconda».
    expect(fieldIssues(t, { ...ok, richiesta: 'Seconda' }, '2026-12-02')).toEqual([
      'Dettaglio: da compilare con «Seconda»',
    ]);
    expect(fieldIssues(t, { ...ok, dettaglio: 'uno' }, '2026-12-02')).toEqual([]);
    // Le date: la visita non prima dell'evento, nessuna dopo il rilascio.
    expect(
      fieldIssues(t, { ...ok, evento: '2026-12-03', visita: '2026-10-01' }, '2026-12-02'),
    ).toEqual([
      'Data dell’evento: non può essere dopo la data del rilascio',
      'Data della visita: non può essere prima di «Data dell’evento»',
    ]);
    // Senza la data del rilascio, il limite non si controlla (le prove di prima restano uguali).
    expect(fieldIssues(t, { ...ok, evento: '2026-12-03', visita: '2026-12-03' })).toEqual([]);
  });

  it('condizioni con più valori e riquadri (D458)', () => {
    const t = onForm();
    t.fields[4]!.onlyWhen = { field: 'altro', values: ['SI', 'NO'] };
    t.fields[5]!.requiredWhen = { field: 'richiesta', values: ['Prima', 'Seconda'] };
    t.fields[1]!.group = 'Date';
    t.fields[2]!.group = 'Date';
    expect(templateIssues(t)).toEqual([]);
    const ok = { richiesta: 'Prima', evento: '2026-11-01', visita: '2026-11-02', altro: 'NO' };
    expect(fieldIssues(t, { ...ok, quale: 'Qualcosa', dettaglio: 'uno' }, '2026-12-02')).toEqual(
      [],
    );
    expect(fieldIssues(t, ok, '2026-12-02')).toEqual([
      'Quale: da compilare',
      'Dettaglio: da compilare con «Prima» o «Seconda»',
    ]);
    t.fields[4]!.onlyWhen = { field: 'altro', values: ['SI'] };
    expect(fieldIssues(t, { ...ok, quale: 'Qualcosa', dettaglio: 'uno' }, '2026-12-02')).toEqual([
      'Quale: si compila solo con «SI» in «Altro»',
    ]);
    // Valori che la scelta non ha, ripetuti o nessuno; un riquadro senza titolo o spezzato.
    t.fields[4]!.onlyWhen = { field: 'altro', values: ['SI', 'FORSE'] };
    t.fields[5]!.requiredWhen = { field: 'richiesta', values: [] };
    t.fields[3]!.requiredWhen = { field: 'richiesta', values: ['Prima', 'Prima'] };
    t.fields[4]!.group = ' ';
    t.fields[5]!.group = 'Date';
    expect(templateIssues(t)).toEqual([
      'Campo «Quale»: il riquadro ha un titolo',
      'Campo «Dettaglio»: i campi del riquadro «Date» stanno uno dopo l’altro',
      'Campo «Altro»: la condizione è su una scelta del modello, con uno dei suoi valori',
      'Campo «Quale»: la condizione è su una scelta del modello, con uno dei suoi valori',
      'Campo «Dettaglio»: la condizione è su una scelta del modello, con uno dei suoi valori',
    ]);
  });

  it('modulo ufficiale (D321): i dati facoltativi non fermano il rilascio, gli altri sì', () => {
    const t = onForm();
    expect(missingData(t, context())).toEqual([]);
    const ctx = context();
    ctx.patient.cognome = '';
    ctx.patient.telefono = '';
    ctx.doctor.timbro = '';
    expect(missingData(t, ctx)).toEqual(['Paziente: manca cognome']);
  });

  it('modulo ufficiale compilato (D321): date come le vuole il modulo, caselle delle scelte', () => {
    const t = onForm();
    const ctx = context();
    ctx.doctor.timbro = 'Medica Inventata\nVia dello studio 1';
    const values = {
      richiesta: 'Seconda',
      evento: '2026-11-01',
      visita: '2026-11-02',
      altro: 'SI',
      quale: '  Qualcosa  ',
      dettaglio: 'due',
    };
    const f = fillOfficialForm(t, ctx, values);
    expect(f.texts.map((x) => [x.label, x.text])).toEqual([
      ['Cognome', 'Rossi'],
      ['Nato il', '01/02/80'],
      ['Telefono', ''],
      ['Evento', '01/11/26'],
      // Senza il formato del modulo, la data resta intera.
      ['Visita', '02/11/2026'],
      ['Quale', 'Qualcosa'],
      ['Data', '18/11/26'],
      ['Timbro', 'Medica Inventata\nVia dello studio 1'],
    ]);
    expect(f.texts[5]!.fields).toEqual(['Quale1', 'Quale2']);
    expect(f.boxes).toEqual([
      { field: 'Gruppo', state: 'S2' },
      { field: 'Gruppo', state: 'S3' },
      { field: 'Dettagli', state: 'D1' },
      { field: 'Sotto', state: 'B' },
    ]);
    // Una scelta non fatta non segna niente.
    expect(
      fillOfficialForm(t, ctx, { ...values, dettaglio: '' }).boxes.map((b) => b.state),
    ).toEqual(['S2', 'S3']);
    expect(() => fillOfficialForm(sample(), ctx, {})).toThrow('non ha un modulo ufficiale');
  });

  it('impaginazione: carattere, dimensione, margini, righe dell’intestazione', () => {
    expect(layoutIssues(DEFAULT_PRINT_LAYOUT)).toEqual([]);
    expect(
      layoutIssues({
        ...DEFAULT_PRINT_LAYOUT,
        fontSize: 20,
        marginMm: 5,
        header: Array.from({ length: 7 }, () => 'riga'),
      }),
    ).toEqual([
      'Dimensione del testo: da 9 a 14 punti',
      'Margini: da 10 a 40 mm',
      'Intestazione: al massimo 6 righe',
    ]);
  });
});
