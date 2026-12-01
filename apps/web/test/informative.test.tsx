import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NoticesSection, type StudioNotice } from '../src/pages/admin/NoticesSection';

type Handler = (method: string, path: string, body: unknown) => { status?: number; body: unknown };

/** Il servizio finto: ogni richiesta passa dal gestore e resta nell'elenco delle chiamate. */
function stub(handler: Handler) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(init.body as string) as unknown) : null;
      calls.push({ method, path: url, body });
      const r = handler(method, url, body);
      return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status ?? 200 }));
    }),
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const WRITTEN: StudioNotice = {
  tipo: 'studio',
  nome: 'Informativa dello studio',
  aiuto: 'Il trattamento dei dati personali dei pazienti.',
  attuale: {
    id: 'v2',
    titolo: 'Informativa dello studio di prova',
    testo: 'Primo paragrafo.\n\n- voce uno\n- voce due',
    autore: 'Dott.ssa Prova',
    il: '2026-12-01T10:00:00Z',
  },
  stampabile: true,
  versioniPrecedenti: [
    {
      id: 'v1',
      titolo: 'Informativa di prima',
      testo: 'Testo di prima.',
      autore: 'Amministratore di prova',
      il: '2026-11-30T10:00:00Z',
    },
  ],
};
const EMPTY = (tipo: 'fascicolo' | 'aft', nome: string): StudioNotice => ({
  tipo,
  nome,
  aiuto: 'Aiuto di prova.',
  attuale: null,
  stampabile: false,
  versioniPrecedenti: [],
});
const LIST = [
  WRITTEN,
  EMPTY('fascicolo', 'Informativa sul Fascicolo sanitario elettronico'),
  EMPTY('aft', 'Informativa sulla condivisione con i medici dell’AFT'),
];

describe('Strumenti › Informative per i pazienti (D317)', () => {
  it('il testo in vigore con chi l’ha scritto; quelle non scritte lo dicono; le versioni di prima', async () => {
    stub(() => ({ body: { informative: LIST, puoScrivere: false } }));
    render(<NoticesSection />);
    const studio = await screen.findByRole('region', { name: 'Informativa dello studio' });
    expect(within(studio).getByRole('heading', { name: 'Informativa dello studio di prova' }));
    expect(within(studio).getByText(/Primo paragrafo\./).textContent).toContain('- voce due');
    expect(within(studio).getByText(/Scritta da Dott\.ssa Prova/)).toBeTruthy();
    expect(within(studio).getByText('Versioni precedenti (1)')).toBeTruthy();
    const fse = screen.getByRole('region', {
      name: 'Informativa sul Fascicolo sanitario elettronico',
    });
    expect(within(fse).getByText(/Non ancora scritta: finché lo studio/)).toBeTruthy();
    // Chi non può scrivere (la segreteria) legge e basta.
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('«Scrivi il testo» propone il nome come titolo e manda la versione di partenza (nessuna)', async () => {
    const calls = stub((method) =>
      method === 'PUT'
        ? { body: { id: 'n1', nuovaVersione: true } }
        : { body: { informative: LIST, puoScrivere: true } },
    );
    render(<NoticesSection />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: /Scrivi il testo\s*di Informativa sul Fascicolo sanitario elettronico/,
      }),
    );
    const fse = screen.getByRole('region', {
      name: 'Informativa sul Fascicolo sanitario elettronico',
    });
    expect(within(fse).getByLabelText<HTMLInputElement>('Titolo').value).toBe(
      'Informativa sul Fascicolo sanitario elettronico',
    );
    fireEvent.change(within(fse).getByLabelText('Testo'), {
      target: { value: 'Testo di prova sul Fascicolo.' },
    });
    fireEvent.click(within(fse).getByRole('button', { name: /Salva la versione nuova/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')).toEqual({
      method: 'PUT',
      path: '/api/studio/informative/fascicolo',
      body: {
        titolo: 'Informativa sul Fascicolo sanitario elettronico',
        testo: 'Testo di prova sul Fascicolo.',
        versione: null,
      },
    });
    expect(await within(fse).findByText(/Informativa salvata/)).toBeTruthy();
  });

  it('«Modifica il testo» parte dalla versione in vigore; se un altro l’ha cambiata lo dice', async () => {
    const calls = stub((method) =>
      method === 'PUT'
        ? {
            status: 409,
            body: {
              errore:
                'L’informativa è stata cambiata nel frattempo da Altra persona: ricarica la pagina e riparti dalla versione nuova',
            },
          }
        : { body: { informative: LIST, puoScrivere: true } },
    );
    render(<NoticesSection />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: /Modifica il testo\s*di Informativa dello studio/,
      }),
    );
    const studio = screen.getByRole('region', { name: 'Informativa dello studio' });
    expect(within(studio).getByLabelText<HTMLTextAreaElement>('Testo').value).toBe(
      WRITTEN.attuale!.testo,
    );
    fireEvent.click(within(studio).getByRole('button', { name: /Salva la versione nuova/ }));
    expect((await within(studio).findByRole('alert')).textContent).toContain(
      'cambiata nel frattempo',
    );
    expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ versione: 'v2' });
    // Il testo scritto resta nel modulo.
    expect(within(studio).getByLabelText('Testo')).toBeTruthy();
  });
});
