import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RequestsPage } from '../src/pages/RequestsPage';

/**
 * Le richieste come in Ready! (D461) e il pulsante dell'IA (D462): le schede con i numeri e il
 * nome del medico, i filtri nell'indirizzo, la scheda della richiesta con chi l'ha scritta e la
 * scadenza, la conversazione, il passaggio al medico; la proposta dell'IA e le ricette preparate
 * con le terapie scelte. Il servizio è finto, i pazienti inventati.
 */
const HOUR = 3_600_000;

function request(over: Record<string, unknown> = {}) {
  return {
    id: 'r1',
    paziente: {
      id: 'p1',
      nome: 'Prova',
      cognome: 'Inventata',
      dataNascita: '1950-01-01',
      codiceFiscale: 'NVNPRV50A41X000Y',
      cellulare: '3330000000',
      email: null,
    },
    tipo: 'therapy_repeat',
    testo: 'La cardioaspirina, grazie',
    stato: 'open',
    esito: null,
    registrataIl: new Date(Date.now() - 43 * HOUR).toISOString(),
    registrataDa: null,
    scrittaDa: 'La figlia',
    gestitaDa: null,
    gestitaIl: null,
    presaInCaricoDa: null,
    presaInCaricoIl: null,
    scadenza: new Date(Date.now() + 5 * HOUR + 60_000).toISOString(),
    messaggi: [
      {
        da: 'studio',
        autore: 'Segreteria Inventata',
        testo: 'Quante confezioni?',
        il: new Date().toISOString(),
      },
      { da: 'paziente', autore: null, testo: 'Due', il: new Date().toISOString() },
    ],
    preparate: [],
    perIlMedico: 'la Dott.ssa Marchi',
    appuntamento: null,
    origine: 'app',
    allegatiApp: [],
    rispostaApp: { inviataIl: null, errore: null },
    ...over,
  };
}

interface Call {
  url: string;
  method: string;
  body: unknown;
}

function fakeService(ia?: object, over: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      calls.push({
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      const path = url.split('?')[0]!;
      const body =
        path === '/api/richieste'
          ? {
              scheda: 'da_trattare',
              conteggi: { da_trattare: 3, per_medico: 2, attesa: 0 },
              medici: ['la Dott.ssa Marchi'],
              richieste: [request(over)],
              app: { letteIl: null, errore: null, nonAbbinate: 0 },
            }
          : path === '/api/richieste/r1/ia' && ia
            ? ia
            : path === '/api/richieste/r1/ia/impegnative'
              ? { esito: 'scelte', stato: 'for_doctor', prestazioni: [] }
              : path === '/api/pazienti/p1/prestazioni-prescritte/di-nuovo'
                ? {
                    ricette: [[{ codice: 'PR.13', codiceNazionale: null, descrizione: null }]],
                    fuoriCatalogo: [],
                    catalogo: true,
                  }
                : path === '/api/prestazioni'
                  ? { prestazioni: [] }
                  : path === '/api/richieste/r1/ia'
                    ? {
                        tipo: 'ricetta',
                        solite: false,
                        allegati: [],
                        preparate: [],
                        terapie: [
                          {
                            id: 't1',
                            farmaco: 'Cardioaspirin dimostrativo 100 mg',
                            principioAttivo: 'acido acetilsalicilico',
                            posologia: '1 compressa, al giorno',
                            ripetibile: true,
                            motivo: null,
                            parole: ['cardioaspirina'],
                            proposta: true,
                          },
                          {
                            id: 't2',
                            farmaco: 'Ramipril dimostrativo 5 mg',
                            principioAttivo: 'ramipril',
                            posologia: null,
                            ripetibile: true,
                            motivo: null,
                            parole: [],
                            proposta: false,
                          },
                        ],
                      }
                    : path === '/api/richieste/r1/ia/ricette'
                      ? { ricette: ['x1'], stato: 'for_doctor' }
                      : { id: 'r1' };
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }),
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const page = (at = '/richieste') =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <RequestsPage />
    </MemoryRouter>,
  );

describe('richieste come in Ready! (D461)', () => {
  it('schede con i numeri e il nome del medico; i filtri vanno al servizio', async () => {
    const calls = fakeService();
    const user = userEvent.setup();
    page();
    const tabs = await screen.findByRole('group', { name: 'Schede delle richieste' });
    expect(await within(tabs).findByRole('button', { name: /Da trattare\s*3/ })).toBeTruthy();
    expect(within(tabs).getByRole('button', { name: /Per la Dott\.ssa Marchi\s*2/ })).toBeTruthy();
    await user.click(within(tabs).getByRole('button', { name: /Non accolte/ }));
    await waitFor(() => expect(calls.some((c) => c.url.includes('scheda=non_accolte'))).toBe(true));
    const filters = screen.getByRole('form', { name: 'Filtri delle richieste' });
    await user.type(within(filters).getByLabelText('Paziente'), 'Inventata');
    await user.selectOptions(within(filters).getByLabelText('Tipo'), 'Ricetta');
    await user.click(within(filters).getByLabelText('In scadenza'));
    await user.click(within(filters).getByRole('button', { name: 'Cerca' }));
    await waitFor(() => {
      const last = calls.filter((c) => c.url.startsWith('/api/richieste?')).at(-1)!.url;
      expect(last).toContain('paziente=Inventata');
      expect(last).toContain('tipo=therapy_repeat');
      expect(last).toContain('scadenza=1');
    });
  });

  it('la scheda: chi ha scritto, la scadenza, la risposta del paziente; il passaggio al medico', async () => {
    const calls = fakeService();
    const user = userEvent.setup();
    page();
    const card = (await screen.findByRole('button', { name: 'Inventata Prova' })).closest('li')!;
    expect(within(card).getByText('Ricetta')).toBeTruthy();
    expect(within(card).getByText('Scritta da La figlia')).toBeTruthy();
    expect(within(card).getByText(/In scadenza: restano 5 ore/)).toBeTruthy();
    expect(within(card).getByText(/Il paziente ha risposto/)).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: 'Inventata Prova' }));
    const detail = await screen.findByRole('region', { name: /Inventata Prova/ });
    const talk = within(detail).getByRole('list', { name: 'Conversazione con il paziente' });
    expect(within(talk).getByText('Quante confezioni?')).toBeTruthy();
    expect(within(detail).getByText('NVNPRV50A41X000Y')).toBeTruthy();
    // Il punto esclamativo del nome chiude la frase: niente punto dopo «Ready!» (D484).
    expect(within(detail).getByText(/^Arrivata .+ da Ready!$/)).toBeTruthy();
    await user.click(within(detail).getByRole('button', { name: 'Passa alla Dott.ssa Marchi' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === '/api/richieste/r1/stato')?.body).toEqual({
        stato: 'for_doctor',
      }),
    );
  });
});

describe('il pulsante dell’IA (D462)', () => {
  it('propone la terapia nominata; le ricette si preparano con le terapie scelte', async () => {
    const calls = fakeService();
    const user = userEvent.setup();
    page('/richieste?richiesta=r1');
    const detail = await screen.findByRole('region', { name: /Inventata Prova/ });
    await user.click(within(detail).getByRole('button', { name: 'Prepara con l’IA' }));
    const panel = await screen.findByRole('region', { name: 'Proposta dell’IA' });
    const proposed = await within(panel).findByRole('checkbox', { name: /Cardioaspirin/ });
    expect((proposed as HTMLInputElement).checked).toBe(true);
    expect(within(panel).getByText(/Proposta: nel testo «cardioaspirina»/)).toBeTruthy();
    const other = within(panel).getByRole('checkbox', { name: /Ramipril/ });
    expect((other as HTMLInputElement).checked).toBe(false);
    await user.click(other);
    await user.click(
      within(panel).getByRole('button', { name: 'Prepara le ricette per il medico' }),
    );
    await waitFor(() =>
      expect(calls.find((c) => c.url === '/api/richieste/r1/ia/ricette')?.body).toEqual({
        terapie: ['t1', 't2'],
      }),
    );
    expect(await screen.findByText(/1 ricetta preparata per il medico/)).toBeTruthy();
  });

  /** La proposta per un'impegnativa (D464): voci già prescritte, una nominata, una senza codice. */
  const referral = (medico: boolean) => ({
    tipo: 'impegnativa',
    solite: false,
    ultimaVolta: null,
    medico,
    deceduto: false,
    allegati: [],
    preparate: [],
    terapie: [],
    prestazioni: [
      {
        chiave: 'k1',
        codice: 'PR.13',
        descrizione: 'VISITA CARDIOLOGICA',
        ultimaIl: '2026-05-10',
        parole: ['cardiologo'],
        ultimaVolta: false,
        sceltaDa: null,
        motivo: null,
        proposta: true,
      },
      {
        chiave: 'k2',
        codice: 'PR.12',
        descrizione: 'ECOGRAFIA DELLA TIROIDE',
        ultimaIl: '2026-05-10',
        parole: [],
        ultimaVolta: false,
        sceltaDa: null,
        motivo: null,
        proposta: false,
      },
      {
        chiave: 'k3',
        codice: null,
        descrizione: 'Visita chirurgica',
        ultimaIl: '2026-04-02',
        parole: [],
        ultimaVolta: false,
        sceltaDa: null,
        motivo: 'senza il codice del catalogo: si cerca nella ricetta',
        proposta: false,
      },
    ],
  });

  it('impegnativa: la segreteria passa al medico le voci già prescritte che sceglie (D464)', async () => {
    const calls = fakeService(referral(false));
    const user = userEvent.setup();
    page('/richieste?richiesta=r1');
    const detail = await screen.findByRole('region', { name: /Inventata Prova/ });
    await user.click(within(detail).getByRole('button', { name: 'Prepara con l’IA' }));
    const panel = await screen.findByRole('region', { name: 'Proposta dell’IA' });
    const named = await within(panel).findByRole('checkbox', { name: /VISITA CARDIOLOGICA/ });
    expect((named as HTMLInputElement).checked).toBe(true);
    expect(within(panel).getByText(/Proposta: nel testo «cardiologo»/)).toBeTruthy();
    // La voce senza codice non si sceglie.
    expect(
      within(panel).getByRole<HTMLInputElement>('checkbox', { name: /Visita chirurgica/ }).disabled,
    ).toBe(true);
    await user.click(within(panel).getByRole('checkbox', { name: /ECOGRAFIA DELLA TIROIDE/ }));
    await user.click(within(panel).getByRole('button', { name: 'Passa le voci al medico' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === '/api/richieste/r1/ia/impegnative')?.body).toEqual({
        prestazioni: ['PR.13', 'PR.12'],
      }),
    );
    expect(await screen.findByText(/2 visite ed esami scelti per il medico/)).toBeTruthy();
    expect(calls.some((c) => c.url.includes('/di-nuovo'))).toBe(false);
  });

  it('impegnativa: il medico mette le voci nella ricetta specialistica in corso (D375, D464)', async () => {
    localStorage.clear();
    const calls = fakeService(referral(true));
    const user = userEvent.setup();
    page('/richieste?richiesta=r1');
    const detail = await screen.findByRole('region', { name: /Inventata Prova/ });
    await user.click(within(detail).getByRole('button', { name: 'Prepara con l’IA' }));
    const panel = await screen.findByRole('region', { name: 'Proposta dell’IA' });
    await within(panel).findByRole('checkbox', { name: /VISITA CARDIOLOGICA/ });
    await user.click(
      within(panel).getByRole('button', { name: 'Metti nella ricetta specialistica' }),
    );
    await waitFor(() =>
      expect(calls.find((c) => c.url === '/api/richieste/r1/ia/impegnative')?.body).toEqual({
        prestazioni: ['PR.13'],
      }),
    );
    // Prima le voci nella ricetta, poi la nota nella richiesta.
    const order = calls.map((c) => c.url.split('?')[0]);
    expect(order.indexOf('/api/pazienti/p1/prestazioni-prescritte/di-nuovo')).toBeLessThan(
      order.indexOf('/api/richieste/r1/ia/impegnative'),
    );
    expect(calls.find((c) => c.url.includes('/di-nuovo'))?.body).toEqual({ codici: ['PR.13'] });
  });
});

describe('allegati dall’app: la scelta su ogni documento (D472)', () => {
  const files = [
    { id: 'a1', nome: 'referto.pdf', tipo: 'application/pdf', byte: 2048 },
    {
      id: 'a2',
      nome: 'lettera.pdf',
      tipo: 'application/pdf',
      byte: 1024,
      vistoDa: 'Dott.ssa Elena Marchi',
      vistoIl: '2026-12-10T09:00:00Z',
      scelta: { strada: 'medico', da: 'Lucia Bassi', il: '2026-12-10T08:00:00Z' },
    },
  ];

  it('senza la scelta la richiesta non si chiude; la scelta senza preselezione; chi l’ha visto; i filtri', async () => {
    const calls = fakeService(undefined, { allegatiApp: files });
    const user = userEvent.setup();
    page();
    const card = (await screen.findByRole('button', { name: 'Inventata Prova' })).closest('li')!;
    expect(within(card).getByText('Allegati senza la scelta')).toBeTruthy();
    expect(within(card).getByText('Da analizzare dal medico')).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: 'Inventata Prova' }));
    const detail = await screen.findByRole('region', { name: /Inventata Prova/ });
    expect(within(detail).getByText(/^Un allegato senza la scelta\./)).toBeTruthy();
    const list = within(detail).getByRole('list', { name: 'Allegati in Ready!' });
    const [first, second] = within(list).getAllByRole('listitem');
    expect(within(first!).getByText('Senza la scelta')).toBeTruthy();
    expect(within(second!).getByText(/visto da Dott\.ssa Elena Marchi il/)).toBeTruthy();
    expect(within(second!).getByText(/Da analizzare dal medico \(Lucia Bassi/)).toBeTruthy();
    // Nessun pulsante della scelta sul documento che l'ha già; nessuno preselezionato sull'altro.
    expect(
      within(second!).queryByRole('button', { name: 'Chiudi con i dati in cartella' }),
    ).toBeNull();
    const choices = within(first!).getByRole('group', { name: 'Che cosa resta da fare' });
    expect(
      ['Da analizzare dal medico', 'Chiudi con i dati in cartella'].map((n) =>
        within(choices).getByRole('button', { name: n }).getAttribute('aria-pressed'),
      ),
    ).toEqual([null, null]);
    // Accanto alla scelta, le frasi del refertante (D473), che si cercano solo con il pulsante.
    expect(
      within(choices).getByRole('button', { name: /^Frasi del refertante in «/ }),
    ).toBeTruthy();

    // Chiudere: il modulo dice che prima serve la scelta.
    await user.click(within(detail).getByRole('button', { name: 'Trattata' }));
    const form = within(detail).getByRole('form', { name: 'Segna come trattata' });
    expect(within(form).getByText(/Prima la scelta su ogni allegato/)).toBeTruthy();
    await user.click(within(form).getByRole('button', { name: 'Torna indietro' }));

    await user.click(within(choices).getByRole('button', { name: 'Da analizzare dal medico' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === '/api/richieste/r1/allegati/a1/scelta')?.body).toEqual({
        scelta: 'medico',
      }),
    );

    const filters = screen.getByRole('form', { name: 'Filtri delle richieste' });
    await user.click(within(filters).getByLabelText('Allegati da analizzare dal medico'));
    await user.click(within(filters).getByLabelText('Allegati senza la scelta'));
    await user.click(within(filters).getByRole('button', { name: 'Cerca' }));
    await waitFor(() => {
      const last = calls.filter((c) => c.url.startsWith('/api/richieste?')).at(-1)!.url;
      expect(last).toContain('davedere=1');
      expect(last).toContain('dascegliere=1');
    });
  });

  it('aperto un allegato non visto, la richiesta si rilegge; senza allegati niente avviso', async () => {
    const opened = vi.fn();
    vi.stubGlobal('open', opened);
    URL.createObjectURL = vi.fn(() => 'blob:prova');
    const calls = fakeService(undefined, { allegatiApp: files });
    const user = userEvent.setup();
    page('/richieste?richiesta=r1');
    const detail = await screen.findByRole('region', { name: /Inventata Prova/ });
    const lists = () => calls.filter((c) => c.url.startsWith('/api/richieste?')).length;
    const before = lists();
    const list = within(detail).getByRole('list', { name: 'Allegati in Ready!' });
    const [first, second] = within(list).getAllByRole('listitem');
    await user.click(within(second!).getByRole('button', { name: 'Apri' }));
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
    expect(lists()).toBe(before);
    await user.click(within(first!).getByRole('button', { name: 'Apri' }));
    await waitFor(() => expect(lists()).toBe(before + 1));
    expect(calls.some((c) => c.url === '/api/richieste/r1/allegati/a1')).toBe(true);

    cleanup();
    fakeService();
    page('/richieste?richiesta=r1');
    const plain = await screen.findByRole('region', { name: /Inventata Prova/ });
    expect(within(plain).queryByText(/senza la scelta/i)).toBeNull();
  });
});
