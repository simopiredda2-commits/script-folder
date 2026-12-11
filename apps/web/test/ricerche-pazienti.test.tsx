import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { criteriaOf } from '../src/pages/PatientSearchPage';

const SAVED = {
  id: 'r1',
  nome: 'Diabetici senza pressione',
  criteri: {
    con_problema: ['250'],
    senza_misura: { misura: 'pressione_sistolica', mesi: 12 },
  },
};

const RESULT = {
  data: '2026-12-05',
  inCarico: 120,
  pazienti: [
    {
      pazienteId: 'p1',
      nome: 'Lina',
      cognome: 'Rota',
      dataNascita: '1950-03-01',
      eta: 76,
      sesso: 'F',
    },
  ],
};

/** I campi degli esami vuoti, come nel modulo nuovo (D394, punto 12). */
const NO_EXAMS = {
  esameLoinc: '',
  esameNome: '',
  esameMesi: '12',
  esameDa: '',
  esameA: '',
  esameUnita: '',
  senzaEsameLoinc: '',
  senzaEsameNome: '',
  senzaEsameMesi: '12',
};

/** Il servizio finto: un medico titolare, le ricerche salvate, l'esecuzione (D392). */
function stub(saved: object[] = [SAVED]) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  let current = saved;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(init.body as string) : null;
      calls.push({ method, url, body });
      const reply =
        url === '/api/io'
          ? {
              id: 'u1',
              nome: 'Medico inventato',
              ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
              postazione: null,
              archivio: { id: 'a1', nome: 'Archivio di prova' },
            }
          : url.startsWith('/api/voci-cliniche/loinc')
            ? { voci: [{ codice: '4548-4', nome: 'HbA1c (Bld) [Mass fraction]' }] }
            : url === '/api/ricerche' && method === 'GET'
              ? { archivi: [{ id: 'a1', nome: 'Archivio di prova' }], ricerche: current }
              : url === '/api/ricerche/esegui' || url === '/api/ricerche/stampa'
                ? RESULT
                : url === '/api/ricerche' && method === 'POST'
                  ? { id: 'r2' }
                  : { id: 'r1' };
      if (method === 'DELETE') current = [];
      return Promise.resolve(
        new Response(JSON.stringify(reply), {
          status: method === 'POST' && url === '/api/ricerche' ? 201 : 200,
        }),
      );
    }),
  );
  return calls;
}

describe('ricerca dei pazienti con i criteri del medico (D392)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('dal modulo ai criteri: solo i campi scritti, codici in elenco, numeri con la virgola', () => {
    const empty = criteriaOf({
      archivio: '',
      etaMin: '',
      etaMax: '',
      sesso: '',
      conProblema: '',
      ancheProblema: '',
      senzaProblema: '',
      terapiaAtc: '',
      principioAttivo: '',
      esenzione: '',
      misura: '',
      misuraMesi: '12',
      misuraDa: '',
      misuraA: '',
      senzaMisura: '',
      senzaMisuraMesi: '12',
      ...NO_EXAMS,
    });
    expect(empty).toEqual({});
    expect(
      criteriaOf({
        archivio: '',
        etaMin: '65',
        etaMax: '',
        sesso: 'F',
        conProblema: '250, 401.9;  V45',
        ancheProblema: '',
        senzaProblema: '',
        terapiaAtc: 'a10',
        principioAttivo: ' metformina ',
        esenzione: '013 048',
        misura: 'peso',
        misuraMesi: '6',
        misuraDa: '80,5',
        misuraA: '',
        senzaMisura: 'pressione_sistolica',
        senzaMisuraMesi: '12',
        esameLoinc: '4548-4; 17856-6',
        esameNome: ' glicata ',
        esameMesi: '6',
        esameDa: '7,5',
        esameA: '',
        esameUnita: ' % ',
        senzaEsameLoinc: '',
        senzaEsameNome: 'creatinina',
        senzaEsameMesi: '',
      }),
    ).toEqual({
      eta_min: 65,
      sesso: 'F',
      con_problema: ['250', '401.9', 'V45'],
      terapia_atc: ['a10'],
      principio_attivo: 'metformina',
      esenzione: ['013', '048'],
      misura: { misura: 'peso', mesi: 6, da: 80.5 },
      senza_misura: { misura: 'pressione_sistolica', mesi: 12 },
      esame: { loinc: ['4548-4', '17856-6'], nome: 'glicata', mesi: 6, da: 7.5, unita: '%' },
      senza_esame: { nome: 'creatinina', mesi: 12 },
    });
  });

  it('esami: il codice scelto nel dizionario LOINC, i mesi, i valori e l’unità (D394, punto 12)', async () => {
    window.history.pushState({}, '', '/archivio/ricerche');
    const calls = stub([]);
    render(<App />);
    expect(screen.queryByLabelText('Unità, come sul referto')).toBeNull();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Cerca l’esame nel dizionario LOINC' }),
    );
    fireEvent.change(
      screen.getByLabelText('Dizionario LOINC del Ministero: parole in inglese o codice'),
      { target: { value: 'hba1c' } },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Usa 4548-4' }));
    expect(
      screen.getByLabelText<HTMLInputElement>(
        'Un risultato dell’esame: codici LOINC, separati da virgole',
      ).value,
    ).toBe('4548-4');
    fireEvent.change(screen.getByLabelText('Negli ultimi mesi'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Ultimo valore da'), { target: { value: '7,5' } });
    fireEvent.change(screen.getByLabelText('Unità, come sul referto'), { target: { value: '%' } });
    fireEvent.change(
      screen.getByLabelText('Nessun risultato dell’esame: codici LOINC, separati da virgole'),
      {
        target: { value: '2345-7' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cerca' }));
    await screen.findByRole('heading', { name: /^Trovati 1 paziente/ });
    expect(calls.find((c) => c.url === '/api/ricerche/esegui')!.body).toEqual({
      criteri: {
        esame: { loinc: ['4548-4'], mesi: 6, da: 7.5, unita: '%' },
        senza_esame: { loinc: ['2345-7'], mesi: 12 },
      },
    });
  });

  it('«Cerca» manda i criteri scritti e mostra i pazienti trovati, con la cartella', async () => {
    window.history.pushState({}, '', '/archivio/ricerche');
    const calls = stub([]);
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Con uno di questi codici'), {
      target: { value: '250, 401' },
    });
    fireEvent.change(screen.getByLabelText('Sesso'), { target: { value: 'F' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cerca' }));
    const heading = await screen.findByRole('heading', {
      name: 'Trovati 1 paziente su 120 in carico il 05/12/2026',
    });
    expect(calls.find((c) => c.url === '/api/ricerche/esegui')!.body).toEqual({
      criteri: { sesso: 'F', con_problema: ['250', '401'] },
    });
    const table = heading.closest('section')!;
    expect(within(table).getByRole('link', { name: 'Rota Lina' }).getAttribute('href')).toBe(
      '/pazienti/p1',
    );
  });

  it('«Stampa l’elenco» e il CSV rifanno sul servizio la ricerca sullo schermo, che le registra; l’elenco sullo schermo non va in stampa (D394, punto 13)', async () => {
    window.history.pushState({}, '', '/archivio/ricerche');
    const calls = stub([]);
    const print = vi.fn();
    vi.stubGlobal('print', print);
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = vi.fn(() => 'blob:elenco');
        static override revokeObjectURL = vi.fn();
      },
    );
    const downloads: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Sesso'), { target: { value: 'F' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cerca' }));
    const heading = await screen.findByRole('heading', {
      name: 'Trovati 1 paziente su 120 in carico il 05/12/2026',
    });
    expect(heading.closest('section')!.className).toContain('no-stampa');
    expect(screen.queryByRole('region', { name: 'Elenco da stampare' })).toBeNull();
    // Il modulo cambiato dopo la ricerca non cambia che cosa si stampa e che cosa si scarica.
    fireEvent.change(screen.getByLabelText('Sesso'), { target: { value: 'M' } });

    fireEvent.click(screen.getByRole('button', { name: 'Stampa l’elenco' }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(calls.find((c) => c.url === '/api/ricerche/stampa')!.body).toEqual({
      criteri: { sesso: 'F' },
    });
    const sheet = screen.getByRole('region', { name: 'Elenco da stampare' });
    expect(sheet.className).toBe('solo-stampa');
    expect(within(sheet).getByRole('heading').textContent).toBe(
      'Pazienti trovati: 1 su 120 in carico il 05/12/2026',
    );
    expect(within(sheet).getByRole('cell', { name: 'Rota Lina' })).toBeTruthy();
    // Finita la stampa l'elenco si toglie: la stampa successiva ripassa dal servizio.
    window.dispatchEvent(new Event('afterprint'));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Elenco da stampare' })).toBeNull(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Scarica l’elenco in CSV' }));
    await waitFor(() => expect(downloads).toEqual(['ricerca-pazienti-2026-12-05.csv']));
    expect(calls.find((c) => c.url === '/api/ricerche/csv')!.body).toEqual({
      criteri: { sesso: 'F' },
    });
    click.mockRestore();
  });

  it('una ricerca salvata si esegue con il suo nome nel registro, si modifica e si elimina', async () => {
    window.history.pushState({}, '', '/archivio/ricerche');
    const calls = stub();
    render(<App />);
    fireEvent.click(
      await screen.findByRole('button', { name: /^Esegui ?«Diabetici senza pressione»$/ }),
    );
    await screen.findByRole('heading', { name: /^Trovati 1 paziente/ });
    expect(calls.find((c) => c.url === '/api/ricerche/esegui')!.body).toEqual({
      criteri: SAVED.criteri,
      ricerca: 'r1',
    });
    expect(screen.getByLabelText<HTMLInputElement>('Con uno di questi codici').value).toBe('250');
    expect(screen.getByLabelText<HTMLSelectElement>('Nessuna misura di').value).toBe(
      'pressione_sistolica',
    );
    // Modificata e salvata con lo stesso nome: si aggiorna quella aperta.
    fireEvent.change(screen.getByLabelText('Età da (anni compiuti)'), { target: { value: '65' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salva le modifiche' }));
    await screen.findByText('Ricerca «Diabetici senza pressione» salvata.');
    expect(calls.find((c) => c.method === 'PUT')).toEqual({
      method: 'PUT',
      url: '/api/ricerche/r1',
      body: { nome: 'Diabetici senza pressione', criteri: { ...SAVED.criteri, eta_min: 65 } },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Elimina ?«Diabetici senza pressione»$/ }));
    await screen.findByText('Ricerca «Diabetici senza pressione» eliminata.');
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Ricerche salvate' })).toBeNull(),
    );
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/ricerche/r1')).toBe(true);
  });

  it('«Cerca» nomina la ricerca salvata aperta solo se i criteri sono ancora i suoi', async () => {
    window.history.pushState({}, '', '/archivio/ricerche');
    // Come li restituisce il servizio: le chiavi in un ordine diverso da quello del modulo.
    const calls = stub([
      {
        ...SAVED,
        criteri: {
          senza_misura: { mesi: 12, misura: 'pressione_sistolica' },
          con_problema: ['250'],
        },
      },
    ]);
    render(<App />);
    fireEvent.click(
      await screen.findByRole('button', { name: /^Modifica ?«Diabetici senza pressione»$/ }),
    );
    const search = async () => {
      const before = calls.length;
      fireEvent.click(screen.getByRole('button', { name: 'Cerca' }));
      await waitFor(() =>
        expect(calls.slice(before).some((c) => c.url === '/api/ricerche/esegui')).toBe(true),
      );
      return calls.slice(before).find((c) => c.url === '/api/ricerche/esegui')!.body;
    };
    expect(await search()).toEqual({ criteri: SAVED.criteri, ricerca: 'r1' });
    // Un criterio cambiato: è un'altra ricerca, senza il nome di quella salvata.
    fireEvent.change(screen.getByLabelText('Età da (anni compiuti)'), { target: { value: '65' } });
    expect(await search()).toEqual({ criteri: { ...SAVED.criteri, eta_min: 65 } });
    // Tornati ai suoi criteri, si nomina di nuovo.
    fireEvent.change(screen.getByLabelText('Età da (anni compiuti)'), { target: { value: '' } });
    expect(await search()).toEqual({ criteri: SAVED.criteri, ricerca: 'r1' });
  });

  it('una ricerca nuova si salva con il nome scritto', async () => {
    window.history.pushState({}, '', '/archivio/ricerche');
    const calls = stub([]);
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Codici di esenzione, separati da virgole'), {
      target: { value: '013' },
    });
    const save = screen.getByRole('button', { name: 'Salva la ricerca' });
    expect(save.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Nome della ricerca'), {
      target: { value: 'Esenti 013' },
    });
    fireEvent.click(save);
    await screen.findByText('Ricerca «Esenti 013» salvata.');
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/ricerche')!.body).toEqual({
      nome: 'Esenti 013',
      criteri: { esenzione: ['013'] },
    });
  });
});
