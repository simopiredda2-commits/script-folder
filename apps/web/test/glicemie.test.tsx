import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '../src/lib/clinical';
import { date, studioToday } from '../src/lib/format';
import { OpenRecordsProvider } from '../src/lib/openRecords';
import { SessionProvider } from '../src/lib/session';
import { entrySummary } from '../src/pages/ClinicalEntriesPage';
import { GlucosePage } from '../src/pages/GlucosePage';
import type { Patient } from '../src/pages/RecordPage';

/**
 * Glicemie del glucometro del paziente (D424): i valori registrati come sono, senza giudizi, la
 * griglia del diario e il file del glucometro con le colonne scelte dal medico. Servizio finto,
 * paziente e valori inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

const PATIENT: Patient = {
  id: 'p1',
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
};

const DAY_MS = 86_400_000;
const plus = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const today = studioToday();

type Value = { giorno: string; ora: string | null; momento: string; valore: string; unita: string };
const v = (giorno: string, momento: string, valore: string, ora: string | null = null): Value => ({
  giorno,
  ora,
  momento,
  valore,
  unita: 'mg/dL',
});

const group = (id: string, on: string, fonte: string, valori: Value[], glucometro = null) =>
  ({
    id,
    tipo: 'glicemie',
    data: on,
    autore: 'Medico inventato',
    note: null,
    riservata: false,
    oscurata: false,
    promemoria: null,
    stato: 'attiva',
    annullataIl: null,
    motivoAnnullamento: null,
    dettaglio: { fonte, glucometro, valori },
  }) as unknown as Entry;

const D1 = plus(today, -3);
const D2 = plus(today, -2);
const D3 = plus(today, -1);
const OLD = plus(today, -40);
const GROUPS = [
  group('g2', today, 'file', [
    v(D3, 'non_indicato', '105', '07:10'),
    v(D3, 'non_indicato', '140', '22:50'),
  ]),
  group('g1', D3, 'diario', [
    v(OLD, 'prima_colazione', '120'),
    v(D1, 'prima_colazione', '110'),
    v(D1, 'dopo_pranzo', '160'),
    v(D2, 'prima_colazione', '98'),
  ]),
];

const me = {
  id: 'u1',
  nome: 'Medico inventato',
  ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
  postazione: 'Studio',
};

/** Il file del glucometro come lo legge il servizio: un foglio con le righe e i loro numeri. */
const slash = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const SHEET = {
  nome: 'glucometro',
  righe: [
    ['Data', 'Ora', 'Glicemia'],
    [slash(D2), '07:30', '112'],
    // «HI» del glucometro: si salta senza segnalarlo; 1120 non è una glicemia in mg/dL.
    [slash(D2), '13:05', 'HI'],
    [slash(D2), '19:00', '1120'],
    [slash(D3), '07:40', '108'],
    [slash(D3), '07:40', '108'],
  ],
  numeri: [1, 2, 4, 5, 6, 7],
};

/** Il servizio finto della pagina: le chiamate restano nell'elenco. */
function service(opts: { voci?: Entry[]; listStatus?: number; puoScrivere?: boolean } = {}) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(init.body as string) as unknown) : null;
      calls.push({ method, path: url, body });
      const ok = (b: unknown, status = 200) =>
        Promise.resolve(new Response(JSON.stringify(b), { status }));
      if (method === 'POST' && url === '/api/pazienti/p1/glicemie/file')
        return ok({ fogli: [SHEET], note: [] });
      if (method === 'POST') return ok({ id: 'v-nuova' }, 201);
      if (url === '/api/io') return ok(me);
      if (url === '/api/pazienti/p1') return ok({ paziente: PATIENT, riepilogo: null });
      if (url === '/api/voci-cliniche/catalogo') return ok({ errore: 'Non trovato' }, 404);
      if (url === '/api/pazienti/p1/voci?tipo=glicemie&annullate=si')
        return opts.listStatus
          ? ok({ errore: 'Non permesso' }, opts.listStatus)
          : ok({ voci: opts.voci ?? GROUPS, puoScrivere: opts.puoScrivere ?? true });
      return ok({ errore: 'Non trovato' }, 404);
    }),
  );
  return calls;
}

function page() {
  render(
    <SessionProvider>
      <OpenRecordsProvider>
        <MemoryRouter initialEntries={['/pazienti/p1/glicemie']}>
          <Routes>
            <Route path="/pazienti/:id/glicemie" element={<GlucosePage />} />
          </Routes>
        </MemoryRouter>
      </OpenRecordsProvider>
    </SessionProvider>,
  );
}

const cellsOf = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((c) => c.textContent);

describe('La pagina delle glicemie del paziente (D424)', () => {
  it('i valori registrati: grafico e tabella per giorno e momento, con i filtri; nessun giudizio', async () => {
    service();
    page();
    const user = userEvent.setup();
    const section = (await screen.findByRole('heading', { name: 'Valori registrati' }))
      .parentElement!;
    // Le ultime 2 settimane dall'ultimo valore: il valore di 40 giorni fa non c'è.
    const table = within(section).getByRole('table', {
      name: 'Valori dal giorno più recente, in mg/dL; l’ora quando c’è',
    });
    const heads = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    // Solo i momenti con valori, nell'ordine della giornata; «Non indicato» con l'ora.
    expect(heads).toEqual(['Giorno', 'Prima di colazione', 'Dopo pranzo', 'Non indicato']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual([
      date(D3),
      date(D2),
      date(D1),
    ]);
    expect(cellsOf(rows[0]!)).toEqual(['', '', '07:10 10522:50 140']);
    expect(cellsOf(rows[2]!)).toEqual(['110', '160', '']);
    expect(within(section).getByRole('figure', { name: 'Glicemie (mg/dL)' })).toBeTruthy();
    // Due valori nello stesso giorno: solo i punti, senza la linea che salirebbe dentro il giorno.
    expect(section.querySelector('figure polyline')).toBeNull();
    // Nessun colore per valore, nessuna media: la tabella ha solo i numeri.
    expect(section.querySelector('.fuori-intervallo, .valore-alto, .valore-basso')).toBeNull();
    expect(section.textContent).not.toMatch(/media|alto|basso|ipo|iper/i);

    // Tutti i valori: anche quello di 40 giorni fa.
    await user.selectOptions(within(section).getByLabelText('Periodo'), 'Tutti i valori');
    expect(within(section).getByRole('rowheader', { name: date(OLD) })).toBeTruthy();
    // Un momento solo: il grafico per quel momento e la sua colonna.
    await user.selectOptions(
      within(section).getByLabelText('Momento della giornata'),
      'Prima di colazione',
    );
    expect(
      within(section).getByRole('figure', { name: 'Glicemie: prima di colazione (mg/dL)' }),
    ).toBeTruthy();
    expect(
      within(section)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Giorno', 'Prima di colazione']);
    // Un valore al giorno: la linea c'è.
    expect(section.querySelector('figure polyline')).not.toBeNull();
    expect(within(section).getAllByRole('rowheader')).toHaveLength(3);

    // I gruppi registrati, con la fonte, quanti valori e i giorni.
    const groups = screen.getByRole('heading', { name: 'Gruppi registrati' }).parentElement!;
    expect(groups.textContent).toContain('Diario del paziente · 4 valori');
    expect(groups.textContent).toContain(`dal ${date(OLD)} al ${date(D2)}`);
  });

  it('la griglia del diario: solo le caselle scritte, i controlli prima dell’invio, la richiesta', async () => {
    const calls = service({ voci: [] });
    page();
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Nuove glicemie del paziente' });
    expect(screen.queryByRole('heading', { name: 'Valori registrati' })).toBeNull();
    await user.click(within(form).getByLabelText('Diario del paziente'));
    const submit = within(form).getByRole<HTMLButtonElement>('button', { name: /^Registra/ });
    expect(submit.disabled).toBe(true);
    // Sette giorni fino a oggi, otto momenti per giorno, tutti vuoti.
    const first = plus(today, -6);
    expect(within(form).getByLabelText<HTMLInputElement>('Dal giorno').value).toBe(first);
    const cell = (d: string, m: string) =>
      within(form).getByLabelText<HTMLInputElement>(`${date(d)}, ${m}`);
    expect(cell(first, 'prima di colazione').value).toBe('');
    expect(cell(today, 'notte').value).toBe('');
    await user.type(cell(first, 'prima di colazione'), '1200');
    // Il valore che non va si vede prima dell'invio, e l'invio resta spento.
    expect(within(form).getByText(/al più tre cifre \(il valore del/)).toBeTruthy();
    expect(submit.disabled).toBe(true);
    await user.clear(cell(first, 'prima di colazione'));
    await user.type(cell(first, 'prima di colazione'), '112');
    await user.type(cell(first, 'dopo pranzo'), '158');
    await user.type(cell(today, 'prima di dormire'), '131');
    expect(submit.textContent).toContain('Registra i 3 valori');
    await user.type(within(form).getByLabelText('Glucometro (facoltativo)'), 'Glucometro di prova');
    await user.click(submit);
    await screen.findByText('3 glicemie registrate.');
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/pazienti/p1/voci');
    expect(post?.body).toEqual({
      tipo: 'glicemie',
      data: today,
      fonte: 'diario',
      glucometro: 'Glucometro di prova',
      valori: [
        { giorno: first, ora: null, momento: 'prima_colazione', valore: '112', unita: 'mg/dL' },
        { giorno: first, ora: null, momento: 'dopo_pranzo', valore: '158', unita: 'mg/dL' },
        { giorno: today, ora: null, momento: 'prima_di_dormire', valore: '131', unita: 'mg/dL' },
      ],
    });
    // Dopo l'invio la griglia torna vuota.
    expect(cell(first, 'prima di colazione').value).toBe('');
  });

  it('il file del glucometro: colonne proposte, righe saltate e ripetute, la richiesta con le ore', async () => {
    const calls = service({ voci: [] });
    page();
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Nuove glicemie del paziente' });
    await user.click(within(form).getByLabelText('File del glucometro'));
    expect(within(form).queryByLabelText('Dal giorno')).toBeNull();
    const csv = 'Data;Ora;Glicemia\n';
    await user.upload(
      within(form).getByLabelText('File da leggere'),
      new File([csv], 'glucometro.csv', { type: 'text/csv' }),
    );
    await within(form).findByText('glucometro.csv');
    const read = calls.find((c) => c.path === '/api/pazienti/p1/glicemie/file');
    expect(read?.body).toEqual({ nome: 'glucometro.csv', contenuto: btoa(csv) });
    // Le colonne proposte dal programma: il medico le vede e le può cambiare.
    const select = (label: string) => within(form).getByLabelText<HTMLSelectElement>(label);
    expect(select('Colonna del giorno').value).toBe('0');
    expect(select('Ora').value).toBe('1');
    expect(select('Colonna del valore').value).toBe('2');
    expect(select('Il giorno è scritto').value).toBe('gg/mm/aaaa');
    const status = within(form).getByRole('status');
    expect(status.textContent).toBe('Valori letti: 2 · righe ripetute: 1 · righe saltate: 3');
    expect(
      within(form).getByText(
        /Prima riga saltata che sembrava un valore: riga 5, Glicemia in mg\/dL: un numero intero positivo, al più tre cifre: «1120»\./,
      ),
    ).toBeTruthy();
    const preview = within(form).getByRole('table', {
      name: 'I primi valori letti, per controllare le colonne',
    });
    expect(within(preview).getAllByRole('row')).toHaveLength(3);
    // Il periodo: solo i valori del giorno scelto.
    fireEvent.change(within(form).getByLabelText('Al'), { target: { value: D2 } });
    await waitFor(() =>
      expect(status.textContent).toBe('Valori letti: 1 · fuori dal periodo: 2 · righe saltate: 3'),
    );
    await user.click(within(form).getByRole('button', { name: 'Registra il valore' }));
    await screen.findByText('Glicemia registrata.');
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/pazienti/p1/voci');
    expect(post?.body).toEqual({
      tipo: 'glicemie',
      data: today,
      fonte: 'file',
      valori: [
        { giorno: D2, ora: '07:30', momento: 'non_indicato', valore: '112', unita: 'mg/dL' },
      ],
    });
  });

  it('senza il permesso: niente valori né modulo; senza scrittura: niente modulo', async () => {
    service({ listStatus: 403 });
    page();
    expect(await screen.findByText('Le glicemie non sono visibili con il tuo ruolo.')).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Nuove glicemie del paziente' })).toBeNull();
    cleanup();
    service({ puoScrivere: false });
    page();
    await screen.findByRole('heading', { name: 'Valori registrati' });
    expect(screen.queryByRole('form', { name: 'Nuove glicemie del paziente' })).toBeNull();
  });

  it('la sintesi della voce fra le voci cliniche', () => {
    expect(entrySummary(GROUPS[0]!, null)).toBe(`File del glucometro · 2 valori · ${date(D3)}`);
    const withDevice = group('g3', today, 'glucometro', [v(D1, 'notte', '99')]);
    (withDevice.dettaglio as Record<string, unknown>).glucometro = 'Glucometro di prova';
    expect(entrySummary(withDevice, null)).toBe(
      `Letti sul glucometro · glucometro: Glucometro di prova · 1 valore · ${date(D1)}`,
    );
  });
});
