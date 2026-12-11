import {
  parseStudioScaleText,
  STUDIO_SCALE_DECLARATION,
  STUDIO_SCALE_LIMITS,
} from '@mmg/domain/studio-scales';
import { useState, type FormEvent } from 'react';
import { ErrorMessage, Loading, Notice, ResultNotice } from '../../components/common';
import { Icon } from '../../components/Icon';
import { api, ApiError } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { useApi } from '../../lib/useApi';

interface StudioScale {
  id: string;
  chiave: string;
  versione: string;
  nome: string;
  fonte: string;
  voci: number;
  minimo: number;
  massimo: number;
  testo: string;
  autore: string;
  il: string;
  ritirataIl: string | null;
}

const failure = (e: unknown) =>
  e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile');

const EXAMPLE = `Nome della scala
Fonte: dove lo studio ha preso la scala
Istruzioni: il testo da leggere sopra il modulo (facoltativo)

Prima voce
Prima risposta = 2
Seconda risposta = 1
Terza risposta = 0`;

/**
 * Le scale dello studio (D468): quelle che lo studio ha il diritto di usare e che il programma non
 * distribuisce, come le scale di altri autori riprodotte negli atti delle Regioni (D467). Le
 * aggiunge un titolare incollando il testo, con l'anteprima e la dichiarazione dello studio; si
 * compilano dalla cartella come le altre. Una versione nuova ritira la vecchia; le scale compilate
 * restano.
 */
export function StudioScalesSection() {
  const scales = useApi<{ scale: StudioScale[]; puoScrivere: boolean }>('/api/studio/scale');
  const [editing, setEditing] = useState<{ testo: string; sostituisce: StudioScale | null } | null>(
    null,
  );
  const [done, setDone] = useState<string | null>(null);
  if (scales.loading && !scales.data) return <Loading what="scale dello studio" />;
  if (!scales.data) return <ErrorMessage error={scales.error} />;
  const { scale: list, puoScrivere } = scales.data;
  const active = list.filter((x) => !x.ritirataIl);
  const withdrawn = list.filter(
    (x): x is StudioScale & { ritirataIl: string } => x.ritirataIl !== null,
  );
  return (
    <>
      <p className="aiuto">
        Le scale che lo studio ha il diritto di usare e che il programma non contiene, perché i
        titolari dei diritti chiedono un permesso per distribuirle: per esempio quelle di altri
        autori riprodotte negli atti delle Regioni. Un medico titolare incolla il testo della scala
        dalla fonte che lo studio usa, controlla l’anteprima e dichiara il diritto di usarla. La
        scala si compila poi dalla cartella, fra le altre: il medico sceglie le risposte e scrive il
        totale, il programma non somma.
      </p>
      {done && <ResultNotice>{done}</ResultNotice>}
      <section className="riquadro" aria-labelledby="scale-studio-in-uso">
        <h2 id="scale-studio-in-uso">Scale in uso</h2>
        {active.length === 0 ? (
          <p className="tenue">Nessuna scala dello studio.</p>
        ) : (
          <ul className="elenco-semplice">
            {active.map((x) => (
              <ScaleRow
                key={x.id}
                scale={x}
                canWrite={puoScrivere}
                onNewVersion={() => {
                  setDone(null);
                  setEditing({ testo: x.testo, sostituisce: x });
                }}
                onWithdrawn={() => {
                  setDone(`Scala ritirata: ${x.nome}. Le scale già compilate restano in cartella.`);
                  scales.reload();
                }}
              />
            ))}
          </ul>
        )}
        {puoScrivere && !editing && (
          <div className="azioni">
            <button
              type="button"
              className="pulsante"
              onClick={() => {
                setDone(null);
                setEditing({ testo: '', sostituisce: null });
              }}
            >
              <Icon name="aggiungi" /> <span>Aggiungi una scala</span>
            </button>
          </div>
        )}
        {!puoScrivere && (
          <p className="aiuto">
            Le scale dello studio le aggiungono e le ritirano i medici titolari.
          </p>
        )}
      </section>
      {editing && (
        <ScaleEditor
          initial={editing.testo}
          replaces={editing.sostituisce}
          onCancel={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            setDone(message);
            scales.reload();
          }}
        />
      )}
      {withdrawn.length > 0 && (
        <details className="riquadro">
          <summary>Scale ritirate ({withdrawn.length})</summary>
          <ul className="elenco-semplice">
            {withdrawn.map((x) => (
              <li key={x.id}>
                {x.nome}, versione {x.versione.slice(1)}: ritirata il {dateTime(x.ritirataIl)}.
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function ScaleRow({
  scale,
  canWrite,
  onNewVersion,
  onWithdrawn,
}: {
  scale: StudioScale;
  canWrite: boolean;
  onNewVersion: () => void;
  onWithdrawn: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  async function withdraw() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/studio/scale/${scale.id}/ritira`, { method: 'POST' });
      onWithdrawn();
    } catch (err) {
      setError(failure(err));
      setBusy(false);
    }
  }
  return (
    <li>
      <strong>{scale.nome}</strong>, versione {scale.versione.slice(1)}: {scale.voci}{' '}
      {scale.voci === 1 ? 'voce' : 'voci'}, totale da {scale.minimo} a {scale.massimo}.{' '}
      <span className="tenue">
        Fonte: {scale.fonte}. Aggiunta da {scale.autore} il {dateTime(scale.il)}.
      </span>
      {canWrite && (
        <div className="azioni">
          <button type="button" className="pulsante" onClick={onNewVersion} disabled={busy}>
            <Icon name="firma" /> <span>Versione nuova</span>
          </button>
          {confirm ? (
            <>
              <button
                type="button"
                className="pulsante"
                onClick={() => void withdraw()}
                disabled={busy}
              >
                <Icon name="archivio" /> <span>Conferma il ritiro</span>
              </button>
              <button type="button" className="pulsante" onClick={() => setConfirm(false)}>
                <Icon name="annulla" /> <span>Non ritirare</span>
              </button>
            </>
          ) : (
            <button type="button" className="pulsante" onClick={() => setConfirm(true)}>
              <Icon name="archivio" /> <span>Ritira</span>
            </button>
          )}
        </div>
      )}
      <ErrorMessage error={error} />
    </li>
  );
}

function ScaleEditor({
  initial,
  replaces,
  onCancel,
  onSaved,
}: {
  initial: string;
  replaces: StudioScale | null;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const [text, setText] = useState(initial);
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const preview = text.trim() ? parseStudioScaleText(text) : null;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!preview?.ok || !declared) return;
    setBusy(true);
    setError(null);
    try {
      await api('/api/studio/scale', {
        method: 'POST',
        body: {
          testo: text,
          dichiarazione: true,
          ...(replaces ? { sostituisce: replaces.id } : {}),
        },
      });
      onSaved(
        replaces
          ? `Versione nuova salvata: ${preview.scala.nome}. La versione di prima è ritirata.`
          : `Scala aggiunta: ${preview.scala.nome}. Si compila dalla cartella, fra le scale.`,
      );
    } catch (err) {
      setError(failure(err));
      setBusy(false);
    }
  }

  return (
    <form className="riquadro" aria-labelledby="scala-studio-modulo" onSubmit={(e) => void save(e)}>
      <h2 id="scala-studio-modulo">
        {replaces ? `Versione nuova: ${replaces.nome}` : 'Aggiungi una scala dello studio'}
      </h2>
      <div className="campo">
        <label htmlFor="scala-studio-testo">Testo della scala</label>
        <textarea
          id="scala-studio-testo"
          rows={16}
          maxLength={STUDIO_SCALE_LIMITS.text}
          spellCheck={false}
          aria-describedby="scala-studio-aiuto"
          placeholder={EXAMPLE}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="aiuto" id="scala-studio-aiuto">
          <p>Una riga per volta:</p>
          <ul className="elenco-semplice">
            <li>la prima riga è il nome della scala;</li>
            <li>una riga che comincia con «Fonte:» dice dove lo studio ha preso la scala;</li>
            <li>una riga che comincia con «Istruzioni:» si legge sopra il modulo (facoltativa);</li>
            <li>
              una riga che finisce con un numero da 0 a 100 è una risposta, con i suoi punti (anche
              dopo «=», tra parentesi o seguito da «punti»);
            </li>
            <li>ogni altra riga apre una voce; le righe vuote non contano.</li>
          </ul>
        </div>
      </div>
      {preview && !preview.ok && (
        <Notice kind="avviso">
          <span>Da correggere prima di salvare:</span>
          <ul className="elenco-semplice">
            {preview.errori.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </Notice>
      )}
      {preview?.ok && (
        <section aria-labelledby="scala-studio-anteprima">
          <h3 id="scala-studio-anteprima">Anteprima: {preview.scala.nome}</h3>
          <p className="aiuto">
            Fonte: {preview.scala.fonte}. Totale da {preview.scala.minimo} a {preview.scala.massimo}
            .
          </p>
          {preview.scala.istruzioni && <p>{preview.scala.istruzioni}</p>}
          <table className="tabella">
            <thead>
              <tr>
                <th scope="col">Voce</th>
                <th scope="col">Risposta</th>
                <th scope="col">Punti</th>
              </tr>
            </thead>
            <tbody>
              {preview.scala.voci.flatMap((v, i) =>
                v.opzioni.map((o, j) => (
                  <tr key={`${i}-${j}`}>
                    {j === 0 && (
                      <th scope="rowgroup" rowSpan={v.opzioni.length}>
                        {v.testo}
                      </th>
                    )}
                    <td>{o.testo}</td>
                    <td>{o.punti}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </section>
      )}
      <div className="casella">
        <input
          id="scala-studio-dichiarazione"
          type="checkbox"
          checked={declared}
          onChange={(e) => setDeclared(e.target.checked)}
        />
        <label htmlFor="scala-studio-dichiarazione">{STUDIO_SCALE_DECLARATION}</label>
      </div>
      <div className="azioni">
        <button
          type="submit"
          className="pulsante pulsante-primario"
          disabled={busy || !preview?.ok || !declared}
        >
          <Icon name="fatto" />{' '}
          <span>{replaces ? 'Salva la versione nuova' : 'Aggiungi la scala'}</span>
        </button>
        <button type="button" className="pulsante" onClick={onCancel} disabled={busy}>
          <Icon name="annulla" /> <span>Annulla</span>
        </button>
      </div>
      <ErrorMessage error={error} />
    </form>
  );
}
