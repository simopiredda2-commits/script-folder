import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReporterPhrases } from '../src/components/ReporterPhrases';
import { readPlacedFile, recordText } from '../src/lib/report-reading';
import type * as ReportReading from '../src/lib/report-reading';
import { ReportWordsSection } from '../src/pages/admin/ReportWordsSection';

vi.mock('../src/lib/report-reading', async (original) => {
  const actual = await original<typeof ReportReading>();
  return { ...actual, readPlacedFile: vi.fn(), recordText: vi.fn() };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(readPlacedFile).mockReset();
  vi.mocked(recordText).mockReset();
});

type Call = { method: string; path: string; body: unknown };

/** Il servizio finto delle parole dello studio. */
function stub(parole: string[], puoScrivere = true) {
  const calls: Call[] = [];
  let current = parole;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(init.body as string) as { parole: string[] }) : null;
      calls.push({ method, path: url, body });
      if (method === 'PUT') current = body!.parole.map((w) => w.trim()).filter(Boolean);
      const out =
        method === 'PUT'
          ? { parole: current }
          : {
              parole: current,
              il: current.length ? '2026-12-11T10:00:00.000Z' : null,
              da: current.length ? 'Medico inventato' : null,
              puoScrivere,
            };
      return Promise.resolve(new Response(JSON.stringify(out), { status: 200 }));
    }),
  );
  return calls;
}

// Un referto inventato, con le conclusioni del refertante su due righe.
const TEXT = [
  'GLUCOSIO 104 mg/dl 70-99',
  'Si consiglia',
  'approfondimento ecografico. Controllo fra un anno.',
].join('\n');

function placed() {
  vi.mocked(readPlacedFile).mockResolvedValue({
    tipo: 'application/pdf',
    metodo: 'testo',
    pagine: 1,
    items: [],
    scansionate: [],
  });
}

describe('frasi del refertante (D473)', () => {
  it('con il pulsante: le frasi con le parole dello studio, tali e quali, nell’ordine; niente prima', async () => {
    const calls = stub(['approfond', 'controllo']);
    placed();
    vi.mocked(recordText).mockReturnValue(TEXT);
    const load = vi.fn(() => Promise.resolve(new Blob(['%PDF-1.4'])));
    render(<ReporterPhrases name="Referto di prova.pdf" load={load} />);
    // Prima del clic il documento non si legge.
    expect(load).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    fireEvent.click(
      screen.getByRole('button', { name: 'Frasi del refertante in «Referto di prova.pdf»' }),
    );
    const found = await screen.findByRole('region', {
      name: 'Frasi del refertante in «Referto di prova.pdf»',
    });
    expect(load).toHaveBeenCalledTimes(1);
    const items = within(found)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items).toEqual([
      'Si consiglia approfondimento ecografico. («approfond»)',
      'Controllo fra un anno. («controllo»)',
    ]);
    expect(found.textContent).toMatch(/Il programma non sceglie/);
  });

  it('senza parole dello studio non legge il documento e dice dove si scrivono', async () => {
    stub([]);
    const load = vi.fn(() => Promise.resolve(new Blob(['x'])));
    render(<ReporterPhrases name="Referto.pdf" load={load} />);
    fireEvent.click(screen.getByRole('button', { name: 'Frasi del refertante in «Referto.pdf»' }));
    expect(
      await screen.findByText(
        /Nessuna parola dello studio: le scrive un medico titolare in Strumenti/,
      ),
    ).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
  });

  it('senza testo leggibile, senza frasi, o con un errore: lo dice, e il documento si legge comunque', async () => {
    stub(['approfond']);
    placed();
    vi.mocked(recordText).mockReturnValue('   ');
    render(<ReporterPhrases name="Vuoto.pdf" load={() => Promise.resolve(new Blob(['x']))} />);
    fireEvent.click(screen.getByRole('button', { name: /Vuoto\.pdf/ }));
    expect(await screen.findByText(/Il documento non ha testo leggibile/)).toBeTruthy();
    cleanup();

    vi.mocked(recordText).mockReturnValue('Tutto nella norma.');
    render(<ReporterPhrases name="Norma.pdf" load={() => Promise.resolve(new Blob(['x']))} />);
    fireEvent.click(screen.getByRole('button', { name: /Norma\.pdf/ }));
    expect(
      await screen.findByText(
        /Nessuna frase con le parole dello studio. Il documento si legge comunque/,
      ),
    ).toBeTruthy();
    cleanup();

    vi.mocked(readPlacedFile).mockRejectedValue(new Error('Il PDF è danneggiato e non si legge.'));
    render(<ReporterPhrases name="Rotto.pdf" load={() => Promise.resolve(new Blob(['x']))} />);
    fireEvent.click(screen.getByRole('button', { name: /Rotto\.pdf/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Il PDF è danneggiato e non si legge\. Il documento si legge aprendolo\./,
    );
  });

  it('Strumenti: il titolare scrive le parole, una per riga; chi non può le legge soltanto', async () => {
    const calls = stub([]);
    render(<ReportWordsSection />);
    expect(await screen.findByText(/Nessuna parola: accanto alla scelta/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cambia le parole' }));
    fireEvent.change(screen.getByLabelText('Una parola o un’espressione per riga'), {
      target: { value: 'Si consiglia\napprofond\n' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salva le parole' }));
    expect(await screen.findByText('Parole salvate: 2.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({
      parole: ['Si consiglia', 'approfond', ''],
    });
    await waitFor(() =>
      expect(screen.getByRole('list', { name: 'Parole dello studio' }).textContent).toBe(
        '«Si consiglia»«approfond»',
      ),
    );
    cleanup();

    stub(['approfond'], false);
    render(<ReportWordsSection />);
    expect(await screen.findByText(/le scrivono i medici titolari/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cambia le parole' })).toBeNull();
  });
});
