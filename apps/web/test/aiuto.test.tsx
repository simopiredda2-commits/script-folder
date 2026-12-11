import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageHeader } from '../src/components/common';
import { GuidedTour } from '../src/components/Help';
import { HelpPage } from '../src/pages/HelpPage';

/**
 * Le istruzioni nelle pagine (D465): il «?» accanto al titolo porta al capitolo della pagina, il
 * capitolo offre la visita guidata della pagina da cui si arriva, la visita evidenzia, scrive nei
 * campi di ricerca, si ferma con «Pausa» e si chiude; il PDF arriva dal servizio.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Una pagina dei pazienti finta, con gli elementi della visita guidata. */
function FakePatients() {
  const [q, setQ] = useState('');
  return (
    <>
      <PageHeader title="Pazienti" />
      <input
        data-guida="pazienti-cerca"
        type="search"
        aria-label="Cerca un paziente"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <p>Cercato: {q}</p>
      <ul data-guida="pazienti-risultati" />
      <GuidedTour />
    </>
  );
}

const app = (entry: string | { pathname: string; state?: unknown }) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/pazienti" element={<FakePatients />} />
        <Route path="/aiuto" element={<HelpPage />} />
        <Route path="/aiuto/:capitolo" element={<HelpPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('istruzioni nelle pagine (D465)', () => {
  it('il «?» accanto al titolo apre il capitolo della pagina, con «Mostrami come si fa»', async () => {
    app('/pazienti');
    await userEvent.click(screen.getByRole('link', { name: 'Aiuto: Pazienti' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Pazienti' })).toBeTruthy();
    expect(screen.getByText(/La ricerca dei pazienti per cognome/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Pazienti' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByRole('link', { name: /Torna alla pagina/ }).getAttribute('href')).toBe(
      '/pazienti',
    );
    expect(screen.getByRole('button', { name: /Mostrami come si fa/ })).toBeTruthy();
  });

  it('senza la pagina di partenza la visita non parte: si dice come farla partire', () => {
    app('/aiuto/pazienti');
    expect(screen.queryByRole('button', { name: /Mostrami come si fa/ })).toBeNull();
    expect(screen.getByText(/La visita guidata parte dalla pagina/)).toBeTruthy();
  });

  it('l’indice è diviso come i menu; un capitolo che non c’è torna all’indice', () => {
    app('/aiuto/non-esiste');
    expect(screen.getByRole('heading', { level: 1, name: 'Aiuto' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Cartella: Terapie' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Nuova ricetta (farmaci)' })).toBeTruthy();
  });

  it('la visita guidata evidenzia, scrive nel campo di ricerca, si ferma e si chiude', async () => {
    app('/pazienti');
    await userEvent.click(screen.getByRole('link', { name: 'Aiuto: Pazienti' }));
    await userEvent.click(screen.getByRole('button', { name: /Mostrami come si fa/ }));
    const panel = await screen.findByRole('dialog', { name: 'Visita guidata: Pazienti' });
    expect(panel.textContent).toMatch(/Passo 1 di 3/);
    await waitFor(() => expect(screen.getByText('Cercato: Berti')).toBeTruthy(), { timeout: 4000 });
    expect(document.querySelector('.guida-cornice')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Pausa' }));
    expect(panel.textContent).toMatch(/in pausa/);
    expect(document.querySelector('.guida-lampeggia')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Avanti' }));
    expect(panel.textContent).toMatch(/Passo 2 di 3/);
    await userEvent.click(screen.getByRole('button', { name: 'Indietro' }));
    expect(panel.textContent).toMatch(/Passo 1 di 3/);
    await userEvent.click(screen.getByRole('button', { name: 'Chiudi la visita' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Si torna alla pagina, senza visita: il campo resta come la visita l'ha lasciato.
    expect(screen.getByText('Cercato: Berti')).toBeTruthy();
  });

  it('un passo il cui elemento non c’è lo dice, dopo averlo cercato', async () => {
    app({ pathname: '/pazienti', state: { visita: 'pazienti' } });
    await userEvent.click(await screen.findByRole('button', { name: 'Avanti' }));
    await userEvent.click(screen.getByRole('button', { name: 'Avanti' }));
    expect(screen.getByRole('button', { name: 'Fine' })).toBeTruthy();
    expect(
      await screen.findByText(/non è nella pagina in questo momento/, {}, { timeout: 4000 }),
    ).toBeTruthy();
  });

  it('il PDF delle istruzioni arriva dal servizio', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        calls.push(url);
        return Promise.resolve(
          new Response('%PDF-1.7', { status: 200, headers: { 'content-type': 'application/pdf' } }),
        );
      }),
    );
    const open = vi.fn(() => null);
    vi.stubGlobal('open', open);
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = vi.fn(() => 'blob:istruzioni');
        static override revokeObjectURL = vi.fn();
      },
    );
    app('/aiuto');
    await userEvent.click(screen.getByRole('button', { name: /Scarica le istruzioni in PDF/ }));
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(calls).toEqual(['/api/aiuto/istruzioni.pdf']);
  });
});
