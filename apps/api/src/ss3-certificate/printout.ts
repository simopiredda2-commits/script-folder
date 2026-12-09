import {
  italianDate,
  romeDateTime,
  SS3_TEXTS,
  type Ss3CertificateInput,
  type Ss3CertificateStatus,
  type WorkInjuryIssue,
} from '@mmg/domain';
import { day, section, t } from '../work-injury/printout';

/**
 * La scheda del certificato mod. SS3 (D428): i dati nell'ordine del servizio online dell'INPS
 * (manuale «NuovoCertSS3» del 22/10/2026), righe «etichetta: valore», da ricopiare nel servizio.
 * Non è il certificato: il certificato, con l'attestato e il numero, è quello che il medico stampa
 * dal servizio dell'INPS dopo l'invio e consegna al paziente.
 */

export interface Ss3CertificateState {
  status: Ss3CertificateStatus;
  /** Per una bozza: i problemi e gli avvisi ancora aperti. */
  problems: WorkInjuryIssue[];
  warnings: WorkInjuryIssue[];
  /** L'invio, con il giorno entro cui il paziente presenta la domanda. */
  sent: { at: Date; number: string; deadline: string } | null;
}

/** I paragrafi della scheda: lo stato in testa, poi le parti del servizio dell'INPS. */
export function ss3Paragraphs(c: Ss3CertificateInput, s: Ss3CertificateState): string[] {
  const head: string[] = [];
  if (s.status === 'draft' && s.problems.length)
    head.push(
      ['Da completare prima dell’invio:', ...s.problems.map((i) => `– ${i.message}`)].join('\n'),
    );
  if (s.status === 'draft' && s.warnings.length)
    head.push(['Da guardare:', ...s.warnings.map((i) => `– ${i.message}`)].join('\n'));
  if (s.sent)
    head.push(
      section('Invio all’INPS', [
        ['Numero del certificato', s.sent.number],
        ['Inviato il', romeDateTime(s.sent.at)],
        ['Domanda all’INPS, con il numero del certificato, entro', italianDate(s.sent.deadline)],
      ]),
    );
  const p = c.patient;
  const doc = p.document;
  const d = c.doctor;
  return [
    ...head,
    section('Dati del paziente', [
      ['Cognome', t(p.lastName)],
      ['Nome', t(p.firstName)],
      ['Codice fiscale', t(p.fiscalCode)],
      ['Sesso', t(p.sex)],
      ['Data di nascita', day(p.birthDate)],
      ['Luogo di nascita', t(p.birthPlace)],
    ]),
    section('Documento di riconoscimento', [
      ['Documento', t(doc.kind)],
      ['Numero', t(doc.number)],
      ['Rilasciato da', t(doc.issuedBy)],
      ['Data di rilascio', day(doc.issuedOn)],
    ]),
    section(
      'Dati del certificato',
      SS3_TEXTS.map(([key, label]) => [label, t(c[key])] as [string, string]),
    ),
    section('Medico certificatore', [
      ['Cognome', t(d.lastName)],
      ['Nome', t(d.firstName)],
      ['Numero di iscrizione all’ordine provinciale dei medici', t(d.orderNumber)],
      ['Luogo', t(d.place)],
      ['Data', day(d.date)],
    ]),
  ];
}
