import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { FACT_PROBLEMS, PatientFacts } from '../src/components/PatientFacts';
import type { Patient, Summary } from '../src/pages/RecordPage';

const patient: Patient = {
  id: 'p1',
  firstName: 'Paziente',
  lastName: 'Inventato',
  sex: 'F',
  birthDate: '1960-05-01',
  birthPlaceName: null,
  fiscalCode: 'NVNPZN60E41X000X',
  phone: null,
  email: null,
  asl: null,
  status: 'active',
};

const summary = (extra: Partial<Summary> = {}): Summary => ({
  allergie: [],
  problemiAttivi: [],
  pianiTerapeutici: [],
  esenzioni: [
    { codice: '013', dal: '2026-01-01', al: null },
    { codice: '031', dal: '2020-01-01', al: '2021-01-01' },
  ],
  parametri: [],
  ...extra,
});

afterEach(cleanup);

/**
 * La fascia della cartella (D244): il nome piccolo come i dati, e le esenzioni in corso con la
 * descrizione e la scadenza; quelle che il servizio non dice in corso non ci sono.
 */
describe('fascia del paziente (D244)', () => {
  it('le esenzioni in corso con la descrizione e la scadenza, e il nome nella riga dei dati', () => {
    render(
      <PatientFacts
        patient={patient}
        summary={summary({
          esenzioniInCorso: [
            { codice: '013', descrizione: 'Descrizione di prova', al: null },
            { codice: '048', descrizione: null, al: '2027-03-31' },
          ],
        })}
        withName
      />,
    );
    const pills = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(pills).toEqual([
      'Esenzione 013: Descrizione di prova',
      'Esenzione 048 fino al 31/03/2027',
    ]);
    const name = screen.getByText('Paziente Inventato');
    expect(name.closest('.testata-dati')).not.toBeNull();
  });

  it('senza il campo nuovo, le esenzioni di prima con la scadenza; senza nome fuori dalla fascia', () => {
    render(<PatientFacts patient={patient} summary={summary()} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Esenzione 013',
      'Esenzione 031 fino al 01/01/2021',
    ]);
    expect(screen.queryByText('Paziente Inventato')).toBeNull();
  });

  it('i problemi in corso dopo le esenzioni, con lo stato se non è «attivo» (D313)', () => {
    render(
      <PatientFacts
        patient={patient}
        summary={summary({
          esenzioniInCorso: [{ codice: '013', descrizione: null, al: null }],
          problemiAttivi: [
            {
              id: 'a',
              descrizione: 'Diabete mellito',
              codice: '250.00',
              dal: null,
              stato: 'attivo',
              statoNome: 'Attivo',
            },
            {
              id: 'b',
              descrizione: 'Asma',
              codice: '493.90',
              dal: null,
              stato: 'ricorrente',
              statoNome: 'Ricorrente',
            },
          ],
        })}
      />,
    );
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Esenzione 013',
      'Problema: Diabete mellito',
      'Problema: Asma (ricorrente)',
    ]);
  });

  it('oltre i primi problemi, il collegamento agli altri nella pagina dei problemi', () => {
    const many = Array.from({ length: FACT_PROBLEMS + 2 }, (_, i) => ({
      id: `p${i}`,
      descrizione: `Problema inventato ${i + 1}`,
      codice: null,
      dal: null,
      stato: 'attivo',
      statoNome: 'Attivo',
    }));
    render(
      <MemoryRouter>
        <PatientFacts
          patient={patient}
          summary={summary({ esenzioni: [], problemiAttivi: many })}
        />
      </MemoryRouter>,
    );
    const pills = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(pills).toHaveLength(FACT_PROBLEMS + 1);
    expect(pills.at(-1)).toBe('altri 2 problemi');
    expect(screen.getByRole('link', { name: 'altri 2 problemi' }).getAttribute('href')).toBe(
      '/pazienti/p1/voci?tipo=problema',
    );
  });
});
