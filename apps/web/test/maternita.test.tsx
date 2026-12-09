import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenRecordsProvider } from '../src/lib/openRecords';
import { SessionProvider } from '../src/lib/session';
import { PrescriptionEditor, pregnancyWeekCode } from '../src/pages/PrescriptionEditor';

/**
 * I codici della tutela della maternità nella scelta dell'esenzione (R32, D425): li dà il servizio
 * dal pacchetto della regione dello studio, solo per la ricetta specialistica; il codice della
 * gravidanza vuole la settimana in due cifre. Paziente inventata.
 */

const PATIENT_ID = '00000000-0000-4000-8000-000000000004';

const DOCTOR = {
  id: 'u1',
  nome: 'Dott.ssa Elena Marchi',
  ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
  postazione: 'Studio',
  archivio: 'a1',
};

const MATERNITY = [
  {
    codice: 'M00',
    descrizione: 'tutela della maternità in funzione preconcezionale',
    settimana: false,
  },
  {
    codice: 'M',
    descrizione: 'gravidanza fisiologica, con la settimana di gravidanza',
    settimana: true,
  },
  { codice: 'M50', descrizione: 'gravidanza: condizioni patologiche', settimana: false },
  { codice: 'M99', descrizione: 'padre biologico', settimana: false },
];

function record(exemptions: string[]) {
  return {
    paziente: {
      id: PATIENT_ID,
      firstName: 'Paziente',
      lastName: 'Inventata',
      birthDate: '1995-01-01',
      sex: 'F',
      birthPlaceName: null,
      fiscalCode: 'NVNPZN95A41X000X',
      phone: null,
      email: null,
      asl: null,
      status: 'active',
      deceasedOn: null,
    },
    riepilogo: {
      problemiAttivi: [],
      allergie: [],
      ultimeVoci: [],
      pianiTerapeutici: [],
      esenzioni: exemptions.map((codice) => ({ codice, dal: '2026-01-01', al: null })),
      parametri: [],
    },
    codiciMaternita: MATERNITY,
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function editor(mode: 'farmaci' | 'specialistica', exemptions = ['048']) {
  const body = record(exemptions);
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const path = url.split('?')[0]!;
      const answer =
        path === '/api/io' ? DOCTOR : path === `/api/pazienti/${PATIENT_ID}` ? body : {};
      return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
    }),
  );
  render(
    <SessionProvider>
      <OpenRecordsProvider>
        <MemoryRouter initialEntries={[`/pazienti/${PATIENT_ID}/ricetta`]}>
          <Routes>
            <Route path="/pazienti/:id/ricetta" element={<PrescriptionEditor mode={mode} />} />
          </Routes>
        </MemoryRouter>
      </OpenRecordsProvider>
    </SessionProvider>,
  );
}

const optionsOf = (select: HTMLElement) =>
  within(select)
    .getAllByRole('option')
    .map((o) => o.textContent);

describe('codici della tutela della maternità nella ricetta (R32, D425)', () => {
  it('sulla specialistica accanto alle esenzioni della paziente; la settimana in due cifre', async () => {
    editor('specialistica');
    const select = (await screen.findByLabelText('Esenzione')) as HTMLSelectElement;
    expect(optionsOf(select)).toEqual([
      'Nessuna',
      '048',
      'M00 · tutela della maternità in funzione preconcezionale',
      'M · gravidanza fisiologica, con la settimana di gravidanza',
      'M50 · gravidanza: condizioni patologiche',
      'M99 · padre biologico',
    ]);
    expect(screen.queryByLabelText(/Settimana di gravidanza/)).toBeNull();

    fireEvent.change(select, { target: { value: 'M' } });
    const week = screen.getByLabelText(
      'Settimana di gravidanza in cui si esegue la prestazione',
    ) as HTMLInputElement;
    expect(week.value).toBe('');
    expect(week.getAttribute('aria-describedby')).toBe('settimana-gravidanza-aiuto');
    expect(screen.getByText(/Il codice è M seguito dalla settimana in due cifre/)).toBeTruthy();

    // Solo cifre, al più due; una cifra sola si completa con lo zero quando si esce dal campo.
    fireEvent.change(week, { target: { value: '8' } });
    fireEvent.blur(week);
    expect(week.value).toBe('08');
    expect(select.value).toBe('M');
    fireEvent.change(week, { target: { value: '1a2b3' } });
    expect(week.value).toBe('12');
    expect(select.value).toBe('M');

    // Un altro codice toglie il campo della settimana.
    fireEvent.change(select, { target: { value: 'M50' } });
    expect(select.value).toBe('M50');
    expect(screen.queryByLabelText(/Settimana di gravidanza/)).toBeNull();
  });

  it('un codice che la paziente ha già fra le esenzioni non si ripete', async () => {
    editor('specialistica', ['M50']);
    const select = await screen.findByLabelText('Esenzione');
    expect(optionsOf(select)).toEqual([
      'Nessuna',
      'M50',
      'M00 · tutela della maternità in funzione preconcezionale',
      'M · gravidanza fisiologica, con la settimana di gravidanza',
      'M99 · padre biologico',
    ]);
    fireEvent.change(select, { target: { value: 'M50' } });
    expect(screen.queryByLabelText(/Settimana di gravidanza/)).toBeNull();
  });

  it('non sulla ricetta farmaceutica', async () => {
    editor('farmaci');
    const select = await screen.findByLabelText('Esenzione');
    expect(optionsOf(select)).toEqual(['Nessuna', '048']);
  });
});

describe('codice della gravidanza con la settimana (D425)', () => {
  const none: { codice: string }[] = [];
  it('il codice seguito da al più due cifre', () => {
    expect(pregnancyWeekCode(MATERNITY, none, 'M')?.codice).toBe('M');
    expect(pregnancyWeekCode(MATERNITY, none, 'M08')?.codice).toBe('M');
    expect(pregnancyWeekCode(MATERNITY, none, ' m8 ')?.codice).toBe('M');
    expect(pregnancyWeekCode(MATERNITY, none, 'M123')).toBeNull();
    expect(pregnancyWeekCode(MATERNITY, none, 'MX')).toBeNull();
    expect(pregnancyWeekCode(MATERNITY, none, '')).toBeNull();
  });
  it('un altro codice uguale o un’esenzione della paziente vince', () => {
    expect(pregnancyWeekCode(MATERNITY, none, 'M00')).toBeNull();
    expect(pregnancyWeekCode(MATERNITY, none, 'M50')).toBeNull();
    expect(pregnancyWeekCode(MATERNITY, none, 'M99')).toBeNull();
    expect(pregnancyWeekCode(MATERNITY, [{ codice: 'M12' }], 'M12')).toBeNull();
    expect(pregnancyWeekCode(MATERNITY, [{ codice: 'M12' }], 'M13')?.codice).toBe('M');
  });
});
