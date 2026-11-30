import { serviceGroup } from '@mmg/domain';
import { describe, expect, it } from 'vitest';

/**
 * Visite ed esami prescritti (D152) con le voci del catalogo regionale del Piemonte: le descrizioni
 * sono copiate parola per parola dal catalogo allegato alla D.D. 990/A1400B/2024 (BUR Piemonte n. 1
 * del 2/1/2025), letto il 18/11/2026, con il codice e la pagina del PDF della Regione.
 */
const VISITS: [string, string, string][] = [
  ['897.08', 'D.D. 990/2024, p. 123', 'PRIMA VISITA NEFROLOGICA'],
  ['8901.80', 'D.D. 990/2024, p. 6', 'VISITA CARDIOLOGICA DI CONTROLLO CON ECG'],
  ['89.01.A', 'D.D. 990/2024, p. 14', 'VISITA DI MEDICINA NUCLEARE DI CONTROLLO'],
  [
    '89.7B.3',
    'D.D. 990/2024, p. 14',
    'PRIMA VISITA DI MEDICINA NUCLEARE INCLUSO: VALUTAZIONE PRETRATTAMENTO E STESURA DEL PIANO DI TRATTAMENTO',
  ],
  // Le sole due visite dei cataloghi regionali che non cominciano con «VISITA».
  [
    '8901.85',
    'D.D. 990/2024, p. 125',
    'RIVALUTAZIONE DEL PROGRAMMA TERAPEUTICO PRESSO CENTRO DEMENZE E DISTURBI COGNITIVI (CDCC/UVA) - VISITA NEUROLOGICA',
  ],
  [
    '9412.85',
    'D.D. 990/2024, p. 145',
    'RIVALUTAZIONE DEL PROGRAMMA TERAPEUTICO PRESSO CENTRO DEMENZE E DISTURBI COGNITIVI (CDCC/UVA) - VISITA PSCHIATRICA',
  ],
];

const OTHERS: [string, string, string][] = [
  ['88.73.5', 'D.D. 990/2024, p. 6', 'ECO(COLOR) DOPPLER DEI TRONCHI SOVRAORTICI'],
  [
    '90.26.5',
    'D.D. 990/2024, p. 45',
    'GLUCOSIO DOSAGGIO SERIALE DOPO CARICO (DA 2 A 4 DETERMINAZIONI), E DETERMINAZIONE DEL GLUCOSIO BASALE',
  ],
  // Interventi che comprendono visite: la parola sta nella nota «incluso».
  [
    '11.99.2',
    'D.D. 990/2024, p. 128',
    'CORREZIONE DEI VIZI DI REFRAZIONE CON LASER A ECCIMERI (PRK) O LASEK/LASIK. INCLUSO: DUE VISITE DI CONTROLLO 89.01.D',
  ],
  // Consulti, colloqui e valutazioni: le fonti non li chiamano visite.
  [
    '8907.3',
    'D.D. 990/2024, p. 37',
    'CONSULTO INTERDISCIPLINARE DEFINITO COMPLESSIVO - PDTA DIABETE',
  ],
  ['94.09', 'D.D. 990/2024, p. 145', 'COLLOQUIO PSICOLOGICO CLINICO'],
];

describe('visite ed esami prescritti, catalogo del Piemonte (D152)', () => {
  it.each(VISITS)('%s (%s) è una visita', (_code, _where, description) => {
    expect(serviceGroup(description)).toBe('visita');
  });

  it.each(OTHERS)('%s (%s) è tra esami e altre prestazioni', (_code, _where, description) => {
    expect(serviceGroup(description)).toBe('altro');
  });
});
