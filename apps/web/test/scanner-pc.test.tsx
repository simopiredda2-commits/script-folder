import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScannerScan, stepsBack, type DesktopScanView } from '../src/components/ScannerScan';
import { pairingText, ScannersSection } from '../src/pages/admin/ScannersSection';

type Call = { method: string; path: string; body: unknown };

/** Due PC inventati: uno collegato con due scanner, uno spento. */
const DEVICES = [
  {
    id: 'pc1',
    nome: 'PC della segreteria',
    collegato: true,
    ultimoContatto: '2026-12-09T09:00:00.000Z',
    scanner: [
      {
        id: 'wia:1',
        nome: 'Scanner piano',
        driver: 'wia',
        lati: ['vetro'],
        colori: ['colori', 'grigi'],
        dpi: [150, 300],
        note: true,
      },
      {
        id: 'twain:2',
        nome: 'Scanner con alimentatore',
        driver: 'twain',
        lati: [],
        colori: [],
        dpi: [],
        note: false,
      },
    ],
  },
  {
    id: 'pc2',
    nome: 'PC dell’ambulatorio',
    collegato: false,
    ultimoContatto: null,
    scanner: [],
  },
];

const view = (patch: Partial<DesktopScanView>): DesktopScanView => ({
  id: 's1',
  stato: 'attesa',
  dispositivo: 'PC della segreteria',
  scanner: 'Scanner piano',
  scade: '2026-12-09T09:02:00.000Z',
  presaIl: null,
  arrivataIl: null,
  pagine: null,
  dimensione: null,
  errore: null,
  ...patch,
});

/** Il servizio finto: i PC, la richiesta, lo stato che passa ad «arrivata», conferma e scarto. */
function stub(devices: object[], states: DesktopScanView[] = []) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(init.body as string) as unknown) : null;
      calls.push({ method, path, body });
      const out =
        path === '/api/scanner'
          ? { dispositivi: devices }
          : path.startsWith('/api/scansioni-scanner/')
            ? (states.shift() ?? view({ stato: 'in_corso' }))
            : path.endsWith('/allegati-voce/scanner')
              ? view({})
              : path.endsWith('/conferma')
                ? { allegato: 'a1' }
                : path.endsWith('/scarta')
                  ? { scartata: 's1' }
                  : path === '/api/amministrazione/scanner' && method === 'POST'
                    ? { id: 'pc3', codice: 'C'.repeat(43), scade: '2026-12-09T09:10:00.000Z' }
                    : path === '/api/amministrazione/scanner'
                      ? { dispositivi: devices }
                      : { tolto: 'pc1' };
      return Promise.resolve(new Response(JSON.stringify(out), { status: 200 }));
    }),
  );
  return calls;
}

const base = '/api/pazienti/p1/allegati-voce';

describe('Scansione con lo scanner del PC (D433)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('si sceglie il PC collegato, lo scanner e le scelte che offre; il documento arriva', async () => {
    const calls = stub(DEVICES, [
      view({ stato: 'in_corso', presaIl: '2026-12-09T09:00:10.000Z' }),
      view({
        stato: 'arrivata',
        arrivataIl: '2026-12-09T09:00:40.000Z',
        pagine: 2,
        dimensione: 2048,
      }),
    ]);
    const done = vi.fn();
    render(
      <ScannerScan base={base} owner={{ terapia: 't1' }} scans={[]} onDone={done} pollMs={20} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Scansiona con lo scanner' }));
    const pc = await screen.findByLabelText<HTMLSelectElement>('PC');
    expect(pc.value).toBe('pc1');
    // Il PC spento non si sceglie.
    expect(screen.getByRole<HTMLOptionElement>('option', { name: /ambulatorio/ }).disabled).toBe(
      true,
    );
    // Lo scanner con le scelte offre solo le sue; la risoluzione per difetto è 300.
    expect(
      Array.from(screen.getByLabelText<HTMLSelectElement>('Lato').options).map((o) => o.value),
    ).toEqual(['vetro']);
    expect(screen.getByLabelText<HTMLSelectElement>('Risoluzione').value).toBe('300');
    fireEvent.change(screen.getByLabelText('Colori'), { target: { value: 'grigi' } });
    // Lo scanner che non dice le sue scelte le offre tutte.
    fireEvent.change(screen.getByLabelText('Scanner'), { target: { value: 'twain:2' } });
    expect(screen.getByLabelText<HTMLSelectElement>('Lato').options).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Lato'), { target: { value: 'fronte-retro' } });
    fireEvent.click(screen.getByRole('button', { name: 'Scansiona' }));

    await screen.findByText('In attesa del programma per lo scanner…');
    const sent = calls.find((c) => c.method === 'POST' && c.path === `${base}/scanner`)!;
    expect(sent.body).toEqual({
      voce: { terapia: 't1' },
      dispositivo: 'pc1',
      scanner: 'twain:2',
      lato: 'fronte-retro',
      colori: 'grigi',
      dpi: 300,
    });
    // La scelta si ricorda in questo browser, senza niente della cartella.
    expect(JSON.parse(localStorage.getItem('scanner-scelta')!)).toEqual({
      dispositivo: 'pc1',
      scanner: 'twain:2',
      lato: 'fronte-retro',
      colori: 'grigi',
      dpi: 300,
    });
    await screen.findByText('Scansione in corso…');
    await screen.findByText('Documento arrivato dallo scanner');
    fireEvent.change(screen.getByLabelText('Nome dell’allegato'), {
      target: { value: 'Lettera dello specialista.pdf' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Da analizzare dal medico' }));
    await waitFor(() =>
      expect(done).toHaveBeenCalledWith(
        'Allegato aggiunto, da analizzare dal medico: Lettera dello specialista.pdf',
      ),
    );
    expect(calls.at(-1)).toEqual({
      method: 'POST',
      path: `${base}/scanner/s1/conferma`,
      body: { nome: 'Lettera dello specialista.pdf', scelta: 'medico' },
    });
  });

  it('una risposta partita prima e arrivata dopo non riporta «in corso» il documento arrivato (D482)', async () => {
    // Le domande dell'attesa restano aperte finché la prova non risponde: prima risponde la più
    // nuova («arrivata»), poi la più vecchia («in corso»), prima che la pagina si ridisegni.
    const pending: ((v: DesktopScanView) => void)[] = [];
    stub(DEVICES);
    const inner = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) =>
        url.startsWith('/api/scansioni-scanner/')
          ? new Promise<Response>((resolve) =>
              pending.push((v) => resolve(new Response(JSON.stringify(v), { status: 200 }))),
            )
          : inner(url, init),
      ),
    );
    render(
      <ScannerScan base={base} owner={{ terapia: 't1' }} scans={[]} onDone={vi.fn()} pollMs={20} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Scansiona con lo scanner' }));
    await screen.findByLabelText('PC');
    fireEvent.click(screen.getByRole('button', { name: 'Scansiona' }));
    await screen.findByText('In attesa del programma per lo scanner…');
    await waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(2));
    const [older, newer] = pending;
    newer!(view({ stato: 'arrivata', arrivataIl: '2026-12-09T09:00:40.000Z', pagine: 1 }));
    // Solo microtask: la risposta più nuova è letta, la pagina non si è ancora ridisegnata.
    for (let i = 0; i < 100; i++) await Promise.resolve();
    older!(view({ stato: 'in_corso', presaIl: '2026-12-09T09:00:10.000Z' }));
    await screen.findByText('Documento arrivato dallo scanner');
    await new Promise((r) => setTimeout(r, 60));
    expect(screen.getByLabelText('Nome dell’allegato')).toBeTruthy();
    expect(screen.queryByText('Scansione in corso…')).toBeNull();
  });

  it('dopo uno stato non si torna a uno di prima (D482)', () => {
    expect(stepsBack(view({ stato: 'arrivata' }), view({ stato: 'in_corso' }))).toBe(true);
    expect(stepsBack(view({ stato: 'in_corso' }), view({ stato: 'attesa' }))).toBe(true);
    expect(stepsBack(view({ stato: 'scaduta' }), view({ stato: 'attesa' }))).toBe(true);
    expect(stepsBack(view({ stato: 'attesa' }), view({ stato: 'in_corso' }))).toBe(false);
    expect(stepsBack(view({ stato: 'in_corso' }), view({ stato: 'arrivata' }))).toBe(false);
    expect(stepsBack(view({ stato: 'in_corso' }), view({ stato: 'in_corso' }))).toBe(false);
  });

  it('senza PC abbinati, o con i PC spenti, lo dice', async () => {
    stub([]);
    render(<ScannerScan base={base} owner={{ terapia: 't1' }} scans={[]} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Scansiona con lo scanner' }));
    await screen.findByText(/Nessun PC dello studio ha il programma per lo scanner abbinato/);
    cleanup();
    stub([DEVICES[1]!]);
    render(<ScannerScan base={base} owner={{ terapia: 't1' }} scans={[]} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Scansiona con lo scanner' }));
    await screen.findByText(/Nessun PC con uno scanner è collegato adesso/);
    expect(screen.queryByRole('button', { name: 'Scansiona' })).toBeNull();
  });

  it('la scansione non riuscita dice perché; «Riprova» la chiude e riapre la scelta', async () => {
    const calls = stub(DEVICES);
    const failed = view({
      stato: 'non_riuscita',
      presaIl: '2026-12-09T09:00:10.000Z',
      errore: { codice: 'carta', messaggio: 'Manca la carta nell’alimentatore.' },
    });
    render(<ScannerScan base={base} owner={{ terapia: 't1' }} scans={[failed]} onDone={vi.fn()} />);
    screen.getByText(
      'La scansione con «Scanner piano» non è riuscita: Manca la carta nell’alimentatore.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Riprova' }));
    await screen.findByLabelText('PC');
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `POST ${base}/scanner/s1/scarta`,
      'GET /api/scanner',
    ]);
  });

  it('il programma che non prende la richiesta: il PC è acceso?', () => {
    stub(DEVICES);
    render(
      <ScannerScan
        base={base}
        owner={{ terapia: 't1' }}
        scans={[view({ stato: 'scaduta' })]}
        onDone={vi.fn()}
      />,
    );
    screen.getByText(
      'Il programma su «PC della segreteria» non ha preso la richiesta: il PC è acceso e il programma aperto?',
    );
  });
});

describe('Strumenti › Scanner dei PC (D433)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const ADMIN = [
    {
      ...DEVICES[0]!,
      stato: 'abbinato',
      codiceScade: null,
      abbinatoIl: '2026-12-08T10:00:00.000Z',
      computer: 'PC-SEGRETERIA',
      sistema: 'Windows 11',
      versione: '1.0.0',
    },
  ];

  it('il codice porta l’indirizzo del servizio; l’abbinamento si toglie', async () => {
    const calls = stub(ADMIN);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ScannersSection />);
    await screen.findByText('PC della segreteria');
    screen.getByText('Scanner piano, Scanner con alimentatore');
    fireEvent.change(screen.getByLabelText('Nome del PC'), {
      target: { value: 'PC del medico' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crea il codice di abbinamento' }));
    const text = await screen.findByLabelText<HTMLInputElement>('Testo da incollare nel programma');
    expect(text.value).toBe(pairingText(window.location.origin, 'C'.repeat(43)));
    expect(text.value).toMatch(/\/abbina-scanner#C{43}$/);
    fireEvent.click(
      screen.getByRole('button', { name: 'Togli l’abbinamento di «PC della segreteria»' }),
    );
    await screen.findByText('Abbinamento di «PC della segreteria» tolto.');
    expect(calls.some((c) => c.path === '/api/amministrazione/scanner/pc1/togli')).toBe(true);
    expect(
      calls.find((c) => c.method === 'POST' && c.path === '/api/amministrazione/scanner')!.body,
    ).toEqual({ nome: 'PC del medico' });
  });
});
