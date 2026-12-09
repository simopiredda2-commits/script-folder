import { SCANNER_NAME_MAX } from '@mmg/domain/supplies';
import { useId, useState, type FormEvent } from 'react';
import { ErrorMessage, Loading, Notice } from '../../components/common';
import { Icon } from '../../components/Icon';
import { api, asApiError, type ApiError } from '../../lib/api';
import { date, dateTime, time } from '../../lib/format';
import { useApi } from '../../lib/useApi';

interface AdminDevice {
  id: string;
  nome: string;
  stato: 'abbinato' | 'in_attesa';
  codiceScade: string | null;
  abbinatoIl: string | null;
  computer: string | null;
  sistema: string | null;
  versione: string | null;
  ultimoContatto: string | null;
  collegato: boolean;
  scanner: { id: string; nome: string }[];
}

/** Il testo da incollare nel programma: l'indirizzo del servizio e, dopo il «#», il codice. */
export const pairingText = (origin: string, codice: string) => `${origin}/abbina-scanner#${codice}`;

/**
 * Scanner dei PC (D378, D432, D433): il programma per lo scanner, installato su un PC dello studio,
 * si abbina allo studio una volta con un codice che crea l'amministratore. Il codice vale dieci
 * minuti e per un PC solo; il testo da incollare nel programma porta anche l'indirizzo del
 * servizio. L'elenco dice quali PC sono abbinati, se il programma è collegato e quali scanner ha
 * trovato; l'abbinamento si toglie, e il programma non riceve più niente.
 */
export function ScannersSection() {
  const ids = useId();
  const list = useApi<{ dispositivi: AdminDevice[] }>('/api/amministrazione/scanner');
  const [name, setName] = useState('');
  const [code, setCode] = useState<{
    id: string;
    nome: string;
    testo: string;
    scade: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    const nome = name.trim();
    setBusy(true);
    setError(null);
    setDone(null);
    setCopied(false);
    try {
      const r = await api<{ id: string; codice: string; scade: string }>(
        '/api/amministrazione/scanner',
        { method: 'POST', body: { nome } },
      );
      setCode({
        id: r.id,
        nome,
        testo: pairingText(window.location.origin, r.codice),
        scade: r.scade,
      });
      setName('');
      list.reload();
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.testo);
      setCopied(true);
    } catch {
      // Senza gli appunti del browser il testo si seleziona e si copia a mano.
      (document.getElementById(`${ids}-testo`) as HTMLInputElement | null)?.select();
    }
  }

  async function revoke(d: AdminDevice) {
    const question =
      d.stato === 'abbinato'
        ? `Togliere l’abbinamento di «${d.nome}»? Il programma su quel PC non riceve più richieste: per usarlo di nuovo serve un codice nuovo.`
        : `Annullare il codice per «${d.nome}»?`;
    if (!window.confirm(question)) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await api(`/api/amministrazione/scanner/${d.id}/togli`, { method: 'POST', body: {} });
      if (code?.id === d.id) setCode(null);
      setDone(
        d.stato === 'abbinato'
          ? `Abbinamento di «${d.nome}» tolto.`
          : `Codice per «${d.nome}» annullato.`,
      );
      list.reload();
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const devices = list.data?.dispositivi ?? [];
  return (
    <section className="riquadro" aria-labelledby={`${ids}-titolo`}>
      <h2 id={`${ids}-titolo`}>
        <Icon name="stampa" /> Scanner dei PC
      </h2>
      <p>
        Il programma per lo scanner, installato su un PC dello studio, comanda lo scanner collegato
        a quel PC. Si abbina allo studio una volta, con un codice che vale dieci minuti e per un PC
        solo. Dopo, chi allega un documento a una voce sceglie lo scanner dagli «Allegati»: il
        documento arriva da guardare prima di allegarlo.
      </p>
      <form onSubmit={(e) => void create(e)}>
        <div className="campo">
          <label htmlFor={`${ids}-nome`}>Nome del PC</label>
          <input
            id={`${ids}-nome`}
            value={name}
            maxLength={SCANNER_NAME_MAX}
            required
            aria-describedby={`${ids}-aiuto`}
            onChange={(e) => setName(e.target.value)}
          />
          <p className="aiuto" id={`${ids}-aiuto`}>
            Il nome con cui chi allega riconosce il PC, per esempio «PC della segreteria».
          </p>
        </div>
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
            Crea il codice di abbinamento
          </button>
        </div>
      </form>
      {code && (
        <div className="scansione">
          <p>
            Codice per «{code.nome}», valido fino alle {time(code.scade)} e per un PC solo. Sul PC,
            nella pagina del programma per lo scanner, incolla questo testo in «Abbinamento allo
            studio» e premi «Abbina».
          </p>
          <div className="campo">
            <label htmlFor={`${ids}-testo`}>Testo da incollare nel programma</label>
            <input
              id={`${ids}-testo`}
              className="codice"
              readOnly
              value={code.testo}
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>
          <div className="azioni">
            <button type="button" className="pulsante" onClick={() => void copy()}>
              Copia il testo
            </button>
          </div>
          {copied && <Notice kind="fatto">Testo copiato: incollalo nel programma sul PC.</Notice>}
        </div>
      )}
      <ErrorMessage error={error} />
      {done && <Notice kind="fatto">{done}</Notice>}
      {list.loading && !list.data ? (
        <Loading what="scanner dei PC" />
      ) : !list.data ? (
        <ErrorMessage error={list.error} />
      ) : devices.length === 0 ? (
        <p className="tenue">Nessun PC abbinato.</p>
      ) : (
        <div className="tabella-scorrevole">
          <table className="tabella">
            <caption>PC con il programma per lo scanner</caption>
            <thead>
              <tr>
                <th scope="col">PC</th>
                <th scope="col">Stato</th>
                <th scope="col">Computer</th>
                <th scope="col">Scanner trovati</th>
                <th scope="col">Azioni</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id}>
                  <td>{d.nome}</td>
                  <td>
                    {d.stato === 'in_attesa'
                      ? `Codice in attesa fino alle ${time(d.codiceScade!)}`
                      : `Abbinato il ${date(d.abbinatoIl)}; ${
                          d.collegato ? 'collegato' : 'non collegato'
                        }${d.ultimoContatto ? `, ultimo contatto ${dateTime(d.ultimoContatto)}` : ''}`}
                  </td>
                  <td>
                    {d.computer
                      ? `${d.computer}, ${d.sistema ?? ''}, programma ${d.versione ?? ''}`
                      : '—'}
                  </td>
                  <td>{d.scanner.length ? d.scanner.map((x) => x.nome).join(', ') : '—'}</td>
                  <td>
                    <button
                      type="button"
                      className="pulsante pulsante-piatto"
                      disabled={busy}
                      aria-label={
                        d.stato === 'abbinato'
                          ? `Togli l’abbinamento di «${d.nome}»`
                          : `Annulla il codice per «${d.nome}»`
                      }
                      onClick={() => void revoke(d)}
                    >
                      <Icon name="annulla" />{' '}
                      <span>
                        {d.stato === 'abbinato' ? 'Togli l’abbinamento' : 'Annulla il codice'}
                      </span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
