import { cleanup, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cardsForExam, ExamExpectedRange } from '../src/components/ExpectedRange';
import type { GuidelineCard, LabLimit } from '../src/lib/guidelines';

/**
 * L'intervallo previsto sotto i campi di un esame (D470): quello del referto e le schede delle
 * linee guida del programma che vanno con l'esame, uguali per ogni paziente, senza il valore scritto.
 */

afterEach(cleanup);

const DIR = join(import.meta.dirname, '..', '..', '..', 'packages', 'reference', 'data');
const card = (file: string) =>
  JSON.parse(
    readFileSync(join(DIR, 'schede-linee-guida', `${file}.json`), 'utf8'),
  ) as GuidelineCard;
const CARDS = [
  card('ldl-nota13'),
  card('glicemia-digiuno-iss'),
  card('hba1c-diagnosi-oms-2011'),
  card('hba1c-obiettivi-sid-amd'),
  card('pressione-esh-2023'),
];

describe('cardsForExam', () => {
  it('le schede con lo stesso nome o codice e la stessa unità, mai quella della pressione', () => {
    const keys = (e: { esame: string; unita?: string; codiceLoinc?: string }) =>
      cardsForExam(CARDS, e).map((c) => c.chiave);
    expect(keys({ esame: 'Colesterolo LDL (calcolato)', unita: 'mg/dl' })).toEqual(['ldl-nota13']);
    expect(keys({ esame: 'Glucosio', unita: 'mg/dl' })).toEqual(['glicemia-digiuno-iss']);
    expect(keys({ esame: 'Emoglobina glicata', unita: 'mmol/mol' })).toEqual([
      'hba1c-diagnosi-oms-2011',
      'hba1c-obiettivi-sid-amd',
    ]);
    // Un'altra unità, un nome escluso, nessun nome: nessuna scheda.
    expect(keys({ esame: 'Colesterolo LDL', unita: 'mmol/L' })).toEqual([]);
    expect(keys({ esame: 'Glucosio dopo carico', unita: 'mg/dl' })).toEqual([]);
    expect(keys({ esame: 'Colesterolo HDL', unita: 'mg/dl' })).toEqual([]);
    expect(keys({ esame: ' ', unita: 'mg/dl' })).toEqual([]);
    expect(keys({ esame: 'Pressione sistolica', unita: 'mmHg' })).toEqual([]);
  });
});

describe('ExamExpectedRange', () => {
  const row = {
    esame: 'Colesterolo LDL',
    valore: '123',
    unita: 'mg/dL',
    minimo: '',
    massimo: '115',
    intervallo: '',
  };

  it('l’intervallo del referto e la scheda, con il limite scelto dal medico e senza il valore', () => {
    const limit = {
      scheda: 'ldl-nota13',
      versione: CARDS[0]!.versione,
      fascia: 'alto',
    } as LabLimit;
    render(<ExamExpectedRange id="r1" row={row} cards={CARDS} limits={[limit]} female />);
    const box = document.getElementById('r1')!;
    expect(within(box).getByText('massimo 115 mg/dL')).toBeTruthy();
    expect(
      within(box).getByRole('heading', {
        level: 4,
        name: 'Obiettivi dell’LDL per classe di rischio',
      }),
    ).toBeTruthy();
    expect(box.querySelector('.fascia-scelta')?.textContent).toContain('< 100');
    expect(within(box).getByText('Limite scelto per questa paziente')).toBeTruthy();
    expect(box.textContent).not.toContain('123');
  });

  it('il limite di un’altra versione della scheda non si colora', () => {
    const limit = { scheda: 'ldl-nota13', versione: 'vecchia', fascia: 'alto' } as LabLimit;
    render(<ExamExpectedRange id="r1" row={row} cards={CARDS} limits={[limit]} />);
    expect(document.querySelector('.fascia-scelta')).toBeNull();
  });

  it('senza scheda vale l’intervallo del referto; senza intervallo si dice dove scriverlo', () => {
    render(
      <ExamExpectedRange
        id="r2"
        row={{ esame: 'Creatinina', unita: 'mg/dl', minimo: '', massimo: '', intervallo: '' }}
        cards={CARDS}
      />,
    );
    expect(screen.getByText(/non ancora scritto/)).toBeTruthy();
    expect(screen.getByText(/non c’è una scheda di una linea guida/)).toBeTruthy();
  });

  it('niente finché l’esame non ha un nome; finché le schede non arrivano, solo il referto', () => {
    const { container, rerender } = render(
      <ExamExpectedRange id="r3" row={{ ...row, esame: '' }} cards={CARDS} />,
    );
    expect(container.innerHTML).toBe('');
    rerender(<ExamExpectedRange id="r3" row={row} cards={null} />);
    expect(screen.getByText('massimo 115 mg/dL')).toBeTruthy();
    expect(screen.queryByText(/non c’è una scheda/)).toBeNull();
    expect(screen.queryByRole('heading', { name: /LDL/ })).toBeNull();
  });
});
