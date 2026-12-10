import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SourceSearch, type SourceSearchResponse } from '../src/components/SourceSearch';
import { SessionProvider } from '../src/lib/session';
import { DataSearchPage } from '../src/pages/DataSearchPage';

/**
 * «Cerca nelle fonti» (D460): la scheda c'è solo se lo studio l'ha accesa; la domanda e le fonti
 * scelte vanno al servizio; i passi tornano con le parole evidenziate, la fonte, la data e il
 * collegamento che si apre in una finestra nuova senza dire da dove si arriva. Il servizio è finto.
 */
const TITLE = 'Morbillo';
const TEXT = 'Morbillo: segnalazione entro 12 ore';
const RESULT: SourceSearchResponse = {
  parole: ['morbillo', 'segnalazione'],
  nonTrovate: ['zzzz'],
  gruppi: [
    {
      fonte: 'atti',
      titolo: 'Atti ufficiali',
      risultati: [
        {
          tipo: 'atto',
          fonte: 'Malattie infettive · DM di prova',
          titolo: TITLE,
          dove: 'Allegato A',
          testo: TEXT,
          motivo: null,
          data: '2026-08-07',
          etichettaData: 'in vigore dal',
          collegamenti: [{ etichetta: 'Apri la fonte', url: 'https://esempio.invalid/atto' }],
          evidenze: { titolo: [[0, 8]], testo: [[10, 22]] },
          nota: null,
        },
      ],
      altri: 0,
    },
  ],
  servizio: 'indice delle fonti del programma',
  versioni: [{ titolo: 'Malattie infettive', etichetta: 'DM di prova', data: '2026-08-07' }],
};

interface Call {
  path: string;
  method: string;
  body: unknown;
}

function fakeService(
  ricercaFonti: boolean | undefined,
  search: { status?: number; body: unknown },
) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      calls.push({
        path,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      const answer =
        path === '/api/io'
          ? {
              body: {
                id: 'u1',
                nome: 'Dott.ssa Titolare Inventata',
                ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
                postazione: 'Studio',
                archivio: { id: 'a1', nome: 'Archivio di prova' },
                ricercaFonti,
              },
            }
          : path === '/api/fonti/ricerca'
            ? search
            : { body: { farmaci: [], prestazioni: [], versioni: [] } };
      return Promise.resolve(
        new Response(JSON.stringify(answer.body), {
          status: answer.status ?? 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }),
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const page = () =>
  render(
    <SessionProvider>
      <MemoryRouter>
        <DataSearchPage />
      </MemoryRouter>
    </SessionProvider>,
  );

describe('cerca nelle fonti (D460)', () => {
  it('la scheda c’è solo se lo studio ha acceso la ricerca', async () => {
    fakeService(true, { body: RESULT });
    page();
    expect(await screen.findByRole('button', { name: /Cerca nelle fonti/ })).toBeTruthy();
    cleanup();
    fakeService(false, { body: RESULT });
    page();
    await screen.findByRole('button', { name: /Prestazioni/ });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Cerca nelle fonti/ })).toBeNull(),
    );
  });

  it('domanda e fonti scelte al servizio; passi evidenziati, con la data e il collegamento', async () => {
    const calls = fakeService(true, { body: RESULT });
    const user = userEvent.setup();
    render(<SourceSearch />);
    await user.type(screen.getByLabelText('Domanda'), 'morbillo segnalazione zzzz');
    const boxes = within(screen.getByRole('group', { name: 'Fonti' })).getAllByRole('checkbox');
    await user.click(boxes[2]!);
    await user.click(screen.getByRole('button', { name: 'Cerca' }));
    await screen.findByRole('heading', { level: 2, name: 'Atti ufficiali' });
    const sent = calls.find((c) => c.path === '/api/fonti/ricerca')!;
    expect(sent.method).toBe('POST');
    expect(sent.body).toEqual({ domanda: 'morbillo segnalazione zzzz', fonti: ['atti', 'aifa'] });
    expect(screen.getByText(/Parole cercate: morbillo, segnalazione\./)).toBeTruthy();
    expect(screen.getByText(/Non sono nelle fonti scelte, e non contano: zzzz/)).toBeTruthy();
    const marks = [...document.querySelectorAll('mark.evidenza')].map((m) => m.textContent);
    expect(marks).toEqual(['Morbillo', 'segnalazione']);
    const link = screen.getByRole('link', { name: /Apri la fonte/ });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(screen.getByText(/in vigore dal 07\/08\/2026/)).toBeTruthy();
    expect(screen.getByText(/Cercato con: indice delle fonti del programma/)).toBeTruthy();
  });

  it('il rifiuto del servizio si legge, senza risultati', async () => {
    fakeService(true, {
      status: 400,
      body: { errore: 'La domanda contiene un codice fiscale: toglilo e cerca di nuovo.' },
    });
    const user = userEvent.setup();
    render(<SourceSearch />);
    await user.type(screen.getByLabelText('Domanda'), 'terapia di RSSMRA80A01H501U');
    await user.click(screen.getByRole('button', { name: 'Cerca' }));
    expect(await screen.findByText(/contiene un codice fiscale/)).toBeTruthy();
    expect(screen.queryByText(/Parole cercate/)).toBeNull();
  });
});
