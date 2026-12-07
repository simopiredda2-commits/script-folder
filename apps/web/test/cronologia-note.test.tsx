import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChronologySection, type ChronologyItem } from '../src/components/Chronology';
import { applyTool, EmphasisArea, EmphasisText } from '../src/components/Emphasis';
import { PatientNoteSection } from '../src/components/PatientNote';
import type { Entry } from '../src/lib/clinical';
import { EntryItem } from '../src/pages/ClinicalEntriesPage';

type Handler = (
  method: string,
  path: string,
  search: string,
  body: unknown,
) => {
  status?: number;
  body: unknown;
};

/** Il servizio finto: ogni richiesta passa dal gestore e resta nell'elenco delle chiamate. */
function stub(handler: Handler) {
  const calls: { method: string; path: string; search: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const [path, search = ''] = url.split('?');
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(init.body as string) as unknown) : null;
      calls.push({ method, path: path!, search, body });
      const r = handler(method, path!, search, body);
      return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status ?? 200 }));
    }),
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

// jsdom toglie lo spazio davanti al testo nascosto nel nome dei pulsanti; Chromium lo tiene (D314).
describe('Evidenza nel testo (D315)', () => {
  it('grassetto, evidenziato con la parola per il lettore di schermo, elenchi', () => {
    const { container } = render(
      <EmphasisText text={'PA **140/90**, ==da ricontrollare==\n- tosse\n- febbre'} />,
    );
    expect(container.querySelector('strong')!.textContent).toBe('140/90');
    const mark = container.querySelector('mark.evidenza')!;
    expect(mark.textContent).toBe('evidenziato: da ricontrollare');
    expect(within(mark as HTMLElement).getByText('evidenziato:').className).toBe(
      'visivamente-nascosto',
    );
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'tosse',
      'febbre',
    ]);
  });

  it('su una riga: gli elenchi diventano parole in fila; i segni non chiusi restano', () => {
    const { container } = render(<EmphasisText text={'a ==> b\n- **uno**'} inline />);
    expect(container.textContent).toBe('a ==> b uno');
    expect(container.querySelector('ul')).toBeNull();
  });

  it('i pulsanti circondano le parole scelte, senza gli spazi; l’elenco si mette e si toglie', () => {
    expect(applyTool('da ricontrollare fra un mese', 2, 17, 'mark')).toEqual({
      value: 'da ==ricontrollare== fra un mese',
      start: 5,
      end: 18,
    });
    // Senza parole scelte: i segni e il cursore in mezzo.
    expect(applyTool('ab', 1, 1, 'bold')).toEqual({ value: 'a****b', start: 3, end: 3 });
    const listed = applyTool('tosse\nfebbre', 0, 12, 'list');
    expect(listed.value).toBe('- tosse\n- febbre');
    expect(applyTool(listed.value, 0, listed.value.length, 'list').value).toBe('tosse\nfebbre');
  });

  it('il campo: «Evidenzia» sulle parole scelte e l’anteprima', () => {
    let value = 'Richiamare domani';
    const { rerender } = render(
      <EmphasisArea id="t" label="Testo" value={value} onChange={(v) => (value = v)} />,
    );
    const area = screen.getByLabelText<HTMLTextAreaElement>('Testo');
    expect(area.getAttribute('aria-describedby')).toBe('t-aiuto');
    // Senza segni non c'è l'anteprima.
    expect(screen.queryByText('Anteprima')).toBeNull();
    area.setSelectionRange(0, 10);
    fireEvent.click(screen.getByRole('button', { name: /Evidenzia\s?in «Testo»/ }));
    expect(value).toBe('==Richiamare== domani');
    rerender(<EmphasisArea id="t" label="Testo" value={value} onChange={(v) => (value = v)} />);
    expect(screen.getByText('Anteprima')).toBeTruthy();
    expect(document.querySelector('.anteprima-evidenza mark')!.textContent).toContain('Richiamare');
  });
});

const PROBLEMS = [
  {
    id: 'pb1',
    descrizione: 'Asma',
    codice: '493.90',
    classificazione: 'ICD-9-CM',
    stato: 'attivo',
  },
  // Dopo «Senza problema collegato» in ordine alfabetico: il gruppo senza problema va in fondo lo
  // stesso.
  {
    id: 'pb2',
    descrizione: 'Vertigine',
    codice: '780.4',
    classificazione: 'ICD-9-CM',
    stato: 'attivo',
  },
];

const item = (over: Partial<ChronologyItem>): ChronologyItem => ({
  id: 'x',
  data: '2026-11-01',
  tipo: 'diary',
  etichetta: 'Visita',
  titolo: 'Nota di visita',
  testo: null,
  annullata: false,
  autore: 'Medico inventato',
  problemi: [],
  ...over,
});

const ITEMS: ChronologyItem[] = [
  item({
    id: 'v1',
    data: '2026-11-20',
    testo: 'Dispnea, ==ricontrollare==',
    problemi: [PROBLEMS[0]!],
  }),
  item({
    id: 'r1',
    data: '2026-11-10',
    tipo: 'prescription',
    etichetta: 'Ricetta',
    titolo: 'Ricetta farmaceutica SSN',
    problemi: [PROBLEMS[1]!],
  }),
  item({ id: 'v2', data: '2026-10-01', testo: 'Controllo' }),
];

describe('Cronologia: filtri e ordine (D315)', () => {
  const timeline = (search: string) => {
    const q = new URLSearchParams(search);
    const list = q.get('problema')
      ? ITEMS.filter((v) => v.problemi.some((p) => p.id === q.get('problema')))
      : ITEMS;
    return {
      body: {
        cronologia: list,
        filtri: {
          problemi: PROBLEMS,
          diagnosi: PROBLEMS.map((p) => ({
            chiave: `ICD-9-CM ${p.codice}`,
            codice: p.codice,
            classificazione: 'ICD-9-CM',
            descrizione: p.descrizione,
          })),
        },
      },
    };
  };

  it('i filtri vanno al servizio; «Togli i filtri» li toglie', async () => {
    const calls = stub((_m, _p, search) => timeline(search));
    render(<ChronologySection patientId="p1" />);
    await screen.findByText('Dispnea,', { exact: false });
    fireEvent.change(screen.getByLabelText('Problema'), { target: { value: 'pb1' } });
    await waitFor(() => expect(screen.queryByText('Controllo')).toBeNull());
    fireEvent.change(screen.getByLabelText('Dal'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('Diagnosi'), {
      target: { value: 'ICD-9-CM 493.90' },
    });
    await waitFor(() => {
      const last = new URLSearchParams(calls.at(-1)!.search);
      expect(last.get('problema')).toBe('pb1');
      expect(last.get('dal')).toBe('2026-11-01');
      expect(last.get('diagnosi')).toBe('ICD-9-CM 493.90');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Togli i filtri' }));
    await screen.findByText('Controllo', { exact: false });
    expect(calls.at(-1)!.search).toBe('tipo=tutto');
  });

  it('«dal» dopo «al»: lo dice e non chiede niente al servizio', async () => {
    const calls = stub((_m, _p, search) => timeline(search));
    render(<ChronologySection patientId="p1" />);
    await screen.findByText('Controllo', { exact: false });
    const before = calls.length;
    fireEvent.change(screen.getByLabelText('Dal'), { target: { value: '2026-11-20' } });
    fireEvent.change(screen.getByLabelText('Al'), { target: { value: '2026-11-01' } });
    expect(screen.getByRole('alert').textContent).toContain('«dal» viene dopo «al»');
    expect(screen.getByLabelText('Al').getAttribute('aria-invalid')).toBe('true');
    // Una richiesta sola, quella con il solo «dal».
    expect(calls.length).toBe(before + 1);
  });

  it('per problema, a gruppi; le voci senza problema in fondo; per data dalla più vecchia', async () => {
    stub((_m, _p, search) => timeline(search));
    render(<ChronologySection patientId="p1" />);
    await screen.findByText('Controllo', { exact: false });
    fireEvent.change(screen.getByLabelText('Ordina'), { target: { value: 'problema' } });
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([
      'Asma (493.90) (1)',
      'Vertigine (780.4) (1)',
      'Senza problema collegato (1)',
    ]);
    fireEvent.change(screen.getByLabelText('Ordina'), { target: { value: 'vecchie' } });
    const dates = [...document.querySelectorAll('.cronologia-data')].map((d) => d.textContent);
    expect(dates).toEqual(['01/10/2026', '10/11/2026', '20/11/2026']);
    // La voce dice i problemi a cui si riferisce.
    expect(screen.getByText(/Riguarda: Asma \(493\.90\)/)).toBeTruthy();
  });

  it('l’allegato di una voce: «Apri» per chi lo apre; tolto, con il motivo e senza «Apri» (D376)', async () => {
    const attached = item({
      id: 'al1',
      tipo: 'attachment',
      etichetta: 'Allegato',
      titolo: 'Referto di prova.pdf',
      testo: 'Terapia: Farmaco di prova',
      autore: null,
      apri: '/api/pazienti/p1/allegati-voce/al1',
    });
    const removed = item({
      ...attached,
      id: 'al2',
      titolo: 'Vecchio referto.pdf',
      testo: 'Terapia: Farmaco di prova; tolto: altro paziente',
      annullata: true,
      apri: '/api/pazienti/p1/allegati-voce/al2',
    });
    stub(() => ({
      body: { cronologia: [attached, removed], filtri: { problemi: [], diagnosi: [] } },
    }));
    render(<ChronologySection patientId="p1" />);
    const open = await screen.findByRole('link', { name: 'Apri Referto di prova.pdf' });
    expect(open.getAttribute('href')).toBe('/api/pazienti/p1/allegati-voce/al1');
    expect(open.getAttribute('target')).toBe('_blank');
    expect(screen.queryByRole('link', { name: /Vecchio referto/ })).toBeNull();
    const row = screen.getByText('Vecchio referto.pdf').closest('li')!;
    expect(row.textContent).toMatch(/tolto: altro paziente.*\(tolto\)/);
    expect(row.textContent).not.toContain('annullata');
  });

  it('il problema dall’indirizzo apre la cronologia già filtrata', async () => {
    const calls = stub((_m, _p, search) => timeline(search));
    render(<ChronologySection patientId="p1" initialProblem="pb2" />);
    await screen.findByText('Ricetta farmaceutica SSN');
    expect(new URLSearchParams(calls[0]!.search).get('problema')).toBe('pb2');
    expect(screen.getByLabelText<HTMLSelectElement>('Problema').value).toBe('pb2');
  });
});

const problemEntry = (id: string, descrizione: string, stato = 'attivo'): Entry => ({
  id,
  tipo: 'problema',
  data: '2026-01-01',
  autore: 'Medico inventato',
  note: null,
  riservata: false,
  oscurata: false,
  promemoria: null,
  stato: 'attiva',
  annullataIl: null,
  motivoAnnullamento: null,
  dettaglio: { descrizione, codice: null, stato },
});

describe('Problemi collegati sulla scheda della voce (D315)', () => {
  const diary: Entry = {
    id: 'd1',
    tipo: 'diario',
    data: '2026-11-20',
    autore: 'Medico inventato',
    note: 'Da **richiamare**',
    riservata: false,
    oscurata: false,
    promemoria: null,
    stato: 'attiva',
    annullataIl: null,
    motivoAnnullamento: null,
    dettaglio: { contatto: 'studio', testo: 'Visita:\n- tosse\n- ==febbre==' },
    problemi: [{ id: 'pb1', descrizione: 'Asma', codice: '493.90', classificazione: 'ICD-9-CM' }],
  };

  it('mostra il diario a blocchi, le note con l’evidenza e i problemi; li cambia tutti insieme', async () => {
    const calls = stub(() => ({ body: { id: 'd1' } }));
    const onChanged = vi.fn();
    const { container } = render(
      <MemoryRouter>
        <ul>
          <EntryItem
            entry={diary}
            patientId="p1"
            catalog={null}
            problems={[problemEntry('pb1', 'Asma'), problemEntry('pb2', 'Ipertensione', 'risolto')]}
            canWrite
            onChanged={onChanged}
          />
        </ul>
      </MemoryRouter>,
    );
    expect([...container.querySelectorAll('.testo-evidenza li')].map((l) => l.textContent)).toEqual(
      ['tosse', 'evidenziato: febbre'],
    );
    expect(container.querySelector('.tenue strong')!.textContent).toBe('richiamare');
    expect(screen.getByText('Asma (493.90)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Problemi collegati\s?alla voce/ }));
    const ipertensione = screen.getByLabelText<HTMLInputElement>('Ipertensione, risolto');
    expect(screen.getByLabelText<HTMLInputElement>('Asma').checked).toBe(true);
    expect(ipertensione.checked).toBe(false);
    fireEvent.click(ipertensione);
    fireEvent.click(screen.getByRole('button', { name: /Conferma\s?i problemi della voce/ }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      path: '/api/pazienti/p1/voci/d1',
      body: { problemi: ['pb1', 'pb2'] },
    });
  });

  it('un problema non ha «Problemi collegati»', () => {
    stub(() => ({ body: {} }));
    render(
      <MemoryRouter>
        <ul>
          <EntryItem
            entry={problemEntry('pb1', 'Asma')}
            patientId="p1"
            catalog={null}
            problems={[problemEntry('pb1', 'Asma')]}
            canWrite
            onChanged={() => undefined}
          />
        </ul>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: /Problemi collegati/ })).toBeNull();
  });
});

describe('Nota del paziente (D315)', () => {
  const version = (id: string, testo: string) => ({
    id,
    testo,
    autore: 'Medico inventato',
    il: '2026-12-01T10:00:00Z',
  });

  it('si legge con l’evidenza; si modifica partendo dall’ultima versione; le versioni di prima', async () => {
    let saved: unknown = null;
    const calls = stub((method) => {
      if (method === 'PUT') {
        saved = 'n2';
        return { body: { id: 'n2' } };
      }
      return {
        body: {
          nota: saved ? version('n2', 'Nuova') : version('n1', '==Vive solo=='),
          versioniPrecedenti: saved ? [version('n1', '==Vive solo==')] : [version('n0', '')],
          puoScrivere: true,
        },
      };
    });
    render(<PatientNoteSection patientId="p1" />);
    const mark = await screen.findByText('Vive solo');
    expect(mark.closest('mark')).toBeTruthy();
    expect(screen.getByText(/Scritta da Medico inventato/)).toBeTruthy();
    expect(screen.getByText('Versioni precedenti (1)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Modifica la nota' }));
    const area = screen.getByLabelText<HTMLTextAreaElement>('Nota');
    expect(area.value).toBe('==Vive solo==');
    fireEvent.change(area, { target: { value: 'Nuova' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salva la nota' }));
    await screen.findByText('Nota salvata.');
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({
      path: '/api/pazienti/p1/nota',
      body: { testo: 'Nuova', versione: 'n1' },
    });
  });

  it('se un altro l’ha cambiata, il salvataggio si ferma e lo dice; la bozza resta', async () => {
    stub((method) =>
      method === 'PUT'
        ? {
            status: 409,
            body: { errore: 'La nota è stata cambiata da Collega mentre la scrivevi' },
          }
        : { body: { nota: null, versioniPrecedenti: [], puoScrivere: true } },
    );
    render(<PatientNoteSection patientId="p1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Scrivi la nota' }));
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'Testo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salva la nota' }));
    expect((await screen.findByRole('alert')).textContent).toContain('mentre la scrivevi');
    expect(screen.getByLabelText<HTMLTextAreaElement>('Nota').value).toBe('Testo');
  });

  it('chi non legge il diario non la vede; chi non scrive non ha il pulsante', async () => {
    stub(() => ({ status: 403, body: { errore: 'Non consentito' } }));
    const { container } = render(<PatientNoteSection patientId="p1" />);
    await waitFor(() => expect(container.textContent).toBe(''));
    cleanup();
    vi.unstubAllGlobals();
    stub(() => ({
      body: { nota: version('n1', 'Testo'), versioniPrecedenti: [], puoScrivere: false },
    }));
    render(<PatientNoteSection patientId="p1" />);
    await screen.findByText('Testo');
    expect(screen.queryByRole('button', { name: /nota/ })).toBeNull();
  });
});
