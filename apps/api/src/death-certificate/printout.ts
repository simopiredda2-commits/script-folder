import {
  CERTIFIER_ROLES,
  choicesFor,
  DEATH_PLACES,
  EVENT_PLACES,
  INFANT_AGE_UNIT_CODES,
  INFANT_PEDESTRIAN_LABEL,
  INJURY_MANNERS,
  italianDate,
  PREGNANCY_STATES,
  romeDateTime,
  VICTIM_ROLES,
  type DeathCause,
  type DeathCertificateInput,
  type DeathCertificateStatus,
  type DeathForm,
  type WorkInjuryIssue,
} from '@mmg/domain';
import { day, section, t } from '../work-injury/printout';

/**
 * I dati della parte A della scheda di morte (D430), nell'ordine del modello dell'ISTAT D4 o
 * D4bis (edizione 2026), con il codice della casella da segnare accanto a ogni scelta: righe
 * «etichetta: valore», da ricopiare in stampatello sul modello di carta. Le cause sono in
 * maiuscolo, come nelle istruzioni. Non è il modello: il modello è quello di carta copiativa, che
 * il medico firma e timbra.
 */

export interface DeathCertificateState {
  status: DeathCertificateStatus;
  form: DeathForm | null;
  ageYears: number | null;
  /** Per una bozza: i problemi e gli avvisi ancora aperti. */
  problems: WorkInjuryIssue[];
  warnings: WorkInjuryIssue[];
  /** Le 24 ore dall'accertamento. */
  deadline: string | null;
  delivered: { at: Date; to: string } | null;
  aslNotices: { il: string; testo: string }[];
}

const upper = (s: string | null | undefined) => t(s).toLocaleUpperCase('it');

/** La scelta con il codice della casella: «1 – Abitazione». */
function choice(
  list: readonly { code: string; label: string }[],
  code: string | null,
  other?: string | null,
): string {
  const c = list.find((x) => x.code === code);
  if (!c) return '';
  return `${c.code} – ${c.label}${c.code === '9' && t(other) ? `: ${upper(other)}` : ''}`;
}

const yesNo = (v: boolean | null) => (v === true ? '1 – Sì' : v === false ? '2 – No' : '');

/** Una riga del quesito 4: la causa in maiuscolo e il tempo. */
function causeLine(r: DeathCause): string {
  if (!t(r.text) && r.duration === null) return '';
  const time = r.duration !== null && r.unit ? ` – ${r.duration} ${r.unit}` : '';
  return `${upper(r.text)}${time}`;
}

/** I paragrafi: lo stato in testa, poi i quesiti della parte A. */
export function deathCertificateParagraphs(
  c: DeathCertificateInput,
  s: DeathCertificateState,
): string[] {
  const head: string[] = [];
  head.push(
    s.form === 'D4bis'
      ? 'Modello ISTAT D4bis, edizione 2026: scheda di morte nel 1° anno di vita.'
      : s.form === 'D4'
        ? 'Modello ISTAT D4, edizione 2026: scheda di morte oltre il 1° anno di vita.'
        : 'Il modello (D4 o D4bis) si sceglie con la data di nascita e quella del decesso.',
  );
  if (s.status === 'draft' && s.deadline)
    head.push(
      `Da consegnare al comune entro il ${romeDateTime(s.deadline)}: 24 ore dall’accertamento del decesso (DPR 285/1990, art. 1, c. 6).`,
    );
  if (s.status === 'draft' && s.problems.length)
    head.push(
      ['Da completare prima della consegna:', ...s.problems.map((i) => `– ${i.message}`)].join(
        '\n',
      ),
    );
  if (s.status === 'draft' && s.warnings.length)
    head.push(['Da guardare:', ...s.warnings.map((i) => `– ${i.message}`)].join('\n'));
  if (s.delivered)
    head.push(
      section('Consegna', [
        ['Consegnata il', romeDateTime(s.delivered.at)],
        ['A', s.delivered.to],
      ]),
    );
  if (s.aslNotices.length)
    head.push(
      [
        'Comunicazioni all’ASL dopo la consegna:',
        ...s.aslNotices.map((n) => `– ${italianDate(n.il)}: ${n.testo}`),
      ].join('\n'),
    );

  const d = c.deceased;
  const form = s.form ?? 'D4';
  const age =
    s.form === 'D4' && s.ageYears !== null
      ? `${s.ageYears} anni`
      : s.form === 'D4bis' && c.infantAge.unit && c.infantAge.value !== null
        ? `${c.infantAge.value} – casella ${INFANT_AGE_UNIT_CODES[c.infantAge.unit]} (${c.infantAge.unit})`
        : '';
  const p = c.place;
  const out = [
    ...head,
    section('Parte A, a cura del medico', [
      ['Sesso', d.sex === 'M' ? 'Maschio' : d.sex === 'F' ? 'Femmina' : ''],
      ['Cognome e nome della persona defunta', upper(`${t(d.lastName)} ${t(d.firstName)}`)],
      ['Età compiuta', age],
      ['Data di nascita', day(d.birthDate)],
      ['Data del decesso', day(c.deathDate)],
      ['Accertamento del decesso', c.ascertainedAt ? romeDateTime(c.ascertainedAt) : ''],
    ]),
    section('1. Luogo del decesso', [
      ['Luogo', choice(choicesFor(DEATH_PLACES, form), p.code, p.other)],
      ['Comune', upper(p.municipality)],
      ['Provincia', upper(p.province)],
      ['Codice ASL', t(p.aslCode)],
    ]),
    section('2. Riscontro diagnostico', [['È stato richiesto?', yesNo(c.diagnosticCheck)]]),
  ];
  if (s.form === 'D4' && c.pregnancy)
    out.push(
      section('3. Stato di gravidanza della deceduta negli ultimi 12 mesi di vita', [
        ['Risposta', choice(PREGNANCY_STATES, c.pregnancy)],
      ]),
    );
  if (s.form === 'D4bis') {
    const i = c.infant;
    const n = (v: number | null, unit = '') => (v === null ? '' : `${v}${unit}`);
    out.push(
      section('3. Informazioni rilevanti', [
        ['Peso alla nascita', n(i.birthWeightGrams, ' grammi')],
        ['Età gestazionale alla nascita', n(i.gestationalWeeks, ' settimane')],
        ['Parità', n(i.parity)],
        ['Età della madre', n(i.motherAge, ' anni')],
      ]),
    );
  }
  const seq = c.sequence.map((r, k) => [`Riga ${k + 1}`, causeLine(r)] as [string, string]);
  out.push(section('4. Parte I – sequenza che ha condotto a morte (riga 1: causa iniziale)', seq));
  const others = c.contributing.map((r, k) => [`${k + 1}`, causeLine(r)] as [string, string]);
  if (others.some(([, v]) => v))
    out.push(section('4. Parte II – altri stati morbosi rilevanti', others));

  const j = c.injury;
  if (j.present) {
    const roles = choicesFor(VICTIM_ROLES, form).map((r) =>
      form === 'D4bis' && r.code === '1' ? { ...r, label: INFANT_PEDESTRIAN_LABEL } : r,
    );
    out.push(
      section('Quesiti da 5 a 9: traumatismo o avvelenamento', [
        [form === 'D4bis' ? '5. Circostanza' : '5. Evento', upper(j.event)],
        ['6. Modalità', choice(choicesFor(INJURY_MANNERS, form), j.manner)],
        ['6.1 Infortunio sul lavoro', form === 'D4' && j.manner === '1' ? yesNo(j.atWork) : ''],
        ['7.1 Mezzo di trasporto della vittima', j.transport ? upper(j.vehicle) : ''],
        ['7.2 Ruolo della vittima', j.transport ? choice(roles, j.role) : ''],
        ['7.3 Tipo di incidente', j.transport ? upper(j.accidentType) : ''],
        [
          '7.4 Oggetto dello scontro o veicolo dell’investimento',
          j.transport ? upper(j.counterpart) : '',
        ],
        [
          '8. Data dell’evento',
          [day(j.date), t(j.time) ? `ore ${t(j.time)}` : ''].filter(Boolean).join(', '),
        ],
        ['9. Luogo dell’evento', choice(EVENT_PLACES, j.placeCode, j.placeOther)],
      ]),
    );
  } else if (j.present === false) out.push('Quesiti da 5 a 9: nessun traumatismo o avvelenamento.');

  const m = c.doctor;
  out.push(
    section('Chi compila', [
      ['Nome e cognome', upper(`${t(m.firstName)} ${t(m.lastName)}`)],
      ['Qualifica', choice(CERTIFIER_ROLES, m.role)],
      ['Telefono', t(m.phone)],
      ['Data', day(m.date)],
    ]),
  );
  out.push('Firma e timbro sul modello di carta (timbrare anche la copia per l’ASL).');
  return out;
}
