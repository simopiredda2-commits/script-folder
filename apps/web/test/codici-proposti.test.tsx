import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CodeProposalsPanel,
  useCodeProposals,
  type ChosenCode,
  type CodeProposal,
} from '../src/components/CodeProposals';

/**
 * I codici ICD-9-CM proposti dalle parole del medico (D446): il pannello con le parole
 * evidenziate, «Proposta automatica», i codici già fra i problemi, la scelta, il codice cambiato
 * con la ricerca e quello che non serve. Il servizio è finto: la prova non chiama nulla di vero.
 */
const TEXT =
  'Controllo. Diabete mellito tipo 2 in buon compenso con dieta. Ipertensione arteriosa nota.';
const VERSION = {
  kind: 'diagnosi',
  kindLabel: 'Diagnosi ICD-9-CM',
  series: 'icd9cm-diagnosi',
  title: 'Ministero della salute: diagnosi ICD-9-CM 2007 (trascrizione)',
  validFrom: '2021-02-02',
  validFromBasis: 'atto',
  downloadedAt: null,
  act: 'DM 28 ottobre 2020',
  stale: null,
};
const at = (phrase: string) => ({
  frase: phrase,
  inizio: TEXT.indexOf(phrase),
  fine: TEXT.indexOf(phrase) + phrase.length,
});
const DIABETES: CodeProposal = {
  codice: '250.00',
  titolo:
    'Diabete mellito, tipo II o non specificato, non definito se scompensato, senza menzione di complicazioni',
  percorso: [{ code: '250', description: 'Diabete mellito' }],
  ...at('Diabete mellito tipo 2'),
  nome: {
    codice: '250.0',
    testo: 'Diabete mellito senza menzione di complicazioni',
    tipo: 'titolo',
  },
  giaFraIProblemi: true,
};
const HYPERTENSION: CodeProposal = {
  codice: '401.9',
  titolo: 'Ipertensione essenziale non specificata',
  percorso: [{ code: '401', description: 'Ipertensione essenziale' }],
  ...at('Ipertensione arteriosa'),
  nome: {
    codice: '401',
    testo: 'ipertensione (arteriosa) (essenziale) (primaria) (sistemica)',
    tipo: 'termine incluso',
  },
  giaFraIProblemi: false,
};

interface Call {
  path: string;
  method: string;
  body: unknown;
}

function fakeService(answer: (path: string) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const u = new URL(url, 'http://localhost');
      const path = `${u.pathname}${u.search}`;
      calls.push({
        path,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      const a = answer(path);
      return Promise.resolve(new Response(JSON.stringify(a.body), { status: a.status ?? 200 }));
    }),
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Harness({
  onUse,
  hideExisting,
}: {
  onUse: (c: ChosenCode) => void;
  hideExisting?: boolean;
}) {
  const codes = useCodeProposals('p1');
  return (
    <>
      <button type="button" onClick={() => void codes.propose({ testo: TEXT })}>
        Proponi
      </button>
      <CodeProposalsPanel
        proposals={codes}
        heading="Nota del diario del 05/12/2026"
        useLabel="Aggiungi ai problemi"
        hideExisting={hideExisting}
        onUse={onUse}
        after="Il problema nasce solo quando lo salvi."
      />
    </>
  );
}

const proposals = (over: Partial<{ disponibile: boolean; proposte: CodeProposal[] }> = {}) => ({
  body: {
    disponibile: true,
    testo: TEXT,
    proposte: [DIABETES, HYPERTENSION],
    versioni: [VERSION],
    ...over,
  },
});

describe('codici proposti dalle parole del medico (D446)', () => {
  it('chiede solo al clic, evidenzia le parole e dice che è una proposta automatica', async () => {
    const calls = fakeService(() => proposals());
    const onUse = vi.fn();
    render(
      <MemoryRouter>
        <Harness onUse={onUse} hideExisting />
      </MemoryRouter>,
    );
    expect(calls).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Proponi' }));
    await screen.findByText('Codici per le parole evidenziate', { exact: false });
    expect(calls).toEqual([
      { path: '/api/pazienti/p1/codici-proposti', method: 'POST', body: { testo: TEXT } },
    ]);
    const marks = [...document.querySelectorAll('mark')].map((m) => m.textContent);
    expect(marks).toEqual(['Diabete mellito tipo 2', 'Ipertensione arteriosa']);
    expect(screen.getByText('Proposta automatica')).toBeTruthy();
    expect(screen.getByText('Nota del diario del 05/12/2026')).toBeTruthy();
    expect(screen.getByText(/Il testo non esce dal programma/)).toBeTruthy();
    // Il diabete è già fra i problemi aperti: si dice, e non si aggiunge di nuovo.
    const items = screen.getAllByRole('listitem');
    expect(within(items[0]!).getByText('Già fra i problemi aperti')).toBeTruthy();
    expect(within(items[0]!).queryByRole('button', { name: /Aggiungi ai problemi/ })).toBeNull();
    expect(within(items[1]!).getByText(/termine incluso di 401/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Aggiungi ai problemi 401.9' }));
    expect(onUse).toHaveBeenCalledWith({
      code: '401.9',
      title: 'Ipertensione essenziale non specificata',
      description: 'Ipertensione arteriosa',
    });
  });

  it('una proposta dall’indice alfabetico (D455) dice la voce dell’indice, non un tipo del catalogo', async () => {
    const fromIndex: CodeProposal = {
      ...HYPERTENSION,
      nome: {
        codice: '401.9',
        testo: 'Ipertensione, iperteso › Arteriosa 401.9',
        tipo: 'indice alfabetico',
      },
    };
    fakeService(() => proposals({ proposte: [fromIndex] }));
    render(
      <MemoryRouter>
        <Harness onUse={vi.fn()} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Proponi' }));
    const [item] = await screen.findAllByRole('listitem');
    expect(
      within(item!).getByText(
        'Nell’indice alfabetico: «Ipertensione, iperteso › Arteriosa 401.9».',
        { exact: false },
      ),
    ).toBeTruthy();
    expect(within(item!).queryByText(/Nel catalogo/)).toBeNull();
  });

  it('una proposta da una sigla (D459) dice la sigla con le parole intere e la voce dell’indice', async () => {
    const fromAbbreviation: CodeProposal = {
      ...HYPERTENSION,
      codice: '496',
      titolo: 'Ostruzioni croniche delle vie respiratorie, non classificate altrove',
      percorso: [],
      nome: {
        codice: '496',
        testo:
          'BPCO, Broncopneumopatia cronica ostruttiva: Malattia, malato › Polmone NIA › Ostruttiva (cronica) (COPD) 496',
        tipo: 'sigla',
      },
    };
    fakeService(() => proposals({ proposte: [fromAbbreviation] }));
    render(
      <MemoryRouter>
        <Harness onUse={vi.fn()} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Proponi' }));
    const [item] = await screen.findAllByRole('listitem');
    expect(
      within(item!).getByText(
        'Sigla dell’elenco delle sigle: «BPCO, Broncopneumopatia cronica ostruttiva: Malattia, malato › Polmone NIA › Ostruttiva (cronica) (COPD) 496».',
        { exact: false },
      ),
    ).toBeTruthy();
    expect(within(item!).queryByText(/Nel catalogo|Nell’indice/)).toBeNull();
  });

  it('«Non serve» toglie la proposta; senza il filtro il codice già presente si può usare', async () => {
    fakeService(() => proposals());
    const onUse = vi.fn();
    render(
      <MemoryRouter>
        <Harness onUse={onUse} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Proponi' }));
    await screen.findByRole('button', { name: 'Aggiungi ai problemi 250.00' });
    await userEvent.click(screen.getByRole('button', { name: 'Non serve 401.9' }));
    expect(screen.queryByText('Ipertensione essenziale non specificata')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Non serve 250.00' }));
    expect(screen.getByText(/le hai tolte tutte/)).toBeTruthy();
    expect(onUse).not.toHaveBeenCalled();
  });

  it('«Cambia il codice» apre la ricerca con le parole del medico e usa il codice scelto', async () => {
    const calls = fakeService((path) =>
      path.startsWith('/api/diagnosi')
        ? {
            body: {
              diagnosi: [
                {
                  code: '401.1',
                  description: 'Ipertensione essenziale benigna',
                  parentCode: '401',
                  includedTerms: null,
                  notes: null,
                  category: false,
                  path: [{ code: '401', description: 'Ipertensione essenziale' }],
                },
              ],
              totale: 1,
              versioni: [VERSION],
            },
          }
        : proposals(),
    );
    const onUse = vi.fn();
    render(
      <MemoryRouter>
        <Harness onUse={onUse} hideExisting />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Proponi' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cambia il codice 401.9' }));
    expect(screen.getByRole('searchbox')).toHaveProperty('value', 'Ipertensione arteriosa');
    await userEvent.click(await screen.findByRole('button', { name: 'Usa 401.1' }));
    expect(calls.some((c) => c.path.startsWith('/api/diagnosi?q=Ipertensione'))).toBe(true);
    expect(onUse).toHaveBeenCalledWith({
      code: '401.1',
      title: 'Ipertensione essenziale benigna',
      description: 'Ipertensione essenziale benigna',
    });
  });

  it('senza proposte, senza catalogo in uso e con l’errore del servizio lo dice', async () => {
    fakeService(() => proposals({ proposte: [] }));
    render(
      <MemoryRouter>
        <Harness onUse={vi.fn()} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Proponi' }));
    expect(await screen.findByText(/Nessun codice: nel testo non c’è il nome/)).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    fakeService(() => proposals({ disponibile: false, proposte: [] }));
    render(
      <MemoryRouter>
        <Harness onUse={vi.fn()} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Proponi' }));
    expect(await screen.findByText(/Il catalogo ICD-9-CM non è in uso/)).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    fakeService(() => ({
      status: 409,
      body: { errore: 'Proposta dei codici: spenta per lo studio' },
    }));
    render(
      <MemoryRouter>
        <Harness onUse={vi.fn()} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Proponi' }));
    await waitFor(() =>
      expect(screen.getByText(/Proposta dei codici: spenta per lo studio/)).toBeTruthy(),
    );
  });
});
