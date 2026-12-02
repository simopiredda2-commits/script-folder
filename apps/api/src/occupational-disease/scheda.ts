import {
  art139Due,
  INSURED_KIND_LABELS,
  italianDate,
  municipalityAt,
  OCCUPATIONAL_DISEASE_DOCTOR_KIND,
  OCCUPATIONAL_DISEASE_LIST_LABELS,
  OCCUPATIONAL_DISEASE_TYPE_LABELS,
  occupationalDiseaseDeadline,
  WORK_SECTOR_LABELS,
  type OccupationalDiseaseInput,
  type OccupationalDiseaseStatus,
  type OccupationalEmployer,
  type WorkInjuryIssue,
} from '@mmg/domain';
import {
  addressText,
  day,
  phoneText,
  placeText,
  section,
  t,
  town,
  yesNo,
  type InailNames,
} from '../work-injury/printout';

/**
 * La scheda del certificato di malattia professionale per il servizio online dell'INAIL (D320):
 * i dati scritti nel programma, nell'ordine delle pagine del servizio (manuale «Certificati di
 * malattia professionale online» V1.1, § 4.1–4.5), con i nomi dei codici dalle tabelle
 * dell'INAIL. Righe «etichetta: valore»: nessuna formula scritta dal programma, fuori dal
 * promemoria della denuncia dell'art. 139, che cita le fonti.
 */

const month = (ym: string | null | undefined) =>
  /^\d{4}-\d{2}$/.test(t(ym)) ? `${t(ym).slice(5, 7)}/${t(ym).slice(0, 4)}` : t(ym);

function period(from: string | null | undefined, to: string | null | undefined) {
  return [day(from) ? `dal ${day(from)}` : '', day(to) ? `al ${day(to)}` : '']
    .filter(Boolean)
    .join(' ');
}

function employerRows(e: OccupationalEmployer | null | undefined, at: string, names: InailNames) {
  if (!e) return [];
  return [
    ['Cognome e nome o ragione sociale', t(e.name)],
    ['Periodo', period(e.from, e.to)],
    [
      'Sede',
      [
        [t(e.street), t(e.number)].filter(Boolean).join(' '),
        [t(e.postalCode), town(e.istatCode, at, names)].filter(Boolean).join(' '),
      ]
        .filter(Boolean)
        .join(', '),
    ],
    ['Settore lavorativo', e.sector ? WORK_SECTOR_LABELS[e.sector] : ''],
    ['Sotto-settore', t(e.subsector)],
    ['Attività lavorativa / mansione', t(e.task)],
  ] as [string, string][];
}

function prognosisRows(c: OccupationalDiseaseInput): [string, string][] {
  const p = c.prognosis;
  const dead = Boolean(t(c.deathDate));
  const kind =
    p?.kind === 'normal'
      ? 'Con prognosi'
      : p?.kind === 'reserved'
        ? 'Riservata'
        : p?.kind === 'absent'
          ? 'Senza prognosi'
          : '';
  const disability =
    p?.kind === 'normal'
      ? `sì, ${period(p.start, p.end).replace('al ', 'fino a tutto il ')}`
      : p?.kind === 'reserved'
        ? `sì${p.start ? `, dal ${day(p.start)}` : ''}`
        : p?.kind === 'absent'
          ? 'no'
          : '';
  return [
    ['La malattia ha causato la morte', dead ? `sì, il ${day(c.deathDate)}` : 'no'],
    ['Disposizione dell’autopsia', dead ? yesNo(c.autopsy ?? false) : ''],
    ['Prognosi', dead ? '' : kind],
    ['La malattia produce inabilità temporanea al lavoro', dead ? '' : disability],
    ['Eventuale data di abbandono del lavoro', day(c.leftWorkDate)],
  ];
}

/** Le righe della scheda, sezione per sezione. */
export function schedaParagraphs(
  c: OccupationalDiseaseInput,
  state: {
    status: OccupationalDiseaseStatus;
    protocol: string | null;
    sentOn: string | null;
    issues: WorkInjuryIssue[];
  },
  names: InailNames,
): string[] {
  const at = c.issueDate;
  const w = c.worker;
  const work = c.work;
  const out: string[] = [];
  if (state.status === 'draft' && state.issues.length)
    out.push(
      [
        'Da completare prima di compilare il servizio dell’INAIL',
        ...state.issues.map((i) => `– ${i.message}`),
      ].join('\n'),
    );
  out.push(
    section('Dati del certificato', [
      ['Tipo di certificato', OCCUPATIONAL_DISEASE_TYPE_LABELS[c.type]],
      ['Data del rilascio', day(c.issueDate)],
      ['Comune del rilascio', town(c.issueIstat, at, names)],
      [
        'Termine di invio',
        state.status === 'draft'
          ? `entro le 24 del ${day(occupationalDiseaseDeadline(c.issueDate))}`
          : '',
      ],
      ['Numero dell’INAIL', t(state.protocol)],
      ['Inviato all’INAIL il', day(state.sentOn)],
    ]),
    section('Dati del lavoratore', [
      ['Codice fiscale', t(w.fiscalCode)],
      ['Cognome e nome', `${t(w.lastName)} ${t(w.firstName)}`.trim()],
      ['Data di nascita', day(w.birthDate)],
      ['Data della morte', day(c.deathDate)],
      ['Sesso', w.sex === 'F' ? 'femminile' : 'maschile'],
      [
        'Cittadinanza',
        names.nation(t(w.citizenship).toUpperCase())?.citizenship ?? t(w.citizenship),
      ],
      ['Luogo di nascita', placeText(w.birthPlace, w.birthDate, names)],
      ['Residenza', addressText(w.residence, at, names)],
      ['Domicilio', addressText(w.domicile, at, names)],
      ['Telefono', phoneText(w.phone)],
      ['Cellulare', phoneText(w.mobile)],
      ['Email', t(w.email)],
      ['PEC', t(w.pec)],
    ]),
    section('Anamnesi lavorativa: ultimo datore di lavoro', [
      ['Attualmente in attività lavorativa', yesNo(work?.currentlyWorking)],
      [
        'Assicurato',
        work?.insuredKind
          ? [INSURED_KIND_LABELS[work.insuredKind], t(work.insuredOther)].filter(Boolean).join(': ')
          : '',
      ],
      ...employerRows(work?.last, at, names),
    ]),
  );
  const wp = work?.workplace;
  if (wp && (t(wp.istatCode) || t(wp.street)))
    out.push(
      section('Luogo di lavoro abituale', [
        [
          'Indirizzo',
          [
            [t(wp.street), t(wp.number)].filter(Boolean).join(' '),
            [t(wp.postalCode), town(wp.istatCode, at, names)].filter(Boolean).join(' '),
            t(wp.asl) ? `ASL ${t(wp.asl)}` : '',
          ]
            .filter(Boolean)
            .join(', '),
        ],
      ]),
    );
  out.push(
    section('Attività che ha presumibilmente causato la malattia', [
      [
        'Il datore attuale coincide con quello dell’attività che ha causato la malattia',
        yesNo(work?.lastIsCausing),
      ],
      ...(work && !work.lastIsCausing ? employerRows(work.causing, at, names) : []),
      [
        'Rischio (agente, lavorazione, esposizione)',
        [t(work?.risk), work?.riskList ? `lista ${work.riskList}` : ''].filter(Boolean).join(' — '),
      ],
      [
        'Attività svolta per conto del datore di lavoro presso altra azienda',
        work?.otherCompany
          ? [
              'sì',
              t(work.otherCompany.name),
              [t(work.otherCompany.postalCode), town(work.otherCompany.istatCode, at, names)]
                .filter(Boolean)
                .join(' '),
            ]
              .filter(Boolean)
              .join(', ')
          : work
            ? 'no'
            : '',
      ],
    ]),
  );
  (work?.previous ?? []).forEach((p, i) =>
    out.push(
      section(`Attività lavorativa precedente ${i + 1}`, [
        ['Periodo', [month(p.from), month(p.to)].filter(Boolean).join(' – ')],
        ['Datore di lavoro', t(p.employer)],
        ['Comune', t(p.town)],
        ['Settore e sotto-settore', t(p.sector)],
        ['Rischio', t(p.risk)],
        ['Attività lavorativa / mansione', t(p.task)],
      ]),
    ),
  );
  (c.diseases ?? []).forEach((d, i) =>
    out.push(
      section(
        c.diseases.length > 1 ? `Malattia professionale ${i + 1}` : 'Malattia professionale',
        [
          ['Nell’elenco dell’art. 139', d.inList ? 'sì' : 'no'],
          ['Lista', d.inList && d.list ? OCCUPATIONAL_DISEASE_LIST_LABELS[d.list] : ''],
          ['Codice identificativo', d.inList ? t(d.code) : ''],
          ['Malattia', t(d.description)],
          ['ICD-10', t(d.icd10)],
          ['Data della prima diagnosi', day(d.firstDiagnosisDate)],
        ],
      ),
    ),
  );
  const a = c.anamnesis ?? {};
  const invalidity = [
    a.civilInvalid ? 'invalido civile' : '',
    a.inpsInvalid ? 'invalido INPS' : '',
    t(a.otherInvalidity) ? `altro: ${t(a.otherInvalidity)}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  out.push(
    section('Prognosi', prognosisRows(c)),
    section('Anamnesi', [
      ['Anamnesi patologica remota', t(a.remote)],
      [
        'Postumi di altre lesioni o malattie pregresse',
        [yesNo(a.priorSequelae), t(a.priorSequelaeNotes)].filter(Boolean).join(': '),
      ],
      ['Invalidità riconosciute', invalidity],
      ['Anamnesi patologica prossima', t(a.recent)],
      ['Esame obiettivo', t(c.objectiveExam)],
      ['Accertamenti specialistici', t(c.specialistExams)],
      ['Terapia', t(c.therapy)],
      ['Si presume invalidità permanente', yesNo(c.permanentDisabilityPresumed)],
      ['Ricovero ospedaliero presso', t(c.hospital)],
      ['Osservazioni del medico', t(c.doctorNotes)],
    ]),
    section('Medico certificatore', [
      ['Cognome e nome', `${t(c.doctor.lastName)} ${t(c.doctor.firstName)}`.trim()],
      ['Codice fiscale', t(c.doctor.fiscalCode)],
      ['In qualità di', OCCUPATIONAL_DISEASE_DOCTOR_KIND],
    ]),
  );
  if (art139Due(c))
    out.push(
      'Denuncia dell’art. 139: con l’invio telematico il certificato vale come denuncia ai fini del Registro nazionale delle malattie causate dal lavoro (d.lgs. 151/2015, art. 21, c. 3). Resta l’obbligo del medico di mandare la denuncia/segnalazione all’ASL e all’Ispettorato del lavoro (circolare INAIL n. 10 del 2016, § 6): il servizio dell’INAIL la dà da scaricare dopo l’invio (modello 92 bis).',
    );
  return out;
}

/** Il comune del rilascio in parole, per «luogo e data». */
export function issuePlace(c: OccupationalDiseaseInput, names: InailNames): string {
  const rows = names.municipalities(t(c.issueIstat));
  return (municipalityAt(rows, c.issueDate) ?? rows[0])?.name ?? '';
}

/** La data del rilascio in parole (per i nomi dei file). */
export const issueDateText = (c: OccupationalDiseaseInput) => italianDate(c.issueDate);
