import { describe, expect, it } from 'vitest';
import {
  influenzaListDeadline,
  influenzaSeasonBounds,
  influenzaSeasonOf,
  loadInfluenzaCatalog,
  mergeInfluenza,
  type InfluenzaRegionalFile,
  type InfluenzaSeasonFile,
} from '../src/influenza';

describe('categorie della vaccinazione antinfluenzale (D354)', () => {
  const c = loadInfluenzaCatalog(null);

  it('la stagione 2026-2027 ha le 29 categorie della Tabella 2 in quattro gruppi', () => {
    expect(c.stagioni.map((s) => s.stagione)).toEqual(['2026-2027']);
    const s = c.stagioni[0]!;
    expect(s.gruppi.map((g) => g.codice)).toEqual([
      'ALTO-RISCHIO',
      'SERVIZI-LAVORATORI',
      'ANIMALI',
      'ALTRE',
    ]);
    expect(s.categorie).toHaveLength(29);
    expect(new Set(s.categorie.map((x) => x.codice)).size).toBe(29);
    // Le patologie a)–l) sono una categoria ciascuna, sotto la stessa voce della tabella.
    const diseases = s.categorie.filter((x) => x.lettera);
    expect(diseases.map((x) => x.lettera).join('')).toBe('abcdefghijkl');
    expect(new Set(diseases.map((x) => x.voce)).size).toBe(1);
    expect(s.atti).toEqual([expect.stringMatching(/prot\. 0005134 del 23\/06\/2026/)]);
    expect(c.elenco).toBeNull();
  });

  it('la stagione di una data, i suoi mesi e la scadenza dell’elenco', () => {
    expect(influenzaSeasonOf('2026-10-13')).toBe('2026-2027');
    expect(influenzaSeasonOf('2027-02-10')).toBe('2026-2027');
    expect(influenzaSeasonOf('2026-07-31')).toBe('2025-2026');
    expect(influenzaSeasonBounds('2026-2027')).toEqual({ from: '2026-08-01', to: '2027-07-31' });
    expect(influenzaListDeadline('2026-2027', null)).toBeNull();
  });

  it('la regione aggiunge categorie solo a stagioni e gruppi che ci sono', () => {
    const season: InfluenzaSeasonFile = {
      versione: '2026-12-04.1',
      stagione: '2026-2027',
      atto: 'Circolare di prova',
      url: 'https://example.org/circolare',
      sha256: '0'.repeat(64),
      trascritto_da: 'prova',
      trascritto_il: '2026-12-04',
      controllato_da: null,
      nota: 'prova',
      gruppi: [{ codice: 'G', nome: 'Gruppo' }],
      categorie: [{ codice: 'A', gruppo: 'G', descrizione: 'Categoria nazionale' }],
    };
    const regional = (stagione: string, gruppo: string): InfluenzaRegionalFile => ({
      versione: '2026-12-04.1',
      atto: 'Accordo di prova',
      in_vigore_dal: '2025-01-01',
      trascritto_da: 'prova',
      trascritto_il: '2026-12-04',
      controllato_da: null,
      nota: 'prova',
      elenco: {
        contenuto: 'Elenco di prova',
        categoria_fino_a_anni: null,
        entro_il: { giorno: 31, mese: 1 },
        canale: 'Portale di prova',
        compenso: 'Compenso di prova',
        fonte: 'Accordo di prova',
      },
      stagioni: [
        {
          stagione,
          atto: 'Nota di prova',
          inizio: null,
          registrazione: 'Registrazione di prova',
          categorie: [{ codice: 'B', gruppo, descrizione: 'Categoria della regione', fonte: 'x' }],
        },
      ],
    });
    const merged = mergeInfluenza([season], regional('2026-2027', 'G'));
    expect(merged.stagioni[0]!.categorie.map((x) => x.codice)).toEqual(['A', 'B']);
    expect(influenzaListDeadline('2026-2027', merged.elenco)).toBe('2027-01-31');
    expect(() => mergeInfluenza([season], regional('2027-2028', 'G'))).toThrow(/che non c'è/);
    expect(() => mergeInfluenza([season], regional('2026-2027', 'X'))).toThrow(/gruppo/);
    expect(() => mergeInfluenza([season, season], null)).toThrow(/ripetuta/);
  });
});
