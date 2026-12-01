/**
 * Fase 1 dell'accreditamento al Gateway FSE 2.0, in locale (D305).
 *
 * I casi del Profilo Sanitario Sintetico della checklist del Ministero si eseguono qui con il CDA2
 * del programma, il PDF con il CDA allegato, la firma PAdES del simulatore, lo XSD, lo schematron e
 * i dizionari, contro il simulatore del Gateway. Il Gateway di prova non si chiama (regola 7):
 * timestamp, traceID e workflowInstanceID li dà solo lui, e nel report restano vuoti.
 *
 * - Casi OK: il documento deve passare tutti i controlli e avere le sezioni che il caso richiede.
 * - Casi KO del documento: il guasto del caso (documenti del Ministero, «casi di test PSS»)
 *   applicato al documento del programma; i controlli devono trovarlo. Se il programma non scrive
 *   l'elemento da guastare, il caso non si può produrre e lo si dice.
 * - Casi KO del token: il token del programma con il campo del caso cambiato; risposta 403.
 * - Timeout: il Gateway non risponde; il caso chiede solo come il programma si comporta.
 */

import { createPrivateKey } from 'node:crypto';
import { DOMParser, XMLSerializer, type Document, type Element } from '@xmldom/xmldom';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as xpathLib from 'xpath';
import { buildPssCda, type PssCdaInput } from './cda';
import {
  FseGatewayClient,
  type FseCaller,
  type FseCredentials,
  type FseHttpRequest,
  type FseResult,
  type FseTransport,
} from './gateway';
import { SimulatedFseGateway } from './gateway-simulator';
import { readJwt, signJwt } from './jwt';
import { signPades, withEmbeddedCda } from './pdf';
import { pssSchematron } from './schematron';
import { createTestCertificate, privateKeyOf } from './x509';
import { validateCdaSchema } from './xsd';

export * from './accreditation-cases';
export * from './module-fingerprint';
export { validateCdaSchema, type XsdResult, type XsdFinding } from './xsd';

const xpath = xpathLib as unknown as {
  useNamespaces(
    ns: Record<string, string>,
  ): (expr: string, node: unknown, single?: boolean) => unknown;
};
const select = xpath.useNamespaces({ hl7: 'urn:hl7-org:v3' });

/** Un caso della checklist, come lo usa il giro (D305). */
export interface AccreditationCaseSpec {
  id: number;
  name: string;
  expected: 'OK' | 'KO';
}

export interface SectionSpec {
  label: string;
  code: string;
}

// ---------------------------------------------------------------------------------------------
// I guasti dei casi KO del documento, per numero del caso nei documenti del Ministero (CT6…CT22).

interface Mutation {
  /** Il guasto, in parole. */
  change: string;
  /** Applica il guasto; false se il documento del programma non ha l'elemento da guastare. */
  apply(doc: Document): boolean;
  /** CT6: il codice fiscale in minuscolo anche nel token. */
  tokenPatient?: (fiscalCode: string) => string;
}

const nodes = (doc: Document, expr: string) => select(expr, doc) as Element[];
const section = (code: string) => `//hl7:section[hl7:code/@code='${code}']`;
const PATIENT = '/hl7:ClinicalDocument/hl7:recordTarget/hl7:patientRole';

function removeFirst(doc: Document, expr: string): boolean {
  const el = nodes(doc, expr)[0];
  if (!el) return false;
  el.parentNode!.removeChild(el);
  return true;
}

function removeAll(doc: Document, expr: string): boolean {
  const found = nodes(doc, expr);
  for (const el of found) el.parentNode!.removeChild(el);
  return found.length > 0;
}

function setFirst(doc: Document, expr: string, attr: string, value: (old: string) => string) {
  const el = nodes(doc, expr)[0];
  if (!el) return false;
  el.setAttribute(attr, value(el.getAttribute(attr) ?? ''));
  return true;
}

export const KO_MUTATIONS: Readonly<Record<number, Mutation>> = {
  6: {
    change: 'codice fiscale dell’assistito in minuscolo, nel CDA e nel token',
    apply: (d) =>
      setFirst(d, `${PATIENT}/hl7:id[@root='2.16.840.1.113883.2.9.4.3.2']`, 'extension', (cf) =>
        cf.toLowerCase(),
      ),
    tokenPatient: (cf) => cf.toLowerCase(),
  },
  8: {
    change: 'indirizzo dell’assistito senza il comune',
    apply: (d) => removeAll(d, `${PATIENT}/hl7:addr/hl7:city`),
  },
  9: {
    change: 'nome dell’assistito omesso (patient/name/given)',
    apply: (d) => removeAll(d, `${PATIENT}/hl7:patient/hl7:name/hl7:given`),
  },
  10: {
    change: 'sesso con un codice fuori dal dizionario (administrativeGenderCode)',
    apply: (d) =>
      setFirst(d, `${PATIENT}/hl7:patient/hl7:administrativeGenderCode`, 'code', () => 'X'),
  },
  11: {
    change: 'contatto di un familiare con il grado di parentela fuori dal dizionario',
    apply: (d) =>
      setFirst(
        d,
        '/hl7:ClinicalDocument/hl7:participant/hl7:associatedEntity/hl7:code',
        'code',
        () => 'XXX',
      ),
  },
  12: {
    change: 'problema della lista senza il codice (act/code)',
    apply: (d) => removeFirst(d, `${section('11450-4')}/hl7:entry/hl7:act/hl7:code`),
  },
  13: {
    change: 'stato funzionale del paziente senza dati',
    apply: (d) => removeAll(d, `${section('47420-5')}/hl7:entry`),
  },
  14: {
    change:
      'vaccinazione senza lo stato della somministrazione (substanceAdministration/statusCode)',
    apply: (d) =>
      removeFirst(d, `${section('11369-6')}//hl7:substanceAdministration/hl7:statusCode`),
  },
  15: {
    change: 'visite e ricoveri senza i dati',
    apply: (d) => removeAll(d, `${section('46240-8')}/hl7:entry`),
  },
  16: {
    change: 'terapia senza il periodo di somministrazione (substanceAdministration/effectiveTime)',
    apply: (d) => {
      const first = nodes(d, `${section('10160-0')}//hl7:substanceAdministration`)[0];
      if (!first) return false;
      return removeAll(
        d,
        `(${section('10160-0')}//hl7:substanceAdministration)[1]/hl7:effectiveTime`,
      );
    },
  },
  17: {
    change: 'familiare senza il grado di parentela (relatedSubject/code)',
    apply: (d) => removeFirst(d, `${section('10157-6')}//hl7:relatedSubject/hl7:code`),
  },
  18: {
    change: 'allergia senza il periodo in cui è attiva (act/effectiveTime)',
    apply: (d) => removeFirst(d, `${section('48765-2')}/hl7:entry/hl7:act/hl7:effectiveTime`),
  },
  19: {
    change: 'allergia senza l’agente (observation/participant)',
    apply: (d) => removeFirst(d, `${section('48765-2')}//hl7:observation/hl7:participant`),
  },
  20: {
    change: 'stato funzionale con un codice fuori dal sistema di codifica (observation/value)',
    apply: (d) =>
      setFirst(d, `${section('47420-5')}//hl7:observation/hl7:value`, 'code', () => 'XXX'),
  },
  21: {
    change: 'firma del responsabile con signatureCode diverso da «S»',
    apply: (d) =>
      setFirst(
        d,
        '/hl7:ClinicalDocument/hl7:legalAuthenticator/hl7:signatureCode',
        'code',
        () => 'X',
      ),
  },
  22: {
    change: 'documento senza il livello di riservatezza (confidentialityCode)',
    apply: (d) => removeFirst(d, '/hl7:ClinicalDocument/hl7:confidentialityCode'),
  },
};

/** Il documento con il guasto del caso, o null se il programma non scrive l'elemento da guastare. */
export function mutatedCda(xml: string, documentCase: number): string | null {
  const m = KO_MUTATIONS[documentCase];
  if (!m) throw new Error(`Nessun guasto per il caso ${documentCase}`);
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (!m.apply(doc)) return null;
  return new XMLSerializer().serializeToString(doc);
}

/** Le sezioni richieste che il documento non ha (dal codice della sezione). */
export function missingSections(xml: string, required: SectionSpec[]): SectionSpec[] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const present = new Set(
    (select('//hl7:section/hl7:code/@code', doc) as { value: string }[]).map((a) => a.value.trim()),
  );
  return required.filter((s) => !present.has(s.code));
}

// ---------------------------------------------------------------------------------------------
// Il giro dei casi.

export type CaseKind = 'document-ok' | 'document-ko' | 'token-ko' | 'timeout';

export interface CaseRun {
  id: number;
  name: string;
  expected: 'OK' | 'KO';
  kind: CaseKind;
  /** Numero del caso nei documenti del Ministero (CT…), per i casi del documento. */
  documentCase: number | null;
  /** Il programma produce il documento o la richiesta del caso. */
  produced: boolean;
  /** Il guasto del caso KO, in parole. */
  change: string | null;
  xml: string | null;
  /** Il PDF firmato mandato al simulatore. */
  pdf: Uint8Array | null;
  xsdErrors: string[];
  schematronErrors: string[];
  /** Esito del simulatore del Gateway. */
  gateway: FseResult | null;
  missingSections: SectionSpec[];
  /** In locale il caso va come la checklist si aspetta. */
  passed: boolean;
  /** In una riga, in italiano. */
  summary: string;
}

export interface AccreditationRunOptions {
  cases: AccreditationCaseSpec[];
  requiredSections: Record<string, SectionSpec[]>;
  /** Il Profilo del paziente di prova, con un codice fiscale della lista del Ministero. */
  input: PssCdaInput;
  caller: FseCaller;
  now?: () => Date;
}

const documentCaseOf = (name: string) => {
  const m = /_CT(\d+)(?:_KO)?$/.exec(name);
  return m ? Number(m[1]) : null;
};

function kindOf(c: AccreditationCaseSpec): CaseKind {
  if (/_TOKEN_JWT_/.test(c.name)) return 'token-ko';
  if (/_TIMEOUT$/.test(c.name)) return 'timeout';
  return c.expected === 'OK' ? 'document-ok' : 'document-ko';
}

/**
 * Il token di firma del programma («FSE-JWT-Signature», dove stanno i campi applicativi: 16.1,
 * tabella 55) con un campo cambiato, firmato di nuovo con lo stesso certificato.
 */
class TokenChangingTransport implements FseTransport {
  constructor(
    private readonly inner: FseTransport,
    private readonly credentials: FseCredentials,
    private readonly change: (claims: Record<string, unknown>) => void,
  ) {}

  get environment() {
    return this.inner.environment;
  }

  send(req: FseHttpRequest) {
    const original = req.headers['fse-jwt-signature'];
    const read = original ? readJwt(original) : null;
    if (!read?.ok) throw new Error('Token di firma del programma non leggibile');
    const claims = { ...read.parts.payload };
    this.change(claims);
    const token = signJwt(
      claims,
      createPrivateKey(this.credentials.signature.privateKeyPem),
      this.credentials.signature.der,
    );
    return this.inner.send({
      ...req,
      headers: { ...req.headers, 'fse-jwt-signature': token },
    });
  }
}

/** I campi del token che i casi KO del token cambiano (descrizioni della checklist). */
const TOKEN_CHANGES: {
  test: RegExp;
  change: string;
  apply: (c: Record<string, unknown>) => void;
}[] = [
  {
    test: /_TOKEN_JWT_CAMPO_PSS_KO$/,
    change: 'action_id valorizzato con «TEST», valore non ammesso',
    apply: (c) => {
      c.action_id = 'TEST';
    },
  },
  {
    test: /_TOKEN_JWT_PSS_KO$/,
    change: 'token senza il campo obbligatorio purpose_of_use',
    apply: (c) => {
      delete c.purpose_of_use;
    },
  },
];

let signer: ReturnType<typeof createTestCertificate> | null = null;

async function signedPdf(xml: string, at: Date): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]).drawText('Profilo Sanitario Sintetico (accreditamento, prova locale)', {
    x: 50,
    y: 780,
    size: 12,
    font: await doc.embedFont(StandardFonts.Helvetica),
  });
  const pdf = await withEmbeddedCda(await doc.save(), xml, at);
  const cert = (signer ??= createTestCertificate({ commonName: 'Firma di prova' }));
  return signPades(pdf, {
    certificateDer: cert.der,
    issuerAndSerialDer: cert.issuerAndSerialDer,
    key: privateKeyOf(cert),
    name: 'Firma di prova',
    reason: 'Profilo Sanitario Sintetico',
    at,
  });
}

const errorsOf = (r: { errors: { message: string }[] }) => r.errors.map((e) => e.message);

function describeGateway(r: FseResult): string {
  if (r.outcome === 'ok') return `il simulatore risponde ${r.status}`;
  if (r.outcome === 'problem') return `il simulatore risponde ${r.status} (${r.problem.type})`;
  return r.outcome === 'timeout' ? 'nessuna risposta in tempo' : 'Gateway non raggiungibile';
}

/** Esegue i casi in locale, uno dopo l'altro. */
export async function runPssAccreditation(options: AccreditationRunOptions): Promise<CaseRun[]> {
  const now = options.now ?? (() => new Date());
  const out: CaseRun[] = [];
  // Un simulatore per tutti i casi e uno che non risponde mai, per il timeout: i certificati
  // costano (chiavi RSA), e i casi non dipendono l'uno dall'altro.
  const gateways = new Map<boolean, { sim: SimulatedFseGateway; credentials: FseCredentials }>();
  const gatewayFor = (timeout: boolean) => {
    let g = gateways.get(timeout);
    if (!g) {
      const sim = new SimulatedFseGateway({
        now,
        ...(timeout ? { decide: () => 'timeout' as const } : {}),
      });
      g = { sim, credentials: sim.issueCredentials('Accreditamento in locale') };
      gateways.set(timeout, g);
    }
    return g;
  };
  for (const c of options.cases) {
    const kind = kindOf(c);
    const documentCase = documentCaseOf(c.name);
    const { sim, credentials } = gatewayFor(kind === 'timeout');
    const tokenChange =
      kind === 'token-ko' ? TOKEN_CHANGES.find((t) => t.test.test(c.name)) : undefined;
    const transport = tokenChange
      ? new TokenChangingTransport(sim, credentials, tokenChange.apply)
      : sim;
    const client = new FseGatewayClient(transport, credentials, now);

    let xml = buildPssCda(options.input);
    let patientCf = options.input.patient.fiscalCode;
    let change: string | null = tokenChange?.change ?? null;
    if (kind === 'document-ko') {
      const m = documentCase !== null ? KO_MUTATIONS[documentCase] : undefined;
      if (!m) throw new Error(`Caso ${c.id} (${c.name}): nessun guasto definito`);
      change = m.change;
      const mutated = mutatedCda(xml, documentCase!);
      if (mutated === null) {
        out.push({
          id: c.id,
          name: c.name,
          expected: c.expected,
          kind,
          documentCase,
          produced: false,
          change,
          xml: null,
          pdf: null,
          xsdErrors: [],
          schematronErrors: [],
          gateway: null,
          missingSections: [],
          passed: false,
          summary: `Non si può produrre: il programma non scrive l'elemento del caso (${change}).`,
        });
        continue;
      }
      xml = mutated;
      if (m.tokenPatient) patientCf = m.tokenPatient(patientCf);
    }
    if (kind === 'timeout') change = 'il Gateway non risponde in tempo';

    const at = now();
    const pdf = await signedPdf(xml, at);
    const xsdErrors = errorsOf(await validateCdaSchema(xml));
    const schematronErrors = errorsOf(pssSchematron().validate(xml));
    const gateway = await client.validate(
      options.caller,
      patientCf,
      pdf,
      'VALIDATION_FOR_ACCREDITAMENTO',
    );
    const required = options.requiredSections[String(c.id)] ?? [];
    const missing = kind === 'document-ok' ? missingSections(xml, required) : [];

    let passed: boolean;
    let summary: string;
    if (kind === 'document-ok') {
      passed =
        gateway.outcome === 'ok' &&
        xsdErrors.length === 0 &&
        schematronErrors.length === 0 &&
        missing.length === 0;
      summary = passed
        ? `Documento valido: XSD e schematron senza errori, ${describeGateway(gateway)}` +
          (required.length ? `, tutte le ${required.length} sezioni richieste.` : '.')
        : [
            xsdErrors.length ? `${xsdErrors.length} errori XSD` : null,
            schematronErrors.length ? `${schematronErrors.length} errori dello schematron` : null,
            gateway.outcome !== 'ok' ? describeGateway(gateway) : null,
            missing.length
              ? `mancano ${missing.length} sezioni su ${required.length}: ${missing.map((s) => s.label.replaceAll('_', ' ')).join(', ')}`
              : null,
          ]
            .filter(Boolean)
            .join('; ');
    } else if (kind === 'document-ko') {
      const found = [
        xsdErrors.length ? 'XSD' : null,
        schematronErrors.length ? 'schematron' : null,
        gateway.outcome === 'problem' ? `simulatore (${gateway.status})` : null,
      ].filter(Boolean);
      passed = found.length > 0;
      summary = passed
        ? `Guasto trovato: ${found.join(', ')}.`
        : 'Guasto non trovato dai controlli locali: lo troverebbe solo il Gateway.';
    } else if (kind === 'token-ko') {
      passed = gateway.outcome === 'problem' && gateway.status === 403;
      summary = `${change}: ${describeGateway(gateway)}.`;
    } else {
      passed = gateway.outcome === 'timeout';
      summary = `${describeGateway(gateway)}.`;
    }
    out.push({
      id: c.id,
      name: c.name,
      expected: c.expected,
      kind,
      documentCase,
      produced: true,
      change,
      xml,
      pdf,
      xsdErrors,
      schematronErrors,
      gateway,
      missingSections: missing,
      passed,
      summary,
    });
  }
  return out;
}
