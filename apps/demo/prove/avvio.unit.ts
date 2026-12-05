import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as Bridge from '../src/bridge';
import { DATABASE_START, type FromWorker } from '../src/protocol';

/**
 * L'avvio della dimostrazione con un limite (D358). Con WebKit, dopo «Ricomincia da capo», il
 * database si è fermato due volte senza errori e la pagina restava su «Avvio il database nel
 * browser…». Qui un Worker finto, che risponde solo quando lo dice la prova.
 */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  terminated = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage() {}
  terminate() {
    this.terminated = true;
  }
  say(m: FromWorker) {
    this.onmessage?.({ data: m } as MessageEvent<FromWorker>);
  }
}

const READY = { type: 'ready', users: [], password: 'prova', ms: 1 } as unknown as FromWorker;
const DOWNLOAD: FromWorker = { type: 'progress', message: 'Scarico il database e il programma…' };
const DATABASE: FromWorker = { type: 'progress', message: DATABASE_START };

let bridge: typeof Bridge;
beforeAll(async () => {
  // Il ponte legge window e document quando si carica: qui, senza browser, bastano questi.
  vi.stubGlobal('window', { fetch: () => Promise.reject(new Error('Nessuna rete nelle prove')) });
  vi.stubGlobal('document', { baseURI: 'http://localhost/dimostrazione/' });
  bridge = await import('../src/bridge');
});

afterEach(() => {
  vi.useRealTimers();
  FakeWorker.all = [];
});

const start = (progress: string[] = []) =>
  bridge.startService('worker.js', (m) => progress.push(m), {
    stallMs: 60_000,
    createWorker: () => new FakeWorker() as unknown as Worker,
  });
const nth = (i: number) => FakeWorker.all[i]!;

describe('avvio della dimostrazione: senza notizie dal database si riparte una volta (D358)', () => {
  it('fermo dopo l’avvio del database: si ferma il Worker e si riparte da capo', async () => {
    vi.useFakeTimers();
    const progress: string[] = [];
    const ready = start(progress);
    nth(0).say(DOWNLOAD);
    nth(0).say(DATABASE);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(nth(0).terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(nth(0).terminated).toBe(true);
    expect(FakeWorker.all).toHaveLength(2);
    expect(progress.at(-1)).toBe('Il database non ha risposto: riparto da capo…');
    nth(1).say(DOWNLOAD);
    nth(1).say(DATABASE);
    nth(1).say(READY);
    await expect(ready).resolves.toMatchObject({ password: 'prova' });
    // Pronto: il conto si ferma.
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(nth(1).terminated).toBe(false);
  });

  it('fermo anche la seconda volta: l’errore con il motivo, invece dell’attesa senza fine', async () => {
    vi.useFakeTimers();
    const ready = start();
    const failed = expect(ready).rejects.toThrow(/senza notizie per 60 secondi durante l'avvio/);
    nth(0).say(DATABASE);
    await vi.advanceTimersByTimeAsync(60_000);
    nth(1).say(DATABASE);
    await vi.advanceTimersByTimeAsync(60_000);
    await failed;
    expect(FakeWorker.all.map((w) => w.terminated)).toEqual([true, true]);
  });

  it('ogni fase dopo l’avvio del database rimette il conto da capo; lo scaricamento non ha limite', async () => {
    vi.useFakeTimers();
    const ready = start();
    nth(0).say(DOWNLOAD);
    // Su una rete lenta lo scaricamento può durare: nessun limite.
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    nth(0).say(DATABASE);
    await vi.advanceTimersByTimeAsync(50_000);
    nth(0).say({
      type: 'progress',
      message: 'Creo lo studio dimostrativo e i pazienti inventati…',
    });
    await vi.advanceTimersByTimeAsync(50_000);
    expect(FakeWorker.all).toHaveLength(1);
    expect(nth(0).terminated).toBe(false);
    nth(0).say(READY);
    await expect(ready).resolves.toBeTruthy();
  });

  it('«Ricomincia da capo» ferma il Worker, e il servizio fermato non riparte da sé', async () => {
    vi.useFakeTimers();
    void start().catch(() => undefined);
    nth(0).say(DATABASE);
    bridge.stopService();
    expect(nth(0).terminated).toBe(true);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(FakeWorker.all).toHaveLength(1);
  });

  it('dopo «Ricomincia da capo», prima che la pagina riparta: nessun errore dal Worker che non c’è più', async () => {
    void start().catch(() => undefined);
    nth(0).say(READY);
    bridge.stopService();
    // Il giro di ogni secondo del riquadro (con WebKit, giro 888): nessun codice e nessun errore.
    const code = bridge.secondFactorCode().then(
      () => 'risolta',
      (e: unknown) => `rifiutata: ${String(e)}`,
    );
    const wait = new Promise((r) => setTimeout(r, 20, 'in attesa'));
    expect(await Promise.race([code, wait])).toBe('in attesa');
    // Una chiamata dell'interfaccia: rifiutata come quelle in corso, con il motivo.
    await expect(bridge.callService(new Request('http://localhost/api/pazienti'))).rejects.toThrow(
      'Servizio fermato',
    );
  });
});
