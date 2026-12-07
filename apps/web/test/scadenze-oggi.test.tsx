import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import type { Entry } from '../src/lib/clinical';
import { EntryItem } from '../src/pages/ClinicalEntriesPage';

const REMINDERS = [
  {
    voceId: 'v-vecchia',
    terapiaId: null,
    pazienteId: 'p2',
    nome: 'Ugo',
    cognome: 'Sala',
    data: '2026-11-28',
    tipo: 'misura',
    etichetta: 'Parametro',
    titolo: 'Peso',
    testo: '80 kg',
    note: null,
    puoSegnare: true,
  },
  {
    voceId: 'v-oggi',
    terapiaId: null,
    pazienteId: 'p1',
    nome: 'Lina',
    cognome: 'Rota',
    data: '2026-12-01',
    tipo: 'problema',
    etichetta: 'Problema',
    titolo: 'Ipertensione di prova',
    testo: null,
    note: 'Ricontrollare la pressione',
    puoSegnare: true,
  },
];

/** Il servizio finto: un medico, Oggi con lo scadenzario, presidi ed esenzioni (D314). */
function stub(today: (call: number) => object) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  let todayCalls = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      const method = init?.method ?? 'GET';
      calls.push({ method, path, body: init?.body ? JSON.parse(init.body as string) : null });
      const body =
        path === '/api/io'
          ? {
              id: 'u1',
              nome: 'Medico inventato',
              ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
              postazione: null,
            }
          : path === '/api/oggi'
            ? today(todayCalls++)
            : path === '/api/profilo/credenziali'
              ? { servizi: [] }
              : { id: 'v-oggi' };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    }),
  );
  return calls;
}

const base = {
  data: '2026-12-01',
  appuntamenti: [],
  code: {
    daFirmare: 0,
    nonInviate: 0,
    richiesteAperte: 0,
    pianiInScadenza: [],
    giorniAvvisoPiani: 30,
  },
};

describe('Oggi: scadenzario del medico, presidi ed esenzioni in scadenza (D314)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('lo scadenzario dal più vecchio, «Oggi» per la data di oggi; «Fatto» lo segna e la pagina si ricarica', async () => {
    const calls = stub((n) => ({
      ...base,
      scadenzario: n === 0 ? REMINDERS : REMINDERS.slice(0, 1),
    }));
    render(<App />);
    const section = (await screen.findByRole('heading', { level: 2, name: 'Scadenzario' })).closest(
      'section',
    )!;
    const rows = within(section).getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('.agenda-ora')!.textContent)).toEqual([
      '28/11/2026',
      'Oggi',
    ]);
    expect(rows[1]!.textContent).toMatch(
      /Lina Rota.*Problema Ipertensione di prova.*Note: Ricontrollare la pressione/,
    );
    expect(within(rows[1]!).getByRole('link').getAttribute('href')).toBe(
      '/pazienti/p1/voci?tipo=problema',
    );
    fireEvent.click(
      // jsdom toglie lo spazio iniziale del testo nascosto; Chromium no (prova nel browser).
      within(rows[1]!).getByRole('button', {
        name: /^Fatto ?il promemoria di Lina Rota del 01\/12\/2026$/,
      }),
    );
    await waitFor(() => expect(within(section).getAllByRole('listitem')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'PATCH')).toEqual({
      method: 'PATCH',
      path: '/api/pazienti/p1/voci/v-oggi',
      body: { promemoriaFatto: true },
    });
  });

  it('il promemoria di una terapia porta alla scheda della terapia; «Fatto» lo segna sulla terapia (D389)', async () => {
    const therapy = {
      voceId: null,
      terapiaId: 't9',
      pazienteId: 'p3',
      nome: 'Rita',
      cognome: 'Neri',
      data: '2026-11-30',
      tipo: null,
      etichetta: 'Terapia',
      titolo: 'Farmaco di prova 10 mg',
      testo: 'Rivedere la dose',
      note: null,
      puoSegnare: true,
    };
    const calls = stub((n) => ({ ...base, scadenzario: n === 0 ? [therapy] : [] }));
    render(<App />);
    const section = (await screen.findByRole('heading', { level: 2, name: 'Scadenzario' })).closest(
      'section',
    )!;
    const row = within(section).getByRole('listitem');
    expect(row.textContent).toMatch(/Rita Neri.*Terapia Farmaco di prova 10 mg.*Rivedere la dose/);
    expect(within(row).getByRole('link').getAttribute('href')).toBe('/pazienti/p3/terapie/t9');
    fireEvent.click(within(row).getByRole('button', { name: /^Fatto/ }));
    await waitFor(() => expect(screen.getByText('Nessun promemoria per oggi.')).toBeTruthy());
    expect(calls.find((c) => c.method === 'POST')).toEqual({
      method: 'POST',
      path: '/api/pazienti/p3/terapie/t9/promemoria-fatto',
      body: {},
    });
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('senza promemoria la riga lo dice; a chi non scrive le voci niente «Fatto»; a chi non le legge niente scadenzario', async () => {
    stub(() => ({ ...base, scadenzario: [] }));
    const { unmount } = render(<App />);
    await screen.findByRole('heading', { level: 2, name: 'Scadenzario' });
    expect(screen.getByText('Nessun promemoria per oggi.')).toBeTruthy();
    unmount();
    vi.unstubAllGlobals();
    stub(() => ({
      ...base,
      scadenzario: REMINDERS.map((r) => ({ ...r, puoSegnare: false })),
    }));
    const second = render(<App />);
    await screen.findByRole('heading', { level: 2, name: 'Scadenzario' });
    expect(screen.queryByRole('button', { name: /^Fatto/ })).toBeNull();
    second.unmount();
    vi.unstubAllGlobals();
    stub(() => ({ ...base, scadenzario: null }));
    render(<App />);
    await screen.findByRole('heading', { level: 2, name: 'Da fare' });
    expect(screen.queryByRole('heading', { name: 'Scadenzario' })).toBeNull();
  });

  it('presidi ed esenzioni in scadenza, con i giorni di preavviso dello studio o senza', async () => {
    const supply = {
      id: 's1',
      pazienteId: 'p1',
      nome: 'Lina',
      cognome: 'Rota',
      prodotto: 'Strisce di prova',
      al: '2026-11-30',
      finito: true,
    };
    stub(() => ({
      ...base,
      code: {
        ...base.code,
        presidiInScadenza: [
          supply,
          { ...supply, id: 's2', prodotto: 'Lancette di prova', al: '2026-12-10', finito: false },
        ],
        giorniPreavvisoPresidi: 30,
        esenzioniInScadenza: [
          {
            id: 'e1',
            pazienteId: 'p2',
            nome: 'Ugo',
            cognome: 'Sala',
            codice: '013',
            descrizione: 'Descrizione di prova',
            scadenza: '2026-12-06',
          },
        ],
        giorniPreavvisoEsenzioni: 30,
      },
    }));
    const { unmount } = render(<App />);
    const supplies = (await screen.findByRole('heading', { name: 'Presidi in scadenza' }))
      .nextElementSibling!.nextElementSibling!;
    expect([...supplies.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Lina Rota: Strisce di prova, finito il 30/11/2026, da rinnovare',
      'Lina Rota: Lancette di prova, finisce il 10/12/2026',
    ]);
    expect(screen.getByText(/entro 30 giorni, come ha scelto lo studio/)).toBeTruthy();
    const exemptions = screen.getByRole('heading', { name: 'Esenzioni in scadenza' })
      .nextElementSibling!.nextElementSibling!;
    expect(exemptions.querySelector('li')!.textContent).toBe(
      'Ugo Sala: 013 Descrizione di prova, scade il 06/12/2026',
    );
    expect(exemptions.querySelector('a')!.getAttribute('href')).toBe(
      '/pazienti/p2/amministrazione',
    );
    unmount();
    vi.unstubAllGlobals();
    // Senza giorni di preavviso: solo i presidi finiti, e dove si scelgono i giorni.
    stub(() => ({
      ...base,
      code: { ...base.code, presidiInScadenza: [supply], giorniPreavvisoPresidi: null },
    }));
    render(<App />);
    await screen.findByRole('heading', { name: 'Presidi in scadenza' });
    expect(screen.getByText(/Strumenti › Studio/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Esenzioni in scadenza' })).toBeNull();
  });
});

describe('la scheda della voce: il promemoria (D314)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const entry = (extra: Partial<Entry> = {}): Entry => ({
    id: 'v1',
    tipo: 'misura',
    data: '2026-11-20',
    autore: 'Medico inventato',
    note: null,
    riservata: false,
    oscurata: false,
    promemoria: '2026-12-01',
    promemoriaFattoIl: null,
    stato: 'attiva',
    annullataIl: null,
    motivoAnnullamento: null,
    dettaglio: { parametro: 'Peso', valore: '80', unita: 'kg' },
    ...extra,
  });
  const show = (e: Entry) => {
    const calls: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        calls.push(init?.body ? JSON.parse(init.body as string) : null);
        return Promise.resolve(new Response(JSON.stringify({ id: 'v1' }), { status: 200 }));
      }),
    );
    const changed = vi.fn();
    render(
      <MemoryRouter>
        <ul>
          <EntryItem entry={e} patientId="p1" catalog={null} canWrite onChanged={changed} />
        </ul>
      </MemoryRouter>,
    );
    return { calls, changed };
  };

  it('il promemoria aperto si segna come fatto', async () => {
    const { calls, changed } = show(entry());
    expect(screen.getByText('Promemoria il 01/12/2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Promemoria fatto/ }));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(calls).toEqual([{ promemoriaFatto: true }]);
  });

  it('il promemoria fatto dice il giorno e torna da fare', async () => {
    const { calls, changed } = show(entry({ promemoriaFattoIl: '2026-12-01' }));
    expect(screen.getByText('Promemoria il 01/12/2026, fatto il 01/12/2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Promemoria di nuovo da fare/ }));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(calls).toEqual([{ promemoriaFatto: false }]);
  });

  it('una data nuova, o nessuna, dal modulo della scheda; senza promemoria si aggiunge', async () => {
    const { calls, changed } = show(entry());
    fireEvent.click(screen.getByRole('button', { name: /^Cambia il promemoria/ }));
    const input = screen.getByLabelText('Promemoria il');
    expect(input.getAttribute('min')).toBe('2026-11-20');
    fireEvent.change(input, { target: { value: '2026-12-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Conferma' }));
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /^Cambia il promemoria/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Togli il promemoria' }));
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
    expect(calls).toEqual([{ promemoria: '2026-12-15' }, { promemoria: null }]);
    cleanup();
    show(entry({ promemoria: null }));
    expect(screen.getByRole('button', { name: /^Aggiungi un promemoria/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Promemoria fatto/ })).toBeNull();
  });
});
