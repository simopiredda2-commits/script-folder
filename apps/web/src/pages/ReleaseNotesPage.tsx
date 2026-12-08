import { ErrorMessage, Loading, PageHeader } from '../components/common';
import { longDate } from '../lib/format';
import { PAGE_VERSION, type ReleaseNotesView } from '../lib/update';
import { useApi } from '../lib/useApi';

interface ReleaseNotes {
  versione: string;
  rilasci: ReleaseNotesView[];
  daLeggere: string[];
}

/**
 * «Novità» (D406): che cosa è cambiato in ogni versione del programma, in parole semplici, dal
 * registro dei rilasci. Le stesse che compaiono al primo accesso dopo un aggiornamento.
 */
export function ReleaseNotesPage() {
  const notes = useApi<ReleaseNotes>('/api/novita');
  if (notes.loading && !notes.data) return <Loading what="novità del programma" />;
  const data = notes.data;
  return (
    <>
      <PageHeader title="Novità" />
      <ErrorMessage error={notes.error} />
      <p>
        Versione del programma: <span className="codice">{data?.versione ?? PAGE_VERSION}</span>.
        Gli aggiornamenti si fanno fuori dall’orario degli studi, tranne le correzioni urgenti di
        sicurezza; una versione sola per tutti.
      </p>
      {data && data.rilasci.length === 0 && <p>Nessuna novità da mostrare.</p>}
      {data?.rilasci.map((r) => (
        <section key={r.versione} className="riquadro">
          <h2>
            Versione {r.versione} · {longDate(r.data)}
            {data.daLeggere.includes(r.versione) && ' · da leggere'}
          </h2>
          <ul>
            {r.voci.map((v) => (
              <li key={v}>{v}</li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
