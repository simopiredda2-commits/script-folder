import { HELP_CHAPTERS } from '@mmg/domain';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import { helpPdf, helpScreenshot, rgbPng } from '../src/help/pdf';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Le istruzioni del programma dal servizio (D465): il PDF dagli stessi testi del menu «Aiuto» e le
 * schermate dei capitoli, solo quelle citate e solo a chi è entrato.
 */
describe('istruzioni del programma (D465)', () => {
  let t: TestDatabase;
  let s: Scenario;
  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });
  const get = (url: string, cookie?: string) =>
    s.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });

  it('il PDF ha il frontespizio con l’indice e un capitolo per pagina, almeno', async () => {
    const pdf = await PDFDocument.load(
      await helpPdf({ screenshotsDir: null, date: new Date('2026-12-11T10:00:00Z') }),
    );
    expect(pdf.getTitle()).toMatch(/^Istruzioni di /);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(HELP_CHAPTERS.length + 1);
  });

  it('una schermata citata con il suo file, nient’altro', () => {
    expect(helpScreenshot('02-oggi.png')?.subarray(1, 4).toString()).toBe('PNG');
    expect(helpScreenshot('12-nuova-terapia.png')).toBeUndefined();
    expect(helpScreenshot('../../package.json')).toBeUndefined();
  });

  it('le schermate RGB entrano nel PDF così come sono; le altre passano dalla decodifica', () => {
    const shot = rgbPng(helpScreenshot('02-oggi.png')!);
    expect(shot).toMatchObject({ width: 2560, height: 1800 });
    expect(shot!.idat.length).toBeGreaterThan(1000);
    // Un PNG con la trasparenza (tipo 6): il predittore del PDF non lo legge come RGB.
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
    };
    const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
    const rgba = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(Buffer.from([0, 1, 2, 3, 4]))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    expect(rgbPng(rgba)).toBeUndefined();
    expect(rgbPng(Buffer.from('non è un PNG, ma è lungo abbastanza'))).toBeUndefined();
  });

  it('le rotte: le schermate a chi è entrato, 404 per le altre', async () => {
    expect((await get('/api/aiuto/schermate/02-oggi.png')).statusCode).toBe(401);
    const cookie = await login(s, 'segreteria');
    const ok = await get('/api/aiuto/schermate/02-oggi.png', cookie);
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['content-type']).toBe('image/png');
    expect((await get('/api/aiuto/schermate/..%2F..%2Fpackage.json', cookie)).statusCode).toBe(404);
    expect((await get('/api/aiuto/schermate/12-nuova-terapia.png', cookie)).statusCode).toBe(404);
  });
});
