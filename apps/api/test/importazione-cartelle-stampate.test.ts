import { buildFiscalCode } from '@mmg/domain';
import { blocksToText, pageLines, pageLinesToBlocks } from '@mmg/domain/document-lines';
import { and, eq } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { PDFDocument, rgb } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clinicalEntry, labResultDetail, patient, therapeuticPlan } from '../src/db/schema';
import { documentIdentity } from '../src/import/document';
import { pdfItems } from '../src/import/document-formats';
import { RECOGNIZED_NOTE, readUpload } from '../src/import/read';
import { Deadline, FileRejected, type ReadFile } from '../src/import/table';
import {
  printedRecord,
  recordDocx,
  recordHtml,
  recordMarkdown,
  recordOdt,
  recordPdf,
  recordPlainText,
} from './helpers/cartella-stampata';
import { column } from './helpers/importazione-xlsx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Cartelle stampate da un altro programma (D379, D386): la stessa cartella inventata in HTML, testo,
 * Word, ODT e PDF dà gli stessi fogli; il testo riconosciuto da una scansione anche; i pazienti si
 * trovano da cognome, nome e data di nascita quando il codice fiscale manca. Pazienti inventati:
 * codice fiscale con la X in dodicesima posizione (D12).
 */

const enc = (s: string) => new TextEncoder().encode(s);
const cells = (f: ReadFile) =>
  f.tables.map((t) => ({ nome: t.name, righe: t.records.map((r) => r.cells) }));
const sheet = (f: ReadFile, name: string) => {
  const t = f.tables.find((x) => x.name === name);
  if (!t) throw new Error(`foglio di prova inesistente: ${name}`);
  const [head, ...rows] = t.records.map((r) => r.cells);
  return rows.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? ''])));
};

const PAOLA = {
  nominativo: 'INVENTATA PAOLA',
  nascita: '01/02/1960',
  luogo: 'Comune di Prova',
  codiceFiscale: buildFiscalCode({
    surname: 'Inventata',
    name: 'Paola',
    birthDate: '1960-02-01',
    sex: 'F',
    placeCode: 'X101',
  }),
};
const record = printedRecord(PAOLA);

/** Le parole come le darebbe un riconoscimento perfetto: ogni pezzo del PDF diviso negli spazi. */
async function recognizedText(pdf: Uint8Array): Promise<string> {
  const items = await pdfItems(pdf, new Deadline());
  const words = items.flatMap((it) => {
    const per = it.width / Math.max(1, it.text.length);
    let x = it.x;
    return it.text.split(/(\s+)/).flatMap((w) => {
      const word = w.trim() ? [{ ...it, text: w, x, width: w.length * per }] : [];
      x += w.length * per;
      return word;
    });
  });
  return blocksToText(
    pageLinesToBlocks(pageLines(words, { spaces: 'always', size: 'median' }), { headings: false }),
  );
}

describe('cartelle stampate: lettura (D379, D386)', () => {
  it('la stessa cartella in HTML, testo, Word, ODT e PDF dà gli stessi fogli', async () => {
    const pdf = await recordPdf(record);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(1);
    const files: [string, Uint8Array, ReadFile['format']][] = [
      ['html', enc(recordHtml(record)), 'documento-html'],
      ['testo con «#»', enc(recordMarkdown(record)), 'documento-testo'],
      ['testo semplice', enc(recordPlainText(record)), 'documento-testo'],
      ['docx', recordDocx(record), 'documento-word'],
      ['odt', recordOdt(record), 'documento-odt'],
      ['pdf', pdf, 'documento-pdf'],
    ];
    const read = await Promise.all(files.map(([, bytes]) => readUpload(bytes)));
    const html = read[0]!;
    expect(html.tables.map((t) => t.name)).toEqual([
      'Intestazione',
      'ESENZIONI',
      'PIANI TERAPEUTICI',
      'TERAPIA CONTINUATIVA',
      'ESAMI DI LABORATORIO',
      'DIARIO',
    ]);
    read.forEach((f, i) => {
      expect(f.format, files[i]![0]).toBe(files[i]![2]);
      expect(cells(f), files[i]![0]).toEqual(cells(html));
    });

    // Il paziente su ogni foglio; le etichette che tornano diventano colonne.
    const [head] = sheet(html, 'Intestazione');
    expect(head).toMatchObject({
      'Paziente: nominativo': 'INVENTATA PAOLA',
      'Paziente: data di nascita': '01/02/1960',
      'Paziente: luogo di nascita': 'Comune di Prova',
      'Paziente: codice fiscale': PAOLA.codiceFiscale,
    });
    expect(sheet(html, 'PIANI TERAPEUTICI')).toEqual([
      expect.objectContaining({
        'Paziente: nominativo': 'INVENTATA PAOLA',
        'Parte 1': 'Farmaco di prova Alfa 10 mg compresse',
        AIC: '012345678',
        'Valido dal': '10/01/2026',
        'fino al': '10/07/2026',
      }),
    ]);
    const exams = sheet(html, 'ESAMI DI LABORATORIO');
    expect(exams.map((r) => [r['Sottotitolo'], r['Parte 1'], r['Esito'], r['Note']])).toEqual([
      ['Eseguiti il 10/10/2026', 'Glucosio', '92 mg/dl (70-99)', 'prelievo a digiuno'],
      ['Eseguiti il 10/10/2026', 'Emoglobina', '13,5 g/dl (12-16)', ''],
      ['Eseguiti il 15/11/2026', 'Glucosio', '104 mg/dl (70-99)', ''],
    ]);
    // La riga lunga del diario, spezzata nel PDF, torna intera; l'intestazione e il piede ripetuti
    // su ogni pagina non sono voci.
    expect(sheet(read[5]!, 'DIARIO')[0]!['Voce']).toBe(
      record.sections[4]!.groups[0]!.items[0]!.text,
    );
    expect(JSON.stringify(cells(read[5]!))).not.toMatch(/Pagina \d|Studio medico di prova/);
  });

  it('il testo riconosciuto da una scansione dà gli stessi fogli, con la nota da controllare', async () => {
    const text = await recognizedText(await recordPdf(record));
    const ocr = await readUpload(enc(text), { recognized: true });
    expect(ocr.format).toBe('documento-riconosciuto');
    expect(ocr.notes).toContain(RECOGNIZED_NOTE);
    expect(cells(ocr)).toEqual(cells(await readUpload(enc(recordHtml(record)))));
  });

  it('una riga in cima alla pagina continua quella prima solo se questa arriva al margine', () => {
    const line = (page: number, y: number, end: number, text: string, x = 40) => ({
      page,
      y,
      x,
      end,
      size: 10,
      text,
    });
    const lines = [
      line(1, 100, 300, '- voce 0'),
      line(1, 116, 380, '- voce 1 che va a capo'),
      line(1, 128, 200, 'e continua'),
      line(1, 144, 380, '- voce 2 che va a capo'),
      line(1, 156, 220, 'e continua anche lei'),
      line(1, 172, 380, '- una voce lunga che arriva fino al margine destro della pagina'),
      line(2, 100, 200, 'e continua qui'),
      line(2, 116, 300, '- quinta voce'),
      line(2, 132, 150, '- voce corta'),
      line(3, 100, 200, 'Eseguiti il 10/10/2026'),
      line(3, 120, 300, '- sesta voce'),
    ];
    const texts = pageLinesToBlocks(lines, { headings: false }).map((b) => b.text);
    expect(texts).toContain(
      '- una voce lunga che arriva fino al margine destro della pagina e continua qui',
    );
    expect(texts).toContain('- voce 1 che va a capo e continua');
    // La riga prima non arriva al margine: in cima alla pagina dopo comincia un'altra cosa.
    expect(texts).toContain('Eseguiti il 10/10/2026');
    expect(texts).toContain('- voce corta');
  });

  it('le righe andate a capo possono essere più dei paragrafi (D388)', () => {
    const line = (y: number, end: number, text: string) => ({
      page: 1,
      y,
      x: 40,
      end,
      size: 10,
      text,
    });
    // Tre paragrafi di cinque righe: a capo ogni 12 punti, fra due paragrafi 16.
    const long = [0, 1, 2].flatMap((p) =>
      [0, 1, 2, 3, 4].map((i) =>
        line(100 + p * 64 + i * 12, i < 4 ? 500 - i : 200, `paragrafo ${p} riga ${i}`),
      ),
    );
    expect(pageLinesToBlocks(long, { headings: false }).map((b) => b.text)).toEqual(
      [0, 1, 2].map((p) => [0, 1, 2, 3, 4].map((i) => `paragrafo ${p} riga ${i}`).join(' ')),
    );
    // Righe brevi a gruppi, con lo stesso passo e uno più largo fra i gruppi: restano righe.
    const short = [0, 1, 2].flatMap((p) =>
      [0, 1, 2, 3].map((i) => line(100 + p * 52 + i * 12, 150 + (i % 2) * 5, `voce ${p}.${i}`)),
    );
    expect(pageLinesToBlocks(short, { headings: false }).map((b) => b.text)).toEqual(
      short.map((l) => l.text),
    );
  });

  it('un CSV resta un CSV; un testo con le voci è un documento', async () => {
    const csv = await readUpload(
      enc('Cognome;Nome;Nota\r\nRossi;Ada;- prima\r\nVerdi;Ugo;- seconda\r\n'),
    );
    expect(csv.format).toBe('csv');
    const doc = await readUpload(
      enc('ESENZIONI\n- 031 - Dal: 01/03/2015\n- E01 - Dal: 01/04/2026\n'),
    );
    expect(doc.format).toBe('documento-testo');
    expect(sheet(doc, 'ESENZIONI').map((r) => r['Dal'])).toEqual(['01/03/2015', '01/04/2026']);
  });

  it('un archivio ZIP di cartelle: le legge tutte e dice che cosa ha saltato', async () => {
    const other = printedRecord({ ...PAOLA, nominativo: 'PROVA ANNA', nascita: '03/04/1971' });
    const scan = await PDFDocument.create();
    scan
      .addPage([200, 200])
      .drawRectangle({ x: 10, y: 10, width: 50, height: 50, color: rgb(0, 0, 0) });
    const zip = zipSync({
      'cartelle/inventata.html': strToU8(recordHtml(record)),
      'cartelle/prova.docx': recordDocx(other),
      'cartelle/scansione.pdf': await scan.save(),
      'cartelle/foto.jpg': new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
    });
    const f = await readUpload(zip);
    expect(f.format).toBe('documenti-zip');
    const names = sheet(f, 'PIANI TERAPEUTICI').map((r) => [
      r['Documento'],
      r['Paziente: nominativo'],
    ]);
    expect(names).toEqual([
      ['inventata.html', 'INVENTATA PAOLA'],
      ['prova.docx', 'PROVA ANNA'],
    ]);
    expect(f.notes).toEqual(
      expect.arrayContaining([
        'Archivio ZIP: 2 documenti letti.',
        '1 documento saltato: PDF senza testo (scansioni: si caricano uno per volta).',
        '1 altro file saltato: non sono documenti.',
      ]),
    );
  });

  it('il codice fiscale del paziente, non quello del medico: con la nascita, quello che la porta', () => {
    const medico = buildFiscalCode({
      surname: 'Medico',
      name: 'Prova',
      birthDate: '1970-05-05',
      sex: 'M',
      placeCode: 'X101',
    });
    const id = (header: string[]) =>
      documentIdentity({ titles: ['CARTELLA CLINICA DI INVENTATA PAOLA'], header, sections: [] });
    const doctor = `Medico: Prova Medico - codice fiscale: ${medico}`;
    const born = 'Nata a Comune di Prova il 01/02/1960';
    const own = `Codice fiscale: ${PAOLA.codiceFiscale}`;
    expect(id([doctor, born, own])).toMatchObject({
      nominativo: 'INVENTATA PAOLA',
      nascita: '01/02/1960',
      codiceFiscale: PAOLA.codiceFiscale,
    });
    // Solo il codice del medico: nessun codice, il paziente si cerca dal nome e dalla nascita.
    expect(id([doctor, born]).codiceFiscale).toBe('');
    // Senza la data di nascita vale un codice solo, non uno fra due.
    expect(id([own]).codiceFiscale).toBe(PAOLA.codiceFiscale);
    expect(id([doctor, own]).codiceFiscale).toBe('');
  });

  it('i file che non si leggono dicono come salvarli', async () => {
    const reject = (bytes: Uint8Array) =>
      readUpload(bytes).then(
        () => 'letto',
        (e: unknown) => (e instanceof FileRejected ? e.message : String(e)),
      );
    const ole = new Uint8Array(1024);
    ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    await expect(reject(ole)).resolves.toMatch(
      /vecchio formato \(DOC\): salvalo come DOCX, PDF o HTML/,
    );
    await expect(reject(enc('{\\rtf1\\ansi Prova}'))).resolves.toMatch(/RTF: salvalo come DOCX/);
    const ods = zipSync({
      mimetype: [strToU8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }],
      'content.xml': strToU8('<office:document-content/>'),
    });
    await expect(reject(ods)).resolves.toMatch(/foglio di calcolo ODS: salvalo come XLSX o CSV/);
    const scan = await PDFDocument.create();
    scan.addPage([200, 200]);
    await expect(reject(await scan.save())).resolves.toMatch(/è una scansione/);
  });
});

interface RunResult {
  conteggi: Record<string, number>;
  rapporto: { riga: number; esito: string; motivi: string[]; destinazione: string }[];
}

describe('cartelle stampate: importazione con il paziente trovato dal nome (D379)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let colleague: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    colleague = await login(s, 'collega');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const post = (cookie: string, url: string, payload: unknown) =>
    s.app.inject({ method: 'POST', url, headers: { cookie }, payload: payload as object });

  async function upload(cookie: string, nome: string, bytes: Uint8Array) {
    const up = await post(cookie, '/api/importazioni', {
      nome,
      contenuto: Buffer.from(bytes).toString('base64'),
    });
    expect(up.statusCode, up.body).toBe(201);
    return up.json<{
      id: string;
      tabelle: { nome: string; colonne: { lettera: string; nome: string }[] }[];
    }>();
  }

  /** Una destinazione di un foglio, con i campi per nome di colonna (ed eventuale estrazione). */
  function part(
    tables: { nome: string; colonne: { lettera: string; nome: string }[] }[],
    tabella: string,
    destinazione: string,
    campi: Record<string, string | { colonna: string; estrai?: string } | { costante: string }>,
  ) {
    const cols = tables.find((x) => x.nome === tabella)!.colonne;
    const ref = (name: string) => {
      const c = cols.find((x) => x.nome === name);
      if (!c) throw new Error(`colonna di prova inesistente: ${name}`);
      return { lettera: c.lettera, nome: name };
    };
    return {
      tabella,
      intestazione: 1,
      destinazione,
      campi: Object.fromEntries(
        Object.entries(campi).map(([k, v]) =>
          typeof v === 'string'
            ? [k, { colonna: ref(v) }]
            : 'costante' in v
              ? [k, { costante: v.costante }]
              : [k, { colonna: ref(v.colonna), ...(v.estrai ? { estrai: v.estrai } : {}) }],
        ),
      ),
    };
  }

  const who = {
    pazienteNominativo: 'Paziente: nominativo',
    pazienteNascita: 'Paziente: data di nascita',
  };

  /** La prova senza scrivere; con `importa`, dopo la prova anche la scrittura. */
  async function run(cookie: string, id: string, parti: unknown[], step: 'prova' | 'importa') {
    const steps = step === 'prova' ? ['prova'] : ['prova', 'importa'];
    let out: RunResult | null = null;
    for (const st of steps) {
      const r = await post(cookie, `/api/importazioni/${id}/${st}`, { mappatura: { parti } });
      expect(r.statusCode, r.body).toBe(200);
      out = r.json<RunResult>();
    }
    return out!;
  }

  /** Un paziente inventato nell'archivio di chi importa, da un CSV con il codice fiscale. */
  async function addPatient(
    cookie: string,
    surname: string,
    name: string,
    birth: string,
    place: string,
  ) {
    const cf = buildFiscalCode({ surname, name, birthDate: birth, sex: 'F', placeCode: place });
    const header = ['Codice fiscale', 'Cognome', 'Nome', 'Sesso', 'Data di nascita'];
    const [y, m, d] = birth.split('-');
    const csv = `${header.join(';')}\r\n${[cf, surname, name, 'F', `${d}/${m}/${y}`].join(';')}\r\n`;
    const up = await upload(cookie, `${surname}.csv`, strToU8(csv));
    const campi = Object.fromEntries(
      ['codiceFiscale', 'cognome', 'nome', 'sesso', 'nascita'].map((k, i) => [
        k,
        { colonna: { lettera: column(i), nome: header[i] } },
      ]),
    );
    const res = await run(
      cookie,
      up.id,
      [{ tabella: 'CSV', intestazione: 1, destinazione: 'pazienti', campi }],
      'importa',
    );
    expect(res.rapporto.map((r) => r.esito)).toEqual(['scritta']);
    return (await t.db.select().from(patient).where(eq(patient.fiscalCode, cf)))[0]!;
  }

  it('piani terapeutici ed esami dalla cartella in HTML, con valore, intervallo e unità estratti', async () => {
    const p = await addPatient(doctor, 'Inventata', 'Paola', '1960-02-01', 'X101');
    // La cartella senza il codice fiscale: il paziente si trova da cognome, nome e data di nascita.
    const html = recordHtml(record).replace(/<p>Codice fiscale: [^<]*<\/p>\n/, '');
    const up = await upload(doctor, 'cartella.html', enc(html));
    const parti = [
      part(up.tabelle, 'PIANI TERAPEUTICI', 'piani_terapeutici', {
        ...who,
        farmaco: 'Parte 1',
        aic: 'AIC',
        rilasciatoIl: 'Valido dal',
        scadeIl: 'fino al',
      }),
      part(up.tabelle, 'ESAMI DI LABORATORIO', 'esami_laboratorio', {
        ...who,
        data: { colonna: 'Sottotitolo', estrai: 'data' },
        analita: 'Parte 1',
        valore: { colonna: 'Esito', estrai: 'valore' },
        unita: { colonna: 'Esito', estrai: 'unita' },
        minimo: { colonna: 'Esito', estrai: 'minimo' },
        massimo: { colonna: 'Esito', estrai: 'massimo' },
      }),
      part(up.tabelle, 'Intestazione', 'pazienti', {
        pazienteNominativo: 'Paziente: nominativo',
        nascita: 'Paziente: data di nascita',
        luogoNascita: 'Paziente: luogo di nascita',
      }),
    ];
    const prova = await run(doctor, up.id, parti, 'prova');
    expect(prova.rapporto.filter((r) => r.esito === 'scartata')).toEqual([]);
    const done = await run(doctor, up.id, parti, 'importa');
    const outcomes = (d: string) =>
      done.rapporto.filter((r) => r.destinazione === d).map((r) => r.esito);
    expect(outcomes('piani_terapeutici')).toEqual(['scritta']);
    expect(outcomes('esami_laboratorio')).toEqual(['scritta', 'scritta', 'scritta']);
    expect(outcomes('pazienti')).toEqual(['completata']);
    expect(done.rapporto.find((r) => r.destinazione === 'pazienti')!.motivi.join(' ')).toMatch(
      /trovato da cognome, nome e data di nascita/,
    );

    const [plan] = await t.db
      .select()
      .from(therapeuticPlan)
      .where(eq(therapeuticPlan.patientId, p.id));
    expect(plan).toMatchObject({
      drugName: 'Farmaco di prova Alfa 10 mg compresse',
      drugAic: '012345678',
      grantedOn: '2026-01-10',
      expiresOn: '2026-07-10',
    });
    const results = await t.db
      .select({ r: labResultDetail })
      .from(labResultDetail)
      .innerJoin(clinicalEntry, eq(clinicalEntry.id, labResultDetail.entryId))
      .where(eq(clinicalEntry.patientId, p.id));
    expect(
      results
        .map(({ r }) => [r.analyte, r.value, r.unit, r.referenceLow, r.referenceHigh])
        .sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
    ).toEqual([
      ['Glucosio', '104', 'mg/dl', '70', '99'],
      ['Emoglobina', '13,5', 'g/dl', '12', '16'],
      ['Glucosio', '92', 'mg/dl', '70', '99'],
    ]);
    const [after] = await t.db.select().from(patient).where(eq(patient.id, p.id));
    expect(after!.birthPlaceName).toBe('Comune di Prova');

    // Di nuovo lo stesso file: niente doppioni.
    const again = await run(
      doctor,
      (await upload(doctor, 'cartella.html', enc(html))).id,
      parti,
      'importa',
    );
    expect(
      again.rapporto.every((r) => r.esito === 'gia_presente'),
      JSON.stringify(again.rapporto),
    ).toBe(true);
  });

  it('senza un solo paziente con quel nome e quella data di nascita, la riga si scarta', async () => {
    // Due omonime nate lo stesso giorno, e una paziente solo nell'archivio del collega.
    await addPatient(doctor, 'Doppia', 'Lia', '1970-05-05', 'X101');
    await addPatient(doctor, 'Doppia', 'Lia', '1970-05-05', 'X102');
    await addPatient(colleague, 'Altrove', 'Rita', '1980-06-06', 'X101');
    const reasons: string[] = [];
    for (const [nominativo, nascita] of [
      ['DOPPIA LIA', '05/05/1970'],
      ['ALTROVE RITA', '06/06/1980'],
      ['Paola Inventata', '02/02/1960'],
    ] as const) {
      const r = printedRecord({ ...PAOLA, nominativo, nascita });
      const up = await upload(
        doctor,
        `${nominativo}.html`,
        enc(recordHtml(r).replace(/<p>Codice fiscale: [^<]*<\/p>\n/, '')),
      );
      const res = await run(
        doctor,
        up.id,
        [
          part(up.tabelle, 'PIANI TERAPEUTICI', 'piani_terapeutici', {
            ...who,
            farmaco: 'Parte 1',
            rilasciatoIl: 'Valido dal',
            scadeIl: 'fino al',
          }),
        ],
        'prova',
      );
      expect(res.rapporto.map((x) => x.esito)).toEqual(['scartata']);
      reasons.push(res.rapporto[0]!.motivi.join(' '));
    }
    expect(reasons[0]).toMatch(
      /^Più pazienti dell’archivio con questo cognome, nome e data di nascita/,
    );
    expect(reasons[1]).toMatch(
      /^Nessun paziente dell’archivio con questo cognome, nome e data di nascita/,
    );
    expect(reasons[2]).toMatch(/^Nessun paziente dell’archivio/);

    // Il nome nell'altro ordine e con le minuscole: lo stesso paziente.
    const r = printedRecord({ ...PAOLA, nominativo: 'Paola Inventata' });
    const up = await upload(doctor, 'ordine.html', enc(recordHtml(r)));
    const res = await run(
      doctor,
      up.id,
      [
        part(up.tabelle, 'PIANI TERAPEUTICI', 'piani_terapeutici', {
          ...who,
          farmaco: 'Parte 1',
          rilasciatoIl: 'Valido dal',
          scadeIl: 'fino al',
        }),
      ],
      'prova',
    );
    expect(res.rapporto.map((x) => x.esito)).toEqual(['gia_presente']);
  });

  it('il nominativo vuole la data di nascita', async () => {
    const up = await upload(doctor, 'senza-data.html', enc(recordHtml(record)));
    const r = await post(doctor, `/api/importazioni/${up.id}/prova`, {
      mappatura: {
        parti: [
          part(up.tabelle, 'PIANI TERAPEUTICI', 'piani_terapeutici', {
            pazienteNominativo: 'Paziente: nominativo',
            farmaco: 'Parte 1',
            rilasciatoIl: 'Valido dal',
            scadeIl: 'fino al',
          }),
        ],
      },
    });
    expect(r.statusCode).toBe(400);
    expect(r.body).toMatch(/data di nascita/);
    // Le righe sono già lì: nessuna riga scritta da una mappatura sbagliata.
    const plans = await t.db
      .select()
      .from(therapeuticPlan)
      .where(and(eq(therapeuticPlan.drugName, 'Farmaco di prova Alfa 10 mg compresse')));
    expect(plans).toHaveLength(1);
  });
});
