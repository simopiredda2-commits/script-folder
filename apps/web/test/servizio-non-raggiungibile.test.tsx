import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, asApiError } from '../src/lib/api';
import { OpenRecordsProvider } from '../src/lib/openRecords';
import { SessionProvider } from '../src/lib/session';
import { LoginPage } from '../src/pages/LoginPage';
import { RecordPage, type TherapyFull } from '../src/pages/RecordPage';

/**
 * Un'azione che non riesce lo dice sempre (giro 737). Quando la risposta del servizio non arriva
 * (rete assente, servizio fermo, risposta che non si legge) la chiamata finisce con un errore che
 * non è del servizio: in 22 punti dell'interfaccia quell'errore si scartava, e la pagina restava
 * com'era, senza messaggio. Ora diventa «Servizio non raggiungibile». Dati inventati, servizio
 * finto.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const SRC = join(import.meta.dirname, '..', 'src');
const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? listFiles(join(dir, e.name))
      : /\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

/** Un errore che non è del servizio trasformato in niente: `e instanceof ApiError ? e : null`. */
const SWALLOWED = /\b(\w+) instanceof ApiError\s*\?\s*\1\s*:\s*null\b/;

const PATIENT_ID = '00000000-0000-4000-8000-000000000007';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

const therapy: TherapyFull = {
  id: 't1',
  drugName: 'Farmaco cronico di prova 5 mg',
  drugAic: null,
  activeIngredient: 'Provalina',
  kind: 'chronic',
  status: 'active',
  dose: '1',
  doseUnit: 'compressa',
  frequency: 'una volta al giorno',
  timeOfDay: null,
  aifaNote: null,
  reserved: false,
  important: false,
  atc: null,
  drugClass: null,
  equivalenceGroup: null,
  dpc: false,
  route: null,
  unitsPerDay: null,
  startOn: '2026-01-01',
  endOn: null,
  packsPerPrescription: 1,
  indicationEntryId: null,
  habitualExemptionCode: null,
  suggestedByName: null,
  suggestedByFacility: null,
  suggestedOn: null,
  patientInstructions: null,
  notReimbursable: false,
  byActiveIngredient: false,
  notSubstitutable: false,
  notSubstitutableReason: null,
  notSubstitutableCode: null,
  multiPrescription: false,
  suggestedS: false,
  hospitalH: false,
  suspendedReason: null,
};

describe('servizio non raggiungibile: il messaggio c’è sempre (giro 737)', () => {
  it('un errore del servizio resta com’è; un altro diventa «Servizio non raggiungibile»', () => {
    const fromService = new ApiError(409, 'Terapia non attiva');
    expect(asApiError(fromService)).toBe(fromService);
    for (const other of [new TypeError('NetworkError'), new SyntaxError('JSON'), 'testo', null]) {
      const e = asApiError(other);
      expect(e).toBeInstanceOf(ApiError);
      expect([e.status, e.message]).toEqual([0, 'Servizio non raggiungibile']);
    }
  });

  it('nell’interfaccia nessun errore si scarta in silenzio', () => {
    expect(SWALLOWED.test('setError(e instanceof ApiError ? e : null);')).toBe(true);
    expect(SWALLOWED.test('setError(err instanceof ApiError ? err : null)')).toBe(true);
    expect(SWALLOWED.test('setError(asApiError(e));')).toBe(false);
    const found = listFiles(SRC).flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .filter((line) => SWALLOWED.test(line))
        .map((line) => `${relative(SRC, f)}: ${line.trim()}`),
    );
    expect(found, found.join('\n')).toEqual([]);
  });

  it('accesso con il servizio fermo: la pagina lo dice', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url === '/api/accesso'
          ? Promise.reject(new TypeError('NetworkError when attempting to fetch resource.'))
          : json({ errore: 'Accesso richiesto' }, 401),
      ),
    );
    render(
      <SessionProvider>
        <LoginPage />
      </SessionProvider>,
    );
    await userEvent.type(await screen.findByLabelText('Nome utente'), 'medico');
    await userEvent.type(screen.getByLabelText('Password'), 'giusta');
    await userEvent.click(screen.getByRole('button', { name: 'Continua' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Servizio non raggiungibile');
  });

  it('«Ripeti» della segreteria senza risposta del servizio: la cartella lo dice', async () => {
    const posted: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          posted.push(url);
          return Promise.reject(new Error('Il servizio non ha risposto'));
        }
        if (url === '/api/io')
          return json({
            id: 'u1',
            nome: 'Segreteria inventata',
            ruoli: [{ codice: 'secretary', nome: 'Segreteria' }],
            postazione: 'Studio',
            archivio: null,
          });
        if (url === `/api/pazienti/${PATIENT_ID}`)
          return json({
            paziente: {
              id: PATIENT_ID,
              firstName: 'Paziente',
              lastName: 'Inventato',
              sex: 'F',
              birthDate: '1950-01-01',
              birthPlaceName: null,
              fiscalCode: 'NVNPZN50A41X000X',
              phone: null,
              email: null,
              asl: null,
              status: 'active',
            },
            riepilogo: null,
          });
        if (url === `/api/pazienti/${PATIENT_ID}/terapie`) return json({ terapie: [therapy] });
        if (url === `/api/pazienti/${PATIENT_ID}/prestazioni-prescritte`)
          return json({ prestazioni: [] });
        return json({ errore: 'Non c’è' }, 404);
      }),
    );
    render(
      <SessionProvider>
        <OpenRecordsProvider>
          <MemoryRouter initialEntries={[`/pazienti/${PATIENT_ID}`]}>
            <Routes>
              <Route path="/pazienti/:id" element={<RecordPage />} />
            </Routes>
          </MemoryRouter>
        </OpenRecordsProvider>
      </SessionProvider>,
    );
    await userEvent.click(
      await screen.findByLabelText('Seleziona Farmaco cronico di prova 5 mg da ripetere'),
    );
    await userEvent.click(screen.getByRole('button', { name: /Ripeti 1 terapia/ }));
    const alert = await screen.findByText('Servizio non raggiungibile');
    expect(alert.closest('[role="alert"]')).not.toBeNull();
    expect(posted).toEqual([`/api/pazienti/${PATIENT_ID}/ricette/ripeti`]);
    // La scelta resta: si può riprovare quando il servizio risponde.
    expect(screen.getByRole('button', { name: /Ripeti 1 terapia/ })).toBeTruthy();
  });
});
