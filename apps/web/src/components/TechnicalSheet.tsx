/**
 * La scheda tecnica (RCP) della confezione sul sito dell'AIFA (D383, D391): il collegamento
 * ufficiale dell'anagrafica delle confezioni, che porta sempre alla versione in vigore. Si apre in
 * una nuova finestra senza dire all'AIFA da quale pagina si arriva: l'indirizzo della pagina ha
 * l'identificativo del paziente. Il programma non confronta la scheda con le terapie e le
 * allergie del paziente, che sono nella fascia della cartella: le legge il medico.
 */
export function TechnicalSheetLink({ link, name }: { link?: string | null; name: string }) {
  if (!link) return null;
  return (
    <p className="tenue scheda-tecnica">
      Scheda tecnica (RCP):{' '}
      <a href={link} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        sul sito dell’AIFA
        <span className="visivamente-nascosto"> di {name}, in una nuova finestra</span>
      </a>
      .
    </p>
  );
}
