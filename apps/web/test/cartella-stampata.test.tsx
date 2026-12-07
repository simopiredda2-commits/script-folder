import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

/**
 * La cartella stampata (D388): nel riepilogo del paziente per il titolare, e le cartelle di tutto
 * l'archivio in uno ZIP nell'esportazione. Pazienti inventati.
 */

const PATIENT = {
  id: 'p1',
  firstName: 'Lina',
  lastName: 'Rota',
  sex: 'F',
  birthDate: '1950-01-01',
  birthPlaceName: null,
  fiscalCode: 'RTOLNI50A41X000A',
  phone: null,
  email: null,
  asl: null,
  status: 'active',
  deceasedOn: null,
};

function stub(role: string, canExport: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const path = url.split('?')[0]!;
      let status = 200;
      let body: unknown;
      if (path === '/api/io')
        body = {
          id: 'u1',
          nome: 'Utente inventato',
          ruoli: [{ codice: role, nome: role }],
          postazione: null,
          archivio: { id: 'a1', nome: 'Archivio di prova' },
        };
      else if (path === '/api/oggi')
        body = { data: '2026-11-20', appuntamenti: [], code: { daFirmare: 0 } };
      else if (path === '/api/pazienti/p1')
        body = { paziente: PATIENT, riepilogo: null, puoEsportare: canExport };
      else if (path === '/api/archivi/a1/impostazioni')
        body = { segreteriaLeggeDiario: false, segreteriaLeggeRiepilogo: false };
      else {
        status = 404;
        body = { errore: 'Non trovato' };
      }
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }),
  );
}

const links = (prefix: string) =>
  screen
    .getAllByRole('link')
    .map((a) => [a.textContent?.trim(), a.getAttribute('href')])
    .filter(([, href]) => href?.startsWith(prefix));

describe('cartella stampata (D388)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.pushState({}, '', '/');
  });

  it('nel riepilogo del paziente, per il titolare: un collegamento per formato', async () => {
    stub('owner_doctor', true);
    window.history.pushState({}, '', '/pazienti/p1');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Cartella stampata' })).toBeTruthy();
    expect(links('/api/pazienti/p1/cartella-stampata')).toEqual([
      ['Scarica in PDF', '/api/pazienti/p1/cartella-stampata?formato=pdf'],
      ['Scarica in Word (DOCX)', '/api/pazienti/p1/cartella-stampata?formato=word'],
      ['Scarica in HTML', '/api/pazienti/p1/cartella-stampata?formato=html'],
      ['Scarica in Testo', '/api/pazienti/p1/cartella-stampata?formato=testo'],
    ]);
  });

  it('chi non può esportare non la vede', async () => {
    stub('secretary', false);
    window.history.pushState({}, '', '/pazienti/p1');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Riepilogo' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Cartella stampata' })).toBeNull();
    expect(links('/api/pazienti/p1/cartella-stampata')).toEqual([]);
  });

  it('nell’esportazione dell’archivio, le cartelle di tutti in uno ZIP', async () => {
    stub('owner_doctor', true);
    window.history.pushState({}, '', '/archivio?sezione=esportazione');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Cartelle stampate' })).toBeTruthy();
    expect(links('/api/esportazione')).toEqual([
      ['Scarica in JSON (un file)', '/api/esportazione?formato=json'],
      ['Scarica in CSV (un file per tabella, in ZIP)', '/api/esportazione?formato=csv'],
      ['Scarica in PDF, in ZIP', '/api/esportazione/cartelle?formato=pdf'],
      ['Scarica in Word (DOCX), in ZIP', '/api/esportazione/cartelle?formato=word'],
      ['Scarica in HTML, in ZIP', '/api/esportazione/cartelle?formato=html'],
      ['Scarica in Testo, in ZIP', '/api/esportazione/cartelle?formato=testo'],
    ]);
    // Con i file degli allegati per difetto; senza i file, solo l'elenco con le impronte (D380).
    expect(screen.getByLabelText<HTMLInputElement>('Con i file degli allegati').checked).toBe(true);
    fireEvent.click(screen.getByLabelText('Senza i file: solo l’elenco'));
    expect(links('/api/esportazione?').slice(0, 2)).toEqual([
      ['Scarica in JSON (un file)', '/api/esportazione?formato=json&allegati=senza-file'],
      [
        'Scarica in CSV (un file per tabella, in ZIP)',
        '/api/esportazione?formato=csv&allegati=senza-file',
      ],
    ]);
  });
});
