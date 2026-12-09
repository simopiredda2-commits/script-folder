import { buildFiscalCode, PRINTED_SECTIONS_WITHOUT_DESTINATION } from '@mmg/domain';
import { FSE_DICTIONARIES, fseDictionary } from '@mmg/integrations';
import { substitutionReasons } from '@mmg/rules';
import { strFromU8, unzipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, patient } from '../src/db/schema';
import {
  alignLabels,
  buildPrintedRecords,
  entryLine,
  entryText,
  fieldValue,
  oneLine,
  PRINTED_FORMATS,
  recordDocx,
  recordHtml,
  recordPdf,
  recordText,
  wrapLines,
  type PrintedEntry,
  type PrintedRecord,
} from '../src/export/printed-record';
import { studioInfluenzaCatalog } from '../src/influenza/catalog';
import { readUpload } from '../src/import/read';
import { withActor } from '../src/db/tx';
import type { ReadFile } from '../src/import/table';
import { and, eq, inArray } from 'drizzle-orm';
import { buildXlsx, column, type TestCell } from './helpers/importazione-xlsx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * La cartella stampata (D388): scritta in HTML, testo, Word e PDF in modo che il lettore delle
 * cartelle stampate dell'importazione (D379, D386) la rilegga uguale, e da un archivio a un altro
 * studio le voci tornano le stesse. Pazienti inventati: codice fiscale con la X in dodicesima
 * posizione (D12).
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

const entry = (
  text: string,
  fields: [string, string | null, string?][],
  note: string | null = null,
): PrintedEntry => ({
  text,
  fields: fields.map(([label, value, fallback]) => ({
    label,
    value,
    ...(fallback !== undefined ? { fallback } : {}),
  })),
  note,
});

const PAOLA_CF = buildFiscalCode({
  surname: 'Inventata',
  name: 'Paola',
  birthDate: '1960-02-01',
  sex: 'F',
  placeCode: 'X101',
});

/** Una cartella inventata con i testi difficili: trattini, due punti, a capo, segni di elenco. */
function syntheticRecord(): PrintedRecord {
  const visits = Array.from({ length: 36 }, (_, i) =>
    entry(
      `Visita di controllo numero ${i + 1}: pressione 130/80 mmHg, frequenza 72 battiti al minuto, ` +
        'nessun disturbo riferito, si prosegue con lo stesso schema e si ricontrolla fra tre mesi',
      [
        ['Data', `${String((i % 28) + 1).padStart(2, '0')}/03/2026`],
        ['Contatto', i % 3 ? 'Studio' : 'Domicilio'],
      ],
      i % 5 === 0 ? `Nota della visita ${i + 1}\nsul secondo rigo - con un trattino` : null,
    ),
  );
  return {
    title: 'Cartella clinica di Inventata Paola',
    header: [
      ['Cognome', 'Inventata'],
      ['Nome', 'Paola'],
      ['Sesso', 'F'],
      ['Data di nascita', '01/02/1960'],
      ['Codice fiscale', PAOLA_CF],
      ['Indirizzo', fieldValue('Via di prova - interno: 3')],
      ['Medico', 'Dott.ssa Medica Inventata'],
    ],
    sections: [
      {
        title: 'Problemi e diagnosi',
        entries: [
          entry(
            'Ipertensione arteriosa - essenziale',
            [
              ['Data', '10/01/2026'],
              ['Codice', '401.9'],
              ['Stato', 'Attivo'],
              ['Cronico', 'sì', 'no'],
              ['Quesito aperto', null, 'no'],
            ],
            'controllo: ogni sei mesi\nseconda riga - con trattino',
          ),
          entry('- Diabete mellito tipo 2 da più di 10 anni', [
            ['Data', '11/01/2026'],
            ['Codice', null],
            ['Stato', 'Attivo'],
            ['Cronico', null, 'no'],
            ['Quesito aperto', null, 'no'],
          ]),
        ],
      },
      {
        title: 'Esami di laboratorio',
        entries: [
          entry('Glucosio', [
            ['Data', '10/10/2026'],
            ['Valore', '92'],
            ['Unità', 'mg/dl'],
            ['Riferimento', '70 - 99'],
          ]),
          entry('Vitamina B12', [
            ['Data', '10/10/2026'],
            ['Valore', '410'],
            ['Unità', 'pg/ml'],
            ['Riferimento', 'valori: 200-900'],
          ]),
        ],
      },
      { title: 'Diario clinico', entries: visits },
    ],
    fileName: 'cartella-prova',
  };
}

describe('cartella stampata: scrittura (D388)', () => {
  it('testi su una riga; nei valori niente « - » né «parola:»', () => {
    expect(oneLine('prima riga\r\n  seconda   riga\n\nterza')).toBe(
      'prima riga / seconda riga / terza',
    );
    expect(entryText('- inizio - in mezzo – lineetta -fine')).toBe(
      '— inizio — in mezzo — lineetta -fine',
    );
    expect(entryText('• punto elenco')).toBe('— punto elenco');
    // Nel testo della voce «parola:» resta: la prima parte di una voce non è mai un'etichetta.
    expect(entryText('pressione: 130/80')).toBe('pressione: 130/80');
    expect(fieldValue('valori: 200-900, ore 12:30; Fine: sì; fino al: x; controllato: y')).toBe(
      'valori — 200-900, ore 12:30; Fine: sì; fino al — x; controllato: y',
    );
    expect(
      entryLine(
        entry('Testo - della voce', [
          ['Data', '01/01/2026'],
          ['Vuota', ''],
          ['Nota', 'note: due'],
        ]),
      ),
    ).toBe('Testo — della voce - Data: 01/01/2026 - Vuota:  - Nota: note — due');
  });

  it('in una sezione le stesse etichette in ogni voce, anche fra più cartelle', () => {
    const a = syntheticRecord();
    const b: PrintedRecord = {
      ...syntheticRecord(),
      sections: [
        {
          title: 'Problemi e diagnosi',
          entries: [
            entry('Asma', [
              ['Data', '01/01/2020'],
              ['Codice', null],
              ['Stato', null],
              ['Cronico', null, 'no'],
              ['Quesito aperto', 'sì', 'no'],
              ['Riservata', null, 'no'],
            ]),
          ],
        },
      ],
    };
    alignLabels([a, b]);
    const problems = (r: PrintedRecord) =>
      r.sections[0]!.entries.map((e) => e.fields.map((f) => `${f.label}=${f.value}`));
    // «Riservata» non ha un valore in nessuna voce: non si scrive; le altre sì, anche vuote.
    expect(problems(a)).toEqual([
      ['Data=10/01/2026', 'Codice=401.9', 'Stato=Attivo', 'Cronico=sì', 'Quesito aperto=no'],
      ['Data=11/01/2026', 'Codice=', 'Stato=Attivo', 'Cronico=no', 'Quesito aperto=no'],
    ]);
    expect(problems(b)).toEqual([
      ['Data=01/01/2020', 'Codice=', 'Stato=', 'Cronico=no', 'Quesito aperto=sì'],
    ]);
  });

  it('una riga che va a capo non comincia con « - » né con «Note:»', () => {
    const fits = (n: number) => (line: string) => line.length <= n;
    expect(wrapLines('uno due - tre quattro'.split(' '), fits(8))).toEqual([
      'uno due -',
      'tre',
      'quattro',
    ]);
    expect(wrapLines('aa bb Note: cc'.split(' '), fits(5))).toEqual(['aa', 'bb Note:', 'cc']);
  });

  it('la stessa cartella in HTML, testo, Word e PDF dà gli stessi fogli', async () => {
    const record = syntheticRecord();
    alignLabels([record]);
    const pdf = await recordPdf(record);
    // Più pagine, con il piede: il lettore lo toglie e ricuce la voce spezzata fra due pagine.
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(1);
    const files: [string, Uint8Array, ReadFile['format']][] = [
      ['html', enc(recordHtml(record)), 'documento-html'],
      ['testo', enc(recordText(record)), 'documento-testo'],
      ['word', recordDocx(record), 'documento-word'],
      ['pdf', pdf, 'documento-pdf'],
    ];
    const read = await Promise.all(files.map(([, bytes]) => readUpload(bytes)));
    const html = read[0]!;
    expect(html.tables.map((t) => t.name)).toEqual([
      'Intestazione',
      'Problemi e diagnosi',
      'Esami di laboratorio',
      'Diario clinico',
    ]);
    read.forEach((f, i) => {
      expect(f.format, files[i]![0]).toBe(files[i]![2]);
      expect(cells(f), files[i]![0]).toEqual(cells(html));
    });

    const [head] = sheet(html, 'Intestazione');
    expect(head).toMatchObject({
      'Paziente: nominativo': 'Inventata Paola',
      'Paziente: data di nascita': '01/02/1960',
      'Paziente: codice fiscale': PAOLA_CF,
      Cognome: 'Inventata',
      Nome: 'Paola',
      Indirizzo: 'Via di prova — interno — 3',
      Medico: 'Dott.ssa Medica Inventata',
    });
    expect(
      sheet(html, 'Problemi e diagnosi').map((r) => [
        r['Testo'],
        r['Data'],
        r['Codice'],
        r['Cronico'],
        r['Note'],
      ]),
    ).toEqual([
      [
        'Ipertensione arteriosa — essenziale',
        '10/01/2026',
        '401.9',
        'sì',
        'controllo: ogni sei mesi / seconda riga — con trattino',
      ],
      ['— Diabete mellito tipo 2 da più di 10 anni', '11/01/2026', '', 'no', ''],
    ]);
    // «Quesito aperto» non ha un valore in nessuna voce: non c'è.
    expect(Object.keys(sheet(html, 'Problemi e diagnosi')[0]!)).not.toContain('Quesito aperto');
    expect(sheet(html, 'Esami di laboratorio').map((r) => r['Riferimento'])).toEqual([
      '70 — 99',
      'valori — 200-900',
    ]);
    // Nel PDF i caratteri che quelli standard non hanno si scrivono altrimenti, o «?».
    const symbols = syntheticRecord();
    symbols.sections = [
      { title: 'Diario clinico', entries: [entry('≥ 5 µg ≤ 3 → μ ✓', [['Data', '01/01/2026']])] },
    ];
    alignLabels([symbols]);
    expect(sheet(await readUpload(await recordPdf(symbols)), 'Diario clinico')[0]!['Testo']).toBe(
      '>= 5 µg <= 3 -> µ ?',
    );
    // Negli altri formati restano (il lettore scrive il «mu» greco come il segno del micro).
    expect(
      sheet(await readUpload(enc(recordHtml(symbols))), 'Diario clinico')[0]!['Testo'],
    ).toMatch(/^≥ 5 µg ≤ 3 → [µμ] ✓$/u);

    const diary = sheet(html, 'Diario clinico');
    expect(diary).toHaveLength(36);
    expect(diary[0]).toMatchObject({
      Testo: expect.stringMatching(
        /^Visita di controllo numero 1: pressione 130\/80 mmHg, .* tre mesi$/,
      ),
      Data: '01/03/2026',
      Contatto: 'Domicilio',
      Note: 'Nota della visita 1 / sul secondo rigo — con un trattino',
    });
    expect(diary.filter((r) => r['Note']).length).toBe(8);
  });
});

describe('cartella stampata: esportazione e reimportazione (D388)', () => {
  let t: TestDatabase;
  let a: Scenario;
  let b: Scenario;
  let doctorA: string;
  let colleagueA: string;
  let secretaryA: string;
  let doctorB: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    a = await createScenario(t.db, { name: 'Studio A di prova' });
    b = await createScenario(t.db, { name: 'Studio B di prova' });
    doctorA = await login(a, 'titolare');
    colleagueA = await login(a, 'collega');
    secretaryA = await login(a, 'segreteria');
    doctorB = await login(b, 'titolare');
  }, 120_000);
  afterAll(async () => {
    await a?.app.close();
    await b?.app.close();
    await t?.drop();
  });

  const get = (s: Scenario, cookie: string, url: string) =>
    s.app.inject({ method: 'GET', url, headers: { cookie } });
  const post = (s: Scenario, cookie: string, url: string, payload: unknown) =>
    s.app.inject({ method: 'POST', url, headers: { cookie }, payload: payload as object });

  it('solo il titolare; ogni esportazione è nel registro degli accessi', async () => {
    const id = a.richPatient;
    const single = (cookie: string, formato = 'pdf') =>
      get(a, cookie, `/api/pazienti/${id}/cartella-stampata?formato=${formato}`);
    expect((await single(secretaryA)).statusCode).toBe(403);
    // Il collega dello stesso studio non è il titolare dell'archivio.
    expect((await single(colleagueA)).statusCode).toBe(403);
    expect((await get(a, secretaryA, '/api/esportazione/cartelle?formato=pdf')).statusCode).toBe(
      403,
    );
    expect((await single(doctorA, 'xml')).statusCode).toBe(400);

    const ok = await single(doctorA, 'html');
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(ok.headers['content-disposition']).toMatch(
      /^attachment; filename="cartella-[A-Za-z-]+-[A-Z0-9]{16}\.html"$/,
    );
    expect(ok.body).toContain('<h1>Cartella clinica di ');
    const record = await get(a, doctorA, `/api/pazienti/${id}`);
    expect(record.json()).toMatchObject({ puoEsportare: true });
    expect((await get(a, secretaryA, `/api/pazienti/${id}`)).json()).toMatchObject({
      puoEsportare: false,
    });

    const zip = await get(a, doctorA, '/api/esportazione/cartelle?formato=testo');
    expect(zip.statusCode).toBe(200);
    expect(zip.headers['content-type']).toBe('application/zip');
    const files = Object.keys(unzipSync(zip.rawPayload));
    expect(files.length).toBe(a.patients.titolare.length);
    expect(files.every((f) => f.endsWith('.txt'))).toBe(true);

    // Ogni richiesta nel registro, anche quella con il formato sbagliato (il controllo viene prima).
    const logged = async (who: keyof Scenario['users']) =>
      (
        await t.db
          .select()
          .from(accessLog)
          .where(and(eq(accessLog.userId, a.users[who].id), eq(accessLog.action, 'esportazione')))
      ).map((r) => [r.patientId, r.outcome, (r.details as { formato?: string }).formato ?? null]);
    expect(await logged('titolare')).toEqual(
      expect.arrayContaining([
        [id, 'consentito', null],
        [null, 'consentito', 'cartelle-testo'],
      ]),
    );
    expect((await logged('titolare')).length).toBe(3);
    expect(await logged('collega')).toEqual([[id, 'negato', null]]);
    expect(await logged('segreteria')).toEqual(
      expect.arrayContaining([
        [id, 'negato', null],
        [null, 'negato', 'cartelle-pdf'],
      ]),
    );
  });

  /**
   * Nella cartella del paziente ricco di A voci di ogni menu con tutti i campi, scritte come le
   * scrive il programma: dall'importazione di un foglio con i nomi dei campi (le stesse verifiche
   * del medico), e dalla cartella per le voci che non si importano. Valori inventati.
   */
  async function seedEverything() {
    // Un paziente deceduto, con la data e la causa: lo stato, «Deceduto il» e «Causa decesso»
    // fanno il giro ogni volta, non solo quando il generatore dei pazienti dà un deceduto.
    const deadId = a.patients.titolare.find((x) => x !== a.richPatient)!;
    const [dead] = await t.db.select().from(patient).where(eq(patient.id, deadId));
    await withActor(t.db, a.users.titolare.id, (tx) =>
      tx
        .update(patient)
        .set({
          status: 'deceased',
          deceasedOn: dead!.birthDate > '2025-05-10' ? dead!.birthDate : '2025-05-10',
          deathCauseIcd: '410.9',
        })
        .where(eq(patient.id, deadId)),
    );
    const [rich] = await t.db.select().from(patient).where(eq(patient.id, a.richPatient));
    const cf = rich!.fiscalCode;
    const reason = substitutionReasons('2026-12-01')[0]!.code;
    const encounter = fseDictionary(FSE_DICTIONARIES.encounterTypes)[0]!.code;
    const season = (await studioInfluenzaCatalog(t.db, a.studioId)).stagioni.find(
      (x) => x.categorie.length,
    )!;
    const rows: Record<string, Record<string, TestCell>[]> = {
      esenzioni: [{ codice: '0A31', dal: '2026-01-10', al: '2027-01-09', codiceRicetta: '0A31' }],
      scelte: [
        {
          dal: '2020-03-01',
          scadenza: '2021-03-01',
          cessataIl: '2021-02-01',
          motivoCessazione: 'Trasferimento',
        },
      ],
      problemi: [
        {
          data: '2026-01-10',
          descrizione: 'Ipertensione arteriosa - essenziale',
          codice: '401.9',
          classificazione: 'ICD-9-CM',
          stato: 'attivo',
          dal: '2025-06-01',
          quesitoAperto: 'no',
          cronico: 'sì',
          categoria: 'diagnosi',
          note: 'controllo: ogni sei mesi',
          riservata: 'no',
          oscurata: 'no',
        },
        {
          data: '2026-02-11',
          descrizione: 'Sospetta gastrite',
          stato: 'sospetto',
          quesitoAperto: 'sì',
        },
      ],
      allergie: [
        {
          data: '2026-03-01',
          sostanza: 'Amoxicillina',
          reazione: 'Orticaria diffusa',
          daFarmaco: 'sì',
          natura: 'allergia',
          agente: 'farmaco',
          codiceAgente: 'J01CA04',
          criticita: 'alta',
          attiva: 'sì',
          note: 'reazione: dopo la seconda dose',
          riservata: 'no',
          oscurata: 'no',
        },
        {
          data: '2026-03-02',
          sostanza: 'Polline di prova',
          natura: 'intolleranza',
          agente: 'ambiente',
          attiva: 'no',
        },
      ],
      diario: [
        {
          data: '2026-04-01',
          contatto: 'studio',
          testo: 'Visita di controllo.\nPressione 130/80 - ritmico',
          note: 'nota del diario',
          riservata: 'sì',
        },
        {
          data: '2026-04-02',
          contatto: 'telefono',
          testo: 'Telefonata: esito degli esami',
          oscurata: 'sì',
        },
      ],
      anamnesi: [
        {
          data: '2026-01-05',
          sezione: 'familiare',
          testo: 'Padre con diabete',
          parente: 'padre',
          codice: '250.00',
          etaEsordio: 60,
        },
        {
          data: '2026-01-06',
          sezione: 'gravidanze',
          testo: 'Due gravidanze',
          numero_11996_6: 2,
          numero_11640_0: 2,
        },
      ],
      stili_di_vita: [
        { data: '2026-01-07', fattore: 'Attività fisica', valore: 'Cammina 30 minuti al giorno' },
      ],
      esame_obiettivo: [
        {
          data: '2026-01-08',
          testo: 'Torace: murmure vescicolare normale',
          scala: 'MMSE',
          punteggio: '28',
        },
      ],
      capacita_motoria: [{ data: '2026-01-09', capacita: 'assistito' }],
      parametri: [
        { data: '2026-05-01', parametro: 'peso', valore: '72.5', unita: 'kg' },
        { data: '2026-05-01', parametro: 'altezza', valore: '170', unita: 'cm' },
      ],
      vaccinazioni: [
        {
          data: '2026-10-15',
          vaccino: 'Antinfluenzale di prova',
          lotto: 'L-001',
          dose: '1',
          campagna: 'Campagna di prova',
          stagione: season.stagione,
          categoria: season.categorie[0]!.codice,
        },
      ],
      esami_laboratorio: [
        {
          data: '2026-10-10',
          analita: 'Glucosio',
          valore: '92',
          unita: 'mg/dL',
          minimo: '70',
          massimo: '99',
          riferimento: '70 - 99',
          codicePrestazione: '90.27.1',
          codiceLoinc: '2345-7',
        },
        { data: '2026-10-10', analita: 'Emoglobina', valore: '13.5', unita: 'g/dL' },
      ],
      terapie: [
        {
          farmaco: 'Farmaco di prova Alfa 10 mg compresse',
          aic: '012345678',
          principioAttivo: 'Principio di prova',
          atc: 'C09AA02',
          tipo: 'cronica',
          inizio: '2026-01-10',
          stato: 'in_corso',
          dose: '1',
          unitaDose: 'compressa',
          frequenza: 'una volta al giorno',
          momento: 'mattino',
          via: 'orale',
          unitaAlGiorno: '1',
          confezioni: 2,
          esenzioneAbituale: '0A31',
          notaAifa: '13',
          istruzioni: 'Dopo colazione - con acqua',
          riservata: 'no',
          importante: 'sì',
          nonSostituibile: 'sì',
          motivoNonSostituibile: 'Intolleranza agli eccipienti',
          codiceMotivazioneNonSostituibile: reason,
        },
        {
          farmaco: 'Farmaco di prova Beta',
          tipo: 'al_bisogno',
          inizio: '2026-02-01',
          fine: '2026-03-01',
          stato: 'conclusa',
          confezioni: 1,
        },
      ],
      piani_terapeutici: [
        {
          farmaco: 'Farmaco di prova Gamma',
          aic: '023456789',
          principioAttivo: 'Principio Gamma',
          rilasciatoIl: '2026-01-10',
          scadeIl: '2026-07-10',
          centro: 'Centro di prova',
          specialista: 'Dott. Specialista Inventato',
          confezioniAutorizzate: 3,
          posologia: '1 compressa al giorno',
          cartaceo: 'sì',
          riservato: 'no',
          note: 'piano: rinnovabile',
        },
      ],
      ricette_passate: [
        {
          data: '2025-12-01',
          tipo: 'farmaco',
          farmaco: 'Farmaco di prova Delta',
          aic: '034567890',
          principioAttivo: 'Principio Delta',
          atc: 'A02BC01',
          quantita: 2,
          posologia: '1 al giorno',
          nre: '010A00000000001',
          prescrittore: 'Dott. Prescrittore Inventato',
          note: 'ricetta di prova',
        },
        {
          data: '2025-12-02',
          tipo: 'prestazione',
          codicePrestazione: '89.7',
          descrizionePrestazione: 'Visita generale',
          quantita: 1,
        },
      ],
      protesi: [
        {
          data: '2026-06-01',
          codiceCnd: 'P0908',
          descrizione: 'Protesi di prova',
          dal: '2026-05-20',
        },
      ],
      interventi: [
        {
          data: '2026-06-02',
          descrizione: 'Appendicectomia',
          codice: '47.09',
          stato: 'conclusa',
          al: '2026-06-03',
          codiceDiagnosi: '540.9',
          diagnosi: 'Appendicite acuta',
          struttura: 'Ospedale di prova',
        },
      ],
      visite_ricoveri: [
        {
          data: '2026-06-02',
          tipoIncontro: encounter,
          struttura: 'Ospedale di prova',
          al: '2026-06-05',
          motivo: 'Intervento programmato',
        },
      ],
    };
    const sheets = Object.entries(rows).map(([name, list]) => {
      const keys = ['codiceFiscale', ...new Set(list.flatMap((r) => Object.keys(r)))];
      return {
        name,
        keys,
        rows: [
          keys,
          ...list.map((r) => keys.map((k) => (k === 'codiceFiscale' ? cf : (r[k] ?? null)))),
        ],
      };
    });
    const up = await post(a, doctorA, '/api/importazioni', {
      nome: 'voci.xlsx',
      contenuto: Buffer.from(
        buildXlsx(sheets.map(({ name, rows: r }) => ({ name, rows: r }))),
      ).toString('base64'),
    });
    expect(up.statusCode, up.body).toBe(201);
    const parti = sheets.map(({ name, keys }) => ({
      tabella: name,
      intestazione: 1,
      destinazione: name,
      campi: Object.fromEntries(
        keys.map((k, i) => [k, { colonna: { lettera: column(i), nome: k } }]),
      ),
    }));
    for (const step of ['prova', 'importa']) {
      const r = await post(
        a,
        doctorA,
        `/api/importazioni/${up.json<{ id: string }>().id}/${step}`,
        { mappatura: { parti } },
      );
      expect(r.statusCode, r.body).toBe(200);
      const bad = r
        .json<{ rapporto: { tabella: string; esito: string; motivi: string[] }[] }>()
        .rapporto.filter((x) => x.esito === 'scartata');
      expect(bad, JSON.stringify(bad)).toEqual([]);
    }
    // Le voci che non si importano (D388): restano nella cartella stampata, non tornano.
    for (const body of [
      {
        tipo: 'piano_di_cura',
        data: '2026-11-01',
        attivita: 'visita',
        descrizione: 'Visita oculistica',
        codice: encounter,
        dal: '2026-12-01',
      },
      { tipo: 'donazione_organi', data: '2026-11-01', scelta: 'assenso', dove: 'Comune di prova' },
      { tipo: 'rete_di_patologia', data: '2026-11-01', rete: 'Rete di prova', dal: '2026-01-01' },
      // Screening e lavoro (D420): tutti i campi, anche quelli facoltativi, fanno il giro.
      {
        tipo: 'screening',
        data: '2026-03-02',
        programma: 'colon_retto',
        test: 'approfondimento',
        nomeTest: 'Colonscopia di prova',
        esito: 'negativo',
      },
      { tipo: 'screening', data: '2026-02-10', programma: 'mammella', test: 'mammografia' },
      {
        tipo: 'lavoro',
        data: '2026-11-01',
        datore: 'Datore di prova S.r.l.',
        dal: '2001-02-01',
        al: '2019-06-30',
        assicurato: 'altro',
        assicuratoAltro: 'Socio lavoratore di prova',
        via: 'Via di Prova',
        civico: '3/B',
        cap: '00000',
        comune: '000000',
        settore: 'industria',
        sottosettore: 'Sotto-settore di prova',
        mansione: 'Mansione di prova',
        esposizioni: 'Esposizione di prova',
      },
      {
        tipo: 'lavoro',
        data: '2026-11-01',
        datore: 'Altro datore di prova',
        assicurato: 'autonomo',
      },
      // DAT e consenso informato (D421): tutti i campi fanno il giro; il documento no.
      {
        tipo: 'dat',
        data: '2025-06-20',
        atto: 'espresse',
        forma: 'scrittura_autenticata',
        reperibili: 'Dal notaio di prova',
        fiduciarioCognome: 'Fida',
        fiduciarioNome: 'Anna',
        fiduciarioTelefono: '000 0000102',
        fiduciarioEmail: 'anna.fida@example.org',
        fiduciarioAccetta: true,
      },
      { tipo: 'dat', data: '2026-02-01', atto: 'revocate', forma: 'revoca_verbale' },
      {
        tipo: 'consenso_informato',
        data: '2026-03-01',
        trattamento: 'Colonscopia di prova con sedazione',
        esito: 'rifiutato',
        modo: 'videoregistrazione',
        espressoDa: 'Anna Fida (figlia)',
        rinunciaInformazioni: true,
      },
      {
        tipo: 'consenso_informato',
        data: '2026-03-02',
        trattamento: 'Infiltrazione di prova',
        esito: 'accettato',
        modo: 'scritto',
      },
      // Un controllo della TAO (D422): le dosi in una riga fanno il giro.
      {
        tipo: 'tao',
        data: '2026-11-02',
        farmaco: 'Anticoagulante di prova',
        inr: '2,3',
        fonteInr: 'studio',
        intervalloDa: '2',
        intervalloA: '3',
        unitaDose: 'compresse',
        dosi: [
          { giorno: '2026-11-02', dose: '1' },
          { giorno: '2026-11-03', dose: '1/2' },
          { giorno: '2026-11-04', dose: '1' },
        ],
        prossimoControllo: '2026-11-05',
        note: 'Indicazioni di prova',
      },
      // Glicemie del paziente (D424): i valori in una riga fanno il giro, con l'ora e senza.
      {
        tipo: 'glicemie',
        data: '2026-11-03',
        fonte: 'diario',
        valori: [
          { giorno: '2026-11-01', momento: 'prima_colazione', valore: '104', unita: 'mg/dL' },
          { giorno: '2026-11-01', momento: 'dopo_pranzo', valore: '152', unita: 'mg/dL' },
          { giorno: '2026-11-02', momento: 'notte', valore: '6,4', unita: 'mmol/L' },
        ],
      },
      {
        tipo: 'glicemie',
        data: '2026-11-04',
        fonte: 'file',
        glucometro: 'Glucometro di prova',
        valori: [
          {
            giorno: '2026-11-03',
            ora: '07:15',
            momento: 'non_indicato',
            valore: '99',
            unita: 'mg/dL',
          },
          {
            giorno: '2026-11-03',
            ora: '21:40',
            momento: 'non_indicato',
            valore: '131',
            unita: 'mg/dL',
          },
        ],
        note: 'Scaricati dal glucometro in studio',
      },
    ]) {
      const r = await post(a, doctorA, `/api/pazienti/${a.richPatient}/voci`, body);
      expect(r.statusCode, r.body).toBe(201);
    }
  }

  /** Le cartelle dell'archivio del titolare A, lette come le legge l'importazione. */
  async function exported(formato: string) {
    const r = await get(a, doctorA, `/api/esportazione/cartelle?formato=${formato}`);
    expect(r.statusCode, r.body).toBe(200);
    return { bytes: new Uint8Array(r.rawPayload), read: await readUpload(r.rawPayload) };
  }

  it('le cartelle dell’archivio nei quattro formati danno gli stessi fogli', async () => {
    const all = await Promise.all(PRINTED_FORMATS.map((f) => exported(f)));
    // Il nome del documento nello ZIP cambia con l'estensione: si confronta senza.
    const plain = (f: ReadFile) =>
      cells(f).map((x) => ({
        ...x,
        righe: x.righe.map((r) => r.map((c) => c.replace(/\.(html|txt|docx|pdf)$/, ''))),
      }));
    const html = all[0]!.read;
    all.forEach((x, i) => expect(plain(x.read), PRINTED_FORMATS[i]).toEqual(plain(html)));
    expect(html.tables.map((x) => x.name)).toContain('Intestazione');
    // Ogni foglio ha una destinazione proposta, tranne le sezioni che non si importano.
    expect(strFromU8(unzipSync(all[1]!.bytes)[Object.keys(unzipSync(all[1]!.bytes))[0]!]!)).toMatch(
      /^# Cartella clinica di /,
    );
  });

  it('esportate e reimportate in un altro studio, le voci sono le stesse', async () => {
    await seedEverything();
    const { bytes } = await exported('pdf');
    const up = await post(b, doctorB, '/api/importazioni', {
      nome: 'cartelle.zip',
      contenuto: Buffer.from(bytes).toString('base64'),
    });
    expect(up.statusCode, up.body).toBe(201);
    const analysis = up.json<{
      id: string;
      tabelle: {
        nome: string;
        suggerimento: {
          destinazione: string;
          campi: Record<string, { lettera: string; nome: string }>;
        } | null;
      }[];
    }>();
    const without = analysis.tabelle.filter((x) => !x.suggerimento).map((x) => x.nome);
    expect(
      without.every((n) => /^(Piani di cura|Donazione di organi|Reti di patologia)$/.test(n)),
      without.join(', '),
    ).toBe(true);
    // I pazienti prima delle loro voci.
    const parti = analysis.tabelle
      .filter((x) => x.suggerimento)
      .sort(
        (x, y) =>
          Number(y.suggerimento!.destinazione === 'pazienti') -
          Number(x.suggerimento!.destinazione === 'pazienti'),
      )
      .map((x) => ({
        tabella: x.nome,
        intestazione: 1,
        destinazione: x.suggerimento!.destinazione,
        campi: Object.fromEntries(
          Object.entries(x.suggerimento!.campi).map(([k, c]) => [k, { colonna: c }]),
        ),
      }));
    for (const step of ['prova', 'importa']) {
      const r = await post(b, doctorB, `/api/importazioni/${analysis.id}/${step}`, {
        mappatura: { parti },
      });
      expect(r.statusCode, r.body).toBe(200);
      const res = r.json<{
        rapporto: { riga: number; esito: string; motivi: string[]; destinazione: string }[];
      }>();
      const refused = res.rapporto.filter((x) => x.esito !== 'scritta' && x.esito !== 'completata');
      expect(refused, JSON.stringify(refused.slice(0, 5))).toEqual([]);
    }

    const now = new Date();
    const fromA = await buildPrintedRecords(t.db, a.archives.titolare, now);
    const codes = fromA.map((r) => r.header.find(([l]) => l === 'Codice fiscale')![1]);
    const imported = await t.db
      .select({ id: patient.id })
      .from(patient)
      .where(and(eq(patient.archiveId, b.archives.titolare), inArray(patient.fiscalCode, codes)));
    expect(imported).toHaveLength(fromA.length);
    const fromB = await buildPrintedRecords(
      t.db,
      b.archives.titolare,
      now,
      imported.map((x) => x.id),
    );
    // Le sezioni che non si importano non tornano (D388); con «Da farmaco: sì» il programma scrive
    // l'agente «Farmaco», come quando la voce si scrive nella cartella (l'allergia dello scenario è
    // scritta direttamente nel database).
    const notImported = new Set(PRINTED_SECTIONS_WITHOUT_DESTINATION as readonly string[]);
    const fromAImported = fromA.map((r) => ({
      ...r,
      sections: r.sections
        .filter((x) => !notImported.has(x.title))
        .map((x) => ({
          ...x,
          entries: x.entries.map((e) => {
            const drug = e.fields.find((f) => f.label === 'Da farmaco')?.value === 'sì';
            return {
              ...e,
              fields: e.fields.map((f) =>
                f.label === 'Tipo agente' && drug && !f.value ? { ...f, value: 'Farmaco' } : f,
              ),
            };
          }),
        })),
    }));
    expect(fromA.find((r) => r.sections.some((x) => notImported.has(x.title)))).toBeTruthy();
    // Le cartelle come si stampano: nei testi « - » diventa «—» (D388); a parità di data le voci
    // vengono nell'ordine in cui sono scritte, e l'importazione le scrive dall'alto in basso.
    const same = (rs: PrintedRecord[]) =>
      rs.map((r) => ({
        title: r.title,
        header: r.header,
        sections: r.sections.map((x) => ({
          title: x.title,
          entries: x.entries
            .map((e) => `${entryLine(e)}${e.note ? ` | Note: ${entryText(e.note)}` : ''}`)
            .sort(),
        })),
      }));
    expect(same(fromB)).toEqual(same(fromAImported));
  });
});
