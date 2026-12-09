import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMappings, TRANSCRIPTIONS_DIR } from '@mmg/reference';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importReferenceData } from '../src/reference/importer';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Annex {
  allegato: string;
  voci: {
    allegato: string;
    sezione: string;
    sottosezione: string | null;
    gruppo: string | null;
    tipo: string;
    simbolo: string | null;
    codice: string | null;
    descrizione: string;
    condizione: string | null;
    nota: string | null;
  }[];
  disponibile: boolean;
  atto: string | null;
  controllatoDa: string | null;
  versioni: { kind: string }[];
}

const ANNEXES = [
  'allegato-4a-densitometria',
  'allegato-9-assistenza-termale',
  'allegato-9-assistenza-termale-2026',
  'allegato-10-maternita',
];

/**
 * Gli allegati 4A, 9 e 10 del DPCM LEA dalle trascrizioni del repository (D350): restano fuori
 * finché nessuno li ha controllati (A8) e se il PDF in uso è cambiato; controllati, il servizio li
 * dà come stampati, nell'ordine del PDF. Le trascrizioni sono copiate in una cartella della prova
 * per scegliere chi le ha controllate. Il 9 ha due versioni (D415): quella del 2017, dal PDF della
 * pagina, e dal 30/10/2026 l'allegato F del DM 3/8/2026, che sync non scarica.
 */
describe('allegati 4A, 9 e 10 del DPCM LEA (D350)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let work: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    work = mkdtempSync(join(tmpdir(), 'mmg-allegati-lea-'));
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  const sheetOf = (base: string) =>
    JSON.parse(readFileSync(join(TRANSCRIPTIONS_DIR, 'lea', `${base}.json`), 'utf-8')) as {
      fonte: string | null;
      chiave: string | null;
      sha256_origine: string | null;
    } & Record<string, unknown>;
  /** Lo stato di sync con il PDF d'origine di ogni allegato; «changed» ha un'impronta nuova. */
  function syncState(name: string, changed?: string) {
    const dir = join(work, name);
    mkdirSync(dir);
    const file: Record<string, object> = {};
    for (const base of ANNEXES) {
      const o = sheetOf(base);
      if (o.fonte === null) continue;
      file[`${o.fonte}/${o.chiave}`] = {
        fonte: o.fonte,
        chiave: o.chiave,
        sha256: base === changed ? 'f'.repeat(64) : o.sha256_origine,
      };
    }
    writeFileSync(join(dir, 'stato.json'), JSON.stringify({ versione: 1, file }));
    return dir;
  }
  function transcriptions(name: string, checkedBy: string | null) {
    const dir = join(work, name);
    mkdirSync(join(dir, 'lea'), { recursive: true });
    for (const base of ANNEXES) {
      cpSync(join(TRANSCRIPTIONS_DIR, 'lea', `${base}.csv`), join(dir, 'lea', `${base}.csv`));
      writeFileSync(
        join(dir, 'lea', `${base}.json`),
        JSON.stringify({ ...sheetOf(base), controllato_da: checkedBy }),
      );
    }
    return dir;
  }
  const load = async (dir: string, sync: string) =>
    (
      await importReferenceData({
        db: t.db,
        syncDir: sync,
        transcriptionsDir: dir,
        mappings: loadMappings(),
        importedBy: 'prova',
      })
    ).map((l) => [l.file, l.outcome, l.rows ?? null]);
  const annex = async (n: string, date?: string) => {
    const res = await s.app.inject({
      method: 'GET',
      url: `/api/lea/allegati/${n}${date ? `?data=${date}` : ''}`,
      headers: { cookie: doctor },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Annex>();
  };

  it('senza controllo o con il PDF cambiato non entrano; controllati, il servizio li dà', async () => {
    const sync = syncState('dati-pubblici');
    const unchecked = await load(transcriptions('non-controllate', null), sync);
    expect(unchecked.filter(([f]) => String(f).includes('allegato-'))).toHaveLength(4);
    expect((await annex('4A')).disponibile).toBe(false);

    const changed = syncState('pdf-cambiato', 'allegato-9-assistenza-termale');
    const report = await load(transcriptions('controllate-prima', 'Persona di prova'), changed);
    const rowsOf = (r: typeof report) =>
      Object.fromEntries(
        r.filter(([f]) => String(f).includes('allegato-')).map(([f, , n]) => [String(f), n]),
      );
    // Il 4A, il 10 e il 9 dell'allegato F entrano; il 9 del 2017, con il PDF cambiato, no: prima
    // del 30/10/2026 il 9 manca, dopo c'è quello dell'allegato F.
    expect(Object.values(rowsOf(report)).sort()).toEqual([44, 94, 174, null].sort());
    expect((await annex('9', '2026-10-29')).disponibile).toBe(false);
    expect((await annex('9', '2026-12-08')).disponibile).toBe(true);

    const ok = await load(transcriptions('controllate', 'Persona di prova'), sync);
    expect(Object.values(rowsOf(ok)).sort()).toEqual([174, null, null, null].sort());

    const a4 = await annex('4A');
    expect(a4.disponibile).toBe(true);
    expect(a4.controllatoDa).toBe('Persona di prova');
    expect(a4.voci).toHaveLength(44);
    expect(a4.voci[0]).toMatchObject({ allegato: '4A', tipo: 'testo' });
    const chemo = a4.voci.find((v) => v.descrizione === 'Chemioterapia in età pediatrica');
    expect(chemo?.gruppo).toBe('c.');
    expect(chemo?.nota).toMatch(/^1 La Chemioterapia/);
    expect(a4.versioni.map((v) => v.kind)).toContain('lea_elenchi');

    // Il 9 nella versione in uso alla data: quella del 2017 fino al 29/10/2026, poi l'allegato F.
    const dermatitis = (a: Annex) => a.voci.find((v) => v.codice === '691')?.descrizione;
    const a9 = await annex('9', '2026-10-29');
    expect(a9.voci.filter((v) => v.tipo === 'diagnosi')).toHaveLength(114);
    expect(a9.voci.find((v) => v.codice === '654.6C')).toMatchObject({
      tipo: 'forma_clinica',
      gruppo: 'MALATTIE GINECOLOGICHE',
      descrizione: 'PREGRESSO INTERVENTO CHIRURGICO CERVICALE',
    });
    expect(dermatitis(a9)).toBe('Dermatite atopica non specificata');
    expect(a9.atto).toMatch(/^DPCM 12 gennaio 2017/);
    const a9f = await annex('9', '2026-12-08');
    expect(a9f.voci).toHaveLength(174);
    expect(dermatitis(a9f)).toBe('Dermatite seborroica non specificata');
    expect(a9f.atto).toMatch(/^DM 3 agosto 2026/);

    // Il 10 comprende 10A, 10B e 10C, nell'ordine del PDF; il codice corretto entra corretto.
    // Il 10 vale dal 30/10/2026, con gli aggiornamenti dei due decreti del 2026.
    expect((await annex('10', '2026-10-29')).disponibile).toBe(false);
    const a10 = await annex('10', '2026-12-08');
    expect([...new Set(a10.voci.map((v) => v.allegato))]).toEqual(['10A', '10B', '10C']);
    const hiv = a10.voci.filter((v) => v.descrizione.startsWith('VIRUS IMMUNODEFICIENZA'));
    expect(hiv.map((v) => v.codice)).toEqual(['91.23.F', '91.23.F', '91.23.F']);
    expect(a10.voci.find((v) => v.codice === '91.15.F')?.simbolo).toBe('R');
  });

  it('R32 (D425): con l’allegato 10 in uso il controllo della specialistica guarda le fasi', async () => {
    // Le trascrizioni controllate della prova precedente sono in uso: l'ecografia morfologica
    // dell'allegato 10B è prevista da 19 settimane, e il codice M08 dice la settimana 8.
    const draft = await s.app.inject({
      method: 'POST',
      url: `/api/pazienti/${s.richPatient}/ricette`,
      headers: { cookie: doctor },
      payload: {
        kind: 'specialist_ssn',
        accessType: 'first',
        priority: 'P',
        diagnosticQuestion: 'Controllo in gravidanza',
        exemptionCode: 'M08',
        lines: [
          {
            serviceCode: '88.78.3',
            serviceDescription: 'ECOGRAFIA OSTETRICA MORFOLOGICA',
            quantity: 1,
          },
        ],
      },
    });
    expect(draft.statusCode, draft.body).toBe(201);
    const res = await s.app.inject({
      method: 'POST',
      url: `/api/ricette/${draft.json<{ id: string }>().id}/controlla`,
      headers: { cookie: doctor },
    });
    expect(res.statusCode, res.body).toBe(200);
    const r32 = res
      .json<{ problemi: { ruleId: string; severity: string; message: string }[] }>()
      .problemi.filter((p) => p.ruleId === 'R32');
    expect(r32.map((p) => p.message)).not.toContainEqual(expect.stringMatching(/allegato 10 del/));
    const early = r32.find((p) => /prevista da 19 settimane/.test(p.message));
    expect(early?.severity).toBe('block');
    expect(early?.message).toMatch(/il codice M08 dice la settimana 8/);
  });

  it('accetta solo gli allegati che conosce', async () => {
    const res = await s.app.inject({
      method: 'GET',
      url: '/api/lea/allegati/4B',
      headers: { cookie: doctor },
    });
    expect(res.statusCode).toBe(400);
  });
});
