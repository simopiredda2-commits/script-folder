import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DayPrescriptions,
  dayHref,
  dayTotals,
  shiftDay,
  totalsOf,
  type DayResponse,
} from '../src/components/DayPrescriptions';
import { studioToday } from '../src/lib/format';

/**
 * «Farmaci prescritti nel giorno» nella pagina «Ricette» (D356): giorno e paziente
 * nell'indirizzo, i pulsanti dei giorni, il filtro sul paziente. Dati inventati, servizio finto.
 */

const PATIENT = { id: 'p1', nome: 'Paziente', cognome: 'Inventato', codiceFiscale: 'X' };

const DAY: DayResponse = {
  il: '2026-11-10',
  paziente: null,
  pazienti: [
    {
      paziente: PATIENT,
      ricette: [
        {
          id: 'r1',
          tipo: 'pharma_ssn',
          stato: 'sent',
          ora: '2026-11-10T09:42:00.000Z',
          nre: '0101A4000000001',
          medico: 'Medico inventato',
          programma: null,
          farmaci: [
            { farmaco: 'Farmaco di prova 5 mg', confezioni: 2 },
            { farmaco: 'Altro farmaco di prova', confezioni: 1 },
          ],
        },
        {
          id: 'passata:h1',
          tipo: null,
          stato: 'altro_programma',
          ora: null,
          nre: null,
          medico: null,
          programma: 'Programma di prova',
          farmaci: [{ farmaco: 'Farmaco di prima', confezioni: null }],
        },
      ],
    },
  ],
  totali: { pazienti: 1, ricette: 2, confezioni: 3, senzaQuantita: 1 },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Where() {
  const { search } = useLocation();
  return <output data-testid="indirizzo">{search}</output>;
}

function show(url: string, body: (u: string) => DayResponse = () => DAY) {
  const fetch = vi.fn((u: string) =>
    Promise.resolve(new Response(JSON.stringify(body(u)), { status: 200 })),
  );
  vi.stubGlobal('fetch', fetch);
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/ricette"
          element={
            <>
              <DayPrescriptions />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
  const asked = () => fetch.mock.calls.map(([u]) => u);
  return { asked };
}

describe('farmaci prescritti nel giorno (D356)', () => {
  it('shiftDay: giorni, mesi e anni, anche col cambio dell’ora legale', () => {
    expect(shiftDay('2026-11-10', -1)).toBe('2026-11-09');
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDay('2026-03-29', 1)).toBe('2026-03-30');
    expect(shiftDay('2026-10-25', -1)).toBe('2026-10-24');
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('i totali si contano sulle ricette mostrate, come quelli del servizio', () => {
    expect(totalsOf(DAY.pazienti)).toEqual(DAY.totali);
    expect(totalsOf([])).toEqual({ pazienti: 0, ricette: 0, confezioni: 0, senzaQuantita: 0 });
  });

  it('una risposta senza i dati attesi non fa cadere la pagina', async () => {
    show('/ricette?il=2026-11-10', () => ({}) as unknown as DayResponse);
    await screen.findByText(/nessun farmaco prescritto/);
    expect(screen.getByText('Martedì 10 novembre 2026')).toBeTruthy();
  });

  it('dayHref e dayTotals', () => {
    expect(dayHref('2026-11-10', 'p1')).toBe('/ricette?il=2026-11-10&paziente=p1#nel-giorno');
    expect(dayHref('2026-11-10')).toBe('/ricette?il=2026-11-10#nel-giorno');
    expect(dayTotals(DAY.totali)).toBe(
      '1 paziente · 2 ricette · 3 confezioni (1 farmaco senza quantità)',
    );
    expect(dayTotals({ pazienti: 2, ricette: 3, confezioni: 1, senzaQuantita: 0 })).toBe(
      '2 pazienti · 3 ricette · 1 confezione',
    );
    expect(dayTotals({ pazienti: 0, ricette: 0, confezioni: 0, senzaQuantita: 0 })).toBe(
      'nessun farmaco prescritto',
    );
  });

  it('un paziente in un giorno: le ricette, i farmaci e «Tutti i pazienti»', async () => {
    const { asked } = show('/ricette?il=2026-11-10&paziente=p1', () => ({
      ...DAY,
      paziente: PATIENT,
    }));
    await screen.findByText('Martedì 10 novembre 2026');
    expect(asked()).toEqual(['/api/ricette/del-giorno?il=2026-11-10&paziente=p1']);
    expect(screen.getByText(/^Solo/).textContent).toBe(
      'Solo Paziente Inventato · Tutti i pazienti',
    );
    const item = screen.getByRole('link', { name: 'Paziente Inventato' }).closest('li')!;
    expect([...item.querySelectorAll('.ricetta-del-giorno > p')].map((p) => p.textContent)).toEqual(
      [
        'Farmaceutica SSN · inviata alle 10:42 · NRE 0101A4000000001 · Medico inventato',
        'Con un altro programma (Programma di prova)',
      ],
    );
    expect(
      within(item)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(
      expect.arrayContaining([
        'Farmaco di prova 5 mg × 2',
        'Altro farmaco di prova × 1',
        'Farmaco di prima × quantità non indicata',
      ]),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tutti i pazienti' }));
    await waitFor(() => expect(asked().at(-1)).toBe('/api/ricette/del-giorno?il=2026-11-10'));
    expect(screen.getByTestId('indirizzo').textContent).toBe('?il=2026-11-10');
  });

  it('«Giorno prima», «Giorno dopo» e «Oggi»; il campo del giorno', async () => {
    const { asked } = show('/ricette?il=2026-11-10');
    await screen.findByText('Martedì 10 novembre 2026');
    fireEvent.click(screen.getByRole('button', { name: 'Giorno prima' }));
    await waitFor(() => expect(asked().at(-1)).toBe('/api/ricette/del-giorno?il=2026-11-09'));
    fireEvent.click(screen.getByRole('button', { name: 'Giorno dopo' }));
    await waitFor(() => expect(asked().at(-1)).toBe('/api/ricette/del-giorno?il=2026-11-10'));
    fireEvent.change(screen.getByLabelText('Giorno'), { target: { value: '2026-10-02' } });
    await waitFor(() => expect(asked().at(-1)).toBe('/api/ricette/del-giorno?il=2026-10-02'));
    // Oggi resta fuori dall'indirizzo, e dopo oggi non si va.
    fireEvent.click(screen.getByRole('button', { name: 'Oggi' }));
    await waitFor(() => expect(asked().at(-1)).toBe(`/api/ricette/del-giorno?il=${studioToday()}`));
    expect(screen.getByTestId('indirizzo').textContent).toBe('');
    expect(screen.queryByRole('button', { name: 'Giorno dopo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Oggi' })).toBeNull();
  });

  it('senza giorno nell’indirizzo, oggi; un giorno vuoto lo dice', async () => {
    const today = studioToday();
    const { asked } = show('/ricette', (u) => ({
      ...DAY,
      il: new URL(u, 'http://x').searchParams.get('il')!,
      pazienti: [],
      totali: { pazienti: 0, ricette: 0, confezioni: 0, senzaQuantita: 0 },
    }));
    await screen.findByText(/nessun farmaco prescritto/);
    expect(asked()).toEqual([`/api/ricette/del-giorno?il=${today}`]);
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Giorno').max).toBe(today);
  });
});
