import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../src/lib/session';
import { RegionalRegistrySection } from '../src/pages/RegionalRegistrySection';

/**
 * Le parole dell'anagrafe regionale degli assistiti della regione dello studio (D302): le pagine
 * non nominano nessuna regione; il nome dell'anagrafe, con l'articolo e le preposizioni, arriva con
 * i dati dell'utente. Senza, le parole generiche. L'anagrafe qui è inventata.
 */

function stubService(anagrafeRegionale: unknown, state: object) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const path = url.split('?')[0];
      const body =
        path === '/api/io'
          ? {
              id: 'u1',
              nome: 'Dott.ssa Titolare Inventata',
              ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
              postazione: 'Studio',
              archivio: { id: 'a1', nome: 'Archivio di prova' },
              anagrafeRegionale,
            }
          : path === '/api/pazienti/p1/anagrafe'
            ? state
            : {};
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }),
  );
}

const STATE = {
  disponibile: true,
  motivo: null,
  ambiente: 'simulator',
  idAnagrafe: 'ARI000000001',
  controllatoIl: '2026-11-30T08:00:00Z',
  esito: 'aggiornato',
  messaggio: null,
  aggiornatoIl: '2026-11-30T08:00:00Z',
  differenze: [],
  variazioni: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = () =>
  render(
    <SessionProvider>
      <MemoryRouter>
        <RegionalRegistrySection patientId="p1" canWrite onUpdated={() => undefined} />
      </MemoryRouter>
    </SessionProvider>,
  );

describe('parole dell’anagrafe regionale (D302)', () => {
  it('con l’anagrafe della regione: il suo nome, con le preposizioni che vuole', async () => {
    stubService(
      {
        nome: 'ARI',
        il: 'l’ARI',
        in: 'nell’ARI',
        da: 'dall’ARI',
        con: 'con l’ARI',
        di: 'dell’ARI',
        su: 'sull’ARI',
      },
      STATE,
    );
    show();
    expect(await screen.findByRole('heading', { name: 'ARI, anagrafe regionale' })).toBeTruthy();
    expect(await screen.findByText('Allineato con l’ARI')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Aggiorna dall’ARI' })).toBeTruthy();
    expect(screen.getByText('Identificativo dell’ARI')).toBeTruthy();
    expect(screen.getByText('Nessuna variazione arrivata dall’ARI.')).toBeTruthy();
  });

  it('senza anagrafe nella regione: parole generiche, e il motivo che dice il servizio', async () => {
    stubService(null, {
      ...STATE,
      disponibile: false,
      motivo:
        'La regione dello studio non ha ancora, nel programma, l’anagrafe regionale degli assistiti: esenzioni e scelte si inseriscono a mano',
      ambiente: null,
      idAnagrafe: null,
      esito: null,
    });
    show();
    expect(await screen.findByRole('heading', { name: 'Anagrafe regionale' })).toBeTruthy();
    expect(
      await screen.findByText(/non ha ancora, nel programma, l’anagrafe regionale/),
    ).toBeTruthy();
    // Niente pulsante: non c'è un'anagrafe da cui aggiornare.
    expect(screen.queryByRole('button', { name: /Aggiorna/ })).toBeNull();
    expect(screen.getByText('Nessuna variazione arrivata dall’anagrafe regionale.')).toBeTruthy();
  });
});
