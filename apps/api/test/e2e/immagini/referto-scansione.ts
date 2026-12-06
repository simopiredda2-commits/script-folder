/**
 * Il referto inventato della «scansione» (D370): le righe e l'intestazione stampate nell'immagine
 * `referto-scansione.png`, che `genera.ts` disegna. Dati inventati, data fissa nel passato.
 */
export const SCAN_DAY = '2026-11-30';

export const SCAN_ROWS = [
  ['Emoglobina', '13,9', 'g/dl', '12,0', '16,0'],
  ['Glucosio', '92', 'mg/dl', '70', '99'],
  ['Colesterolo totale', '212', 'mg/dl', '0', '200'],
] as const;

export const SCAN_TITLES = ['Esame', 'Risultato', 'Unità', 'Valori di riferimento'];

export const SCAN_HEADER = [
  'Laboratorio di prova Beta srl',
  'Paziente: Inventata Prova',
  'Codice fiscale: NVNPRV60A41Z999X',
  `Data referto: ${SCAN_DAY.split('-').reverse().join('/')}`,
];
