import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMappings, readSyncState, sha256 } from '@mmg/reference';
import { eq, getTableName, sql } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  exemption,
  REFERENCE_TABLES,
  refDrug,
  refDrugShortage,
  refDrugTransparency,
  referenceDataset,
} from '../src/db/schema';
import { studioDate } from '../src/prescriptions/rules-check';
import {
  EXAMPLES_DIR,
  EXAMPLE_TRANSCRIPTIONS,
  runSyncOnExample,
  serveExampleSite,
  type ExampleSite,
} from '../src/reference/example-site';
import { importReferenceData, type ImportLine } from '../src/reference/importer';
import { issuesOf, outcomeOf } from '../src/reference/update';
import {
  compareEquivalents,
  drugRank,
  ReferenceData,
  safeAifaUrl,
  shortageAt,
  aifaDocumentLink,
} from '../src/reference/lookup';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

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

const byFile = (report: ImportLine[]) => Object.fromEntries(report.map((r) => [r.file, r]));

describe('scheda di un registro AIFA (D206): solo https su aifa.gov.it', () => {
  it('l’indirizzo dell’elenco resta com’è se è sicuro; altrimenti nessun collegamento', () => {
    const ok = 'https://www.aifa.gov.it/documents/20142/2152764/Scheda_ENTRESTO_HF_07.12.2023.zip';
    expect(safeAifaUrl(ok)).toBe(ok);
    // Un a capo davanti, come in una riga vera dell'elenco del 19/11/2026.
    expect(safeAifaUrl(`\n${ok} `)).toBe(ok);
    expect(safeAifaUrl('https://aifa.gov.it/x.zip')).toBe('https://aifa.gov.it/x.zip');
    for (const bad of [
      'http://www.aifa.gov.it/sites/default/files/Lixiana_TVP_EP_2018.zip',
      'http://www.agenziafarmaco.gov.it/sites/default/files/PRADAXA_TVP_EP_20150420.zip',
      'https://www.aifa.gov.it.esempio.com/x.zip',
      'https://esempioaifa.gov.it/x.zip',
      'javascript:alert(1)',
      'scheda',
      '',
      null,
    ]) {
      expect(safeAifaUrl(bad), String(bad)).toBeNull();
    }
  });
});

describe('banche dati pubbliche: dall’output di sync al database', () => {
  let t: TestDatabase;
  let site: ExampleSite;
  let work: string;
  let syncDir: string;
  // Il sito d'esempio ha le intestazioni vere AIFA: valgono le mappature del repository.
  const repo = loadMappings();
  const today = studioDate(new Date());
  const imp = (extra: Partial<Parameters<typeof importReferenceData>[0]> = {}) =>
    importReferenceData({
      db: t.db,
      syncDir,
      mappings: repo,
      transcriptionsDir: EXAMPLE_TRANSCRIPTIONS,
      importedBy: 'prova',
      ...extra,
    });

  beforeAll(async () => {
    t = await createTestDatabase();
    site = await serveExampleSite();
    work = mkdtempSync(join(tmpdir(), 'mmg-bd-'));
    syncDir = join(work, 'dati-pubblici');
    const run = await runSyncOnExample(site, syncDir);
    expect(run.code, run.output).toBe(0);
  }, 60_000);
  afterAll(async () => {
    await site?.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it('sync, lanciato davvero sul sito d’esempio, registra i file nello stato che si importa', () => {
    // Le fonti nazionali; quelle dei pacchetti regionali si provano nei pacchetti.
    const national = new Set(
      (
        JSON.parse(readFileSync(join(EXAMPLES_DIR, 'fonti-prova.json'), 'utf-8')) as {
          fonti: { id: string }[];
        }
      ).fonti.map((f) => f.id),
    );
    const keys = readSyncState(syncDir)
      .filter((e) => national.has(e.fonte))
      .map((e) => `${e.fonte}/${e.chiave}`);
    expect(keys.sort()).toEqual([
      'aifa_liste/3258518_Elenco_Registri_PT_attivi.csv',
      'aifa_liste/3815901_Classe-A_per_principio-attivo.csv',
      'aifa_liste/3815901_Classe-H_per_principio-attivo.csv',
      'aifa_liste/825643_Lista_farmaci_equivalenti.csv',
      'aifa_liste/847339_elenco_medicinali_carenti.csv',
      'aifa_liste/confezioni_fornitura.csv',
      // INAIL (D318): chiavi fisse, perché il file sta nella cartella del mese; le variazioni che la
      // pagina elenca il filtro le lascia.
      'inail_comuni/Comuni-ASL-Sedi_Inail-CAP.xlsx',
      'inail_nazioni/Nazioni-Cittadinanze.xlsx',
      'istat_comuni/Elenco-comuni-italiani.xlsx',
      // ICD-10-IM (D311): i due file interi; la patch che la pagina elenca il filtro la lascia.
      'salute_nsis_class/ElencoSist_ICD10IM_v.Esempio.xlsx',
      'salute_nsis_class/TabellaTranscod_ICD9CM-ICD10IM_v.Esempio.xlsx',
    ]);
  });

  it('con le mappature del repository entrano ISTAT e AIFA; i PDF chiedono una trascrizione', async () => {
    const r = byFile(await imp({ transcriptionsDir: undefined }));
    expect(r['istat_comuni/Elenco-comuni-italiani.xlsx']).toMatchObject({
      outcome: 'importato',
      rows: 2,
    });
    expect(r['aifa_liste/confezioni_fornitura.csv']).toMatchObject({
      outcome: 'importato',
      rows: 13,
    });
    expect(r['aifa_liste/3815901_Classe-A_per_principio-attivo.csv']).toMatchObject({
      outcome: 'importato',
      rows: 9,
    });
    // Classe H: «-» e il prezzo dell'ossigeno a metro cubo non sono prezzi; il rapporto lo dice.
    const h = r['aifa_liste/3815901_Classe-H_per_principio-attivo.csv']!;
    expect(h).toMatchObject({ outcome: 'importato', rows: 3 });
    expect(h.notes.join('\n')).toMatch(
      /price: 2 celle senza valore secondo la mappatura aifa-classe-h/,
    );
    // I PDF delle fonti (quelle d'esempio dei pacchetti regionali ne hanno) chiedono una trascrizione.
    const pdfs = Object.entries(r).filter(([f]) => f.endsWith('.pdf'));
    expect(pdfs.length).toBeGreaterThan(0);
    for (const [f, line] of pdfs) expect(line.outcome, f).toBe('serve_trascrizione');
    // Lista di trasparenza (D202): l'AIC senza gli zeri davanti, rimessi dalla mappatura.
    const tr = r['aifa_liste/825643_Lista_farmaci_equivalenti.csv']!;
    expect(tr).toMatchObject({ outcome: 'importato', rows: 8 });
    expect(tr.notes.join('\n')).toMatch(
      /aic: 8 valori con gli zeri davanti secondo la mappatura aifa-trasparenza/,
    );
    // Farmaci carenti: l'intestazione alla terza riga, un testo che va a capo nelle virgolette.
    expect(r['aifa_liste/847339_elenco_medicinali_carenti.csv']).toMatchObject({
      outcome: 'importato',
      rows: 1,
    });
    // Registri AIFA (D206): le righe in fondo senza farmaco si saltano, e il rapporto lo dice.
    const reg = r['aifa_liste/3258518_Elenco_Registri_PT_attivi.csv']!;
    expect(reg).toMatchObject({ outcome: 'importato', rows: 4 });
    expect(reg.notes).toContain(
      '2 righe saltate perché senza name secondo la mappatura aifa-registri',
    );
    // ICD-10-IM (D311): la versione vale dal primo giorno di validità delle righe.
    expect(r['salute_nsis_class/ElencoSist_ICD10IM_v.Esempio.xlsx']).toMatchObject({
      outcome: 'importato',
      rows: 20,
    });
    expect(r['salute_nsis_class/ElencoSist_ICD10IM_v.Esempio.xlsx']!.notes).toContain(
      'vale dal 2026-01-01, il primo giorno di validità delle sue righe secondo la mappatura salute-icd10im-elenco',
    );
    expect(r['salute_nsis_class/TabellaTranscod_ICD9CM-ICD10IM_v.Esempio.xlsx']).toMatchObject({
      outcome: 'importato',
      rows: 9,
    });
    // Tabelle INAIL (D318): un file con tre fogli dà tre righe del rapporto, una per foglio; le
    // date di Excel della Sardegna diventano giornate e il rapporto lo dice.
    const inail = 'inail_comuni/Comuni-ASL-Sedi_Inail-CAP.xlsx';
    expect(r[inail]).toBeUndefined();
    const comuni = r[`${inail} (COMUNI)`]!;
    expect(comuni).toMatchObject({ outcome: 'importato', rows: 9 });
    expect(comuni.notes).toEqual(
      expect.arrayContaining([
        'validFrom: 2 date di Excel lette come giornate secondo la mappatura inail-comuni',
        'validTo: 1 data di Excel letta come giornata secondo la mappatura inail-comuni',
      ]),
    );
    expect(r[`${inail} (ISTAT_ASL)`]).toMatchObject({ outcome: 'importato', rows: 8 });
    expect(r[`${inail} (SEDI_INAIL_CAP)`]).toMatchObject({ outcome: 'importato', rows: 9 });
    expect(r['inail_nazioni/Nazioni-Cittadinanze.xlsx']).toMatchObject({
      outcome: 'importato',
      rows: 7,
    });
    // Tre versioni dallo stesso file, una per serie, con la stessa impronta.
    const versions = await t.db
      .select({ series: referenceDataset.series, sha256: referenceDataset.sha256 })
      .from(referenceDataset)
      .where(eq(referenceDataset.source, 'inail_comuni'));
    expect(versions.map((v) => v.series).sort()).toEqual([
      'inail-asl',
      'inail-cap',
      'inail-comuni',
    ]);
    expect(new Set(versions.map((v) => v.sha256)).size).toBe(1);
  });

  it('una mappatura da completare ferma il file e il rapporto mostra le intestazioni vere', async () => {
    const pending = {
      ...repo,
      mappings: repo.mappings.map((m) =>
        m.id === 'aifa-anagrafica'
          ? { ...m, colonne: Object.fromEntries(Object.keys(m.colonne).map((k) => [k, null])) }
          : m,
      ),
    };
    const r = byFile(await imp({ mappings: pending, transcriptionsDir: undefined }));
    const aifa = r['aifa_liste/confezioni_fornitura.csv']!;
    expect(aifa.outcome).toBe('mappatura_da_completare');
    expect(aifa.notes.join('\n')).toMatch(
      /intestazione del file: CODICE_AIC \| COD_FARMACO \| COD_CONFEZIONE \| DENOMINAZIONE/,
    );
  });

  it('con le trascrizioni entrano anche i PDF trascritti; ISTAT e AIFA non si importano due volte', async () => {
    const r = byFile(await imp());
    expect(r['istat_comuni/Elenco-comuni-italiani.xlsx']!.outcome).toBe('gia_importato');
    expect(r['aifa_liste/confezioni_fornitura.csv']!.outcome).toBe('gia_importato');
    expect(r['aifa_liste/3815901_Classe-A_per_principio-attivo.csv']!.outcome).toBe(
      'gia_importato',
    );
    // Un PDF trascritto non chiede più la trascrizione: i dettagli nei pacchetti regionali.
    expect(Object.values(r).filter((l) => l.outcome === 'serve_trascrizione')).toEqual([]);
    expect(r['esenzioni/catalogo-esenzioni.json']!.notes.join()).toMatch(
      /origine non verificabile/,
    );
  });

  it('diagnosi ICD-9-CM (D186): il catalogo, le aggiunte COVID-19 del DM 28/10/2020 e l’indice alfabetico', async () => {
    const r = byFile(await imp());
    // Già importati dal giro di prima (stessa impronta): le note dicono quando.
    expect(r['icd9cm/diagnosi-prova.json']!.outcome).toBe('gia_importato');
    expect(r['icd9cm/covid19-prova.json']!.outcome).toBe('gia_importato');
    // L'indice alfabetico (D455) è una banca dati a sé, con le sue righe.
    expect(r['icd9cm/indice-prova.json']!.outcome).toBe('gia_importato');
    // Le sigle (D459) sono un'altra banca dati, con la voce dell'indice di ogni sigla.
    expect(r['icd9cm/sigle-prova.json']!.outcome).toBe('gia_importato');
    const abbreviations = await t.db
      .select()
      .from(referenceDataset)
      .where(eq(referenceDataset.kind, 'diagnosi_sigle'));
    expect(abbreviations.map((v) => [v.series, v.validFrom, v.rows, v.checkedBy])).toEqual([
      ['icd9cm-sigle-diagnosi', '2009-01-01', 1, 'Seconda persona di prova'],
    ]);
    const alphabetic = await t.db
      .select()
      .from(referenceDataset)
      .where(eq(referenceDataset.kind, 'diagnosi_indice'));
    expect(alphabetic.map((v) => [v.series, v.validFrom, v.rows, v.checkedBy])).toEqual([
      ['icd9cm-indice-alfabetico', '2009-01-01', 589, 'Seconda persona di prova'],
    ]);
    const versions = await t.db
      .select()
      .from(referenceDataset)
      .where(eq(referenceDataset.kind, 'diagnosi'));
    expect(
      versions
        .map((v) => [v.series, v.validFrom, v.rows, v.checkedBy])
        .sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
    ).toEqual([
      ['icd9cm-diagnosi', '2009-01-01', 73, 'Seconda persona di prova'],
      ['icd9cm-diagnosi', '2021-02-02', 82, 'Seconda persona di prova'],
    ]);
    // A5: la versione dipende dalla data; prima del 2/2/2021 la COVID-19 non c'è.
    const ref = new ReferenceData(t.db, repo);
    const covid = async (d: string) =>
      (await ref.searchDiagnoses('covid', d)).hits.map((h) => h.code);
    expect(await covid('2021-02-01')).toEqual([]);
    expect(await covid('2021-02-02')).toEqual([
      '043',
      '043.1',
      '043.11',
      '043.12',
      '480.4',
      '480.41',
      '480.42',
    ]);
    expect((await ref.diagnosis('V07.0', '2021-02-02'))!.category).toBe(true);
    expect((await ref.diagnosis('V07.0', '2021-02-01'))!.category).toBe(false);
    // Prima del catalogo nessuna versione: «non noto», non «codice sconosciuto».
    expect(await ref.diagnosis('401.9', '2008-12-31')).toBeUndefined();
    expect(await ref.diagnosis('999.99', '2026-11-19')).toBeNull();
  });

  it('ICD-10-IM (D311): la versione vale dal primo giorno delle righe; alla data, le righe del periodo', async () => {
    const versions = await t.db
      .select()
      .from(referenceDataset)
      .where(eq(referenceDataset.kind, 'diagnosi_icd10im'));
    expect(versions.map((v) => [v.series, v.validFrom, v.validFromBasis, v.rows])).toEqual([
      ['salute-icd10im-elenco', '2026-01-01', 'periodo', 20],
    ]);
    const ref = new ReferenceData(t.db, repo);
    const codes = async (q: string, d: string) =>
      (await ref.searchIcd10im(q, d)).hits.map((h) => h.code);
    expect(await codes('tipo 2 diabete', '2026-06-01')).toEqual(['E11', 'E11.3', 'E11.9']);
    // Prima della versione: «non noto», non «codice sconosciuto».
    expect(await codes('diabete', '2025-12-31')).toEqual([]);
    expect(await ref.icd10im('E11.9', '2025-12-31')).toBeUndefined();
    expect((await ref.icd10im('e119', '2026-06-01'))!.path.map((p) => p.code)).toEqual([
      'IV',
      'E10-E14',
      'E11',
    ]);
    // Dopo l'ultimo giorno delle righe la versione è in uso ma il codice non vale più.
    expect(await ref.icd10im('E11.9', '2031-01-01')).toBeNull();
    // La transcodifica: più codici ICD-9-CM, fra cui sceglie il medico.
    expect(await ref.icd9For('I10', '2026-06-01')).toEqual([
      { code: '401.1', title: 'Ipertensione essenziale benigna' },
      { code: '401.9', title: 'Ipertensione essenziale non specificata' },
    ]);
    expect(await ref.icd9For('I10', '2025-12-31')).toBeUndefined();

    // Lo stesso codice con due righe, una dopo l'altra: a ogni data vale la sua (un'altra serie, nel
    // 2027, per non toccare le prove che seguono).
    const [ds] = await t.db
      .insert(referenceDataset)
      .values({
        kind: 'diagnosi_icd10im',
        series: 'prova-periodi',
        title: 'Righe di prova con due periodi',
        mappingVersion: repo.version,
        origin: 'sync',
        sha256: 'prova-periodi',
        bytes: 1,
        validFrom: '2027-01-01',
        validFromBasis: 'periodo',
        rows: 3,
        importedBy: 'prova',
      })
      .returning({ id: referenceDataset.id });
    const row = (code: string, description: string, from: string, to: string, terminal = true) => ({
      datasetId: ds!.id,
      identifier: `${code}-${from}`,
      code,
      description,
      level: code.includes('.') ? 'cat 4' : 'cat 3',
      parentCode: code.includes('.') ? 'K21' : null,
      terminal,
      dagger: 'no',
      asterisk: false,
      validityFrom: from,
      validityTo: to,
    });
    await t.db
      .insert(REFERENCE_TABLES.diagnosi_icd10im)
      .values([
        row('K21', 'Categoria di prova', '2027-01-01', '2027-12-31', false),
        row('K21.0', 'Titolo di prima', '2027-01-01', '2027-06-30'),
        row('K21.0', 'Titolo di dopo', '2027-07-01', '2027-12-31'),
      ]);
    expect((await ref.icd10im('K21.0', '2027-03-01'))!.description).toBe('Titolo di prima');
    expect((await ref.icd10im('K21.0', '2027-08-01'))!.description).toBe('Titolo di dopo');
    expect((await ref.icd10im('K21.0', '2027-06-30'))!.description).toBe('Titolo di prima');
    expect(await ref.icd10im('K21.0', '2028-01-01')).toBeNull();
    expect(await ref.icd10im('K21.0', '2026-12-31')).toBeNull();
    // Le due serie insieme nel 2027: quella d'esempio vale ancora (righe fino al 2030).
    expect(await codes('K21', '2027-08-01')).toEqual(['K21', 'K21.0']);
    expect((await ref.icd10im('I10', '2027-08-01'))!.description).toBe(
      'Ipertensione arteriosa essenziale',
    );
  });

  it('un secondo giro non cambia nulla', async () => {
    const before = await t.db.select().from(referenceDataset);
    const r = await imp();
    expect(r.every((x) => x.outcome === 'gia_importato')).toBe(true);
    expect((await t.db.select().from(referenceDataset)).length).toBe(before.length);
  });

  it('A5: il catalogo in vigore dipende dalla data della ricetta', async () => {
    const ref = new ReferenceData(t.db, repo);
    const at = async (d: string) =>
      (await ref.searchServices('visita', d)).map((s) => s.description);
    expect(await at('2024-12-29')).toEqual([]);
    expect(await at('2026-10-29')).toEqual(['Visita di prova (catalogo precedente)']);
    expect(await at('2026-10-30')).toEqual(['Visita di prova']);
    expect((await ref.searchServices('PROVA.0', today))[0]).toMatchObject({
      regionalCode: 'PROVA.02',
      branch: 'Laboratorio di prova',
    });
  });

  it('D153: parole in qualunque ordine, codice senza punti, materiale per esteso', async () => {
    const ref = new ReferenceData(t.db, repo);
    const codes = async (q: string) =>
      (await ref.searchServices(q, today)).map((s) => s.regionalCode);
    expect(await codes('prova esame')).toEqual(['PROVA.02']);
    expect(await codes('esame di prova')).toEqual(['PROVA.02']);
    expect(await codes('897')).toEqual(['89.7']);
    // Nessuna sigla di materiale nel catalogo d'esempio: niente per esteso.
    expect((await ref.searchServices('visita', today))[0]).toMatchObject({ material: null });
  });

  it('i fatti per le regole hanno una fonte; l’assenza da un elenco non diventa un «no»', async () => {
    const ref = new ReferenceData(t.db, repo);
    const d = await ref.drugs(
      ['038092019', '025202096', '034330047', '043783075', '012745093', '999999999'],
      today,
    );
    expect(d.get('038092019')).toMatchObject({
      name: 'AMLODIPINA DOC GENERICI',
      pack: '5 MG COMPRESSE- 28 COMPRESSE IN BLISTER AL/PVC/PVDC',
      activeIngredient: 'AMLODIPINA BESILATO',
      atc: 'C08CA01',
      // La ditta del generico, dall'anagrafica AIFA (D151).
      holder: 'DOC GENERICI SRL',
      drugClass: 'A',
      price: '3.74',
      equivalenceGroup: 'DOB',
      dpc: false,
      // Le unità per confezione dalla descrizione AIFA (D252): «- 28 COMPRESSE».
      facts: {
        reimbursableSsn: true,
        listedClass: 'A',
        unitsPerPack: 28,
        packUnit: 'compressa',
      },
    });
    // Classe H: non dice da sola che cosa può prescrivere il medico di famiglia.
    expect(d.get('025202096')).toMatchObject({ drugClass: 'H', price: '9.92' });
    // Dall'anagrafica AIFA anche ATC, forma, regime di fornitura e contenitori (D401).
    expect(d.get('025202096')!.facts).toEqual({
      listedClass: 'H',
      atc: 'J01DD04',
      form: 'Polvere e solvente per soluzione iniettabile',
      supplyRegime:
        'Medicinali soggetti a prescrizione medica limitativa, da rinnovare volta per volta, vendibili al pubblico su prescrizione di centri ospedalieri o di specialisti',
      containersPerPack: 1,
    });
    // «-» al posto del prezzo: nessun prezzo, non zero.
    expect(d.get('034330047')).toMatchObject({ drugClass: 'H', price: null });
    // In DPC (elenco della Regione) con nota AIFA e piano terapeutico obbligatorio.
    expect(d.get('043783075')).toMatchObject({
      activeIngredient: 'DULAGLUTIDE',
      dpc: true,
      planRequired: true,
      aifaNote: '100',
      facts: { reimbursableSsn: true, requiresPlan: true, aifaNote: '100' },
    });
    // «4 PENNE»: le penne non sono un'unità della posologia, il dato resta non noto (D252).
    expect(d.get('043783075')!.facts.unitsPerPack).toBeUndefined();
    expect(d.get('043783075')!.facts.containersPerPack).toBe(4);
    // Fuori dalle liste di classe A e H: si sa solo questo, non «non a carico del SSN» (D59, D261).
    expect(d.get('012745093')).toMatchObject({ drugClass: null });
    expect(d.get('012745093')!.facts).toMatchObject({ listedClass: null });
    expect(d.get('012745093')!.facts.reimbursableSsn).toBeUndefined();
    expect(d.has('999999999')).toBe(false);
  });

  it('lista di trasparenza e farmaci carenti (D202): prezzo di riferimento, differenza, carenza', async () => {
    const ref = new ReferenceData(t.db, repo);
    const d = await ref.drugs(['027428010', '038548032', '038092019'], today);
    // Il medicinale di marca: 5,53 € al pubblico, 3,74 € di riferimento, 1,79 € di differenza.
    expect(d.get('027428010')).toMatchObject({
      price: '5.53',
      referencePrice: '3.74',
      priceDifference: '1.79',
      transparencyRemark: null,
      shortage: null,
    });
    expect(d.get('027428010')!.facts.shortage).toBeUndefined();
    // AMLODIPINA TEVA ITALIA, nell'elenco dei carenti del 17/11/2026, con le parole dell'elenco.
    const teva = d.get('038548032')!;
    expect(teva.shortage).toEqual({
      since: '2026-11-02',
      expectedEnd: null,
      equivalentAvailable: true,
      reason: 'Cessata commercializzazione definitiva',
      aifaAdvice:
        'Per trattamento alternativo si consiglia di rivolgersi allo specialista o al M.M.G',
      aifaNote: expect.stringMatching(
        /^cessata commercializzazione definitiva relativa sia al canale retail che al canale ospedaliero:\n- canale retail/,
      ),
      text: 'nell’elenco AIFA dei farmaci carenti dal 02/11/2026 (Cessata commercializzazione definitiva); equivalente secondo l’elenco: sì',
    });
    expect(teva.facts.shortage).toEqual({
      since: '2026-11-02',
      expectedEnd: null,
      equivalentAvailable: true,
      reason: 'Cessata commercializzazione definitiva',
    });
    expect(d.get('038092019')!.shortage).toBeNull();
  });

  it('la carenza che vale alla data: la più recente cominciata, se no la prima prevista', () => {
    const rows = [
      { id: 1, startOn: '2026-12-21' },
      { id: 2, startOn: '2026-10-01' },
      { id: 3, startOn: '2026-12-18' },
      { id: 4, startOn: '2026-11-02' },
    ];
    expect(shortageAt(rows, '2026-11-19')!.id).toBe(4);
    expect(shortageAt(rows, '2026-12-19')!.id).toBe(3);
    expect(shortageAt(rows.slice(0, 1).concat(rows[2]!), '2026-11-19')!.id).toBe(3);
    expect(shortageAt([], '2026-11-19')).toBeNull();
  });

  it('ricerca per nome, principio attivo, AIC e ATC; equivalenti dal gruppo', async () => {
    const ref = new ReferenceData(t.db, repo);
    const aics = async (q: string) => (await ref.searchDrugs(q, today)).map((x) => x.aic);
    // Per nome: prima i generici, poi il medicinale di marca.
    expect(await aics('amlodipina')).toEqual(['038092019', '037479060', '038548032', '027428010']);
    expect(await aics('norvasc')).toEqual(['027428010']);
    expect(await aics('C10AA05')).toEqual(['048247023', '033007042']);
    expect(await aics('dulaglutide')).toEqual(['043783075']);
    // Solo nelle liste di classe (nessuna riga in anagrafica): si trova lo stesso.
    expect(await aics('ossigeno')).toEqual(['038901524']);
    expect(await aics('02742')).toEqual(['027428010']);
    expect(await aics('100%')).toEqual([]);
    const eq = await ref.equivalents('038092019', today);
    expect(eq.map((x) => [x.aic, x.price, x.holder, x.priceDifference])).toEqual([
      ['037479060', '3.74', 'EG S.P.A.', '0.00'],
      ['038548032', '3.74', 'TEVA ITALIA S.R.L.', '0.00'],
      ['027428010', '5.53', 'VIATRIS PHARMA S.R.L.', '1.79'],
    ]);
  });

  it('ordine della ricerca (audit, D259): il solo principio attivo prima delle associazioni', () => {
    const rows = [
      { aic: '1', name: 'ASSOCIAZIONE A', activeIngredient: 'SITAGLIPTIN/METFORMINA' },
      { aic: '2', name: 'MARCHIO B', activeIngredient: 'METFORMINA CLORIDRATO' },
      { aic: '3', name: 'METFORMINA GENERICO', activeIngredient: 'METFORMINA CLORIDRATO' },
      { aic: '4', name: 'METFORMINA E ALTRO', activeIngredient: 'METFORMINA, ALTRO' },
      { aic: '5', name: 'CON METFORMINA', activeIngredient: 'PRINCIPIO DIVERSO' },
    ];
    const order = [...rows]
      .sort(
        (a, b) =>
          drugRank(a, 'metformina') - drugRank(b, 'metformina') || a.aic.localeCompare(b.aic),
      )
      .map((r) => r.aic);
    // Prima il solo principio attivo (generico e marchio), poi i nomi che cominciano così, poi il
    // resto: l'associazione più lontana di tutte.
    expect(order).toEqual(['2', '3', '4', '5', '1']);
    expect(drugRank({ aic: '038038016', name: 'X', activeIngredient: null }, '0380')).toBe(0);
    expect(drugRank({ aic: '1', atc: 'C10AA05', name: 'X', activeIngredient: null }, 'c10')).toBe(
      0,
    );
  });

  it('equivalenti: prima il prezzo, poi il nome, poi l’AIC, qualunque sia l’ordine di partenza', () => {
    const list = [
      { aic: '000000003', name: 'B', price: '3.74' },
      { aic: '000000002', name: 'A', price: '3.74' },
      { aic: '000000004', name: 'A', price: '10.51' },
      { aic: '000000001', name: 'A', price: '3.74' },
      { aic: '000000005', name: 'C', price: null },
    ];
    const order = (l: typeof list) => [...l].sort(compareEquivalents).map((x) => x.aic);
    const expected = ['000000005', '000000001', '000000002', '000000003', '000000004'];
    expect(order(list)).toEqual(expected);
    expect(order([...list].reverse())).toEqual(expected);
  });

  it('esenzioni e comuni', async () => {
    const ref = new ReferenceData(t.db, repo);
    const ex = await ref.exemptionLookups(today);
    expect(ex.exemptionExists('DEMO')).toBe(true);
    // Inesistente solo nelle famiglie che il catalogo contiene (D190).
    expect(ex.exemptionExists('T99')).toBe(false);
    expect(ex.exemptionExists('ZZZ')).toBeUndefined();
    // Le esenzioni del DPCM LEA dei dati d'esempio (D338): 013 e 0A31 con le loro voci, copiate
    // dalle trascrizioni dell'allegato 8. Le malattie croniche ci sono: 048 è della stessa famiglia.
    expect(ex.exemptionExists('013.250')).toBe(true);
    expect(ex.exemptionExists('048')).toBe(false);
    const diabetes = ex.exemptionServices('013')!;
    expect(diabetes).toHaveLength(47);
    expect(diabetes.filter((e) => e.kind === 'visita_controllo')).toEqual([
      {
        kind: 'visita_controllo',
        serviceCode: null,
        description: expect.stringMatching(/^VISITA DI CONTROLLO necessaria al monitoraggio/),
        condition: null,
      },
    ]);
    expect(diabetes.find((e) => e.serviceCode === '90.41.8')!.condition).toMatch(/^Nel DMT1/);
    expect(
      ex
        .exemptionServices('0A31')!
        .map((e) => e.serviceCode ?? e.kind)
        .sort(),
    ).toEqual(['89.52', '90.16.3', '91.49.2', '95.02', 'visita_controllo']);
    // Le esenzioni inventate non hanno un elenco delle prestazioni.
    expect(ex.exemptionServices('T01')).toBeUndefined();
    expect(await ref.municipality('a074', today)).toMatchObject({
      name: 'Agliè',
      provinceAbbr: 'TO',
    });
    expect(await ref.municipality('X001', today)).toBeNull();
    // Prima del download i comuni non c'erano ancora.
    expect(await ref.municipality('A074', '2020-01-01')).toBeUndefined();
  });

  it('A6: ogni versione in uso ha la sua data; la vecchiaia si segnala con la soglia della fonte', async () => {
    const versions = await new ReferenceData(t.db, repo).versions(today);
    const comuni = versions.find((v) => v.kind === 'comuni')!;
    // L'ISTAT non dichiara una cadenza (D337): nessuna soglia. Senza soglia e senza aggiornamenti
    // registrati non si sa: nessun avviso, né falso né vero.
    expect(comuni).toMatchObject({
      validFrom: today,
      validFromBasis: 'scaricamento',
      staleAfterDays: null,
      stale: null,
      staleReasons: [],
    });
    expect(versions.find((v) => v.series === 'aifa-anagrafica')).toMatchObject({
      staleAfterDays: null,
      stale: null,
    });
    // Il meccanismo, con una soglia messa apposta.
    const thirty = {
      ...repo,
      mappings: repo.mappings.map((m) =>
        m.id === 'istat-comuni' ? { ...m, vecchiaDopoGiorni: 30 } : m,
      ),
    };
    const later = new Date(Date.parse(`${today}T12:00:00Z`) + 31 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const ref = new ReferenceData(t.db, thirty);
    expect((await ref.versions(today, ['comuni']))[0]!.stale).toBe(false);
    expect((await ref.versions(later, ['comuni']))[0]!.stale).toBe(true);
  });

  it('le versioni importate non si modificano, non si cancellano, non si svuotano', async () => {
    await rejectsWith(
      t.db.execute(sql`update reference_dataset set rows = 0`),
      /non si modificano/,
    );
    await rejectsWith(t.db.execute(sql`delete from ref_drug`), /non si modificano/);
    await rejectsWith(t.db.execute(sql`truncate ref_municipality cascade`), /non si svuotano/);
  });

  it('ogni tabella delle banche dati ha le due protezioni (anche quelle nuove, come i registri)', async () => {
    const tables = Object.values(REFERENCE_TABLES).map((x) => getTableName(x));
    expect(tables).toContain('ref_drug_registry');
    const { rows } = await t.pool.query<{ table: string; trigger: string }>(
      `select c.relname as table, g.tgname as trigger from pg_trigger g
       join pg_class c on c.oid = g.tgrelid where not g.tgisinternal`,
    );
    for (const table of tables) {
      const mine = rows.filter((r) => r.table === table).map((r) => r.trigger);
      expect(mine, table).toEqual(
        expect.arrayContaining([`${table}_immutable`, `${table}_no_truncate`]),
      );
    }
    await rejectsWith(t.db.execute(sql`delete from ref_drug_registry`), /non si modificano/);
    await rejectsWith(t.db.execute(sql`truncate ref_drug_registry`), /non si svuotano/);
  });

  it('un file in uso che non ha l’impronta registrata da sync non si importa', async () => {
    const copy = join(work, 'manomesso');
    cpSync(syncDir, copy, { recursive: true });
    const p = join(copy, 'correnti', 'aifa_liste', '3815901_Classe-H_per_principio-attivo.csv');
    writeFileSync(p, readFileSync(p, 'latin1').replace('9,92', '1,00'), 'latin1');
    const r = byFile(await imp({ syncDir: copy }));
    expect(r['aifa_liste/3815901_Classe-H_per_principio-attivo.csv']!.outcome).toBe(
      'impronta_diversa',
    );
  });

  describe('trascrizioni', () => {
    let dir: string;
    const sheet = (over: object = {}) => ({
      tipo: 'farmaci_dpc',
      serie: 'dpc-prova-righe',
      fonte: null,
      chiave: null,
      sha256_origine: null,
      atto: 'Atto di prova',
      in_vigore_dal: '2026-01-01',
      trascritto_da: 'Persona di prova',
      trascritto_il: '2026-11-18',
      controllato_da: 'Seconda persona di prova',
      ...over,
    });
    const write = (name: string, csv: string, s: object) => {
      writeFileSync(join(dir, `${name}.csv`), csv);
      writeFileSync(join(dir, `${name}.json`), JSON.stringify(s));
    };
    beforeAll(() => {
      dir = join(work, 'trascrizioni-prova');
      mkdirSync(dir);
    });

    it('righe non valide: il file non entra; con --accetta-scarti entrano le valide e lo scarto resta registrato', async () => {
      write(
        'righe',
        'principio_attivo;atc;nota_aifa;piano_terapeutico\nvalido;;;no\naltro;;;forse\n',
        sheet(),
      );
      const refused = byFile(await imp({ transcriptionsDir: dir }))['righe.json']!;
      expect(refused.outcome).toBe('righe_non_valide');
      expect(refused.notes.join('\n')).toMatch(/riga 3, planRequired: «forse» non è «sì» o «no»/);
      const accepted = byFile(await imp({ transcriptionsDir: dir, acceptDiscarded: true }))[
        'righe.json'
      ]!;
      expect(accepted).toMatchObject({ outcome: 'importato', rows: 1 });
      const [ds] = await t.db
        .select()
        .from(referenceDataset)
        .where(eq(referenceDataset.series, 'dpc-prova-righe'));
      expect(ds!.discardedRows).toBe(1);
      rmSync(join(dir, 'righe.csv'));
      rmSync(join(dir, 'righe.json'));
    });

    it('diagnosi: codice ripetuto o padre che manca, il file non entra; con --accetta-scarti solo le voci buone', async () => {
      const header = 'codice;descrizione;codice_padre;termini_inclusi;note;capitolo;sezione\n';
      write(
        'diagnosi-doppie',
        `${header}493;Asma;;;;;\n493.9;Asma, non specificata;493;;;;\n493.91;Asma, tipo non specificato, con stato asmatico;493.9;;;;\n493.91;Asma, tipo non specificato, con riacutizzazione;493.9;;;;\n942.40;Ustione del tronco, sede non specificata;942.4;;;;\n`,
        sheet({ tipo: 'diagnosi', serie: 'diagnosi-prova-doppie' }),
      );
      const refused = byFile(await imp({ transcriptionsDir: dir }))['diagnosi-doppie.json']!;
      expect(refused.outcome).toBe('righe_non_valide');
      expect(refused.notes).toEqual(
        expect.arrayContaining([
          'voce 493.91: codice ripetuto',
          "voce 942.40: il padre 942.4 non c'è",
        ]),
      );
      const accepted = byFile(await imp({ transcriptionsDir: dir, acceptDiscarded: true }))[
        'diagnosi-doppie.json'
      ]!;
      expect(accepted).toMatchObject({ outcome: 'importato', rows: 3 });
      const [ds] = await t.db
        .select()
        .from(referenceDataset)
        .where(eq(referenceDataset.series, 'diagnosi-prova-doppie'));
      expect(ds!.discardedRows).toBe(2);
      rmSync(join(dir, 'diagnosi-doppie.csv'));
      rmSync(join(dir, 'diagnosi-doppie.json'));
    });

    it('diagnosi: un atto che lascia un sottocodice senza padre non si applica', async () => {
      const header = 'codice;descrizione;codice_padre;termini_inclusi;note;capitolo;sezione\n';
      const serie = 'diagnosi-prova-atto';
      write(
        'diagnosi-base',
        `${header}480;Polmonite virale;;;;;\n480.9;Polmonite virale, non specificata;480;;;;\n`,
        sheet({ tipo: 'diagnosi', serie, in_vigore_dal: '2009-01-01' }),
      );
      write(
        'diagnosi-atto',
        `operazione;${header}aggiunge;480.41;Polmonite in COVID-19, virus identificato;480.4;;;;\n`,
        sheet({ tipo: 'diagnosi', serie, in_vigore_dal: '2021-02-02', solo_modifiche: true }),
      );
      const r = byFile(await imp({ transcriptionsDir: dir }));
      expect(r['diagnosi-base.json']).toMatchObject({ outcome: 'importato', rows: 2 });
      expect(r['diagnosi-atto.json']!.outcome).toBe('righe_non_valide');
      expect(r['diagnosi-atto.json']!.notes).toContain("voce 480.41: il padre 480.4 non c'è");
      for (const f of ['diagnosi-base', 'diagnosi-atto'])
        for (const ext of ['csv', 'json']) rmSync(join(dir, `${f}.${ext}`));
    });

    it('scheda incompleta, colonne sbagliate, PDF d’origine sconosciuto', async () => {
      write('senza-controllo', 'principio_attivo\nx\n', { ...sheet(), controllato_da: '' });
      write('colonne', 'principio;atc\nx;\n', sheet({ serie: 'dpc-prova-colonne' }));
      write(
        'origine',
        'principio_attivo\nx\n',
        sheet({ fonte: 'aifa_liste', chiave: 'altro.pdf', sha256_origine: 'a'.repeat(64) }),
      );
      write('mezza', 'principio_attivo\nx\n', sheet({ fonte: 'aifa_liste' }));
      const r = byFile(await imp({ transcriptionsDir: dir }));
      expect(r['senza-controllo.json']!.outcome).toBe('trascrizione_non_valida');
      expect(r['colonne.json']).toMatchObject({ outcome: 'colonne_mancanti' });
      expect(r['colonne.json']!.notes.join()).toMatch(/principio_attivo/);
      expect(r['origine.json']!.outcome).toBe('origine_non_trovata');
      expect(r['mezza.json']!.notes.join()).toMatch(/tutti e tre/);
    });
  });

  describe('più file d’origine e documenti letti senza dati (D327)', () => {
    type Pdf = { fonte: string; chiave: string; sha256: string };
    // Due PDF dello stato di sync, presi dallo stato: i nomi sono dei pacchetti regionali.
    let a: Pdf;
    let b: Pdf;
    const sheet = (over: object = {}) => ({
      tipo: 'farmaci_dpc',
      serie: 'dpc-prova-origini',
      fonte: null,
      chiave: null,
      sha256_origine: null,
      atto: 'Atto di prova',
      in_vigore_dal: '2026-01-01',
      trascritto_da: 'Persona di prova',
      trascritto_il: '2026-12-03',
      controllato_da: 'Seconda persona di prova',
      ...over,
    });
    const origin = (p: Pdf) => ({ fonte: p.fonte, chiave: p.chiave, sha256_origine: p.sha256 });
    const fresh = (name: string) => {
      const d = join(work, name);
      mkdirSync(d);
      return d;
    };
    const transcribe = (d: string, name: string, s: object) => {
      writeFileSync(
        join(d, `${name}.csv`),
        'principio_attivo;atc;nota_aifa;piano_terapeutico\nprova;;;no\n',
      );
      writeFileSync(join(d, `${name}.json`), JSON.stringify(s));
    };
    beforeAll(() => {
      const pdfs = readSyncState(syncDir)
        .filter((e) => e.corrente && e.sha256 && e.chiave.toLowerCase().endsWith('.pdf'))
        .map((e) => ({ fonte: e.fonte, chiave: e.chiave, sha256: e.sha256! }));
      expect(pdfs.length).toBeGreaterThanOrEqual(2);
      [a, b] = pdfs as [Pdf, Pdf];
    });

    it('una trascrizione di più PDF entra solo se ognuno è quello trascritto', async () => {
      const d = fresh('origini');
      const key = (p: Pdf) => `${p.fonte}/${p.chiave}`;
      // Il secondo PDF è cambiato dopo la trascrizione: superata, come per il primo.
      transcribe(
        d,
        'unione',
        sheet({ ...origin(a), altre_origini: [{ ...origin(b), sha256_origine: 'f'.repeat(64) }] }),
      );
      let r = byFile(await imp({ transcriptionsDir: d }));
      expect(r['unione.json']!.outcome).toBe('trascrizione_superata');
      expect(r['unione.json']!.notes.join()).toContain(key(b));
      // Il secondo PDF ha la sua trascrizione, anche se superata: non ne chiede un'altra.
      expect(r[key(b)]).toBeUndefined();
      // Il secondo PDF non è nello stato di sync.
      transcribe(
        d,
        'unione',
        sheet({ ...origin(a), altre_origini: [{ ...origin(b), chiave: 'non-scaricato.pdf' }] }),
      );
      r = byFile(await imp({ transcriptionsDir: d }));
      expect(r['unione.json']!.outcome).toBe('origine_non_trovata');
      expect(r['unione.json']!.notes.join()).toContain(`${b.fonte}/non-scaricato.pdf`);
      // Le altre origini senza la prima: la scheda non vale, e il PDF chiede la trascrizione.
      transcribe(d, 'unione', sheet({ altre_origini: [origin(b)] }));
      r = byFile(await imp({ transcriptionsDir: d }));
      expect(r['unione.json']!.outcome).toBe('trascrizione_non_valida');
      expect(r['unione.json']!.notes).toEqual([
        'altre_origini vale solo con il primo file d’origine (fonte, chiave e sha256_origine)',
      ]);
      expect(r[key(b)]!.outcome).toBe('serve_trascrizione');
      // Tutti e due quelli trascritti: entra, e la versione ricorda l'impronta del primo.
      transcribe(d, 'unione', sheet({ ...origin(a), altre_origini: [origin(b)] }));
      r = byFile(await imp({ transcriptionsDir: d }));
      expect(r['unione.json']).toMatchObject({ outcome: 'importato', rows: 1 });
      expect(r[key(a)]).toBeUndefined();
      expect(r[key(b)]).toBeUndefined();
      const [ds] = await t.db
        .select()
        .from(referenceDataset)
        .where(eq(referenceDataset.series, 'dpc-prova-origini'));
      expect(ds!.originSha256).toBe(a.sha256);
      rmSync(d, { recursive: true });
    });

    it('un PDF letto e senza dati: vale per la versione letta, e l’elenco deve essere uno solo', async () => {
      const d = fresh('letti');
      const key = (p: Pdf) => `${p.fonte}/${p.chiave}`;
      const doc = (p: Pdf, over: object = {}) => ({
        ...origin(p),
        documento: 'Documento di prova',
        motivo: 'non ha dati per la ricetta',
        letto_da: 'Persona di prova',
        letto_il: '2026-12-03',
        ...over,
      });
      const list = (docs: object[], sub = '') => {
        mkdirSync(join(d, sub), { recursive: true });
        writeFileSync(join(d, sub, 'letti-senza-dati.json'), JSON.stringify({ documenti: docs }));
      };
      // Il primo è quello letto; il secondo è cambiato dopo la lettura.
      list([doc(a), doc(b, { sha256_origine: 'f'.repeat(64) })]);
      let r = byFile(await imp({ transcriptionsDir: d }));
      expect(r[key(a)]).toMatchObject({
        outcome: 'letto_senza_dati',
        notes: [
          'Documento di prova: letto il 2026-12-03 (Persona di prova), senza dati per il programma: non ha dati per la ricetta',
        ],
      });
      // Una lettura senza dati non chiede nulla a nessuno: il giro resta «ok».
      expect(outcomeOf(0, [r[key(a)]!], null)).toBe('ok');
      expect(issuesOf({ syncReport: null, importReport: [r[key(a)]!] })).toEqual([]);
      expect(r[key(b)]!.outcome).toBe('serve_trascrizione');
      expect(r[key(b)]!.notes.join()).toMatch(
        new RegExp(
          `cambiato dopo la lettura del 2026-12-03 \\(impronta ${b.sha256}\\); va riletto`,
        ),
      );
      // Lo stesso documento due volte nello stesso elenco: l'elenco intero non vale.
      list([doc(a), doc(a)]);
      r = byFile(await imp({ transcriptionsDir: d }));
      expect(r['letti-senza-dati.json']).toMatchObject({
        outcome: 'trascrizione_non_valida',
        notes: ['lo stesso documento (fonte e chiave) è nell’elenco più di una volta'],
      });
      expect(r[key(a)]!.outcome).toBe('serve_trascrizione');
      // In due elenchi: non vale nessuna delle due letture.
      list([doc(a)]);
      list([doc(a)], 'altra');
      r = byFile(await imp({ transcriptionsDir: d }));
      for (const f of ['letti-senza-dati.json', join('altra', 'letti-senza-dati.json')])
        expect(r[f]!.notes.join(), f).toMatch(/è in più elenchi dei documenti letti/);
      expect(r[key(a)]!.outcome).toBe('serve_trascrizione');
      rmSync(join(d, 'altra'), { recursive: true });
      // Trascritto e anche dichiarato senza dati: vale la trascrizione, la dichiarazione no.
      transcribe(d, 'trascritto', sheet({ ...origin(a), serie: 'dpc-prova-letti' }));
      r = byFile(await imp({ transcriptionsDir: d }));
      expect(r['letti-senza-dati.json']).toMatchObject({
        outcome: 'trascrizione_non_valida',
        notes: [`il documento ${key(a)} ha una trascrizione: non può essere anche senza dati`],
      });
      expect(r['trascritto.json']).toMatchObject({ outcome: 'importato', rows: 1 });
      expect(r[key(a)]).toBeUndefined();
      // Un elenco che non si legge, o con un campo che manca.
      writeFileSync(join(d, 'letti-senza-dati.json'), '{');
      r = byFile(await imp({ transcriptionsDir: d }));
      expect(r['letti-senza-dati.json']!.notes).toEqual(['non è un JSON valido']);
      list([{ ...doc(b), motivo: undefined }]);
      r = byFile(await imp({ transcriptionsDir: d }));
      expect(r['letti-senza-dati.json']!.notes.join()).toMatch(/^documenti\.0\.motivo: /);
      rmSync(d, { recursive: true });
    });
  });

  it('D12: un comune reale con la lettera dei luoghi inventati viene segnalato', async () => {
    const copy = join(work, 'comuni-x');
    cpSync(syncDir, copy, { recursive: true });
    const header = [
      'Codice Comune formato alfanumerico',
      'Denominazione in italiano',
      'Denominazione Regione',
      'Sigla automobilistica',
      'Codice Catastale del Comune',
    ];
    const cell = (v: string, i: number) =>
      `<c r="${String.fromCharCode(65 + i)}1" t="inlineStr"><is><t>${v}</t></is></c>`;
    const row = (r: number, values: string[]) =>
      `<row r="${r}">${values.map((v, i) => cell(v, i).replace('1"', `${r}"`)).join('')}</row>`;
    const xlsx = zipSync({
      'xl/worksheets/sheet1.xml': strToU8(
        `<worksheet><sheetData>${row(1, header)}${row(2, ['099001', 'Comune di prova', 'Regione di prova', 'ZZ', 'X999'])}</sheetData></worksheet>`,
      ),
    });
    writeFileSync(join(copy, 'correnti', 'istat_comuni', 'Elenco-comuni-italiani.xlsx'), xlsx);
    const statePath = join(copy, 'stato.json');
    const state = JSON.parse(readFileSync(statePath, 'utf-8'));
    state.file['istat_comuni/Elenco-comuni-italiani.xlsx'].sha256 = sha256(xlsx);
    writeFileSync(statePath, JSON.stringify(state));
    const r = byFile(await imp({ syncDir: copy, transcriptionsDir: undefined }));
    const line = r['istat_comuni/Elenco-comuni-italiani.xlsx']!;
    expect(line.outcome).toBe('importato');
    expect(line.warnings?.join()).toMatch(/lettera riservata ai luoghi di nascita inventati/);
  });

  // Ultima del gruppo: aggiunge righe alle versioni importate (si possono aggiungere, non cambiare).
  it('D202: prezzo più recente, equivalenti e ricerca anche da chi è solo nella lista di trasparenza o fra i carenti', async () => {
    const datasetOf = async (kind: string) => {
      const [d] = await t.db
        .select({ id: referenceDataset.id })
        .from(referenceDataset)
        .where(eq(referenceDataset.kind, kind));
      return d!.id;
    };
    await t.db.insert(refDrugTransparency).values([
      // TRULICITY: 153,48 € nella lista di classe A del 30/6; qui un prezzo più recente.
      {
        datasetId: await datasetOf('farmaci_trasparenza'),
        aic: '043783075',
        publicPrice: '150.00',
      },
      // Un equivalente che è solo nella lista di trasparenza.
      {
        datasetId: await datasetOf('farmaci_trasparenza'),
        aic: '099999990',
        name: 'EQUIVALENTE DI PROVA',
        activeIngredient: 'Principio di prova',
        publicPrice: '3.74',
        referencePrice: '3.74',
        priceDifference: '0.00',
        equivalenceGroup: 'DOB',
      },
    ]);
    // Un farmaco che è solo nell'elenco dei carenti.
    await t.db.insert(refDrugShortage).values({
      datasetId: await datasetOf('farmaci_carenti'),
      aic: '099999991',
      name: 'CARENTE DI PROVA',
      startOn: '2026-10-01',
      equivalentAvailable: false,
      reason: 'Problemi produttivi',
    });
    const ref = new ReferenceData(t.db, repo);
    const d = await ref.drugs(['043783075', '099999990', '099999991'], today);
    expect(d.get('043783075')!.price).toBe('150.00');
    expect(d.get('099999990')).toMatchObject({ name: 'EQUIVALENTE DI PROVA', price: '3.74' });
    expect(d.get('099999991')).toMatchObject({
      name: 'CARENTE DI PROVA',
      shortage: { since: '2026-10-01', equivalentAvailable: false },
      facts: { shortage: { since: '2026-10-01', reason: 'Problemi produttivi' } },
    });
    expect((await ref.equivalents('038092019', today)).map((x) => x.aic)).toContain('099999990');
    expect((await ref.searchDrugs('equivalente di prova', today)).map((x) => x.aic)).toEqual([
      '099999990',
    ]);
    expect([...(await ref.shortages(['099999991', '038092019'], today)).keys()]).toEqual([
      '099999991',
    ]);
  });

  // Dopo la D202: aggiunge anch'essa righe a una versione importata.
  it('oltre il limite i primi sono i più pertinenti, non i primi dell’alfabeto (audit 5, D259)', async () => {
    const [d] = await t.db
      .select({ id: referenceDataset.id })
      .from(referenceDataset)
      .where(eq(referenceDataset.kind, 'farmaci'));
    // 31 associazioni che vengono prima nell'alfabeto, e un generico con il solo principio attivo.
    await t.db.insert(refDrug).values([
      ...Array.from({ length: 31 }, (_, i) => ({
        datasetId: d!.id,
        aic: `0988${String(i).padStart(5, '0')}`,
        name: `AAA ASSOCIAZIONE ${String(i).padStart(2, '0')}`,
        activeIngredient: 'ALTROLINA/RICERCALINA',
      })),
      { datasetId: d!.id, aic: '098899999', name: 'ZZZ GENERICO', activeIngredient: 'RICERCALINA' },
    ]);
    const ref = new ReferenceData(t.db, repo);
    const found = (await ref.searchDrugs('ricercalina', today)).map((x) => x.aic);
    expect(found).toHaveLength(30);
    expect(found[0]).toBe('098899999');
  });
});

describe('banche dati via HTTP e nelle regole', () => {
  let t: TestDatabase;
  let s: Scenario;
  let cookie: string;
  let site: ExampleSite;
  let work: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    site = await serveExampleSite();
    work = mkdtempSync(join(tmpdir(), 'mmg-bd-http-'));
    const syncDir = join(work, 'dati-pubblici');
    expect((await runSyncOnExample(site, syncDir)).code).toBe(0);
    await importReferenceData({
      db: t.db,
      syncDir,
      transcriptionsDir: EXAMPLE_TRANSCRIPTIONS,
      mappings: loadMappings(),
      importedBy: 'prova',
    });
    // Senza preSendChecks: le regole vere, con le banche dati importate.
    s = await createScenario(t.db);
    cookie = await login(s, 'titolare');
  }, 60_000);
  afterAll(async () => {
    await s?.app.close();
    await site?.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  const get = (url: string, headers: Record<string, string> = { cookie }) =>
    s.app.inject({ method: 'GET', url, headers });
  const post = (url: string, payload: object = {}) =>
    s.app.inject({ method: 'POST', url, payload, headers: { cookie } });

  it('le ricerche rispondono con i risultati e con le versioni in uso (A6)', async () => {
    const res = await get('/api/farmaci?q=amlodipina');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().farmaci).toHaveLength(4);
    // Meno di 30: nessun «altri risultati» da dire (audit, D259).
    expect(res.json().altri).toBe(false);
    // Tutte le banche dati che i dati del farmaco usano, anche le liste di trasparenza e dei carenti.
    expect(
      res
        .json()
        .versioni.map((v: { kind: string }) => v.kind)
        .sort(),
    ).toEqual([
      'farmaci',
      'farmaci_carenti',
      'farmaci_classe',
      'farmaci_classe',
      'farmaci_dpc',
      'farmaci_trasparenza',
      'registri_aifa',
    ]);
    const one = (await get('/api/farmaci/038092019')).json();
    expect(one.farmaco.name).toBe('AMLODIPINA DOC GENERICI');
    expect(one.farmaco.adminState).toBe('Autorizzata');
    expect(one.equivalenti).toHaveLength(3);
    // Scheda tecnica e foglio illustrativo sul sito dell'AIFA, dall'anagrafica (D391).
    const bdf = 'https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione';
    expect(one.farmaco.documents).toEqual({
      rcp: `${bdf}/898/farmaci/38092/stampati?ts=RCP`,
      fi: `${bdf}/898/farmaci/38092/stampati?ts=FI`,
    });
    const docs = (await get('/api/farmaci-documenti?aic=038092019,038548032,999999999')).json();
    expect(Object.keys(docs.documenti).sort()).toEqual(['038092019', '038548032']);
    expect(docs.documenti['038548032'].rcp).toBe(`${bdf}/813/farmaci/38548/stampati?ts=RCP`);
    for (const bad of [
      '',
      '38092019',
      '038092019;038548032',
      Array(51).fill('038092019').join(','),
    ])
      expect((await get(`/api/farmaci-documenti?aic=${bad}`)).statusCode).toBe(400);
    // Il collegamento vale solo per il farmaco del suo AIC: le prime sei cifre.
    expect(
      aifaDocumentLink(`${bdf}/898/farmaci/38092/stampati?ts=RCP`, '038092019'),
    ).not.toBeNull();
    expect(aifaDocumentLink(`${bdf}/898/farmaci/38092/stampati?ts=RCP`, '038548032')).toBeNull();
    expect(aifaDocumentLink(null, '038092019')).toBeNull();
    // Lo stato amministrativo dall'anagrafica (D205): la confezione sospesa del sito d'esempio.
    const suspended = (await get('/api/farmaci?q=ranitidina')).json().farmaci;
    expect(
      suspended.map((d: { aic: string; adminState: string }) => [d.aic, d.adminState]),
    ).toEqual([['034471021', 'Sospesa']]);
    // Registri e piani AIFA (D206) per lo stesso ATC: i più recenti prima; nessuno per l'amlodipina.
    expect(one.farmaco.registries).toEqual([]);
    const entresto = (await get('/api/farmaci/044558031')).json().farmaco;
    expect(entresto.atc).toBe('C09DX04');
    expect(entresto.registries).toEqual([
      {
        name: 'ENTRESTO PEDIATRICO',
        activeIngredient: 'Sacubitril valsartan',
        atc: 'C09DX04',
        type: 'Piano Terapeutico',
        state: 'Attivo',
        condition: 'INSUFFICIENZA CARDIACA CRONICA SINTOMATICA',
        indication: expect.stringMatching(/^Entresto è indicato in bambini ed adolescenti/),
        since: '2025-09-04',
        sheetUrl:
          'https://www.aifa.gov.it/documents/20142/3041382/PT_Entresto_pediatrico_04.09.2025.zip',
      },
      expect.objectContaining({ name: 'ENTRESTO', since: '2017-03-12' }),
    ]);
    // Più farmaci insieme (come nella ricerca e negli equivalenti): ognuno con i registri del suo ATC.
    const both = await new ReferenceData(t.db).drugs(
      ['038092019', '044558031'],
      studioDate(new Date()),
    );
    expect(both.get('038092019')!.registries).toEqual([]);
    expect(both.get('044558031')!.registries.map((r) => r.name)).toEqual([
      'ENTRESTO PEDIATRICO',
      'ENTRESTO',
    ]);
    const old = (await get('/api/prestazioni?q=visita&data=2026-10-29')).json();
    expect(old.prestazioni[0].description).toBe('Visita di prova (catalogo precedente)');
    expect((await get('/api/esenzioni?q=T0')).json().esenzioni).toHaveLength(2);
    expect((await get('/api/comuni/A074')).json().comune.name).toBe('Agliè');
    expect((await get('/api/banche-dati')).json().versioni.length).toBeGreaterThan(5);
    expect((await get('/api/farmaci?q=')).statusCode).toBe(400);
  });

  it('diagnosi ICD-9-CM (D186): ricerca per descrizione o codice, e la voce di un codice', async () => {
    const found = (
      await get(`/api/diagnosi?q=${encodeURIComponent('asma riacutizzazione')}`)
    ).json();
    expect(found.diagnosi).toEqual([
      expect.objectContaining({
        code: '493.92',
        description: 'Asma, tipo non specificato, con riacutizzazione',
        category: false,
        path: [
          { code: '493', description: 'Asma' },
          { code: '493.9', description: 'Asma, non specificata' },
        ],
      }),
    ]);
    expect(found.totale).toBe(1);
    expect(found.versioni.map((v: { kind: string }) => v.kind)).toEqual(['diagnosi']);
    const one = (await get('/api/diagnosi/4019')).json();
    expect(one).toMatchObject({ disponibile: true, diagnosi: { code: '401.9' } });
    expect((await get('/api/diagnosi/999.99')).json()).toMatchObject({
      disponibile: true,
      diagnosi: null,
    });
    expect((await get('/api/diagnosi/401.9?data=2008-12-31')).json()).toMatchObject({
      disponibile: false,
      diagnosi: null,
    });
    expect((await get('/api/diagnosi?q=')).statusCode).toBe(400);
    expect((await get('/api/diagnosi?q=asma', {})).statusCode).toBe(401);
  });

  it('diagnosi ICD-10-IM (D311): ricerca, la voce di un codice e i suoi codici ICD-9-CM', async () => {
    const found = (
      await get(`/api/diagnosi-icd10im?q=${encodeURIComponent('ipertensione')}`)
    ).json();
    expect(found.diagnosi).toEqual([
      expect.objectContaining({
        code: 'I10',
        description: 'Ipertensione arteriosa essenziale',
        category: false,
        terminal: true,
        path: [
          { code: 'IX', description: 'Malattie del sistema circolatorio' },
          { code: 'I10-I15', description: 'Ipertensione' },
        ],
      }),
    ]);
    expect(found.totale).toBe(1);
    expect(found.versioni.map((v: { kind: string }) => v.kind)).toEqual(['diagnosi_icd10im']);
    expect(found.versioni[0]).toMatchObject({ validFrom: '2026-01-01', validFromBasis: 'periodo' });
    const one = (await get('/api/diagnosi-icd10im/e119')).json();
    expect(one).toMatchObject({
      disponibile: true,
      diagnosi: { code: 'E11.9', category: false },
      icd9: [
        { code: '250.00', title: expect.stringMatching(/^Diabete mellito, tipo II/) },
        { code: '250.02', title: expect.stringMatching(/scompensato/) },
      ],
    });
    expect(one.versioni.map((v: { kind: string }) => v.kind)).toEqual([
      'diagnosi_icd10im',
      'transcodifica_icd10im',
    ]);
    // Una categoria si riconosce; un codice che non c'è è null; prima della versione nulla è noto.
    expect((await get('/api/diagnosi-icd10im/E11')).json().diagnosi.category).toBe(true);
    expect((await get('/api/diagnosi-icd10im/Z99.9')).json()).toMatchObject({
      disponibile: true,
      diagnosi: null,
      icd9: [],
    });
    expect((await get('/api/diagnosi-icd10im/I10?data=2025-12-31')).json()).toMatchObject({
      disponibile: false,
      diagnosi: null,
      icd9: null,
    });
    expect((await get('/api/diagnosi-icd10im?q=')).statusCode).toBe(400);
    expect((await get('/api/diagnosi-icd10im?q=asma', {})).statusCode).toBe(401);
  });

  it('tabelle dell’INAIL (D318): comuni validi alla data, nazioni, ASL e CAP di un comune', async () => {
    const now = (await get('/api/inail/comuni?q=assem')).json();
    expect(now.disponibile).toBe(true);
    expect(now.versioni.map((v: { kind: string }) => v.kind).sort()).toEqual([
      'inail_asl',
      'inail_cap',
      'inail_comuni',
      'inail_nazioni',
    ]);
    // Oggi Assemini è nella provincia nuova, con il codice ISTAT nuovo.
    expect(now.comuni).toEqual([
      expect.objectContaining({ istatCode: '118002', name: 'ASSEMINI', provinceAbbr: 'CA' }),
    ]);
    // Per chi è nato prima del 2026 vale il comune di allora, con il suo codice ISTAT.
    const born = (await get('/api/inail/comuni?q=assem&al=1980-05-04')).json();
    expect(born.al).toBe('1980-05-04');
    expect(born.comuni).toEqual([
      expect.objectContaining({ istatCode: '092003', name: 'ASSEMINI', validTo: '2025-12-31' }),
    ]);
    // Agrigento nel 1900 si chiamava Girgenti; oggi quel nome non c'è più.
    expect((await get('/api/inail/comuni?q=girg&al=1900-01-01')).json().comuni).toEqual([
      expect.objectContaining({ istatCode: '084001', name: 'GIRGENTI' }),
    ]);
    expect((await get('/api/inail/comuni?q=girg')).json().comuni).toEqual([]);
    const roma = (await get('/api/inail/comuni/058091')).json();
    expect(roma.periodi).toEqual([expect.objectContaining({ name: 'ROMA', status: 'A' })]);
    expect(roma.asl).toEqual([
      { code: 'RM201', name: 'ROMA 1' },
      { code: 'RM202', name: 'ROMA 2' },
      { code: 'RM203', name: 'ROMA 3' },
    ]);
    expect(roma.cap).toEqual([
      { postalCode: '00118', branchCode: '24441', branchName: 'ROMA TUSCOLANO' },
      { postalCode: '00120', branchCode: '24400', branchName: 'ROMA CENTRO' },
    ]);
    // Agliè ha due periodi: prima il più recente.
    expect(
      (await get('/api/inail/comuni/001001'))
        .json()
        .periodi.map((p: { validFrom: string }) => p.validFrom),
    ).toEqual(['1945-10-05', '1861-03-17']);
    // Un codice che le tabelle non hanno: nessun periodo, con le tabelle in uso.
    expect((await get('/api/inail/comuni/999999')).json()).toMatchObject({
      periodi: [],
      asl: [],
      cap: [],
      disponibile: true,
    });
    // Nazioni per nome, per cittadinanza o per codice.
    expect((await get('/api/inail/nazioni?q=tedes')).json().nazioni).toEqual([
      { code: 'Z112', nation: 'GERMANIA', citizenship: 'TEDESCA' },
    ]);
    expect((await get('/api/inail/nazioni?q=z100')).json().nazioni).toEqual([
      { code: 'Z100', nation: 'ALBANIA', citizenship: 'ALBANESE' },
    ]);
    // Prima che le tabelle fossero in uso: niente risultati, e la risposta lo dice.
    expect((await get('/api/inail/comuni?q=roma&data=2000-01-01')).json()).toMatchObject({
      comuni: [],
      disponibile: false,
    });
    expect((await get('/api/inail/comuni/12')).statusCode).toBe(400);
    expect((await get('/api/inail/comuni?q=roma&al=ieri')).statusCode).toBe(400);
    expect((await get('/api/inail/nazioni?q=italia', {})).statusCode).toBe(401);
  });

  it('servono una sessione', async () => {
    expect((await get('/api/farmaci?q=amlodipina', {})).statusCode).toBe(401);
    expect((await get('/api/banche-dati', {})).statusCode).toBe(401);
  });

  it('R5 e R7 dalla DPC: piano obbligatorio mancante e nota da confermare', async () => {
    const res = await post(`/api/pazienti/${s.richPatient}/ricette`, {
      kind: 'pharma_ssn',
      lines: [
        {
          drugAic: '043783075',
          drugName: 'TRULICITY',
          activeIngredient: 'DULAGLUTIDE',
          quantity: 1,
        },
      ],
    });
    expect(res.statusCode, res.body).toBe(201);
    const sent = await post(`/api/ricette/${res.json().id}/firma-e-invia`);
    expect(sent.statusCode).toBe(422);
    const rules = sent.json().dettagli.problemi.map((p: { ruleId: string }) => p.ruleId);
    expect(rules).toContain('R5');
    expect(rules).toContain('R7');
  });

  it('R9 dal catalogo: un’esenzione assente dal catalogo blocca, se il catalogo copre la sua famiglia (D190)', async () => {
    const send = async (exemptionCode: string) => {
      const res = await post(`/api/pazienti/${s.richPatient}/ricette`, {
        kind: 'pharma_ssn',
        exemptionCode,
        lines: [
          { drugName: 'Farmaco di prova', activeIngredient: 'principio di prova', quantity: 1 },
        ],
      });
      return post(`/api/ricette/${res.json().id}/firma-e-invia`);
    };
    // Il catalogo d'esempio ha T01 e T02: T99 è della stessa famiglia, quindi non esiste.
    const covered = await send('T99');
    expect(covered.statusCode, covered.body).toBe(422);
    expect(covered.json().errore).toMatch(/R9: Esenzione T99: non esiste nel catalogo/);
    // P00, registrata per il paziente, è di una famiglia che il catalogo non contiene: non è
    // «inesistente», e la ricetta parte.
    const uncovered = await send('P00');
    expect(uncovered.statusCode, uncovered.body).toBe(200);
  });

  it('R17 dall’allegato 8 (D338): passano la prestazione e la visita di controllo, blocca quella che l’esenzione non comprende', async () => {
    await t.db
      .insert(exemption)
      .values({ patientId: s.richPatient, code: '013', validFrom: '2026-01-01', source: 'manual' });
    const res = await post(`/api/pazienti/${s.richPatient}/ricette`, {
      kind: 'specialist_ssn',
      exemptionCode: '013',
      accessType: 'subsequent',
      diagnosticQuestion: 'Quesito di prova',
      lines: [
        {
          serviceCode: '90.27.1',
          serviceNationalCode: '90.27.1',
          serviceDescription: 'Glucosio',
          quantity: 1,
        },
        {
          serviceCode: '89.01.6',
          serviceNationalCode: '89.01.6',
          serviceDescription: 'Visita di controllo',
          quantity: 1,
        },
        { serviceCode: 'PROVA.02', serviceDescription: 'Esame di prova', quantity: 1 },
      ],
    });
    const check = (await post(`/api/ricette/${res.json().id}/controlla`)).json();
    const r17 = check.problemi.filter((p: { ruleId: string }) => p.ruleId === 'R17');
    expect(r17).toHaveLength(1);
    expect(r17[0].message).toMatch(/PROVA\.02: non è tra le prestazioni dell'esenzione 013/);
  });

  it('R21 dall’elenco dei carenti (D202): informa con le parole dell’elenco, senza fermare', async () => {
    const res = await post(`/api/pazienti/${s.richPatient}/ricette`, {
      kind: 'pharma_ssn',
      lines: [
        {
          drugAic: '038548032',
          drugName: 'AMLODIPINA TEVA ITALIA',
          activeIngredient: 'AMLODIPINA BESILATO',
          quantity: 1,
        },
      ],
    });
    expect(res.statusCode, res.body).toBe(201);
    const check = (await post(`/api/ricette/${res.json().id}/controlla`)).json();
    const r21 = check.problemi.filter((p: { ruleId: string }) => p.ruleId === 'R21');
    expect(r21).toEqual([
      expect.objectContaining({
        severity: 'info',
        message:
          'AMLODIPINA TEVA ITALIA: nell’elenco AIFA dei farmaci carenti dal 02/11/2026 (Cessata commercializzazione definitiva); equivalente secondo l’elenco: sì',
      }),
    ]);
    const sent = await post(`/api/ricette/${res.json().id}/firma-e-invia`);
    expect(sent.statusCode, sent.body).toBe(200);
  });

  it('R22 dall’anagrafica AIFA (D210): la confezione «Sospesa» informa, senza fermare né chiedere un motivo', async () => {
    const res = await post(`/api/pazienti/${s.richPatient}/ricette`, {
      kind: 'pharma_ssn',
      lines: [
        {
          drugAic: '034471021',
          drugName: 'RANITIDINA DOC GENERICI',
          activeIngredient: 'RANITIDINA CLORIDRATO',
          quantity: 1,
        },
        {
          drugAic: '038092019',
          drugName: 'AMLODIPINA DOC GENERICI',
          activeIngredient: 'AMLODIPINA BESILATO',
          quantity: 1,
        },
      ],
    });
    expect(res.statusCode, res.body).toBe(201);
    const check = (await post(`/api/ricette/${res.json().id}/controlla`)).json();
    // La versione in vigore oggi: dalla 2026-11-20.1 in poi c'è la R22.
    expect(String(check.versioneRegole).localeCompare('2026-11-20.1')).toBeGreaterThanOrEqual(0);
    const r22 = check.problemi.filter((p: { ruleId: string }) => p.ruleId === 'R22');
    // Solo la ranitidina: l'amlodipina è «Autorizzata» nella stessa anagrafica.
    expect(r22).toEqual([
      expect.objectContaining({
        severity: 'info',
        message:
          'RANITIDINA DOC GENERICI: confezione sospesa secondo l’anagrafica AIFA delle confezioni',
        source: expect.stringMatching(/STATO_AMMINISTRATIVO/),
      }),
    ]);
    expect(r22[0].needs).toBeUndefined();
    const sent = await post(`/api/ricette/${res.json().id}/firma-e-invia`);
    expect(sent.statusCode, sent.body).toBe(200);
  });

  it('R8 (D261): il farmaco fuori dagli elenchi di classe A e H informa sulla ricetta SSN, senza bloccare', async () => {
    const lines = [
      {
        drugAic: '012745093',
        drugName: 'TACHIPIRINA',
        activeIngredient: 'PARACETAMOLO',
        quantity: 1,
      },
      {
        drugAic: '038092019',
        drugName: 'AMLODIPINA DOC GENERICI',
        activeIngredient: 'AMLODIPINA BESILATO',
        quantity: 1,
      },
    ];
    const res = await post(`/api/pazienti/${s.richPatient}/ricette`, { kind: 'pharma_ssn', lines });
    expect(res.statusCode, res.body).toBe(201);
    const check = (await post(`/api/ricette/${res.json().id}/controlla`)).json();
    const r8 = check.problemi.filter((p: { ruleId: string }) => p.ruleId === 'R8');
    // Solo la TACHIPIRINA, che le liste d'esempio non hanno: l'amlodipina è in classe A.
    expect(r8).toEqual([
      expect.objectContaining({
        severity: 'info',
        message:
          'TACHIPIRINA: non è negli elenchi AIFA dei farmaci di classe A e H in vigore; la banca dati non dice se è a carico del SSN. Se non lo è, si prescrive su ricetta bianca',
      }),
    ]);
    expect(r8[0].needs).toBeUndefined();
    const sent = await post(`/api/ricette/${res.json().id}/firma-e-invia`);
    expect(sent.statusCode, sent.body).toBe(200);
    // Sulla ricetta bianca la R8 non dice nulla.
    const white = await post(`/api/pazienti/${s.richPatient}/ricette`, {
      kind: 'white',
      lines: [lines[0]],
    });
    expect(white.statusCode, white.body).toBe(201);
    const whiteCheck = (await post(`/api/ricette/${white.json().id}/controlla`)).json();
    expect(whiteCheck.problemi.filter((p: { ruleId: string }) => p.ruleId === 'R8')).toEqual([]);
  });
});
