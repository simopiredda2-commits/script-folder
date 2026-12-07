import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AifaDocuments } from '../src/components/AifaDocuments';

const BDF = 'https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/898/farmaci/38092';
const RCP = `${BDF}/stampati?ts=RCP`;
const FI = `${BDF}/stampati?ts=FI`;

describe('scheda tecnica e foglio illustrativo sul sito dell’AIFA (D391)', () => {
  afterEach(cleanup);

  it('due collegamenti in una frase, che si aprono in una finestra nuova senza «Referer»', () => {
    const { container } = render(
      <AifaDocuments documents={{ rcp: RCP, fi: FI }} drug="AMLODIPINA DOC GENERICI 5 MG" />,
    );
    expect(container.querySelector('p')?.textContent).toBe(
      'Sul sito dell’AIFA: scheda tecnica (RCP) e foglio illustrativo.',
    );
    const rcp = screen.getByRole('link', {
      name: 'scheda tecnica (RCP) di AMLODIPINA DOC GENERICI 5 MG, si apre in una finestra nuova',
    });
    const fi = screen.getByRole('link', { name: /^foglio illustrativo di AMLODIPINA/ });
    expect([rcp.getAttribute('href'), fi.getAttribute('href')]).toEqual([RCP, FI]);
    for (const a of [rcp, fi]) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(a.getAttribute('referrerpolicy')).toBe('no-referrer');
    }
  });

  it('solo i documenti che l’anagrafica collega; niente, se non ne collega', () => {
    const { container, rerender } = render(
      <AifaDocuments documents={{ rcp: RCP, fi: null }} drug="X" />,
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(container.textContent).toMatch(/^Sul sito dell’AIFA: scheda tecnica \(RCP\)/);
    rerender(<AifaDocuments documents={{ rcp: null, fi: null }} drug="X" />);
    expect(container.innerHTML).toBe('');
    rerender(<AifaDocuments documents={null} drug="X" />);
    expect(container.innerHTML).toBe('');
  });
});
