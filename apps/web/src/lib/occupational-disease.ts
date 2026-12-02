import type {
  InsuredKind,
  OccupationalDiseaseInput,
  OccupationalDiseaseListName,
  OccupationalDiseaseStatus,
  OccupationalDiseaseType,
  WorkSector,
} from '@mmg/domain/occupational-disease';
import type { WorkInjuryPrognosis } from '@mmg/domain/work-injury';
import { workerBodyOf, workerFormOf, type InailWorkerForm } from './work-injury';

/**
 * Certificato di malattia professionale all'INAIL (D320): i tipi della risposta del servizio e le
 * conversioni fra il certificato e il modulo della pagina.
 */

/** Il certificato senza tipo, data del rilascio e medico, come lo dà il servizio. */
export type OccupationalDiseaseContent = Omit<
  OccupationalDiseaseInput,
  'type' | 'issueDate' | 'doctor'
>;

export interface OccupationalDisease {
  id: string;
  pazienteId: string;
  medicoId: string;
  stato: OccupationalDiseaseStatus;
  etichettaStato: string;
  tipo: OccupationalDiseaseType;
  etichettaTipo: string;
  dataRilascio: string;
  termine: { il: string; stato: 'in_time' | 'last_day' | 'late' | null };
  certificato: OccupationalDiseaseContent;
  medico: { fiscalCode: string; lastName: string; firstName: string };
  primoId: string | null;
  numero: string | null;
  inviatoIl: string | null;
  scarto: { il: string; motivo: string | null } | null;
  modificabile: boolean;
  scartabile: boolean;
  numeroDaSegnare: boolean;
  continuabile: boolean;
  denuncia139: {
    dovuta: boolean;
    registrabile: boolean;
    inviataIl: string | null;
    destinatari: string | null;
  };
}

/** Una riga dell'elenco dell'art. 139, come la dà la ricerca del servizio. */
export interface ListedDisease {
  lista: OccupationalDiseaseListName;
  gruppo: string;
  titoloGruppo: string;
  numeroAgente: string;
  agente: string | null;
  lavorazione: string | null;
  sezione: string | null;
  titolo: string | null;
  malattia: string | null;
  codice: string;
  codiceStampato: string | null;
  icd10: string | null;
  notaTrascrizione: string | null;
  notaDecreto: string | null;
}

export interface ListSearch {
  malattie: ListedDisease[];
  totale: number;
  disponibile: boolean;
  atto: string | null;
  controllatoDa: string | null;
}

/** Il testo dell'agente di una riga dell'elenco: l'agente, o la lavorazione. */
export const listedAgent = (r: Pick<ListedDisease, 'agente' | 'lavorazione'>) =>
  [r.agente, r.lavorazione].filter(Boolean).join(' — ');

/** La malattia di una riga, con il titolo che la precede quando c'è. */
export const listedDisease = (r: Pick<ListedDisease, 'titolo' | 'malattia'>) =>
  [r.titolo, r.malattia].filter(Boolean).join(' ');

const s = (v: string | null | undefined) => v ?? '';

/** Un datore di lavoro nel modulo: ogni testo è una stringa. */
export interface EmployerForm {
  name: string;
  from: string;
  to: string;
  street: string;
  number: string;
  postalCode: string;
  istatCode: string;
  sector: WorkSector | '';
  subsector: string;
  task: string;
}

export interface PreviousWorkForm {
  from: string;
  to: string;
  employer: string;
  town: string;
  sector: string;
  risk: string;
  task: string;
}

export interface DiseaseForm {
  inList: boolean;
  list: OccupationalDiseaseListName | '';
  code: string;
  description: string;
  icd10: string;
  firstDiagnosisDate: string;
}

/** Il modulo della pagina: ogni testo è una stringa, ogni parte facoltativa c'è. */
export interface OccupationalDiseaseForm {
  tipo: OccupationalDiseaseType;
  dataRilascio: string;
  issueIstat: string;
  worker: InailWorkerForm;
  conDomicilio: boolean;
  conDomicilioCure: boolean;
  deathDate: string;
  autopsy: boolean | null;
  currentlyWorking: boolean;
  insuredKind: InsuredKind;
  insuredOther: string;
  last: EmployerForm;
  workplace: { street: string; number: string; postalCode: string; istatCode: string; asl: string };
  lastIsCausing: boolean;
  causing: EmployerForm;
  conAltraAzienda: boolean;
  otherCompany: { name: string; istatCode: string; postalCode: string };
  risk: string;
  riskList: OccupationalDiseaseListName | '';
  previous: PreviousWorkForm[];
  diseases: DiseaseForm[];
  leftWorkDate: string;
  prognosis: WorkInjuryPrognosis;
  remote: string;
  priorSequelae: boolean | null;
  priorSequelaeNotes: string;
  civilInvalid: boolean;
  inpsInvalid: boolean;
  otherInvalidity: string;
  recent: string;
  objectiveExam: string;
  specialistExams: string;
  therapy: string;
  permanentDisabilityPresumed: boolean | null;
  hospital: string;
  doctorNotes: string;
}

const employerForm = (
  e: Partial<OccupationalDiseaseContent['work']['last']> | null | undefined,
): EmployerForm => ({
  name: s(e?.name),
  from: s(e?.from),
  to: s(e?.to),
  street: s(e?.street),
  number: s(e?.number),
  postalCode: s(e?.postalCode),
  istatCode: s(e?.istatCode),
  sector: e?.sector ?? '',
  subsector: s(e?.subsector),
  task: s(e?.task),
});

/** Un certificato vuoto o incompleto non deve fermare la pagina. */
type Loose = Partial<Omit<OccupationalDiseaseContent, 'work' | 'anamnesis'>> & {
  work?: Partial<OccupationalDiseaseContent['work']>;
  anamnesis?: Partial<OccupationalDiseaseContent['anamnesis']>;
};

export function formOf(c: OccupationalDisease): OccupationalDiseaseForm {
  const x = c.certificato as Loose;
  const w = x.work ?? {};
  const a = x.anamnesis ?? {};
  const p = x.prognosis ?? { kind: 'none' };
  return {
    tipo: c.tipo,
    dataRilascio: c.dataRilascio,
    issueIstat: s(x.issueIstat),
    worker: workerFormOf(x.worker),
    conDomicilio: !!x.worker?.domicile,
    conDomicilioCure: !!x.worker?.careDomicile,
    deathDate: s(x.deathDate),
    autopsy: x.autopsy ?? null,
    currentlyWorking: w.currentlyWorking ?? true,
    insuredKind: w.insuredKind ?? 'dipendente',
    insuredOther: s(w.insuredOther),
    last: employerForm(w.last),
    workplace: {
      street: s(w.workplace?.street),
      number: s(w.workplace?.number),
      postalCode: s(w.workplace?.postalCode),
      istatCode: s(w.workplace?.istatCode),
      asl: s(w.workplace?.asl),
    },
    lastIsCausing: w.lastIsCausing ?? true,
    causing: employerForm(w.causing),
    conAltraAzienda: !!w.otherCompany,
    otherCompany: {
      name: s(w.otherCompany?.name),
      istatCode: s(w.otherCompany?.istatCode),
      postalCode: s(w.otherCompany?.postalCode),
    },
    risk: s(w.risk),
    riskList: w.riskList ?? '',
    previous: (w.previous ?? []).map((v) => ({
      from: s(v.from),
      to: s(v.to),
      employer: s(v.employer),
      town: s(v.town),
      sector: s(v.sector),
      risk: s(v.risk),
      task: s(v.task),
    })),
    diseases: (x.diseases ?? []).map((d) => ({
      inList: d.inList,
      list: d.list ?? '',
      code: s(d.code),
      description: s(d.description),
      icd10: s(d.icd10),
      firstDiagnosisDate: s(d.firstDiagnosisDate),
    })),
    leftWorkDate: s(x.leftWorkDate),
    prognosis:
      p.kind === 'normal'
        ? { kind: 'normal', start: s(p.start), end: s(p.end) }
        : p.kind === 'reserved'
          ? { kind: 'reserved', start: s(p.start) }
          : p,
    remote: s(a.remote),
    priorSequelae: a.priorSequelae ?? null,
    priorSequelaeNotes: s(a.priorSequelaeNotes),
    civilInvalid: a.civilInvalid ?? false,
    inpsInvalid: a.inpsInvalid ?? false,
    otherInvalidity: s(a.otherInvalidity),
    recent: s(a.recent),
    objectiveExam: s(x.objectiveExam),
    specialistExams: s(x.specialistExams),
    therapy: s(x.therapy),
    permanentDisabilityPresumed: x.permanentDisabilityPresumed ?? null,
    hospital: s(x.hospital),
    doctorNotes: s(x.doctorNotes),
  };
}

const orNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

const employerBody = (e: EmployerForm) => ({
  name: e.name.trim(),
  from: orNull(e.from),
  to: orNull(e.to),
  street: orNull(e.street),
  number: orNull(e.number),
  postalCode: orNull(e.postalCode),
  istatCode: orNull(e.istatCode),
  sector: e.sector || null,
  subsector: orNull(e.subsector),
  task: orNull(e.task),
});

/** Il corpo per il servizio: i testi vuoti diventano null, le parti non scelte non si mandano. */
export function bodyOf(f: OccupationalDiseaseForm) {
  const dead = Boolean(orNull(f.deathDate));
  return {
    tipo: f.tipo,
    dataRilascio: f.dataRilascio,
    certificato: {
      issueIstat: f.issueIstat.trim(),
      worker: workerBodyOf(f.worker, f.conDomicilio, f.conDomicilioCure),
      deathDate: orNull(f.deathDate),
      autopsy: dead ? f.autopsy : null,
      work: {
        currentlyWorking: f.currentlyWorking,
        insuredKind: f.insuredKind,
        insuredOther: f.insuredKind === 'altro' ? orNull(f.insuredOther) : null,
        last: {
          ...employerBody(f.last),
          to: f.currentlyWorking ? null : orNull(f.last.to),
        },
        workplace:
          orNull(f.workplace.istatCode) || orNull(f.workplace.street)
            ? {
                street: orNull(f.workplace.street),
                number: orNull(f.workplace.number),
                postalCode: orNull(f.workplace.postalCode),
                istatCode: orNull(f.workplace.istatCode),
                asl: orNull(f.workplace.asl?.toUpperCase()),
              }
            : null,
        lastIsCausing: f.lastIsCausing,
        causing: f.lastIsCausing ? null : employerBody(f.causing),
        otherCompany: f.conAltraAzienda
          ? {
              name: f.otherCompany.name.trim(),
              istatCode: orNull(f.otherCompany.istatCode),
              postalCode: orNull(f.otherCompany.postalCode),
            }
          : null,
        risk: f.risk.trim(),
        riskList: f.riskList || null,
        previous: f.previous.map((p) => ({
          from: orNull(p.from),
          to: orNull(p.to),
          employer: p.employer.trim(),
          town: orNull(p.town),
          sector: orNull(p.sector),
          risk: orNull(p.risk),
          task: orNull(p.task),
        })),
      },
      diseases: f.diseases.map((d) => ({
        inList: d.inList,
        list: d.inList ? d.list || null : null,
        code: d.inList ? orNull(d.code) : null,
        description: d.description.trim(),
        icd10: orNull(d.icd10),
        firstDiagnosisDate: d.firstDiagnosisDate,
      })),
      leftWorkDate: orNull(f.leftWorkDate),
      prognosis: dead
        ? { kind: 'none' as const }
        : f.prognosis.kind === 'normal'
          ? {
              kind: 'normal' as const,
              start: orNull(f.prognosis.start),
              end: orNull(f.prognosis.end),
            }
          : f.prognosis.kind === 'reserved'
            ? { kind: 'reserved' as const, start: orNull(f.prognosis.start) }
            : { kind: f.prognosis.kind },
      anamnesis: {
        remote: orNull(f.remote),
        priorSequelae: f.priorSequelae,
        priorSequelaeNotes: f.priorSequelae ? orNull(f.priorSequelaeNotes) : null,
        civilInvalid: f.civilInvalid,
        inpsInvalid: f.inpsInvalid,
        otherInvalidity: orNull(f.otherInvalidity),
        recent: orNull(f.recent),
      },
      objectiveExam: orNull(f.objectiveExam),
      specialistExams: orNull(f.specialistExams),
      therapy: orNull(f.therapy),
      permanentDisabilityPresumed: f.permanentDisabilityPresumed,
      hospital: orNull(f.hospital),
      doctorNotes: orNull(f.doctorNotes),
    },
  };
}

/** Una riga dell'elenco come malattia del certificato, con lista, codice e ICD-10 stampati. */
export function diseaseFromList(r: ListedDisease, firstDiagnosisDate: string): DiseaseForm {
  return {
    inList: true,
    list: r.lista,
    code: r.codice,
    description: listedDisease(r) || listedAgent(r),
    icd10: r.icd10 ?? '',
    firstDiagnosisDate,
  };
}
