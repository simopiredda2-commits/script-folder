/**
 * Colori dei farmaci nella cartella (D152). Lo sfondo della riga dice come si prende il farmaco
 * (cronica, ciclo con data di fine, al bisogno); l'etichetta viola dice la tipologia sulla
 * ricetta (S suggerita dallo specialista, H da ricovero). Le due cose stanno insieme senza
 * regole di precedenza: una terapia cronica suggerita dallo specialista ha lo sfondo azzurro e
 * l'etichetta S. Il colore accompagna sempre la parola, mai la sostituisce.
 */

export type TherapyKind = 'chronic' | 'as_needed' | 'cycle';
export type TherapyOrigin = 'S' | 'H';

const KIND_CLASS: Record<TherapyKind, string> = {
  chronic: 'cronica',
  cycle: 'ciclo',
  as_needed: 'al-bisogno',
};

/** La classe della riga: colore del tipo se la terapia è in corso, altrimenti nessun colore. */
export function drugRowClass(t: { tipo: TherapyKind; stato: string } | null): string {
  if (!t || t.stato !== 'active') return 'farmaco farmaco-non-in-corso';
  return `farmaco farmaco-${KIND_CLASS[t.tipo]}`;
}

/**
 * La classe di una riga della ricetta che si scrive (D429): il colore del tipo di terapia scelto
 * sulla riga (D283), cioè quello che la terapia sarà alla firma; senza terapia nessun colore.
 */
export function lineRowClass(kind: TherapyKind | null): string | null {
  return kind ? `farmaco farmaco-${KIND_CLASS[kind]}` : null;
}

export const ORIGIN_LABEL: Record<TherapyOrigin, string> = {
  S: 'S · suggerita dallo specialista',
  H: 'H · da ricovero',
};

/** La tipologia dalla scheda della terapia: S e H non stanno mai insieme. */
export const originOf = (t: { suggestedS: boolean; hospitalH: boolean }): TherapyOrigin | null =>
  t.suggestedS ? 'S' : t.hospitalH ? 'H' : null;

export function OriginTag({ origin }: { origin: TherapyOrigin | null }) {
  if (!origin) return null;
  return <span className="etichetta etichetta-tipologia">{ORIGIN_LABEL[origin]}</span>;
}

/** S e H in breve sulla riga chiusa: la legenda e i dettagli le dicono per intero. */
const ORIGIN_SHORT: Record<TherapyOrigin, { text: string; label: string }> = {
  S: { text: 'S', label: 'Suggerita dallo specialista' },
  H: { text: 'H', label: 'Da ricovero' },
};

/** L'etichetta S o H in breve, con la parola per intero per i lettori di schermo. */
export function OriginShortTag({ origin }: { origin: TherapyOrigin | null }) {
  if (!origin) return null;
  const o = ORIGIN_SHORT[origin];
  return (
    <span className="etichetta etichetta-tipologia" title={o.label}>
      <span aria-hidden="true">{o.text}</span>
      <span className="visivamente-nascosto">{o.label}</span>
    </span>
  );
}

/**
 * Legenda dei colori: la stessa per ogni paziente e sempre nello stesso punto, in testa
 * all'elenco dei farmaci: a destra del titolo «Terapia in corso» nella cartella e del titolo
 * della pagina dei farmaci prescritti. Piccola, su due colonne (D246, richiesta di Simone:
 * «rimpicciolisci la legenda, puoi anche incolonnarla su due colonne sulla destra»). Nella
 * ricetta sta su una riga che va a capo, sotto il titolo dei farmaci prescritti (`inline`): lì
 * l'elenco è per data e il tipo di terapia lo dicono solo i colori (D355).
 */
export function ColourLegend({ inline = false }: { inline?: boolean }) {
  return (
    <div className={inline ? 'legenda-colori legenda-colori-in-riga' : 'legenda-colori'}>
      <p className="visivamente-nascosto" id="legenda-colori-farmaci">
        Legenda dei colori
      </p>
      <ul aria-labelledby="legenda-colori-farmaci">
        <li>
          <span className="campione farmaco-cronica" aria-hidden="true" /> Cronica
        </li>
        <li>
          <span className="campione farmaco-ciclo" aria-hidden="true" /> Ciclo con data di fine
        </li>
        <li>
          <span className="campione farmaco-al-bisogno" aria-hidden="true" /> Al bisogno
        </li>
        <li>
          <span className="etichetta etichetta-tipologia" aria-hidden="true">
            S
          </span>{' '}
          Suggerita dallo specialista
        </li>
        <li>
          <span className="etichetta etichetta-tipologia" aria-hidden="true">
            H
          </span>{' '}
          Da ricovero
        </li>
        <li>
          <span className="campione farmaco-non-in-corso" aria-hidden="true" /> Non in corso
        </li>
      </ul>
    </div>
  );
}
