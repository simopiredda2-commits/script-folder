import type { Ss3CertificateInput, Ss3CertificateStatus } from '@mmg/domain/ss3-certificate';

/**
 * Certificato medico mod. SS3 per l'INPS (D428): i tipi della risposta del servizio e il corpo
 * della richiesta, dal certificato della pagina.
 */

export interface Ss3Certificate {
  id: string;
  pazienteId: string;
  medicoId: string;
  stato: Ss3CertificateStatus;
  etichettaStato: string;
  creatoIl: string;
  certificato: Ss3CertificateInput;
  /** Il numero dell'INPS, quando, e il giorno entro cui il paziente presenta la domanda. */
  invio: { numero: string | null; il: string; domandaEntro: string } | null;
  scarto: { il: string; motivo: string | null } | null;
  modificabile: boolean;
  scartabile: boolean;
  inviabile: boolean;
}

export interface Ss3CertificateList {
  certificati: Ss3Certificate[];
}

/** Una data vuota come null: il campo data svuotato dà un testo vuoto. */
const day = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

/**
 * Il corpo per il servizio: il medico senza il nome (lo prende il programma dal suo profilo), le
 * date vuote come null. Il resto lo pulisce il servizio.
 */
export function ss3BodyOf(c: Ss3CertificateInput) {
  const p = c.patient;
  return {
    certificato: {
      ...c,
      patient: {
        ...p,
        birthDate: day(p.birthDate),
        document: { ...p.document, issuedOn: day(p.document.issuedOn) },
      },
      doctor: {
        orderNumber: c.doctor.orderNumber,
        place: c.doctor.place,
        date: day(c.doctor.date),
      },
    },
  };
}
