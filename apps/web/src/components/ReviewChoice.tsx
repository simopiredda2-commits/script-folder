import type { ReactNode } from 'react';
import { dateTime } from '../lib/format';
import { Icon } from './Icon';

/**
 * La scelta sul documento (D472): resta da analizzare dal medico, oppure si chiude con i dati in
 * cartella. La fa chi allega, la segreteria o il medico; il programma non sceglie e non
 * preseleziona. Il segno «da analizzare» lo toglie solo un medico, con una scelta.
 */
export type ReviewChoice = 'medico' | 'cartella';
export type ReviewOutcome = 'cartella' | 'analizzato';

/** La scelta com'è sul documento: chi, quando, e il medico che ha tolto il segno. */
export interface ReviewState {
  strada: ReviewChoice;
  il: string;
  da: string | null;
  chiuso: { esito: ReviewOutcome; il: string; da: string | null } | null;
}

const who = (da: string | null, il: string) => (da ? `${da}, ${dateTime(il)}` : dateTime(il));

/** Come si legge la scelta sulla riga del documento. */
export function reviewText(s: ReviewState): string {
  if (s.strada === 'cartella') return `Chiuso con i dati in cartella (${who(s.da, s.il)})`;
  if (!s.chiuso) return `Da analizzare dal medico (${who(s.da, s.il)})`;
  return s.chiuso.esito === 'analizzato'
    ? `Analizzato dal medico (${who(s.chiuso.da, s.chiuso.il)})`
    : `Analizzato dal medico: dati in cartella (${who(s.chiuso.da, s.chiuso.il)})`;
}

/** Il segno ancora aperto: da analizzare dal medico, nessun medico l'ha tolto. */
export const toAnalyze = (s: ReviewState | null | undefined) =>
  !!s && s.strada === 'medico' && !s.chiuso;

/**
 * I due pulsanti della scelta, nessuno preselezionato, con quello che vuol dire ciascuno. Accanto,
 * le frasi del refertante (D473), se chi lo usa le passa.
 */
export function ReviewChoiceButtons({
  busy,
  onChoose,
  submit = false,
  children,
}: {
  busy: boolean;
  onChoose: (choice: ReviewChoice) => void;
  /** Dentro un modulo che si invia: i pulsanti inviano, con la scelta. */
  submit?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="scelta-documento" role="group" aria-label="Che cosa resta da fare">
      {children}
      <p className="tenue">
        Scegli tu: il programma non sceglie. «Da analizzare dal medico» lascia il segno finché un
        medico non sceglie «Dati in cartella» o «Analizzato». «Chiudi con i dati in cartella» vuol
        dire che i dati del documento sono già in cartella.
      </p>
      <div className="azioni">
        <button
          type={submit ? 'submit' : 'button'}
          className="pulsante"
          disabled={busy}
          onClick={() => onChoose('medico')}
        >
          <Icon name="avviso" /> <span>Da analizzare dal medico</span>
        </button>
        <button
          type={submit ? 'submit' : 'button'}
          className="pulsante"
          disabled={busy}
          onClick={() => onChoose('cartella')}
        >
          <Icon name="fatto" /> <span>Chiudi con i dati in cartella</span>
        </button>
      </div>
    </div>
  );
}

/** I due pulsanti del medico che toglie il segno (D472). */
export function AnalysisButtons({
  name,
  busy,
  onClose,
}: {
  name: string;
  busy: boolean;
  onClose: (outcome: ReviewOutcome) => void;
}) {
  return (
    <span className="azioni-in-riga">
      <button
        type="button"
        className="pulsante pulsante-piatto pulsante-piccolo"
        disabled={busy}
        aria-label={`«${name}»: dati in cartella`}
        onClick={() => onClose('cartella')}
      >
        <Icon name="fatto" /> <span>Dati in cartella</span>
      </button>
      <button
        type="button"
        className="pulsante pulsante-piatto pulsante-piccolo"
        disabled={busy}
        aria-label={`«${name}»: analizzato`}
        onClick={() => onClose('analizzato')}
      >
        <Icon name="fatto" /> <span>Analizzato</span>
      </button>
    </span>
  );
}
