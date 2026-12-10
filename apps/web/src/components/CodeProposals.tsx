import { useState, type ReactNode } from 'react';
import { api, asApiError, type ApiError } from '../lib/api';
import { DataVersions, ErrorMessage, Loading, Notice, type DatasetVersion } from './common';
import { DiagnosisSearch } from './DiagnosisSearch';
import { Icon } from './Icon';

/** Un codice ICD-9-CM proposto dalle parole del medico, come lo restituisce il servizio (D446). */
export interface CodeProposal {
  codice: string;
  titolo: string;
  percorso: { code: string; description: string }[];
  /** Le parole del medico, come sono scritte, e dove sono nel testo. */
  frase: string;
  inizio: number;
  fine: number;
  /**
   * Il nome che le parole contengono: titolo, termine incluso, voce dell'indice alfabetico o sigla
   * dell'elenco delle sigle, con le parole intere e la voce dell'indice (D459).
   */
  nome: {
    codice: string;
    testo: string;
    tipo: 'titolo' | 'termine incluso' | 'indice alfabetico' | 'sigla';
  };
  giaFraIProblemi: boolean;
}

interface ProposalResponse {
  disponibile: boolean;
  testo: string;
  proposte: CodeProposal[];
  versioni: DatasetVersion[];
}

/** Il codice scelto dal medico: quello proposto o un altro trovato con la ricerca. */
export interface ChosenCode {
  code: string;
  title: string;
  /** La descrizione per un problema nuovo: le parole del medico, o il titolo se cambia il codice. */
  description: string;
}

/** Da che cosa si propone: una voce del diario o un problema, o il testo del modulo. */
export type ProposalSource = { voce: string } | { testo: string };

/**
 * La richiesta al servizio, fatta solo quando il medico preme «Proponi i codici»: ogni richiesta
 * resta nel registro degli accessi, e nessuna parte da sola (D446).
 */
export function useCodeProposals(patientId: string) {
  const [result, setResult] = useState<ProposalResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  async function propose(source: ProposalSource) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(
        await api<ProposalResponse>(`/api/pazienti/${patientId}/codici-proposti`, {
          method: 'POST',
          body: source,
        }),
      );
    } catch (e) {
      setError(asApiError(e));
    } finally {
      setBusy(false);
    }
  }
  return { result, error, busy, propose };
}

/** Il testo con le parole delle proposte evidenziate, dove il medico le ha scritte. */
function Highlighted({ text, proposals }: { text: string; proposals: CodeProposal[] }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const p of [...proposals].sort((a, b) => a.inizio - b.inizio)) {
    if (p.inizio < at || p.fine > text.length) continue;
    parts.push(
      text.slice(at, p.inizio),
      <mark key={p.inizio} className="evidenza">
        {text.slice(p.inizio, p.fine)}
      </mark>,
    );
    at = p.fine;
  }
  parts.push(text.slice(at));
  return <p className="testo-proposte">{parts}</p>;
}

/** La prima lettera maiuscola: le parole del medico diventano la descrizione del problema. */
function sentenceCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * I codici ICD-9-CM proposti dalle parole che il medico ha scritto (D366, D446): dal catalogo del
 * programma, solo per i nomi delle diagnosi scritti per intero, senza le frasi negate, in dubbio
 * o sui familiari. Ogni proposta lo dice con la parola; in cartella non entra niente senza la
 * scelta del medico e il salvataggio, come con il codice cercato a mano.
 */
export function CodeProposalsPanel({
  proposals,
  heading,
  useLabel,
  onUse,
  hideExisting = false,
  after,
}: {
  proposals: ReturnType<typeof useCodeProposals>;
  /** Di quale testo sono le parole evidenziate («Nota del diario del 5/12/2026»). */
  heading: string;
  /** Il pulsante della scelta: «Aggiungi ai problemi» dal diario, «Usa questo codice» nel modulo. */
  useLabel: string;
  onUse: (c: ChosenCode) => void;
  /** Un codice già fra i problemi aperti non si aggiunge di nuovo. */
  hideExisting?: boolean;
  /** Che cosa succede dopo la scelta, in fondo al pannello. */
  after: string;
}) {
  const { result, error, busy } = proposals;
  const [hidden, setHidden] = useState<string[]>([]);
  const [changing, setChanging] = useState<string | null>(null);
  if (busy) return <Loading what="codici proposti" />;
  if (error) return <ErrorMessage error={error} focus />;
  if (!result) return null;
  if (!result.disponibile) {
    return (
      <Notice kind="info">
        Il catalogo ICD-9-CM non è in uso: entra dopo il controllo della trascrizione. Intanto il
        codice si cerca a mano.
      </Notice>
    );
  }
  const shown = result.proposte.filter((p) => !hidden.includes(p.codice));
  return (
    <section className="riquadro-interno codici-proposti" aria-label="Codici proposti">
      <p className="tenue">{heading}</p>
      <Highlighted text={result.testo} proposals={result.proposte} />
      <h3 className="titolo-proposte">
        Codici per le parole evidenziate{' '}
        <span className="etichetta etichetta-proposta">
          <Icon name="info" /> Proposta automatica
        </span>
      </h3>
      {result.proposte.length === 0 ? (
        <p>
          Nessun codice: nel testo non c’è il nome di una diagnosi del catalogo scritto per intero,
          o la frase lo nega, lo mette in dubbio o riguarda un familiare. Il codice si cerca a mano.
        </p>
      ) : shown.length === 0 ? (
        <p className="tenue">Nessuna proposta da vedere: le hai tolte tutte.</p>
      ) : (
        <ul className="risultati" aria-live="polite">
          {shown.map((p) => (
            <li key={p.codice} className="risultato risultato-proposta">
              <div>
                <span className="codice">{p.codice}</span> · <strong>{p.titolo}</strong>
                {p.percorso.length > 0 && (
                  <div className="tenue">{p.percorso.map((x) => x.description).join(' › ')}</div>
                )}
                <div>Dal testo: «{p.frase}»</div>
                <div className="tenue">
                  {p.nome.tipo === 'indice alfabetico'
                    ? `Nell’indice alfabetico: «${p.nome.testo}».`
                    : p.nome.tipo === 'sigla'
                      ? `Sigla dell’elenco delle sigle: «${p.nome.testo}».`
                      : `Nel catalogo: ${p.nome.tipo} di ${p.nome.codice}, «${p.nome.testo}».`}
                </div>
                {p.giaFraIProblemi && (
                  <p className="esito-aggiornamento esito-fatto">
                    <Icon name="fatto" /> <span>Già fra i problemi aperti</span>
                  </p>
                )}
              </div>
              <div className="azioni">
                {!(hideExisting && p.giaFraIProblemi) && (
                  <button
                    type="button"
                    className="pulsante"
                    onClick={() =>
                      onUse({
                        code: p.codice,
                        title: p.titolo,
                        description: sentenceCase(p.frase),
                      })
                    }
                  >
                    <Icon name="aggiungi" /> <span>{useLabel}</span>{' '}
                    <span className="visivamente-nascosto">{p.codice}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="pulsante pulsante-piatto"
                  aria-expanded={changing === p.codice}
                  onClick={() => setChanging(changing === p.codice ? null : p.codice)}
                >
                  <Icon name="cerca" /> <span>Cambia il codice</span>{' '}
                  <span className="visivamente-nascosto">{p.codice}</span>
                </button>
                <button
                  type="button"
                  className="pulsante pulsante-piatto"
                  onClick={() => setHidden((h) => [...h, p.codice])}
                >
                  <Icon name="annulla" /> <span>Non serve</span>{' '}
                  <span className="visivamente-nascosto">{p.codice}</span>
                </button>
              </div>
              {changing === p.codice && (
                <DiagnosisSearch
                  initialText={p.frase}
                  initiallyOpen
                  label={`Cerca un altro codice per «${p.frase}»`}
                  onPick={(d) => {
                    setChanging(null);
                    onUse({ code: d.code, title: d.description, description: d.description });
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="aiuto">
        Solo codici del catalogo ICD-9-CM del programma, per le parole che hai scritto: nessuna
        diagnosi che il testo non dice. Il testo non esce dal programma. {after}
      </p>
      <DataVersions versions={result.versioni} label="Catalogo ICD-9-CM" />
    </section>
  );
}
