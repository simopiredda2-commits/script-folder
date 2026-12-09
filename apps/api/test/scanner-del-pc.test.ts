import { readFileSync } from 'node:fs';
import { SCANNER_COLORS, SCANNER_DEFAULT_DPI, SCANNER_DPI, SCANNER_SIDES } from '@mmg/domain';
import { eq, sql } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  attachment,
  scannerDevice,
  scannerScan,
  scannerScanContent,
  therapy,
} from '../src/db/schema';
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

/** Un PDF vero, di tante pagine, come lo fa il programma per lo scanner. */
async function pdfOf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([595, 842]);
  return Buffer.from(await doc.save());
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Gli scanner che il programma dice di aver trovato: uno con le scelte, uno senza. */
const SCANNERS = [
  {
    id: 'wia:1',
    nome: 'Scanner della segreteria',
    driver: 'wia',
    lati: ['vetro', 'alimentatore'],
    colori: ['colori', 'grigi'],
    dpi: [150, 300],
    note: true,
  },
  {
    id: 'twain:2',
    nome: 'Scanner del medico',
    driver: 'twain',
    lati: [],
    colori: [],
    dpi: [],
    note: false,
  },
];

interface Paired {
  dispositivo: string;
  nome: string;
  studio: string;
  credenziale: string;
}
interface Scan {
  id: string;
  stato: string;
  dispositivo: string;
  scanner: string;
}
interface Request {
  id: string;
  scanner: string;
  lato: string;
  colori: string;
  dpi: number;
}

/**
 * Lo scanner del PC (D378, D419, D432, D433): l'amministratore chiede il codice per un PC; il
 * programma si abbina una volta e riceve la sua credenziale; aspetta le richieste con domande che
 * restano aperte; chi allega sceglie PC, scanner e scelte negli allegati della voce; il programma
 * prende la richiesta una volta sola e manda il PDF o l'errore; il documento aspetta chi l'ha
 * chiesto, come quello dal telefono. Il programma non riceve niente della cartella.
 */
describe('Scanner del PC (D433)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let colleague: string;
  let secretary: string;
  let admin: string;
  let patientId: string;
  let normal: string;
  let reserved: string;
  let pc: Paired;

  const relogin = async () => {
    // Uno per volta: ogni accesso sposta l'orologio per il suo codice.
    doctor = await login(s, 'titolare');
    colleague = await login(s, 'collega');
    secretary = await login(s, 'segreteria');
    admin = await login(s, 'amministratore');
  };

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    await relogin();
    patientId = s.richPatient;
    const therapies = await t.db.select().from(therapy).where(eq(therapy.patientId, patientId));
    normal = therapies.find((x) => !x.reserved)!.id;
    reserved = therapies.find((x) => x.reserved)!.id;
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const newCode = (cookie: string, nome = 'PC della segreteria') =>
    s.app.inject({
      method: 'POST',
      url: '/api/amministrazione/scanner',
      headers: { cookie },
      payload: { nome },
    });
  const adminList = async () =>
    (
      await s.app.inject({
        method: 'GET',
        url: '/api/amministrazione/scanner',
        headers: { cookie: admin },
      })
    ).json<{ dispositivi: Record<string, unknown>[] }>().dispositivi;
  const revoke = (cookie: string, id: string) =>
    s.app.inject({
      method: 'POST',
      url: `/api/amministrazione/scanner/${id}/togli`,
      headers: { cookie },
      payload: {},
    });
  const program = (url: string, payload: object, credential?: string) =>
    s.app.inject({
      method: 'POST',
      url: `/api/programma-scanner/${url}`,
      headers: credential ? { authorization: `Bearer ${credential}` } : {},
      payload,
    });
  const pairWith = (codice: string) =>
    program('abbinamento', {
      codice,
      computer: 'PC-SEGRETERIA',
      sistema: 'Windows 11',
      versione: '1.0.0',
    });
  const pairNew = async (nome: string) => {
    const { codice } = (await newCode(admin, nome)).json<{ codice: string }>();
    return (await pairWith(codice)).json<Paired>();
  };
  const wait = (credential: string, payload: object = { secondi: 0 }) =>
    program('attesa', payload, credential);
  const take = async (credential = pc.credenziale) =>
    (await wait(credential)).json<{ richiesta: Request | null }>().richiesta;
  const upload = (requestId: string, bytes: Buffer, credential = pc.credenziale) =>
    program(
      `richieste/${requestId}/documento`,
      { contenuto: bytes.toString('base64') },
      credential,
    );
  const fail = (requestId: string, codice = 'carta', credential = pc.credenziale) =>
    program(
      `richieste/${requestId}/errore`,
      { codice, messaggio: 'Manca la carta nell’alimentatore' },
      credential,
    );
  const base = () => `/api/pazienti/${patientId}/allegati-voce`;
  const ask = (cookie: string, extra: object = {}) =>
    s.app.inject({
      method: 'POST',
      url: `${base()}/scanner`,
      headers: { cookie },
      payload: {
        voce: { terapia: normal },
        dispositivo: pc.dispositivo,
        scanner: 'wia:1',
        lato: 'vetro',
        colori: 'colori',
        dpi: 300,
        ...extra,
      },
    });
  const poll = (cookie: string, id: string) =>
    s.app.inject({ method: 'GET', url: `/api/scansioni-scanner/${id}`, headers: { cookie } });
  const confirm = (cookie: string, id: string, nome = 'Referto dello specialista') =>
    s.app.inject({
      method: 'POST',
      url: `${base()}/scanner/${id}/conferma`,
      headers: { cookie },
      payload: { nome },
    });
  const discard = (cookie: string, id: string) =>
    s.app.inject({
      method: 'POST',
      url: `${base()}/scanner/${id}/scarta`,
      headers: { cookie },
      payload: {},
    });
  const listing = async (cookie: string) =>
    (
      await s.app.inject({
        method: 'GET',
        url: `${base()}?terapia=${normal}`,
        headers: { cookie },
      })
    ).json<{
      allegati: { id: string; nome: string }[];
      scansioniScanner: { id: string; stato: string }[];
    }>();

  it('il codice per un PC lo chiede l’amministratore: vale dieci minuti, una volta sola', async () => {
    expect((await newCode(doctor)).statusCode).toBe(403);
    const refused = await t.db.select().from(accessLog).where(eq(accessLog.outcome, 'negato'));
    expect(refused.map((r) => r.details)).toContainEqual(
      expect.objectContaining({ area: 'scanner', azione: 'codice', permesso: 'admin.scanners' }),
    );

    const res = await newCode(admin);
    expect(res.statusCode).toBe(201);
    const c = res.json<{ id: string; codice: string; scade: string }>();
    expect(c.codice).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(c.scade).getTime() - s.clock.now().getTime()).toBe(10 * 60_000);
    const [row] = await t.db.select().from(scannerDevice).where(eq(scannerDevice.id, c.id));
    expect(row!.pairingHash).not.toContain(c.codice);
    expect(await adminList()).toContainEqual(
      expect.objectContaining({ id: c.id, stato: 'in_attesa', codiceScade: c.scade }),
    );

    // Prima dell'abbinamento il programma mostra lo studio e il nome del PC.
    const check = await program('abbinamento/verifica', { codice: c.codice });
    expect(check.statusCode).toBe(200);
    expect(check.json()).toMatchObject({ nome: 'PC della segreteria', scade: c.scade });
    expect((await program('abbinamento/verifica', { codice: 'A'.repeat(43) })).statusCode).toBe(
      410,
    );

    const paired = await pairWith(c.codice);
    expect(paired.statusCode).toBe(201);
    pc = paired.json<Paired>();
    expect(pc.dispositivo).toBe(c.id);
    expect(pc.credenziale).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pc.studio).toBe(check.json<{ studio: string }>().studio);
    // Il codice si usa una volta sola.
    expect((await pairWith(c.codice)).statusCode).toBe(410);
    expect((await program('abbinamento/verifica', { codice: c.codice })).statusCode).toBe(410);
    const [after] = await t.db.select().from(scannerDevice).where(eq(scannerDevice.id, c.id));
    expect(after!.secretHash).not.toContain(pc.credenziale);
    expect(await adminList()).toContainEqual(
      expect.objectContaining({
        id: c.id,
        stato: 'abbinato',
        computer: 'PC-SEGRETERIA',
        sistema: 'Windows 11',
        versione: '1.0.0',
        collegato: true,
      }),
    );
  });

  it('il programma dice che c’è e quali scanner ha; chi allega li vede', async () => {
    const res = await wait(pc.credenziale, { scanner: SCANNERS, secondi: 0 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ richiesta: null });
    const use = await s.app.inject({
      method: 'GET',
      url: '/api/scanner',
      headers: { cookie: secretary },
    });
    expect(use.json<{ dispositivi: unknown[] }>().dispositivi).toContainEqual(
      expect.objectContaining({ id: pc.dispositivo, collegato: true, scanner: SCANNERS }),
    );
    // Senza la credenziale, o con una inventata, il programma non è abbinato.
    expect((await program('attesa', { secondi: 0 })).statusCode).toBe(401);
    expect((await wait('A'.repeat(43))).statusCode).toBe(401);
    expect((await wait(pc.credenziale, { secondi: 26 })).statusCode).toBe(400);
  });

  it('la richiesta va al programma con lo scanner e le scelte; torna il PDF', async () => {
    const res = await ask(doctor);
    expect(res.statusCode, res.body).toBe(201);
    const scan = res.json<Scan>();
    expect(scan).toMatchObject({
      stato: 'attesa',
      dispositivo: 'PC della segreteria',
      scanner: 'Scanner della segreteria',
    });
    const r = (await take())!;
    // Il programma riceve lo scanner e le scelte, niente della cartella.
    expect(Object.keys(r).sort()).toEqual(
      [
        'colori',
        'dpi',
        'id',
        'lato',
        'megabyteMassimi',
        'nomeScanner',
        'pagineMassime',
        'scadenza',
        'scanner',
      ].sort(),
    );
    expect(r).toMatchObject({ id: scan.id, scanner: 'wia:1', lato: 'vetro', dpi: 300 });
    // Presa una volta sola.
    expect(await take()).toBeNull();
    expect((await poll(doctor, scan.id)).json()).toMatchObject({ stato: 'in_corso' });

    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    expect((await upload(r.id, jpeg)).json()).toEqual({
      errore: 'Dallo scanner arriva solo un PDF',
    });
    expect((await upload(r.id, Buffer.from('%PDF-1.7\nrotto\n'))).json()).toEqual({
      errore: 'Il PDF non si legge',
    });
    expect((await upload(r.id, await pdfOf(101))).json()).toEqual({
      errore: 'Al più 100 pagine per volta',
    });
    const doc = await pdfOf(2);
    const ok = await upload(r.id, doc);
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toEqual({ pagine: 2 });
    expect((await upload(r.id, doc)).statusCode).toBe(409);
    expect((await poll(doctor, scan.id)).json()).toMatchObject({
      stato: 'arrivata',
      pagine: 2,
      dimensione: doc.length,
    });
    expect((await listing(doctor)).scansioniScanner).toContainEqual(
      expect.objectContaining({ id: scan.id, stato: 'arrivata' }),
    );

    // Solo chi l'ha chiesta vede il documento.
    expect((await poll(secretary, scan.id)).statusCode).toBe(404);
    const other = await s.app.inject({
      method: 'GET',
      url: `${base()}/scanner/${scan.id}`,
      headers: { cookie: secretary },
    });
    expect(other.statusCode).toBe(404);
    expect((await listing(secretary)).scansioniScanner).toEqual([]);
    const file = await s.app.inject({
      method: 'GET',
      url: `${base()}/scanner/${scan.id}`,
      headers: { cookie: doctor },
    });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-security-policy']).toBe('sandbox');
    expect(file.rawPayload.equals(doc)).toBe(true);

    const conf = await confirm(doctor, scan.id, 'Lettera della cardiologia');
    expect(conf.statusCode).toBe(201);
    const { allegato } = conf.json<{ allegato: string }>();
    const [a] = await t.db.select().from(attachment).where(eq(attachment.id, allegato));
    expect(a).toMatchObject({
      therapyId: normal,
      filename: 'Lettera della cardiologia',
      mediaType: 'application/pdf',
      sizeBytes: doc.length,
    });
    expect(
      await t.db.select().from(scannerScanContent).where(eq(scannerScanContent.scanId, scan.id)),
    ).toEqual([]);
    expect((await poll(doctor, scan.id)).json()).toMatchObject({ stato: 'confermata' });
    expect((await confirm(doctor, scan.id)).statusCode).toBe(409);
    const actions = (
      await t.db
        .select({ action: accessLog.action })
        .from(accessLog)
        .where(eq(accessLog.patientId, patientId))
    ).map((x) => x.action);
    for (const x of ['scansione_scanner', 'lettura_scansione_scanner', 'scansione_confermata'])
      expect(actions).toContain(x);
  });

  it('si chiede solo a un PC collegato, uno scanner trovato, le scelte che offre', async () => {
    expect((await ask(doctor, { lato: 'fronte-retro' })).json()).toEqual({
      errore: 'Questo scanner non offre il lato scelto',
    });
    expect((await ask(doctor, { colori: 'bianco-e-nero' })).statusCode).toBe(400);
    expect((await ask(doctor, { dpi: 600 })).statusCode).toBe(400);
    expect((await ask(doctor, { dpi: 250 })).statusCode).toBe(400);
    expect((await ask(doctor, { scanner: 'wia:9' })).statusCode).toBe(409);
    expect((await ask(doctor, { dispositivo: crypto.randomUUID() })).statusCode).toBe(404);
    // Lo scanner che non dice le sue scelte le accetta tutte: le controlla il programma.
    const free = await ask(doctor, { scanner: 'twain:2', lato: 'fronte-retro', dpi: 600 });
    expect(free.statusCode).toBe(201);
    expect((await discard(doctor, free.json<Scan>().id)).statusCode).toBe(200);
    // Il PC che non si fa sentire da più di 70 secondi non è collegato.
    s.clock.advance(71_000);
    expect((await ask(doctor)).json<{ errore: string }>().errore).toMatch(/non è collegato/);
    await take();
    const again = await ask(doctor);
    expect(again.statusCode).toBe(201);
    expect((await discard(doctor, again.json<Scan>().id)).statusCode).toBe(200);
    // Annullata prima che il programma la prenda: non la riceve.
    expect(await take()).toBeNull();
  });

  it('il programma che aspetta riceve la richiesta subito', async () => {
    const pending = wait(pc.credenziale, { secondi: 10 });
    await pause(300);
    const t0 = Date.now();
    const scan = (await ask(doctor)).json<Scan>();
    const res = await pending;
    expect(res.json<{ richiesta: Request }>().richiesta.id).toBe(scan.id);
    expect(Date.now() - t0).toBeLessThan(1500);
    expect((await discard(doctor, scan.id)).statusCode).toBe(200);
  });

  it('la richiesta non presa in due minuti scade', async () => {
    const scan = (await ask(doctor)).json<Scan>();
    s.clock.advance(121_000);
    expect(await take()).toBeNull();
    expect((await poll(doctor, scan.id)).json()).toMatchObject({ stato: 'scaduta' });
    expect((await listing(doctor)).scansioniScanner.map((x) => x.id)).not.toContain(scan.id);
    expect((await confirm(doctor, scan.id)).json()).toEqual({
      errore: 'Il documento non è ancora arrivato dallo scanner',
    });
    expect((await discard(doctor, scan.id)).statusCode).toBe(200);
  });

  it('la scansione non riuscita torna con il messaggio del programma', async () => {
    const scan = (await ask(doctor)).json<Scan>();
    const r = (await take())!;
    expect((await fail(r.id, 'Carta!')).statusCode).toBe(400);
    const res = await fail(r.id);
    expect(res.statusCode).toBe(200);
    expect((await poll(doctor, scan.id)).json()).toMatchObject({
      stato: 'non_riuscita',
      errore: { codice: 'carta', messaggio: 'Manca la carta nell’alimentatore' },
    });
    expect((await fail(r.id)).statusCode).toBe(409);
    expect((await upload(r.id, await pdfOf(1))).statusCode).toBe(409);
    expect((await listing(doctor)).scansioniScanner.map((x) => x.id)).not.toContain(scan.id);
    expect((await discard(doctor, scan.id)).statusCode).toBe(200);
  });

  it('chi l’ha chiesta la annulla: il documento mandato dopo è rifiutato', async () => {
    const scan = (await ask(doctor)).json<Scan>();
    const r = (await take())!;
    expect((await discard(doctor, scan.id)).statusCode).toBe(200);
    expect((await upload(r.id, await pdfOf(1))).json()).toEqual({
      errore: 'La richiesta è stata annullata da chi l’aveva fatta',
    });
    // Un altro PC non manda il documento di questa richiesta.
    const other = await pairNew('PC dell’ambulatorio');
    expect((await upload(r.id, await pdfOf(1), other.credenziale)).statusCode).toBe(404);
  });

  it('dieci minuti dopo la presa il documento non si manda più', async () => {
    const scan = (await ask(doctor)).json<Scan>();
    const r = (await take())!;
    s.clock.advance(10 * 60_000 + 1000);
    // Dieci minuti senza far niente bloccano la sessione: si rientra.
    await relogin();
    expect((await upload(r.id, await pdfOf(1))).json()).toEqual({
      errore: 'Il tempo per mandare il documento è finito',
    });
    expect((await poll(doctor, scan.id)).json()).toMatchObject({ stato: 'scaduta' });
    expect((await discard(doctor, scan.id)).statusCode).toBe(200);
  });

  it('la segreteria scansiona, ma non sulla terapia riservata', async () => {
    await take();
    expect((await ask(secretary, { voce: { terapia: reserved } })).statusCode).toBe(404);
    const scan = (await ask(secretary)).json<Scan>();
    const r = (await take())!;
    await upload(r.id, await pdfOf(1));
    expect((await confirm(secretary, scan.id, 'Referto portato dal paziente')).statusCode).toBe(
      201,
    );
    expect((await listing(doctor)).allegati.map((x) => x.nome)).toContain(
      'Referto portato dal paziente',
    );
    expect((await ask(colleague)).statusCode).toBe(403);
  });

  it('tolto l’abbinamento, il programma non riceve più niente', async () => {
    const other = await pairNew('PC del sostituto');
    await wait(other.credenziale, { scanner: SCANNERS, secondi: 0 });
    expect((await revoke(doctor, other.dispositivo)).statusCode).toBe(403);
    expect((await revoke(admin, other.dispositivo)).statusCode).toBe(200);
    expect((await revoke(admin, other.dispositivo)).statusCode).toBe(404);
    expect((await wait(other.credenziale)).json<{ errore: string }>().errore).toMatch(
      /non è abbinato/,
    );
    expect((await ask(doctor, { dispositivo: other.dispositivo })).statusCode).toBe(404);
    expect((await adminList()).map((d) => d.id)).not.toContain(other.dispositivo);
    // Il codice non ancora usato si annulla allo stesso modo.
    const code = (await newCode(admin, 'PC nuovo')).json<{ id: string; codice: string }>();
    expect((await revoke(admin, code.id)).statusCode).toBe(200);
    expect((await pairWith(code.codice)).statusCode).toBe(410);
    // Il programma toglie da sé il suo abbinamento.
    const self = await pairNew('PC della sala d’attesa');
    expect((await program('togli', {}, self.credenziale)).statusCode).toBe(200);
    expect((await wait(self.credenziale)).statusCode).toBe(401);
  });

  it('il database tiene abbinamenti e richieste e toglie il file solo alla fine', async () => {
    await rejectsWith(
      t.db.update(scannerDevice).set({ name: 'altro' }).where(eq(scannerDevice.id, pc.dispositivo)),
      /non si modifica/,
    );
    await rejectsWith(
      t.db.delete(scannerDevice).where(eq(scannerDevice.id, pc.dispositivo)),
      /non si cancella/,
    );
    const code = (await newCode(admin, 'PC tardivo')).json<{ id: string; scade: string }>();
    await rejectsWith(
      t.db
        .update(scannerDevice)
        .set({ pairedAt: new Date(Date.parse(code.scade) + 1000), secretHash: 'x' })
        .where(eq(scannerDevice.id, code.id)),
      /scaduto/,
    );
    await revoke(admin, code.id);
    await rejectsWith(
      t.db
        .update(scannerDevice)
        .set({ pairedAt: new Date(Date.parse(code.scade) - 1000), secretHash: 'y' })
        .where(eq(scannerDevice.id, code.id)),
      /tolto/,
    );

    await take();
    const scan = (await ask(doctor)).json<Scan>();
    await rejectsWith(
      t.db.update(scannerScan).set({ dpi: 150 }).where(eq(scannerScan.id, scan.id)),
      /non si modifica/,
    );
    await rejectsWith(
      t.db.delete(scannerScan).where(eq(scannerScan.id, scan.id)),
      /non si cancell/,
    );
    await rejectsWith(
      t.db
        .update(scannerScan)
        .set({ receivedAt: s.clock.now(), pages: 1, sizeBytes: 1, sha256: 'x' })
        .where(eq(scannerScan.id, scan.id)),
      /dopo che il programma ha preso/,
    );
    await rejectsWith(
      t.db.insert(scannerScanContent).values({ scanId: scan.id, content: Buffer.from('%PDF-') }),
      /arrivata e in attesa/,
    );
    const r = (await take())!;
    await upload(r.id, await pdfOf(1));
    await rejectsWith(
      t.db.delete(scannerScanContent).where(eq(scannerScanContent.scanId, scan.id)),
      /si toglie solo/,
    );
    await rejectsWith(
      t.db
        .update(scannerScan)
        .set({ outcome: 'confermata', closedAt: new Date() })
        .where(eq(scannerScan.id, scan.id)),
      /con il suo allegato/,
    );
    await rejectsWith(t.db.execute(sql`truncate scanner_scan_content`), /non si cancellano/);
    await rejectsWith(t.db.execute(sql`truncate scanner_device cascade`), /non si cancellano/);
  });

  it('l’esportazione ha le scansioni dello scanner e i PDF in attesa di conferma', async () => {
    const res = await s.app.inject({
      method: 'GET',
      url: '/api/esportazione',
      headers: { cookie: doctor },
    });
    expect(res.statusCode, res.body).toBe(200);
    const doc = res.json<{
      tabelle: Record<string, { id: string; outcome: string | null; sha256: string | null }[]>;
      scansioni_scanner: { id: string; tipo: string; contenuto_base64: string }[];
    }>();
    const rows = doc.tabelle.scanner_scan!;
    const pending = rows.filter((x) => x.outcome === null && x.sha256);
    expect(pending.length).toBeGreaterThan(0);
    expect(doc.scansioni_scanner.map((f) => f.id).sort()).toEqual(pending.map((x) => x.id).sort());
    for (const f of doc.scansioni_scanner) {
      expect(f.tipo).toBe('application/pdf');
      expect(Buffer.from(f.contenuto_base64, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
    }
    expect(rows.some((x) => x.outcome === 'confermata')).toBe(true);
    // Gli abbinamenti sono dello studio, non del paziente.
    expect(doc.tabelle.scanner_device).toBeUndefined();
  });

  it('lati, colori e risoluzioni sono quelli del programma per lo scanner', () => {
    const root = new URL('../../../scanner/', import.meta.url);
    const server = readFileSync(new URL('App/LocalServer.cs', root), 'utf8');
    const model = readFileSync(new URL('Core/Model.cs', root), 'utf8');
    const keys = (text: string, kind: string) =>
      [...text.matchAll(new RegExp(`\\["([a-z-]+)"\\] = ${kind}\\.`, 'g'))].map((m) => m[1]);
    expect(keys(server, 'Source')).toEqual([...SCANNER_SIDES]);
    expect(keys(server, 'ColorMode')).toEqual([...SCANNER_COLORS]);
    const dpi = /Dpi = \[([\d, ]+)\]/
      .exec(model)![1]!
      .split(',')
      .map((x) => Number(x.trim()));
    expect(dpi).toEqual([...SCANNER_DPI]);
    expect(Number(/DefaultDpi = (\d+)/.exec(model)![1])).toBe(SCANNER_DEFAULT_DPI);
  });
});
