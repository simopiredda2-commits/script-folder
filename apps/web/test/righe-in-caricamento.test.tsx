import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { SessionProvider } from '../src/lib/session';
import { SignQueuePage } from '../src/pages/SignQueuePage';

/**
 * Le righe delle ricette in coda si caricano per conto loro (D340): finché non arrivano, la
 * ricetta lo dice, con lo stato di caricamento annunciato, e il suo controllo delle regole non è
 * ancora partito. Arrivando, le righe allungano la pagina: chi la usa, e la prova della
 * dimostrazione, sanno che non è ancora ferma. Servizio finto, dati inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const doctor = {
  id: 'u1',
  nome: 'Medico inventato',
  ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
  postazione: 'Studio',
  archivio: null,
};

/** Una coda con una ricetta della paziente inventata. */
const queue = (id: string, extra: object = {}) => ({
  pazienti: [
    {
      paziente: { id: 'p1', nome: 'Paola', cognome: 'Inventata', codiceFiscale: 'XXX' },
      ricette: [
        {
          id,
          tipo: 'pharma_ssn',
          preparataIl: '2026-11-20T09:00:00Z',
          preparataDa: 'Segreteria inventata',
          righe: 1,
          errore: null,
          tipoErrore: null,
          firmabile: true,
          ...extra,
        },
      ],
    },
  ],
});

it('righe in caricamento: la ricetta lo dice, poi mostra le righe e fa il controllo (D340)', async () => {
  // Le righe arrivano solo quando la prova apre il cancello.
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const path = url.split('?')[0]!;
      if (path === '/api/io') return Promise.resolve(json(200, doctor));
      if (path === '/api/ricette/da-firmare') return Promise.resolve(json(200, queue('r1')));
      if (path === '/api/ricette/senza-risposta')
        return Promise.resolve(
          json(
            200,
            queue('r3', {
              firmataIl: '2026-11-20T09:05:00Z',
              firmataDa: 'Medico inventato',
              esitoDal: '2026-11-20T09:20:00Z',
            }),
          ),
        );
      if (
        path === '/api/ricette/in-bozza' ||
        path === '/api/ricette/confermate' ||
        path === '/api/ricette/non-inviate'
      )
        return Promise.resolve(json(200, { pazienti: [] }));
      if (path === '/api/ricette-rosse') return Promise.resolve(json(200, { ricette: [] }));
      if (path === '/api/pazienti/p1/ricette')
        return gate.then(() =>
          json(200, {
            ricette: ['r1', 'r3'].map((id) => ({
              id,
              righe: [
                {
                  id: `l-${id}`,
                  drugName: 'Farmaco di prova 5 mg',
                  serviceDescription: null,
                  quantity: 1,
                },
              ],
            })),
          }),
        );
      if (path === '/api/ricette/r1/controlla')
        return Promise.resolve(
          json(200, { versioneRegole: 'prova-1', problemi: [], bloccanti: 0 }),
        );
      if (path === '/api/credenziali/stato')
        return Promise.resolve(json(200, { pronte: true, mancano: [] }));
      return Promise.resolve(json(404, { errore: 'Non trovato' }));
    }),
  );
  render(
    <SessionProvider>
      <MemoryRouter>
        <SignQueuePage />
      </MemoryRouter>
    </SessionProvider>,
  );

  // Da firmare e senza risposta: tutte e due le ricette dicono che le righe si caricano.
  const loading = await screen.findAllByText('Caricamento dei dati della ricetta…');
  expect(loading).toHaveLength(2);
  for (const el of loading) {
    expect(el.getAttribute('role')).toBe('status');
    expect(el.classList.contains('stato-caricamento')).toBe(true);
  }
  expect(screen.queryByText(/^Controllo in corso/)).toBeNull();

  open();
  expect(await screen.findAllByText('Farmaco di prova 5 mg × 1')).toHaveLength(2);
  expect(screen.queryByText('Caricamento dei dati della ricetta…')).toBeNull();
  expect(await screen.findByText('Regole di prescrizione, versione prova-1')).toBeTruthy();
});
