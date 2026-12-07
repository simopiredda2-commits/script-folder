import { Fragment } from 'react';

/** I collegamenti dell'anagrafica AIFA ai documenti del farmaco (D391); null dove mancano. */
export interface AifaDocumentLinks {
  rcp: string | null;
  fi: string | null;
}

/**
 * Scheda tecnica (RCP) e foglio illustrativo del farmaco nella Banca Dati Farmaci dell'AIFA (D391):
 * i collegamenti dell'anagrafica in vigore, che si aprono sul sito dell'AIFA in una finestra nuova,
 * accanto alla terapia e alle allergie del paziente (D383, punto 3). Il programma non scarica i
 * documenti e non confronta il loro testo con la cartella: li legge il medico. Senza «Referer»,
 * perché l'indirizzo della pagina dice di quale paziente si tratta.
 */
export function AifaDocuments({
  documents,
  drug,
}: {
  documents: AifaDocumentLinks | null | undefined;
  /** Il nome del farmaco, per chi usa un lettore di schermo: i collegamenti sono uno per riga. */
  drug: string;
}) {
  const links = [
    documents?.rcp ? { href: documents.rcp, label: 'scheda tecnica (RCP)' } : null,
    documents?.fi ? { href: documents.fi, label: 'foglio illustrativo' } : null,
  ].filter((l): l is { href: string; label: string } => l !== null);
  if (!links.length) return null;
  return (
    <p className="documenti-aifa tenue">
      Sul sito dell’AIFA:{' '}
      {links.map((l, i) => (
        <Fragment key={l.href}>
          {i > 0 && ' e '}
          <a
            href={l.href}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            aria-label={`${l.label} di ${drug}, si apre in una finestra nuova`}
          >
            {l.label}
          </a>
        </Fragment>
      ))}
      .
    </p>
  );
}
