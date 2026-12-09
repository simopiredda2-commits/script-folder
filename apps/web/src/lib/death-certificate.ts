import type {
  DeathCause,
  DeathCertificateInput,
  DeathCertificateStatus,
  DeathForm,
} from '@mmg/domain/death-certificate';

/**
 * Scheda di morte dell'ISTAT (D430): i tipi della risposta del servizio e il corpo della
 * richiesta, dalla scheda della pagina.
 */

export interface DeathCertificate {
  id: string;
  pazienteId: string;
  medicoId: string;
  stato: DeathCertificateStatus;
  etichettaStato: string;
  creatoIl: string;
  scheda: DeathCertificateInput;
  modello: DeathForm | null;
  etichettaModello: string | null;
  anniCompiuti: number | null;
  /** Le 24 ore dall'accertamento del decesso (DPR 285/1990, art. 1, c. 6). */
  termine: { entro: string | null; stato: 'in_time' | 'late' | 'unknown' };
  consegna: { il: string; a: string | null } | null;
  comunicazioniAsl: { il: string; testo: string }[];
  scarto: { il: string; motivo: string | null } | null;
  /** Che cosa dice l'anagrafica della cartella. */
  anagrafica: { deceduto: boolean; decedutoIl: string | null };
  modificabile: boolean;
  consegnabile: boolean;
  scartabile: boolean;
  comunicabile: boolean;
}

export interface DeathCertificateList {
  schede: DeathCertificate[];
}

/** Un testo vuoto come null: il campo data svuotato dà un testo vuoto. */
const orNull = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

const cause = (r: DeathCause): DeathCause => ({
  text: r.text,
  duration: r.duration,
  unit: r.unit,
});

/**
 * Il corpo per il servizio: senza la persona e il nome del medico, che il programma prende dalla
 * cartella e dal profilo; le date vuote come null. Il resto lo pulisce il servizio.
 */
export function deathBodyOf(c: DeathCertificateInput) {
  return {
    scheda: {
      deathDate: orNull(c.deathDate),
      ascertainedAt: orNull(c.ascertainedAt),
      infantAge: c.infantAge,
      place: c.place,
      diagnosticCheck: c.diagnosticCheck,
      pregnancy: orNull(c.pregnancy),
      infant: c.infant,
      sequence: c.sequence.map(cause),
      contributing: c.contributing.map(cause),
      injury: { ...c.injury, date: orNull(c.injury.date) },
      doctor: { role: orNull(c.doctor.role), phone: c.doctor.phone, date: orNull(c.doctor.date) },
    },
  };
}

/** Un numero scritto nella pagina: vuoto come null; se interi e limiti tornano lo dicono i controlli. */
export function numberOf(value: string): number | null {
  const v = value.trim();
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
