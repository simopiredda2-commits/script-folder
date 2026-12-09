/**
 * Il programma per lo scanner con il servizio vero, in locale (D433): l'amministratore crea il
 * codice in Strumenti, il programma costruito (con lo scanner simulato) si abbina con il testo e
 * manda i suoi scanner, il medico chiede una scansione dagli allegati di una terapia, il programma
 * la prende, scansiona e manda il PDF; poi l'abbinamento tolto in Strumenti si cancella anche dal
 * PC. Database temporaneo e pazienti inventati; nessun sito esterno.
 *
 *   eval "$(scripts/scanner-locale.sh --env)" && (cd scanner && dotnet build App)
 *   pnpm --filter @mmg/api exec tsx test/e2e/scanner-programma.ts [PROGRAMMA]
 *
 * Vuole DATABASE_URL. PROGRAMMA è il programma costruito: per difetto quello di «dotnet build
 * App», in scanner/App/bin/Debug/net10.0/RID; anche quello di «dotnet publish».
 */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { therapy } from '../../src/db/schema';
import { createScenario, login } from '../helpers/scenario';
import { createTestDatabase } from '../helpers/test-db';

const root = resolve(import.meta.dirname, '../../../..');
const rid = `${{ win32: 'win', darwin: 'osx' }[process.platform as string] ?? 'linux'}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`;
const exe = resolve(
  process.argv[2] ??
    join(
      root,
      'scanner/App/bin/Debug/net10.0',
      rid,
      process.platform === 'win32' ? 'Scanner.exe' : 'Scanner',
    ),
);
if (!existsSync(exe)) {
  throw new Error(`Manca il programma costruito: ${exe}. Prima: (cd scanner && dotnet build App)`);
}

async function until<T>(
  what: string,
  check: () => Promise<T | false | null | undefined>,
  seconds = 60,
) {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Non è successo in tempo: ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

interface Pc {
  id: string;
  collegato: boolean;
  scanner: { id: string; lati: string[]; colori: string[]; dpi: number[] }[];
}

/** Le risposte della pagina locale del programma che la prova legge. */
interface Answer {
  nome?: string;
  abbinato?: boolean;
  abbinamento?: { abbinato: boolean; ultima: { riuscita: boolean; esito: string } | null };
}

const t = await createTestDatabase();
const s = await createScenario(t.db);
const dir = mkdtempSync(join(tmpdir(), 'scanner-programma-'));
let child: ChildProcess | undefined;
let local = '';
let token = '';
const call = async (path: string, body?: object) => {
  const r = await fetch(`${local}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Token': token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await r.json()) as Answer;
  if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(json)}`);
  return json;
};

try {
  await s.app.listen({ port: 0, host: '127.0.0.1' });
  const service = `http://127.0.0.1:${(s.app.server.address() as AddressInfo).port}`;
  const admin = await login(s, 'amministratore');
  const doctor = await login(s, 'titolare');
  const created = await s.app.inject({
    method: 'POST',
    url: '/api/amministrazione/scanner',
    headers: { cookie: admin },
    payload: { nome: 'PC della segreteria' },
  });
  assert.equal(created.statusCode, 201, created.body);
  const text = `${service}/abbina-scanner#${created.json<{ codice: string }>().codice}`;

  // Il programma, con lo scanner simulato e l'abbinamento in una cartella temporanea.
  const port = 53_100 + Math.floor(Math.random() * 800);
  local = `http://127.0.0.1:${port}`;
  child = spawn(exe, ['--simulatore', '--senza-browser', '--porta', String(port), '--dati', dir], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  await until(
    'il programma risponde',
    async () => (await fetch(`${local}/api/identita`).catch(() => null))?.ok,
  );
  token = /<meta name="codice" content="([^"]+)"/.exec(
    await (await fetch(`${local}/`)).text(),
  )![1]!;

  // Il testo si controlla, poi si abbina.
  const check = await call('/api/abbinamento/verifica', { testo: text });
  assert.equal(check.nome, 'PC della segreteria');
  const paired = await call('/api/abbinamento', { testo: text });
  assert.equal(paired.abbinato, true);
  assert.equal(paired.nome, 'PC della segreteria');
  assert.ok(existsSync(join(dir, 'abbinamento.json')));

  // Lo studio vede il PC collegato, con gli scanner simulati e le loro scelte.
  const pc = await until('il PC collegato con gli scanner', async () => {
    const r = await s.app.inject({
      method: 'GET',
      url: '/api/scanner',
      headers: { cookie: doctor },
    });
    return r
      .json<{ dispositivi: Pc[] }>()
      .dispositivi.find(
        (d) => d.collegato && d.scanner.some((x) => x.id === 'simulato-alimentatore'),
      );
  });
  const feeder = pc.scanner.find((x) => x.id === 'simulato-alimentatore')!;
  assert.deepEqual(feeder.lati, ['vetro', 'alimentatore', 'fronte-retro']);
  assert.deepEqual(feeder.dpi, [150, 200, 300, 600]);
  assert.deepEqual(pc.scanner.find((x) => x.id === 'simulato-vetro')!.lati, ['vetro']);

  // Il medico chiede la scansione dagli allegati di una terapia; il PDF arriva.
  const normal = (
    await t.db.select().from(therapy).where(eq(therapy.patientId, s.richPatient))
  ).find((x) => !x.reserved)!.id;
  const asked = await s.app.inject({
    method: 'POST',
    url: `/api/pazienti/${s.richPatient}/allegati-voce/scanner`,
    headers: { cookie: doctor },
    payload: {
      voce: { terapia: normal },
      dispositivo: pc.id,
      scanner: 'simulato-alimentatore',
      lato: 'fronte-retro',
      colori: 'grigi',
      dpi: 150,
    },
  });
  assert.equal(asked.statusCode, 201, asked.body);
  const scanId = asked.json<{ id: string }>().id;
  const arrived = await until('il documento dallo scanner', async () => {
    const v = (
      await s.app.inject({
        method: 'GET',
        url: `/api/scansioni-scanner/${scanId}`,
        headers: { cookie: doctor },
      })
    ).json<{ stato: string; pagine: number | null; errore: string | null }>();
    if (v.stato === 'non_riuscita' || v.stato === 'scaduta') throw new Error(JSON.stringify(v));
    return v.stato === 'arrivata' && v;
  });
  assert.equal(arrived.pagine, 6);
  const pdf = await s.app.inject({
    method: 'GET',
    url: `/api/pazienti/${s.richPatient}/allegati-voce/scanner/${scanId}`,
    headers: { cookie: doctor },
  });
  assert.equal(pdf.rawPayload.subarray(0, 5).toString(), '%PDF-');
  const last = await until(
    'l’esito nella pagina del programma',
    async () => (await call('/api/stato')).abbinamento!.ultima,
  );
  assert.equal(last.riuscita, true);
  assert.equal(last.esito, '6 pagine mandate alla cartella.');

  // L'abbinamento tolto in Strumenti si cancella anche dal PC, alla domanda successiva.
  const revoked = await s.app.inject({
    method: 'POST',
    url: `/api/amministrazione/scanner/${pc.id}/togli`,
    headers: { cookie: admin },
    payload: {},
  });
  assert.equal(revoked.statusCode, 200, revoked.body);
  await until(
    'il programma non più abbinato',
    async () => !(await call('/api/stato')).abbinamento!.abbinato,
    90,
  );
  assert.ok(!existsSync(join(dir, 'abbinamento.json')));
  console.log(
    '✓ Fatto: abbinamento con il testo, scanner nella cartella, scansione di 6 pagine arrivata, abbinamento tolto anche dal PC.',
  );
} finally {
  if (child) {
    await call('/api/chiudi', {}).catch(() => child?.kill());
    await new Promise((r) => (child!.exitCode === null ? child!.once('exit', r) : r(null)));
  }
  await s.app.close();
  await t.drop();
  rmSync(dir, { recursive: true, force: true });
}
