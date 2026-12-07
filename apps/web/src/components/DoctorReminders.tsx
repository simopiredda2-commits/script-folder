import { useId, useState } from 'react';
import { Link } from 'react-router';
import { api, ApiError } from '../lib/api';
import { date } from '../lib/format';
import { ErrorMessage } from './common';
import { EmphasisText } from './Emphasis';
import { Icon } from './Icon';

/** Un promemoria scritto dal medico su una voce della cartella o su una terapia (D314, D376). */
export interface DoctorReminder {
  /** La voce della cartella, o la terapia (D376): uno dei due. */
  voceId: string | null;
  terapiaId: string | null;
  pazienteId: string;
  nome: string;
  cognome: string;
  data: string;
  /** Il tipo della voce nella pagina delle voci; null per le terapie. */
  tipo: string | null;
  etichetta: string;
  titolo: string;
  testo: string | null;
  note: string | null;
  puoSegnare: boolean;
}

const keyOf = (r: DoctorReminder) => r.voceId ?? `terapia-${r.terapiaId}`;

/**
 * Le righe dei promemoria del medico (D314, D391): lo scadenzario di Oggi e l'elenco di tutti i
 * promemoria. Chi scrive le voci li segna come fatti o ne sposta la data senza aprire la voce o la
 * scheda della terapia; come lì, una data nuova riapre il promemoria. Il programma non propone date
 * da sé (D294): le scrive il medico.
 */
export function DoctorReminderRows({
  today,
  reminders,
  onChanged,
}: {
  today: string;
  reminders: DoctorReminder[];
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [newDate, setNewDate] = useState('');
  const [error, setError] = useState<ApiError | null>(null);
  const field = useId();

  // Per il nome dei pulsanti: di chi e di quale giorno è il promemoria.
  const who = (r: DoctorReminder) => `${r.nome} ${r.cognome} del ${date(r.data)}`;

  async function run(r: DoctorReminder, call: () => Promise<unknown>) {
    setBusy(keyOf(r));
    setError(null);
    try {
      await call();
      setMoving(null);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(null);
    }
  }

  const done = (r: DoctorReminder) =>
    run(r, () =>
      r.terapiaId
        ? api(`/api/pazienti/${r.pazienteId}/terapie/${r.terapiaId}/promemoria-fatto`, {
            method: 'POST',
            body: {},
          })
        : api(`/api/pazienti/${r.pazienteId}/voci/${r.voceId}`, {
            method: 'PATCH',
            body: { promemoriaFatto: true },
          }),
    );

  const move = (r: DoctorReminder, to: string) =>
    run(r, () =>
      r.terapiaId
        ? api(`/api/pazienti/${r.pazienteId}/terapie/${r.terapiaId}/promemoria`, {
            method: 'POST',
            body: { data: to },
          })
        : api(`/api/pazienti/${r.pazienteId}/voci/${r.voceId}`, {
            method: 'PATCH',
            body: { promemoria: to },
          }),
    );

  return (
    <>
      <ErrorMessage error={error} />
      <ol className="agenda">
        {reminders.map((r) => {
          const key = keyOf(r);
          return (
            <li key={key} className="agenda-voce">
              <span className="agenda-ora">{r.data === today ? 'Oggi' : date(r.data)}</span>
              <span className="agenda-chi">
                <Link
                  to={
                    r.terapiaId
                      ? `/pazienti/${r.pazienteId}/terapie/${r.terapiaId}`
                      : r.tipo
                        ? `/pazienti/${r.pazienteId}/voci?tipo=${r.tipo}`
                        : `/pazienti/${r.pazienteId}`
                  }
                >
                  {r.nome} {r.cognome}
                </Link>
                <span className="agenda-nota">
                  <span className="etichetta">{r.etichetta}</span> {r.titolo}
                  {r.testo && (
                    <>
                      {' · '}
                      <EmphasisText text={r.testo} inline />
                    </>
                  )}
                </span>
                {r.note && (
                  <span className="agenda-nota">
                    Note: <EmphasisText text={r.note} inline />
                  </span>
                )}
              </span>
              {r.puoSegnare && (
                <span className="agenda-azioni">
                  <button
                    type="button"
                    className="pulsante pulsante-piatto"
                    disabled={busy !== null}
                    onClick={() => void done(r)}
                  >
                    <Icon name="fatto" /> <span>Fatto</span>
                    <span className="visivamente-nascosto">{` il promemoria di ${who(r)}`}</span>
                  </button>
                  <button
                    type="button"
                    className="pulsante pulsante-piatto"
                    disabled={busy !== null}
                    aria-expanded={moving === key}
                    onClick={() => {
                      setNewDate(r.data);
                      setMoving(moving === key ? null : key);
                    }}
                  >
                    <span>Sposta</span>
                    <span className="visivamente-nascosto">{` il promemoria di ${who(r)}`}</span>
                  </button>
                </span>
              )}
              {moving === key && (
                <form
                  className="sposta-promemoria"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void move(r, newDate);
                  }}
                >
                  <div className="campo campo-stretto">
                    <label htmlFor={`${field}-${key}`}>Promemoria il</label>
                    <input
                      id={`${field}-${key}`}
                      type="date"
                      required
                      value={newDate}
                      onChange={(e) => setNewDate(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="pulsante" disabled={busy !== null}>
                    Salva la data
                  </button>
                  <button
                    type="button"
                    className="pulsante pulsante-piatto"
                    onClick={() => setMoving(null)}
                  >
                    Annulla
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
