/**
 * Database di partenza della dimostrazione (D221), preparato in Node una volta per costruzione:
 * tutte le migrazioni e le banche dati d'esempio, cioè `sync/` lanciato sul sito d'esempio
 * (fixtures/banche-dati) e importato come fa `pnpm banche-dati:importa -- --esempio`. In più il
 * nomenclatore dei presidi degli allegati 2 e 3 del DPCM LEA (D218, D236) e il catalogo regionale
 * delle prestazioni dei pacchetti regionali, con gli atti che lo modificano (D159, D260, D303), che
 * nel programma entrano solo dopo il controllo di una persona (A8): qui si vedono prima, e il
 * riquadro lo dice. Il catalogo vero prende il posto di quello d'esempio, nella stessa serie.
 * Nessun paziente: i dati dimostrativi si creano nel browser all'avvio, con le date di quel giorno.
 *
 *   tsx apps/demo/scripts/prepara-database.ts DESTINAZIONE.tar.gz
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { PGlite } from '@electric-sql/pglite';
import { loadMappings, TRANSCRIPTION_DIRS } from '@mmg/reference';
import { regionalDataDirs } from '@mmg/regions';
import { drizzle } from 'drizzle-orm/pglite';
import type { Database } from '../../api/src/db/client';
import { readMigrations } from '../../api/src/db/migrate';
import * as schema from '../../api/src/db/schema';
import {
  EXAMPLE_TRANSCRIPTIONS,
  EXAMPLES_DIR,
  runSyncOnExample,
  serveExampleSite,
  type ExampleSite,
} from '../../api/src/reference/example-site';
import { addImaginaryInailTowns } from '../../api/src/reference/imaginary-towns';
import { importReferenceData } from '../../api/src/reference/importer';

const dest = process.argv[2];
if (!dest) throw new Error('Indica il file da scrivere (.tar.gz)');

/**
 * Le trascrizioni che la dimostrazione mostra prima del controllo, per cartella: i presidi e le note
 * del nomenclatore del DPCM LEA (D276), gli allegati 4A, 9 e 10 (D350) e il catalogo regionale delle prestazioni di ogni pacchetto,
 * tutte le sue schede (la versione intera e gli atti che la modificano, D303).
 */
const UNCHECKED_TRANSCRIPTIONS: Record<string, string[]> = {
  lea: [
    'allegato-2-ausili-monouso',
    'allegato-3-presidi',
    'allegato-4-note',
    'allegato-4a-densitometria',
    'allegato-9-assistenza-termale',
    'allegato-9-assistenza-termale-2026',
    'allegato-10-maternita',
  ],
  'malattie-professionali': ['dm-2023-11-15-elenco-art-139'],
  'malattie-infettive': ['dm-2026-08-07-allegato-a'],
  'documentazione-disabilita': ['dm-2025-04-10-94'],
  ...regionalCatalogs(),
};

/** Le schede del catalogo delle prestazioni (tipo «prestazioni») nei pacchetti regionali. */
function regionalCatalogs(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const root of regionalDataDirs('trascrizioni'))
    for (const dir of readdirSync(root).sort()) {
      if (!statSync(join(root, dir)).isDirectory()) continue;
      const bases = readdirSync(join(root, dir))
        .filter((f) => f.endsWith('.json'))
        .filter(
          (f) =>
            (JSON.parse(readFileSync(join(root, dir, f), 'utf-8')) as { tipo?: string }).tipo ===
            'prestazioni',
        )
        .map((f) => f.slice(0, -'.json'.length))
        .sort();
      if (bases.length) out[dir] = bases;
    }
  return out;
}
/**
 * La cartella delle trascrizioni del programma che ha la scheda: quella nazionale o quella di un
 * pacchetto regionale (D292).
 */
function transcriptionRoot(dir: string, base: string) {
  const root = TRANSCRIPTION_DIRS.find((d) => existsSync(join(d, dir, `${base}.json`)));
  if (!root) throw new Error(`Manca la trascrizione ${dir}/${base}`);
  return root;
}
/** «Controllato da» nella copia della dimostrazione: dice che nessuno l'ha controllata. */
const DEMO_UNCHECKED = 'nessuno: copia della dimostrazione, ancora da controllare (A8)';

/**
 * Farmaci (D256, D261): sul sito d'esempio le liste di AIFA di classe A e H intere al posto degli
 * estratti, e nell'anagrafica le righe d'esempio, che servono alle prove e alle simulazioni
 * (confezione sospesa, farmaco fuori dalle liste), più tutte le altre confezioni dell'anagrafica
 * AIFA intera: anche classe C, farmaci senza obbligo di prescrizione e confezioni non rimborsate.
 * `sync/` e l'importazione restano quelli veri.
 */
const DEMO_AIFA = join(import.meta.dirname, '..', 'dati', 'aifa');
/**
 * Le liste della dimostrazione hanno il nome del file di AIFA, con la loro data; la pagina d'esempio
 * collega gli estratti con il nome del loro file. Nella dimostrazione la pagina collega le liste vere
 * (D326): `sync/` prende il nome dall'indirizzo, e la data del nome resta quella giusta.
 */
const LISTS_PAGE = 'aifa/liste-dei-farmaci.html';
const CLASS_LISTS = [
  {
    example: 'Classe-A_per_principio-attivo_30-6-2026.csv',
    demo: 'Classe-A_per_principio-attivo_31-07-2026.csv',
  },
  {
    example: 'Classe-H_per_principio-attivo_30-6-2026.csv',
    demo: 'Classe-H_per_principio-attivo_31-07-2026.csv',
  },
];
const unzip = (name: string) => gunzipSync(readFileSync(join(DEMO_AIFA, `${name}.gz`)));
/** Il codice AIC di una riga dell'anagrafica: comincia con il codice fra virgolette. */
const aicOf = (line: Buffer) => line.subarray(1, 10).toString('latin1');
const lines = (data: Buffer) => {
  const out: Buffer[] = [];
  let start = 0;
  for (let i = data.indexOf(10); i !== -1; i = data.indexOf(10, start)) {
    out.push(data.subarray(start, i));
    start = i + 1;
  }
  if (start < data.length) out.push(data.subarray(start));
  return out.filter((l) => l.length > 0);
};

function useDemoDrugs(site: ExampleSite) {
  let page = readFileSync(join(EXAMPLES_DIR, 'sito', LISTS_PAGE), 'utf8');
  for (const { example, demo } of CLASS_LISTS) {
    const link = (name: string) => `/aifa/documents/20142/3815901/${name}"`;
    if (!page.includes(link(example)))
      throw new Error(`Pagina d'esempio delle liste AIFA: manca il collegamento a ${example}`);
    page = page.replaceAll(link(example), link(demo));
    site.override(`aifa/documents/20142/3815901/${demo}`, unzip(demo));
  }
  site.override(LISTS_PAGE, Buffer.from(page, 'utf8'));
  const example = lines(
    readFileSync(join(EXAMPLES_DIR, 'sito', 'aifa', 'farmaci', 'confezioni_fornitura.csv')),
  );
  const [header, ...rows] = lines(unzip('confezioni_fornitura.csv'));
  if (!header!.equals(example[0]!)) throw new Error('Anagrafica AIFA: intestazioni diverse');
  const known = new Set(example.slice(1).map(aicOf));
  const added = rows.filter((r) => !known.has(aicOf(r)));
  const all = [...example, ...added];
  site.override(
    'aifa/farmaci/confezioni_fornitura.csv',
    Buffer.concat(all.flatMap((l) => [l, Buffer.from('\n')])),
  );
  console.log(
    `Anagrafica AIFA intera: ${added.length} confezioni oltre alle ${known.size} d'esempio`,
  );
}

const work = mkdtempSync(join(tmpdir(), 'mmg-dimostrazione-'));
try {
  const syncDir = join(work, 'dati-pubblici');
  const site = await serveExampleSite();
  useDemoDrugs(site);
  try {
    const run = await runSyncOnExample(site, syncDir);
    if (run.code !== 0)
      throw new Error(`sync sul sito d'esempio: uscita ${run.code}\n${run.output}`);
  } finally {
    await site.close();
  }

  const pg = await PGlite.create();
  // Le migrazioni come le applica runMigrations: in ordine, ognuna nella sua transazione, con la
  // tabella che ne tiene le impronte.
  await pg.exec(`create table if not exists schema_migrations (
    tag text primary key,
    sha256 text not null,
    applied_at timestamptz not null default now()
  )`);
  for (const m of readMigrations()) {
    await pg.transaction(async (tx) => {
      for (const statement of m.statements) await tx.exec(statement);
      await tx.query('insert into schema_migrations (tag, sha256) values ($1, $2)', [
        m.tag,
        m.sha256,
      ]);
    });
  }
  const db = drizzle(pg, { schema, casing: 'snake_case' }) as unknown as Database;
  const report = await importReferenceData({
    db,
    syncDir,
    transcriptionsDir: EXAMPLE_TRANSCRIPTIONS,
    mappings: loadMappings(),
    importedBy: 'dimostrazione nel browser (banche dati d’esempio)',
  });
  // Presidi e catalogo regionale: le trascrizioni del programma, copiate con chi le ha controllate.
  // La dimostrazione non ha sync: una cartella di sync vuota, perché i file d'esempio sono già
  // entrati sopra, e le schede copiate senza il PDF d'origine (fonte, chiave e impronta, D327), che
  // l'importazione cercherebbe nello stato di sync. Gli atti che modificano il catalogo partono dalla
  // versione prima della loro data e, alla stessa data del catalogo d'esempio, vince l'importazione
  // più recente.
  const unchecked = join(work, 'trascrizioni-da-controllare');
  const noSync = join(work, 'senza-sync');
  mkdirSync(noSync);
  writeFileSync(join(noSync, 'stato.json'), JSON.stringify({ versione: 1, file: {} }));
  for (const [dir, bases] of Object.entries(UNCHECKED_TRANSCRIPTIONS)) {
    mkdirSync(join(unchecked, dir), { recursive: true });
    for (const base of bases) {
      const root = transcriptionRoot(dir, base);
      const from = (ext: string) => join(root, dir, `${base}.${ext}`);
      cpSync(from('csv'), join(unchecked, dir, `${base}.csv`));
      const sheet = JSON.parse(readFileSync(from('json'), 'utf-8')) as Record<string, unknown>;
      delete sheet.altre_origini;
      writeFileSync(
        join(unchecked, dir, `${base}.json`),
        JSON.stringify({
          ...sheet,
          fonte: null,
          chiave: null,
          sha256_origine: null,
          controllato_da: DEMO_UNCHECKED,
        }),
      );
    }
  }
  report.push(
    ...(await importReferenceData({
      db,
      syncDir: noSync,
      transcriptionsDir: unchecked,
      mappings: loadMappings(),
      importedBy:
        'dimostrazione nel browser (presidi e note del nomenclatore del DPCM LEA, elenco delle malattie dell’art. 139 e catalogo regionale, da controllare)',
    })),
  );
  // I comuni immaginari dove nascono i pazienti inventati, nelle tabelle dell'INAIL (D318): senza,
  // il controllo fra codice fiscale e comune di nascita fermerebbe ogni certificato di infortunio.
  console.log(
    `Comuni immaginari nelle tabelle dell'INAIL: ${await addImaginaryInailTowns(db, 'dimostrazione nel browser (comuni immaginari dei pazienti inventati)')}`,
  );
  const refused = report.filter((r) => r.outcome !== 'importato' && r.outcome !== 'gia_importato');
  for (const r of report)
    console.log(`${r.file}: ${r.outcome}${r.rows ? `, ${r.rows} righe` : ''}`);
  if (refused.length)
    throw new Error(`Importazione non riuscita: ${refused.map((r) => r.file).join(', ')}`);
  // Per il caricamento nel browser: niente da ripulire dopo, tutto già scritto.
  await pg.exec('checkpoint');
  const dump = await pg.dumpDataDir('gzip');
  writeFileSync(dest, new Uint8Array(await dump.arrayBuffer()));
  console.log(`Database di partenza: ${dest}, ${(dump.size / 1e6).toFixed(1)} MB`);
  await pg.close();
} finally {
  rmSync(work, { recursive: true, force: true });
}
