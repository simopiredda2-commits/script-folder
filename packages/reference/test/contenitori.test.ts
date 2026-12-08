import { describe, expect, it } from 'vitest';
import { packContainers } from '../src';

// Descrizioni dell'anagrafica AIFA delle confezioni del 3/12/2026, copiate senza cambiarle.
describe('contenitori della confezione dalla descrizione AIFA (D401)', () => {
  it('il primo contenitore: con il numero davanti, quel numero; al singolare, uno', () => {
    expect(
      packContainers(
        '1000 MG POLVERE PER CONCENTRATO PER SOLUZIONE PER INFUSIONE- 1 FLACONCINO IN VETRO',
      ),
    ).toBe(1);
    expect(packContainers('10 MG/ML SOLUZIONE PER INFUSIONE- 10 FLACONI IN LDPE DA 100 ML')).toBe(
      10,
    );
    expect(
      packContainers(
        '1 G/3,5 ML POLVERE E SOLVENTE PER SOLUZIONE INIETTABILE PER USO INTRAMUSCOLARE- FLACONE + FIALA SOLVENTE DA 3,5 ML',
      ),
    ).toBe(1);
    expect(
      packContainers(
        '400 MG POLVERE E SOLVENTE PER SOLUZIONE INIETTABILE O PER INFUSIONE O SOLUZIONE ORALE- 5 FLACONCINI IN VETRO + 5 FIALE DI SOLVENTE',
      ),
    ).toBe(5);
    expect(
      packContainers(
        '200 MG POLVERE E SOLVENTE PER SOLUZIONE INIETTABILE/INFUSIONE O SOLUZIONE ORALE-1 FLACONCINO POLVERE +  1 FIALA SOLVENTE 3 ML',
      ),
    ).toBe(1);
    expect(
      packContainers('2 MG/ML SOLUZIONE PER INFUSIONE- 50 SACCHE MONOUSO IN PO DA 300 ML'),
    ).toBe(50);
    expect(packContainers('20 MG/2 ML SOLUZIONE INIETTABILE- FLACONE DA 2 ML')).toBe(1);
    // Il numero dopo il nome del contenitore: quattro penne, non una siringa.
    expect(
      packContainers(
        '1,5 MG  SOLUZIONE INIETTABILE - USO SOTTOCUTANEO - SIRINGA DI VETRO IN PENNA PRERIEMPITA - 4 PENNE',
      ),
    ).toBe(4);
  });

  it('un plurale senza numero, o nessun contenitore: non noto', () => {
    expect(packContainers('1 G POLVERE PER SOLUZIONE INIETTABILE- FLACONCINI')).toBeNull();
    expect(packContainers('1 G POLVERE- FLACONCINI + 1 FIALA SOLVENTE')).toBeNull();
    expect(packContainers('5 MG COMPRESSE- 28 COMPRESSE IN BLISTER AL/PVC/PVDC')).toBeNull();
    expect(packContainers(null)).toBeNull();
  });
});
