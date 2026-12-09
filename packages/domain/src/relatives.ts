import { z } from 'zod';
import { checkFiscalCode } from './codice-fiscale';
import { ageAt } from './sick-leave';

/**
 * Genitori, tutori e familiari di riferimento del paziente (D316, requisito lombardo F1.5): le
 * persone con i loro recapiti, come dato a sé, e chi di loro rappresenta il paziente quando si
 * esprime un consenso.
 *
 * Chi esprime il consenso al posto del paziente lo dice la legge 22 dicembre 2017, n. 219, art. 3,
 * letta su Normattiva l'1/12/2026: per il minore gli esercenti la responsabilità genitoriale o il
 * tutore (comma 2); per la persona interdetta il tutore (comma 3); la persona inabilitata lo
 * esprime da sé (comma 4); l'amministratore di sostegno lo esprime, anche lui o solo lui, se la
 * nomina prevede l'assistenza necessaria o la rappresentanza esclusiva in ambito sanitario
 * (comma 4). La maggiore età si compie a diciotto anni (codice civile, art. 2, letto su Normattiva
 * lo stesso giorno). Il programma non decide nulla: dice chi, secondo i dati scritti dallo studio,
 * rappresenta il paziente oggi, e perché.
 */

const isoDate = z.iso.date();
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

/** La maggiore età (codice civile, art. 2). */
export const AGE_OF_MAJORITY = 18;

export const RELATIVE_ROLES = [
  { key: 'madre', db: 'mother', label: 'Madre', parent: true },
  { key: 'padre', db: 'father', label: 'Padre', parent: true },
  { key: 'genitore', db: 'parent', label: 'Genitore', parent: true },
  { key: 'tutore', db: 'guardian', label: 'Tutore', parent: false },
  {
    key: 'amministratore_sostegno',
    db: 'support_administrator',
    label: 'Amministratore di sostegno',
    parent: false,
  },
  { key: 'curatore', db: 'curator', label: 'Curatore', parent: false },
  {
    key: 'familiare',
    db: 'relative',
    label: 'Familiare o persona di riferimento',
    parent: false,
  },
] as const;
export type RelativeRoleKey = (typeof RELATIVE_ROLES)[number]['key'];
export type RelativeRoleDb = (typeof RELATIVE_ROLES)[number]['db'];
export const RELATIVE_ROLE_KEYS = RELATIVE_ROLES.map((r) => r.key) as [
  RelativeRoleKey,
  ...RelativeRoleKey[],
];
export const RELATIVE_ROLE_DB = RELATIVE_ROLES.map((r) => r.db) as [
  RelativeRoleDb,
  ...RelativeRoleDb[],
];

export function relativeRole(key: RelativeRoleKey) {
  return RELATIVE_ROLES.find((r) => r.key === key)!;
}
export function relativeRoleOfDb(db: string) {
  return RELATIVE_ROLES.find((r) => r.db === db);
}

/** Un familiare come lo scrivono la cartella e l'importazione: i nomi dei campi delle API. */
export const relativeSchema = z
  .object({
    ruolo: z.enum(RELATIVE_ROLE_KEYS),
    /** La relazione in parole, se serve: «nonna», «madre affidataria», «figlio». */
    relazione: optionalText(100),
    cognome: z.string().trim().min(1).max(100),
    nome: z.string().trim().min(1).max(100),
    codiceFiscale: z.string().trim().toUpperCase().max(16).nullable().optional(),
    telefono: optionalText(40),
    email: z.email().max(200).nullable().optional(),
    /**
     * Solo per l'amministratore di sostegno: la nomina prevede l'assistenza necessaria o la
     * rappresentanza esclusiva in ambito sanitario (L. 219/2017, art. 3, c. 4).
     */
    rappresentanzaSanitaria: z.boolean().optional(),
    /** Assiste il paziente: chi se ne prende cura ogni giorno (D421). Nella fascia, con il telefono. */
    assiste: z.boolean().optional(),
    /**
     * Incaricato dal paziente di ricevere le informazioni e di esprimere il consenso in sua vece
     * (L. 219/2017, art. 1, c. 3; D421): da maggiorenne il paziente lo indica, e la cartella lo
     * registra.
     */
    incaricato: z.boolean().optional(),
    /** Il provvedimento di nomina, per tutore, curatore e amministratore di sostegno. */
    provvedimento: optionalText(300),
    dal: isoDate.nullable().optional(),
    al: isoDate.nullable().optional(),
    note: optionalText(1000),
  })
  .strict();
export type RelativeInput = z.infer<typeof relativeSchema>;

/** I problemi di un familiare scritto a mano o importato, in chiaro; vuoto se va bene. */
export function relativeIssues(r: RelativeInput): string[] {
  const out: string[] = [];
  if (r.codiceFiscale && !checkFiscalCode(r.codiceFiscale).valid)
    out.push('Codice fiscale del familiare: non è valido');
  if (r.dal && r.al && r.al < r.dal) out.push('La fine del periodo viene prima dell’inizio');
  if (r.rappresentanzaSanitaria && r.ruolo !== 'amministratore_sostegno')
    out.push(
      'La rappresentanza in ambito sanitario si indica solo per l’amministratore di sostegno',
    );
  return out;
}

/** Quello che serve per dire se una persona rappresenta il paziente a una data. */
export interface RelativeFacts {
  role: RelativeRoleDb;
  healthRepresentation: boolean;
  /** Incaricato dal paziente di ricevere le informazioni e il consenso (art. 1, c. 3; D421). */
  informationDelegate?: boolean;
  validFrom: string | null;
  validTo: string | null;
  removed: boolean;
}

export interface Representation {
  /** Esprime il consenso al posto del paziente, o insieme a lui. */
  represents: boolean;
  /** Perché, in parole, con la fonte quando c'è. */
  reason: string;
}

const L219 = 'L. 219/2017, art. 3';

/** Perché rappresenta il paziente chi lui ha incaricato (D421). */
export const INFORMATION_DELEGATE_REASON =
  'Incaricato dal paziente di ricevere le informazioni e di esprimere il consenso in sua vece (L. 219/2017, art. 1, c. 3)';

/**
 * Se la persona rappresenta il paziente alla data, e perché: i genitori finché il paziente è
 * minorenne, il tutore, l'amministratore di sostegno con la rappresentanza in ambito sanitario,
 * sempre nel periodo scritto dallo studio. Il curatore no: la persona inabilitata esprime il
 * consenso da sé. Chi il paziente maggiorenne ha incaricato di ricevere le informazioni e di
 * esprimere il consenso in sua vece (art. 1, c. 3; D421) lo rappresenta anche lui; per il
 * minorenne il consenso resta dei genitori o del tutore (art. 3, c. 2).
 */
export function representationOn(
  r: RelativeFacts,
  patientBirthDate: string,
  day: string,
): Representation {
  if (r.removed) return { represents: false, reason: 'Tolto dai familiari' };
  if (r.validFrom && day < r.validFrom)
    return { represents: false, reason: 'Il periodo indicato non è ancora cominciato' };
  if (r.validTo && day > r.validTo)
    return { represents: false, reason: 'Il periodo indicato è finito' };
  const byRole = representationByRole(r, patientBirthDate, day);
  if (byRole.represents || !r.informationDelegate) return byRole;
  return ageAt(patientBirthDate, day) < AGE_OF_MAJORITY
    ? {
        represents: false,
        reason: `Il paziente è minorenne: il consenso lo esprimono i genitori o il tutore (${L219}, c. 2)`,
      }
    : { represents: true, reason: INFORMATION_DELEGATE_REASON };
}

/** La rappresentanza che viene dal ruolo, nel periodo scritto dallo studio. */
function representationByRole(
  r: RelativeFacts,
  patientBirthDate: string,
  day: string,
): Representation {
  const role = relativeRoleOfDb(r.role);
  if (role?.parent) {
    return ageAt(patientBirthDate, day) < AGE_OF_MAJORITY
      ? {
          represents: true,
          reason: `Genitore di un paziente minorenne (${L219}, c. 2)`,
        }
      : {
          represents: false,
          reason:
            'Il paziente è maggiorenne: i genitori non lo rappresentano (codice civile, art. 2)',
        };
  }
  switch (r.role) {
    case 'guardian':
      return { represents: true, reason: `Tutore (${L219}, c. 2 e 3)` };
    case 'support_administrator':
      return r.healthRepresentation
        ? {
            represents: true,
            reason: `Amministratore di sostegno con l’assistenza o la rappresentanza in ambito sanitario (${L219}, c. 4)`,
          }
        : {
            represents: false,
            reason:
              'La nomina non prevede l’assistenza o la rappresentanza in ambito sanitario: il consenso lo esprime il paziente',
          };
    case 'curator':
      return {
        represents: false,
        reason: `La persona inabilitata esprime il consenso da sé (${L219}, c. 4)`,
      };
    default:
      return { represents: false, reason: 'Familiare o persona di riferimento: solo un recapito' };
  }
}

/** Il nome di un familiare con il ruolo, per gli elenchi e per «Espresso da». */
export function relativeLabel(r: {
  role: RelativeRoleDb;
  relationship: string | null;
  firstName: string;
  lastName: string;
}): string {
  const role = relativeRoleOfDb(r.role);
  const kind = r.role === 'relative' && r.relationship ? r.relationship : (role?.label ?? r.role);
  return `${r.firstName} ${r.lastName} (${kind.charAt(0).toLowerCase()}${kind.slice(1)})`;
}
