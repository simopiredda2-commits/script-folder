import { cleanup, render, screen, within } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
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
/** Tutte le schede del programma, nell'ordine in cui le dà il servizio. */
const CARDS = readdirSync(join(DIR, 'schede-linee-guida'))
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => card(f.replace(/\.json$/u, '')));
const LDL = card('ldl-nota13');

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
    expect(keys({ esame: ' ', unita: 'mg/dl' })).toEqual([]);
    expect(keys({ esame: 'Pressione sistolica', unita: 'mmHg' })).toEqual([]);
  });

  it('emoglobina, lipidi e ALT: le schede delle fonti, con le stesse unità (D478)', () => {
    const keys = (e: { esame: string; unita?: string; codiceLoinc?: string }) =>
      cardsForExam(CARDS, e).map((c) => c.chiave);
    const hb = [
      'emoglobina-oms-2024-donne',
      'emoglobina-oms-2024-gravidanza-1-3',
      'emoglobina-oms-2024-gravidanza-2',
      'emoglobina-oms-2024-uomini',
    ];
    expect(keys({ esame: 'Emoglobina', unita: 'g/dl' })).toEqual(hb);
    expect(keys({ esame: 'Hb', unita: 'g/dL' })).toEqual(hb);
    expect(keys({ esame: 'Esame qualsiasi', unita: 'g/dL', codiceLoinc: '718-7' })).toEqual(hb);
    // In g/L, nel sangue capillare, gli indici dei globuli rossi e la glicata: nessuna scheda.
    expect(keys({ esame: 'Emoglobina', unita: 'g/L' })).toEqual([]);
    expect(keys({ esame: 'Emoglobina', unita: 'g/dL', codiceLoinc: '30352-9' })).toEqual([]);
    expect(keys({ esame: 'Emoglobina capillare', unita: 'g/dL' })).toEqual([]);
    expect(keys({ esame: 'Conc. emoglobinica corpuscolare media (MCHC)', unita: 'g/dL' })).toEqual(
      [],
    );
    expect(keys({ esame: 'Emoglobina glicata (HbA1c)', unita: 'g/dL' })).toEqual([]);
    expect(keys({ esame: 'Colesterolo totale', unita: 'mg/dl' })).toEqual([
      'colesterolo-totale-iss',
    ]);
    // «colesterolo» contiene «ester»: gli esteri si escludono solo a inizio parola.
    expect(keys({ esame: 'Colesterolo esterificato', unita: 'mg/dl' })).toEqual([]);
    expect(keys({ esame: 'Colesterolo HDL', unita: 'mg/dl' })).toEqual(['hdl-iss', 'hdl-nota13']);
    expect(keys({ esame: 'Colesterolo non HDL', unita: 'mg/dl' })).toEqual([]);
    expect(keys({ esame: 'Trigliceridi', unita: 'mg/dl' })).toEqual([
      'trigliceridi-iss',
      'trigliceridi-nota13',
    ]);
    expect(keys({ esame: 'ALT (GPT)', unita: 'U/l' })).toEqual(['alt-easl-2024']);
    expect(keys({ esame: 'Alanina aminotransferasi (ALT)', unita: 'U/L' })).toEqual([
      'alt-easl-2024',
    ]);
    expect(keys({ esame: 'AST (GOT)', unita: 'U/L' })).toEqual([]);
    expect(keys({ esame: 'Creatinina', unita: 'mg/dl' })).toEqual([]);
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
      versione: LDL.versione,
      fascia: 'alto',
    } as LabLimit;
    render(<ExamExpectedRange id="r1" row={row} cards={CARDS} limits={[limit]} female />);
    const box = document.getElementById('r1')!;
    expect(within(box).getByText('max. 115 mg/dL')).toBeTruthy();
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
    expect(screen.queryByText(/dipende dal metodo e dal laboratorio/)).toBeNull();
  });

  it('con le schede, l’intervallo del referto resta quello di riferimento (D478)', () => {
    render(
      <ExamExpectedRange
        id="r4"
        row={{
          esame: 'Emoglobina',
          unita: 'g/dl',
          minimo: '12,0',
          massimo: '16,0',
          intervallo: '',
        }}
        cards={CARDS}
        female
      />,
    );
    const box = document.getElementById('r4')!;
    expect(within(box).getByText('12,0–16,0 g/dl')).toBeTruthy();
    expect(
      within(box).getByText(
        'L’intervallo di riferimento dipende dal metodo e dal laboratorio: vale quello del referto. Le schede riportano le soglie delle linee guida, che non lo sostituiscono.',
      ),
    ).toBeTruthy();
    // Tutte le schede, anche per una paziente: il programma non sceglie per sesso né per
    // gravidanza o trimestre (D368, D480).
    for (const name of [
      'Anemia nelle donne dai 15 ai 65 anni, non in gravidanza',
      'Anemia in gravidanza, primo e terzo trimestre',
      'Anemia in gravidanza, secondo trimestre',
      'Anemia negli uomini dai 15 ai 65 anni',
    ])
      expect(within(box).getByRole('heading', { level: 4, name })).toBeTruthy();
    expect(box.querySelector('.fascia-scelta')).toBeNull();
  });

  it('niente finché l’esame non ha un nome; finché le schede non arrivano, solo il referto', () => {
    const { container, rerender } = render(
      <ExamExpectedRange id="r3" row={{ ...row, esame: '' }} cards={CARDS} />,
    );
    expect(container.innerHTML).toBe('');
    rerender(<ExamExpectedRange id="r3" row={row} cards={null} />);
    expect(screen.getByText('max. 115 mg/dL')).toBeTruthy();
    expect(screen.queryByText(/non c’è una scheda/)).toBeNull();
    expect(screen.queryByRole('heading', { name: /LDL/ })).toBeNull();
  });
});
