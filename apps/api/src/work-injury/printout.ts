import {
  INAIL_ITALY,
  italianDate,
  municipalityAt,
  WORK_INJURY_TYPE_LABELS,
  workInjuryPrognosisDays,
  type InailMunicipality,
  type WorkInjuryAddress,
  type WorkInjuryInput,
  type WorkInjuryPhone,
  type WorkInjuryPlace,
  type WorkInjuryPrognosis,
} from '@mmg/domain';

/**
 * Le stampe del certificato di infortunio per il lavoratore (D318). Il medico gli dà il
 * certificato con il numero identificativo, la data di emissione e i giorni di prognosi (circolare
 * INAIL n. 10 del 2016, § 9); il lavoratore dà al datore di lavoro questi tre dati (§ 10), e il
 * foglio per il datore li porta senza la diagnosi. Sono i dati del certificato in righe, con i
 * nomi dei codici dalle tabelle dell'INAIL: nessuna formula scritta dal programma.
 */

/** I nomi dei codici delle tabelle dell'INAIL; senza tabelle si scrive il codice. */
export interface InailNames {
  /** I periodi del comune con quel codice ISTAT. */
  municipalities(istat: string): readonly InailMunicipality[];
  nation(code: string): { nation: string; citizenship: string | null } | undefined;
}

export const NO_NAMES: InailNames = { municipalities: () => [], nation: () => undefined };

/** La prognosi in parole, con i giorni quando c'è un periodo. */
export function prognosisText(p: WorkInjuryPrognosis | null | undefined): string {
  switch (p?.kind) {
    case 'normal': {
      if (!p.start || !p.end) return 'periodo non completo';
      const days = workInjuryPrognosisDays(p.start, p.end);
      return `${days} ${days === 1 ? 'giorno' : 'giorni'}, dal ${italianDate(p.start)} al ${italianDate(p.end)}`;
    }
    case 'absent':
      return 'assenza di prognosi';
    case 'reserved':
      return p.start ? `prognosi riservata, dal ${italianDate(p.start)}` : 'prognosi riservata';
    default:
      return 'nessuna prognosi';
  }
}

export const t = (s: string | null | undefined) => s?.trim() ?? '';
export const yesNo = (v: boolean | null | undefined) =>
  v === true ? 'sì' : v === false ? 'no' : '';
export const day = (iso: string | null | undefined) => (t(iso) ? italianDate(t(iso)) : '');

/** Il comune valido alla data (o il periodo più recente), con la provincia; altrimenti il codice. */
export function town(istat: string | null | undefined, at: string, names: InailNames): string {
  const code = t(istat);
  if (!code) return '';
  const rows = names.municipalities(code);
  const m =
    municipalityAt(rows, at) ?? [...rows].sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];
  return m ? `${m.name}${m.provinceAbbr ? ` (${m.provinceAbbr})` : ''}` : `comune ISTAT ${code}`;
}

export function placeText(
  p: WorkInjuryPlace | null | undefined,
  at: string,
  names: InailNames,
): string {
  const nation = t(p?.nation).toUpperCase();
  if (!nation) return '';
  if (nation === INAIL_ITALY) return town(p?.istatCode, at, names);
  return [t(p?.foreignTown), names.nation(nation)?.nation ?? nation].filter(Boolean).join(', ');
}

export function addressText(
  a: WorkInjuryAddress | null | undefined,
  at: string,
  names: InailNames,
) {
  if (!a) return '';
  const street = [t(a.street), t(a.number)].filter(Boolean).join(' ');
  const where = [t(a.postalCode), placeText(a.place, at, names)].filter(Boolean).join(' ');
  return [street, where, t(a.asl) ? `ASL ${t(a.asl)}` : ''].filter(Boolean).join(', ');
}

export const phoneText = (p: WorkInjuryPhone | null | undefined) =>
  p && t(p.number) ? `+${t(p.prefix)} ${t(p.number)}` : '';

/** Un gruppo di righe: il titolo, poi «etichetta: valore» per i valori che ci sono. */
export function section(title: string, rows: [string, string][]): string {
  return [title, ...rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`)].join('\n');
}

/** Le righe che il lavoratore dà al datore di lavoro: identificativo, rilascio, prognosi. */
function essentials(c: WorkInjuryInput): [string, string][] {
  return [
    ['Numero identificativo del certificato', c.identifier],
    ['Data di rilascio', italianDate(c.visitDate)],
    ['Giorni di prognosi', prognosisText(c.prognosis)],
  ];
}

const doctorText = (c: WorkInjuryInput) =>
  [`${t(c.doctor.firstName)} ${t(c.doctor.lastName)}`.trim(), t(c.doctor.fiscalCode)]
    .filter(Boolean)
    .join(', codice fiscale ');

/** La copia del certificato per il lavoratore: tutti i dati scritti, con i tre dati in testa. */
export function workerCopyParagraphs(
  c: WorkInjuryInput,
  sent: { protocol: string | null; sentOn: string | null },
  names: InailNames,
): string[] {
  const w = c.worker;
  const e = c.event;
  const emp = c.employer ?? {};
  const now = c.visitDate;
  const event = c.infectiousDisease ? 'Data di manifestazione della malattia' : 'Data dell’evento';
  return [
    section('Dati del certificato', [
      ...essentials(c),
      ['Tipo di certificato', WORK_INJURY_TYPE_LABELS[c.type]],
      ['Comune della visita', town(c.visitIstat, now, names)],
      ['Protocollo dell’INAIL', t(sent.protocol)],
      ['Inviato all’INAIL il', day(sent.sentOn)],
      ['Medico certificatore', doctorText(c)],
    ]),
    section('Lavoratore', [
      ['Cognome e nome', `${t(w.lastName)} ${t(w.firstName)}`.trim()],
      ['Codice fiscale', t(w.fiscalCode)],
      ['Sesso', w.sex === 'F' ? 'femminile' : 'maschile'],
      ['Data di nascita', day(w.birthDate)],
      ['Luogo di nascita', placeText(w.birthPlace, w.birthDate, names)],
      [
        'Cittadinanza',
        names.nation(t(w.citizenship).toUpperCase())?.citizenship ?? t(w.citizenship),
      ],
      ['Residenza', addressText(w.residence, now, names)],
      ['Domicilio', addressText(w.domicile, now, names)],
      [
        'Domicilio per le cure',
        [addressText(w.careDomicile, now, names), t(w.careDomicile?.careOf)]
          .filter(Boolean)
          .join(', presso '),
      ],
      ['Telefono', phoneText(w.phone)],
      ['Cellulare', phoneText(w.mobile)],
      ['Email', t(w.email)],
      ['PEC', t(w.pec)],
    ]),
    section('Evento, come dichiarato dal lavoratore', [
      [event, [day(e.date), t(e.time) ? `ore ${t(e.time)}` : ''].filter(Boolean).join(', ')],
      ['Luogo', t(e.place)],
      ['Comune', placeText(e.location, e.date || now, names)],
      ['Indirizzo', [t(e.street), t(e.number)].filter(Boolean).join(' ')],
      [
        'Abbandono del lavoro',
        [day(e.leftWorkDate), t(e.leftWorkTime) ? `ore ${t(e.leftWorkTime)}` : '']
          .filter(Boolean)
          .join(', '),
      ],
      ['Cause e circostanze', t(e.causes)],
      ['Accertamenti eseguiti', t(e.examsDone)],
    ]),
    section('Dati sanitari', [
      ['Malattia infettiva', yesNo(c.infectiousDisease)],
      ['Esame obiettivo', t(c.objectiveExam)],
      ['Diagnosi', t(c.diagnosis)],
      ['Prognosi', prognosisText(c.prognosis)],
      ['Prescrizioni', t(c.prescriptions)],
      ['Osservazioni del medico', t(c.doctorNotes)],
      [
        'Esiti di lesioni o malattie precedenti',
        [yesNo(c.priorInjuries), t(c.priorInjuriesNotes)].filter(Boolean).join(': '),
      ],
      [
        'Invalidità già riconosciute',
        [yesNo(c.recognizedDisabilities), t(c.recognizedDisabilitiesNotes)]
          .filter(Boolean)
          .join(': '),
      ],
      ['Ricoverato', [yesNo(c.hospitalized), t(c.hospital)].filter(Boolean).join(': ')],
      ['Data del decesso', day(c.deathDate)],
      ['Autopsia giudiziaria', t(c.deathDate) ? yesNo(c.judicialAutopsy) : ''],
      ['Riscontro diagnostico', t(c.deathDate) ? yesNo(c.diagnosticFinding) : ''],
    ]),
    section('Rapporto di lavoro', [
      ['Datore di lavoro', t(emp.name)],
      [
        'Sede',
        [
          [t(emp.street), t(emp.number)].filter(Boolean).join(' '),
          [t(emp.postalCode), town(emp.istatCode, now, names)].filter(Boolean).join(' '),
          t(emp.asl) ? `ASL ${t(emp.asl)}` : '',
        ]
          .filter(Boolean)
          .join(', '),
      ],
      ['Mansione', t(emp.task)],
    ]),
    'Al datore di lavoro il lavoratore dà il numero identificativo del certificato, la data di rilascio e i giorni di prognosi (circolare INAIL n. 10 del 2016).',
  ];
}

/** Il foglio per il datore di lavoro: chi, identificativo, rilascio e prognosi, senza diagnosi. */
export function employerSlipParagraphs(c: WorkInjuryInput): string[] {
  const w = c.worker;
  return [
    section('Lavoratore', [
      ['Cognome e nome', `${t(w.lastName)} ${t(w.firstName)}`.trim()],
      ['Codice fiscale', t(w.fiscalCode)],
    ]),
    section('Certificato medico di infortunio', [
      ...essentials(c),
      ['Medico certificatore', `${t(c.doctor.firstName)} ${t(c.doctor.lastName)}`.trim()],
    ]),
  ];
}

/** Il comune della visita in parole, per «luogo e data». */
export function visitPlace(c: WorkInjuryInput, names: InailNames): string {
  const rows = names.municipalities(t(c.visitIstat));
  return (municipalityAt(rows, c.visitDate) ?? rows[0])?.name ?? '';
}
