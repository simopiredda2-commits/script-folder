import {
  ANTICOAGULANT_DOSE_UNIT_LABELS,
  ANTICOAGULANT_DOSE_UNITS,
  INR_SOURCE_LABELS,
  INR_SOURCES,
} from '@mmg/domain/clinical';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PatientFacts } from '../src/components/PatientFacts';
import type { Catalog, Entry } from '../src/lib/clinical';
import { date, studioToday } from '../src/lib/format';
import { OpenRecordsProvider } from '../src/lib/openRecords';
import { SessionProvider } from '../src/lib/session';
import { AnticoagulationPage } from '../src/pages/AnticoagulationPage';
import type { Patient, Summary } from '../src/pages/RecordPage';

/**
 * Diario della terapia anticoagulante orale (D422): la pagina della TAO e la pillola nella fascia.
 * Il programma non propone la dose: gli aiuti partono solo dai pulsanti del medico. Servizio
 * finto, paziente e farmaci inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

const named = <K extends string>(keys: readonly K[], labels: Record<K, string>) =>
  keys.map((k) => ({ chiave: k, nome: labels[k] }));

const CATALOG: Catalog = {
  tipi: [{ chiave: 'tao', nome: 'Terapia anticoagulante orale (TAO)' }],
  contatti: [],
  sezioniAnamnesi: [],
  parametri: [],
  fattori: [],
  consensi: [],
  statiProblema: [],
  categorieProblema: [],
  organiMancanti: [],
  nature: [],
  agenti: [],
  criticita: [],
  allergeni: [],
  parenti: [],
  capacitaMotorie: [],
  vieSomministrazione: [],
  limiti: { doseVaccino: 9, risultatiReferto: 50 },
  tipiIncontro: [],
  statiAtto: [],
  statiProcedura: [],
  attivitaPiano: [],
  scelteDonazione: [],
  conteggiGravidanze: [],
  icd10imDal: '2099-01-01',
  programmiScreening: [],
  esitiScreening: [],
  assicurati: [],
  settoriLavoro: [],
  gruppiSanguigni: [],
  fattoriRh: [],
  attiDat: [],
  formeDat: [],
  esitiConsenso: [],
  modiConsenso: [],
  fontiInr: named(INR_SOURCES, INR_SOURCE_LABELS),
  unitaDoseTao: named(ANTICOAGULANT_DOSE_UNITS, ANTICOAGULANT_DOSE_UNIT_LABELS),
};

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
const WEEK = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
const weekIndex = (d: string) => (new Date(Date.parse(`${d}T00:00:00Z`)).getUTCDay() + 6) % 7;

const today = studioToday();
const DRUG = 'Anticoagulante di prova 5 mg';
/** L'ultimo controllo: sette giorni fa, con le dosi di una settimana scritte dal medico. */
const LAST_ON = plus(today, -7);
const LAST_DOSES = ['1', '1/2', '1', '1/2', '1', '1', '1/2'];

const control = (id: string, on: string, inr: string, extra: Record<string, unknown> = {}) =>
  ({
    id,
    tipo: 'tao',
    data: on,
    autore: 'Medico inventato',
    note: null,
    riservata: false,
    oscurata: false,
    promemoria: null,
    stato: 'attiva',
    annullataIl: null,
    motivoAnnullamento: null,
    dettaglio: {
      terapia: 't1',
      farmaco: DRUG,
      inr,
      fonteInr: 'studio',
      esame: null,
      intervalloDa: '2',
      intervalloA: '3',
      unitaDose: 'compresse',
      dosi: LAST_DOSES.map((dose, i) => ({ giorno: plus(on, i), dose })),
      prossimoControllo: plus(on, 7),
      ...extra,
    },
  }) as unknown as Entry;

const CONTROLS = [control('v-tao2', LAST_ON, '2.4'), control('v-tao1', plus(LAST_ON, -7), '1.8')];

interface Sources {
  esami: { id: string; data: string; esame: string; valore: string; unita: string | null }[];
  terapie: { id: string; farmaco: string; inCorso: boolean }[];
  puoScrivere: boolean;
}

const SOURCES: Sources = {
  esami: [{ id: 'e1', data: plus(today, -1), esame: 'INR', valore: '2.75', unita: null }],
  terapie: [
    { id: 't1', farmaco: DRUG, inCorso: true },
    { id: 't2', farmaco: 'Altro farmaco di prova', inCorso: false },
  ],
  puoScrivere: true,
};

const me = {
  id: 'u1',
  nome: 'Medico inventato',
  ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
  postazione: 'Studio',
};

/** Il servizio finto della pagina della TAO: le chiamate restano nell'elenco. */
function service(
  opts: { voci?: Entry[]; sources?: Sources; listStatus?: number; sourcesStatus?: number } = {},
) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(init.body as string) as unknown) : null;
      calls.push({ method, path: url, body });
      const ok = (b: unknown, status = 200) =>
        Promise.resolve(new Response(JSON.stringify(b), { status }));
      if (method === 'POST') return ok({ id: 'v-nuova' }, 201);
      if (url === '/api/io') return ok(me);
      if (url === '/api/pazienti/p1') return ok({ paziente: PATIENT, riepilogo: null });
      if (url === '/api/voci-cliniche/catalogo') return ok(CATALOG);
      if (url === '/api/pazienti/p1/voci?tipo=tao&annullate=si')
        return opts.listStatus
          ? ok({ errore: 'Non permesso' }, opts.listStatus)
          : ok({ voci: opts.voci ?? CONTROLS, puoScrivere: true });
      if (url === '/api/pazienti/p1/tao')
        return opts.sourcesStatus
          ? ok({ errore: 'Non permesso' }, opts.sourcesStatus)
          : ok(opts.sources ?? SOURCES);
      return ok({ errore: 'Non trovato' }, 404);
    }),
  );
  return calls;
}

function page() {
  render(
    <SessionProvider>
      <OpenRecordsProvider>
        <MemoryRouter initialEntries={['/pazienti/p1/tao']}>
          <Routes>
            <Route path="/pazienti/:id/tao" element={<AnticoagulationPage />} />
          </Routes>
        </MemoryRouter>
      </OpenRecordsProvider>
    </SessionProvider>,
  );
}

const input = (scope: HTMLElement, label: string) =>
  within(scope).getByLabelText<HTMLInputElement>(label);
const doseLabel = (d: string) => `${WEEK[weekIndex(d)]} ${date(d)}`;

describe('La pagina della terapia anticoagulante (D422)', () => {
  it('nessuna dose proposta; la copia e lo schema della settimana solo dai pulsanti; la richiesta', async () => {
    const calls = service();
    page();
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Controllo nuovo' });
    // L'ultimo controllo, con le dosi come le ha scritte il medico, e l'andamento dell'INR.
    expect(
      screen.getByRole('heading', { name: `Ultimo controllo, del ${date(LAST_ON)}` }),
    ).toBeTruthy();
    expect(
      screen.getByRole('table', { name: 'Dosi scritte dal medico, in compresse' }),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Andamento dell’INR' })).toBeTruthy();
    // Il controllo nuovo parte vuoto: né l'INR né il prossimo controllo né le dosi.
    expect(input(form, 'INR').value).toBe('');
    expect(input(form, 'Prossimo controllo').value).toBe('');
    expect(input(form, 'Data del controllo').value).toBe(today);
    expect(
      within(form).queryByRole('table', { name: 'Dose di ogni giorno fino al prossimo controllo' }),
    ).toBeNull();
    const repeat = within(form).getByRole<HTMLButtonElement>('button', {
      name: 'Ripeti lo schema della settimana',
    });
    expect(repeat.disabled).toBe(true);
    for (const w of WEEK) expect(input(form, w).value).toBe('');

    // La copia dall'ultimo controllo: farmaco, intervallo, unità e schema; l'INR e la data no.
    await user.click(within(form).getByRole('button', { name: 'Copia dall’ultimo controllo' }));
    expect(within(form).getByLabelText<HTMLSelectElement>('Farmaco').value).toBe('t1');
    expect(within(form).queryByLabelText('Nome del farmaco')).toBeNull();
    expect(input(form, 'Da').value).toBe('2');
    expect(input(form, 'A').value).toBe('3');
    expect(input(form, 'compresse').checked).toBe(true);
    LAST_DOSES.forEach((dose, i) =>
      expect(input(form, WEEK[weekIndex(plus(LAST_ON, i))]!).value).toBe(dose),
    );
    expect(input(form, 'INR').value).toBe('');
    expect(input(form, 'Prossimo controllo').value).toBe('');

    // Con il prossimo controllo, i giorni del periodo: vuoti finché il medico non li scrive.
    const next = plus(today, 3);
    fireEvent.change(input(form, 'Prossimo controllo'), { target: { value: next } });
    const days = [0, 1, 2].map((i) => plus(today, i));
    for (const d of days) expect(input(form, doseLabel(d)).value).toBe('');
    // Lo schema si ripete solo con il pulsante; poi si cambia giorno per giorno.
    await user.click(repeat);
    days.forEach((d, i) => expect(input(form, doseLabel(d)).value).toBe(LAST_DOSES[i]));
    await user.clear(input(form, doseLabel(days[0]!)));
    await user.type(input(form, doseLabel(days[0]!)), '3/4');

    // L'INR dal referto: scelto l'esame, l'INR è quello del referto e non si cambia.
    await user.click(input(form, 'Referto del laboratorio'));
    await user.selectOptions(within(form).getByLabelText('Esame del referto'), 'e1');
    expect(input(form, 'INR').value).toBe('2,75');
    expect(input(form, 'INR').readOnly).toBe(true);
    await user.type(within(form).getByLabelText('Indicazioni per il paziente'), 'Ricontrollo');
    await user.click(input(form, 'Promemoria il giorno del prossimo controllo'));
    await user.click(within(form).getByRole('button', { name: 'Registra il controllo' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')).toEqual({
      method: 'POST',
      path: '/api/pazienti/p1/voci',
      body: {
        tipo: 'tao',
        data: today,
        terapia: 't1',
        inr: '2,75',
        fonteInr: 'referto',
        esame: 'e1',
        intervalloDa: '2',
        intervalloA: '3',
        unitaDose: 'compresse',
        dosi: [
          { giorno: days[0], dose: '3/4' },
          { giorno: days[1], dose: LAST_DOSES[1] },
          { giorno: days[2], dose: LAST_DOSES[2] },
        ],
        prossimoControllo: next,
        note: 'Ricontrollo',
        promemoria: next,
      },
    });
    expect(await within(form).findByText(/Controllo registrato/)).toBeTruthy();
    expect(
      within(form).getByRole('link', { name: 'Scheda per il paziente (PDF)' }).getAttribute('href'),
    ).toBe('/api/pazienti/p1/voci/v-nuova/scheda-tao');
    // Dopo la registrazione il modulo torna vuoto, senza promemoria.
    expect(input(form, 'INR').value).toBe('');
    expect(input(form, 'Promemoria il giorno del prossimo controllo').checked).toBe(false);
  });

  it('il primo controllo: il nome del farmaco, l’INR scritto, senza promemoria; il limite dei giorni', async () => {
    const calls = service({ voci: [], sources: { esami: [], terapie: [], puoScrivere: true } });
    page();
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Controllo nuovo' });
    expect(await screen.findByText('Nessun controllo registrato.')).toBeTruthy();
    expect(within(form).queryByRole('button', { name: 'Copia dall’ultimo controllo' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Andamento dell’INR' })).toBeNull();
    await user.type(input(form, 'Nome del farmaco'), DRUG);
    // Senza esami dell'INR fra i risultati, l'INR si scrive.
    await user.click(input(form, 'Referto del laboratorio'));
    expect(
      within(form).getByText(
        'Fra i risultati del paziente non ci sono esami dell’INR: l’INR si scrive.',
      ),
    ).toBeTruthy();
    await user.click(input(form, 'Misurato in studio'));
    expect(within(form).queryByLabelText('Esame del referto')).toBeNull();
    await user.type(input(form, 'INR'), '2,1');
    await user.click(input(form, 'mg'));
    // Oltre i 90 giorni la scheda non si scrive: l'avviso, e niente registrazione.
    fireEvent.change(input(form, 'Prossimo controllo'), { target: { value: plus(today, 91) } });
    expect(
      within(form).getByText(/Al più 90 giorni di dosi fino al prossimo controllo/),
    ).toBeTruthy();
    expect(
      within(form).getByRole<HTMLButtonElement>('button', { name: 'Registra il controllo' })
        .disabled,
    ).toBe(true);
    expect(
      within(form).queryByRole('table', { name: 'Dose di ogni giorno fino al prossimo controllo' }),
    ).toBeNull();
    fireEvent.change(input(form, 'Prossimo controllo'), { target: { value: plus(today, 2) } });
    await user.type(input(form, doseLabel(today)), '5');
    await user.type(input(form, doseLabel(plus(today, 1))), '2,5');
    await user.click(within(form).getByRole('button', { name: 'Registra il controllo' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
      tipo: 'tao',
      data: today,
      farmaco: DRUG,
      inr: '2,1',
      fonteInr: 'studio',
      unitaDose: 'mg',
      dosi: [
        { giorno: today, dose: '5' },
        { giorno: plus(today, 1), dose: '2,5' },
      ],
      prossimoControllo: plus(today, 2),
    });
  });

  it('senza il permesso di leggere i controlli: il messaggio, nessun modulo', async () => {
    service({ listStatus: 403, sourcesStatus: 403 });
    page();
    expect(
      await screen.findByText('I controlli della TAO non sono visibili con il tuo ruolo.'),
    ).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Controllo nuovo' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('La TAO nella fascia della cartella (D422)', () => {
  it('l’INR dell’ultimo controllo e il prossimo controllo, con il collegamento alla pagina', () => {
    const summary: Summary = {
      allergie: [],
      problemiAttivi: [],
      pianiTerapeutici: [],
      esenzioni: [],
      parametri: [],
      tao: { data: '2026-12-01', farmaco: DRUG, inr: '2.4', prossimoControllo: '2026-12-15' },
    };
    render(
      <MemoryRouter>
        <PatientFacts patient={PATIENT} summary={summary} />
      </MemoryRouter>,
    );
    const item = within(screen.getByRole('list', { name: 'In evidenza' })).getByRole('listitem');
    expect(item.textContent).toBe(
      `TAO INR 2,4 del ${date('2026-12-01')} · prossimo controllo il ${date('2026-12-15')}`,
    );
    expect(item.getAttribute('title')).toBe(`${DRUG}: controllo del ${date('2026-12-01')}`);
    expect(within(item).getByRole('link').getAttribute('href')).toBe('/pazienti/p1/tao');
  });
});
