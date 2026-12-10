import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

type Handler = (method: string, body: unknown) => { status: number; body: unknown };

/** Servizio finto: la prova non chiama nulla di vero. */
function fakeService(routes: Record<string, Handler>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      const method = init?.method ?? 'GET';
      const body: unknown = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ method, path, body });
      const r = routes[path]?.(method, body) ?? { status: 404, body: { errore: 'Non trovato' } };
      return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status }));
    }),
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

describe('dati del medico per la ricetta bianca elettronica (D447)', () => {
  it('il medico vede che cosa manca, sceglie la lettera e salva', async () => {
    let white = { numeroIscrizioneAlbo: '', specializzazioneTs: '', specializzazioneClinica: '' };
    const missing = () => [
      ...(white.specializzazioneTs
        ? []
        : [
            'la lettera della specializzazione delle credenziali del Sistema TS (F per il medico di medicina generale)',
          ]),
      ...(white.numeroIscrizioneAlbo ? [] : ['il numero di iscrizione all’albo']),
    ];
    const contacts = () => ({
      nome: 'Paolo',
      cognome: 'Serra',
      telefono: '000 0000001',
      email: '',
      pec: '',
      mancaPerIlProfilo: [],
      codiceFiscale: 'SRRPLA71B02X101K',
      correzioneCodiceFiscale: null,
      ricettaBianca: { ...white, manca: missing() },
      specializzazioniTs: [
        { codice: 'A', nome: 'Medico ospedaliero' },
        { codice: 'F', nome: 'Medico di medicina generale' },
      ],
    });
    const calls = fakeService({
      '/api/io': () => ({
        status: 200,
        body: {
          id: 'd1',
          nome: 'Dott. Paolo Serra',
          nomeUtente: 'paolo.serra',
          ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
          postazione: 'Studio',
          archivio: null,
          codiceFiscaleDaConfermare: false,
        },
      }),
      '/api/profilo/recapiti': () => ({ status: 200, body: contacts() }),
      '/api/profilo/ricetta-bianca': (_m, body) => {
        white = body as typeof white;
        return { status: 200, body: contacts() };
      },
    });
    window.history.pushState({}, '', '/profilo/recapiti');
    render(<App />);
    await screen.findByRole('heading', { name: 'Dati per la ricetta bianca elettronica' });
    expect(screen.getByText('Per mandare la ricetta bianca elettronica manca:')).toBeTruthy();
    expect(screen.getByText('il numero di iscrizione all’albo')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Numero di iscrizione all’albo'), 'ALBO-PROVA-9');
    await userEvent.selectOptions(
      screen.getByLabelText('Specializzazione nelle credenziali del Sistema TS'),
      'F',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Salva i dati per la ricetta bianca' }),
    );
    await screen.findByText('Dati per la ricetta bianca salvati.');
    expect(calls.find((c) => c.path === '/api/profilo/ricetta-bianca')).toMatchObject({
      method: 'PUT',
      body: {
        numeroIscrizioneAlbo: 'ALBO-PROVA-9',
        specializzazioneTs: 'F',
        specializzazioneClinica: '',
      },
    });
    await screen.findByText('Ci sono i dati che la ricetta bianca elettronica richiede.');
  });
});
