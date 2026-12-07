import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TechnicalSheetLink } from '../src/components/TechnicalSheet';

/**
 * La scheda tecnica alla ricetta (D383, D391): il collegamento ufficiale dell'AIFA, in una nuova
 * finestra e senza dire da quale pagina del programma si arriva. Senza collegamento, niente.
 */
afterEach(cleanup);

const RCP =
  'https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/898/farmaci/38092/stampati?ts=RCP';

describe('scheda tecnica (D391)', () => {
  it('il collegamento ha il nome del farmaco e non porta l’indirizzo della pagina', () => {
    render(<TechnicalSheetLink link={RCP} name="AMLODIPINA DOC GENERICI 5 MG" />);
    const a = screen.getByRole('link', { name: /AMLODIPINA DOC GENERICI 5 MG/ });
    expect(a.textContent).toBe(
      'sul sito dell’AIFA di AMLODIPINA DOC GENERICI 5 MG, in una nuova finestra',
    );
    expect(a.getAttribute('href')).toBe(RCP);
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')?.split(' ')).toEqual(
      expect.arrayContaining(['noopener', 'noreferrer']),
    );
    expect(a.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(a.closest('p')?.textContent).toMatch(/^Scheda tecnica \(RCP\): sul sito dell’AIFA/);
  });

  it('senza collegamento non mostra nulla', () => {
    const { container } = render(<TechnicalSheetLink link={null} name="PROVAFARM" />);
    expect(container.innerHTML).toBe('');
  });
});
