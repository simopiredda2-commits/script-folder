import { useEffect, useId, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { time } from '../lib/format';
import type { InailSessionView } from '../lib/work-injury';
import { ErrorMessage, Notice } from './common';
import { Icon } from './Icon';

/**
 * La sessione del medico con il servizio dell'INAIL per i programmi (D319): il codice che il
 * Sistema TS manda per email (vale dieci minuti), la sessione di un'ora, il profilo con cui mandare
 * i certificati, la chiusura. Il voucher resta nel servizio: la pagina non lo vede mai.
 */
export function InailSessionPanel({
  session,
  onChange,
}: {
  session: InailSessionView;
  onChange: () => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [asked, setAsked] = useState(false);
  const [testCode, setTestCode] = useState<string | null>(null);
  const [code, setCode] = useState('');
  // La scelta si vede subito; il servizio la conferma con la sessione ricaricata.
  const [picked, setPicked] = useState(session.profilo);
  useEffect(() => setPicked(session.profilo), [session.profilo]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChange();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  const askCode = () =>
    run(async () => {
      const r = await api<{ codiceDiProva: string | null }>('/api/sessione-inail/codice', {
        method: 'POST',
      });
      setAsked(true);
      setTestCode(r.codiceDiProva);
      // Nel simulatore e nell'ambiente di prova il codice torna anche qui: si propone.
      setCode(r.codiceDiProva ?? '');
    });

  const open = () =>
    run(async () => {
      await api('/api/sessione-inail', { method: 'POST', body: { codice: code.trim() } });
      setAsked(false);
      setTestCode(null);
      setCode('');
    });

  const choose = (profilo: string) =>
    run(async () => {
      await api('/api/sessione-inail/profilo', { method: 'PUT', body: { profilo } });
    });

  const close = () =>
    run(async () => {
      await api('/api/sessione-inail', { method: 'DELETE' });
    });

  if (!session.configurato) return null;
  const chosen = session.profili.find((p) => p.valore === session.profilo);
  return (
    <section className="riquadro" aria-labelledby={`${id}-titolo`}>
      <h2 id={`${id}-titolo`}>Invio dal programma all’INAIL</h2>
      {session.attiva ? (
        <>
          <p>
            <span className="stato stato-sent">Sessione aperta</span> fino alle{' '}
            {session.scade ? time(session.scade) : '—'}.{' '}
            {chosen
              ? `Profilo: ${chosen.etichetta}.`
              : 'Scegli il profilo con cui mandare i certificati.'}
          </p>
          {session.profili.length > 1 && (
            <fieldset disabled={busy}>
              <legend>Profilo con cui mandare i certificati</legend>
              {session.profili.map((p, i) => (
                <div className="casella" key={p.valore}>
                  <input
                    type="radio"
                    id={`${id}-profilo-${i}`}
                    name={`${id}-profilo`}
                    checked={picked === p.valore}
                    onChange={() => {
                      setPicked(p.valore);
                      void choose(p.valore);
                    }}
                  />
                  <label htmlFor={`${id}-profilo-${i}`}>{p.etichetta}</label>
                </div>
              ))}
            </fieldset>
          )}
          <div className="azioni">
            <button type="button" className="pulsante" disabled={busy} onClick={() => void close()}>
              <Icon name="annulla" /> <span>Chiudi la sessione con l’INAIL</span>
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="aiuto">
            I certificati possono partire dal programma: serve una sessione con l’INAIL, che dura
            un’ora. Il Sistema TS manda all’email del medico un codice valido dieci minuti; utente,
            password e PIN del Sistema TS sono quelli di «Credenziali dei servizi». Senza sessione
            resta il file per l’«Invio tramite file».
          </p>
          <div className="azioni">
            <button
              type="button"
              className="pulsante"
              disabled={busy}
              onClick={() => void askCode()}
            >
              <Icon name="firma" /> <span>Chiedi il codice per l’INAIL</span>
            </button>
          </div>
          {asked && (
            <div className="campo">
              <label htmlFor={`${id}-codice`}>Codice ricevuto per email</label>
              <div className="campo-con-pulsante">
                <input
                  id={`${id}-codice`}
                  className="codice"
                  autoComplete="one-time-code"
                  maxLength={200}
                  value={code}
                  aria-describedby={testCode ? `${id}-prova` : undefined}
                  onChange={(e) => setCode(e.target.value)}
                />
                <button
                  type="button"
                  className="pulsante pulsante-primario"
                  disabled={busy || !code.trim()}
                  onClick={() => void open()}
                >
                  <Icon name="fatto" /> <span>Apri la sessione</span>
                </button>
              </div>
              {testCode && (
                <p className="aiuto" id={`${id}-prova`}>
                  Ambiente di prova: il codice è anche qui, già scritto nel campo. In produzione
                  arriva solo per email.
                </p>
              )}
            </div>
          )}
          {asked && !testCode && (
            <Notice kind="info">Il Sistema TS ha mandato il codice all’email del medico.</Notice>
          )}
        </>
      )}
      <ErrorMessage error={error} focus />
    </section>
  );
}
