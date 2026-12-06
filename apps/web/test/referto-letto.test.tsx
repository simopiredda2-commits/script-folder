import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenRecordsProvider } from '../src/lib/openRecords';
import { handOffReport } from '../src/lib/report-handoff';
import type { ReportFileReading } from '../src/lib/report-reading';
import { SessionProvider } from '../src/lib/session';
import { ExamsPage } from '../src/pages/ExamsPage';

/**
 * Il referto letto nel browser e passato dall'importazione alla pagina degli esami (D370): le righe,
 * la data e il laboratorio si propongono; con un codice fiscale diverso da quello del paziente non
 * si registra finché il medico non dice di aver controllato; il file va con i valori. Servizio
 * finto, dati inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const me = {
  id: 'u1',
  nome: 'Medico inventato',
  ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
  postazione: 'Studio',
  archivio: null,
};

const patient = {
  id: 'p1',
  firstName: 'Paola',
  lastName: 'Inventata',
  sex: 'F',
  birthDate: '1960-02-01',
  birthPlaceName: null,
  fiscalCode: 'XXXXXX00X00X000X',
  phone: null,
  email: null,
  asl: null,
  status: 'active',
  rappresentanti: [],
};

function service() {
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(init.body as string) as Record<string, unknown> });
        return Promise.resolve(json(201, { ids: ['e1'], referto: 'r1' }));
      }
      if (path === '/api/io') return Promise.resolve(json(200, me));
      if (path === '/api/pazienti/p1') return Promise.resolve(json(200, { paziente: patient }));
      if (path === '/api/pazienti/p1/esami')
        return Promise.resolve(json(200, { esami: [], puoScrivere: true }));
      if (path === '/api/pazienti/p1/voci') return Promise.resolve(json(200, { voci: [] }));
      return Promise.resolve(json(404, { message: 'Non trovato (prova)' }));
    }),
  );
  return posts;
}

const reading: ReportFileReading = {
  righe: [
    { esame: 'Glucosio', valore: '92', pagina: 1, unita: 'mg/dl', minimo: '70', massimo: '99' },
  ],
  codiceFiscale: 'YYYYYY00Y00Y000Y',
  dataReferto: '2024-05-02',
  laboratorio: 'Laboratorio di prova Gamma',
  avvisi: [],
  tipo: 'application/pdf',
  metodo: 'testo',
  pagine: 1,
};

describe('referto letto passato alla pagina degli esami (D370)', () => {
  it('propone righe, data e laboratorio; senza il controllo del paziente non registra', async () => {
    const posts = service();
    const bytes = new TextEncoder().encode('%PDF-1.7 referto inventato');
    const file = new File([bytes], 'referto.pdf', { type: 'application/pdf' });
    handOffReport('p1', { file, reading });
    render(
      <SessionProvider>
        <OpenRecordsProvider>
          <MemoryRouter initialEntries={['/pazienti/p1/esami']}>
            <Routes>
              <Route path="/pazienti/:id/esami" element={<ExamsPage />} />
            </Routes>
          </MemoryRouter>
        </OpenRecordsProvider>
      </SessionProvider>,
    );
    await screen.findByText(/Letto dal testo del PDF/);
    const row = within(screen.getByRole('group', { name: /^Esame 1( |$)/ }));
    expect(row.getByLabelText<HTMLInputElement>('Esame').value).toBe('Glucosio');
    expect(row.getByLabelText<HTMLInputElement>('Minimo').value).toBe('70');
    expect(screen.getByLabelText<HTMLInputElement>('Data del referto').value).toBe('2024-05-02');
    expect(screen.getByLabelText<HTMLInputElement>('Laboratorio').value).toBe(
      'Laboratorio di prova Gamma',
    );
    // Il codice fiscale del referto non è quello del paziente: si dice, e non si registra.
    screen.getByText('YYYYYY00Y00Y000Y');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Registra il referto' }));
    await screen.findByText('Controlla che il referto sia di questo paziente e segna la casella.');
    expect(posts).toHaveLength(0);

    await user.click(screen.getByLabelText('Ho controllato sul referto: è di questo paziente'));
    await user.click(screen.getByRole('button', { name: 'Registra il referto' }));
    await screen.findByText(/Registrato 1 esame, con il file del referto allegato/);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.path).toBe('/api/pazienti/p1/esami');
    expect(posts[0]!.body).toMatchObject({
      laboratorio: 'Laboratorio di prova Gamma',
      referto: {
        nome: 'referto.pdf',
        tipo: 'application/pdf',
        contenuto: Buffer.from(bytes).toString('base64'),
      },
    });
    expect(JSON.stringify(posts[0]!.body)).toContain('Glucosio');
  });
});
