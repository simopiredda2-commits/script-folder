import { useState } from 'react';
import { Link } from 'react-router';
import { comma } from '../lib/clinical';
import { ageText, date, maskedFiscalCode } from '../lib/format';
import type { Patient, Summary } from '../pages/RecordPage';

/** Lo stato del paziente in parole, come nella fascia della cartella e nell'elenco dei pazienti. */
export const PATIENT_STATUS: Record<string, string> = {
  active: 'in carico',
  revoked: 'revocato',
  deceased: 'deceduto',
  temporary: 'temporaneo',
};

/** I problemi attivi mostrati nella fascia; gli altri si contano e si aprono nei problemi. */
export const FACT_PROBLEMS = 6;

/**
 * I dati del paziente sempre in vista: età, sesso, nascita, codice fiscale (mascherato), stato; poi
 * allergie, esenzioni e problemi attivi. Le esenzioni sono quelle in corso, con la descrizione del
 * catalogo e la scadenza (D244); se il servizio non le distingue, tutte, come prima. I problemi
 * sono quelli in corso, con lo stato se non è «attivo» (D313, F1.3 della Lombardia). Il gruppo
 * sanguigno è l'ultimo registrato fra gli esami (D420); le DAT sono l'ultima dichiarazione
 * registrata, con il fiduciario (D421); la TAO l'ultimo controllo, con il prossimo (D422). In fondo chi rappresenta il paziente oggi e chi lo assiste,
 * con il telefono (D316, D421): anche per chi non legge il riepilogo clinico, perché è un dato
 * dell'anagrafica.
 */
export function PatientFacts({
  patient,
  summary,
  withName = false,
}: {
  patient: Patient;
  summary?: Summary | null;
  /** Nella fascia della cartella (D244) il nome apre la riga, piccolo come i dati. */
  withName?: boolean;
}) {
  const [showCf, setShowCf] = useState(false);
  const exemptions =
    summary?.esenzioniInCorso ??
    summary?.esenzioni.map((e) => ({ codice: e.codice, descrizione: null, al: e.al })) ??
    [];
  const problems = summary?.problemiAttivi ?? [];
  const otherProblems = problems.length - FACT_PROBLEMS;
  const representatives = patient.rappresentanti ?? [];
  // Chi assiste (D421): chi rappresenta anche il paziente resta in una pillola sola.
  const caregivers = patient.assistenti ?? [];
  const caregiverIds = new Set(caregivers.map((c) => c.id));
  const otherCaregivers = caregivers.filter((c) => !representatives.some((r) => r.id === c.id));
  const dat = summary?.dat;
  const tao = summary?.tao;
  const fiduciary = [dat?.fiduciarioNome, dat?.fiduciarioCognome].filter(Boolean).join(' ');
  return (
    <div className="testata-paziente">
      <p className="testata-dati">
        {withName && (
          <strong className="testata-nome">
            {patient.firstName} {patient.lastName}
          </strong>
        )}
        <span>{ageText(patient.birthDate)}</span>
        <span>{patient.sex === 'F' ? 'donna' : 'uomo'}</span>
        <span>
          {patient.sex === 'F' ? 'Nata' : 'Nato'} il {date(patient.birthDate)}
        </span>
        <span className="codice">
          {showCf ? patient.fiscalCode : maskedFiscalCode(patient.fiscalCode)}
        </span>
        <button
          type="button"
          className="pulsante pulsante-piatto"
          onClick={() => setShowCf((v) => !v)}
          aria-pressed={showCf}
        >
          {showCf ? 'Nascondi il codice fiscale' : 'Mostra il codice fiscale'}
        </button>
        {summary?.gruppoSanguigno && (
          <span title={`Esame del ${date(summary.gruppoSanguigno.data)}`}>
            Gruppo {summary.gruppoSanguigno.valore}
          </span>
        )}
        {patient.status !== 'active' && (
          <span className="etichetta">
            {PATIENT_STATUS[patient.status] ?? patient.status}
            {patient.status === 'deceased' && patient.deceasedOn
              ? ` il ${date(patient.deceasedOn)}`
              : ''}
          </span>
        )}
      </p>
      {(summary || representatives.length > 0 || caregivers.length > 0) && (
        <ul className="testata-avvisi" aria-label="In evidenza">
          {summary?.allergie.map((a) => (
            <li key={a.sostanza} className="pillola pillola-pericolo">
              Allergia: {a.sostanza}
            </li>
          ))}
          {exemptions.map((e) => (
            <li key={e.codice} className="pillola pillola-esenzione">
              Esenzione {e.codice}
              {e.descrizione && <span className="pillola-testo">: {e.descrizione}</span>}
              {e.al ? ` fino al ${date(e.al)}` : ''}
            </li>
          ))}
          {problems.slice(0, FACT_PROBLEMS).map((pr) => (
            <li key={pr.id} className="pillola pillola-problema" title={pr.descrizione}>
              <span className="visivamente-nascosto">Problema: </span>
              {pr.descrizione}
              {pr.stato !== 'attivo' && ` (${pr.statoNome.toLowerCase()})`}
            </li>
          ))}
          {otherProblems > 0 && (
            <li className="pillola pillola-problema">
              <Link to={`/pazienti/${patient.id}/voci?tipo=problema`}>
                {otherProblems === 1 ? 'un altro problema' : `altri ${otherProblems} problemi`}
              </Link>
            </li>
          )}
          {dat && (
            <li
              className="pillola pillola-dat"
              title={dat.reperibili ? `Si trovano: ${dat.reperibili}` : undefined}
            >
              <Link to={`/pazienti/${patient.id}/voci?tipo=dat`}>
                <abbr title="Disposizioni anticipate di trattamento">DAT</abbr>{' '}
                {dat.atto === 'revocate'
                  ? `revocate il ${date(dat.data)}`
                  : `del ${date(dat.data)}`}
              </Link>
              {dat.atto !== 'revocate' && fiduciary && (
                <span className="pillola-testo">
                  {' '}
                  · fiduciario {fiduciary}
                  {dat.fiduciarioTelefono && ` · ${dat.fiduciarioTelefono}`}
                </span>
              )}
            </li>
          )}
          {tao && (
            <li
              className="pillola pillola-tao"
              title={`${tao.farmaco}: controllo del ${date(tao.data)}`}
            >
              <Link to={`/pazienti/${patient.id}/tao`}>
                <abbr title="Terapia anticoagulante orale">TAO</abbr> INR {comma(tao.inr)} del{' '}
                {date(tao.data)}
              </Link>
              <span className="pillola-testo">
                {' '}
                · prossimo controllo il {date(tao.prossimoControllo)}
              </span>
            </li>
          )}
          {representatives.map((r) => (
            <li key={r.id} className="pillola pillola-rappresentante" title={r.perche}>
              Rappresentante: {r.etichetta}
              {caregiverIds.has(r.id) && (
                <span className="pillola-testo">, assiste il paziente</span>
              )}
              {r.telefono && <span className="pillola-testo"> · {r.telefono}</span>}
            </li>
          ))}
          {otherCaregivers.map((c) => (
            <li key={`assiste-${c.id}`} className="pillola pillola-assistente">
              Assiste il paziente: {c.etichetta}
              {c.telefono && <span className="pillola-testo"> · {c.telefono}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
