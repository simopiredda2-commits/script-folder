import type {
  DisabilityCertificateKind,
  DisabilitySendingDocumentRole,
} from '@mmg/domain/disability-certificate';
import type {
  DisabilityAddress,
  DisabilityCertificateInput,
  DisabilityCertificateStatus,
  DisabilityDocumentationEntry,
  DisabilityRepresentative,
} from '@mmg/domain/disability-certificate';
import type { WorkInjuryIssue } from './work-injury';

/**
 * Certificato medico introduttivo per l'INPS (D427): i tipi della risposta del servizio e il corpo
 * della richiesta, dal certificato della pagina.
 */

/** Una patologia del DM 94/2025 riconosciuta nei codici scelti, con le sue voci. */
export interface DocumentationGroup {
  pathology: string;
  codes: string[];
  entries: DisabilityDocumentationEntry[];
}

export interface DisabilityCertificate {
  id: string;
  pazienteId: string;
  medicoId: string;
  stato: DisabilityCertificateStatus;
  etichettaStato: string;
  creatoIl: string;
  certificato: DisabilityCertificateInput;
  eta: number | null;
  minorenne: boolean;
  settantenne: boolean;
  /** Il certificato di prima (legge 50/2026, D436): la domanda entro 90 giorni dall'invio. */
  procedura: { previgente: boolean; domandaEntro: string | null };
  documentazione: {
    disponibile: boolean;
    atto: string | null;
    controllataDa: string | null;
    patologie: DocumentationGroup[];
  };
  /** I dati da copiare nel servizio dell'INPS, sezione per sezione, come nella scheda (D437). */
  perIlServizio: { titolo: string; campi: { etichetta: string; valore: string }[] }[];
  invio: { numero: string | null; il: string } | null;
  scarto: { il: string; motivo: string | null } | null;
  modificabile: boolean;
  scartabile: boolean;
  inviabile: boolean;
  /** Introduttivo o integrativo (D437): l'integrativo preparato da un certificato inviato è collegato. */
  tipo: DisabilityCertificateKind;
  etichettaTipo: string;
  integra: { certificatoId: string | null; numero: string | null } | null;
  /** Il certificato scaricato dal servizio dell'INPS e la ricevuta firmata (D437). */
  documentiInvio: Record<DisabilitySendingDocumentRole, PatientAttachment | null>;
  documentiAllegabili: boolean;
  integrativoPreparabile: boolean;
}

/** Un allegato del paziente che il medico vede: fra questi sceglie la documentazione. */
export interface PatientAttachment {
  id: string;
  nome: string;
  tipo: string;
  dimensione: number;
  il: string;
}

/** Un problema attivo del paziente con il codice ICD-9-CM, da cui il medico prende il codice (D437). */
export interface ProblemCode {
  codice: string;
  /** La descrizione del catalogo in uso, se c'è. */
  descrizione: string | null;
  /** Il problema com'è scritto nella cartella. */
  problema: string;
}

export interface DisabilityCertificateList {
  certificati: DisabilityCertificate[];
  allegati: PatientAttachment[];
  problemi: ProblemCode[];
}

export const emptyAddress = (): DisabilityAddress => ({
  street: null,
  number: null,
  town: null,
  province: null,
  postalCode: null,
});

export const emptyRepresentative = (): DisabilityRepresentative => ({
  role: null,
  lastName: null,
  firstName: null,
  fiscalCode: null,
  birthDate: null,
  birthPlace: null,
});

/** Il servizio dell'INPS accetta solo PDF. */
export const isPdf = (a: Pick<PatientAttachment, 'nome' | 'tipo'>) =>
  a.tipo === 'application/pdf' || /\.pdf$/i.test(a.nome);

/** Una data vuota come null: il campo data svuotato dà un testo vuoto. */
const day = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

/**
 * Il corpo per il servizio: i documenti come allegati del paziente, il medico senza il nome (lo
 * prende il programma dal suo profilo), le date vuote come null. Il resto lo pulisce il servizio.
 */
export function bodyOf(c: DisabilityCertificateInput) {
  const p = c.patient;
  const r = c.representative;
  return {
    certificato: {
      ...c,
      patient: {
        ...p,
        birthDate: day(p.birthDate),
        document: {
          ...p.document,
          issuedOn: day(p.document.issuedOn),
          expiresOn: day(p.document.expiresOn),
        },
      },
      representative: r ? { ...r, birthDate: day(r.birthDate) } : null,
      // Il collegamento al certificato inviato lo fa solo il programma (D437): si manda il numero.
      integrates: c.integrates ? { inpsNumber: c.integrates.inpsNumber } : null,
      documents: c.documents.map((d) => ({ attachmentId: d.attachmentId })),
      doctor: {
        orderNumber: c.doctor.orderNumber,
        place: c.doctor.place,
        date: day(c.doctor.date),
      },
    },
  };
}

/** I problemi che il servizio manda con il rifiuto dell'invio (409), per elencarli. */
export function problemsOf(details: unknown): WorkInjuryIssue[] {
  const p = (details as { problemi?: unknown } | undefined)?.problemi;
  return Array.isArray(p) ? (p as WorkInjuryIssue[]) : [];
}
