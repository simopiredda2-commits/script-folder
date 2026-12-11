import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

/**
 * Servizio simulato: utente medico, pagina Oggi vuota, credenziali come indicato; con `held`, la
 * risposta delle credenziali arriva quando la promessa si risolve.
 */
function stubFetch(credentials: unknown, held?: Promise<void>, code: object = {}) {
  const fetchMock = vi.fn(async (url: string) => {
    const path = url.split('?')[0]!;
    if (held && path === '/api/profilo/credenziali') await held;
    const body =
      path === '/api/io'
        ? {
            id: 'u1',
            nome: 'Medico inventato',
            ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
            postazione: null,
          }
        : path === '/api/oggi'
          ? {
              data: '2026-11-18',
              appuntamenti: [],
              code: {
                daFirmare: 0,
                nonInviate: 0,
                richiesteAperte: 0,
                pianiInScadenza: [],
                giorniAvvisoPiani: 30,
                ...code,
              },
            }
          : path === '/api/profilo/credenziali'
            ? credentials
            : { stato: 'ok' };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const asked = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/profilo/credenziali'));

describe('pagina Oggi: avvisi dei servizi (D100–D102)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it('una risposta inattesa delle credenziali non fa cadere la pagina', async () => {
    const fetchMock = stubFetch({ stato: 'ok' });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Oggi' });
    await waitFor(() => expect(asked(fetchMock)).toBe(true));
    // La risposta arriva ed è elaborata: la pagina resta in piedi, senza avvisi.
    await new Promise((ok) => setTimeout(ok, 50));
    expect(screen.getByRole('heading', { level: 1, name: 'Oggi' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Servizi' })).toBeNull();
  });

  it('la pagina si mostra quando ci sono anche gli avvisi dei servizi: dopo, niente si sposta (D304)', async () => {
    let release!: () => void;
    const held = new Promise<void>((ok) => (release = ok));
    const fetchMock = stubFetch(
      {
        servizi: [
          {
            servizio: 'sistema-ts',
            nome: 'Sistema TS',
            uso: 'Certificati di malattia INPS e ricetta bianca elettronica',
            inUso: true,
            impostate: false,
            utente: null,
            passwordCambiataIl: null,
            scadenzaPassword: null,
            statoPassword: null,
            aggiornateIl: null,
            secondoFattore: true,
            sessione: { attiva: false, scadeIl: null },
            ambiente: 'simulator',
          },
        ],
      },
      held,
    );
    render(<App />);
    // I dati di Oggi sono arrivati, gli avvisi dei servizi no: la pagina aspetta. Se mostrasse
    // «Da fare», il riquadro dei servizi, arrivando dopo sopra la griglia, sposterebbe i
    // collegamenti sotto il clic (la prova della dimostrazione con WebKit sulla #53).
    await waitFor(() => expect(asked(fetchMock)).toBe(true));
    await new Promise((ok) => setTimeout(ok, 50));
    expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/oggi')).toBe(true);
    expect(screen.getByText('Caricamento dei dati di oggi…')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Da fare' })).toBeNull();
    // Arrivati gli avvisi, la pagina c'è tutta insieme.
    release();
    await screen.findByRole('heading', { name: 'Servizi' });
    expect(screen.getByRole('heading', { name: 'Da fare' })).toBeTruthy();
    expect(
      screen.getByText(
        'Mancano le credenziali Sistema TS (certificati di malattia INPS e ricetta bianca elettronica).',
      ),
    ).toBeTruthy();
  });

  it('con credenziali mancanti e codice di sessione spento, gli avvisi ci sono', async () => {
    stubFetch({
      servizi: [
        {
          // Il servizio di una regione inventata (D301).
          servizio: 'srp',
          nome: 'SRP Regione inventata',
          uso: 'Ricette SSN al servizio della regione inventata',
          inUso: true,
          impostate: true,
          utente: '…ABC',
          passwordCambiataIl: '2026-08-20',
          scadenzaPassword: '2026-11-20',
          statoPassword: 'in_scadenza',
          aggiornateIl: null,
          secondoFattore: true,
          sessione: { attiva: false, scadeIl: null },
          ambiente: 'simulator',
        },
        {
          servizio: 'sistema-ts',
          nome: 'Sistema TS',
          uso: 'Certificati di malattia INPS e ricetta bianca elettronica',
          inUso: true,
          impostate: false,
          utente: null,
          passwordCambiataIl: null,
          scadenzaPassword: null,
          statoPassword: null,
          aggiornateIl: null,
          secondoFattore: true,
          sessione: { attiva: false, scadeIl: null },
          ambiente: 'simulator',
        },
        {
          // Le credenziali di un'altra regione, rimaste da cancellare: nessun avviso (D301).
          servizio: 'altro',
          nome: 'Servizio di un’altra regione',
          uso: 'Prove',
          inUso: false,
          impostate: true,
          utente: '…XYZ',
          passwordCambiataIl: '2020-01-01',
          scadenzaPassword: '2020-04-01',
          statoPassword: 'scaduta',
          aggiornateIl: null,
          secondoFattore: false,
          sessione: { attiva: false, scadeIl: null },
          ambiente: null,
        },
      ],
    });
    render(<App />);
    await screen.findByRole('heading', { name: 'Servizi' });
    expect(
      screen.getByText('La password SRP Regione inventata scade a breve: cambiala per tempo.'),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Codice di sessione SRP Regione inventata non attivo: serve per mandare le ricette.',
      ),
    ).toBeTruthy();
    // Sigle e nomi propri restano maiuscoli (audit D259).
    expect(
      screen.getByText(
        'Mancano le credenziali Sistema TS (certificati di malattia INPS e ricetta bianca elettronica).',
      ),
    ).toBeTruthy();
    // Le credenziali di un'altra regione non danno avvisi, nemmeno con la password scaduta.
    expect(screen.queryByText(/Servizio di un’altra regione/)).toBeNull();
  });
});

describe('pagina Oggi: documenti da analizzare dal medico (D472)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it('le righe portano alle richieste e ai documenti; con zero non ci sono', async () => {
    stubFetch({ stato: 'ok' }, undefined, {
      richiesteAllegatiDaAnalizzare: 2,
      richiesteChiuseSenzaScelta: 1,
      documentiDaAnalizzare: [
        {
          allegatoId: 'd1',
          documento: 'Referto del cardiologo.pdf',
          voce: 'Farmaco di prova',
          collegamento: { terapia: 't1' },
          sceltoIl: '2026-12-10T08:00:00Z',
          sceltoDa: 'Lucia Bassi',
          pazienteId: 'p1',
          nome: 'Prova',
          cognome: 'Inventata',
        },
      ],
    });
    render(<App />);
    const link = await screen.findByRole('link', {
      name: /Richieste con allegati da analizzare dal medico\s*2/,
    });
    expect(link.getAttribute('href')).toBe('/richieste?scheda=tutte&davedere=1');
    expect(
      screen
        .getByRole('link', { name: /Richieste chiuse con allegati senza la scelta\s*1/ })
        .getAttribute('href'),
    ).toBe('/richieste?scheda=tutte&dascegliere=1');
    expect(
      screen.getByRole('heading', { name: 'Documenti da analizzare dal medico' }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Farmaco di prova' }).getAttribute('href')).toBe(
      '/pazienti/p1/terapie/t1',
    );
    expect(screen.getByText(/«Referto del cardiologo\.pdf»/)).toBeTruthy();
    cleanup();
    stubFetch({ stato: 'ok' }, undefined, {
      richiesteAllegatiDaAnalizzare: 0,
      richiesteChiuseSenzaScelta: 0,
      documentiDaAnalizzare: [],
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Oggi' });
    expect(screen.queryByText('Richieste con allegati da analizzare dal medico')).toBeNull();
    expect(screen.queryByText('Documenti da analizzare dal medico')).toBeNull();
  });
});
