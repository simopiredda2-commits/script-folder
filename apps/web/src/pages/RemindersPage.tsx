import { useId } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { DoctorReminderRows, type DoctorReminder } from '../components/DoctorReminders';
import { date, longDate } from '../lib/format';
import { useApi } from '../lib/useApi';

interface Reminders {
  oggi: string;
  fino: string | null;
  promemoria: DoctorReminder[];
  /** Il giorno da cui l'elenco non è più completo, o null se lo è. */
  completoFinoA: string | null;
}

const VALID_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Tutti i promemoria del medico non ancora fatti, anche futuri (D314, D391): le date «Promemoria
 * il» scritte sulle voci della cartella e sulle terapie, divise in passati, di oggi e prossimi. Si
 * segnano come fatti o si spostano senza aprire la voce. Il programma non ne propone da sé (D294).
 */
export function RemindersPage() {
  const [params, setParams] = useSearchParams();
  const until = params.get('fino');
  const valid = until && VALID_DAY.test(until) ? until : null;
  const field = useId();
  const { data, error, loading, reload } = useApi<Reminders>(
    `/api/promemoria${valid ? `?fino=${valid}` : ''}`,
  );
  const go = (value: string | null) =>
    void setParams(value ? { fino: value } : {}, { replace: true, preventScrollReset: true });

  const header = (
    <PageHeader
      title="Promemoria"
      trail={
        <>
          <Link to="/">Oggi</Link> <span aria-hidden="true">/</span> <span>Promemoria</span>
        </>
      }
    />
  );
  if (loading && !data)
    return (
      <>
        {header}
        <Loading what="promemoria" />
      </>
    );
  if (!data)
    return (
      <>
        {header}
        <ErrorMessage error={error} />
      </>
    );
  const list = Array.isArray(data.promemoria) ? data.promemoria : [];
  const groups = [
    { id: 'passati', title: 'Da giorni passati', rows: list.filter((r) => r.data < data.oggi) },
    { id: 'oggi', title: 'Di oggi', rows: list.filter((r) => r.data === data.oggi) },
    { id: 'prossimi', title: 'Prossimi', rows: list.filter((r) => r.data > data.oggi) },
  ];
  return (
    <>
      {header}
      <p className="sottotitolo">{longDate(data.oggi)}</p>
      <p className="tenue">
        Le date «Promemoria il» scritte dal medico sulle voci della cartella e sulle terapie, non
        ancora segnate come fatte, anche quelle dei prossimi giorni. Il programma non ne propone da
        sé.
      </p>
      <div className="filtri-giorno" role="group" aria-label="Fino a quale giorno">
        <div className="campo campo-stretto">
          <label htmlFor={field}>Fino al</label>
          <input
            id={field}
            type="date"
            value={valid ?? ''}
            onChange={(e) => {
              if (e.target.value === '' || VALID_DAY.test(e.target.value))
                go(e.target.value || null);
            }}
          />
        </div>
        {valid && (
          <button type="button" className="pulsante" onClick={() => go(null)}>
            Tutti
          </button>
        )}
      </div>
      <ErrorMessage error={error} />
      {data.completoFinoA && (
        <Notice kind="avviso">
          {`Sono troppi per una pagina: l'elenco arriva al giorno prima del ${date(data.completoFinoA)}. Per gli altri, segnate come fatti o spostate quelli mostrati.`}
        </Notice>
      )}
      {list.length === 0 ? (
        <p>{valid ? `Nessun promemoria fino al ${date(valid)}.` : 'Nessun promemoria da fare.'}</p>
      ) : (
        groups
          .filter((g) => g.rows.length)
          .map((g) => (
            <section
              key={g.id}
              aria-labelledby={`titolo-promemoria-${g.id}`}
              className="riquadro scadenzario"
            >
              <h2 id={`titolo-promemoria-${g.id}`}>
                {g.title} ({g.rows.length})
              </h2>
              <DoctorReminderRows today={data.oggi} reminders={g.rows} onChanged={reload} />
            </section>
          ))
      )}
    </>
  );
}
