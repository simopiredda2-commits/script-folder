import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenRecordsProvider } from '../src/lib/openRecords';
import { SessionProvider } from '../src/lib/session';
import { HealthProfilePage } from '../src/pages/HealthProfilePage';

/**
 * Profilo sanitario sintetico (audit D259): «Nessuna … nota» si propone solo con la sezione vuota
 * in cartella; la terapia che non può entrare porta alla sua scheda. Servizio finto, dati
 * inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const doctor = {
  id: 'u1',
  nome: 'Medico inventato',
  ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
  postazione: 'Studio',
  archivio: null,
};

const RECORD = {
  paziente: {
    id: 'p1',
    firstName: 'Paola',
    lastName: 'Inventata',
    sex: 'F',
    birthDate: '1950-01-01',
    birthPlaceName: null,
    fiscalCode: 'NVNPZN50A41X000X',
    phone: null,
    email: null,
    asl: null,
    status: 'active',
    deceasedOn: null,
  },
  riepilogo: null,
};

const empty = {
  allergie: [],
  problemi: [],
  anamnesiFamiliare: [],
  parametri: [],
  stiliDiVita: [],
  capacitaMotoria: [],
};

const DRAFT = {
  id: 'd1',
  stato: 'draft',
  statoNome: 'Bozza',
  versione: 1,
  documento: 'DOC-1',
  sostituisce: null,
  ultimoProblema: null,
  validatoIl: null,
  firmatoIl: null,
  inviatoIl: null,
  pubblicatoIl: null,
  contenuto: {
    sezioni: {
      ...empty,
      // Una terapia in cartella che non può entrare: senza AIC né ATC.
      terapie: [
        {
          id: 't1',
          etichetta: 'Farmaco inventato 5 mg',
          incluso: false,
          manca: ['Manca il codice AIC o ATC del farmaco'],
        },
      ],
    },
    assenze: {
      allergie: 'no-allergy-info',
      terapie: 'no-medication-info',
      problemi: 'no-problem-info',
      anamnesiFamiliare: 'no-problem-info',
    },
    esclusi: { oscurate: 0, riservate: 0 },
    nonInseribili: [],
  },
};

function page(
  overview: object = { versioni: [], inLavorazione: DRAFT, mancano: [], puoFirmare: true },
) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const path = url.split('?')[0]!;
      if (path === '/api/io') return Promise.resolve(json(200, doctor));
      if (path === '/api/pazienti/p1') return Promise.resolve(json(200, RECORD));
      if (path === '/api/pazienti/p1/profilo-sanitario')
        return Promise.resolve(json(200, overview));
      if (path === '/api/stampa/preferenze') return Promise.resolve(json(200, { preferenze: [] }));
      return Promise.resolve(json(200, {}));
    }),
  );
  render(
    <SessionProvider>
      <OpenRecordsProvider>
        <MemoryRouter initialEntries={['/pazienti/p1/profilo-sanitario']}>
          <Routes>
            <Route path="/pazienti/:id/profilo-sanitario" element={<HealthProfilePage />} />
          </Routes>
        </MemoryRouter>
      </OpenRecordsProvider>
    </SessionProvider>,
  );
}

const section = async (name: string) =>
  within((await screen.findByText(name, { selector: 'legend' })).closest('fieldset')!);

describe('Profilo sanitario sintetico: assenze vere (audit D259)', () => {
  it('con una terapia in cartella «Nessuna terapia nota» non si propone; la terapia porta alla sua scheda', async () => {
    page();
    const therapies = await section('Terapie farmacologiche');
    expect(therapies.queryByLabelText('Nessuna terapia nota')).toBeNull();
    expect(
      therapies.getByText(/nel Profilo si scrive «Nessuna informazione sulle terapie»/),
    ).toBeTruthy();
    const link = therapies.getByRole('link', {
      name: 'Completa la scheda di Farmaco inventato 5 mg',
    });
    expect(link.getAttribute('href')).toBe('/pazienti/p1/terapie/t1/modifica');
  });

  it('con la sezione vuota in cartella le due scelte restano', async () => {
    page();
    const allergies = await section('Allergie e intolleranze');
    expect(allergies.getByLabelText('Nessuna allergia nota')).toBeTruthy();
    expect(allergies.getByLabelText('Nessuna informazione sulle allergie')).toBeTruthy();
  });
});

/** Versioni nel Fascicolo regionale (D280): stato del messaggio, oscuramento e cancellazione. */
const PUBLISHED = {
  ...DRAFT,
  id: 'v1',
  stato: 'published',
  statoNome: 'Pubblicato nel Fascicolo',
  contenuto: undefined,
  pubblicatoIl: '2026-11-18T10:00:00Z',
  sostituitoIl: null,
  identificativoFascicolo: '2.16.840.1.113883.2.9.2.10.4.4^150001',
  oscurato: false,
  mio: true,
  fascicolo: {
    operazione: 'create',
    stato: 'done',
    tentativi: 0,
    fase: 'ripetizione',
    prossimoTentativo: null,
    ultimoErrore: null,
  },
};

describe('Profilo nel Fascicolo regionale (D280)', () => {
  it('chi l’ha scritto oscura e cancella la versione pubblicata; l’identificativo è quello della Regione', async () => {
    page({ versioni: [PUBLISHED], inLavorazione: null, mancano: [], puoFirmare: true });
    expect(await screen.findByRole('button', { name: 'Oscura nel Fascicolo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancella dal Fascicolo' })).toBeTruthy();
    expect(screen.getByText('2.16.840.1.113883.2.9.2.10.4.4^150001')).toBeTruthy();
  });

  it('la versione di un altro medico: niente oscuramento né cancellazione', async () => {
    page({
      versioni: [{ ...PUBLISHED, mio: false }],
      inLavorazione: null,
      mancano: [],
      puoFirmare: true,
    });
    await screen.findByText(/Pubblicato nel Fascicolo/);
    expect(screen.queryByRole('button', { name: 'Oscura nel Fascicolo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancella dal Fascicolo' })).toBeNull();
  });

  it('il messaggio in coda dice quando riprova e che gli invii sono sospesi', async () => {
    page({
      versioni: [
        {
          ...PUBLISHED,
          oscurato: true,
          fascicolo: {
            operazione: 'update',
            stato: 'queued',
            tentativi: 2,
            fase: 'ripetizione',
            prossimoTentativo: '2026-11-18T10:05:00Z',
            ultimoErrore: 'Fascicolo regionale non raggiungibile',
          },
        },
      ],
      inLavorazione: null,
      mancano: [],
      puoFirmare: true,
      inviiSospesi: { dal: '2026-11-18T09:00:00Z', motivo: 'Richiesta del supporto della regione' },
      // Le politiche della regione dello studio arrivano dal servizio (D297): qui inventate.
      politiche: {
        quietUntilHour: 6,
        minIntervalMs: 1000,
        retries: 2,
        retryDelayMs: 4 * 60_000,
        fallbackDays: 3,
      },
    });
    expect(
      await screen.findByText(/Oscuramento:\s+in coda per il Fascicolo regionale/),
    ).toBeTruthy();
    expect(screen.getByText(/Tentativi falliti: 2, ogni 4 minuti/)).toBeTruthy();
    expect(
      screen.getByText(
        /sospesi dall’amministratore dello studio \(Richiesta del supporto della regione\)/,
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Riprova adesso' })).toBeTruthy();
    // Con un messaggio in corso non si oscura né si cancella di nuovo.
    expect(screen.queryByRole('button', { name: 'Togli l’oscuramento' })).toBeNull();
    expect(screen.getByText(/Oscurato nel Fascicolo/)).toBeTruthy();
  });

  it('la versione scartata dalla Regione: il motivo, e niente «Riprova» né oscuramento', async () => {
    page({
      versioni: [
        {
          ...PUBLISHED,
          stato: 'rejected',
          statoNome: 'Scartato dal Fascicolo regionale',
          pubblicatoIl: null,
          scartatoDalFascicoloIl: '2026-11-18T10:01:00Z',
          identificativoFascicolo: null,
          ultimoProblema: { detail: 'Il Gateway non ha pubblicato il documento (prova)' },
          fascicolo: {
            operazione: 'create',
            stato: 'done',
            tentativi: 0,
            fase: 'ripetizione',
            prossimoTentativo: null,
            ultimoErrore:
              'Scartato dal Fascicolo regionale: Il Gateway non ha pubblicato il documento (prova)',
          },
        },
      ],
      inLavorazione: null,
      mancano: [],
      puoFirmare: true,
    });
    expect(
      await screen.findByText('Motivo: Il Gateway non ha pubblicato il documento (prova)'),
    ).toBeTruthy();
    expect(screen.getByText(/Scartato dal Fascicolo regionale/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Riprova adesso' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Oscura nel Fascicolo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancella dal Fascicolo' })).toBeNull();
  });
});

/**
 * Due clic vicini sulla stessa voce (caduta 592 su main, D304): la ricarica dopo il primo
 * salvataggio arriva quando il secondo è ancora in corso, con la scelta di prima. La casella resta
 * com'è dopo il secondo clic; la ricarica dopo il secondo salvataggio dice quello che è salvato.
 */
describe('Profilo: scelta di una voce mentre si ricarica (D304)', () => {
  it('una ricarica partita prima del secondo clic non rimette la casella com’era', async () => {
    const draft = (included: boolean) => ({
      versioni: [],
      inLavorazione: {
        ...DRAFT,
        contenuto: {
          ...DRAFT.contenuto,
          sezioni: {
            ...DRAFT.contenuto.sezioni,
            problemi: [
              { id: 'pr1', etichetta: 'Ipertensione inventata', incluso: included, manca: [] },
            ],
          },
        },
      },
      mancano: [],
      puoFirmare: true,
    });
    const deferred = () => {
      let resolve!: (r: Response) => void;
      const promise = new Promise<Response>((r) => (resolve = r));
      return { promise, resolve };
    };
    const staleReload = deferred();
    const secondSave = deferred();
    let reloads = 0;
    let saves = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const path = url.split('?')[0]!;
        if (path === '/api/io') return Promise.resolve(json(200, doctor));
        if (path === '/api/pazienti/p1') return Promise.resolve(json(200, RECORD));
        if (path === '/api/pazienti/p1/profilo-sanitario/d1' && init?.method === 'PATCH') {
          saves += 1;
          return saves === 1 ? Promise.resolve(json(200, {})) : secondSave.promise;
        }
        if (path === '/api/pazienti/p1/profilo-sanitario') {
          reloads += 1;
          // La prima lettura e quella dopo il secondo salvataggio: inclusa. Quella dopo il primo
          // salvataggio arriva tardi, con la voce tolta.
          return reloads === 2 ? staleReload.promise : Promise.resolve(json(200, draft(true)));
        }
        if (path === '/api/stampa/preferenze')
          return Promise.resolve(json(200, { preferenze: [] }));
        return Promise.resolve(json(200, {}));
      }),
    );
    render(
      <SessionProvider>
        <OpenRecordsProvider>
          <MemoryRouter initialEntries={['/pazienti/p1/profilo-sanitario']}>
            <Routes>
              <Route path="/pazienti/:id/profilo-sanitario" element={<HealthProfilePage />} />
            </Routes>
          </MemoryRouter>
        </OpenRecordsProvider>
      </SessionProvider>,
    );
    const box = () => screen.getByLabelText<HTMLInputElement>(/Ipertensione inventata/);
    await screen.findByLabelText(/Ipertensione inventata/);
    expect(box().checked).toBe(true);
    // Si toglie: salvata subito; la ricarica resta in viaggio.
    fireEvent.click(box());
    await screen.findByText('Scelta salvata.');
    expect(box().checked).toBe(false);
    // Si rimette, mentre la ricarica di prima è in viaggio e il secondo salvataggio pure.
    fireEvent.click(box());
    expect(box().checked).toBe(true);
    // Arriva la ricarica di prima, con la voce tolta: la casella resta rimessa.
    await act(async () => {
      staleReload.resolve(json(200, draft(false)));
      await Promise.resolve();
    });
    expect(box().checked).toBe(true);
    // Il secondo salvataggio finisce; la ricarica dopo dice inclusa.
    await act(async () => {
      secondSave.resolve(json(200, {}));
      await Promise.resolve();
    });
    await vi.waitFor(() => expect(reloads).toBe(3));
    expect(box().checked).toBe(true);
  });
});
