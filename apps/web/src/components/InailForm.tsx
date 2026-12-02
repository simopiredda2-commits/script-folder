import { WORK_INJURY_LIMITS } from '@mmg/domain/work-injury';
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';
import { AddressFields, NationPicker, PlaceFields } from './InailPlaces';
import type { InailWorkerForm, WorkInjuryIssue } from '../lib/work-injury';

/**
 * Pezzi dei moduli dei certificati all'INAIL (D318, D320): campi di testo con il limite, domande
 * sì/no, sezioni, elenco dei problemi dei controlli e il lavoratore.
 */

/** I problemi dei controlli, prima del file: il messaggio dice già di quale parte si tratta. */
export function IssueList({ issues, title }: { issues: WorkInjuryIssue[]; title: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Il fuoco va all'elenco: il pulsante premuto resta, ma chi usa la tastiera deve sapere che
  // cosa correggere (WCAG 2.4.3, audit D259).
  useEffect(() => {
    if (issues.length) ref.current?.focus();
  }, [issues]);
  if (!issues.length) return null;
  return (
    <div ref={ref} tabIndex={-1} className="messaggio messaggio-errore" role="alert">
      <Icon name="blocco" />
      <div>
        <p>{title}</p>
        <ul>
          {issues.map((p) => (
            <li key={`${p.field}-${p.message}`}>{p.message}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Un campo di testo del modulo, con l'etichetta e il limite dello schema dell'INAIL. */
export function Text({
  id,
  label,
  value,
  onChange,
  max,
  help,
  area = false,
  narrow = false,
  type,
}: {
  id: string;
  label: string;
  value: string | null | undefined;
  onChange: (v: string) => void;
  max?: number;
  help?: string;
  area?: boolean;
  narrow?: boolean;
  type?: 'date' | 'time' | 'email';
}) {
  const props = {
    id,
    value: value ?? '',
    maxLength: max,
    'aria-describedby': help ? `${id}-aiuto` : undefined,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  return (
    <div className={narrow ? 'campo campo-stretto' : 'campo'}>
      <label htmlFor={id}>{label}</label>
      {area ? <textarea rows={3} {...props} /> : <input type={type ?? 'text'} {...props} />}
      {help && (
        <p className="aiuto" id={`${id}-aiuto`}>
          {help}
        </p>
      )}
    </div>
  );
}

/** Una domanda sì/no dello schema: sì, no o non indicato. */
export function YesNo({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: boolean | null | undefined;
  onChange: (v: boolean | null) => void;
}) {
  const options: [string, boolean | null][] = [
    ['Sì', true],
    ['No', false],
    ['Non indicato', null],
  ];
  return (
    <fieldset className="scelta-in-riga">
      <legend>{label}</legend>
      {options.map(([text, v]) => (
        <div className="casella" key={text}>
          <input
            type="radio"
            id={`${id}-${text}`}
            name={id}
            checked={(value ?? null) === v}
            onChange={() => onChange(v)}
          />
          <label htmlFor={`${id}-${text}`}>{text}</label>
        </div>
      ))}
    </fieldset>
  );
}

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset id={id} className="sezione-modulo">
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}

/**
 * Il lavoratore come lo chiede l'INAIL: anagrafica, cittadinanza, luogo di nascita valido alla data
 * di nascita, recapiti, residenza, domicilio e domicilio per le cure. Lo stesso nel certificato di
 * infortunio (D318) e in quello di malattia professionale (D320).
 */
export function InailWorkerSection({
  k,
  worker,
  at,
  withDomicile,
  withCareDomicile,
  onWorker,
  onDomicile,
  onCareDomicile,
}: {
  k: (s: string) => string;
  worker: InailWorkerForm;
  /** La data a cui si cercano i comuni degli indirizzi (visita o rilascio). */
  at: string;
  withDomicile: boolean;
  withCareDomicile: boolean;
  onWorker: (patch: Partial<InailWorkerForm>) => void;
  onDomicile: (v: boolean) => void;
  onCareDomicile: (v: boolean) => void;
}) {
  return (
    <Section id={k('lavoratore')} title="Lavoratore">
      <p className="aiuto">Dalla cartella; si correggono qui solo per questo certificato.</p>
      <div className="campi-in-riga">
        <Text
          id={k('cf')}
          label="Codice fiscale"
          max={16}
          value={worker.fiscalCode}
          onChange={(v) => onWorker({ fiscalCode: v.toUpperCase() })}
        />
        <Text
          id={k('cognome')}
          label="Cognome"
          max={WORK_INJURY_LIMITS.name}
          value={worker.lastName}
          onChange={(v) => onWorker({ lastName: v })}
        />
        <Text
          id={k('nome')}
          label="Nome"
          max={WORK_INJURY_LIMITS.name}
          value={worker.firstName}
          onChange={(v) => onWorker({ firstName: v })}
        />
      </div>
      <div className="campi-in-riga">
        <div className="campo campo-stretto">
          <label htmlFor={k('sesso')}>Sesso</label>
          <select
            id={k('sesso')}
            value={worker.sex}
            onChange={(e) => onWorker({ sex: e.target.value as 'M' | 'F' })}
          >
            <option value="M">Maschile</option>
            <option value="F">Femminile</option>
          </select>
        </div>
        <Text
          id={k('nascita')}
          label="Data di nascita"
          type="date"
          narrow
          value={worker.birthDate}
          onChange={(v) => onWorker({ birthDate: v })}
        />
        <NationPicker
          id={k('cittadinanza')}
          label="Cittadinanza"
          code={worker.citizenship}
          show="citizenship"
          onPick={(citizenship) => onWorker({ citizenship })}
        />
      </div>
      <PlaceFields
        idPrefix={k('nascita-luogo')}
        label="Luogo di nascita"
        what="di nascita"
        value={worker.birthPlace}
        at={worker.birthDate}
        onChange={(birthPlace) => onWorker({ birthPlace })}
      />
      <p className="aiuto">
        Il comune di nascita è quello valido alla data di nascita, con il suo codice ISTAT di
        allora: la ricerca mostra i comuni di quella data.
      </p>
      <fieldset>
        <legend>Recapiti (almeno uno)</legend>
        <div className="campi-in-riga">
          <div className="campo campo-stretto">
            <label htmlFor={k('tel-prefisso')}>Telefono: prefisso</label>
            <input
              id={k('tel-prefisso')}
              inputMode="numeric"
              maxLength={5}
              value={worker.phone.prefix}
              onChange={(e) => onWorker({ phone: { ...worker.phone, prefix: e.target.value } })}
            />
          </div>
          <div className="campo">
            <label htmlFor={k('tel-numero')}>Telefono: numero</label>
            <input
              id={k('tel-numero')}
              inputMode="tel"
              maxLength={15}
              value={worker.phone.number}
              onChange={(e) => onWorker({ phone: { ...worker.phone, number: e.target.value } })}
            />
          </div>
          <div className="campo campo-stretto">
            <label htmlFor={k('cell-prefisso')}>Cellulare: prefisso</label>
            <input
              id={k('cell-prefisso')}
              inputMode="numeric"
              maxLength={5}
              value={worker.mobile.prefix}
              onChange={(e) => onWorker({ mobile: { ...worker.mobile, prefix: e.target.value } })}
            />
          </div>
          <div className="campo">
            <label htmlFor={k('cell-numero')}>Cellulare: numero</label>
            <input
              id={k('cell-numero')}
              inputMode="tel"
              maxLength={15}
              value={worker.mobile.number}
              onChange={(e) => onWorker({ mobile: { ...worker.mobile, number: e.target.value } })}
            />
          </div>
        </div>
        <p className="aiuto">
          Il prefisso internazionale senza gli zeri iniziali: 39 per l’Italia.
        </p>
        <div className="campi-in-riga">
          <Text
            id={k('email')}
            label="Email"
            type="email"
            max={WORK_INJURY_LIMITS.email}
            value={worker.email}
            onChange={(v) => onWorker({ email: v })}
          />
          <Text
            id={k('pec')}
            label="PEC"
            type="email"
            max={WORK_INJURY_LIMITS.email}
            value={worker.pec}
            onChange={(v) => onWorker({ pec: v })}
          />
        </div>
      </fieldset>
      <AddressFields
        idPrefix={k('residenza')}
        label="Residenza"
        what="di residenza"
        value={worker.residence}
        at={at}
        onChange={(residence) => onWorker({ residence })}
      />
      <div className="casella">
        <input
          type="checkbox"
          id={k('con-domicilio')}
          checked={withDomicile}
          onChange={(e) => onDomicile(e.target.checked)}
        />
        <label htmlFor={k('con-domicilio')}>
          Domicilio diverso dalla residenza (obbligatorio, in Italia, con la residenza all’estero)
        </label>
      </div>
      {withDomicile && (
        <AddressFields
          idPrefix={k('domicilio')}
          label="Domicilio"
          what="del domicilio"
          value={worker.domicile}
          at={at}
          onChange={(domicile) => onWorker({ domicile })}
        />
      )}
      <div className="casella">
        <input
          type="checkbox"
          id={k('con-cure')}
          checked={withCareDomicile}
          onChange={(e) => onCareDomicile(e.target.checked)}
        />
        <label htmlFor={k('con-cure')}>Domicilio per le cure diverso</label>
      </div>
      {withCareDomicile && (
        <>
          <AddressFields
            idPrefix={k('cure')}
            label="Domicilio per le cure"
            what="del domicilio per le cure"
            value={worker.careDomicile}
            at={at}
            onChange={(a) => onWorker({ careDomicile: { ...worker.careDomicile, ...a } })}
          />
          <Text
            id={k('presso')}
            label="Presso"
            max={WORK_INJURY_LIMITS.careOf}
            value={worker.careDomicile.careOf}
            onChange={(v) => onWorker({ careDomicile: { ...worker.careDomicile, careOf: v } })}
          />
        </>
      )}
    </Section>
  );
}
