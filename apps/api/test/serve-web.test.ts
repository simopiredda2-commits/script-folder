import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serveWeb } from './e2e/serve-web';

/**
 * Il piccolo server delle prove nel browser (D304): una richiesta al servizio che non riesce si
 * chiude con un errore detto, non resta aperta. Una richiesta aperta tiene la pagina «in
 * caricamento» e la prova nel browser aspetta senza dire perché (caduta 574 su main).
 */
describe('server delle pagine delle prove nel browser (D304)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mmg-serve-web-'));
  afterEach(() => vi.restoreAllMocks());

  it('il servizio non risponde: 502 subito, con il motivo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // Una porta libera, chiusa subito: lì non risponde nessuno.
    const closed = await new Promise<number>((ok) => {
      const s = createServer();
      s.listen(0, '127.0.0.1', () => {
        const { port } = s.address() as AddressInfo;
        s.close(() => ok(port));
      });
    });
    const server = await serveWeb(dir, closed);
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/api/io`, {
        signal: AbortSignal.timeout(5_000),
      });
      expect(res.status).toBe(502);
      expect(await res.text()).toMatch(/^Servizio non raggiungibile/);
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
