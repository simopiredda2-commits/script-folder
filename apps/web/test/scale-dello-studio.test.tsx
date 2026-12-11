import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioScalesSection } from '../src/pages/admin/StudioScalesSection';
import { toolsSectionsFor } from '../src/lib/tools-sections';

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
});

// Una scala inventata: nessun testo di una scala vera nel repository (D468).
const TESTO = `Scala di prova della passeggiata
Fonte: quaderno dello studio di prova
Uscire di casa
Da solo = 2
Con aiuto = 1
Non esce = 0`;
const ONE = {
  id: '00000000-0000-4000-8000-000000000001',
  chiave: 'studio-scala-di-prova-della-passeggiata',
  versione: 'v1',
  nome: 'Scala di prova della passeggiata',
  fonte: 'quaderno dello studio di prova',
  voci: 1,
  minimo: 0,
  massimo: 2,
  testo: TESTO,
  autore: 'Dott.ssa Prova',
  il: '2026-12-11T10:00:00Z',
  ritirataIl: null,
};

describe('Strumenti › Scale dello studio (D468)', () => {
  it('la vedono medici e amministratore, non la segreteria', () => {
    for (const r of ['owner_doctor', 'substitute_doctor', 'administrator'])
      expect(toolsSectionsFor([r]).map((s) => s.key)).toContain('scale');
    expect(toolsSectionsFor(['secretary']).map((s) => s.key)).not.toContain('scale');
  });

  it('chi non è titolare legge l’elenco, senza pulsanti', async () => {
    stub(() => ({ body: { scale: [ONE], puoScrivere: false } }));
    render(<StudioScalesSection />);
    const inUse = await screen.findByRole('region', { name: 'Scale in uso' });
    expect(within(inUse).getByText('Scala di prova della passeggiata'));
    expect(within(inUse).getByText(/totale da 0 a 2/));
    expect(screen.queryByRole('button', { name: /Aggiungi una scala|Ritira/ })).toBeNull();
    expect(screen.getByText(/le aggiungono e le ritirano i medici titolari/));
  });

  it('anteprima del testo, errori da correggere, dichiarazione obbligatoria, poi l’invio', async () => {
    const calls = stub((method) =>
      method === 'POST'
        ? { body: { id: 'x', chiave: ONE.chiave, versione: 'v1' } }
        : { body: { scale: [], puoScrivere: true } },
    );
    render(<StudioScalesSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Aggiungi una scala' }));
    const text = screen.getByLabelText('Testo della scala');
    fireEvent.change(text, { target: { value: 'Scala\nVoce\nSì = 1' } });
    expect(screen.getByText('Manca la fonte: una riga che comincia con «Fonte:».'));
    const submit = screen.getByRole('button', { name: 'Aggiungi la scala' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(text, { target: { value: TESTO } });
    const preview = screen.getByRole('region', { name: /Anteprima: Scala di prova/ });
    expect(within(preview).getByText(/Totale da 0 a 2/));
    expect(within(preview).getByRole('rowheader', { name: 'Uscire di casa' }));
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Lo studio dichiara di avere il diritto/));
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(submit);
    await screen.findByText(/Scala aggiunta: Scala di prova della passeggiata/);
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: '/api/studio/scale',
      body: { testo: TESTO, dichiarazione: true },
    });
  });

  it('versione nuova dal testo di prima e ritiro con conferma', async () => {
    const calls = stub((method) => ({
      body: method === 'POST' ? { ritirata: true } : { scale: [ONE], puoScrivere: true },
    }));
    render(<StudioScalesSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Versione nuova' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Testo della scala').value).toBe(TESTO);
    expect(screen.getByRole('heading', { name: /Versione nuova: Scala di prova/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));

    fireEvent.click(screen.getByRole('button', { name: 'Ritira' }));
    fireEvent.click(screen.getByRole('button', { name: 'Conferma il ritiro' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/api/studio/scale/${ONE.id}/ritira`)).toBe(true),
    );
    await screen.findByText(/Scala ritirata: Scala di prova della passeggiata/);
  });
});
