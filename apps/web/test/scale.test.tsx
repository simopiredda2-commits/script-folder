import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SourceTableBox, SourceTableView } from '../src/components/SourceTable';
import { OpenRecordsProvider } from '../src/lib/openRecords';
import { SessionProvider } from '../src/lib/session';
import { studioToday } from '../src/lib/format';
import { MeasurementsPage } from '../src/pages/MeasurementsPage';
import { ScalesPage } from '../src/pages/ScalesPage';

/**
 * Scale e punteggi (D383, D390): il modulo della scala come quello di carta. Il medico sceglie le
 * risposte e scrive il totale; il programma non somma, non riempie il totale e non evidenzia righe
 * della tabella della fonte. Accanto al BMI, la tabella delle classi della fonte, uguale per tutti.
 * Servizio finto, scala e paziente inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

const PATIENT = {
  paziente: {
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
    deceasedOn: null,
  },
  riepilogo: null,
};

const me = {
  id: 'u1',
  nome: 'Medico inventato',
  ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
  postazione: 'Studio',
};

const provenance = {
  fonti: [
    {
      titolo: 'Documento inventato',
      ente: 'Ente inventato',
      url: 'https://example.org/scala.pdf',
      letto_il: '2026-12-07',
    },
  ],
  licenza: 'Licenza di prova',
  note_trascrizione: ['Nota di trascrizione di prova.'],
  scritto_da: 'SCRIPT, trascrizione dalla fonte',
  scritto_il: '2026-12-07',
  controllato_da: null,
};

/** Una scala inventata per la prova: due voci, una tabella della fonte e una nota. */
const SCALE = {
  chiave: 'prova',
  versione: 'v1',
  nome: 'Scala di prova',
  titolo: 'Scala inventata per la prova',
  voci: [
    {
      chiave: 'a',
      sigla: 'A',
      testo: 'Prima voce',
      opzioni: [
        { chiave: 'no', testo: 'No', punti: 0 },
        { chiave: 'si', testo: 'Sì', punti: 1 },
      ],
    },
    {
      chiave: 'b',
      testo: 'Seconda voce',
      dettaglio: 'Dettaglio della seconda voce',
      opzioni: [
        { chiave: 'zero', testo: 'Nessuno', punti: 0 },
        { chiave: 'due', testo: 'Due', punti: 2 },
      ],
    },
  ],
  tabella_fonte: {
    titolo: 'Tabella di prova',
    colonne: ['Punteggio', 'Valore della fonte'],
    righe: [
      ['0', 'Riga zero'],
      ['3', 'Riga tre'],
    ],
    note: ['Nota della tabella.'],
  },
  note_fonte: ['Nota della fonte, uguale per tutti.'],
  ...provenance,
  minimo: 0,
  massimo: 3,
};

function entry(id: string, data: string, punteggio: string, chiave = 'prova') {
  return {
    id,
    tipo: 'esame_obiettivo',
    data,
    autore: 'Medico inventato',
    note: id === 'e1' ? 'Nota del medico' : null,
    riservata: false,
    oscurata: false,
    promemoria: null,
    stato: 'attiva',
    annullataIl: null,
    motivoAnnullamento: null,
    dettaglio: {
      testo: 'Testo',
      scala: chiave === 'prova' ? 'Scala di prova' : 'Altra',
      punteggio,
      modulo: { chiave, versione: 'v1', risposte: {} },
    },
  };
}

function service(opts: { canWrite?: boolean; entries?: unknown[] } = {}) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
      calls.push({ method, path, body });
      const ok = (b: unknown, status = 200) =>
        Promise.resolve(new Response(JSON.stringify(b), { status }));
      if (path === '/api/io') return ok(me);
      if (path === '/api/pazienti/p1') return ok(PATIENT);
      if (path === '/api/scale')
        return ok({
          scale: [
            {
              chiave: 'prova',
              versione: 'v1',
              nome: 'Scala di prova',
              titolo: SCALE.titolo,
              minimo: 0,
              massimo: 3,
            },
          ],
        });
      if (path === '/api/scale/prova/v1') return ok({ scala: SCALE });
      if (path === '/api/pazienti/p1/voci')
        return method === 'POST'
          ? ok({ id: 'v9' }, 201)
          : ok({ voci: opts.entries ?? [], puoScrivere: opts.canWrite ?? true });
      if (path === '/api/studio/parametri') return ok({ parametri: [] });
      if (path === '/api/pazienti/p1/parametri') return ok({ parametri: [], puoScrivere: false });
      if (path === '/api/tabelle-fonti/bmi-oms')
        return ok({
          tabella: {
            chiave: 'bmi-oms',
            versione: 'prova',
            nome: 'Classi del BMI',
            titolo: 'Classi del BMI della fonte',
            tabella_fonte: {
              titolo: 'Classi del BMI',
              colonne: ['Classe', 'BMI'],
              righe: [
                ['Sottopeso', '<18,50'],
                ['Normopeso', '18,50-24,99'],
              ],
              note: [],
            },
            ...provenance,
          },
        });
      return ok({ errore: 'Non trovato' }, 404);
    }),
  );
  return calls;
}

function page() {
  render(
    <SessionProvider>
      <OpenRecordsProvider>
        <MemoryRouter initialEntries={['/pazienti/p1/scale']}>
          <Routes>
            <Route path="/pazienti/:id/scale" element={<ScalesPage />} />
          </Routes>
        </MemoryRouter>
      </OpenRecordsProvider>
    </SessionProvider>,
  );
}

async function chooseScale() {
  const user = userEvent.setup();
  await user.selectOptions(await screen.findByLabelText('Scala da compilare'), 'prova/v1');
  await screen.findByRole('heading', { name: 'Scala di prova', level: 2 });
  return user;
}

describe('scale e punteggi (D383, D390)', () => {
  it('il medico sceglie le risposte e scrive il totale: il programma non somma', async () => {
    const calls = service();
    page();
    const user = await chooseScale();

    // Il modulo della fonte: ogni risposta con i suoi punti, il dettaglio della voce.
    const first = screen.getByRole('group', { name: /Prima voce/ });
    const second = screen.getByRole('group', { name: /Seconda voce/ });
    expect(within(first).getByLabelText<HTMLInputElement>('Sì (1 punto)').checked).toBe(false);
    expect(within(second).getByLabelText<HTMLInputElement>('Due (2 punti)').checked).toBe(false);
    expect(within(second).getByText('Dettaglio della seconda voce')).toBeTruthy();
    expect(screen.getByText('(da 0 a 3)')).toBeTruthy();

    // Accanto, la tabella e le note della fonte, uguali per tutti, nessuna riga evidenziata.
    const table = screen.getByRole('table', { name: 'Tabella di prova' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(
      table.querySelectorAll('[aria-current], [aria-selected], mark, tbody tr[class]'),
    ).toHaveLength(0);
    expect(screen.getByText('Nota della fonte, uguale per tutti.')).toBeTruthy();
    expect(screen.getByText(/Non ancora controllato sulla fonte da una persona/)).toBeTruthy();

    // Senza le risposte la scala non parte.
    const form = screen.getByRole('form', { name: 'Scala di prova' });
    fireEvent.submit(form);
    expect(await screen.findByText(/Manca la risposta a «Prima voce»/)).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    // Le risposte non riempiono il totale: lo scrive il medico, anche diverso dalla somma.
    await user.click(within(first).getByLabelText('Sì (1 punto)'));
    await user.click(within(second).getByLabelText('Due (2 punti)'));
    const total = screen.getByLabelText(/Totale/);
    expect((total as HTMLInputElement).value).toBe('');
    await user.type(total, '2');
    await user.type(screen.getByLabelText('Note'), 'Nota di prova');
    await user.click(screen.getByRole('button', { name: 'Registra' }));

    expect(await screen.findByText('Scala registrata tra le voci cliniche.')).toBeTruthy();
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toEqual([
      {
        method: 'POST',
        path: '/api/pazienti/p1/voci',
        body: {
          tipo: 'esame_obiettivo',
          data: studioToday(),
          punteggio: '2',
          modulo: { chiave: 'prova', versione: 'v1', risposte: { a: 'si', b: 'due' } },
          note: 'Nota di prova',
        },
      },
    ]);
    // Dopo la registrazione il modulo si svuota e i totali si rileggono.
    expect(screen.getByLabelText<HTMLInputElement>(/Totale/).value).toBe('');
    expect(within(first).getByLabelText<HTMLInputElement>('Sì (1 punto)').checked).toBe(false);
    expect(
      calls.filter((c) => c.method === 'GET' && c.path === '/api/pazienti/p1/voci').length,
    ).toBeGreaterThan(1);
  });

  it('i totali scritti nel tempo, solo di quella scala, con versione e autore', async () => {
    service({
      entries: [
        entry('e1', '2026-11-02', '3'),
        entry('e2', '2026-12-01', '1'),
        entry('e3', '2026-12-02', '7', 'altra'),
      ],
    });
    page();
    await chooseScale();
    // Nel grafico l'etichetta di fine è il totale più recente, non il primo dell'elenco.
    expect(document.querySelector('.etichetta-fine')?.textContent).toBe('1');
    const history = screen.getByRole('table', { name: 'Totali scritti dal medico' });
    const rows = within(history).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      '01/12/20261v1Medico inventato',
      '02/11/20263v1Medico inventatoNota del medico',
    ]);
    expect(screen.getByRole('heading', { name: 'Totali nel tempo: Scala di prova' })).toBeTruthy();
  });

  it('con un ruolo che non scrive la scala si legge ma non si compila', async () => {
    service({ canWrite: false });
    page();
    await screen.findByLabelText('Scala da compilare');
    await userEvent.setup().selectOptions(screen.getByLabelText('Scala da compilare'), 'prova/v1');
    expect(
      await screen.findByText('Con il tuo ruolo la scala si legge ma non si compila.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Registra' })).toBeNull();
    expect(screen.getByRole('table', { name: 'Tabella di prova' })).toBeTruthy();
  });

  it('accanto al BMI la tabella delle classi della fonte, senza il valore del paziente', async () => {
    service();
    render(<SourceTableBox chiave="bmi-oms" />);
    const table = await screen.findByRole('table', { name: 'Classi del BMI' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(
      table.querySelectorAll('[aria-current], [aria-selected], mark, tbody tr[class]'),
    ).toHaveLength(0);
    expect(
      screen.getByText(/il programma non colloca il valore del paziente in una classe/),
    ).toBeTruthy();
  });

  it('la pagina dei parametri mostra la tabella del BMI della fonte', async () => {
    service();
    render(
      <SessionProvider>
        <OpenRecordsProvider>
          <MemoryRouter initialEntries={['/pazienti/p1/parametri']}>
            <Routes>
              <Route path="/pazienti/:id/parametri" element={<MeasurementsPage />} />
            </Routes>
          </MemoryRouter>
        </OpenRecordsProvider>
      </SessionProvider>,
    );
    expect(await screen.findByText('Classi del BMI della fonte')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Classi del BMI' })).toBeTruthy();
  });
});

describe('tabella della fonte con un valore fuori dal suo intervallo (D394, punto 11)', () => {
  it('la riga resta come stampata e l’avviso sta sotto, con il simbolo e la parola; le altre righe no', () => {
    render(
      <SourceTableView
        table={{
          titolo: 'Tabella di prova con intervalli',
          colonne: ['Punteggio', 'Eventi (IC)'],
          righe: [
            ['4', '9.27 (8.71-9.86)'],
            ['5', '12.56 (14.35-16.24)'],
            ['6', '19.74 (18.21-21.41)'],
          ],
          note: [],
        }}
      />,
    );
    const rows = screen.getAllByRole('row');
    // Intestazione, tre righe della fonte e l'avviso sotto la seconda.
    expect(rows.map((r) => r.textContent!.trim())).toEqual([
      'PunteggioEventi (IC)',
      '49.27 (8.71-9.86)',
      '512.56 (14.35-16.24)',
      'Attenzione: Il valore 12.56 è fuori dal suo intervallo (14.35-16.24): è scritto così nella fonte.',
      '619.74 (18.21-21.41)',
    ]);
    expect(rows[3]!.className).toBe('riga-avviso');
    const warning = within(rows[3]!).getByRole('cell');
    expect(warning.getAttribute('colspan')).toBe('2');
    // L'intestazione della riga rimanda all'avviso, per chi usa il lettore di schermo.
    expect(within(rows[2]!).getByRole('rowheader').getAttribute('aria-describedby')).toBe(
      warning.id,
    );
    expect(within(rows[1]!).getByRole('rowheader').getAttribute('aria-describedby')).toBeNull();
  });
});
