import { compareVersions, PROGRAM_VERSION, VERSION_PATTERN } from './release';

/**
 * Le «Novità» di un rilascio (D406): che cosa cambia per chi lavora, in parole semplici, dal
 * registro dei rilasci (`docs/rilasci.md`). Il registro tiene le aree toccate e l'impronta dei
 * moduli del Gateway; qui stanno le frasi che il programma mostra al primo accesso dopo
 * l'aggiornamento e nella pagina «Novità». Niente codici delle decisioni né percorsi del
 * programma (D323): una prova lo controlla.
 */
export interface ReleaseNotes {
  /** La versione, come nel registro dei rilasci. */
  version: string;
  /** Il giorno del rilascio nel registro, AAAA-MM-GG. */
  date: string;
  /** Che cosa cambia per chi lavora: frasi brevi, una per cambiamento. */
  items: readonly string[];
}

/**
 * Dal più vecchio al più nuovo. Le versioni fino alla 0.27.0 non hanno «Novità»: il programma non
 * era ancora in uso, e le loro aree toccate restano nel registro dei rilasci.
 */
export const RELEASE_NOTES: readonly ReleaseNotes[] = [
  {
    version: '0.28.0',
    date: '2026-12-08',
    items: [
      'Esami: il valore fuori dall’intervallo di riferimento del referto è segnato con un simbolo e una parola.',
      'Referti in PDF e scansionati: il programma legge i valori dal file e li propone; entrano in cartella solo dopo la conferma del medico. La segreteria può preparare la lettura.',
      'Ricetta: le visite e gli esami già prescritti si prescrivono di nuovo spuntando quelli che servono.',
      'Ricetta: dal farmaco si aprono la scheda tecnica e il foglio illustrativo dell’AIFA.',
      'Ricetta: controlli formali sul numero di confezioni previsto dalla legge e sui medicinali che non si vendono al pubblico, con i dati dei farmaci delle fonti aperte dell’AIFA.',
      'Allegati sulla singola voce (farmaci, visite ed esami); note e promemoria della terapia per quando stanno per finire le confezioni.',
      'Un documento finito nella cartella del paziente sbagliato si porta in quella giusta con «Sposta in un’altra cartella»; nella cartella sbagliata resta solo la traccia.',
      'Scale e punteggi come moduli che compila il medico, con la tabella del BMI della fonte.',
      'Promemoria del medico: tutti in un elenco, con lo spostamento della data.',
      'Ricerca dei pazienti con i criteri scritti dal medico; le ricerche si salvano, e i pazienti trovati si stampano o si scaricano in CSV.',
      'Importazione: le cartelle stampate da un altro programma (HTML, testo, Word, ODT, PDF anche scansionato, ZIP) si leggono e si smistano nelle sezioni della cartella; il farmaco scritto senza codice AIC è proposto dalla lista dell’AIFA e lo conferma il medico.',
      'Esportazione: la cartella si stampa anche in HTML, testo, Word e PDF; l’esportazione completa si fa con o senza i file degli allegati, e si reimporta anche in più parti.',
      'Aggiornamenti: una pagina aperta durante un aggiornamento avvisa che c’è una versione nuova e si aggiorna da sola quando non c’è lavoro in corso; al primo accesso dopo un aggiornamento queste «Novità» compaiono in «Oggi» e restano nella pagina «Novità»; manutenzioni e cambiamenti in arrivo sono annunciati nel programma.',
    ],
  },
];

/**
 * Le «Novità» da leggere, dalla più nuova: quelle delle versioni dopo l'ultima letta (`seen`),
 * fino alla versione del programma. Chi non ne ha mai lette vede quelle dei rilasci dal giorno in
 * cui è stato creato il suo utente (`createdDay`, AAAA-MM-GG): un utente nuovo non riceve la
 * storia di prima.
 */
export function unreadReleaseNotes(
  seen: string | null,
  createdDay: string,
  notes: readonly ReleaseNotes[] = RELEASE_NOTES,
  current: string = PROGRAM_VERSION,
): ReleaseNotes[] {
  const known = seen !== null && VERSION_PATTERN.test(seen) ? seen : null;
  return notes
    .filter((n) => compareVersions(n.version, current) <= 0)
    .filter((n) => (known !== null ? compareVersions(n.version, known) > 0 : n.date >= createdDay))
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** Tutte le «Novità» fino alla versione del programma, dalla più nuova. */
export function releaseNotesUpTo(
  current: string = PROGRAM_VERSION,
  notes: readonly ReleaseNotes[] = RELEASE_NOTES,
): ReleaseNotes[] {
  return notes
    .filter((n) => compareVersions(n.version, current) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}
