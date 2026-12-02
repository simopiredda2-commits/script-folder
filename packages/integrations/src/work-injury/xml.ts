import {
  checkWorkInjury,
  hasInvalidXmlCharacter,
  WORK_INJURY_FILE_MAX,
  WORK_INJURY_SCHEMA_VERSION,
  type WorkInjuryAddress,
  type WorkInjuryInput,
  type WorkInjuryIssue,
  type WorkInjuryPhone,
  type WorkInjuryPlace,
} from '@mmg/domain';

/**
 * File XML dei certificati di infortunio per l'«Invio tramite file» sul portale dell'INAIL (D318).
 * Lo schema è `CertificatiInfortunioOffLineV2_1`, versione 2.1 in vigore dal 13/05/2026 (copia in
 * `inail-ufficiale/`); il medico carica il file con le sue credenziali (manuale utente V1.05,
 * § 6). Un file porta da 1 a 20 certificati, e l'INAIL accetta o scarta ognuno da solo.
 *
 * Prima di scrivere si ripetono i controlli del dominio: un certificato con un problema non entra
 * nel file, e l'errore dice quale e perché. Gli elementi seguono l'ordine dello schema; quelli
 * facoltativi senza valore non si scrivono. I testi si scrivono senza gli spazi in testa e in coda,
 * con gli a capo come «\n»; codici fiscali e codici delle nazioni in maiuscolo.
 */

export interface WorkInjuryFileIssue extends WorkInjuryIssue {
  /** Posizione del certificato nell'elenco, da 1; `null` per un problema del file intero. */
  position: number | null;
  /** Identificativo del certificato, se c'è. */
  identifier: string | null;
}

export class WorkInjuryFileError extends Error {
  constructor(readonly issues: WorkInjuryFileIssue[]) {
    super(
      issues
        .map((i) => (i.position === null ? i.message : `Certificato ${i.position}: ${i.message}`))
        .join('; '),
    );
    this.name = 'WorkInjuryFileError';
  }
}

/** Un elemento: testo, figli o vuoto (`<Nome/>`). */
interface Node {
  name: string;
  text?: string;
  children?: Node[];
}

const clean = (v: string | null | undefined): string => (v ?? '').replace(/\r\n?/g, '\n').trim();

const escapeText = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Un elemento di testo; senza valore non si scrive. */
function leaf(name: string, value: string | null | undefined): Node | null {
  const text = clean(value);
  return text ? { name, text } : null;
}

/** Un elemento sì/no (SINOType); senza valore non si scrive. */
function yesNo(name: string, value: boolean | null | undefined): Node | null {
  return value === null || value === undefined ? null : { name, text: value ? 'S' : 'N' };
}

/** Un gruppo facoltativo: senza figli non si scrive. */
function group(name: string, children: (Node | null)[]): Node | null {
  const kept = children.filter((c): c is Node => c !== null);
  return kept.length ? { name, children: kept } : null;
}

/** Un gruppo obbligatorio: si scrive anche vuoto. */
function block(name: string, children: (Node | null)[]): Node {
  return { name, children: children.filter((c): c is Node => c !== null) };
}

/** Ore e minuti del programma; lo schema vuole anche i secondi (xs:time). */
function time(name: string, value: string | null | undefined): Node | null {
  const t = clean(value);
  return t ? { name, text: `${t}:00` } : null;
}

const upper = (v: string | null | undefined) => clean(v).toUpperCase();

function place(p: WorkInjuryPlace | null | undefined): Node | null {
  if (!p || !clean(p.nation)) return null;
  return block('DatiComunali', [
    leaf('CodiceISTAT', p.istatCode),
    { name: 'Nazione', text: upper(p.nation) },
    leaf('ComuneEstero', p.foreignTown),
  ]);
}

function phone(name: string, p: WorkInjuryPhone | null | undefined): Node | null {
  if (!p || !clean(p.prefix) || !clean(p.number)) return null;
  return block(name, [leaf('PrefissoInternazionale', p.prefix), leaf('Numero', p.number)]);
}

/** Domicilio o domicilio per le cure: indirizzo, CAP, comune, civico, ASL, nell'ordine dello schema. */
function addressParts(a: WorkInjuryAddress | null | undefined): (Node | null)[] {
  if (!a) return [];
  return [
    leaf('Indirizzo', a.street),
    leaf('Cap', a.postalCode),
    place(a.place),
    leaf('Civico', a.number),
    leaf('ASL', a.asl),
  ];
}

function certificate(c: WorkInjuryInput): Node {
  const death = clean(c.deathDate);
  const p = c.prognosis;
  let prognosis: Node | null = null;
  switch (p.kind) {
    case 'normal':
      prognosis = block('PrognosiNormale', [
        leaf('DataInizioPrognosi', p.start),
        leaf('DataFinePrognosi', p.end),
      ]);
      break;
    case 'absent':
      prognosis = { name: 'AssenzaPrognosi', text: 'S' };
      break;
    case 'reserved':
      prognosis = block('PrognosiRiservata', [
        { name: 'PrognosiR', text: 'S' },
        leaf('DataInizioPrognosi', p.start),
      ]);
      break;
    case 'none':
      break;
  }
  const w = c.worker;
  const e = c.event;
  const employer = c.employer ?? {};
  return block('Certificato_Medico', [
    block('Medico', [
      { name: 'CodiceFiscale', text: upper(c.doctor.fiscalCode) },
      leaf('Cognome', c.doctor.lastName),
      leaf('Nome', c.doctor.firstName),
    ]),
    block('DatiCertificato', [
      leaf('IdentificativoCertificatoUtente', c.identifier),
      leaf('CodiceISTAT', c.visitIstat),
      leaf('DataVisita', c.visitDate),
      { name: 'MalattiaInfettiva', text: c.infectiousDisease ? 'S' : 'N' },
      leaf('DataDecesso', c.deathDate),
      // Autopsia e riscontro diagnostico hanno senso solo con la data del decesso (specifiche 2.1).
      death ? yesNo('AutopsiaGiudiziaria', c.judicialAutopsy) : null,
      death ? yesNo('RiscontroDiagnostico', c.diagnosticFinding) : null,
      yesNo('EsitoLesioni', c.priorInjuries),
      leaf('DescrizioneEsitoLesioni', c.priorInjuriesNotes),
      { name: 'TipoCertificato', text: c.type },
      leaf('EsameObiettivo', c.objectiveExam),
      leaf('Diagnosi', c.diagnosis),
      prognosis,
      leaf('Prescrizioni', c.prescriptions),
      leaf('OsservazioniMedico', c.doctorNotes),
      yesNo('InvaliditaRiconosciute', c.recognizedDisabilities),
      leaf('DescrizioneInvaliditaRiconosciute', c.recognizedDisabilitiesNotes),
      yesNo('Ricoverato', c.hospitalized),
      leaf('StrutturaRicovero', c.hospital),
    ]),
    block('DatoreLavoro', [
      leaf('RagioneSociale', employer.name),
      group('Domicilio', [
        leaf('Indirizzo', employer.street),
        leaf('Cap', employer.postalCode),
        leaf('CodiceISTAT', employer.istatCode),
        leaf('Civico', employer.number),
        leaf('ASL', employer.asl),
      ]),
      leaf('MansioneAttuale', employer.task),
    ]),
    block('Lavoratore', [
      block('Anagrafica', [
        { name: 'CodiceFiscale', text: upper(w.fiscalCode) },
        leaf('Cognome', w.lastName),
        leaf('Nome', w.firstName),
        { name: 'Sesso', text: w.sex },
        leaf('DataNascita', w.birthDate),
        { name: 'Cittadinanza', text: upper(w.citizenship) },
        place(w.birthPlace),
        leaf('Email', w.email),
        leaf('Pec', w.pec),
      ]),
      block('ResidenzaLavoratore', addressParts(w.residence)),
      group('DomicilioLavoratore', [
        ...addressParts(w.domicile),
        group('RecapitiTelefonici', [phone('Telefono', w.phone), phone('Cellulare', w.mobile)]),
      ]),
      group('DomicilioCureLavoratore', [
        ...addressParts(w.careDomicile),
        leaf('Presso', w.careDomicile?.careOf),
      ]),
    ]),
    block('Evento', [
      leaf('DataEvento', e.date),
      time('OraEvento', e.time),
      leaf('LuogoEvento', e.place),
      place(e.location),
      leaf('Indirizzo', e.street),
      leaf('Civico', e.number),
      leaf('DataAbbandonoLavoro', e.leftWorkDate),
      time('OraAbbandonoLavoro', e.leftWorkTime),
      leaf('CauseCircostanze', e.causes),
      leaf('Accertamenti', e.examsDone),
    ]),
  ]);
}

function render(node: Node, depth: number, out: string[]) {
  const pad = '  '.repeat(depth);
  if (node.text !== undefined) {
    // Ultima difesa: i controlli del dominio fermano prima questi caratteri.
    if (hasInvalidXmlCharacter(node.text)) throw new Error(`Carattere non ammesso in ${node.name}`);
    out.push(`${pad}<${node.name}>${escapeText(node.text)}</${node.name}>`);
  } else if (!node.children?.length) {
    out.push(`${pad}<${node.name}/>`);
  } else {
    out.push(`${pad}<${node.name}>`);
    for (const child of node.children) render(child, depth + 1, out);
    out.push(`${pad}</${node.name}>`);
  }
}

/**
 * Il file per l'«Invio tramite file»: controlla ogni certificato e il file intero (da 1 a 20
 * certificati, identificativi diversi fra loro), poi scrive l'XML in UTF-8. Lancia
 * `WorkInjuryFileError` con tutti i problemi trovati.
 */
export function buildWorkInjuryXml(
  certificates: readonly WorkInjuryInput[],
  ctx: { today: string },
): string {
  const issues: WorkInjuryFileIssue[] = [];
  if (certificates.length === 0)
    issues.push({
      position: null,
      identifier: null,
      field: 'ElencoCertificati',
      message: 'Il file non ha certificati',
    });
  if (certificates.length > WORK_INJURY_FILE_MAX)
    issues.push({
      position: null,
      identifier: null,
      field: 'ElencoCertificati',
      message: `Un file porta al più ${WORK_INJURY_FILE_MAX} certificati`,
    });
  const seen = new Map<string, number>();
  certificates.forEach((c, i) => {
    const position = i + 1;
    const identifier = clean(c.identifier) || null;
    for (const issue of checkWorkInjury(c, ctx)) issues.push({ ...issue, position, identifier });
    if (identifier) {
      const first = seen.get(identifier);
      if (first !== undefined)
        issues.push({
          position,
          identifier,
          field: 'IdentificativoCertificatoUtente',
          message: `Identificativo già usato dal certificato ${first}: l’INAIL scarterebbe questo`,
        });
      else seen.set(identifier, position);
    }
  });
  if (issues.length) throw new WorkInjuryFileError(issues);

  const out = ['<?xml version="1.0" encoding="UTF-8"?>'];
  out.push(`<ElencoCertificati Versione="${WORK_INJURY_SCHEMA_VERSION}">`);
  for (const c of certificates) render(certificate(c), 1, out);
  out.push('</ElencoCertificati>');
  return `${out.join('\n')}\n`;
}
