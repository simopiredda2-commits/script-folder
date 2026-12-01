import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { renderPromemoria, renderSoloNre } from '../../../src/reminders/pdf';
import { RELEASE_TEXT, type PromemoriaDataV1 } from '../../../src/reminders/promemoria';

/**
 * Un promemoria della versione 1, con dati inventati, fissato prima del 20/11/2026, quando gli studi
 * erano tutti in Piemonte: è storia, e si ristampa com'era.
 */
const v1: PromemoriaDataV1 = {
  versione: 1,
  tipo: 'pharma_ssn',
  intestazione: 'SERVIZIO SANITARIO NAZIONALE – REGIONE PIEMONTE',
  nre: 'SIMR000000000007',
  codiceAutenticazione: 'SIMAUT000000000000000000000007',
  assistito: {
    codiceFiscale: 'RSSMRA80A01X000Y',
    cognomeNome: 'ROSSI MARIA',
    indirizzo: 'Via di prova 1, 10100 Torino (TO)',
    oscurato: false,
    siglaProvincia: 'TO',
    codiceAsl: '301',
  },
  esenzione: 'NON ESENTE',
  disposizioniRegionali: null,
  tipoRicetta: null,
  tipoAccesso: null,
  righe: [
    {
      descrizione: 'Farmaco di prova',
      quantita: 2,
      notaAifa: '13',
      tipologia: 'S',
      priorita: null,
    },
  ],
  numeroConfezioniPrestazioni: 2,
  diagnosi: { codice: null, descrizione: 'Quesito' },
  esteri: { tessera: '123', istituzione: 'ENTE' },
  data: '2026-11-19',
  medico: {
    codiceFiscale: 'MRCLNE70A41X000Z',
    codiceRegionale: 'MMG-1',
    nominativo: 'Dott.ssa Prova',
  },
  dicitura: RELEASE_TEXT,
};

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('promemoria della versione 1 fissato in Piemonte (D217)', () => {
  it('si ristampa uguale, byte per byte', async () => {
    // Impronte dei PDF prodotti dal programma prima delle specifiche del 2024.
    expect(sha256(await renderPromemoria(v1))).toBe(
      'a0361085a8717d3894bdeb175bedc77c892ec19e94d9e9a9a20689359e173ee8',
    );
    expect(sha256(await renderSoloNre(v1))).toBe(
      '02bb9a95f7b2dfc30f65513df1659a2556cde2ea0d6ab3d6550d5cd7fe982fac',
    );
  });
});
