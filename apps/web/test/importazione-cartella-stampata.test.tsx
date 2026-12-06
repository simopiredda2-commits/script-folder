import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlacedText } from '@mmg/domain/lab-reading';
import type * as ReportReading from '../src/lib/report-reading';
import {
  readPlacedFile,
  recordText,
  reportOf,
  type PlacedFile,
  type ReportFileReading,
} from '../src/lib/report-reading';
import { FileStep } from '../src/pages/import/FileStep';
import type { Catalog } from '../src/pages/import/types';

/**
 * Le cartelle stampate in PDF dall'importazione (D386): un PDF senza i valori di un referto va al
 * servizio come cartella; con pagine scansionate va il testo riconosciuto su questo computer,
 * segnato per il servizio; da un referto letto si passa alla cartella con un pulsante. Il PDF e il
 * riconoscimento sono finti: qui si prova l'instradamento. Dati inventati.
 */

vi.mock('../src/lib/report-reading', async (original) => {
  const actual = await original<typeof ReportReading>();
  return { ...actual, readPlacedFile: vi.fn(), reportOf: vi.fn(actual.reportOf) };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(readPlacedFile).mockReset();
});

const catalog: Catalog = {
  destinazioni: [],
  formatiData: [],
  estrazioni: [],
  regolaNumeri: '',
  valoriSi: [],
  valoriNo: [],
  limiti: { dimensione: 10 * 1024 * 1024, righe: 100_000, colonne: 200 },
};

/** Una riga della pagina, parola per parola come le darebbe il riconoscimento. */
const words = (page: number, y: number, text: string, size = 10): PlacedText[] => {
  let x = 40;
  return text.split(' ').map((w) => {
    const p = { page, x, y, width: w.length * 5, height: size, text: w };
    x += w.length * 5 + 4;
    return p;
  });
};

const record = (scanned: boolean): PlacedFile => ({
  tipo: 'application/pdf',
  metodo: scanned ? 'scansione' : 'testo',
  pagine: 1,
  items: [
    ...words(1, 100, 'CARTELLA CLINICA DI INVENTATA PAOLA', 14),
    ...words(1, 120, 'ESENZIONI', 12),
    ...words(1, 140, '- 031 - Dal: 01/03/2015'),
    ...words(1, 160, '- E01 - Dal: 01/04/2026'),
  ],
  scansionate: scanned ? [1] : [],
});

/** Un referto: il lettore dei referti è finto, con una riga letta. */
const labReport: PlacedFile = { ...record(false), pagine: 1 };
const labReading: ReportFileReading = {
  righe: [
    { esame: 'Glucosio', valore: '92', pagina: 1, unita: 'mg/dl', minimo: '70', massimo: '99' },
  ],
  codiceFiscale: null,
  dataReferto: '2024-05-02',
  laboratorio: 'Laboratorio di prova Delta',
  avvisi: [],
  tipo: 'application/pdf',
  metodo: 'testo',
  pagine: 1,
};

/** Il servizio finto: risponde al caricamento e alla ricerca dei pazienti. */
function service() {
  const posts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(init.body as string) as Record<string, unknown>;
        posts.push(body);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 'i1',
              file: { nome: body.nome, dimensione: 10, impronta: 'x' },
              giaImportatoIl: null,
              formato: body.lettura ? 'documento-riconosciuto' : 'documento-pdf',
              codifica: null,
              separatore: null,
              note: [],
              tabelle: [{ nome: 'ESENZIONI', righe: 2 }],
              mappaturaProposta: null,
            }),
            { status: 201 },
          ),
        );
      }
      if (url.startsWith('/api/pazienti'))
        return Promise.resolve(new Response(JSON.stringify({ pazienti: [] }), { status: 200 }));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }),
  );
  return posts;
}

function renderStep() {
  const onUploaded = vi.fn();
  const onCleared = vi.fn();
  const view = render(
    <MemoryRouter>
      <FileStep catalog={catalog} upload={null} onUploaded={onUploaded} onCleared={onCleared} />
    </MemoryRouter>,
  );
  return { onUploaded, onCleared, view };
}

async function choose(name: string) {
  const user = userEvent.setup();
  const file = new File([new TextEncoder().encode('%PDF-1.7 cartella inventata')], name, {
    type: 'application/pdf',
  });
  await user.upload(screen.getByLabelText('File da importare'), file);
  await user.click(screen.getByRole('button', { name: 'Carica e leggi il file' }));
  return user;
}

describe('cartelle stampate in PDF dall’importazione (D386)', () => {
  it('un PDF con il testo e senza i valori di un referto va al servizio così com’è', async () => {
    const posts = service();
    vi.mocked(readPlacedFile).mockResolvedValue(record(false));
    const { onUploaded } = renderStep();
    await choose('cartella.pdf');
    await vi.waitFor(() => expect(onUploaded).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ nome: 'cartella.pdf' });
    expect(posts[0]).not.toHaveProperty('lettura');
    expect(atob(posts[0]!.contenuto as string)).toContain('%PDF-1.7');
  });

  it('con le pagine scansionate va il testo riconosciuto, segnato per il servizio', async () => {
    const posts = service();
    vi.mocked(readPlacedFile).mockResolvedValue(record(true));
    const { onUploaded } = renderStep();
    await choose('scansione.pdf');
    await vi.waitFor(() => expect(onUploaded).toHaveBeenCalled());
    expect(posts[0]).toMatchObject({
      nome: 'scansione (testo riconosciuto).txt',
      lettura: 'riconoscimento',
    });
    const text = new TextDecoder().decode(
      Uint8Array.from(atob(posts[0]!.contenuto as string), (c) => c.charCodeAt(0)),
    );
    expect(text).toBe(recordText(record(true)));
    expect(text.split('\n')).toEqual([
      'CARTELLA CLINICA DI INVENTATA PAOLA',
      'ESENZIONI',
      '- 031 - Dal: 01/03/2015',
      '- E01 - Dal: 01/04/2026',
    ]);
  });

  it('un referto si legge qui; con il pulsante si legge come cartella stampata', async () => {
    const posts = service();
    vi.mocked(readPlacedFile).mockResolvedValue(labReport);
    vi.mocked(reportOf).mockReturnValueOnce(labReading);
    const { onUploaded, onCleared } = renderStep();
    const user = await choose('referto.pdf');
    await screen.findByRole('heading', { level: 4, name: 'Referto di laboratorio letto' });
    expect(onCleared).toHaveBeenCalled();
    expect(posts).toHaveLength(0);
    await user.click(
      screen.getByRole('button', { name: 'Non è un referto: leggilo come cartella stampata' }),
    );
    await vi.waitFor(() => expect(onUploaded).toHaveBeenCalled());
    expect(posts[0]).toMatchObject({ nome: 'referto.pdf' });
  });
});
