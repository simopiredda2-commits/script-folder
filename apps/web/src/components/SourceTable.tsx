import { date } from '../lib/format';
import type { Provenance, SourceTable, SourceTableFile } from '../lib/scales';
import { useApi } from '../lib/useApi';
import { ErrorMessage } from './common';

/**
 * La tabella di una fonte, come stampata (D383): uguale per ogni paziente, senza righe evidenziate
 * e senza il valore del paziente sopra. La prima colonna fa da intestazione della riga.
 */
export function SourceTableView({ table }: { table: SourceTable }) {
  return (
    <>
      <div className="tabella-scorrevole">
        <table className="tabella">
          <caption>{table.titolo}</caption>
          <thead>
            <tr>
              {table.colonne.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.righe.map((r, i) => (
              <tr key={i}>
                {r.map((cell, j) =>
                  j === 0 ? (
                    <th key={j} scope="row">
                      {cell}
                    </th>
                  ) : (
                    <td key={j}>{cell}</td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.note.length > 0 && (
        <ul className="elenco-semplice aiuto">
          {table.note.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Da dove viene il testo: i documenti della fonte, la licenza, chi l'ha trascritto e controllato. */
export function SourceProvenance({ p }: { p: Provenance }) {
  return (
    <div className="fonte-scala">
      <h3>{p.fonti.length > 1 ? 'Fonti' : 'Fonte'}</h3>
      {/* Una frase per documento: il collegamento sta nella frase, e la pagina si apre a parte. */}
      {p.fonti.map((f) => (
        <p key={f.url}>
          <a href={f.url} target="_blank" rel="noreferrer noopener">
            {f.titolo}
          </a>
          {`, ${f.ente}`}
          {f.atto ? `, ${f.atto}` : ''}
          {f.pagine ? `, p. ${f.pagine}` : ''}. Letto il {date(f.letto_il)}.
        </p>
      ))}
      <p className="aiuto">Licenza: {p.licenza}</p>
      <p className="aiuto">
        Trascritto da {p.scritto_da} il {date(p.scritto_il)}.{' '}
        {p.controllato_da
          ? `Controllato sulla fonte da ${p.controllato_da}.`
          : 'Non ancora controllato sulla fonte da una persona.'}
      </p>
      {p.note_trascrizione.length > 0 && (
        <details>
          <summary>Note di trascrizione</summary>
          <ul className="elenco-semplice aiuto">
            {p.note_trascrizione.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Una tabella delle fonti senza modulo, aperta a richiesta: le classi del BMI accanto al BMI. */
export function SourceTableBox({ chiave }: { chiave: string }) {
  const t = useApi<{ tabella: SourceTableFile }>(`/api/tabelle-fonti/${chiave}`);
  if (!t.data) return <ErrorMessage error={t.error} />;
  const file = t.data.tabella;
  return (
    <details className="riquadro riquadro-fonte">
      <summary>{file.titolo}</summary>
      <p className="aiuto">
        La tabella della fonte, uguale per ogni paziente: il programma non colloca il valore del
        paziente in una classe.
      </p>
      <SourceTableView table={file.tabella_fonte} />
      <SourceProvenance p={file} />
    </details>
  );
}
