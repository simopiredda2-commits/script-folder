/**
 * Sezioni di Strumenti e chi le vede (tappa 14). Un posto solo, per la pagina e per il menu: chi
 * non ha nessuna sezione non vede nemmeno la voce del menu. Chi può modificare lo decide il
 * servizio, non la sezione.
 */
export type ToolsRole = 'owner_doctor' | 'substitute_doctor' | 'secretary' | 'administrator';

const DOCTORS: ToolsRole[] = ['owner_doctor', 'substitute_doctor'];
const ALL: ToolsRole[] = ['owner_doctor', 'substitute_doctor', 'administrator'];

export const TOOLS_SECTIONS: readonly { key: string; label: string; roles: ToolsRole[] }[] = [
  { key: 'studio', label: 'Dati dello studio', roles: ALL },
  { key: 'utenti', label: 'Utenti e ruoli', roles: ['administrator'] },
  // Chi l'amministratore crea con i dati dei pazienti lo conferma un titolare (D179).
  { key: 'conferme', label: 'Utenti da confermare', roles: ['owner_doctor'] },
  { key: 'stampa', label: 'Postazioni e stampa', roles: ALL },
  // Il programma per lo scanner dei PC si abbina allo studio con un codice (D433).
  { key: 'scanner', label: 'Scanner dei PC', roles: ['administrator'] },
  // La segreteria legge gli elenchi (contatti, pacchetti, posologie) per preparare (D175).
  { key: 'elenchi', label: 'Elenchi dello studio', roles: [...ALL, 'secretary'] },
  { key: 'modelli', label: 'Modelli dei certificati', roles: ALL },
  // Le scale che lo studio ha il diritto di usare (D468): le aggiunge un titolare.
  { key: 'scale', label: 'Scale dello studio', roles: ALL },
  // Le parole che lo studio cerca nei referti (D473, D476): le scrive un titolare.
  { key: 'frasi', label: 'Frasi del refertante', roles: ALL },
  // I testi che il paziente firma: li legge anche la segreteria, che li stampa (D317).
  { key: 'informative', label: 'Informative per i pazienti', roles: [...ALL, 'secretary'] },
  { key: 'impaginazione', label: 'Impaginazione', roles: DOCTORS },
  { key: 'fascicolo', label: 'Fascicolo sanitario', roles: ALL },
  { key: 'banche-dati', label: 'Banche dati', roles: ALL },
  { key: 'aft', label: 'AFT', roles: ['owner_doctor'] },
  { key: 'importazione', label: 'Importazione', roles: ['owner_doctor'] },
  {
    key: 'registro',
    label: 'Registro di amministrazione',
    roles: ['owner_doctor', 'administrator'],
  },
  { key: 'servizio', label: 'Stato del servizio', roles: ['administrator'] },
];

/** Le sezioni che vede chi ha questi ruoli, nell'ordine della pagina. */
export function toolsSectionsFor(roles: readonly string[]) {
  return TOOLS_SECTIONS.filter((x) => x.roles.some((r) => roles.includes(r)));
}
