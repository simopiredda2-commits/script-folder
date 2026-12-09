import { useState, type FormEvent } from 'react';
import { ResultNotice } from '../components/common';
import { Icon } from '../components/Icon';
import { api, type ApiError } from '../lib/api';
import { date } from '../lib/format';
import { failure, FormError } from './NewPatientPage';

/** Un familiare come lo dà il servizio (D316), con la rappresentanza di oggi e il perché. */
export interface Relative {
  id: string;
  ruolo: RoleKey;
  ruoloNome: string;
  relazione: string | null;
  cognome: string;
  nome: string;
  codiceFiscale: string | null;
  telefono: string | null;
  email: string | null;
  rappresentanzaSanitaria: boolean;
  /** Assiste il paziente ogni giorno (D421). */
  assiste: boolean;
  /** Incaricato dal paziente di ricevere le informazioni e il consenso (L. 219/2017, art. 1, c. 3). */
  incaricato: boolean;
  provvedimento: string | null;
  dal: string | null;
  al: string | null;
  note: string | null;
  etichetta: string;
  rappresenta: boolean;
  perche: string;
}

/** I ruoli, con le parole del dominio (`RELATIVE_ROLES`). */
const ROLES = [
  ['madre', 'Madre'],
  ['padre', 'Padre'],
  ['genitore', 'Genitore'],
  ['tutore', 'Tutore'],
  ['amministratore_sostegno', 'Amministratore di sostegno'],
  ['curatore', 'Curatore'],
  ['familiare', 'Familiare o persona di riferimento'],
] as const;
type RoleKey = (typeof ROLES)[number][0];
/** I ruoli nominati da un provvedimento: tutore, curatore, amministratore di sostegno. */
const APPOINTED = new Set<RoleKey>(['tutore', 'curatore', 'amministratore_sostegno']);

interface Values {
  ruolo: RoleKey;
  relazione: string;
  cognome: string;
  nome: string;
  codiceFiscale: string;
  telefono: string;
  email: string;
  rappresentanzaSanitaria: boolean;
  assiste: boolean;
  incaricato: boolean;
  provvedimento: string;
  dal: string;
  al: string;
  note: string;
}

const EMPTY: Values = {
  ruolo: 'madre',
  relazione: '',
  cognome: '',
  nome: '',
  codiceFiscale: '',
  telefono: '',
  email: '',
  rappresentanzaSanitaria: false,
  assiste: false,
  incaricato: false,
  provvedimento: '',
  dal: '',
  al: '',
  note: '',
};

const LABELS: Record<keyof Values, string> = {
  ruolo: 'Ruolo',
  relazione: 'Relazione',
  cognome: 'Cognome',
  nome: 'Nome',
  codiceFiscale: 'Codice fiscale',
  telefono: 'Telefono',
  email: 'Email',
  rappresentanzaSanitaria: 'Rappresentanza in ambito sanitario',
  assiste: 'Assiste il paziente',
  incaricato: 'Incaricato dal paziente',
  provvedimento: 'Provvedimento di nomina',
  dal: 'Dal',
  al: 'Al',
  note: 'Note',
};

const valuesOf = (r: Relative): Values => ({
  ruolo: r.ruolo,
  relazione: r.relazione ?? '',
  cognome: r.cognome,
  nome: r.nome,
  codiceFiscale: r.codiceFiscale ?? '',
  telefono: r.telefono ?? '',
  email: r.email ?? '',
  rappresentanzaSanitaria: r.rappresentanzaSanitaria,
  assiste: r.assiste,
  incaricato: r.incaricato,
  provvedimento: r.provvedimento ?? '',
  dal: r.dal ?? '',
  al: r.al ?? '',
  note: r.note ?? '',
});

/** Il corpo per il servizio: i campi vuoti come null, la rappresentanza solo dove vale. */
const bodyOf = (v: Values) => {
  const orNull = (x: string) => x.trim() || null;
  return {
    ruolo: v.ruolo,
    relazione: orNull(v.relazione),
    cognome: v.cognome.trim(),
    nome: v.nome.trim(),
    codiceFiscale: orNull(v.codiceFiscale.toUpperCase()),
    telefono: orNull(v.telefono),
    email: orNull(v.email),
    ...(v.ruolo === 'amministratore_sostegno'
      ? { rappresentanzaSanitaria: v.rappresentanzaSanitaria }
      : {}),
    assiste: v.assiste,
    incaricato: v.incaricato,
    provvedimento: APPOINTED.has(v.ruolo) ? orNull(v.provvedimento) : null,
    dal: orNull(v.dal),
    al: orNull(v.al),
    note: orNull(v.note),
  };
};

/**
 * Genitori, tutori e familiari di riferimento del paziente, con i recapiti, come dato a sé (D316,
 * requisito lombardo F1.5). Accanto a ognuno, se rappresenta il paziente per il consenso e perché:
 * lo dice il servizio con le regole della legge 219/2017, art. 3. Medico e segreteria li scrivono
 * allo stesso modo; «Togli» li toglie dall'elenco, ma restano nello storico e nell'esportazione.
 */
export function RelativesSection({
  patientId,
  relatives,
  canWrite,
  onSaved,
}: {
  patientId: string;
  relatives: Relative[];
  canWrite: boolean;
  onSaved: () => void;
}) {
  /** Il modulo aperto: null chiuso, «nuovo» per aggiungere, l'identificativo per cambiare. */
  const [editing, setEditing] = useState<string | null>(null);
  const [values, setValues] = useState<Values>(EMPTY);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const set = <K extends keyof Values>(key: K, value: Values[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  const open = (id: string, v: Values) => {
    setEditing(id);
    setValues(v);
    setError(null);
    setDone(null);
    setRemoving(null);
  };

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await action();
      setDone(message);
      setEditing(null);
      setRemoving(null);
      onSaved();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const body = bodyOf(values);
    void run(
      () =>
        editing === 'nuovo'
          ? api(`/api/pazienti/${patientId}/familiari`, { method: 'POST', body })
          : api(`/api/pazienti/${patientId}/familiari/${editing}`, { method: 'PUT', body }),
      editing === 'nuovo' ? 'Familiare aggiunto.' : 'Familiare aggiornato.',
    );
  }

  const field = (
    key: 'relazione' | 'cognome' | 'nome' | 'telefono' | 'provvedimento',
    max: number,
    extra: { required?: boolean; help?: string; type?: string; autoComplete?: string } = {},
  ) => (
    <div className="campo">
      <label htmlFor={`familiare-${key}`}>{LABELS[key]}</label>
      <input
        id={`familiare-${key}`}
        type={extra.type ?? 'text'}
        required={extra.required}
        maxLength={max}
        autoComplete={extra.autoComplete ?? 'off'}
        aria-describedby={extra.help ? `familiare-${key}-aiuto` : undefined}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
      />
      {extra.help && (
        <p className="aiuto" id={`familiare-${key}-aiuto`}>
          {extra.help}
        </p>
      )}
    </div>
  );

  return (
    <section className="riquadro" id="familiari" aria-labelledby="titolo-familiari">
      <h2 id="titolo-familiari">
        <Icon name="pazienti" /> Genitori, tutori e familiari
      </h2>
      <p className="aiuto">
        Chi rappresenta il paziente quando si esprime un consenso lo dice la legge 219/2017, art. 3:
        i genitori di un minorenne, il tutore, l’amministratore di sostegno se la nomina prevede
        l’assistenza o la rappresentanza in ambito sanitario. La persona inabilitata esprime il
        consenso da sé. Lo rappresenta anche chi lui, maggiorenne, ha incaricato di ricevere le
        informazioni e di esprimere il consenso in sua vece (art. 1, comma 3). Gli altri familiari
        sono recapiti; chi assiste il paziente compare nella fascia della cartella, con il telefono.
      </p>
      {relatives.length === 0 ? (
        <p className="tenue">Nessun familiare registrato.</p>
      ) : (
        <ul className="elenco-familiari" aria-label="Familiari del paziente">
          {relatives.map((r) => (
            <li key={r.id} className="familiare">
              <p className="familiare-nome">
                <strong>{r.etichetta}</strong>{' '}
                {r.rappresenta ? (
                  <span className="etichetta etichetta-rappresentante">
                    <Icon name="fatto" size={16} /> Rappresenta il paziente
                  </span>
                ) : (
                  <span className="etichetta">Recapito</span>
                )}
                {r.incaricato && (
                  <>
                    {' '}
                    <span className="etichetta">Incaricato dal paziente</span>
                  </>
                )}
                {r.assiste && (
                  <>
                    {' '}
                    <span className="etichetta">Assiste il paziente</span>
                  </>
                )}
              </p>
              <p className="tenue">{r.perche}</p>
              <ul className="elenco-semplice familiare-dati">
                {r.telefono && (
                  <li>
                    Telefono: <a href={`tel:${r.telefono.replace(/\s+/g, '')}`}>{r.telefono}</a>
                  </li>
                )}
                {r.email && (
                  <li>
                    Email: <a href={`mailto:${r.email}`}>{r.email}</a>
                  </li>
                )}
                {r.codiceFiscale && (
                  <li>
                    Codice fiscale: <span className="codice">{r.codiceFiscale}</span>
                  </li>
                )}
                {r.provvedimento && <li>Provvedimento: {r.provvedimento}</li>}
                {(r.dal || r.al) && (
                  <li>
                    {r.dal ? `Dal ${date(r.dal)}` : ''}
                    {r.dal && r.al ? ' ' : ''}
                    {r.al ? `${r.dal ? 'al' : 'Fino al'} ${date(r.al)}` : ''}
                  </li>
                )}
                {r.note && <li>Note: {r.note}</li>}
                {!r.telefono && !r.email && <li className="tenue">Nessun recapito.</li>}
              </ul>
              {canWrite && editing === null && (
                <div className="azioni">
                  <button
                    type="button"
                    className="pulsante"
                    onClick={() => open(r.id, valuesOf(r))}
                  >
                    <Icon name="firma" />{' '}
                    <span>
                      Modifica {r.nome} {r.cognome}
                    </span>
                  </button>
                  {removing === r.id ? (
                    <>
                      <button
                        type="button"
                        className="pulsante"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () =>
                              api(`/api/pazienti/${patientId}/familiari/${r.id}/rimozione`, {
                                method: 'POST',
                              }),
                            `${r.nome} ${r.cognome} tolto dai familiari: resta nello storico.`,
                          )
                        }
                      >
                        <Icon name="annulla" />{' '}
                        <span>
                          Conferma: togli {r.nome} {r.cognome}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="pulsante pulsante-piatto"
                        onClick={() => setRemoving(null)}
                      >
                        <span>Lascia com’era</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="pulsante pulsante-piatto"
                      onClick={() => {
                        setRemoving(r.id);
                        setDone(null);
                      }}
                    >
                      <Icon name="annulla" />{' '}
                      <span>
                        Togli {r.nome} {r.cognome}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {done && <ResultNotice>{done}</ResultNotice>}
      {canWrite && editing === null && (
        <div className="azioni">
          <button type="button" className="pulsante" onClick={() => open('nuovo', EMPTY)}>
            <Icon name="aggiungi" /> <span>Aggiungi un familiare</span>
          </button>
        </div>
      )}
      {canWrite && editing !== null && (
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <legend>{editing === 'nuovo' ? 'Familiare nuovo' : 'Modifica del familiare'}</legend>
            <div className="campo">
              <label htmlFor="familiare-ruolo">{LABELS.ruolo}</label>
              <select
                id="familiare-ruolo"
                value={values.ruolo}
                onChange={(e) => set('ruolo', e.target.value as RoleKey)}
              >
                {ROLES.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            {field('relazione', 100, {
              help: 'Se serve: per esempio «nonna» o «madre affidataria».',
            })}
            {field('cognome', 100, { required: true })}
            {field('nome', 100, { required: true })}
            <div className="campo">
              <label htmlFor="familiare-codiceFiscale">{LABELS.codiceFiscale}</label>
              <input
                id="familiare-codiceFiscale"
                className="codice"
                maxLength={16}
                autoComplete="off"
                value={values.codiceFiscale}
                onChange={(e) => set('codiceFiscale', e.target.value.toUpperCase())}
              />
            </div>
            {field('telefono', 40, { type: 'tel' })}
            <div className="campo">
              <label htmlFor="familiare-email">{LABELS.email}</label>
              <input
                id="familiare-email"
                type="email"
                maxLength={200}
                autoComplete="off"
                value={values.email}
                onChange={(e) => set('email', e.target.value)}
              />
            </div>
            <div className="casella">
              <input
                id="familiare-assiste"
                type="checkbox"
                checked={values.assiste}
                onChange={(e) => set('assiste', e.target.checked)}
                aria-describedby="familiare-assiste-aiuto"
              />
              <label htmlFor="familiare-assiste">Assiste il paziente</label>
            </div>
            <p className="aiuto" id="familiare-assiste-aiuto">
              Chi se ne prende cura ogni giorno: compare nella fascia della cartella, con il
              telefono.
            </p>
            <div className="casella">
              <input
                id="familiare-incaricato"
                type="checkbox"
                checked={values.incaricato}
                onChange={(e) => set('incaricato', e.target.checked)}
                aria-describedby="familiare-incaricato-aiuto"
              />
              <label htmlFor="familiare-incaricato">
                Incaricato dal paziente di ricevere le informazioni e di esprimere il consenso in
                sua vece
              </label>
            </div>
            <p className="aiuto" id="familiare-incaricato-aiuto">
              Il paziente può indicare familiari o una persona di fiducia incaricati di ricevere le
              informazioni e di esprimere il consenso in sua vece; l’indicazione si registra in
              cartella (legge 219/2017, art. 1, comma 3). Per un paziente minorenne il consenso
              resta dei genitori o del tutore (art. 3, comma 2).
            </p>
            {values.ruolo === 'amministratore_sostegno' && (
              <>
                <div className="casella">
                  <input
                    id="familiare-rappresentanzaSanitaria"
                    type="checkbox"
                    checked={values.rappresentanzaSanitaria}
                    onChange={(e) => set('rappresentanzaSanitaria', e.target.checked)}
                    aria-describedby="familiare-rappresentanzaSanitaria-aiuto"
                  />
                  <label htmlFor="familiare-rappresentanzaSanitaria">
                    La nomina prevede l’assistenza o la rappresentanza in ambito sanitario
                  </label>
                </div>
                <p className="aiuto" id="familiare-rappresentanzaSanitaria-aiuto">
                  Solo allora esprime il consenso, insieme al paziente o al suo posto (legge
                  219/2017, art. 3, comma 4). Si legge nel decreto di nomina.
                </p>
              </>
            )}
            {APPOINTED.has(values.ruolo) &&
              field('provvedimento', 300, {
                help: 'Per esempio: decreto del giudice tutelare, con il numero e la data.',
              })}
            <div className="campo campo-stretto">
              <label htmlFor="familiare-dal">{LABELS.dal}</label>
              <input
                id="familiare-dal"
                type="date"
                value={values.dal}
                max={values.al || undefined}
                onChange={(e) => set('dal', e.target.value)}
              />
            </div>
            <div className="campo campo-stretto">
              <label htmlFor="familiare-al">{LABELS.al}</label>
              <input
                id="familiare-al"
                type="date"
                value={values.al}
                min={values.dal || undefined}
                onChange={(e) => set('al', e.target.value)}
              />
            </div>
            <div className="campo">
              <label htmlFor="familiare-note">{LABELS.note}</label>
              <textarea
                id="familiare-note"
                rows={2}
                maxLength={1000}
                value={values.note}
                onChange={(e) => set('note', e.target.value)}
              />
            </div>
            <FormError error={error} labels={LABELS} />
            <div className="azioni">
              <button type="submit" className="pulsante pulsante-primario">
                <Icon name="fatto" /> <span>Salva il familiare</span>
              </button>
              <button
                type="button"
                className="pulsante pulsante-piatto"
                onClick={() => {
                  setEditing(null);
                  setError(null);
                }}
              >
                <Icon name="annulla" /> <span>Lascia com’era</span>
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {editing === null && <FormError error={error} labels={LABELS} />}
    </section>
  );
}
