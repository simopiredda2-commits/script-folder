import {
  INAIL_ITALY,
  municipalityAt,
  type WorkInjuryAddress,
  type WorkInjuryPlace,
} from '@mmg/domain/work-injury';
import { useEffect, useId, useState } from 'react';
import { query } from '../lib/api';
import { useApi } from '../lib/useApi';
import {
  townLabel,
  type InailNation,
  type InailTown,
  type InailTownCodes,
} from '../lib/work-injury';
import { useDebounced } from '../pages/PrescriptionEditor';
import { ErrorMessage } from './common';
import { Icon } from './Icon';

/**
 * Comuni e nazioni del certificato di infortunio dalle tabelle di decodifica dell'INAIL (D318): si
 * cercano per nome, si sceglie la riga giusta e il certificato porta il codice che l'INAIL vuole
 * (ISTAT del comune valido alla data, codice della nazione). Senza le tabelle importate i codici
 * si scrivono a mano, e la pagina lo dice.
 */

/** I codici di un comune: nomi nei periodi, ASL e CAP. Null mentre carica o senza codice. */
export function useTownCodes(istat: string | null | undefined) {
  const code = istat?.trim() ?? '';
  const loaded = useApi<InailTownCodes>(/^\d{6}$/.test(code) ? `/api/inail/comuni/${code}` : null);
  // Il caricamento di prima resta finché arriva il nuovo: si usa solo se è dello stesso comune.
  const fresh =
    loaded.data && (loaded.data.periodi[0]?.istatCode ?? code) === code ? loaded.data : null;
  return { codes: /^\d{6}$/.test(code) ? fresh : null, error: loaded.error };
}

/** Il nome del comune alla data, o il più recente; null se le tabelle non lo hanno. */
export function townAt(codes: InailTownCodes | null, at: string): InailTown | null {
  if (!codes?.periodi.length) return null;
  return municipalityAt(codes.periodi, at) ?? codes.periodi[0] ?? null;
}

/**
 * Il comune italiano, scelto fra quelli validi alla data `at`: per il luogo di nascita la data di
 * nascita (l'INAIL vuole il comune di allora), per gli indirizzi e l'evento oggi o il giorno
 * dell'evento.
 */
export function TownPicker({
  id,
  label,
  istat,
  at,
  onPick,
  help,
}: {
  id: string;
  label: string;
  istat: string | null | undefined;
  at: string;
  onPick: (istat: string, town: InailTown | null) => void;
  help?: string;
}) {
  const { codes } = useTownCodes(istat);
  const current = townAt(codes, at);
  const [searching, setSearching] = useState(false);
  const [text, setText] = useState('');
  const q = useDebounced(text).trim();
  const search = useApi<{ comuni: InailTown[]; disponibile: boolean }>(
    (searching || !istat) && q.length >= 2 ? `/api/inail/comuni${query({ q, al: at })}` : null,
  );
  const manual = search.data?.disponibile === false || codes?.disponibile === false;
  const chosen = !!istat?.trim();

  if (manual)
    return (
      <div className="campo campo-stretto">
        <label htmlFor={id}>{label}: codice ISTAT</label>
        <input
          id={id}
          className="codice"
          inputMode="numeric"
          maxLength={6}
          value={istat ?? ''}
          aria-describedby={`${id}-aiuto`}
          onChange={(e) => onPick(e.target.value.replace(/\D/g, ''), null)}
        />
        <p className="aiuto" id={`${id}-aiuto`}>
          Le tabelle dell’INAIL non sono nelle banche dati: il codice ISTAT del comune (sei cifre)
          si scrive a mano e non si controlla.
        </p>
      </div>
    );

  return (
    <div className="campo scelta-comune">
      {chosen && !searching ? (
        <>
          <span className="nome-campo" id={`${id}-etichetta`}>
            {label}
          </span>
          <p className="valore-scelto" aria-labelledby={`${id}-etichetta`}>
            <strong>{current ? townLabel(current) : 'Comune'}</strong>{' '}
            <span className="tenue">
              ISTAT <span className="codice">{istat}</span>
            </span>
            {codes && !current && <span className="tenue"> · non è nelle tabelle dell’INAIL</span>}
          </p>
          <button
            type="button"
            className="pulsante pulsante-piatto"
            onClick={() => {
              setText('');
              setSearching(true);
            }}
          >
            <Icon name="cerca" /> <span>Cambia {label.toLowerCase()}</span>
          </button>
        </>
      ) : (
        <div role="search" className="ricerca">
          <label htmlFor={id}>{label}: nome del comune</label>
          <div className="ricerca-campo">
            <Icon name="cerca" />
            <input
              id={id}
              type="search"
              autoComplete="off"
              value={text}
              aria-describedby={`${id}-aiuto`}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
              }}
            />
          </div>
          <p className="aiuto" id={`${id}-aiuto`}>
            {help ?? 'Almeno due lettere; i comuni sono quelli delle tabelle dell’INAIL.'}
          </p>
          <ErrorMessage error={search.error} />
          {q.length >= 2 && search.data && (
            <ul className="risultati" aria-live="polite">
              {search.data.comuni.map((t) => (
                <li key={`${t.istatCode}-${t.validFrom}`} className="risultato">
                  <div>
                    <strong>{townLabel(t)}</strong>{' '}
                    <span className="tenue">
                      ISTAT <span className="codice">{t.istatCode}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    className="pulsante"
                    onClick={() => {
                      onPick(t.istatCode, t);
                      setSearching(false);
                      setText('');
                    }}
                  >
                    <Icon name="fatto" /> <span>Usa {t.name}</span>
                  </button>
                </li>
              ))}
              {search.data.comuni.length === 0 && (
                <li className="tenue">Nessun comune per «{q}» a quella data.</li>
              )}
            </ul>
          )}
          {chosen && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              onClick={() => setSearching(false)}
            >
              <Icon name="annulla" /> <span>Lascia {current ? current.name : 'il comune'}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Una nazione dell'INAIL per codice: per mostrare il nome di quella già scelta. */
function useNation(code: string) {
  const c = code.trim().toUpperCase();
  const r = useApi<{ nazioni: InailNation[]; disponibile: boolean }>(
    c ? `/api/inail/nazioni${query({ q: c })}` : null,
  );
  return {
    nation: r.data?.nazioni.find((n) => n.code === c) ?? null,
    available: r.data?.disponibile ?? null,
  };
}

/** La nazione (o la cittadinanza), cercata per nome o codice nelle tabelle dell'INAIL. */
export function NationPicker({
  id,
  label,
  code,
  show,
  onPick,
  excludeItaly = false,
}: {
  id: string;
  label: string;
  code: string;
  /** Che cosa mostrare: il nome della nazione o quello della cittadinanza. */
  show: 'nation' | 'citizenship';
  onPick: (code: string) => void;
  excludeItaly?: boolean;
}) {
  const { nation, available } = useNation(code);
  const [searching, setSearching] = useState(false);
  const [text, setText] = useState('');
  const q = useDebounced(text).trim();
  const search = useApi<{ nazioni: InailNation[]; disponibile: boolean }>(
    (searching || !code) && q ? `/api/inail/nazioni${query({ q })}` : null,
  );
  const name = (n: InailNation) =>
    show === 'citizenship' ? (n.citizenship ?? n.nation) : n.nation;
  if (available === false || search.data?.disponibile === false)
    return (
      <div className="campo campo-stretto">
        <label htmlFor={id}>{label}: codice dell’INAIL</label>
        <input
          id={id}
          className="codice"
          maxLength={4}
          value={code}
          aria-describedby={`${id}-aiuto`}
          onChange={(e) => onPick(e.target.value.toUpperCase())}
        />
        <p className="aiuto" id={`${id}-aiuto`}>
          Le tabelle dell’INAIL non sono nelle banche dati: il codice (per esempio W001 per
          l’Italia) si scrive a mano e non si controlla.
        </p>
      </div>
    );
  return (
    <div className="campo scelta-comune">
      {code && !searching ? (
        <>
          <span className="nome-campo" id={`${id}-etichetta`}>
            {label}
          </span>
          <p className="valore-scelto" aria-labelledby={`${id}-etichetta`}>
            <strong>{nation ? name(nation) : code}</strong>{' '}
            <span className="tenue">
              codice <span className="codice">{code}</span>
            </span>
          </p>
          <button
            type="button"
            className="pulsante pulsante-piatto"
            onClick={() => {
              setText('');
              setSearching(true);
            }}
          >
            <Icon name="cerca" /> <span>Cambia {label.toLowerCase()}</span>
          </button>
        </>
      ) : (
        <div role="search" className="ricerca">
          <label htmlFor={id}>{label}: nome o codice</label>
          <div className="ricerca-campo">
            <Icon name="cerca" />
            <input
              id={id}
              type="search"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
              }}
            />
          </div>
          <ErrorMessage error={search.error} />
          {q && search.data && (
            <ul className="risultati" aria-live="polite">
              {search.data.nazioni
                .filter((n) => !excludeItaly || n.code !== INAIL_ITALY)
                .map((n) => (
                  <li key={n.code} className="risultato">
                    <div>
                      <strong>{name(n)}</strong>{' '}
                      <span className="tenue">
                        codice <span className="codice">{n.code}</span>
                      </span>
                    </div>
                    <button
                      type="button"
                      className="pulsante"
                      onClick={() => {
                        onPick(n.code);
                        setSearching(false);
                        setText('');
                      }}
                    >
                      <Icon name="fatto" /> <span>Usa {name(n)}</span>
                    </button>
                  </li>
                ))}
              {search.data.nazioni.length === 0 && (
                <li className="tenue">Nessuna nazione per «{q}».</li>
              )}
            </ul>
          )}
          {code && (
            <button
              type="button"
              className="pulsante pulsante-piatto"
              onClick={() => setSearching(false)}
            >
              <Icon name="annulla" /> <span>Lascia {nation ? name(nation) : code}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Un luogo: comune italiano (codice ISTAT) o estero (nazione e nome del comune). */
export function PlaceFields({
  idPrefix,
  label,
  what,
  value,
  at,
  onChange,
  onTown,
}: {
  idPrefix: string;
  label: string;
  /**
   * Di quale luogo si tratta, per i nomi dei campi («di nascita», «dell’evento»): ogni campo ha
   * un nome suo anche per chi li ascolta uno dopo l'altro.
   */
  what: string;
  value: WorkInjuryPlace;
  at: string;
  onChange: (p: WorkInjuryPlace) => void;
  /** Il comune italiano appena scelto, per chi deve aggiornare CAP e ASL. */
  onTown?: (istat: string) => void;
}) {
  const italy = !value.nation || value.nation.toUpperCase() === INAIL_ITALY;
  return (
    <>
      <fieldset className="scelta-in-riga">
        <legend>{label}</legend>
        <div className="casella">
          <input
            type="radio"
            id={`${idPrefix}-italia`}
            name={`${idPrefix}-dove`}
            checked={italy}
            onChange={() => onChange({ nation: INAIL_ITALY, istatCode: '', foreignTown: '' })}
          />
          <label htmlFor={`${idPrefix}-italia`}>In Italia</label>
        </div>
        <div className="casella">
          <input
            type="radio"
            id={`${idPrefix}-estero`}
            name={`${idPrefix}-dove`}
            checked={!italy}
            onChange={() => onChange({ nation: '', istatCode: '', foreignTown: '' })}
          />
          <label htmlFor={`${idPrefix}-estero`}>All’estero</label>
        </div>
      </fieldset>
      {italy ? (
        <TownPicker
          id={`${idPrefix}-comune`}
          label={`Comune ${what}`}
          istat={value.istatCode}
          at={at}
          onPick={(istat) => {
            onChange({ nation: INAIL_ITALY, istatCode: istat, foreignTown: '' });
            onTown?.(istat);
          }}
        />
      ) : (
        <div className="campi-in-riga">
          <NationPicker
            id={`${idPrefix}-nazione`}
            label={`Nazione ${what}`}
            code={value.nation}
            show="nation"
            excludeItaly
            onPick={(nation) => onChange({ ...value, nation, istatCode: '' })}
          />
          <div className="campo">
            <label htmlFor={`${idPrefix}-estero-comune`}>Comune estero {what}</label>
            <input
              id={`${idPrefix}-estero-comune`}
              maxLength={70}
              value={value.foreignTown ?? ''}
              onChange={(e) => onChange({ ...value, foreignTown: e.target.value })}
            />
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Un indirizzo del lavoratore: luogo, via e civico; in Italia anche CAP e ASL, scelti fra quelli
 * che le tabelle dell'INAIL danno per il comune (proposti quando il comune ne ha uno solo).
 */
export function AddressFields({
  idPrefix,
  label,
  what,
  value,
  at,
  onChange,
}: {
  idPrefix: string;
  label: string;
  /** Per i nomi del comune e della nazione: «di residenza», «del domicilio». */
  what: string;
  value: WorkInjuryAddress;
  at: string;
  onChange: (a: WorkInjuryAddress) => void;
}) {
  const id = useId();
  const place = value.place ?? { nation: INAIL_ITALY };
  const italy = !place.nation || place.nation.toUpperCase() === INAIL_ITALY;
  const { codes } = useTownCodes(italy ? place.istatCode : null);
  // Un comune nuovo: CAP e ASL proposti se il comune ne ha uno solo, tolti se non sono suoi.
  const [proposeFor, setProposeFor] = useState<string | null>(null);
  useEffect(() => {
    if (!codes || !proposeFor || codes.periodi[0]?.istatCode !== proposeFor) return;
    const caps = codes.cap.map((c) => c.postalCode);
    const asls = codes.asl.map((a) => a.code);
    onChange({
      ...value,
      postalCode:
        caps.length === 1
          ? caps[0]!
          : caps.includes(value.postalCode ?? '')
            ? value.postalCode
            : '',
      asl: asls.length === 1 ? asls[0]! : asls.includes(value.asl ?? '') ? value.asl : '',
    });
    setProposeFor(null);
    // Si propone una volta per comune scelto: il valore e onChange non fanno ripartire la proposta.
  }, [codes, proposeFor]);
  const caps = codes?.cap ?? [];
  const asls = codes?.asl ?? [];
  return (
    <fieldset aria-describedby={`${id}-nota`}>
      <legend>{label}</legend>
      <PlaceFields
        idPrefix={idPrefix}
        label={`${label}: in Italia o all’estero`}
        what={what}
        value={place}
        at={at}
        onChange={(p) => onChange({ ...value, place: p })}
        onTown={(istat) => setProposeFor(istat)}
      />
      <div className="campi-in-riga">
        <div className="campo">
          <label htmlFor={`${idPrefix}-via`}>Via o piazza</label>
          <input
            id={`${idPrefix}-via`}
            maxLength={50}
            value={value.street ?? ''}
            onChange={(e) => onChange({ ...value, street: e.target.value })}
          />
        </div>
        <div className="campo campo-stretto">
          <label htmlFor={`${idPrefix}-civico`}>Numero civico</label>
          <input
            id={`${idPrefix}-civico`}
            maxLength={5}
            value={value.number ?? ''}
            onChange={(e) => onChange({ ...value, number: e.target.value })}
          />
        </div>
        {italy && (
          <>
            <div className="campo campo-stretto">
              <label htmlFor={`${idPrefix}-cap`}>CAP</label>
              {caps.length > 0 ? (
                <select
                  id={`${idPrefix}-cap`}
                  value={value.postalCode ?? ''}
                  onChange={(e) => onChange({ ...value, postalCode: e.target.value })}
                >
                  <option value="">Scegli</option>
                  {caps.map((c) => (
                    <option key={c.postalCode} value={c.postalCode}>
                      {c.postalCode}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={`${idPrefix}-cap`}
                  inputMode="numeric"
                  maxLength={5}
                  value={value.postalCode ?? ''}
                  onChange={(e) => onChange({ ...value, postalCode: e.target.value })}
                />
              )}
            </div>
            <div className="campo campo-stretto">
              <label htmlFor={`${idPrefix}-asl`}>ASL</label>
              {asls.length > 0 ? (
                <select
                  id={`${idPrefix}-asl`}
                  value={value.asl ?? ''}
                  onChange={(e) => onChange({ ...value, asl: e.target.value })}
                >
                  <option value="">Scegli</option>
                  {asls.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code}
                      {a.name ? ` – ${a.name}` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={`${idPrefix}-asl`}
                  className="codice"
                  maxLength={5}
                  value={value.asl ?? ''}
                  onChange={(e) => onChange({ ...value, asl: e.target.value.toUpperCase() })}
                />
              )}
            </div>
          </>
        )}
      </div>
      <p className="aiuto" id={`${id}-nota`}>
        {italy
          ? 'In Italia servono via, civico, CAP, comune e ASL; CAP e ASL sono quelli del comune nelle tabelle dell’INAIL.'
          : 'All’estero niente CAP e ASL: nazione, comune, via e civico.'}
      </p>
    </fieldset>
  );
}
