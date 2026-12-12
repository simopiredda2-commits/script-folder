import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { Attachments } from '../src/components/Attachments';
import { PhoneScan, phoneStepsBack, type ScanView } from '../src/components/PhoneScan';
import type * as PhoneScanLib from '../src/lib/phone-scan';
import { PhoneScanPage } from '../src/pages/PhoneScanPage';

// jsdom non disegna le foto: ogni «foto» è già una pagina JPEG minima; quella «rotta» non si legge.
vi.mock('../src/lib/phone-scan', async (original) => ({
  ...(await original<typeof PhoneScanLib>()),
  photoPage: vi.fn((f: File) =>
    f.name.startsWith('rotta')
      ? Promise.reject(new Error('La foto non si legge: scattala di nuovo'))
      : Promise.resolve({
          jpeg: Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]),
          width: 100,
          height: 141,
        }),
  ),
}));

// Il QR con il testo che contiene, per controllare l'indirizzo della pagina del telefono.
vi.mock('../src/components/QrCode', () => ({
  QrCode: ({ text, label }: { text: string; label: string }) => (
    <svg role="img" aria-label={label} data-testo={text} />
  ),
}));

/** Un codice inventato, della forma di quelli del servizio (43 caratteri base64url). */
const CODE = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE';
const EXPIRES = '2026-12-08T09:10:00.000Z';
const BASE = '/api/pazienti/p1/allegati-voce';

const view = (stato: ScanView['stato'], id = 's1'): ScanView => ({
  id,
  stato,
  scade: EXPIRES,
  arrivataIl: stato === 'arrivata' ? '2026-12-08T09:05:00.000Z' : null,
  pagine: stato === 'arrivata' ? 2 : null,
  dimensione: stato === 'arrivata' ? 300 * 1024 : null,
});

type Reply = { status?: number; body: unknown };
type Call = { method: string; path: string; body: unknown };

/** Il servizio finto: per ogni «METODO percorso» una risposta, o una serie (l'ultima resta). */
function service(routes: Record<string, Reply | Reply[]>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      const method = init?.method ?? 'GET';
      calls.push({ method, path, body: init?.body ? JSON.parse(init.body as string) : null });
      const r = routes[`${method} ${path}`];
      const reply = Array.isArray(r) ? (r.length > 1 ? r.shift()! : r[0]!) : r;
      const { status = 200, body } = reply ?? { status: 404, body: { errore: 'Non trovato' } };
      return Promise.resolve(new Response(JSON.stringify(body), { status }));
    }),
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('Scansione dal telefono, sul computer (D418)', () => {
  it('il codice nel QR, l’attesa, il documento arrivato: si apre e si allega con un nome', async () => {
    const calls = service({
      [`POST ${BASE}/telefono`]: { status: 201, body: { id: 's1', codice: CODE, scade: EXPIRES } },
      'GET /api/scansioni-telefono/s1': [{ body: view('attesa') }, { body: view('arrivata') }],
      [`POST ${BASE}/telefono/s1/conferma`]: { status: 201, body: { allegato: 'a9' } },
    });
    const open = vi.fn(() => null);
    vi.stubGlobal('open', open);
    const done = vi.fn();
    render(
      <PhoneScan
        base={BASE}
        owner={{ tipo: 'prestazione', chiave: 'codice:89.7', nomeVoce: 'Visita di prova' }}
        scans={[]}
        canCreate
        onDone={done}
        pollMs={10}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Scansiona con il telefono' }));
    const qr = await screen.findByRole('img', { name: 'Codice QR per la scansione dal telefono' });
    expect(qr.getAttribute('data-testo')).toBe(`${window.location.origin}/scansione#${CODE}`);
    expect(calls[0]).toEqual({
      method: 'POST',
      path: `${BASE}/telefono`,
      body: { tipo: 'prestazione', chiave: 'codice:89.7', nomeVoce: 'Visita di prova' },
    });
    expect(screen.getByText(/Il codice vale fino alle 10:10, per un invio solo/)).toBeTruthy();
    // Mentre il codice aspetta, non se ne chiede un altro.
    expect(screen.queryByRole('button', { name: 'Scansiona con il telefono' })).toBeNull();

    const arrived = (await screen.findByText('Documento arrivato dal telefono')).closest('form')!;
    expect(arrived.textContent).toContain('alle 10:05: 2 pagine, 300 kB');
    expect(within(arrived).queryByRole('img')).toBeNull();
    fireEvent.click(within(arrived).getByRole('button', { name: 'Apri il documento' }));
    expect(open).toHaveBeenCalledWith(`${BASE}/telefono/s1`, '_blank', 'noopener');

    const name = within(arrived).getByLabelText('Nome dell’allegato');
    expect((name as HTMLInputElement).value).toBe('Scansione dal telefono.pdf');
    fireEvent.change(name, { target: { value: 'Referto di prova.pdf' } });
    fireEvent.click(within(arrived).getByRole('button', { name: 'Chiudi con i dati in cartella' }));
    await waitFor(() =>
      expect(done).toHaveBeenCalledWith(
        'Allegato aggiunto, chiuso con i dati in cartella: Referto di prova.pdf',
      ),
    );
    expect(calls.filter((c) => c.path.endsWith('/conferma'))).toEqual([
      {
        method: 'POST',
        path: `${BASE}/telefono/s1/conferma`,
        body: { nome: 'Referto di prova.pdf', scelta: 'cartella' },
      },
    ]);
    expect(screen.queryByText('Documento arrivato dal telefono')).toBeNull();
  });

  it('il documento arrivato si scarta; l’arrivato non si richiede ogni pochi secondi', async () => {
    const calls = service({ [`POST ${BASE}/telefono/s1/scarta`]: { body: { scartata: 's1' } } });
    const done = vi.fn();
    render(
      <PhoneScan
        base={BASE}
        owner={{ terapia: 't1' }}
        scans={[view('arrivata')]}
        canCreate
        onDone={done}
        pollMs={10}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Scarta' }));
    await waitFor(() =>
      expect(done).toHaveBeenCalledWith('Documento scartato: non è stato allegato'),
    );
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([`POST ${BASE}/telefono/s1/scarta`]);
  });

  it('un codice in attesa da prima: senza QR, si annulla', async () => {
    const calls = service({
      'GET /api/scansioni-telefono/s1': { body: view('attesa') },
      [`POST ${BASE}/telefono/s1/scarta`]: { body: { scartata: 's1' } },
    });
    const done = vi.fn();
    render(
      <PhoneScan
        base={BASE}
        owner={{ terapia: 't1' }}
        scans={[view('attesa')]}
        canCreate
        onDone={done}
        pollMs={10}
      />,
    );
    expect(screen.getByText('Un codice per il telefono è in attesa fino alle 10:10.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    // Il codice di prima non si vede più: se ne può chiedere un altro.
    expect(screen.getByRole('button', { name: 'Scansiona con il telefono' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Annulla il codice' }));
    await waitFor(() =>
      expect(done).toHaveBeenCalledWith('Codice annullato: dal telefono non arriva più niente'),
    );
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([
      `${BASE}/telefono/s1/scarta`,
    ]);
    // Annullato, il codice non si aspetta più.
    expect(screen.queryByText('In attesa del telefono…')).toBeNull();
  });

  it('una risposta dell’attesa arrivata dopo «Annulla il codice» non riporta la scheda in attesa', async () => {
    // Le domande dell'attesa restano senza risposta finché il codice non è annullato; le risposte,
    // «in attesa», arrivano subito dopo l'annullamento, prima che la pagina si ridisegni.
    const waiting: (() => void)[] = [];
    const release = () => waiting.splice(0).forEach((answer) => answer());
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const key = `${init?.method ?? 'GET'} ${url.split('?')[0]!}`;
        calls.push(key);
        if (key === 'GET /api/scansioni-telefono/s1')
          return new Promise<Response>((resolve) =>
            waiting.push(() => resolve(new Response(JSON.stringify(view('attesa'))))),
          );
        return Promise.resolve(new Response(JSON.stringify({ scartata: 's1' })));
      }),
    );
    const done = vi.fn(release);
    render(
      <PhoneScan
        base={BASE}
        owner={{ terapia: 't1' }}
        scans={[view('attesa')]}
        canCreate
        onDone={done}
        pollMs={10}
      />,
    );
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: 'Annulla il codice' }));
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(calls).toContain(`POST ${BASE}/telefono/s1/scarta`);
    // Le risposte in ritardo sono arrivate e la pagina si è ridisegnata: la scheda resta chiusa.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByText('In attesa del telefono…')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Annulla il codice' })).toBeNull();
  });

  it('una risposta partita prima e arrivata dopo non riporta in attesa il documento arrivato (D482)', async () => {
    // Prima risponde la domanda più nuova («arrivata»), poi la più vecchia («in attesa»), prima
    // che la pagina si ridisegni.
    const pending: ((v: ScanView) => void)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.split('?')[0] === '/api/scansioni-telefono/s1'
          ? new Promise<Response>((resolve) =>
              pending.push((v) => resolve(new Response(JSON.stringify(v)))),
            )
          : Promise.resolve(new Response(JSON.stringify({}))),
      ),
    );
    render(
      <PhoneScan
        base={BASE}
        owner={{ terapia: 't1' }}
        scans={[view('attesa')]}
        canCreate
        onDone={vi.fn()}
        pollMs={10}
      />,
    );
    await waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(2));
    const [older, newer] = pending;
    newer!(view('arrivata'));
    // Solo microtask: la risposta più nuova è letta, la pagina non si è ancora ridisegnata.
    for (let i = 0; i < 100; i++) await Promise.resolve();
    older!(view('attesa'));
    await screen.findByText('Documento arrivato dal telefono');
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.getByLabelText('Nome dell’allegato')).toBeTruthy();
    expect(screen.queryByText('In attesa del telefono…')).toBeNull();
    // Dopo uno stato non si torna a uno di prima.
    expect(phoneStepsBack(view('arrivata'), view('attesa'))).toBe(true);
    expect(phoneStepsBack(view('scaduta'), view('attesa'))).toBe(true);
    expect(phoneStepsBack(view('attesa'), view('arrivata'))).toBe(false);
    expect(phoneStepsBack(view('attesa'), view('attesa'))).toBe(false);
  });

  it('il codice scaduto senza documento: se ne chiede uno nuovo', async () => {
    service({
      'GET /api/scansioni-telefono/s1': { body: view('scaduta') },
      [`POST ${BASE}/telefono`]: { status: 201, body: { id: 's2', codice: CODE, scade: EXPIRES } },
      'GET /api/scansioni-telefono/s2': { body: view('attesa', 's2') },
    });
    render(
      <PhoneScan
        base={BASE}
        owner={{ terapia: 't1' }}
        scans={[view('attesa')]}
        canCreate
        onDone={vi.fn()}
        pollMs={10}
      />,
    );
    expect(
      await screen.findByText('Il codice è scaduto: dal telefono non è arrivato niente.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nuovo codice' }));
    expect(
      await screen.findByRole('img', { name: 'Codice QR per la scansione dal telefono' }),
    ).toBeTruthy();
    expect(
      screen.queryByText('Il codice è scaduto: dal telefono non è arrivato niente.'),
    ).toBeNull();
  });

  it('un errore del servizio si dice', async () => {
    service({
      [`POST ${BASE}/telefono`]: { status: 403, body: { errore: 'Operazione non permessa' } },
    });
    render(
      <PhoneScan base={BASE} owner={{ terapia: 't1' }} scans={[]} canCreate onDone={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Scansiona con il telefono' }));
    expect(await screen.findByText(/Operazione non permessa/)).toBeTruthy();
  });

  /** L'elenco degli allegati della voce, come lo dà il servizio. */
  const list = (puoAllegare: boolean) =>
    service({
      [`GET ${BASE}`]: {
        body: {
          allegati: [],
          tracce: [],
          puoAllegare,
          puoAprire: puoAllegare,
          puoSegnalare: false,
          scansioni: [],
        },
      },
    });

  it('negli allegati della voce: sul computer sì; sul tablet c’è la fotocamera; senza permesso no', async () => {
    list(true);
    const { unmount } = render(<Attachments patientId="p1" owner={{ terapia: 't1' }} />);
    expect(await screen.findByRole('button', { name: 'Scansiona con il telefono' })).toBeTruthy();
    unmount();

    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    list(true);
    const tablet = render(<Attachments patientId="p1" owner={{ terapia: 't1' }} />);
    expect(await screen.findByLabelText('Fotografa il documento')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Scansiona con il telefono' })).toBeNull();
    tablet.unmount();
    vi.unstubAllGlobals();

    list(false);
    render(<Attachments patientId="p1" owner={{ terapia: 't1' }} />);
    await screen.findByText('· nessuno');
    expect(screen.queryByRole('button', { name: 'Scansiona con il telefono' })).toBeNull();
  });
});

describe('Scansione dal telefono, la pagina del telefono (D418)', () => {
  let urls: { made: string[]; freed: string[] };
  beforeEach(() => {
    urls = { made: [], freed: [] };
    const u = urls;
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = vi.fn(() => {
          u.made.push(`blob:pagina-${u.made.length + 1}`);
          return u.made.at(-1)!;
        });
        static override revokeObjectURL = vi.fn((url: string) => void u.freed.push(url));
      },
    );
  });

  const photo = (name: string) => new File([Uint8Array.from([1])], name, { type: 'image/jpeg' });
  const choose = (...names: string[]) =>
    fireEvent.change(screen.getByLabelText('Scegli dalle foto'), {
      target: { files: names.map(photo) },
    });
  const images = () =>
    within(screen.getByRole('list', { name: 'Pagine del documento' }))
      .getAllByRole('img')
      .map((i) => i.getAttribute('src'));
  const open = (code = CODE) => {
    window.history.replaceState(null, '', `/scansione#${code}`);
    render(<PhoneScanPage />);
  };
  const STATE = { scade: EXPIRES, pagineMassime: 3, megabyteMassimi: 20 };

  it('fotografa, ordina, togli e manda: il PDF si fa qui e parte una volta', async () => {
    const calls = service({
      'POST /api/telefono/scansione/stato': { body: STATE },
      'POST /api/telefono/scansione': { status: 201, body: { pagine: 3 } },
    });
    open();
    expect(
      await screen.findByText(/Il codice vale fino alle 10:10, per un invio solo\./),
    ).toBeTruthy();
    expect(calls[0]).toEqual({
      method: 'POST',
      path: '/api/telefono/scansione/stato',
      body: { codice: CODE },
    });
    const camera = screen.getByLabelText('Fotografa una pagina');
    expect(camera.getAttribute('capture')).toBe('environment');
    expect(screen.getByRole('button', { name: 'Manda al computer' })).toHaveProperty(
      'disabled',
      true,
    );

    choose('foto-1.jpg', 'foto-2.jpg');
    await waitFor(() => expect(images()).toEqual(['blob:pagina-1', 'blob:pagina-2']));
    fireEvent.click(screen.getByRole('button', { name: 'Sposta su la pagina 2' }));
    expect(images()).toEqual(['blob:pagina-2', 'blob:pagina-1']);
    fireEvent.click(screen.getByRole('button', { name: 'Togli la pagina 1' }));
    expect(images()).toEqual(['blob:pagina-1']);
    expect(urls.freed).toEqual(['blob:pagina-2']);

    // Al più tre pagine (il limite che dà il servizio): la quarta foto non entra.
    fireEvent.change(camera, { target: { files: [photo('foto-3.jpg')] } });
    await waitFor(() => expect(images()).toHaveLength(2));
    choose('foto-4.jpg', 'foto-5.jpg');
    expect(
      await screen.findByText(/Al più 3 pagine per volta: le altre foto non sono state aggiunte/),
    ).toBeTruthy();
    expect(images()).toEqual(['blob:pagina-1', 'blob:pagina-3', 'blob:pagina-4']);
    expect(screen.getByLabelText('Scegli dalle foto')).toHaveProperty('disabled', true);
    expect(camera).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('button', { name: 'Manda al computer (3 pagine)' }));
    expect(
      await screen.findByText(/Documento mandato al computer: 3 pagine\. Sul computer si guarda/),
    ).toBeTruthy();
    const sent = calls.find((c) => c.path === '/api/telefono/scansione')!.body as {
      codice: string;
      contenuto: string;
    };
    expect(sent.codice).toBe(CODE);
    const pdf = atob(sent.contenuto);
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('/Count 3');
    expect(screen.queryByLabelText('Scegli dalle foto')).toBeNull();
    expect(urls.freed.sort()).toEqual([
      'blob:pagina-1',
      'blob:pagina-2',
      'blob:pagina-3',
      'blob:pagina-4',
    ]);
  });

  it('una foto che non si legge si dice, e non diventa una pagina', async () => {
    service({ 'POST /api/telefono/scansione/stato': { body: STATE } });
    open();
    await screen.findByText(/Il codice vale fino alle 10:10/);
    choose('rotta.jpg');
    expect(await screen.findByText(/La foto non si legge: scattala di nuovo/)).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Pagine del documento' })).toBeNull();
  });

  it('il collegamento senza il codice intero non chiede niente al servizio', () => {
    const calls = service({});
    open('corto');
    expect(
      screen.getByText(/Il collegamento non è completo: inquadra di nuovo il codice QR/),
    ).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('il codice che non vale più: niente fotografie', async () => {
    service({
      'POST /api/telefono/scansione/stato': {
        status: 410,
        body: { errore: 'Il codice non vale più: chiedine uno nuovo dal computer' },
      },
    });
    open();
    expect(
      await screen.findByText(/Il codice non vale più: chiedine uno nuovo dal computer/),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Scegli dalle foto')).toBeNull();
  });

  it('il codice scaduto all’invio: si ricomincia dal computer', async () => {
    service({
      'POST /api/telefono/scansione/stato': { body: STATE },
      'POST /api/telefono/scansione': {
        status: 410,
        body: { errore: 'Il codice non vale più: chiedine uno nuovo dal computer' },
      },
    });
    open();
    await screen.findByText(/Il codice vale fino alle 10:10/);
    choose('foto-1.jpg');
    await waitFor(() => expect(images()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Manda al computer (1 pagina)' }));
    expect(
      await screen.findByText(/Il codice non vale più: chiedine uno nuovo dal computer/),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Scegli dalle foto')).toBeNull();
    expect(urls.freed).toEqual(['blob:pagina-1']);
  });

  it('dall’indirizzo della scansione l’interfaccia apre la pagina del telefono, senza sessione', async () => {
    const calls = service({ 'POST /api/telefono/scansione/stato': { body: STATE } });
    window.history.replaceState(null, '', `/scansione#${CODE}`);
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Scansione dal telefono' })).toBeTruthy();
    await screen.findByText(/Il codice vale fino alle 10:10/);
    expect(calls.map((c) => c.path)).toEqual(['/api/telefono/scansione/stato']);
  });
});
