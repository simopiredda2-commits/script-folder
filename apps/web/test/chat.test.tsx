import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

/**
 * La chat interna (D479) nella finestra in basso a destra, con il servizio simulato e colleghi e
 * pazienti inventati: il pulsante tondo con il fumetto, la finestra sopra la pagina, i fumetti,
 * l'invio, «Modifica» e «Ritira» entro 2 minuti, il paziente collegato nell'AFT.
 */
const STUDIO = '11111111-1111-4111-8111-111111111111';
const AFT = '22222222-2222-4222-8222-222222222222';
const FISCAL_CODE = 'PRVNNA80A41Z999X';
const PATIENT_ID = '33333333-3333-4333-8333-333333333333';
const PATIENT = {
  paziente: {
    id: PATIENT_ID,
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
  },
  riepilogo: null,
};

const summary = (nonLetti: number) => ({
  nonLetti,
  conversazioni: [
    {
      id: STUDIO,
      ambito: 'studio',
      tipo: 'tutti',
      titolo: 'Tutto lo studio',
      nonLetti,
      collegato: null,
      aggiornata: '2026-12-11T09:30:00.000Z',
      ultimo: nonLetti
        ? {
            autore: 'Sara Prova',
            testo: 'Riunione alle 13',
            ritirato: false,
            allegati: 0,
            paziente: false,
          }
        : null,
    },
    {
      id: AFT,
      ambito: 'aft',
      tipo: 'due',
      titolo: 'Paolo Esempio',
      nonLetti: 0,
      collegato: true,
      aggiornata: '2026-12-10T08:00:00.000Z',
      ultimo: {
        autore: 'Tu',
        testo: 'Ti scrivo dopo',
        ritirato: false,
        allegati: 0,
        paziente: true,
      },
    },
  ],
  ambiti: { studio: true, aft: { id: 'aft-1', nome: 'AFT di prova' } },
  tempoReale: false,
});

const person = (id: string, nome: string, io = false) => ({
  id,
  nome,
  ruolo: 'Medico titolare',
  studio: null,
  collegato: true,
  io,
});

function studioThread() {
  const now = Date.now();
  return {
    conversazione: {
      id: STUDIO,
      ambito: 'studio',
      tipo: 'tutti',
      titolo: 'Tutto lo studio',
      partecipanti: [person('u1', 'Medico inventato', true), person('u2', 'Sara Prova')],
      puoScrivere: true,
      motivo: null,
      puoAggiungere: false,
      puoUscire: false,
      avvisi: ['I messaggi e gli allegati restano 10 giorni, poi si cancellano.'],
    },
    messaggi: [
      {
        id: 'm1',
        autore: { id: 'u2', nome: 'Sara Prova' },
        mio: false,
        testo: 'Riunione alle 13',
        ora: new Date(now - 600_000).toISOString(),
        modificatoIl: null,
        ritirato: false,
        modificabileFino: null,
        paziente: null,
        allegati: [],
      },
      {
        // Mio, ma i 2 minuti sono già passati: niente «Modifica» né «Ritira».
        id: 'm9',
        autore: { id: 'u1', nome: 'Medico inventato' },
        mio: true,
        testo: 'Scritto prima',
        ora: new Date(now - 150_000).toISOString(),
        modificatoIl: null,
        ritirato: false,
        modificabileFino: new Date(now - 30_000).toISOString(),
        paziente: null,
        allegati: [],
      },
      {
        id: 'm2',
        autore: { id: 'u1', nome: 'Medico inventato' },
        mio: true,
        testo: 'Ci sono',
        ora: new Date(now - 30_000).toISOString(),
        modificatoIl: null,
        ritirato: false,
        modificabileFino: new Date(now + 90_000).toISOString(),
        paziente: null,
        allegati: [{ id: 'f1', nome: 'orari.pdf', tipo: 'application/pdf', dimensione: 2048 }],
      },
    ],
    altri: false,
    lettoFino: null,
  };
}

const aftThread = {
  conversazione: {
    id: AFT,
    ambito: 'aft',
    tipo: 'due',
    titolo: 'Paolo Esempio',
    partecipanti: [person('u1', 'Medico inventato', true), person('u3', 'Paolo Esempio')],
    puoScrivere: true,
    motivo: null,
    puoAggiungere: false,
    puoUscire: false,
    avvisi: ['I messaggi restano 10 giorni.', 'Nella chat dell’AFT menziona il paziente.'],
  },
  messaggi: [
    {
      id: 'm3',
      autore: { id: 'u3', nome: 'Paolo Esempio' },
      mio: false,
      testo: 'Mi guardi questa paziente?',
      ora: '2026-12-10T08:00:00.000Z',
      modificatoIl: null,
      ritirato: false,
      modificabileFino: null,
      paziente: { apri: 'aft', nome: 'Prova Anna', codiceFiscale: FISCAL_CODE },
      allegati: [],
    },
  ],
  altri: false,
  lettoFino: '2026-12-10T08:00:00.000Z',
};

const aftOverview = {
  aft: {
    id: 'aft-1',
    nome: 'AFT di prova',
    asl: null,
    codice: null,
    codiceStruttura: null,
    uccpNome: null,
    uccpCodiceStruttura: null,
    condivido: true,
    condividoConteggi: false,
    dal: '2026-01-01',
    membri: [],
  },
  inviti: [],
  puoCreare: false,
  tipologieAttivita: [],
  motiviComuni: [],
};

function stubFetch(chat: { state: unknown }) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const path = url.split('?')[0]!;
    const method = init?.method ?? 'GET';
    let body: unknown = { stato: 'ok' };
    let status = 200;
    if (path === '/api/io')
      body = {
        id: 'u1',
        nome: 'Medico inventato',
        ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
        postazione: null,
      };
    else if (path === '/api/oggi')
      body = {
        data: '2026-12-11',
        appuntamenti: [],
        code: { daFirmare: 0, nonInviate: 0, pianiInScadenza: [], giorniAvvisoPiani: 30 },
      };
    else if (path === '/api/chat/stato') body = chat.state;
    else if (path === `/api/chat/${STUDIO}/messaggi` && method === 'GET') body = studioThread();
    else if (path === `/api/chat/${AFT}/messaggi` && method === 'GET') body = aftThread;
    else if (path === `/api/pazienti/${PATIENT_ID}`) body = PATIENT;
    // Le altre sezioni della cartella non servono qui: rispondono «non trovato», come nelle
    // altre prove dell'interfaccia, e non con dati che non hanno la loro forma.
    else if (path.startsWith(`/api/pazienti/${PATIENT_ID}/`)) {
      status = 404;
      body = { errore: 'Non trovato' };
    } else if (path === '/api/aft') body = aftOverview;
    else if (path === '/api/aft/consultazioni') body = { consultazioni: [] };
    else if (path === '/api/aft/attivita') body = { attivita: [] };
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const posted = (fetchMock: ReturnType<typeof stubFetch>, path: string) =>
  fetchMock.mock.calls
    .filter(([u, init]) => u === path && init?.method && init.method !== 'GET')
    .map(([, init]) => JSON.parse(typeof init?.body === 'string' ? init.body : 'null') as unknown);

async function openChat() {
  fireEvent.click(await screen.findByRole('button', { name: /^Chat/ }));
  return screen.findByRole('heading', { level: 2, name: 'Chat' });
}

describe('chat interna nella finestra in basso a destra (D479)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    localStorage.clear();
    // La consultazione nell'AFT cambia pagina: la prova dopo riparte da «Oggi».
    window.history.replaceState(null, '', '/');
  });

  it('il fumetto tondo con i non letti apre la finestra sopra la pagina, che resta', async () => {
    stubFetch({ state: summary(2) });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Oggi' });
    const button = await screen.findByRole('button', { name: 'Chat, 2 messaggi non letti' });
    expect(button.querySelector('svg.chat-simbolo')).toBeTruthy();
    expect(button.textContent).toBe('2');
    await openChat();
    const list = screen.getByRole('list', { name: 'Conversazioni' });
    expect(within(list).getByText('Tutto lo studio')).toBeTruthy();
    expect(within(list).getByText('Sara Prova: Riunione alle 13')).toBeTruthy();
    expect(within(list).getByText('Paolo Esempio')).toBeTruthy();
    // Nessuna pagina nuova: «Oggi» resta sotto la finestra.
    expect(screen.getByRole('heading', { level: 1, name: 'Oggi' })).toBeTruthy();
    // Esc riduce la chat e il fuoco torna al fumetto.
    fireEvent.keyDown(screen.getByRole('heading', { level: 2, name: 'Chat' }), { key: 'Escape' });
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Chat, 2 messaggi non letti' }),
      ),
    );
    expect(screen.queryByRole('heading', { level: 2, name: 'Chat' })).toBeNull();
  });

  it('fumetti miei e altrui, letto fino all’ultimo, invio con Invio, «Modifica» e «Ritira» solo nei 2 minuti', async () => {
    const fetchMock = stubFetch({ state: summary(1) });
    render(<App />);
    await openChat();
    fireEvent.click(screen.getByRole('button', { name: /Tutto lo studio/ }));
    const log = await screen.findByRole('log', { name: 'Messaggi di Tutto lo studio' });
    const rows = within(log).getAllByRole('listitem');
    const theirs = rows.find((r) => r.textContent?.includes('Riunione alle 13'))!;
    const mine = rows.find((r) => r.textContent?.includes('Ci sono'))!;
    const expired = rows.find((r) => r.textContent?.includes('Scritto prima'))!;
    expect(within(expired).queryByRole('button', { name: /Modifica|Ritira/ })).toBeNull();
    expect(theirs.className).toContain('chat-altrui');
    expect(mine.className).toContain('chat-mio');
    expect(within(theirs).getByText('Sara Prova')).toBeTruthy();
    expect(within(theirs).queryByRole('button', { name: /Modifica/ })).toBeNull();
    expect(within(mine).getByRole('button', { name: /Modifica/ })).toBeTruthy();
    expect(within(mine).getByRole('button', { name: /Ritira/ })).toBeTruthy();
    expect(within(mine).getByRole('link', { name: 'Apri orari.pdf' }).getAttribute('href')).toBe(
      '/api/chat/allegati/f1',
    );
    const last = studioThread().messaggi.at(-1)!.ora;
    await waitFor(() => expect(posted(fetchMock, `/api/chat/${STUDIO}/letto`).length).toBe(1));
    const read = posted(fetchMock, `/api/chat/${STUDIO}/letto`)[0] as { fino: string };
    expect(Math.abs(Date.parse(read.fino) - Date.parse(last))).toBeLessThan(1000);

    const area = screen.getByLabelText('Messaggio');
    fireEvent.change(area, { target: { value: 'Arrivo tra poco' } });
    // Maiuscolo e Invio va a capo, non invia.
    fireEvent.keyDown(area, { key: 'Enter', shiftKey: true });
    expect(posted(fetchMock, `/api/chat/${STUDIO}/messaggi`)).toEqual([]);
    fireEvent.keyDown(area, { key: 'Enter' });
    await waitFor(() =>
      expect(posted(fetchMock, `/api/chat/${STUDIO}/messaggi`)).toEqual([
        { testo: 'Arrivo tra poco', allegati: [] },
      ]),
    );
    await waitFor(() => expect((area as HTMLTextAreaElement).value).toBe(''));

    // «Ritira» chiede conferma, poi chiama il servizio.
    fireEvent.click(within(mine).getByRole('button', { name: /Ritira/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sì, ritira' }));
    await waitFor(() => expect(posted(fetchMock, '/api/chat/messaggi/m2/ritira').length).toBe(1));
  });

  it('un solo «Menziona un paziente»: con una cartella aperta il suo paziente è il primo della scelta', async () => {
    const fetchMock = stubFetch({ state: summary(0) });
    window.history.pushState({}, '', `/pazienti/${PATIENT_ID}`);
    render(<App />);
    await screen.findByRole('link', { name: /Rota Lina/ });
    await openChat();
    fireEvent.click(screen.getByRole('button', { name: /Tutto lo studio/ }));
    await screen.findByRole('log', { name: 'Messaggi di Tutto lo studio' });
    const form = document.querySelector<HTMLFormElement>('form.chat-scrivi')!;
    // Due pulsanti con la stessa parola confondevano (osservazione di Simone dell'11/12/2026).
    expect(within(form).getAllByRole('button', { name: /Menziona/ })).toHaveLength(1);
    fireEvent.click(within(form).getByRole('button', { name: 'Menziona un paziente' }));
    fireEvent.click(await within(form).findByRole('button', { name: 'Rota Lina' }));
    const draft = within(form).getByRole('list', { name: 'Nel messaggio' });
    expect(within(draft).getByText('Rota Lina')).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('Messaggio'), { target: { value: 'Per domani' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Invia' }));
    await waitFor(() =>
      expect(posted(fetchMock, `/api/chat/${STUDIO}/messaggi`)).toEqual([
        { testo: 'Per domani', pazienteId: PATIENT_ID, allegati: [] },
      ]),
    );
  });

  it('un paziente menzionato nell’AFT apre la consultazione con il codice fiscale già scritto', async () => {
    stubFetch({ state: summary(0) });
    render(<App />);
    await openChat();
    fireEvent.click(screen.getByRole('button', { name: /Paolo Esempio/ }));
    await screen.findByRole('log', { name: 'Messaggi di Paolo Esempio' });
    expect(screen.getByText('Nella chat dell’AFT menziona il paziente.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Consulta nell’AFT/ }));
    const cf = await screen.findByLabelText('Codice fiscale del paziente');
    expect((cf as HTMLInputElement).value).toBe(FISCAL_CODE);
    // Il codice fiscale non passa dall'indirizzo della pagina, che finirebbe nei registri.
    expect(window.location.href).not.toContain(FISCAL_CODE);
    // Aprendo la consultazione la chat si riduce, e la pagina resta in vista.
    expect(screen.queryByRole('heading', { level: 2, name: 'Chat' })).toBeNull();
  });

  it('un messaggio nuovo di un collega si annuncia', async () => {
    const chat = { state: summary(0) as unknown };
    stubFetch(chat);
    render(<App />);
    await screen.findByRole('button', { name: 'Chat' });
    chat.state = summary(1);
    window.dispatchEvent(new Event('focus'));
    expect(
      await screen.findByText('Nuovo messaggio da Sara Prova in «Tutto lo studio»'),
    ).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Chat, 1 messaggio non letto' })).toBeTruthy();
  });

  it('chi non usa la chat, o una risposta inattesa, non ha il fumetto: la pagina resta', async () => {
    stubFetch({
      state: { ...summary(0), conversazioni: [], ambiti: { studio: false, aft: null } },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Oggi' });
    await new Promise((ok) => setTimeout(ok, 50));
    expect(screen.queryByRole('button', { name: /^Chat/ })).toBeNull();
    cleanup();
    stubFetch({ state: { stato: 'ok' } });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Oggi' });
    await new Promise((ok) => setTimeout(ok, 50));
    expect(screen.queryByRole('button', { name: /^Chat/ })).toBeNull();
  });
});
