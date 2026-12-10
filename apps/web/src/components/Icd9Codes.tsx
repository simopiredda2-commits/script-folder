import { DISABILITY_ICD9_MAX, type DisabilityIcd9 } from '@mmg/domain/disability-certificate';
import { useState } from 'react';
import type { ProblemCode } from '../lib/disability-certificate';
import { DiagnosisSearch } from './DiagnosisSearch';
import { Icon } from './Icon';

/**
 * I codici ICD-9-CM di un certificato introduttivo (D427, D436): cercati nel catalogo in uso o
 * scritti, al più `max`, o presi dai problemi attivi del paziente (D437). Il servizio rimette la
 * descrizione del catalogo al salvataggio.
 */
export function Icd9Codes({
  id,
  legend,
  searchLabel = 'Cerca il codice nel catalogo ICD-9-CM',
  codes,
  max = DISABILITY_ICD9_MAX,
  fromProblems = [],
  onChange,
}: {
  id: string;
  legend: string;
  searchLabel?: string;
  codes: DisabilityIcd9[];
  max?: number;
  /** I problemi attivi del paziente con il codice ICD-9-CM. */
  fromProblems?: ProblemCode[];
  onChange: (codes: DisabilityIcd9[]) => void;
}) {
  const [code, setCode] = useState('');
  const full = codes.length >= max;
  const problems = fromProblems.filter((x) => !codes.some((y) => y.code === x.codice));

  function add(value: string, description: string | null) {
    const v = value.trim().toUpperCase();
    if (!v || full || codes.some((x) => x.code === v)) return;
    onChange([...codes, { code: v, description }]);
  }

  return (
    <fieldset>
      <legend>{legend}</legend>
      {codes.length === 0 ? (
        <p className="tenue">Nessun codice.</p>
      ) : (
        <ul className="elenco-semplice">
          {codes.map((x) => (
            <li key={x.code}>
              <span className="codice">{x.code}</span> {x.description ?? ''}{' '}
              <button
                type="button"
                className="pulsante pulsante-piatto"
                aria-label={`Togli il codice ${x.code}`}
                onClick={() => onChange(codes.filter((y) => y.code !== x.code))}
              >
                <Icon name="annulla" /> <span>Togli</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!full && problems.length > 0 && (
        <div>
          <p className="aiuto">Dai problemi attivi del paziente:</p>
          <ul className="elenco-semplice">
            {problems.map((x) => (
              <li key={x.codice}>
                <button
                  type="button"
                  className="pulsante pulsante-piatto"
                  onClick={() => add(x.codice, x.descrizione)}
                >
                  <Icon name="aggiungi" />{' '}
                  <span>
                    Aggiungi <span className="codice">{x.codice}</span> · {x.problema}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!full && (
        <>
          <DiagnosisSearch label={searchLabel} onPick={(d) => add(d.code, d.description)} />
          <div className="campo campo-stretto">
            <label htmlFor={id}>Oppure scrivi il codice</label>
            <div className="campo-con-pulsante">
              <input
                id={id}
                value={code}
                maxLength={10}
                onChange={(ev) => setCode(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter') {
                    ev.preventDefault();
                    add(code, null);
                    setCode('');
                  }
                }}
              />
              <button
                type="button"
                className="pulsante"
                disabled={!code.trim()}
                onClick={() => {
                  add(code, null);
                  setCode('');
                }}
              >
                <Icon name="aggiungi" /> <span>Aggiungi il codice</span>
              </button>
            </div>
          </div>
        </>
      )}
    </fieldset>
  );
}
