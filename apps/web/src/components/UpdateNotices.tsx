import { useState } from 'react';
import { Link } from 'react-router';
import { api, asApiError, type ApiError } from '../lib/api';
import { time } from '../lib/format';
import { readStored, writeStored } from '../lib/storage';
import type { ReleaseNotesView, ServiceNoticeView } from '../lib/update';
import { ConfirmQuestion, ErrorMessage, Notice } from './common';

/**
 * C'è una versione aggiornata (D406): la pagina lo dice e dice quando si aggiornerà. Se vi si è
 * scritto qualcosa aspetta il cambio di pagina; «Aggiorna ora» chiede conferma, perché ciò che
 * non è salvato andrebbe perso.
 */
export function UpdateBanner({ typed, onReload }: { typed: boolean; onReload: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <Notice kind="info">
      <p>
        <strong>È disponibile una versione aggiornata del programma.</strong>{' '}
        {typed
          ? 'In questa pagina sono stati scritti dei dati: salvali, se non sono ancora salvati. La pagina si aggiornerà al prossimo cambio di pagina.'
          : 'La pagina si aggiorna da sola al cambio di pagina o dopo un minuto senza attività.'}
      </p>
      {asking ? (
        <ConfirmQuestion
          label="Aggiornare ora la pagina"
          yes="Sì, aggiorna"
          onYes={onReload}
          onBack={() => setAsking(false)}
        >
          I dati scritti in questa pagina e non ancora salvati andranno persi.
        </ConfirmQuestion>
      ) : (
        <div className="azioni">
          <button
            type="button"
            className="pulsante"
            onClick={() => (typed ? setAsking(true) : onReload())}
          >
            Aggiorna ora
          </button>
        </div>
      )}
    </Notice>
  );
}

const WHEN = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** «sabato 12 dicembre alle 22:00», nel fuso dello studio. */
function when(iso: string): string {
  return `${WHEN.format(new Date(iso))} alle ${time(iso)}`;
}

/** Gli avvisi chiusi in questa scheda: si rivedono al prossimo accesso. */
const CLOSED_KEY = 'avvisi-chiusi';

/**
 * Avvisi di SCRIPT (D406): una manutenzione programmata, con il periodo in cui il programma si
 * ferma; un cambiamento in arrivo che tocca il lavoro, con il giorno del rilascio. Si chiudono per
 * la sessione.
 */
export function ServiceNotices({ notices }: { notices: ServiceNoticeView[] }) {
  const [closed, setClosed] = useState<string[]>(() => readStored<string[]>(CLOSED_KEY, []));
  const shown = notices.filter((n) => !closed.includes(n.id));
  if (shown.length === 0) return null;
  const close = (id: string) => {
    const next = [...closed, id];
    writeStored(CLOSED_KEY, next);
    setClosed(next);
  };
  return (
    <>
      {shown.map((n) => (
        <Notice key={n.id} kind={n.tipo === 'manutenzione' ? 'avviso' : 'info'}>
          <p>
            <strong>
              {n.tipo === 'manutenzione'
                ? `Manutenzione programmata da ${when(n.inizio)} a ${when(n.fine ?? n.inizio)}: in quelle ore il programma non è disponibile.`
                : `Cambiamento in arrivo con l’aggiornamento di ${WHEN.format(new Date(n.inizio))}.`}
            </strong>{' '}
            {n.testo}
          </p>
          <div className="azioni">
            <button type="button" className="pulsante pulsante-piatto" onClick={() => close(n.id)}>
              Chiudi l’avviso
            </button>
          </div>
        </Notice>
      ))}
    </>
  );
}

/**
 * Le «Novità» non ancora lette (D406), al primo accesso dopo un aggiornamento: in parole
 * semplici, dal registro dei rilasci. «Ho letto» le toglie per questo utente; restano nella pagina
 * «Novità».
 */
export function ReleaseNotesNotice({
  notes,
  onRead,
}: {
  notes: ReleaseNotesView[];
  onRead: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  if (notes.length === 0) return null;
  const read = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('/api/novita/lette', { method: 'POST', body: {} });
      await onRead();
    } catch (e) {
      setError(asApiError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Notice kind="info">
      <section aria-label="Novità del programma" className="novita">
        {notes.map((n) => (
          <div key={n.versione}>
            <h2 className="titolo-novita">Novità della versione {n.versione}</h2>
            <ul>
              {n.voci.map((v) => (
                <li key={v}>{v}</li>
              ))}
            </ul>
          </div>
        ))}
        <p>
          Restano nella pagina <Link to="/novita">Novità</Link>, che si apre anche dal tuo nome in
          alto.
        </p>
        <ErrorMessage error={error} />
        <div className="azioni">
          <button
            type="button"
            className="pulsante pulsante-primario"
            disabled={busy}
            onClick={() => void read()}
          >
            Ho letto
          </button>
        </div>
      </section>
    </Notice>
  );
}
