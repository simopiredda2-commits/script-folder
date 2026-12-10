import type { LabPosition } from '@mmg/domain/clinical';
import { Icon } from './Icon';

/** Le parole del valore fuori dall'intervallo del referto (D369). */
export const LAB_POSITION_WORDS: Record<LabPosition, string> = {
  above: 'sopra l’intervallo del referto',
  below: 'sotto l’intervallo del referto',
};

const SHORT: Record<LabPosition, string> = { above: 'Sopra', below: 'Sotto' };

/**
 * Il segno del valore fuori dall'intervallo stampato sul referto (D369): il simbolo e la parola nel
 * colore degli avvisi (D69), così si legge anche senza i colori e sulla carta. Sullo schermo si
 * legge «Sopra» o «Sotto»; il lettore di schermo dice la frase intera.
 */
export function LabFlag({ position }: { position: LabPosition }) {
  return (
    <span className="esame-segno">
      <Icon name="avviso" size={16} />
      {SHORT[position]}
      <span className="visivamente-nascosto"> l’intervallo del referto</span>
    </span>
  );
}

/**
 * Il segno del valore fuori dal limite scelto dal medico (D445): simbolo e parola nel colore degli
 * avvisi, con il limite scritto per intero, perché il limite è del medico e non del referto.
 */
export function LimitFlag({ position, limit }: { position: LabPosition; limit: string }) {
  return (
    <span className="esame-segno esame-segno-limite">
      <Icon name="avviso" size={16} />
      {SHORT[position]} il limite scelto: {limit}
    </span>
  );
}
