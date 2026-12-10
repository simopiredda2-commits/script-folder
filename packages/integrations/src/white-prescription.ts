/**
 * Ricetta bianca elettronica: i dati del medico che il Sistema TS vuole in ogni ricetta, come li
 * scrivono le specifiche «Web services per la trasmissione delle ricette elettroniche prescritte su
 * ricetta bianca – parte 1: prescrizione» del 12/11/2026 e lo schema del kit del 25/11/2026
 * (InvioPrescrittoRicettaBiancaRichiesta; D447). Qui ci sono solo il formato e i controlli di forma:
 * le regole sui farmaci sono nella R33, i dati li dà il medico nel suo profilo.
 */

import type { PrescriptionMessage } from './prescription-gateway';

/**
 * codSpecializzazione: le lettere della classificazione del Sistema TS, con le parole delle
 * specifiche. Il medico che manda da sé la ricetta mette quella delle sue credenziali del Sistema TS
 * (NOTA 1): per il medico di medicina generale è F.
 */
export const TS_SPECIALIZATIONS = [
  { code: 'A', label: 'Specialista ambulatoriale (ex SUMAI)' },
  { code: 'B', label: 'Medico consulente' },
  { code: 'C', label: 'Specialista di struttura privata accreditata' },
  { code: 'D', label: 'Dipendente dei servizi territoriali dell’ASL' },
  { code: 'F', label: 'Medico di medicina generale' },
  { code: 'G', label: 'Guardia medica' },
  { code: 'H', label: 'Ospedaliero' },
  { code: 'I', label: 'Medico INAIL' },
  {
    code: 'K',
    label: 'Credenziali rilasciate dall’Ordine dei medici, senza rapporti con il SSR',
  },
  { code: 'P', label: 'Pediatra di libera scelta' },
  { code: 'T', label: 'Guardia medica turistica' },
  { code: 'U', label: 'Medico di azienda ospedaliero-universitaria' },
  { code: 'X', label: 'Altro (tirocinanti, specializzandi e simili)' },
  { code: 'Z', label: 'Altra specializzazione' },
] as const;

export type TsSpecialization = (typeof TS_SPECIALIZATIONS)[number]['code'];

export const isTsSpecialization = (code: string | null | undefined): code is TsSpecialization =>
  TS_SPECIALIZATIONS.some((s) => s.code === code);

/** L'indirizzo del medico prescrittore: quello dello studio. */
export interface WhiteDoctorAddress {
  street: string | null;
  postalCode: string | null;
  municipality: string | null;
  province: string | null;
}

/**
 * indirMedico: via e numero civico, CAP, città e provincia, separati da «|» (esempio delle
 * specifiche: «Via Mario Carucci, 99|00143|Roma|RM»). Null se manca un pezzo, o se il CAP o la
 * sigla della provincia non hanno la forma giusta. Un «|» scritto nei dati diventa uno spazio.
 */
export function tsAddress(a: WhiteDoctorAddress | null | undefined): string | null {
  if (!a) return null;
  const clean = (x: string | null) => (x ?? '').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
  const street = clean(a.street);
  const postalCode = clean(a.postalCode);
  const municipality = clean(a.municipality);
  const province = clean(a.province).toUpperCase();
  if (!street || !municipality) return null;
  if (!/^[0-9]{5}$/.test(postalCode) || !/^[A-Z]{2}$/.test(province)) return null;
  return [street, postalCode, municipality, province].join('|');
}

/**
 * telefMedico: il prefisso internazionale e il numero con il suo prefisso, separati da «|»
 * (esempi delle specifiche: «+39|0612345678», «+39|3331234567890»). Solo numeri italiani: con un
 * altro prefisso internazionale non si sa con certezza dove finisce il prefisso. Null se il numero
 * non si riconosce.
 */
export function tsPhone(phone: string | null | undefined): string | null {
  const compact = (phone ?? '').replace(/[\s./()-]/g, '');
  const national = compact.startsWith('+39')
    ? compact.slice(3)
    : compact.startsWith('0039')
      ? compact.slice(4)
      : compact;
  return /^[0-9]{6,15}$/.test(national) ? `+39|${national}` : null;
}

/** I dati del medico che la ricetta bianca vuole, come li ha il programma. */
export interface WhiteDoctorData {
  fiscalCode?: string | null;
  orderNumber?: string | null;
  tsSpecialization?: string | null;
  address?: WhiteDoctorAddress | null;
  phone?: string | null;
}

/**
 * Che cosa manca, o non ha la forma che il Sistema TS vuole, fra i dati obbligatori del medico
 * (cfMedico, codSpecializzazione, numIscrizAlbo, indirMedico, telefMedico), con le parole per il
 * medico. Vuoto: ci sono tutti.
 */
export function whiteDoctorProblems(d: WhiteDoctorData): string[] {
  const problems: string[] = [];
  if (!/^[A-Z0-9]{16}$/.test(d.fiscalCode?.trim().toUpperCase() ?? ''))
    problems.push('il codice fiscale del medico');
  if (!isTsSpecialization(d.tsSpecialization?.trim()))
    problems.push(
      'la lettera della specializzazione delle credenziali del Sistema TS (F per il medico di medicina generale)',
    );
  if (!d.orderNumber?.trim()) problems.push('il numero di iscrizione all’albo');
  if (!tsAddress(d.address))
    problems.push(
      'l’indirizzo dello studio: via e numero civico, CAP di 5 cifre, comune e sigla della provincia',
    );
  if (!tsPhone(d.phone))
    problems.push(
      'un telefono italiano del medico o dello studio (le cifre, anche con +39 davanti)',
    );
  return problems;
}

/**
 * Controlli di forma della richiesta, come lo schema del kit del Sistema TS: i campi obbligatori
 * del medico e, per ogni riga, la quantità di una o due cifre (da 1 a 99). Al Sistema TS una
 * richiesta che non rispetta lo schema torna con «Errore non gestito» (kit, «diagnosticiSistema»).
 */
export function whiteSchemaProblems(message: PrescriptionMessage): string[] {
  const d = message.doctor;
  const problems = whiteDoctorProblems({
    fiscalCode: d.fiscalCode,
    orderNumber: d.orderNumber,
    tsSpecialization: d.tsSpecialization,
    address: d.address,
    phone: d.phone,
  });
  if (message.lines.length < 1 || message.lines.length > 99)
    problems.push('da 1 a 99 righe di prescrizione');
  message.lines.forEach((l, i) => {
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 99)
      problems.push(`riga ${i + 1}: la quantità da 1 a 99`);
  });
  return problems;
}
