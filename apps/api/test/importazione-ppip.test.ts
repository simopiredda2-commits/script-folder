import { TRANSCRIPTIONS_DIR } from '@mmg/reference';
import { buildFiscalCode, importDestination } from '@mmg/domain';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { strToU8 } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patient, ppipRecord } from '../src/db/schema';
import { exportTables } from '../src/import/export-format';
import { column } from './helpers/importazione-xlsx';
import { importPpipCatalog } from './helpers/ppip';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Prestazioni aggiuntive fatte con un altro programma (D287, D364): gli stessi controlli della
 * registrazione a mano, la distinta solo per i mesi non ancora inviati, il resto nella storia della
 * cartella; doppioni, annullamento dell'importazione. Orologio fermo al 20/11/2026: la distinta di
 * ottobre scadeva il 15 novembre, quella di novembre scade il 15 dicembre. Pazienti inventati (D12).
 */

const MARTA = buildFiscalCode({
  surname: 'Prova',
  name: 'Marta',
  birthDate: '1958-03-14',
  sex: 'F',
  placeCode: 'X101',
});

const csv = (rows: string[][]) => rows.map((r) => r.join(';')).join('\r\n') + '\r\n';

/** Gli errori del database arrivano dentro quello della query: si guarda la causa. */
async function rejectsWith(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  try {
    await promise;
  } catch (err) {
    const e = err as { message: string; cause?: { message: string } };
    expect(e.cause?.message ?? e.message).toMatch(pattern);
    return;
  }
  throw new Error(`Doveva fallire con ${pattern}`);
}

const HEADER = [
  'Codice fiscale',
  'Cognome',
  'Nome',
  'Sesso',
  'Data di nascita',
  'Data',
  'Codice',
  'Quantità',
  'Luogo',
  'Autorizzazione',
  'Inviata',
  'Id',
];

interface ReportRow {
  riga: number;
  esito: string;
  motivi: string[];
  avvisi: string[];
  destinazione: string;
}
interface Riga {
  id: string;
  data: string;
  codice: string;
  inviata: boolean;
  importata: boolean;
}
interface Voce {
  id: string;
  data: string;
  codice: string;
  importata: boolean;
  programma: string | null;
  rendicontataAltrove: boolean;
}

describe('importazione delle prestazioni aggiuntive (D364)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let work: string;
  let patientId: string;
  let firstBatch: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: new Date('2026-11-20T11:00:00Z') });
    doctor = await login(s, 'titolare');
    // Solo il catalogo dell'ACN, in vigore dal 15/1/2026.
    const imported = await importPpipCatalog(t.db, [TRANSCRIPTIONS_DIR]);
    work = imported.work;
    expect(imported.outcomes).toEqual(['importato']);
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
    if (work) (await import('node:fs')).rmSync(work, { recursive: true, force: true });
  });

  const inject = (method: 'GET' | 'POST', url: string, payload?: unknown) =>
    s.app.inject({
      method,
      url,
      headers: { cookie: doctor },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });

  function part(destinazione: string, campi: Record<string, string>) {
    return {
      tabella: 'CSV',
      intestazione: 1,
      destinazione,
      campi: Object.fromEntries(
        Object.entries(campi).map(([k, name]) => {
          const i = HEADER.indexOf(name);
          if (i < 0) throw new Error(`colonna di prova inesistente: ${name}`);
          return [k, { colonna: { lettera: column(i), nome: name } }];
        }),
      ),
    };
  }

  /**
   * Prestazioni, con il paziente nello stesso file la prima volta; poi prova e scrittura. Senza il
   * paziente l'importazione si può annullare (i pazienti creati non hanno ancora l'annullamento).
   */
  async function importRows(nome: string, rows: string[][], withPatient = false) {
    const file = csv([
      HEADER,
      ...rows.map((r) => [MARTA, 'Prova', 'Marta', 'F', '14/03/1958', ...r]),
    ]);
    const up = await inject('POST', '/api/importazioni', {
      nome,
      contenuto: Buffer.from(strToU8(file)).toString('base64'),
    });
    expect(up.statusCode, up.body).toBe(201);
    const id = up.json<{ id: string }>().id;
    const mappatura = {
      parti: [
        ...(withPatient
          ? [
              part('pazienti', {
                codiceFiscale: 'Codice fiscale',
                cognome: 'Cognome',
                nome: 'Nome',
                sesso: 'Sesso',
                nascita: 'Data di nascita',
              }),
            ]
          : []),
        part('prestazioni_aggiuntive', {
          codiceFiscale: 'Codice fiscale',
          data: 'Data',
          codice: 'Codice',
          quantita: 'Quantità',
          luogo: 'Luogo',
          autorizzazione: 'Autorizzazione',
          giaInviata: 'Inviata',
          idOrigine: 'Id',
        }),
      ],
      programma: 'Programma di prova',
    };
    const prova = await inject('POST', `/api/importazioni/${id}/prova`, { mappatura });
    expect(prova.statusCode, prova.body).toBe(200);
    const scrittura = await inject('POST', `/api/importazioni/${id}/importa`, { mappatura });
    expect(scrittura.statusCode, scrittura.body).toBe(200);
    patientId = (await t.db.select().from(patient).where(eq(patient.fiscalCode, MARTA)))[0]!.id;
    return {
      id,
      rapporto: scrittura
        .json<{ rapporto: ReportRow[] }>()
        .rapporto.filter((r) => r.destinazione === 'prestazioni_aggiuntive'),
    };
  }

  const distinta = async (mese: string) => {
    const r = await inject('GET', `/api/archivi/${s.archives.titolare}/ppip?mese=${mese}`);
    expect(r.statusCode, r.body).toBe(200);
    return r.json<{ righe: Riga[] }>().righe;
  };
  const voci = async () => {
    const r = await inject('GET', `/api/pazienti/${patientId}/ppip`);
    expect(r.statusCode, r.body).toBe(200);
    return r.json<{ prestazioni: Voce[] }>().prestazioni;
  };

  it('gli stessi controlli della registrazione a mano; nella distinta solo i mesi non inviati', async () => {
    const { id, rapporto } = await importRows(
      'prestazioni.csv',
      [
        // Novembre: la distinta scade il 15 dicembre, la prestazione entra con un avviso.
        ['03/11/2026', 'A1', '1', 'studio', '', '', 'P1'],
        // Ottobre: la distinta scadeva il 15 novembre, mandata con l'altro programma.
        ['05/10/2026', 'A3', '2', 'domicilio', '', '', 'P2'],
        // Ottobre, ma il file dice che non è partita: entra nella distinta di ottobre.
        ['06/10/2026', 'A1', '1', 'studio', '', 'no', 'P3'],
        // Soggetta ad autorizzazione, senza gli estremi.
        ['04/11/2026', 'B1', '1', 'studio', '', '', 'P4'],
        // Non è nel catalogo.
        ['05/11/2026', 'ZZ9', '1', 'studio', '', '', 'P5'],
        // Nel futuro.
        ['01/12/2026', 'A1', '1', 'studio', '', '', 'P6'],
        // Novembre, ma il file dice che è già partita: resta nella storia.
        ['07/11/2026', 'B1', '1', 'studio', 'AUT-PROVA-1', 'sì', 'P7'],
      ],
      true,
    );
    firstBatch = id;
    expect(rapporto.map((r) => r.esito)).toEqual([
      'scritta',
      'scritta',
      'scritta',
      'scartata',
      'scartata',
      'scartata',
      'scritta',
    ]);
    expect(rapporto[0]!.avvisi).toEqual([
      'Entra nella distinta di novembre 2026, da inviare: se l’altro programma l’aveva già mandata, indica «Già inviata all’ASL»',
    ]);
    expect(rapporto[1]!.avvisi).toEqual([]);
    // Il file dice che non è partita, ma la distinta di ottobre è scaduta: entra lì, con l'avviso.
    expect(rapporto[2]!.avvisi).toEqual([
      'Entra nella distinta di ottobre 2026, scaduta il 15/11/2026: da inviare',
    ]);
    expect(rapporto[3]!.motivi.join(' ')).toMatch(/soggetta ad autorizzazione/);
    expect(rapporto[4]!.motivi.join(' ')).toMatch(/non è nel catalogo/);
    expect(rapporto[5]!.motivi.join(' ')).toMatch(/nel futuro/);

    const rows = await t.db
      .select()
      .from(ppipRecord)
      .where(eq(ppipRecord.patientId, patientId))
      .orderBy(ppipRecord.performedOn);
    expect(
      rows.map((r) => [
        r.performedOn,
        r.code,
        r.quantity,
        r.place,
        r.reportedElsewhere,
        r.sourceProgram,
      ]),
    ).toEqual([
      ['2026-10-05', 'A3', 2, 'home', true, 'Programma di prova'],
      ['2026-10-06', 'A1', 1, 'studio', false, 'Programma di prova'],
      ['2026-11-03', 'A1', 1, 'studio', false, 'Programma di prova'],
      ['2026-11-07', 'B1', 1, 'studio', true, 'Programma di prova'],
    ]);
    expect(rows.every((r) => r.importBatchId === id && r.archiveId === s.archives.titolare)).toBe(
      true,
    );
    // Voce e compenso dal catalogo in vigore il giorno, come a mano.
    expect(rows[0]!.description).toBe('Successive medicazioni');
    expect(rows[0]!.unitCompensation).toBe('6.16');

    // Nelle distinte di qui solo quelle dei mesi non ancora inviati, segnate come importate.
    expect((await distinta('2026-10')).map((r) => [r.data, r.codice, r.importata])).toEqual([
      ['2026-10-06', 'A1', true],
    ]);
    expect((await distinta('2026-11')).map((r) => [r.data, r.codice, r.importata])).toEqual([
      ['2026-11-03', 'A1', true],
    ]);

    // In cartella ci sono tutte, con l'origine; quelle già rendicontate non si annullano.
    const list = await voci();
    expect(list.map((v) => [v.data, v.importata, v.programma, v.rendicontataAltrove])).toEqual([
      ['2026-11-07', true, 'Programma di prova', true],
      ['2026-11-03', true, 'Programma di prova', false],
      ['2026-10-06', true, 'Programma di prova', false],
      ['2026-10-05', true, 'Programma di prova', true],
    ]);
    const history = list.find((v) => v.data === '2026-10-05')!;
    const refused = await inject('POST', `/api/pazienti/${patientId}/ppip/${history.id}/annulla`, {
      motivo: 'Prova',
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json<{ errore: string }>().errore).toMatch(
      /rendicontata .* con un altro programma/,
    );
  });

  it('il database tiene fermi l’origine e «già rendicontata», e non la manda con la distinta', async () => {
    const [row] = await t.db
      .select()
      .from(ppipRecord)
      .where(and(eq(ppipRecord.patientId, patientId), eq(ppipRecord.performedOn, '2026-10-05')));
    await rejectsWith(
      t.db.execute(sql`update ppip_record set reported_elsewhere = false where id = ${row!.id}`),
      /non si modificano/,
    );
    await rejectsWith(
      t.db.execute(sql`update ppip_record set import_batch_id = null where id = ${row!.id}`),
      /non si modificano/,
    );
    await rejectsWith(
      t.db.execute(sql`update ppip_record set sending_since = now() where id = ${row!.id}`),
      /non parte con la distinta/,
    );
    // Scritta a mano, non può essere «già rendicontata con un altro programma».
    await rejectsWith(
      t.db.execute(sql`
        insert into ppip_record (patient_id, archive_id, performed_on, code, section, description,
          authorization_required, dataset_id, place, created_by, reported_elsewhere)
        select patient_id, archive_id, performed_on, code, section, description,
          authorization_required, dataset_id, place, created_by, true
        from ppip_record where id = ${row!.id}`),
      /ppip_record_reported_elsewhere_imported/,
    );
  });

  it('una prestazione già registrata a mano non si duplica; l’importazione si annulla', async () => {
    const manual = await inject('POST', `/api/pazienti/${patientId}/ppip`, {
      data: '2026-11-10',
      codice: 'A4',
      luogo: 'studio',
    });
    expect(manual.statusCode, manual.body).toBe(201);
    const { id, rapporto } = await importRows('seconda.csv', [
      ['10/11/2026', 'A4', '1', 'studio', '', '', 'Q1'],
      ['12/11/2026', 'A2', '1', 'studio', '', '', 'Q2'],
    ]);
    expect(rapporto.map((r) => r.esito)).toEqual(['gia_presente', 'scritta']);
    expect((await distinta('2026-11')).map((r) => [r.data, r.codice])).toEqual([
      ['2026-11-03', 'A1'],
      ['2026-11-10', 'A4'],
      ['2026-11-12', 'A2'],
    ]);

    const undo = await inject('POST', `/api/importazioni/${id}/annulla`, {
      motivo: 'Importazione di prova',
    });
    expect(undo.statusCode, undo.body).toBe(200);
    expect(undo.json()).toMatchObject({ prestazioni: 1 });
    expect((await distinta('2026-11')).map((r) => [r.data, r.codice])).toEqual([
      ['2026-11-03', 'A1'],
      ['2026-11-10', 'A4'],
    ]);
  });

  it('partita la distinta, l’importazione non si annulla più', async () => {
    const { id, rapporto } = await importRows('terza.csv', [
      ['08/10/2026', 'A2', '1', 'studio', '', 'no', 'R1'],
    ]);
    expect(rapporto.map((r) => r.esito)).toEqual(['scritta']);
    const october = (await distinta('2026-10')).filter((r) => !r.inviata).map((r) => r.id);
    const delivered = await inject('POST', `/api/archivi/${s.archives.titolare}/ppip/consegna`, {
      mese: '2026-10',
      righe: october,
      riferimento: 'Caricata sul portale dell’ASL',
    });
    expect(delivered.statusCode, delivered.body).toBe(200);
    const sent = await t.db
      .select({ id: ppipRecord.id })
      .from(ppipRecord)
      .where(and(eq(ppipRecord.importBatchId, id), isNotNull(ppipRecord.reportId)));
    expect(sent).toHaveLength(1);
    const undo = await inject('POST', `/api/importazioni/${id}/annulla`, {
      motivo: 'Importazione di prova',
    });
    expect(undo.statusCode).toBe(409);
    expect(undo.json<{ errore: string }>().errore).toMatch(/partita con la distinta/);
    // La prima, che ha creato il paziente, non si annulla per quello.
    const first = await inject('POST', `/api/importazioni/${firstBatch}/annulla`, {
      motivo: 'Importazione di prova',
    });
    expect(first.json<{ errore: string }>().errore).toMatch(/pazienti creati/);
  });

  it('la nostra esportazione le riporta: partite o rendicontate altrove arrivano come già inviate', async () => {
    const res = await inject('GET', '/api/esportazione');
    expect(res.statusCode).toBe(200);
    const { tables, mapping } = exportTables(JSON.parse(res.body) as Record<string, unknown>);
    expect(mapping.parti.find((p) => p.tabella === 'Prestazioni aggiuntive')?.destinazione).toBe(
      'prestazioni_aggiuntive',
    );
    const table = tables.find((x) => x.name === 'Prestazioni aggiuntive')!;
    const header = table.records[0]!.cells;
    const fields = importDestination('prestazioni_aggiuntive')!.fields;
    const at = (key: string) => header.indexOf(fields.find((f) => f.key === key)!.label);
    const rows = table.records
      .slice(1)
      .map((r) => r.cells)
      .filter((c) => c[at('codiceFiscale')] === MARTA)
      .map((c) => [
        c[at('data')],
        c[at('codice')],
        c[at('quantita')],
        c[at('luogo')],
        c[at('giaInviata')],
      ])
      .sort();
    // Le annullate non ci sono; le due di ottobre partite con la distinta, e quelle rendicontate
    // con l'altro programma, sono già inviate; restano da inviare le due di novembre.
    expect(rows).toEqual([
      ['2026-10-05', 'A3', '2', 'domicilio', '1'],
      ['2026-10-06', 'A1', '1', 'studio', '1'],
      ['2026-10-08', 'A2', '1', 'studio', '1'],
      ['2026-11-03', 'A1', '1', 'studio', '0'],
      ['2026-11-07', 'B1', '1', 'studio', '1'],
      ['2026-11-10', 'A4', '1', 'studio', '0'],
    ]);
  });
});
