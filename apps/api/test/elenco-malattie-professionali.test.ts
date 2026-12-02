import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMappings, TRANSCRIPTIONS_DIR } from '@mmg/reference';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importReferenceData } from '../src/reference/importer';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Search {
  malattie: {
    lista: string;
    codice: string;
    codiceStampato: string | null;
    malattia: string | null;
    agente: string | null;
    lavorazione: string | null;
    icd10: string | null;
  }[];
  totale: number;
  disponibile: boolean;
  atto: string | null;
  controllatoDa: string | null;
  versioni: { kind: string }[];
}

const BASE = 'dm-2023-11-15-elenco-art-139';

/**
 * L'elenco delle malattie dell'art. 139 dalla trascrizione del repository (D320): resta fuori
 * finché nessuno l'ha controllata (A8); controllata, il servizio la cerca per parole, codice e
 * ICD-10. La trascrizione è copiata in una cartella della prova per scegliere chi l'ha controllata.
 */
describe('elenco delle malattie dell’art. 139 nel servizio (D320)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let work: string;
  let syncDir: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    work = mkdtempSync(join(tmpdir(), 'mmg-malattie-professionali-'));
    syncDir = join(work, 'dati-pubblici');
    mkdirSync(syncDir);
    writeFileSync(join(syncDir, 'stato.json'), JSON.stringify({ versione: 1, file: {} }));
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  function transcription(name: string, checkedBy: string | null) {
    const dir = join(work, name, 'malattie-professionali');
    mkdirSync(dir, { recursive: true });
    const from = (ext: string) =>
      join(TRANSCRIPTIONS_DIR, 'malattie-professionali', `${BASE}.${ext}`);
    cpSync(from('csv'), join(dir, `${BASE}.csv`));
    const sheet = JSON.parse(readFileSync(from('json'), 'utf-8')) as Record<string, unknown>;
    writeFileSync(
      join(dir, `${BASE}.json`),
      JSON.stringify({ ...sheet, controllato_da: checkedBy }),
    );
    return join(work, name);
  }
  const load = async (dir: string) =>
    (
      await importReferenceData({
        db: t.db,
        syncDir,
        transcriptionsDir: dir,
        mappings: loadMappings(),
        importedBy: 'prova',
      })
    ).map((l) => [l.file, l.outcome, l.rows ?? null]);
  const search = async (query: string) => {
    const res = await s.app.inject({
      method: 'GET',
      url: `/api/malattie-professionali?${query}`,
      headers: { cookie: doctor },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Search>();
  };

  it('senza sessione la ricerca non risponde', async () => {
    const res = await s.app.inject({ method: 'GET', url: '/api/malattie-professionali?q=rumore' });
    expect(res.statusCode).toBe(401);
  });

  it('da controllare: non entra, e la ricerca dice che l’elenco non c’è', async () => {
    expect(await load(transcription('da-controllare', null))).toEqual([
      [`malattie-professionali/${BASE}.json`, 'trascrizione_da_controllare', null],
    ]);
    expect(await search('q=rumore')).toMatchObject({
      malattie: [],
      totale: 0,
      disponibile: false,
      atto: null,
    });
  });

  it('controllata: 380 righe, cercate per parole, codice, ICD-10 e lista', async () => {
    expect(await load(transcription('controllata', 'Persona di prova'))).toEqual([
      [`malattie-professionali/${BASE}.json`, 'importato', 380],
    ]);
    const rumore = await search('q=rumore');
    expect(rumore).toMatchObject({ disponibile: true, controllatoDa: 'Persona di prova' });
    expect(rumore.atto).toMatch(/^Decreto del Ministro del lavoro .* 15 novembre 2023/);
    expect(rumore.malattie.map((m) => [m.lista, m.codice, m.malattia])).toEqual([
      ['I', 'I.2.01.', 'IPOACUSIA PERCETTIVA BILATERALE'],
      [
        'III',
        'III.2.01.',
        "MALATTIE DELL'APPARATO CARDIOCIRCOLATORIO, DIGERENTE, ENDOCRINO, NEUROPSICHICHE",
      ],
    ]);
    expect(rumore.versioni.map((v) => v.kind)).toEqual(['malattie_professionali']);
    expect((await search('q=rumore&lista=III')).malattie.map((m) => m.codice)).toEqual([
      'III.2.01.',
    ]);
    expect((await search('q=I.2.04')).totale).toBe(9);
    const spalla = await search(`q=${encodeURIComponent('M75.1')}`);
    expect(spalla.malattie[0]).toMatchObject({
      codice: 'I.2.04.',
      agente: null,
      malattia: 'TENDINOPATIA DEGENERATIVA DELLA CUFFIA DEI ROTATORI',
    });
    expect(spalla.malattie[0]!.lavorazione).toMatch(/^Lavorazioni, svolte in modo abituale/);
    const vescica = await search('q=vescica gomma');
    expect(vescica.malattie).toEqual([
      expect.objectContaining({ codice: 'I.6.30.', codiceStampato: '1.6.30', icd10: 'C67' }),
    ]);
  });

  it('domande fuori forma: rifiutate', async () => {
    for (const url of ['/api/malattie-professionali', '/api/malattie-professionali?q=x&lista=IV'])
      expect(
        (await s.app.inject({ method: 'GET', url, headers: { cookie: doctor } })).statusCode,
      ).toBe(400);
  });
});
