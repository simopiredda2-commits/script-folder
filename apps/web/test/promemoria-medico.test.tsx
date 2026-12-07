import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

const row = (over: object) => ({
  voceId: null,
  terapiaId: null,
  pazienteId: 'p1',
  nome: 'Lina',
  cognome: 'Rota',
  data: '2026-12-01',
  tipo: null,
  etichetta: 'Diario',
  titolo: 'Visita di prova',
  testo: null,
  note: null,
  puoSegnare: true,
  ...over,
});

const LIST = [
  row({
    voceId: 'v-passata',
    data: '2026-11-28',
    tipo: 'misura',
    etichetta: 'Parametro',
    titolo: 'Peso',
  }),
  row({ voceId: 'v-oggi', tipo: 'diario' }),
  row({
    terapiaId: 't9',
    pazienteId: 'p3',
    nome: 'Rita',
    cognome: 'Neri',
    data: '2026-12-20',
    etichetta: 'Terapia',
    titolo: 'Farmaco di prova 10 mg',
  }),
];

/** Il servizio finto: un medico e l'elenco di tutti i promemoria (D391). */
function stub(list: (call: number, query: string) => object) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  let listCalls = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const [path, query = ''] = url.split('?');
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body ? JSON.parse(init.body as string) : null });
      const body =
        path === '/api/io'
          ? {
              id: 'u1',
              nome: 'Medico inventato',
              ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
              postazione: null,
            }
          : path === '/api/promemoria'
            ? list(listCalls++, query)
            : { id: 'x' };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    }),
  );
  return calls;
}

const page = (promemoria: object[], extra: object = {}) => ({
  oggi: '2026-12-01',
  fino: null,
  promemoria,
  completoFinoA: null,
  ...extra,
});

describe('tutti i promemoria del medico (D391)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('passati, di oggi e prossimi; «Sposta» cambia la data della voce senza aprirla', async () => {
    window.history.pushState({}, '', '/promemoria');
    const calls = stub((n) => page(n === 0 ? LIST : LIST.slice(1)));
    render(<App />);
    const heads = await screen.findAllByRole('heading', { level: 2 });
    expect(heads.map((h) => h.textContent)).toEqual([
      'Da giorni passati (1)',
      'Di oggi (1)',
      'Prossimi (1)',
    ]);
    const past = heads[0]!.closest('section')!;
    fireEvent.click(
      within(past).getByRole('button', {
        name: /^Sposta ?il promemoria di Lina Rota del 28\/11\/2026$/,
      }),
    );
    const input = within(past).getByLabelText<HTMLInputElement>('Promemoria il');
    expect(input.value).toBe('2026-11-28');
    fireEvent.change(input, { target: { value: '2026-12-15' } });
    fireEvent.click(within(past).getByRole('button', { name: 'Salva la data' }));
    await waitFor(() => expect(screen.queryByText('Da giorni passati (1)')).toBeNull());
    expect(calls.find((c) => c.method === 'PATCH')).toEqual({
      method: 'PATCH',
      url: '/api/pazienti/p1/voci/v-passata',
      body: { promemoria: '2026-12-15' },
    });
  });

  it('la data della terapia si sposta sulla terapia; «Annulla» chiude senza cambiare', async () => {
    window.history.pushState({}, '', '/promemoria');
    const calls = stub(() => page(LIST));
    render(<App />);
    const next = (await screen.findByRole('heading', { level: 2, name: 'Prossimi (1)' })).closest(
      'section',
    )!;
    const button = within(next).getByRole('button', {
      name: /^Sposta ?il promemoria di Rita Neri/,
    });
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(within(next).getByRole('button', { name: 'Annulla' }));
    expect(within(next).queryByLabelText('Promemoria il')).toBeNull();
    fireEvent.click(button);
    fireEvent.change(within(next).getByLabelText('Promemoria il'), {
      target: { value: '2027-01-10' },
    });
    fireEvent.click(within(next).getByRole('button', { name: 'Salva la data' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')).toEqual({
      method: 'POST',
      url: '/api/pazienti/p3/terapie/t9/promemoria',
      body: { data: '2027-01-10' },
    });
  });

  it('«Fino al» restringe l’elenco; chi guarda senza poter scrivere non ha pulsanti; il taglio si dice', async () => {
    window.history.pushState({}, '', '/promemoria?fino=2026-12-10');
    const calls = stub((_, query) =>
      page(
        LIST.slice(0, 2).map((r) => ({ ...r, puoSegnare: false })),
        { fino: new URLSearchParams(query).get('fino'), completoFinoA: '2026-12-05' },
      ),
    );
    render(<App />);
    await screen.findByRole('heading', { level: 2, name: 'Di oggi (1)' });
    expect(calls.filter((c) => c.url.startsWith('/api/promemoria')).map((c) => c.url)).toEqual([
      '/api/promemoria?fino=2026-12-10',
    ]);
    expect(screen.queryByRole('button', { name: /Fatto|Sposta/ })).toBeNull();
    expect(screen.getByText(/l'elenco arriva al giorno prima del 05\/12\/2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tutti' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.url.startsWith('/api/promemoria')).at(-1)!.url).toBe(
        '/api/promemoria',
      ),
    );
  });

  it('senza promemoria lo dice; una risposta senza elenco non fa cadere la pagina', async () => {
    window.history.pushState({}, '', '/promemoria');
    stub(() => ({ oggi: '2026-12-01' }));
    render(<App />);
    expect(await screen.findByText('Nessun promemoria da fare.')).toBeTruthy();
  });
});
