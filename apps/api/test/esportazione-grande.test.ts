import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storedEntry, zipEntries } from '../../web/src/pages/import/zip-entries';
import { therapy } from '../src/db/schema';
import { buildExport, type ExportDocument } from '../src/export/export';
import { exportJsonText, exportZipBytes } from '../src/export/stream';
import { crc32, ZipWriter } from '../src/export/zip-stream';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

const encoder = new TextEncoder();
const join = (pieces: Uint8Array[]) => {
  const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pieces) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const collect = async (chunks: AsyncIterable<Uint8Array>) => {
  const pieces: Uint8Array[] = [];
  for await (const c of chunks) pieces.push(c);
  return join(pieces);
};
const text = async (pieces: AsyncIterable<string>) => {
  let out = '';
  for await (const p of pieces) out += p;
  return out;
};

describe('ZIP scritto una voce per volta (D441)', () => {
  it('CRC-32 come zlib, anche continuato a pezzi', () => {
    expect(crc32(encoder.encode('123456789'))).toBe(0xcbf43926);
    const all = encoder.encode('esportazione a pezzi');
    expect(crc32(all.subarray(7), crc32(all.subarray(0, 7)))).toBe(crc32(all));
  });

  it('oltre 65.535 voci usa ZIP64, e lo leggono fflate e la pagina dell’importazione', async () => {
    const zip = new ZipWriter(new Date('2026-12-10T10:00:00Z'));
    const pieces: Uint8Array[] = [];
    const count = 65_536;
    for (let i = 0; i < count; i++)
      pieces.push(
        ...zip.entry({ name: `f/${i}.txt`, data: encoder.encode(`${i}`), compress: false }),
      );
    pieces.push(...zip.end());
    const bytes = join(pieces);
    // Il localizzatore della fine ZIP64 sta subito prima della fine dell'archivio.
    const tail = new DataView(bytes.buffer, bytes.length - 42);
    expect(tail.getUint32(0, true)).toBe(0x07064b50);
    const read = unzipSync(bytes);
    expect(Object.keys(read)).toHaveLength(count);
    expect(strFromU8(read['f/65535.txt']!)).toBe('65535');
    const items = await zipEntries(new Blob([bytes]));
    expect(items!.size).toBe(count);
    const last = await storedEntry(new Blob([bytes]), items!.get('f/65535.txt')!);
    expect(await last.text()).toBe('65535');
  });

  it('una voce in più pezzi e una compressa si leggono uguali', async () => {
    const zip = new ZipWriter(new Date('2026-12-10T10:00:00Z'), true);
    const parts = [encoder.encode('{"a":'), encoder.encode('1}')];
    const csv = encoder.encode('a;b\r\n'.repeat(1000));
    const bytes = join([
      ...zip.entry({ name: 'dati.json', data: parts, compress: false }),
      ...zip.entry({ name: 'tabella.csv', data: csv, compress: true }),
      ...zip.end(),
    ]);
    const read = unzipSync(bytes);
    expect(strFromU8(read['dati.json']!)).toBe('{"a":1}');
    expect(read['tabella.csv']).toEqual(csv);
    const items = (await zipEntries(new Blob([bytes])))!;
    expect(items.get('tabella.csv')!.method).toBe(8);
    expect(await (await storedEntry(new Blob([bytes]), items.get('dati.json')!)).text()).toBe(
      '{"a":1}',
    );
    await expect(storedEntry(new Blob([bytes]), items.get('tabella.csv')!)).rejects.toThrow(
      /compresso/,
    );
  });

  it('un file che non è uno ZIP: nessuna voce', async () => {
    expect(await zipEntries(new Blob(['{"formato":"mmg-esportazione"}']))).toBeNull();
  });
});

describe('esportazione di un archivio grande (D441)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let cookie: string;
  const when = new Date('2026-12-10T09:30:00Z');

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    cookie = await login(s, 'titolare');
    // Un allegato con il suo file, sulla terapia del paziente con la cartella piena.
    const [cure] = await t.db.select().from(therapy).where(eq(therapy.patientId, s.richPatient));
    const added = await s.app.inject({
      method: 'POST',
      url: `/api/pazienti/${s.richPatient}/allegati-voce`,
      headers: { cookie },
      payload: {
        terapia: cure!.id,
        scelta: 'cartella',
        file: {
          nome: 'piano terapeutico è.pdf',
          tipo: 'application/pdf',
          contenuto: Buffer.from('%PDF-1.4\n% esportazione grande\n%%EOF\n').toString('base64'),
        },
      },
    });
    expect(added.statusCode, added.body).toBe(201);
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('il JSON scritto a pezzi ha gli stessi byte di JSON.stringify del documento con i file', async () => {
    const whole = await buildExport(t.db, s.archives.titolare, when);
    expect(whole.allegati.length).toBeGreaterThan(0);
    expect(whole.allegati.every((a) => typeof a.contenuto_base64 === 'string')).toBe(true);
    const lean = await buildExport(t.db, s.archives.titolare, when, { contents: false });
    expect(lean.allegati.every((a) => a.contenuto_base64 === null)).toBe(true);
    expect(await text(exportJsonText(t.db, lean, true))).toBe(JSON.stringify(whole));
  });

  it('senza i file, il JSON a pezzi è quello di prima senza i file', async () => {
    const whole = await buildExport(t.db, s.archives.titolare, when, { attachmentFiles: false });
    const lean = await buildExport(t.db, s.archives.titolare, when, {
      attachmentFiles: false,
      contents: false,
    });
    expect(await text(exportJsonText(t.db, lean, true))).toBe(JSON.stringify(whole));
  });

  it('dalla rotta: il JSON è il documento, lo ZIP ha i dati in JSON non compressi e i file', async () => {
    const json = await s.app.inject({
      method: 'GET',
      url: '/api/esportazione',
      headers: { cookie },
    });
    expect(json.statusCode, json.body).toBe(200);
    expect(json.headers['content-type']).toBe('application/json; charset=utf-8');
    const doc = json.json<ExportDocument>();
    expect(doc.allegati[0]!.contenuto_base64).toMatch(/^JVBERi0x/);

    const res = await s.app.inject({
      method: 'GET',
      url: '/api/esportazione?formato=csv',
      headers: { cookie },
    });
    expect(res.statusCode, res.body).toBe(200);
    const bytes = new Uint8Array(res.rawPayload);
    const items = (await zipEntries(new Blob([bytes])))!;
    const data = items.get('esportazione.json')!;
    expect(data.method).toBe(0);
    const inside = JSON.parse(
      await (await storedEntry(new Blob([bytes]), data)).text(),
    ) as ExportDocument;
    expect(inside.formato).toBe('mmg-esportazione');
    expect(inside.allegati_con_i_file).toBe(true);
    expect(inside.tabelle).toEqual(doc.tabelle);
    expect(inside.impronte.patient).toBe(doc.impronte.patient);
    expect(inside.allegati.every((a) => a.contenuto_base64 === null)).toBe(true);
    // Il file dell'allegato è nella sua cartella, non compresso, con l'impronta dell'elenco.
    const listed = inside.allegati.find((a) => a.nome === 'piano terapeutico è.pdf')!;
    const name = [...items.keys()].find((k) => k.startsWith(`allegati/${listed.id}-`))!;
    expect(name).toBe(`allegati/${listed.id}-piano_terapeutico_è.pdf`);
    const content = new Uint8Array(
      await (await storedEntry(new Blob([bytes]), items.get(name)!)).arrayBuffer(),
    );
    expect(createHash('sha256').update(content).digest('hex')).toBe(listed.sha256);
    // Il manifesto elenca anche esportazione.json, con la sua impronta.
    const files = unzipSync(bytes);
    const manifest = JSON.parse(strFromU8(files['manifest.json']!)) as {
      file: { file: string; sha256: string }[];
    };
    const entry = manifest.file.find((f) => f.file === 'esportazione.json')!;
    expect(createHash('sha256').update(files['esportazione.json']!).digest('hex')).toBe(
      entry.sha256,
    );
  });

  it('lo ZIP con le estensioni ZIP64 ha le stesse voci', async () => {
    const lean = await buildExport(t.db, s.archives.titolare, when, { contents: false });
    const plain = unzipSync(await collect(exportZipBytes(t.db, lean)));
    const bytes = await collect(exportZipBytes(t.db, lean, { zip64: true }));
    const wide = unzipSync(bytes);
    expect(Object.keys(wide).sort()).toEqual(Object.keys(plain).sort());
    for (const [name, content] of Object.entries(plain)) expect(wide[name], name).toEqual(content);
    const items = (await zipEntries(new Blob([bytes])))!;
    expect(items.size).toBe(Object.keys(plain).length);
  });
});
