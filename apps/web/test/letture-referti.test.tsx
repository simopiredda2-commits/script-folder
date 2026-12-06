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
 * La segreteria prepara la lettura di un referto, il medico la apre e la conferma (D371): chi
 * prepara non vede i risultati e non sceglie riservatezza e problemi; il medico apre la lettura da
 * «Oggi», controlla il paziente e conferma con le sue correzioni. Servizio finto, dati inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const user = (id: string, codice: string, nome: string) => ({
  id,
  nome,
  ruoli: [{ codice, nome: codice }],
  postazione: 'Studio',
  archivio: null,
});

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

const pending = {
  id: 'l1',
  data: '2024-05-02',
  laboratorio: 'Laboratorio di prova Gamma',
  esami: 2,
  daControllare: 1,
  preparataDa: { id: 'u2', nome: 'Segreteria inventata' },
  preparataIl: '2024-05-03T08:30:00.000Z',
  file: { nome: 'referto-gamma.pdf', tipo: 'application/pdf', byte: 1234 },
};

function service(who: 'segreteria' | 'medico') {
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  const doctor = who === 'medico';
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(init.body as string) as Record<string, unknown> });
        return Promise.resolve(json(201, { id: 'l9', ids: ['e1', 'e2'], referto: 'r1' }));
      }
      if (path === '/api/io')
        return Promise.resolve(
          json(
            200,
            doctor
              ? user('u1', 'owner_doctor', 'Medico inventato')
              : user('u2', 'secretary', 'Segreteria inventata'),
          ),
        );
      if (path === '/api/pazienti/p1') return Promise.resolve(json(200, { paziente: patient }));
      if (path === '/api/pazienti/p1/esami')
        return Promise.resolve(
          doctor
            ? json(200, { esami: [], puoScrivere: true })
            : json(403, { errore: 'Azione non prevista per il tuo ruolo' }),
        );
      if (path === '/api/pazienti/p1/letture-referti')
        return Promise.resolve(
          json(200, { letture: [pending], puoConfermare: doctor, utente: doctor ? 'u1' : 'u2' }),
        );
      if (path === '/api/pazienti/p1/letture-referti/l1')
        return Promise.resolve(
          json(200, {
            lettura: {
              ...pending,
              codiceFiscale: null,
              metodo: 'scansione',
              note: 'Seconda pagina poco leggibile',
              risultati: [
                { esame: 'Glucosio', valore: '92', unita: 'mg/dl', minimo: '70', massimo: '99' },
                { esame: 'Colesterolo totale', valore: '2l0', daControllare: true },
              ],
            },
          }),
        );
      if (path === '/api/pazienti/p1/voci') return Promise.resolve(json(200, { voci: [] }));
      return Promise.resolve(json(404, { errore: 'Non trovato (prova)' }));
    }),
  );
  return posts;
}

const page = (entry: string) =>
  render(
    <SessionProvider>
      <OpenRecordsProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/pazienti/:id/esami" element={<ExamsPage />} />
          </Routes>
        </MemoryRouter>
      </OpenRecordsProvider>
    </SessionProvider>,
  );

describe('letture dei referti preparate per il medico (D371)', () => {
  it('la segreteria prepara la lettura con il file; non vede i risultati e può ritirare la sua', async () => {
    const posts = service('segreteria');
    const reading: ReportFileReading = {
      righe: [
        { esame: 'Glucosio', valore: '92', pagina: 1, unita: 'mg/dl' },
        { esame: 'Colesterolo totale', valore: '2l0', pagina: 1, incerto: true },
      ],
      codiceFiscale: 'XXXXXX00X00X000X',
      dataReferto: '2024-05-02',
      laboratorio: 'Laboratorio di prova Gamma',
      avvisi: [],
      tipo: 'application/pdf',
      metodo: 'scansione',
      pagine: 1,
    };
    const bytes = new TextEncoder().encode('%PDF-1.7 referto inventato');
    handOffReport('p1', {
      file: new File([bytes], 'referto.pdf', { type: 'application/pdf' }),
      reading,
    });
    page('/pazienti/p1/esami');
    await screen.findByRole('heading', { name: /Lettura di un referto per il medico/ });
    await screen.findByText('Il codice fiscale del referto è quello del paziente.');
    expect(screen.queryByRole('heading', { name: 'Risultati' })).toBeNull();
    expect(screen.queryByLabelText('Riservati: li vede solo il medico')).toBeNull();
    // La sua lettura in attesa si può ritirare; non si apre per confermare.
    const list = within(screen.getByRole('region', { name: /Letture in attesa del medico/ }));
    list.getByRole('button', { name: 'Ritira la lettura' });
    expect(list.queryByRole('button', { name: 'Apri per confermare' })).toBeNull();

    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Prepara per il medico' }));
    await screen.findByText(/Lettura preparata: 2 esami in attesa del medico/);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.path).toBe('/api/pazienti/p1/letture-referti');
    expect(posts[0]!.body).toMatchObject({
      data: '2024-05-02',
      laboratorio: 'Laboratorio di prova Gamma',
      codiceFiscale: 'XXXXXX00X00X000X',
      metodo: 'scansione',
      risultati: [{ esame: 'Glucosio' }, { esame: 'Colesterolo totale', daControllare: true }],
      referto: { nome: 'referto.pdf', contenuto: Buffer.from(bytes).toString('base64') },
    });
    expect(posts[0]!.body).not.toHaveProperty('riservata');
    expect(posts[0]!.body).not.toHaveProperty('problemi');
  });

  it('il medico apre la lettura da «Oggi», controlla il paziente, corregge e conferma', async () => {
    const posts = service('medico');
    page('/pazienti/p1/esami?lettura=l1');
    await screen.findByRole('heading', { name: /Lettura del referto da confermare/ });
    await screen.findByText(/Lettura preparata da Segreteria inventata, dalla scansione/);
    const link = screen.getByRole('link', { name: 'Apri il file «referto-gamma.pdf»' });
    expect(link.getAttribute('href')).toBe('/api/pazienti/p1/letture-referti/l1/file');
    const second = within(screen.getByRole('group', { name: /^Esame 2( |$)/ }));
    second.getByText('da controllare');
    const value = second.getByLabelText<HTMLInputElement>('Valore');
    expect(value.value).toBe('2l0');

    const u = userEvent.setup();
    await u.clear(value);
    await u.type(value, '210');
    // Il referto non riporta il codice fiscale: senza il controllo non si conferma.
    await u.click(screen.getByRole('button', { name: 'Conferma e registra' }));
    await screen.findByText('Controlla che il referto sia di questo paziente e segna la casella.');
    expect(posts).toHaveLength(0);
    await u.click(screen.getByLabelText('Ho controllato sul referto: è di questo paziente'));
    await u.click(screen.getByRole('button', { name: 'Conferma e registra' }));
    await screen.findByText(/Registrati 2 esami, con il file del referto allegato/);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.path).toBe('/api/pazienti/p1/letture-referti/l1/conferma');
    expect(posts[0]!.body).toMatchObject({
      data: '2024-05-02',
      laboratorio: 'Laboratorio di prova Gamma',
      note: 'Seconda pagina poco leggibile',
      pazienteControllato: true,
      risultati: [
        { esame: 'Glucosio', valore: '92' },
        { esame: 'Colesterolo totale', valore: '210' },
      ],
    });
    expect(JSON.stringify(posts[0]!.body)).not.toContain('daControllare');
    expect(posts[0]!.body).not.toHaveProperty('referto');
  });

  it('la lettura aperta non si mescola con i valori non registrati, che tornano alla chiusura', async () => {
    service('medico');
    page('/pazienti/p1/esami');
    const u = userEvent.setup();
    const first = within(await screen.findByRole('group', { name: /^Esame 1( |$)/ }));
    await u.type(first.getByLabelText('Esame'), 'Sodio');
    await u.type(first.getByLabelText('Valore'), '140');
    const list = within(screen.getByRole('region', { name: /Letture in attesa del medico/ }));
    await u.click(list.getByRole('button', { name: 'Apri per confermare' }));
    await screen.findByRole('heading', { name: /Lettura del referto da confermare/ });
    screen.getByText(/I valori che stavi scrivendo sono messi da parte/);
    const opened = within(screen.getByRole('group', { name: /^Esame 1( |$)/ }));
    expect(opened.getByLabelText<HTMLInputElement>('Esame').value).toBe('Glucosio');
    expect(screen.queryByRole('group', { name: /^Esame 3( |$)/ })).toBeNull();

    await u.click(screen.getByRole('button', { name: 'Chiudi la lettura: resta in attesa' }));
    const back = within(await screen.findByRole('group', { name: /^Esame 1( |$)/ }));
    expect(back.getByLabelText<HTMLInputElement>('Esame').value).toBe('Sodio');
    expect(back.getByLabelText<HTMLInputElement>('Valore').value).toBe('140');
    expect(screen.queryByRole('group', { name: /^Esame 2( |$)/ })).toBeNull();
  });
});
