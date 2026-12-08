import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { MemoryRouter, useNavigate } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReleaseNotesNotice, ServiceNotices, UpdateBanner } from '../src/components/UpdateNotices';
import { api } from '../src/lib/api';
import {
  IDLE_RELOAD_MS,
  PAGE_VERSION,
  shouldReloadNow,
  STATUS_EVERY_MS,
  useServiceStatus,
  useUpdateReload,
} from '../src/lib/update';
import { ReleaseNotesPage } from '../src/pages/ReleaseNotesPage';
import { App } from '../src/App';

/**
 * Aggiornamenti del programma (D406): la pagina aperta di una versione vecchia lo dice e si
 * aggiorna da sola solo quando non c'è lavoro in corso; gli avvisi di SCRIPT; le «Novità». Servizio
 * finto, orologio finto.
 */

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.pushState({}, '', '/');
});

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const NEW = '9.9.9';

describe('quando la pagina si aggiorna da sola (D406)', () => {
  const quiet = {
    inFlight: 0,
    typed: false,
    hidden: false,
    idleMs: 0,
    justOpened: false,
    pageChanged: false,
  };
  it('mai con una chiamata in corso; al cambio di pagina sempre; altrimenti senza niente di scritto', () => {
    expect(shouldReloadNow({ ...quiet, pageChanged: true, typed: true })).toBe(true);
    expect(shouldReloadNow({ ...quiet, pageChanged: true, inFlight: 1 })).toBe(false);
    expect(shouldReloadNow(quiet)).toBe(false);
    expect(shouldReloadNow({ ...quiet, hidden: true })).toBe(true);
    expect(shouldReloadNow({ ...quiet, justOpened: true })).toBe(true);
    expect(shouldReloadNow({ ...quiet, idleMs: IDLE_RELOAD_MS })).toBe(true);
    expect(shouldReloadNow({ ...quiet, idleMs: IDLE_RELOAD_MS - 1 })).toBe(false);
    expect(shouldReloadNow({ ...quiet, typed: true, hidden: true, idleMs: 3_600_000 })).toBe(false);
  });
});

/** Una pagina con l'avviso, un campo, un cambio di pagina e una chiamata lenta. */
function Harness({ reload }: { reload: () => void }) {
  const service = useServiceStatus();
  const target = service.status?.versione ?? null;
  const update = useUpdateReload(target, service.first, reload);
  const navigate = useNavigate();
  return (
    <>
      {target !== null && target !== PAGE_VERSION && (
        <UpdateBanner typed={update.typed} onReload={update.reloadNow} />
      )}
      <label>
        Nota <input />
      </label>
      <button type="button" onClick={() => void navigate('/altra')}>
        Altra pagina
      </button>
      <button type="button" onClick={() => void api('/api/lenta').catch(() => undefined)}>
        Invia
      </button>
    </>
  );
}

/** Il servizio risponde con le versioni date, una per richiesta; «/api/lenta» aspetta. */
function start(versions: string[]) {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  let slow: (() => void) | null = null;
  let n = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url === '/api/lenta')
        return new Promise<Response>((resolve) => {
          slow = () => resolve(json({}));
        });
      const versione = versions[Math.min(n++, versions.length - 1)];
      return Promise.resolve(json({ versione, avvisi: [] }));
    }),
  );
  const reload = vi.fn();
  render(
    <MemoryRouter initialEntries={['/']}>
      <Harness reload={reload} />
    </MemoryRouter>,
  );
  return { reload, finishSlow: () => slow?.() };
}

const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe('avviso di versione aggiornata (D406)', () => {
  it('con la stessa versione nessun avviso e nessun ricaricamento', async () => {
    const { reload } = start([PAGE_VERSION]);
    await wait(STATUS_EVERY_MS * 3);
    expect(screen.queryByText(/versione aggiornata/)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('una versione nuova appena aperta la pagina: si ricarica subito', async () => {
    const { reload } = start([NEW]);
    await wait(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('con qualcosa di scritto aspetta il cambio di pagina, e lo dice', async () => {
    const { reload } = start([PAGE_VERSION, NEW]);
    await wait(0);
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'appunto' } });
    await wait(STATUS_EVERY_MS);
    expect(screen.getByText(/In questa pagina sono stati scritti dei dati/)).toBeTruthy();
    await wait(10 * 60_000);
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Altra pagina' }));
    await wait(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('senza niente di scritto: dopo un minuto senza attività, non prima', async () => {
    const { reload } = start([PAGE_VERSION, NEW]);
    await wait(STATUS_EVERY_MS - 10_000);
    fireEvent.keyDown(window, { key: 'Shift' });
    await wait(10_000);
    expect(screen.getByText(/si aggiorna da sola/)).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    await wait(IDLE_RELOAD_MS);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('non interrompe una chiamata in corso: aspetta che finisca', async () => {
    const { reload, finishSlow } = start([PAGE_VERSION, NEW]);
    await wait(0);
    fireEvent.click(screen.getByRole('button', { name: 'Invia' }));
    await wait(STATUS_EVERY_MS + IDLE_RELOAD_MS);
    expect(reload).not.toHaveBeenCalled();
    finishSlow();
    await wait(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('«Aggiorna ora» con dati scritti chiede conferma', async () => {
    const { reload } = start([PAGE_VERSION, NEW]);
    await wait(0);
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'appunto' } });
    await wait(STATUS_EVERY_MS);
    fireEvent.click(screen.getByRole('button', { name: 'Aggiorna ora' }));
    expect(screen.getByText(/andranno persi/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Torna indietro' }));
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Aggiorna ora' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sì, aggiorna' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('da sola una volta sola per versione: se resta vecchia, resta l’avviso', async () => {
    sessionStorage.setItem('aggiornamento-tentato', JSON.stringify(NEW));
    const { reload } = start([NEW]);
    await wait(STATUS_EVERY_MS * 2);
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Aggiorna ora' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('avvisi di SCRIPT (D406)', () => {
  it('manutenzione con le ore dello studio e cambiamento in arrivo; si chiudono per la sessione', () => {
    render(
      <ServiceNotices
        notices={[
          {
            id: 'm1',
            tipo: 'manutenzione',
            testo: 'Aggiornamento del database.',
            inizio: '2026-12-12T21:00:00.000Z',
            fine: '2026-12-13T00:30:00.000Z',
          },
          {
            id: 'c1',
            tipo: 'cambiamento',
            testo: 'Cambia la stampa del promemoria.',
            inizio: '2026-12-15T05:00:00.000Z',
            fine: null,
          },
        ]}
      />,
    );
    expect(
      screen.getByText(
        'Manutenzione programmata da sabato 12 dicembre alle 22:00 a domenica 13 dicembre alle 01:30: in quelle ore il programma non è disponibile.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('Cambiamento in arrivo con l’aggiornamento di martedì 15 dicembre.'),
    ).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi l’avviso' })[0]!);
    expect(screen.queryByText(/Manutenzione programmata/)).toBeNull();
    expect(JSON.parse(sessionStorage.getItem('avvisi-chiusi')!)).toEqual(['m1']);
  });
});

describe('«Novità» (D406)', () => {
  const NOTES = [
    { versione: '0.29.0', data: '2027-01-10', voci: ['Seconda novità.'] },
    { versione: '0.28.0', data: '2026-12-08', voci: ['Prima novità.', 'Altra novità.'] },
  ];

  it('al primo accesso dopo l’aggiornamento; «Ho letto» lo dice al servizio', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        return Promise.resolve(json({ versione: '0.29.0' }));
      }),
    );
    const onRead = vi.fn();
    render(
      <MemoryRouter>
        <ReleaseNotesNotice notes={NOTES} onRead={onRead} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Novità della versione 0.29.0',
      'Novità della versione 0.28.0',
    ]);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Seconda novità.',
      'Prima novità.',
      'Altra novità.',
    ]);
    expect(screen.getByRole('link', { name: 'Novità' }).getAttribute('href')).toBe('/novita');
    fireEvent.click(screen.getByRole('button', { name: 'Ho letto' }));
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(calls).toEqual(['POST /api/novita/lette']);
  });

  it('per intero solo in «Oggi», la pagina d’arrivo; nel piede la versione come testo', async () => {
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
            ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
            postazione: null,
            novita: NOTES,
          };
        else if (path === '/api/servizio') body = { versione: PAGE_VERSION, avvisi: [] };
        else if (path === '/api/oggi')
          // Tutte le code che la pagina «Oggi» legge: se la risposta arriva prima delle verifiche,
          // la pagina si disegna per intero e non cade.
          body = {
            data: '2026-12-08',
            appuntamenti: [],
            code: {
              daFirmare: 0,
              inBozza: 0,
              nonInviate: 0,
              senzaRisposta: 0,
              ricetteRosse: 0,
              richiesteAperte: null,
              pianiInScadenza: [],
              giorniAvvisoPiani: 30,
              farmaciCarenti: [],
              variazioniAifa: [],
            },
          };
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
    window.history.pushState({}, '', '/');
    render(<App />);
    expect(await screen.findByRole('region', { name: 'Novità del programma' })).toBeTruthy();
    // Si aspetta anche la pagina «Oggi» con le sue code, che prima poteva arrivare dopo le verifiche.
    expect(await screen.findByText('Nessun appuntamento oggi.')).toBeTruthy();
    expect(screen.getByText(`Versione ${PAGE_VERSION}`).tagName).toBe('SPAN');
    // Nelle altre pagine, come l'elenco dei pazienti, niente «Novità»: restano per «Oggi».
    cleanup();
    window.history.pushState({}, '', '/pazienti');
    render(<App />);
    await screen.findByText(`Versione ${PAGE_VERSION}`);
    expect(screen.queryByRole('region', { name: 'Novità del programma' })).toBeNull();
  });

  it('la pagina «Novità» con tutte le versioni', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(json({ versione: '0.29.0', rilasci: NOTES, daLeggere: ['0.29.0'] })),
      ),
    );
    render(
      <MemoryRouter>
        <ReleaseNotesPage />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Novità' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Versione 0.29.0 · Domenica 10 gennaio 2027 · da leggere',
      'Versione 0.28.0 · Martedì 8 dicembre 2026',
    ]);
  });
});

describe('il primo testo scritto in una pagina arriva alla pagina (giro 990)', () => {
  it('anche quando nello stesso momento arriva una risposta che ridisegna il campo', async () => {
    // Un campo controllato che si ridisegna quando arriva la risposta di una chiamata: `arrived`
    // la simula, un aggiornamento fuori da un evento, come quello di useApi.
    let arrived: () => void = () => undefined;
    function Field() {
      const [value, setValue] = useState('');
      const [, setResponses] = useState(0);
      arrived = () => setResponses((n) => n + 1);
      return (
        <label>
          Vaccino <input value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
      );
    }
    // Il controllo della versione sta nel guscio, fuori dalla pagina con il campo.
    function VersionCheck() {
      useUpdateReload(null, false, () => undefined);
      return null;
    }
    render(
      <MemoryRouter initialEntries={['/']}>
        <VersionCheck />
        <Field />
      </MemoryRouter>,
    );
    const field = screen.getByLabelText<HTMLInputElement>('Vaccino');
    // Nel browser, tra un ascoltatore e l'altro dello stesso evento girano i microtask, e lì React
    // disegna gli aggiornamenti sincroni; qui lo fa flushSync, dopo gli ascoltatori della pagina.
    const microtasks = () => flushSync(() => undefined);
    const env = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    env.IS_REACT_ACT_ENVIRONMENT = false;
    document.addEventListener('input', microtasks, true);
    try {
      arrived();
      // Il testo arriva dalla tastiera: il valore cambia senza passare da React.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        field,
        'Vaccino di prova',
      );
      field.dispatchEvent(new Event('input', { bubbles: true }));
    } finally {
      document.removeEventListener('input', microtasks, true);
      env.IS_REACT_ACT_ENVIRONMENT = true;
    }
    expect(field.value).toBe('Vaccino di prova');
    // Ridisegnato, il campo ha ancora il testo: React lo ricorda.
    await act(async () => {
      arrived();
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(field.value).toBe('Vaccino di prova');
  });
});
