import { buildPssCda } from '@mmg/integrations';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { sampleInput } from '../../../packages/integrations/test/helpers/pss-esempio';
import { entryHandlers } from '../src/import/destinations';
import { convertRow, prepareRow } from '../src/import/engine';
import { type ImportMapping, resolveMapping } from '../src/import/mapping';
import { hl7Day, hl7Instant } from '../src/import/pss-cda';
import { readImportFile } from '../src/import/read';
import { FileRejected, type ReadFile } from '../src/import/table';
import { buildXlsx } from './helpers/importazione-xlsx';

/**
 * Il Profilo Sanitario Sintetico in CDA2 come file da importare (D322). I documenti sono quelli
 * che scrive il nostro Profilo con i dati inventati delle prove del Profilo (regola 1), o
 * costruiti qui: nessun documento vero nel repository.
 */

const enc = (s: string) => strToU8(s);
const pss = (over: Parameters<typeof sampleInput>[0] = {}) => enc(buildPssCda(sampleInput(over)));

/** Le righe di una tabella come oggetti, con le intestazioni (etichette del catalogo). */
function rows(file: ReadFile, name: string): Record<string, string>[] {
  const t = file.tables.find((x) => x.name === name);
  if (!t) return [];
  const [head, ...body] = t.records;
  return body.map((r) => Object.fromEntries(head!.cells.map((h, i) => [h, r.cells[i] ?? ''])));
}

const rejects = (bytes: Uint8Array, pattern: RegExp) => {
  let error: unknown;
  try {
    readImportFile(bytes);
  } catch (e) {
    error = e;
  }
  expect(error, 'il file doveva essere rifiutato').toBeInstanceOf(FileRejected);
  expect((error as Error).message).toMatch(pattern);
};

/** Ogni riga delle tabelle passa i controlli dell'inserimento a mano, come in un'importazione. */
function prepareAll(file: ReadFile, today = '2026-12-02') {
  const mapping: ImportMapping = structuredClone(file.proposed!);
  // Tipo di terapia e confezioni non sono nel Profilo: li sceglie il medico nella mappatura.
  for (const p of mapping.parti)
    if (p.destinazione === 'terapie')
      Object.assign(p.campi, { tipo: { costante: 'cronica' }, confezioni: { costante: '1' } });
  const parts = resolveMapping(file.tables, mapping);
  const handlers = entryHandlers();
  return parts.flatMap((p) =>
    p.rows.map((r) => ({
      destination: p.destination.key,
      line: r.line,
      result: prepareRow(
        p,
        convertRow(p, r.cells, r.kinds, { date1904: false }),
        today,
        true,
        handlers,
      ),
    })),
  );
}

describe('Profilo in CDA2: andata e ritorno dal nostro Profilo', () => {
  const file = readImportFile(pss());

  it('riconosce il formato e propone destinazioni e colonne', () => {
    expect(file.format).toBe('cda-pss');
    expect(file.proposed?.programma).toBe('Profilo Sanitario Sintetico');
    expect(file.tables.map((t) => t.name)).toEqual([
      'Pazienti',
      'Esenzioni',
      'Problemi e diagnosi',
      'Allergie e reazioni avverse',
      'Anamnesi',
      'Stili di vita',
      'Capacità motoria',
      'Parametri',
      'Vaccinazioni',
      'Esami di laboratorio',
      'Terapie',
      'Protesi, impianti e ausili',
      'Interventi e procedure',
      'Visite e ricoveri',
    ]);
    expect(file.proposed?.parti.map((p) => p.destinazione)).toContain('visite_ricoveri');
  });

  it('il paziente dall’intestazione', () => {
    expect(rows(file, 'Pazienti')).toEqual([
      {
        'Codice fiscale': 'PRVPZN70A41X001X',
        Cognome: 'Di Prova',
        Nome: 'Paziente',
        Sesso: 'F',
        'Data di nascita': '1970-01-01',
        'Luogo di nascita': 'Comune di prova',
        'Residenza: via': 'Via Inventata 1',
        'Residenza: CAP': '00000',
        'Residenza: comune': 'Comune di prova',
        'Residenza: provincia (sigla)': 'XX',
      },
    ]);
  });

  it('allergie: tipo, agente, criticità, stato, nota e data', () => {
    const a = rows(file, 'Allergie e reazioni avverse');
    expect(a).toHaveLength(3);
    expect(a[0]).toMatchObject({
      'Data della voce': '2010-05-01',
      'Sostanza o agente': 'Amoxicillina',
      'Da farmaco': '1',
      'Allergia o intolleranza': 'allergia',
      'Tipo di agente': 'farmaco',
      'Codice dell’agente (AIC, ATC o allergene)': 'J01CA04',
      Criticità: 'alta',
      'Ancora attiva': '1',
      Note: 'Orticaria diffusa & prurito <grave>',
    });
    // Il veleno ha un codice del dizionario degli allergeni e il tipo generico.
    expect(a[1]).toMatchObject({
      'Data della voce': '2001-07-10',
      'Tipo di agente': 'altro',
      'Codice dell’agente (AIC, ATC o allergene)': '288328004',
      'Ancora attiva': '0',
    });
    // Senza data propria, la data del documento.
    expect(a[2]).toMatchObject({
      'Data della voce': '2026-11-18',
      'Sostanza o agente': 'Latte vaccino',
      'Allergia o intolleranza': 'intolleranza',
      'Tipo di agente': 'alimento',
      'Codice dell’agente (AIC, ATC o allergene)': '',
    });
  });

  it('terapie: farmaco, codici, periodo, via e posologia in testo', () => {
    const t = rows(file, 'Terapie');
    expect(t[0]).toMatchObject({
      'Farmaco (nome e confezione)': 'Farmaco di prova 20 mg',
      'AIC (9 cifre)': '000000001',
      'Principio attivo': 'Enalapril',
      ATC: 'C09AA02',
      Inizio: '2020-03-01',
      Stato: 'in_corso',
      Frequenza: '1 compressa al mattino',
      'Via di somministrazione': 'per bocca',
    });
    expect(t[1]).toMatchObject({
      'Farmaco (nome e confezione)': 'Insulina di prova',
      'AIC (9 cifre)': '',
      'Principio attivo': 'Insulina glargine',
      ATC: 'A10AE04',
      Frequenza: '',
      'Via di somministrazione': 'sottocute',
    });
  });

  it('problemi: codice, stato, decorso, organi mancanti', () => {
    const p = rows(file, 'Problemi e diagnosi');
    expect(p).toHaveLength(2);
    expect(Object.values(p[0]!)).toEqual(
      expect.arrayContaining(['Diabete mellito di tipo 2', '250.00', 'attivo', '2019-06-01']),
    );
    expect(Object.values(p[1]!)).toEqual(
      expect.arrayContaining(['Z90.4', 'risolto', '2012-03-01', 'organo_mancante']),
    );
  });

  it('anamnesi familiare e gravidanze con i numeri della storia ostetrica', () => {
    const a = rows(file, 'Anamnesi');
    const familiare = a.find((r) => Object.values(r).includes('familiare'))!;
    expect(Object.values(familiare)).toEqual(
      expect.arrayContaining(['Infarto del padre', 'padre', '410.9', '55']),
    );
    const gravidanze = a.filter((r) => Object.values(r).includes('gravidanze'));
    expect(gravidanze).toHaveLength(2);
    expect(gravidanze[0]).toMatchObject({
      'Storia ostetrica: Gravidanze': '2',
      'Storia ostetrica: Nascite nei termini': '2',
    });
    // La nota senza testo: il testo dei numeri, con il loro rimando.
    expect(gravidanze[1]).toMatchObject({ 'Storia ostetrica: Aborti spontanei': '0' });
    expect(Object.values(gravidanze[1]!)).toContain('Aborti spontanei: 0');
  });

  it('parametri, stili di vita, capacità motoria, esenzioni', () => {
    expect(rows(file, 'Parametri').map((r) => Object.values(r).slice(1, 5))).toEqual([
      ['2026-11-01', 'peso', '70', 'kg'],
      ['2026-11-01', 'pressione_sistolica', '130', 'mmHg'],
    ]);
    expect(Object.values(rows(file, 'Stili di vita')[0]!)).toEqual(
      expect.arrayContaining(['fumo', 'Ex fumatrice dal 2015']),
    );
    expect(Object.values(rows(file, 'Capacità motoria')[0]!)).toEqual(
      expect.arrayContaining(['2026-01-10', 'autonomo']),
    );
    const e = rows(file, 'Esenzioni');
    expect(e.map((r) => Object.values(r).slice(1))).toEqual([
      expect.arrayContaining(['031', '2020-01-10']),
      expect.arrayContaining(['E01', '', '2024-12-31']),
    ]);
  });

  it('vaccinazioni, esami con LOINC e intervallo, protesi, interventi, visite', () => {
    const v = rows(file, 'Vaccinazioni');
    expect(v.map((r) => r.Vaccino)).toEqual([
      'Vaccino antinfluenzale di prova',
      'Vaccino di prova con ATC',
      'FLUARIX TETRA',
    ]);
    expect(Object.values(v[0]!)).toEqual(
      expect.arrayContaining(['LOTTO-PROVA-1', '1', 'Nessuna reazione riferita']),
    );
    const l = rows(file, 'Esami di laboratorio');
    expect(l[0]).toMatchObject({
      Analita: 'Glicemia',
      Valore: '98',
      'Unità di misura': 'mg/dL',
      'Limite inferiore di riferimento': '70',
      'Limite superiore di riferimento': '100',
      'Codice LOINC dell’esame': '2345-7',
    });
    // Il valore come è scritto nel documento (PQ con il punto); il riferimento in testo.
    expect(l[1]).toMatchObject({ Valore: '5.6', 'Valori di riferimento (testo)': 'fino a 6,0' });
    expect(l[2]).toMatchObject({ Valore: 'negativo' });
    const d = rows(file, 'Protesi, impianti e ausili');
    expect(Object.values(d[0]!)).toEqual(
      expect.arrayContaining(['J010103', 'Pacemaker bicamerale di prova', '2019-05-10']),
    );
    const i = rows(file, 'Interventi e procedure');
    expect(Object.values(i[0]!)).toEqual(
      expect.arrayContaining([
        'Impianto di pacemaker di prova',
        '37.80',
        'conclusa',
        '2019-05-12',
        '426.0',
        'Blocco atrioventricolare completo',
      ]),
    );
    expect(Object.values(i[1]!)).toContain('in_corso');
    const vr = rows(file, 'Visite e ricoveri');
    expect(Object.values(vr[0]!)).toEqual(
      expect.arrayContaining([
        'IMP',
        'Ospedale di prova',
        '2019-05-09',
        '2019-05-14',
        'Ricovero di prova',
      ]),
    );
    expect(vr[1]!['Motivo']).toBe('');
  });

  it('gli identificativi delle voci evitano i doppioni di una seconda importazione', () => {
    const p = rows(file, 'Problemi e diagnosi');
    expect(p[0]!['Identificativo nel programma d’origine']).toBe(
      '00000000-0000-4000-8000-000000000021',
    );
  });

  it('le note dicono che cosa resta fuori, senza valori del file', () => {
    const notes = file.notes.join('\n');
    expect(notes).toMatch(/Voci del piano di cura: non si importano: 5/);
    expect(notes).toMatch(/donazione degli organi: non si importano: 1/);
    expect(notes).toMatch(/Visite o ricoveri dentro gli interventi[^\n]*: 1/);
    expect(notes).toMatch(/con la data del documento: 4/);
    expect(notes).toMatch(/Reti di patologia: non si importano: 2/);
    expect(notes).toMatch(/tipo di terapia e le confezioni/);
    expect(notes).not.toMatch(/PRVPZN70A41X001X|Di Prova|Amoxicillina/);
  });

  it('ogni riga passa i controlli dell’inserimento a mano, tranne quella senza un dato richiesto', () => {
    const failed = prepareAll(file).filter((r) => !r.result.ok);
    // L'esenzione senza la data d'inizio: il programma non la ricostruisce, la completa il medico.
    expect(
      failed.map(
        (f) => `${f.destination} ${f.line}: ${f.result.ok ? '' : f.result.errors.join('; ')}`,
      ),
    ).toEqual(['esenzioni 3: «Valida dal»: manca']);
  });

  it('dichiarazioni di assenza: non si importano, e la nota lo dice', () => {
    const f = readImportFile(
      pss({
        allergies: { absent: 'no-known-allergies' },
        therapies: { absent: 'no-known-medications' },
        problems: { absent: 'no-known-problems' },
        familyHistory: { absent: 'no-known-problems' },
      }),
    );
    expect(f.tables.map((t) => t.name)).not.toContain('Allergie e reazioni avverse');
    expect(f.tables.map((t) => t.name)).not.toContain('Terapie');
    expect(f.notes.join('\n')).toMatch(/Dichiarazioni di assenza[^\n]*: 4/);
  });
});

/* Documenti costruiti qui ---------------------------------------------------------------------- */

const HEAD = (code = '60591-5', body = '') => `<?xml version="1.0" encoding="UTF-8"?>
<ClinicalDocument xmlns="urn:hl7-org:v3" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <code code="${code}" codeSystem="2.16.840.1.113883.6.1"/>
  <effectiveTime value="20261118093000+0100"/>
  <recordTarget><patientRole>
    <id root="2.16.840.1.113883.2.9.4.3.2" extension="PRVSRA80A41X001Z"/>
    <patient><name><family>Prova</family><given>Sara</given></name>
      <administrativeGenderCode code="F"/><birthTime value="19800101"/></patient>
  </patientRole></recordTarget>
  <component><structuredBody>${body}</structuredBody></component>
</ClinicalDocument>`;

const section = (loinc: string, text: string, entries: string) =>
  `<component><section><code code="${loinc}" codeSystem="2.16.840.1.113883.6.1"/><text>${text}</text>${entries}</section></component>`;

describe('Profilo in CDA2 di un altro programma', () => {
  it('rimandi segnaposto che non si risolvono: il nome del codice', () => {
    const f = readImportFile(
      enc(
        HEAD(
          '60591-5',
          section(
            '11450-4',
            '<paragraph>Testo libero che nessuna voce richiama</paragraph>',
            `<entry><act classCode="ACT" moodCode="EVN"><id root="2.999.7" extension="P1"/>
              <statusCode code="active"/><effectiveTime><low value="20200101"/></effectiveTime>
              <entryRelationship typeCode="SUBJ"><observation classCode="OBS" moodCode="EVN">
                <code code="75326-9" codeSystem="2.16.840.1.113883.6.1"/>
                <text><reference value="#[REF_PROBLEMA]"/></text>
                <value xsi:type="CD" code="401.9" codeSystem="2.16.840.1.113883.6.103" displayName="Ipertensione essenziale non specificata">
                  <originalText><reference value="#[REF_PROBLEMA]"/></originalText></value>
              </observation></entryRelationship></act></entry>`,
          ),
        ),
      ),
    );
    const p = rows(f, 'Problemi e diagnosi');
    expect(p).toHaveLength(1);
    expect(Object.values(p[0]!)).toEqual(
      expect.arrayContaining([
        'Ipertensione essenziale non specificata',
        '401.9',
        'attivo',
        '2020-01-01',
        '2.999.7^P1',
      ]),
    );
    // Il testo leggibile che nessuna voce richiama non si legge.
    expect(JSON.stringify(f.tables)).not.toContain('Testo libero');
  });

  it('terapia con dose e frequenza codificate: solo il testo, e la nota lo dice', () => {
    const f = readImportFile(
      enc(
        HEAD(
          '60591-5',
          section(
            '10160-0',
            '<paragraph ID="pos1">due compresse ogni otto ore</paragraph>',
            `<entry><substanceAdministration classCode="SBADM" moodCode="EVN">
              <text><reference value="#pos1"/></text><statusCode code="active"/>
              <effectiveTime xsi:type="IVL_TS"><low value="20250301"/></effectiveTime>
              <effectiveTime xsi:type="PIVL_TS" operator="A"><period value="8" unit="h"/></effectiveTime>
              <doseQuantity value="2"/>
              <consumable><manufacturedProduct><manufacturedMaterial>
                <code code="000000002" codeSystem="2.16.840.1.113883.2.9.6.1.5" displayName="FARMACO DI PROVA"/>
              </manufacturedMaterial></manufacturedProduct></consumable>
            </substanceAdministration></entry>`,
          ),
        ),
      ),
    );
    const t = rows(f, 'Terapie');
    expect(t[0]).toMatchObject({
      'Farmaco (nome e confezione)': 'FARMACO DI PROVA',
      'AIC (9 cifre)': '000000002',
      Inizio: '2025-03-01',
      Frequenza: 'due compresse ogni otto ore',
    });
    expect(f.notes.join('\n')).toMatch(/dose o frequenza codificate[^\n]*: 1/);
  });
});

describe('Profilo in CDA2 non fidato', () => {
  it('DOCTYPE, XML non valido, codifica', () => {
    rejects(
      enc('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><ClinicalDocument/>'),
      /DOCTYPE/,
    );
    rejects(enc('<ClinicalDocument><a></b></ClinicalDocument>'), /non è un XML valido/);
    rejects(new Uint8Array([0x3c, 0x61, 0x3e, 0xe8, 0x3c, 0x2f, 0x61, 0x3e]), /UTF-8/);
  });

  it('troppo profondo o con troppi nodi', () => {
    rejects(enc(`${'<a>'.repeat(200)}${'</a>'.repeat(200)}`), /troppo grande o troppo articolato/);
    rejects(
      enc(`<ClinicalDocument>${'<a/>'.repeat(300_001)}</ClinicalDocument>`),
      /troppo grande o troppo articolato/,
    );
  });

  it('non un Profilo, o senza il codice fiscale', () => {
    rejects(enc('<root/>'), /non è un CDA2/);
    rejects(enc(HEAD('34133-9')), /non è un Profilo Sanitario Sintetico/);
    rejects(
      enc(HEAD().replace('2.16.840.1.113883.2.9.4.3.2', '2.16.840.1.113883.2.9.4.3.18')),
      /Manca il codice fiscale/,
    );
  });

  it('date parziali o impossibili non diventano date', () => {
    expect(hl7Day('20261118093000+0100')).toBe('2026-11-18');
    expect(hl7Day('2026')).toBeNull();
    expect(hl7Day('20260231')).toBeNull();
    // L'istante, con il fuso: le 9:30 a Roma d'inverno sono le 8:30 UTC.
    expect(hl7Instant('20261118093000+0100')).toBe(Date.parse('2026-11-18T08:30:00Z'));
    expect(hl7Instant('20261118')).toBe(Date.parse('2026-11-18T00:00:00Z'));
    expect(hl7Instant('20260231093000+0100')).toBeNull();
    expect(hl7Instant('20261118093000+01')).toBeNull();
  });
});

describe('archivio ZIP di Profili', () => {
  const other = pss({
    patient: { ...sampleInput().patient, fiscalCode: 'PRVLTR75B12X001Y', lastName: 'Altro' },
  });

  it('un Profilo per paziente; gli altri file e i documenti rotti si contano, senza nomi', () => {
    const f = readImportFile(
      zipSync({
        'profili/rossi-mario.xml': pss(),
        'profili/altro.XML': other,
        'profili/rotto.xml': enc('<ClinicalDocument><a>'),
        'profili/nota.xml': enc('<root/>'),
        'leggimi.txt': enc('ciao'),
        '__MACOSX/profili/._rossi-mario.xml': enc('x'),
        'profili/.nascosto.xml': enc('x'),
      }),
    );
    expect(f.format).toBe('cda-pss');
    expect(rows(f, 'Pazienti').map((r) => r['Codice fiscale'])).toEqual([
      'PRVPZN70A41X001X',
      'PRVLTR75B12X001Y',
    ]);
    const notes = f.notes.join('\n');
    expect(notes).toMatch(/2 documenti letti, di 2 pazienti/);
    expect(notes).toMatch(/Documenti non letti — Il documento non è un XML valido: 1/);
    expect(notes).toMatch(/Documenti non letti — Il documento non è un CDA2[^\n]*: 1/);
    expect(notes).toMatch(/Altri file nell’archivio, non letti: 3/);
    expect(notes).not.toMatch(/rossi|mario|rotto|leggimi|nascosto/i);
    expect(rows(f, 'Problemi e diagnosi')).toHaveLength(4);
  });

  it('più Profili dello stesso paziente: anagrafica dal più recente, voci senza doppioni', () => {
    const newer = sampleInput();
    newer.document.createdAt = new Date('2026-11-25T09:00:00Z');
    newer.patient = { ...newer.patient, lastName: 'Di Prova Nuovo' };
    const f = readImportFile(zipSync({ 'a.xml': pss(), 'b.xml': enc(buildPssCda(newer)) }));
    expect(rows(f, 'Pazienti').map((r) => r.Cognome)).toEqual(['Di Prova Nuovo']);
    expect(rows(f, 'Problemi e diagnosi')).toHaveLength(2);
    expect(f.notes.join('\n')).toMatch(/Profili più vecchi dello stesso paziente[^\n]*: 1/);
  });

  it('il più recente per istante, con il fuso del documento, non per il testo della data', () => {
    // Le 9:30 a Roma (8:30 UTC) vengono prima delle 9:00 UTC, anche se il testo dice il contrario.
    const at = (value: string, lastName: string) =>
      enc(
        buildPssCda(sampleInput({ patient: { ...sampleInput().patient, lastName } })).replace(
          /<effectiveTime value="[^"]*"\s*\/>/,
          `<effectiveTime value="${value}"/>`,
        ),
      );
    const f = readImportFile(
      zipSync({
        'a.xml': at('20261118093000+0100', 'Di Prova Prima'),
        'b.xml': at('20261118090000+0000', 'Di Prova Dopo'),
      }),
    );
    expect(rows(f, 'Pazienti').map((r) => r.Cognome)).toEqual(['Di Prova Dopo']);
  });

  it('un archivio senza Profili che si leggono è rifiutato', () => {
    rejects(zipSync({ 'a.xml': enc('<root/>') }), /non contiene Profili Sanitari Sintetici/);
    rejects(
      zipSync({ 'leggimi.txt': enc('ciao') }),
      /non è un foglio di calcolo XLSX né un archivio di Profili/,
    );
  });

  it('un foglio di calcolo resta un foglio di calcolo, con le sue parti .xml', () => {
    const f = readImportFile(buildXlsx([{ name: 'Pazienti', rows: [['Cognome'], ['Prova']] }]));
    expect(f.format).toBe('xlsx');
    // Un documento Office che non è un foglio di calcolo non si legge come archivio di Profili.
    rejects(
      zipSync({ '[Content_Types].xml': enc('<Types/>'), 'altro.xml': pss() }),
      /non è un foglio di calcolo XLSX/,
    );
  });
});
