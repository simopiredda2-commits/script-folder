import { useId, useState } from 'react';
import { query } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useDebounced } from '../pages/PrescriptionEditor';
import { DataVersions, ErrorMessage, Notice, type DatasetVersion } from './common';
import { Icon } from './Icon';

/** Le classificazioni con cui si codifica un problema (D311). */
export type Classification = 'ICD-9-CM' | 'ICD-10-IM';

/**
 * Una diagnosi del catalogo ICD-9-CM (D186) o dell'elenco ICD-10-IM (D311), come la restituisce il
 * servizio.
 */
export interface Diagnosis {
  code: string;
  description: string;
  parentCode: string | null;
  includedTerms: string | null;
  notes: string | null;
  chapter?: string | null;
  section?: string | null;
  /** Ha sottocodici (ICD-9-CM) o non è terminale (ICD-10-IM): si sceglie il codice più specifico. */
  category: boolean;
  /** I padri, dal più generale: danno il senso ai titoli brevi («Altro», «Linfonodi»). */
  path: { code: string; description: string }[];
  /** Solo ICD-10-IM: la croce della doppia classificazione, «no», «esplicita» o «possibile». */
  dagger?: string;
  /** Solo ICD-10-IM: l'asterisco della doppia classificazione. */
  asterisk?: boolean;
}

interface SearchResponse {
  diagnosi: Diagnosis[];
  totale: number;
  versioni: DatasetVersion[];
}

/** Un codice ICD-9-CM che la tabella di transcodifica collega a un codice ICD-10-IM (D311). */
export interface Icd9Equivalent {
  code: string;
  title: string | null;
}

/** La forma di un codice delle diagnosi, per non chiedere al servizio mentre si scrive. */
const CODE_SHAPE = /^[EV]?\d{2,3}(?:\.\d{1,2})?$/i;
/** La forma di un codice ICD-10-IM (D311). */
const ICD10IM_SHAPE = /^[A-Z]\d{2}(?:\.[0-9A-Z]{1,4})?$/i;

/** Le parole di ogni classificazione: indirizzo, nome dell'elenco, esempi. */
const WORDS: Record<
  Classification,
  { url: string; list: string; field: string; examples: string; missing: string }
> = {
  'ICD-9-CM': {
    url: '/api/diagnosi',
    list: 'Catalogo ICD-9-CM',
    field: 'Catalogo ICD-9-CM: parole della diagnosi o codice',
    examples: 'Per esempio «asma riacutizzazione», «frattura colles» o 401.9.',
    missing:
      'Il catalogo ICD-9-CM non è in uso: entra dopo il controllo della trascrizione. Intanto il codice si scrive a mano.',
  },
  'ICD-10-IM': {
    url: '/api/diagnosi-icd10im',
    list: 'Elenco ICD-10-IM',
    field: 'Elenco ICD-10-IM: parole della diagnosi o codice',
    examples: 'Per esempio «diabete tipo 2», «ipertensione» o E11.9.',
    missing: 'L’elenco ICD-10-IM non è in uso alla data della voce: il codice si scrive a mano.',
  },
};

/** Il segno della doppia classificazione di un codice ICD-10-IM, in parole (D311). */
function dualCoding(d: Diagnosis): string | null {
  if (d.asterisk) return 'Codice con l’asterisco (doppia classificazione).';
  if (d.dagger === 'esplicita') return 'Codice con la croce (doppia classificazione).';
  if (d.dagger === 'possibile') return 'Può portare la croce (doppia classificazione).';
  return null;
}

/**
 * Ricerca delle diagnosi per descrizione o per codice (D186): parole in qualunque ordine, i titoli
 * dei padri per capire quelli brevi. Le categorie con sottocodici portano ai sottocodici; un codice
 * finale si usa con un pulsante. Con ICD-10-IM cerca fra i codici validi alla data della voce
 * (D311). Non suggerisce diagnosi: cerca nella classificazione.
 */
export function DiagnosisSearch({
  onPick,
  label = 'Cerca il codice per descrizione',
  classification = 'ICD-9-CM',
  date,
  initialText = '',
  initiallyOpen = false,
}: {
  onPick: (d: Diagnosis) => void;
  label?: string;
  classification?: Classification;
  /** La data della voce: con ICD-10-IM valgono le righe di quel giorno. */
  date?: string;
  /** Le parole da cui parte la ricerca: quelle di un codice proposto, da cambiare (D446). */
  initialText?: string;
  initiallyOpen?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(initiallyOpen);
  const [text, setText] = useState(initialText);
  const q = useDebounced(text).trim();
  const words = WORDS[classification];
  const search = useApi<SearchResponse>(
    open && q ? `${words.url}${query({ q, ...(date ? { data: date } : {}) })}` : null,
  );
  const hits = search.data?.diagnosi ?? [];
  const more = search.data ? search.data.totale - hits.length : 0;
  return (
    <div className="ricerca-diagnosi">
      <button
        type="button"
        className="pulsante pulsante-piatto"
        aria-expanded={open}
        aria-controls={`${id}-pannello`}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="cerca" /> <span>{open ? 'Chiudi la ricerca' : label}</span>
      </button>
      {open && (
        <div id={`${id}-pannello`} className="riquadro-interno">
          <div role="search" className="ricerca">
            <label htmlFor={`${id}-q`}>{words.field}</label>
            <div className="ricerca-campo">
              <Icon name="cerca" />
              <input
                id={`${id}-q`}
                type="search"
                autoComplete="off"
                value={text}
                onChange={(e) => setText(e.target.value)}
                // Invio nella ricerca non salva il modulo intorno.
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
              />
            </div>
            <p className="aiuto">{words.examples}</p>
          </div>
          <ErrorMessage error={search.error} />
          {search.data && search.data.versioni.length === 0 ? (
            <Notice kind="info">{words.missing}</Notice>
          ) : (
            <>
              <ul className="risultati" aria-live="polite">
                {hits.map((d) => (
                  <li key={d.code} className="risultato">
                    <div>
                      <span className="codice">{d.code}</span> <strong>{d.description}</strong>
                      {d.path.length > 0 && (
                        <div className="tenue">{d.path.map((p) => p.description).join(' › ')}</div>
                      )}
                      {d.includedTerms && <div className="tenue">Comprende: {d.includedTerms}</div>}
                      {dualCoding(d) && <div className="tenue">{dualCoding(d)}</div>}
                      {d.category && (
                        <div className="tenue">
                          Categoria: per la codifica si sceglie un sottocodice.
                        </div>
                      )}
                    </div>
                    {d.category ? (
                      <button
                        type="button"
                        className="pulsante pulsante-piatto"
                        onClick={() => setText(d.code)}
                      >
                        <Icon name="apri" /> <span>Sottocodici di {d.code}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="pulsante"
                        onClick={() => {
                          onPick(d);
                          setOpen(false);
                        }}
                      >
                        <Icon name="fatto" /> <span>Usa {d.code}</span>
                      </button>
                    )}
                  </li>
                ))}
                {q && search.data && hits.length === 0 && (
                  <li className="tenue">Nessuna diagnosi per «{q}».</li>
                )}
              </ul>
              {more > 0 && (
                <p className="aiuto">
                  Altre {more} voci rispondono alla ricerca: aggiungi una parola per trovarle.
                </p>
              )}
              {search.data && <DataVersions versions={search.data.versioni} label={words.list} />}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Il titolo del codice scritto nel campo, dal catalogo in uso (D186). Avvisa se il codice non c'è
 * (il Sistema TS rifiuta i codici che non conosce: errore 631) o se è una categoria con
 * sottocodici, che per la codifica non si usa (DM 28/10/2020, nota a V07.0). Senza catalogo in
 * uso non dice nulla: vale il controllo del formato.
 */
export function DiagnosisCodeInfo({ code }: { code: string }) {
  const c = useDebounced(code.trim());
  const info = useApi<{ diagnosi: Diagnosis | null; disponibile: boolean }>(
    CODE_SHAPE.test(c) ? `/api/diagnosi/${encodeURIComponent(c)}` : null,
  );
  if (!CODE_SHAPE.test(c) || !info.data?.disponibile) return null;
  const d = info.data.diagnosi;
  if (!d) {
    return (
      <Notice kind="avviso">
        Il codice {c} non è nel catalogo ICD-9-CM in uso: controllalo. Il Sistema TS rifiuta i
        codici che non conosce.
      </Notice>
    );
  }
  if (d.category) {
    return (
      <Notice kind="avviso">
        {d.code} · {d.description}: è una categoria con sottocodici. Per la codifica si usa il
        codice più specifico.
      </Notice>
    );
  }
  return (
    <p className="aiuto" role="status">
      <span className="codice">{d.code}</span> · {d.description}
    </p>
  );
}

/**
 * Il codice ICD-10-IM scritto nel campo (D311): il titolo nell'elenco valido alla data, un avviso
 * se non c'è o se non è terminale, e i codici ICD-9-CM che la tabella di transcodifica gli collega,
 * ognuno con «Usa». Profilo, SIAP e certificati vogliono ancora ICD-9-CM: il codice lo sceglie il
 * medico, il programma non sceglie per lui anche quando la tabella ne dà uno solo.
 */
export function Icd10imCodeInfo({
  code,
  date,
  onPickIcd9,
}: {
  code: string;
  date: string;
  onPickIcd9: (e: Icd9Equivalent) => void;
}) {
  const c = useDebounced(code.trim());
  const info = useApi<{
    diagnosi: Diagnosis | null;
    disponibile: boolean;
    icd9: Icd9Equivalent[] | null;
  }>(
    ICD10IM_SHAPE.test(c)
      ? `/api/diagnosi-icd10im/${encodeURIComponent(c)}${query({ data: date })}`
      : null,
  );
  if (!ICD10IM_SHAPE.test(c) || !info.data) return null;
  const d = info.data.diagnosi;
  const icd9 = info.data.icd9;
  return (
    <>
      {info.data.disponibile && !d && (
        <Notice kind="avviso">
          Il codice {c} non è nell’elenco ICD-10-IM valido alla data della voce: controllalo.
        </Notice>
      )}
      {d && d.category && (
        <Notice kind="avviso">
          {d.code} · {d.description}: non è un codice terminale. Per la codifica si usa il codice
          più specifico.
        </Notice>
      )}
      {d && !d.category && (
        <p className="aiuto" role="status">
          <span className="codice">{d.code}</span> · {d.description}
          {dualCoding(d) ? ` · ${dualCoding(d)}` : ''}
        </p>
      )}
      {icd9 === null ? (
        <Notice kind="info">
          La tabella di transcodifica non è in uso: il codice ICD-9-CM per il Profilo e i
          certificati si scrive a mano o si cerca nel catalogo ICD-9-CM.
        </Notice>
      ) : icd9.length === 0 ? (
        <Notice kind="info">
          La tabella di transcodifica non collega {c} a un codice ICD-9-CM: se serve al Profilo e ai
          certificati, scrivilo a mano o cercalo nel catalogo ICD-9-CM.
        </Notice>
      ) : (
        <div className="equivalenti-icd9">
          <p className="aiuto">
            {icd9.length > 1
              ? `La tabella di transcodifica collega ${c} a ${icd9.length} codici ICD-9-CM: scegli quello che descrive il problema.`
              : `La tabella di transcodifica collega ${c} a un codice ICD-9-CM: usalo se descrive il problema.`}
          </p>
          <ul className="risultati">
            {icd9.map((e) => (
              <li key={e.code} className="risultato">
                <div>
                  <span className="codice">{e.code}</span> {e.title}
                </div>
                <button type="button" className="pulsante" onClick={() => onPickIcd9(e)}>
                  <Icon name="fatto" /> <span>Usa {e.code}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
