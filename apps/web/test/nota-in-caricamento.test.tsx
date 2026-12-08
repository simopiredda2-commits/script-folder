import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PatientNoteSection } from '../src/components/PatientNote';

/**
 * La nota del paziente si carica per conto suo, in cima alla cartella: finché non arriva, la
 * sezione lo dice, con lo stato di caricamento annunciato. A chi non legge il diario il servizio
 * risponde 403 e la sezione sparisce, e le sezioni sotto salgono: chi usa la pagina, e la prova
 * della dimostrazione, sanno che la pagina non è ancora ferma (giro 982 con WebKit). Servizio
 * finto, dati inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** La nota risponde solo quando la prova apre il cancello. */
function serveNote(answer: () => Response) {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.split('?')[0] === '/api/pazienti/p1/nota'
        ? gate.then(answer)
        : Promise.resolve(json(404, { errore: 'Non trovato' })),
    ),
  );
  return open;
}

const heading = () => screen.queryByRole('heading', { name: /Nota sul paziente/ });

it('nota in caricamento: la sezione lo dice; a chi non legge il diario poi sparisce', async () => {
  const open = serveNote(() => json(403, { errore: 'La segreteria non legge il diario clinico' }));
  render(<PatientNoteSection patientId="p1" />);
  expect(heading()).not.toBeNull();
  expect(screen.getByRole('status').textContent).toMatch(/^Caricamento/);
  open();
  await vi.waitFor(() => expect(heading()).toBeNull());
  expect(screen.queryByRole('status')).toBeNull();
});

it('nota arrivata: lo stato di caricamento se ne va', async () => {
  const open = serveNote(() =>
    json(200, { nota: null, versioniPrecedenti: [], puoScrivere: false }),
  );
  render(<PatientNoteSection patientId="p1" />);
  expect(screen.getByRole('status').textContent).toMatch(/^Caricamento/);
  open();
  await screen.findByText('Nessuna nota.');
  expect(screen.queryByRole('status')).toBeNull();
});
