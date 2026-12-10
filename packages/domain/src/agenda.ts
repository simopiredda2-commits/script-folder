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
export const PATIENT_REQUEST_KIND_LABEL = {
  therapy_repeat: 'Ripetizione delle terapie',
  certificate: 'Certificato',
  appointment: 'Appuntamento',
  other: 'Altro',
  referral: 'Impegnativa',
} as const;

export const PATIENT_REQUEST_STATUS_LABEL = {
  open: 'Aperta',
  in_progress: 'In lavorazione',
  done: 'Fatta',
  rejected: 'Non si fa',
} as const;
