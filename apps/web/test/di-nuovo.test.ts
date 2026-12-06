import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readStored, writeStored } from '../src/lib/storage';
import { renewServicesIntoCurrentPrescription } from '../src/pages/PrescriptionEditor';

/**
 * «Prescrivi di nuovo» visite ed esami già prescritti (D375): le righe nella ricetta in corso, le
 * altre ricette fra quelle che seguono. Codici e descrizioni inventati; paziente inventato.
 */
type Row = { codice: string; codiceNazionale: string | null; descrizione: string | null };
const row = (codice: string): Row => ({
  codice,
  codiceNazionale: `N.${codice}`,
  descrizione: `ESAME ${codice}`,
});
const service = (codice: string) => ({ codice, descrizione: `Esame ${codice} di prima` });
const key = (field: string) => `ricetta:p1:specialistica:${field}`;
const codesOf = (lines: { serviceCode?: string | null }[]) => lines.map((l) => l.serviceCode);

let answer: { ricette: Row[][]; fuoriCatalogo: string[]; catalogo: boolean };
let sent: unknown[] = [];

describe('«Prescrivi di nuovo» visite ed esami (D375)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    sent = [];
    answer = { ricette: [], fuoriCatalogo: [], catalogo: true };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.endsWith('/prestazioni-prescritte/di-nuovo')) {
          sent.push(JSON.parse(typeof init?.body === 'string' ? init.body : '{}'));
          return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
        }
        // La ricerca del catalogo in uso: solo L1 ha tariffa e nota.
        const q = new URL(url, 'http://localhost').searchParams.get('q') ?? '';
        const found =
          q === 'L1'
            ? [
                {
                  regionalCode: 'L1',
                  nationalCode: 'N.L1',
                  description: 'ESAME L1',
                  fee: '3.50',
                  cycle: null,
                  sessions: null,
                  note: { note: '7', kind: 'appropriatezza', text: 'Nota di prova' },
                },
              ]
            : [];
        return Promise.resolve(
          new Response(JSON.stringify({ prestazioni: found }), { status: 200 }),
        );
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('con la ricetta vuota: la prima ricetta in corso, le altre seguono', async () => {
    answer.ricette = [[row('L1'), row('L2')], [row('C1')]];
    const done = await renewServicesIntoCurrentPrescription('p1', [
      service('L1'),
      service('C1'),
      service('L2'),
    ]);
    expect(done).toEqual({ added: 2, queued: 1, missing: [], already: [], noCatalog: false });
    expect(sent).toEqual([{ codici: ['L1', 'C1', 'L2'] }]);
    const lines = readStored<Record<string, unknown>[]>(key('righe'), []);
    expect(lines.map(({ key: _k, ...l }) => l)).toEqual([
      {
        serviceCode: 'L1',
        serviceNationalCode: 'N.L1',
        serviceDescription: 'ESAME L1',
        quantity: 1,
        serviceNote: '7',
        catalog: {
          fee: '3.50',
          cycle: false,
          maxSessions: null,
          note: { note: '7', kind: 'appropriatezza', text: 'Nota di prova' },
        },
      },
      {
        serviceCode: 'L2',
        serviceNationalCode: 'N.L2',
        serviceDescription: 'ESAME L2',
        quantity: 1,
      },
    ]);
    expect(readStored<{ serviceCode: string }[][]>(key('seguito'), []).map(codesOf)).toEqual([
      ['C1'],
    ]);
  });

  it('senza doppioni: le voci già in ricetta o fra quelle che seguono non si mandano', async () => {
    writeStored(key('righe'), [{ key: 'a', serviceCode: 'L1', quantity: 1 }]);
    writeStored(key('seguito'), [[{ key: 'b', serviceCode: 'C1', quantity: 1 }]]);
    answer.ricette = [[row('L2')]];
    const done = await renewServicesIntoCurrentPrescription('p1', [
      service('L1'),
      service('C1'),
      service('L2'),
      service('L2'),
    ]);
    expect(sent).toEqual([{ codici: ['L2'], inRicetta: ['L1'] }]);
    expect(done.already.map((s) => s.codice)).toEqual(['L1', 'C1']);
    expect(done).toMatchObject({ added: 1, queued: 0 });
    expect(codesOf(readStored(key('righe'), []))).toEqual(['L1', 'L2']);
    // Niente da mandare: il servizio non si chiama.
    sent = [];
    const again = await renewServicesIntoCurrentPrescription('p1', [service('L2')]);
    expect(sent).toEqual([]);
    expect(again).toMatchObject({ added: 0, queued: 0, already: [service('L2')] });
  });

  it('con la ricetta in corso già preparata le voci vanno tutte fra quelle che seguono', async () => {
    writeStored(key('bozza'), { id: 'r1', status: 'to_sign', lineIds: {} });
    writeStored(key('righe'), [{ key: 'a', serviceCode: 'X1', quantity: 1 }]);
    answer.ricette = [[row('L1')], [row('C1')]];
    const done = await renewServicesIntoCurrentPrescription('p1', [service('L1'), service('C1')]);
    expect(sent).toEqual([{ codici: ['L1', 'C1'] }]);
    expect(done).toMatchObject({ added: 0, queued: 2 });
    expect(codesOf(readStored(key('righe'), []))).toEqual(['X1']);
    expect(readStored<{ serviceCode: string }[][]>(key('seguito'), []).map(codesOf)).toEqual([
      ['L1'],
      ['C1'],
    ]);
  });

  it('dopo una ricetta già inviata si ricomincia da capo, come con «Rinnova»', async () => {
    writeStored(key('bozza'), { id: 'r1', status: 'sent', lineIds: {} });
    writeStored(key('righe'), [{ key: 'a', serviceCode: 'X1', quantity: 1 }]);
    writeStored(key('quesito'), 'Quesito della ricetta inviata');
    answer.ricette = [[row('L2')]];
    await renewServicesIntoCurrentPrescription('p1', [service('L2')]);
    expect(sent).toEqual([{ codici: ['L2'] }]);
    expect(readStored(key('bozza'), null)).toBeNull();
    expect(readStored(key('quesito'), null)).toBeNull();
    expect(codesOf(readStored(key('righe'), []))).toEqual(['L2']);
  });

  it('le voci fuori dal catalogo di oggi si dicono con la descrizione di prima; senza catalogo pure', async () => {
    answer = { ricette: [[row('L1')]], fuoriCatalogo: ['OLD1'], catalogo: true };
    const done = await renewServicesIntoCurrentPrescription('p1', [service('OLD1'), service('L1')]);
    expect(done.missing).toEqual([service('OLD1')]);
    sessionStorage.clear();
    answer = {
      ricette: [[{ codice: 'L2', codiceNazionale: null, descrizione: null }]],
      fuoriCatalogo: [],
      catalogo: false,
    };
    const blind = await renewServicesIntoCurrentPrescription('p1', [service('L2')]);
    expect(blind.noCatalog).toBe(true);
    expect(readStored<{ serviceDescription: string }[]>(key('righe'), [])[0]).toMatchObject({
      serviceCode: 'L2',
      serviceDescription: 'Esame L2 di prima',
    });
  });
});
