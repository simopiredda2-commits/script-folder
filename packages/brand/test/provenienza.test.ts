import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { licenseAllowed } from './licenze';
import { repoRoot } from './nome-prodotto';

/**
 * Regola 2 (sviluppo indipendente) e registro `docs/provenienze.md`: ogni immagine, documento o
 * archivio nel repository ha una provenienza dichiarata e controllata qui. Una schermata o un
 * manuale di un altro programma non può entrare senza che questa prova diventi rossa. Come la
 * regola 6, è un controllo su tutto il repository.
 */
const MEDIA =
  /\.(png|jpe?g|gif|webp|bmp|tiff?|heic|heif|avif|ico|svg|pdf|docx?|xlsx?|pptx?|od[tsp]|rtf|zip|7z|rar|tar|gz|tgz|mp4|mov|webm|mp3|wav|traineddata)$/i;

const read = (rel: string) => readFileSync(join(repoRoot, rel), 'utf-8');

/** File del repository: quelli tracciati e quelli nuovi non ignorati. */
function repositoryFiles(): string[] {
  const out = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {
      cwd: repoRoot,
      encoding: 'utf-8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return [...new Set(out.split('\0').filter(Boolean))];
}

/** Le schermate che fotografa il nostro programma, con pazienti inventati. */
function screenshotNames(): Set<string> {
  const src = read('apps/api/test/e2e/schermate.ts');
  return new Set([...src.matchAll(/'(\d{2,3}-[a-z0-9-]+)'/g)].map((m) => `${m[1]}.png`));
}

/**
 * I file del sito d'esempio che `fixtures/banche-dati/genera.py` scrive, con dati inventati, e
 * quelli che scrivono i generatori dei pacchetti regionali (`fixtures/banche-dati/regions/<chiave>/
 * genera.py`, D303).
 */
function exampleFiles(): Set<string> {
  const regions = join(repoRoot, 'fixtures/banche-dati/regions');
  const generators = [
    'fixtures/banche-dati/genera.py',
    ...(existsSync(regions) ? readdirSync(regions).sort() : [])
      .map((k) => `fixtures/banche-dati/regions/${k}/genera.py`)
      .filter((f) => existsSync(join(repoRoot, f))),
  ];
  return new Set(
    generators.flatMap((g) => [...read(g).matchAll(/"([^"/]+\.(?:pdf|xlsx))"/g)].map((m) => m[1]!)),
  );
}

/** Estratti dei dati aperti AIFA per la dimostrazione (D256), con le impronte dei contenuti. */
const DEMO_AIFA = 'apps/demo/dati/aifa/';

/** I file compressi di `apps/demo/dati/aifa/SHA256SUMS`, con l'impronta del contenuto. */
function demoAifaSums(): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of read(`${DEMO_AIFA}SHA256SUMS`).split('\n')) {
    const [hash, name] = line.trim().split(/\s+/);
    if (hash && name && !name.startsWith('origine:')) sums.set(`${name}.gz`, hash);
  }
  return sums;
}
const DEMO_AIFA_SUMS = demoAifaSums();

/** I nomi dei file di un `SHA256SUMS`. */
const namesIn = (sums: string) =>
  new Set(
    read(sums)
      .split('\n')
      .map((line) => /^[0-9a-f]{64} [ *](.+)$/.exec(line.trim())?.[1])
      .filter((name): name is string => Boolean(name)),
  );

/** File ufficiali dell'INAIL copiati senza modifiche (D318, D319), con l'impronta in SHA256SUMS. */
const INAIL_OFFICIAL = 'packages/integrations/inail-ufficiale/';
const INAIL_OFFICIAL_NAMES = namesIn(`${INAIL_OFFICIAL}SHA256SUMS`);

/**
 * Moduli ufficiali degli enti su cui si stampano i certificati di alcuni modelli (D321), copiati
 * senza modifiche, con l'impronta in SHA256SUMS.
 */
const OFFICIAL_FORMS = 'apps/api/modelli/moduli/';
const OFFICIAL_FORMS_NAMES = namesIn(`${OFFICIAL_FORMS}SHA256SUMS`);

/**
 * Moduli di una regione nel suo pacchetto (regola 9), mandati da Simone (D448), copiati senza
 * modifiche: valgono solo se il contenuto ha l'impronta del `SHA256SUMS` della loro cartella.
 */
const REGION_FORMS = /^packages\/regions\/([a-z0-9-]+)\/data\/moduli\/([^/]+)$/;
function regionFormSum(key: string, name: string): string | undefined {
  const sums = join(repoRoot, `packages/regions/${key}/data/moduli/SHA256SUMS`);
  if (!existsSync(sums)) return undefined;
  for (const line of readFileSync(sums, 'utf-8').split('\n')) {
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(line.trim());
    if (m && m[2] === name) return m[1];
  }
  return undefined;
}

/**
 * Le immagini inventate delle prove nel browser, disegnate da noi (`genera.ts`), con l'impronta:
 * un'immagine cambiata, o un'altra messa al suo posto, non ha provenienza (D371).
 */
const TEST_IMAGES = 'apps/api/test/e2e/immagini/';
const TEST_IMAGES_SUMS = new Map(
  read(`${TEST_IMAGES}SHA256SUMS`)
    .split('\n')
    .map((line) => /^([0-9a-f]{64}) [ *](.+)$/.exec(line.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => [m[2]!, m[1]!] as const),
);

/** Il modello italiano del riconoscimento del testo, copiato senza modifiche (D370). */
const OCR_MODEL = 'apps/web/ocr/';
const OCR_MODEL_SUMS = new Map(
  read(`${OCR_MODEL}SHA256SUMS`)
    .split('\n')
    .map((line) => /^([0-9a-f]{64}) [ *](.+)$/.exec(line.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => [m[2]!, m[1]!] as const),
);

/** Da dove viene un file; `null` se non ha una provenienza dichiarata. */
function originOf(path: string, shots: Set<string>, examples: Set<string>): string | null {
  if (path.startsWith('docs/schermate/') && shots.has(path.slice('docs/schermate/'.length)))
    return 'schermata del nostro programma (apps/api/test/e2e/schermate.ts)';
  if (path.startsWith('fixtures/banche-dati/sito/') && examples.has(basename(path)))
    return 'file inventato (fixtures/banche-dati/genera.py)';
  if (path.startsWith('packages/brand/assets/') && path.endsWith('.svg'))
    return 'marchi (packages/brand: SHA256SUMS o genera-proposte-logo.ts)';
  if (path === 'apps/web/public/favicon.svg')
    return 'segno del logo (packages/brand/scripts/genera-proposte-logo.ts)';
  if (path.startsWith(DEMO_AIFA) && DEMO_AIFA_SUMS.has(path.slice(DEMO_AIFA.length)))
    return 'dati aperti AIFA, CC BY 4.0 (apps/demo/dati/aifa/LEGGIMI.md)';
  if (
    path.startsWith(INAIL_OFFICIAL) &&
    INAIL_OFFICIAL_NAMES.has(path.slice(INAIL_OFFICIAL.length))
  )
    return 'file ufficiale dell’INAIL (packages/integrations/inail-ufficiale/README.md)';
  if (
    path.startsWith(OFFICIAL_FORMS) &&
    OFFICIAL_FORMS_NAMES.has(path.slice(OFFICIAL_FORMS.length))
  )
    return 'modulo ufficiale di un ente (apps/api/modelli/moduli/LEGGIMI.md)';
  const regionForm = REGION_FORMS.exec(path);
  if (
    regionForm &&
    regionFormSum(regionForm[1]!, regionForm[2]!) ===
      createHash('sha256')
        .update(readFileSync(join(repoRoot, path)))
        .digest('hex')
  )
    return `modulo di una regione (packages/regions/${regionForm[1]}/data/moduli/LEGGIMI.md)`;
  if (path.startsWith(OCR_MODEL) && OCR_MODEL_SUMS.has(path.slice(OCR_MODEL.length)))
    return 'modello del riconoscimento del testo, Apache-2.0 (apps/web/ocr/LEGGIMI.md)';
  if (
    path.startsWith(TEST_IMAGES) &&
    TEST_IMAGES_SUMS.get(path.slice(TEST_IMAGES.length)) ===
      createHash('sha256')
        .update(readFileSync(join(repoRoot, path)))
        .digest('hex')
  )
    return 'immagine inventata per le prove (apps/api/test/e2e/immagini/LEGGIMI.md)';
  return null;
}

/**
 * Il programma di cartella che lo studio usa oggi (regola 2): il suo nome e il suo indirizzo non
 * compaiono mai nel codice. L'espressione è scritta in modo che questo file non li contenga.
 */
const OTHER_SOFTWARE = /evo[l]us|next\s*(?:²|2)(?!\d)|next[m]mg/i;
const CODE_ROOTS = ['apps/', 'packages/', 'sync/', 'fixtures/', 'scripts/', 'scanner/', '.github/'];

/**
 * Copie di file di terzi, identiche agli originali: non le scriviamo noi. Nel dizionario LOINC del
 * Ministero una descrizione in inglese (99550-6, «nei prossimi due mesi») ha la parola inglese per
 * «prossimi» seguita da un 2, che l'espressione prende per il nome dell'altro programma (D310). Si
 * salta solo finché il contenuto ha l'impronta dell'originale: un file cambiato si controlla come
 * gli altri.
 */
const THIRD_PARTY_COPIES: ReadonlyMap<string, string> = new Map([
  [
    'packages/integrations/fse-ufficiale/loinc/2.16.840.1.113883.6.1.csv',
    'c3d778a1d44f256e484613b58e69f12931a5e165dd318c0071107d54766d3ea5',
  ],
]);

/** Righe del codice che nominano l'altro programma. */
function otherSoftwareMentions(
  files: string[],
  copies: ReadonlyMap<string, string> = THIRD_PARTY_COPIES,
): string[] {
  const out: string[] = [];
  for (const f of files) {
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(repoRoot, f));
    } catch {
      continue; // file tracciato ma cancellato nella copia di lavoro
    }
    if (copies.get(f) === createHash('sha256').update(bytes).digest('hex')) continue;
    const text = bytes.toString('utf8');
    text.split('\n').forEach((line, i) => {
      if (OTHER_SOFTWARE.test(line)) out.push(`${f}:${i + 1}`);
    });
  }
  return out;
}

describe('provenienza dei file (regola 2)', () => {
  // Legge tutti i file del repository: da sola dura meno di un secondo, ma con le prove pesanti in
  // parallelo (chiavi RSA, firme, XSD) ha superato i 5 secondi di difetto due volte, l'1/12/2026.
  it(
    'nel codice nessun riferimento al programma di cartella usato oggi dallo studio',
    {
      timeout: 30_000,
    },
    () => {
      const code = repositoryFiles().filter(
        (f) => CODE_ROOTS.some((r) => f.startsWith(r)) && !MEDIA.test(f),
      );
      expect(code.length).toBeGreaterThan(100);
      expect(otherSoftwareMentions(code)).toEqual([]);
      // La copia del Ministero si salta solo perché è identica all'originale: senza l'eccezione
      // la sua riga si vede (D310).
      const copies = [...THIRD_PARTY_COPIES.keys()];
      expect(otherSoftwareMentions(copies, new Map())).toEqual([`${copies[0]}:108834`]);
      // La ricerca funziona: trova il nome scritto in qualunque modo.
      expect(OTHER_SOFTWARE.test(['Evo', 'lus Next', '\u00b2'].join(''))).toBe(true);
      expect(OTHER_SOFTWARE.test(['ne', 'xt2'].join(''))).toBe(true);
      expect(OTHER_SOFTWARE.test('const next = 3;')).toBe(false);
    },
  );

  it('immagini, documenti e archivi: solo con una provenienza dichiarata', () => {
    const shots = screenshotNames();
    const examples = exampleFiles();
    const media = repositoryFiles().filter((f) => MEDIA.test(f));
    const unknown = media.filter((f) => !originOf(f, shots, examples));
    expect(
      unknown,
      `File senza provenienza dichiarata (vedi docs/provenienze.md):\n${unknown.join('\n')}`,
    ).toEqual([]);
    // La ricerca funziona: trova le schermate e i file d'esempio che ci sono.
    expect(media.some((f) => f.startsWith('docs/schermate/'))).toBe(true);
    expect(media.some((f) => f.startsWith('fixtures/banche-dati/sito/'))).toBe(true);
  });

  it('il controllo funziona: una schermata o un manuale estranei sono rifiutati', () => {
    const shots = screenshotNames();
    const examples = exampleFiles();
    expect(originOf('docs/schermate/02-oggi.png', shots, examples)).not.toBeNull();
    expect(originOf('docs/schermate/schermata-di-un-altro-programma.png', shots, examples)).toBe(
      null,
    );
    expect(originOf('docs/manuale.pdf', shots, examples)).toBeNull();
    expect(originOf('fixtures/banche-dati/sito/manuale.pdf', shots, examples)).toBeNull();
    expect(originOf('apps/web/public/immagine.png', shots, examples)).toBeNull();
    expect(originOf('apps/demo/dati/aifa/altro.csv.gz', shots, examples)).toBeNull();
    expect(
      originOf(
        'packages/integrations/inail-ufficiale/20260513-CMI-CodificaErrori_v1.5.xlsx',
        shots,
        examples,
      ),
    ).not.toBeNull();
    expect(
      originOf('packages/integrations/inail-ufficiale/altro.xlsx', shots, examples),
    ).toBeNull();
    expect(
      originOf('apps/api/modelli/moduli/Mod-500-Prest econ Medico.pdf', shots, examples),
    ).not.toBeNull();
    expect(originOf('apps/api/modelli/moduli/altro-modulo.pdf', shots, examples)).toBeNull();
    expect(originOf('apps/api/modelli/Mod-500-Prest econ Medico.pdf', shots, examples)).toBeNull();
    expect(originOf('apps/web/ocr/ita.traineddata', shots, examples)).not.toBeNull();
    expect(originOf('apps/web/ocr/eng.traineddata', shots, examples)).toBeNull();
    expect(originOf('apps/web/ita.traineddata', shots, examples)).toBeNull();
  });

  it('modello del riconoscimento del testo: i file hanno l’impronta di SHA256SUMS (D370)', () => {
    expect([...OCR_MODEL_SUMS.keys()].sort()).toEqual(['LICENSE', 'ita.traineddata']);
    for (const [file, hash] of OCR_MODEL_SUMS) {
      const content = readFileSync(join(repoRoot, OCR_MODEL, file));
      expect(createHash('sha256').update(content).digest('hex'), file).toBe(hash);
    }
  });

  it('estratti AIFA della dimostrazione: il contenuto ha l’impronta di SHA256SUMS (D256)', () => {
    expect(DEMO_AIFA_SUMS.size).toBe(3);
    for (const [file, hash] of DEMO_AIFA_SUMS) {
      const content = gunzipSync(readFileSync(join(repoRoot, DEMO_AIFA, file)));
      expect(createHash('sha256').update(content).digest('hex'), file).toBe(hash);
    }
  });

  it('dipendenze di produzione: solo licenze permissive', { timeout: 120_000 }, () => {
    const out = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
      cwd: repoRoot,
      encoding: 'utf-8',
      maxBuffer: 64 * 1024 * 1024,
    });
    const byLicense = JSON.parse(out) as Record<string, { name: string }[]>;
    const refused = Object.entries(byLicense)
      .filter(([license]) => !licenseAllowed(license))
      .map(([license, list]) => `${license}: ${list.map((p) => p.name).join(', ')}`);
    expect(refused, 'Dipendenze con una licenza non ammessa').toEqual([]);
    expect(Object.keys(byLicense).length).toBeGreaterThan(0);
    expect(licenseAllowed('(MIT AND Zlib)')).toBe(true);
    expect(licenseAllowed('GPL-3.0-only')).toBe(false);
    expect(licenseAllowed('(MIT OR GPL-3.0-only)')).toBe(false);
  });
});
