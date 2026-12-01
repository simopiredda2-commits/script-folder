import { useState, type FormEvent } from 'react';
import { ErrorMessage, Loading, Notice } from '../../components/common';
import { Icon } from '../../components/Icon';
import { api, ApiError } from '../../lib/api';
import type { MeasureSetting } from '../../lib/clinical';
import { useApi } from '../../lib/useApi';

interface Row {
  unita: string;
  minimo: string;
  massimo: string;
}

interface MeasureSettings {
  parametri: MeasureSetting[];
  puoModificare: boolean;
}

const asText = (v: number | null) => (v === null ? '' : String(v).replace('.', ','));
const NUMBER = /^\d{1,5}(?:[.,]\d{1,2})?$/;

/**
 * Parametri dello studio (D312): per ogni parametro l'unità proposta nel modulo dei parametri e i
 * limiti contro l'errore di battitura, nell'unità principale. Li vedono tutti; li cambiano i medici e
 * l'amministratore, come gli elenchi. Non sono valori normali e non giudicano il valore (regola 3).
 */
export function MeasureSettingsPanel() {
  const data = useApi<MeasureSettings>('/api/studio/parametri');
  // Fuori dal modulo: il modulo riparte dai valori salvati, l'avviso resta.
  const [saved, setSaved] = useState(false);
  if (data.loading && !data.data) return <Loading what="parametri dello studio" />;
  if (!data.data) return <ErrorMessage error={data.error} />;
  return (
    <>
      <MeasureSettingsForm
        // Dopo il salvataggio il modulo riparte dai valori salvati.
        key={JSON.stringify(data.data.parametri)}
        settings={data.data}
        onEdit={() => setSaved(false)}
        onSaved={() => {
          setSaved(true);
          data.reload();
        }}
      />
      {saved && <Notice kind="fatto">Parametri salvati.</Notice>}
    </>
  );
}

function MeasureSettingsForm({
  settings,
  onEdit,
  onSaved,
}: {
  settings: MeasureSettings;
  onEdit: () => void;
  onSaved: () => void;
}) {
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(
      settings.parametri.map((p) => [
        p.chiave,
        { unita: p.unita, minimo: asText(p.minimo), massimo: asText(p.massimo) },
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const set = (key: string, patch: Partial<Row>) => {
    onEdit();
    setRows((r) => ({ ...r, [key]: { ...r[key]!, ...patch } }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problems: string[] = [];
    const parametri = settings.parametri.map((p) => {
      const r = rows[p.chiave]!;
      const value = (text: string, name: string) => {
        const t = text.trim();
        if (!t) return null;
        if (!NUMBER.test(t)) {
          problems.push(`${p.nome}: il ${name} non è un numero (al più due decimali)`);
          return null;
        }
        return Number(t.replace(',', '.'));
      };
      return {
        chiave: p.chiave,
        unita: r.unita,
        minimo: value(r.minimo, 'minimo'),
        massimo: value(r.massimo, 'massimo'),
      };
    });
    if (problems.length) {
      setError(new ApiError(400, problems.join('. ')));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/api/studio/parametri', { method: 'PUT', body: { parametri } });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} aria-labelledby="titolo-parametri-studio">
      <h3 id="titolo-parametri-studio">Parametri: unità e limiti</h3>
      <p>
        Per ogni parametro, l’unità proposta nel modulo dei parametri e i limiti contro gli errori
        di battitura, nell’unità principale. Un valore fuori dai limiti non si registra, né a mano
        né con l’importazione: per esempio un peso di 720 kg scritto al posto di 72,0. Non sono
        valori normali e non giudicano il valore. Vuoti: nessun limite.
      </p>
      {!settings.puoModificare && (
        <Notice kind="info">Li cambiano i medici e l’amministratore dello studio.</Notice>
      )}
      <fieldset disabled={busy || !settings.puoModificare}>
        <legend className="visivamente-nascosto">Unità e limiti dei parametri</legend>
        <div className="tabella-scorrevole">
          <table className="tabella">
            <caption className="visivamente-nascosto">Parametri dello studio</caption>
            <thead>
              <tr>
                <th scope="col">Parametro</th>
                <th scope="col">Unità proposta</th>
                <th scope="col">Minimo</th>
                <th scope="col">Massimo</th>
              </tr>
            </thead>
            <tbody>
              {settings.parametri.map((p) => {
                const r = rows[p.chiave]!;
                return (
                  <tr key={p.chiave}>
                    <th scope="row">{p.nome}</th>
                    <td>
                      {p.unitaPossibili.length > 1 ? (
                        <select
                          aria-label={`${p.nome}: unità proposta`}
                          value={r.unita}
                          onChange={(e) => set(p.chiave, { unita: e.target.value })}
                        >
                          {p.unitaPossibili.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      ) : (
                        p.unitaPrincipale
                      )}
                    </td>
                    <td>
                      <input
                        className="numero-breve"
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={`${p.nome}: minimo (${p.unitaPrincipale})`}
                        value={r.minimo}
                        onChange={(e) => set(p.chiave, { minimo: e.target.value })}
                      />{' '}
                      <span className="tenue">{p.unitaPrincipale}</span>
                    </td>
                    <td>
                      <input
                        className="numero-breve"
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={`${p.nome}: massimo (${p.unitaPrincipale})`}
                        value={r.massimo}
                        onChange={(e) => set(p.chiave, { massimo: e.target.value })}
                      />{' '}
                      <span className="tenue">
                        {p.unitaPrincipale}
                        {p.massimoFisico !== null ? ` (al più ${p.massimoFisico})` : ''}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {settings.puoModificare && (
          <div className="azioni">
            <button type="submit" className="pulsante pulsante-primario">
              <Icon name="fatto" /> <span>Salva i parametri</span>
            </button>
          </div>
        )}
      </fieldset>
      <ErrorMessage error={error} />
    </form>
  );
}
