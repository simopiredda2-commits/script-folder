import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GuidelineCardBox } from '../src/components/GuidelineCard';
import type { GuidelineCard, LabLimit } from '../src/lib/guidelines';
import { OpenRecordsProvider } from '../src/lib/openRecords';
import { SessionProvider } from '../src/lib/session';
import { ExamsPage } from '../src/pages/ExamsPage';

/**
 * Gli esami nel tempo con le schede delle linee guida (D445): una scheda per esame, il grafico e
 * i valori, la scheda della fonte uguale per tutti, il limite scelto solo dal medico. Le schede
 * sono quelle del programma; servizio finto, paziente e valori inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const CARDS_DIR = join(import.meta.dirname, '..', '..', '..', 'packages', 'reference', 'data');
const card = (file: string) =>
  JSON.parse(
    readFileSync(join(CARDS_DIR, 'schede-linee-guida', `${file}.json`), 'utf8'),
  ) as GuidelineCard;
const CARDS = [card('ldl-nota13'), card('pressione-esh-2023')];

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const user = (codice: string, nome: string) => ({
  id: 'u1',
  nome,
  ruoli: [{ codice, nome: codice }],
  postazione: 'Studio',
  archivio: null,
});

const patient = {
  id: 'p1',
  firstName: 'Paola',
  lastName: 'Inventata',
  sex: 'F',
  birthDate: '1960-02-01',
  birthPlaceName: null,
  fiscalCode: 'XXXXXX00X00X000X',
  phone: null,
  email: null,
  asl: null,
  status: 'active',
};

const ldl = (id: string, data: string, valore: string, unita = 'mg/dL') => ({
  id,
  data,
  esame: 'Colesterolo LDL',
  valore,
  unita,
  minimo: null,
  massimo: '115',
  intervallo: null,
  codiceLoinc: unita === 'mg/dL' ? '13457-7' : null,
});

const RESULTS = [
  ldl('r1', '2025-06-10', '96'),
  ldl('r2', '2026-01-20', '112'),
  ldl('r3', '2026-11-28', '128'),
  {
    id: 'r4',
    data: '2026-11-28',
    esame: 'Emoglobina',
    valore: '13,1',
    unita: 'g/dL',
    minimo: '12',
    massimo: '16',
    intervallo: null,
    codiceLoinc: null,
  },
];

const LIMIT: LabLimit = {
  id: 'l1',
  scheda: 'ldl-nota13',
  versione: 'determina-dg-26-2023',
  fascia: 'alto',
  op: '<',
  max: 100,
  min: null,
  testo: '< 100 mg/dL',
  nome: 'rischio alto',
  unita: 'mg/dL',
  fonte: 'Nota 13 dell’AIFA',
  sceltoDa: 'Medico inventato',
  sceltoIl: '2026-12-01T09:15:00.000Z',
};

function service(who: 'medico' | 'segreteria', limiti: LabLimit[] = []) {
  const posts: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      if (init?.method === 'POST') {
        posts.push({ path, body: init.body ? JSON.parse(init.body as string) : null });
        return Promise.resolve(json(201, { id: 'l2' }));
      }
      if (path === '/api/io')
        return Promise.resolve(
          json(
            200,
            who === 'medico'
              ? user('owner_doctor', 'Medico inventato')
              : user('secretary', 'Segreteria inventata'),
          ),
        );
      if (path === '/api/pazienti/p1') return Promise.resolve(json(200, { paziente: patient }));
      if (path === '/api/pazienti/p1/esami')
        return Promise.resolve(
          json(200, { esami: RESULTS, limiti, puoScrivere: who === 'medico' }),
        );
      if (path === '/api/schede-linee-guida') return Promise.resolve(json(200, { schede: CARDS }));
      if (path === '/api/pazienti/p1/letture-referti')
        return Promise.resolve(json(403, { errore: 'Azione non prevista per il tuo ruolo' }));
      return Promise.resolve(json(404, { errore: 'Non trovato (prova)' }));
    }),
  );
  return posts;
}

const page = () =>
  render(
    <SessionProvider>
      <OpenRecordsProvider>
        <MemoryRouter initialEntries={['/pazienti/p1/esami']}>
          <Routes>
            <Route path="/pazienti/:id/esami" element={<ExamsPage />} />
          </Routes>
        </MemoryRouter>
      </OpenRecordsProvider>
    </SessionProvider>,
  );

const examButton = (name: RegExp) => screen.findByRole('button', { name });

describe('esami nel tempo con le schede delle linee guida (D445)', () => {
  it('una scheda per esame; aperta, il grafico, i valori e la scheda; il medico sceglie il limite', async () => {
    const posts = service('medico');
    page();
    // Il piede della scheda arriva con le schede delle linee guida.
    await screen.findAllByText('Con la scheda della linea guida');
    const ldlCard = await examButton(/^Colesterolo LDL 128/);
    expect(ldlCard.textContent).toContain('Con la scheda della linea guida');
    // 128 è sopra il massimo del referto (115): simbolo e parola, nessun limite inventato.
    expect(ldlCard.textContent).toContain('Sopra');
    expect(ldlCard.textContent).not.toContain('limite scelto');
    expect((await examButton(/^Emoglobina/)).textContent).toContain(
      'Vale l’intervallo del referto',
    );

    await userEvent.click(ldlCard);
    expect(ldlCard.getAttribute('aria-expanded')).toBe('true');
    const heading = screen.getByRole('heading', {
      level: 3,
      name: /Colesterolo LDL.*LOINC 13457-7/,
    });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByRole('heading', { name: 'Obiettivi dell’LDL per classe di rischio' }));
    const values = screen.getByRole('table', { name: /Valori dei referti/ });
    expect(
      within(values)
        .getAllByRole('row')
        .map((r) => r.textContent),
    ).toEqual([
      'Referto delValore, mg/dLIntervallo del referto',
      '28/11/2026128Sopra l’intervallo del refertomassimo 115 mg/dL',
      '20/01/2026112massimo 115 mg/dL',
      '10/06/202596massimo 115 mg/dL',
    ]);
    // Nessuna fascia evidenziata finché il medico non sceglie.
    expect(screen.queryByText('Limite scelto per questa paziente')).toBeNull();
    expect(screen.getByText('Nessun limite scelto per questa paziente.'));

    const group = screen.getByRole('group', { name: 'Limite per questa paziente' });
    const save = within(group).getByRole('button', { name: 'Salva il limite' });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(within(group).getByLabelText('< 100 mg/dL · rischio alto'));
    await userEvent.click(save);
    expect(posts).toEqual([
      {
        path: '/api/pazienti/p1/limiti-esami',
        body: { scheda: 'ldl-nota13', versione: 'determina-dg-26-2023', fascia: 'alto' },
      },
    ]);
  });

  it('con il limite scelto: il valore sopra il limite, la fascia in giallo, chi e quando; si toglie', async () => {
    const posts = service('medico', [LIMIT]);
    page();
    await screen.findAllByText('Con la scheda della linea guida');
    const ldlCard = await examButton(/^Colesterolo LDL 128/);
    expect(ldlCard.textContent).toContain('Sopra il limite scelto: < 100 mg/dL');
    await userEvent.click(ldlCard);
    const chosen = screen.getByText('Limite scelto per questa paziente').closest('li')!;
    expect(chosen.className).toBe('fascia-scelta');
    expect(chosen.textContent).toContain('< 100');
    expect(
      screen.getByText(
        'Scelto da Medico inventato il 01/12/2026 alle 10:15: < 100 mg/dL, Nota 13 dell’AIFA, rischio alto.',
      ),
    );
    const values = screen.getByRole('table', { name: /Valori dei referti/ });
    expect(within(values).getByText('20/01/2026').closest('tr')!.textContent).toContain(
      'Sopra il limite scelto: < 100 mg/dL',
    );
    expect(within(values).getByText('10/06/2025').closest('tr')!.textContent).not.toContain(
      'limite',
    );
    const group = screen.getByRole('group', { name: 'Limite per questa paziente' });
    expect(
      within(group).getByLabelText<HTMLInputElement>('< 100 mg/dL · rischio alto').checked,
    ).toBe(true);
    await userEvent.click(
      within(group).getByLabelText('Nessun limite: solo l’intervallo del referto'),
    );
    await userEvent.click(within(group).getByRole('button', { name: 'Salva il limite' }));
    expect(posts).toEqual([{ path: '/api/pazienti/p1/limiti-esami/ldl-nota13/togli', body: null }]);
  });

  it('chi non scrive in cartella legge il limite, senza sceglierlo; l’LDL in un’altra unità non ha la scheda', async () => {
    service('segreteria', [LIMIT]);
    RESULTS.push(ldl('r5', '2026-11-28', '3,3', 'mmol/L'));
    try {
      page();
      await screen.findAllByText('Con la scheda della linea guida');
      await userEvent.click(await examButton(/^Colesterolo LDL 128/));
      expect(screen.queryByRole('group', { name: /Limite per/ })).toBeNull();
      expect(screen.getByText(/^Scelto da Medico inventato/));
      const other = await examButton(/^Colesterolo LDL 3,3 mmol\/L/);
      expect(other.textContent).toContain('Vale l’intervallo del referto');
      expect(other.textContent).not.toContain('limite scelto');
      await userEvent.click(other);
      expect(
        screen.getByText(
          'Per questo esame non c’è una scheda di una linea guida: vale l’intervallo del referto.',
        ),
      );
    } finally {
      RESULTS.pop();
    }
  });

  it('la scheda della pressione accanto ai Parametri: le classi della fonte, senza la classe del paziente', async () => {
    service('medico');
    render(<GuidelineCardBox chiave="pressione-esh-2023" />);
    const table = await screen.findByRole('table', {
      name: 'Classi della pressione misurata in ambulatorio',
    });
    const head = within(table)
      .getAllByRole('columnheader')
      .map((c) => c.textContent);
    expect(head).toEqual([
      'Misura',
      'Ottimale',
      'Normale',
      'Normale-alta',
      'Ipertensione di grado 1',
      'Ipertensione di grado 2',
      'Ipertensione di grado 3',
    ]);
    expect(within(table).getAllByRole('row')[1]!.textContent).toBe(
      'Sistolica< 120120–129130–139140–159160–179≥ 180',
    );
    const pass = screen.getByRole('button', { name: 'Leggi il passo' });
    expect(pass.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(pass);
    expect(screen.getByText(/^Passo non riprodotto: l’articolo ha tutti i diritti riservati/));
    expect(screen.getByRole('link', { name: /2023 ESH Guidelines/ }).getAttribute('target')).toBe(
      '_blank',
    );
  });
});
