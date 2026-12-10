/**
 * Durate degli appuntamenti proposte nel modulo dell'agenda, in minuti (D440): una scelta del
 * produttore per prenotare in fretta, non un valore clinico. 15 minuti per difetto, come gli
 * appuntamenti della dimostrazione.
 */
export const APPOINTMENT_DURATIONS = [10, 15, 20, 30, 45, 60, 90, 120] as const;
export const DEFAULT_APPOINTMENT_DURATION = 15;

/** Stati dell'appuntamento, con le parole dell'interfaccia. */
export const APPOINTMENT_STATUS_LABEL = {
  booked: 'Prenotato',
  done: 'Fatto',
  no_show: 'Non si è presentato',
  cancelled: 'Annullato',
} as const;

/** Tipi e stati delle richieste dei pazienti, con le parole dell'interfaccia (D440). */
/** Che cosa chiede il paziente, con le parole di Ready! (D461): «Ricetta», non «Ripetizione». */
export const PATIENT_REQUEST_KIND_LABEL = {
  therapy_repeat: 'Ricetta',
  certificate: 'Certificato',
  appointment: 'Appuntamento',
  other: 'Altro',
  referral: 'Impegnativa',
} as const;

/**
 * Gli stati delle richieste con le parole delle schede di Ready! (D461, richiesta di Simone del
 * 10/12/2026): «Fatta» e «Non si fa» non avevano un linguaggio appropriato.
 */
export const PATIENT_REQUEST_STATUS_LABEL = {
  open: 'Da trattare',
  for_doctor: 'Per il medico',
  waiting_patient: 'In attesa del paziente',
  done: 'Trattata',
  rejected: 'Non accolta',
} as const;
