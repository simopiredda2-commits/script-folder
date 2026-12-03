import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../src/lib/session';
import { CertificatesPage } from '../src/pages/CertificatesPage';

/**
 * Modulo del certificato di malattia (D325): il ruolo del medico del fac-simile del DM 18/4/2012,
 * l'avviso sul giorno prima della visita (circolare INPS n. 92 del 4/9/2026) e gli aiuti su evento
 * traumatico e agevolazioni. Servizio finto, dati inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const me = {
  id: 'u1',
  nome: 'Medico inventato',
  ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
  postazione: 'Studio',
  archivio: null,
};

/** Il servizio finto: nessun certificato; la bozza creata torna con l'identificativo. */
function service() {
  const posts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      if (path === '/api/io') return Promise.resolve(json(200, me));
      if (path === '/api/pazienti/p1')
        return Promise.resolve(
          json(200, { paziente: { firstName: 'Paola', lastName: 'Inventata' } }),
        );
      if (path === '/api/pazienti/p1/certificati' && init?.method === 'POST') {
        posts.push(JSON.parse(init.body as string) as Record<string, unknown>);
        return Promise.resolve(json(201, { id: 'c9' }));
      }
      if (path === '/api/pazienti/p1/certificati')
        return Promise.resolve(
          json(200, {
            certificati: [],
            residenza: null,
            recapiti: { email: false, telefono: false, emailDatore: false },
          }),
        );
      if (path === '/api/certificati/c9/controlla')
        return Promise.resolve(json(200, { problemi: [] }));
      return Promise.resolve(json(200, {}));
    }),
  );
  return posts;
}

async function newForm() {
  render(
    <SessionProvider>
      <MemoryRouter initialEntries={['/pazienti/p1/certificati']}>
        <Routes>
          <Route path="/pazienti/:id/certificati" element={<CertificatesPage />} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Nuovo certificato' }));
  return screen.findByRole('form', { name: 'Nuovo certificato' });
}

describe('modulo del certificato di malattia (D325)', () => {
  it('«Opera nel ruolo di»: medico SSN per difetto; la scelta va al servizio', async () => {
    const posts = service();
    await newForm();
    expect(screen.getByRole('radio', { name: 'Medico SSN' })).toHaveProperty('checked', true);
    expect(screen.getByRole('radio', { name: 'Libero professionista' })).toHaveProperty(
      'checked',
      false,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Libero professionista' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salva e controlla' }));
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ ruolo: 'P' });
  });

  it('giorno prima della visita: l’avviso della circolare, legato alla data', async () => {
    service();
    await newForm();
    const start = screen.getByLabelText('Ammalato dal');
    fireEvent.change(screen.getByLabelText('Data di rilascio'), {
      target: { value: '2026-11-23' },
    });
    fireEvent.change(start, { target: { value: '2026-11-23' } });
    expect(screen.queryByText(/circolare INPS n\. 92/)).toBeNull();
    expect(start.getAttribute('aria-describedby')).toBeNull();
    // Lunedì 23/11/2026: il giorno prima è domenica.
    fireEvent.change(start, { target: { value: '2026-11-22' } });
    const notice = screen.getByText(/Il giorno prima della visita è una domenica/);
    expect(notice.closest('p')!.id).toBe('data-inizio-avviso');
    expect(start.getAttribute('aria-describedby')).toBe('data-inizio-avviso');
    fireEvent.change(start, { target: { value: '2026-11-20' } });
    screen.getByText(/da più di un giorno prima della visita/);
  });

  it('evento traumatico e agevolazioni: l’aiuto delle fonti dell’INPS, legato al campo', async () => {
    service();
    await newForm();
    const trauma = screen.getByRole('checkbox', { name: 'Evento traumatico' });
    expect(document.getElementById(trauma.getAttribute('aria-describedby')!)!.textContent).toMatch(
      /terzi responsabili \(art\. 42 della legge 183\/2010\)/,
    );
    const benefits = screen.getByLabelText('Agevolazioni');
    expect(
      document.getElementById(benefits.getAttribute('aria-describedby')!)!.textContent,
    ).toMatch(/causa di servizio vale solo per alcune categorie di dipendenti pubblici/);
  });
});
