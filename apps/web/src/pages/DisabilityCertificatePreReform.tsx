import {
  DISABILITY_ICD9_MAX,
  DISABILITY_TEXT_MAX,
  PRE_REFORM_ANSWER_LABELS,
  PRE_REFORM_ANSWERS,
  PRE_REFORM_DECLARATION_LABELS,
  PRE_REFORM_PURPOSE_LABELS,
  PRE_REFORM_PURPOSES,
  type DisabilityAddress,
  type DisabilityCertificateInput,
  type DisabilityDeclaration,
  type PreReformAnswer,
  type PreReformDeclaration,
} from '@mmg/domain/disability-certificate';
import { Icd9Codes } from '../components/Icd9Codes';
import { Section, Text, YesNo } from '../components/InailForm';
import { emptyAddress, type ProblemCode } from '../lib/disability-certificate';

/** Il servizio dell'INPS non dice il massimo dei testi del certificato di prima: un tetto largo. */
const LONG = 4 * DISABILITY_TEXT_MAX;

type Set = (patch: Partial<DisabilityCertificateInput>) => void;

/** Le voci di una scelta multipla, nell'ordine del modulo. */
function toggled<T extends string>(chosen: readonly T[], v: T, on: boolean, order: readonly T[]) {
  return order.filter((x) => (x === v ? on : chosen.includes(x)));
}

/** Indirizzo, numero civico, comune, provincia e CAP. */
function AddressFields({
  id,
  of,
  value,
  onChange,
}: {
  id: string;
  /** «della residenza», «del domicilio». */
  of: string;
  value: DisabilityAddress;
  onChange: (patch: Partial<DisabilityAddress>) => void;
}) {
  return (
    <>
      <div className="campi-in-riga">
        <Text
          id={`${id}-via`}
          label={`Indirizzo ${of}`}
          max={200}
          value={value.street}
          onChange={(v) => onChange({ street: v })}
        />
        <Text
          id={`${id}-civico`}
          label={`Numero civico ${of}`}
          max={20}
          narrow
          value={value.number}
          onChange={(v) => onChange({ number: v })}
        />
      </div>
      <div className="campi-in-riga">
        <Text
          id={`${id}-comune`}
          label={`Comune ${of}`}
          max={200}
          value={value.town}
          onChange={(v) => onChange({ town: v })}
        />
        <Text
          id={`${id}-provincia`}
          label={`Provincia ${of} (sigla)`}
          max={60}
          narrow
          value={value.province}
          onChange={(v) => onChange({ province: v })}
        />
        <Text
          id={`${id}-cap`}
          label={`CAP ${of}`}
          max={20}
          narrow
          value={value.postalCode}
          onChange={(v) => onChange({ postalCode: v })}
        />
      </div>
    </>
  );
}

/** Sì, no o «non mi esprimo», come nel fac-simile dell'INPS. */
function Answer({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: PreReformAnswer | null;
  onChange: (v: PreReformAnswer) => void;
}) {
  return (
    <fieldset className="scelta-in-riga">
      <legend>{label}</legend>
      {PRE_REFORM_ANSWERS.map((a) => (
        <div className="casella" key={a}>
          <input
            type="radio"
            id={`${id}-${a}`}
            name={id}
            checked={value === a}
            onChange={() => onChange(a)}
          />
          <label htmlFor={`${id}-${a}`}>{PRE_REFORM_ANSWER_LABELS[a]}</label>
        </div>
      ))}
    </fieldset>
  );
}

/**
 * Il certificato di prima della riforma (D436): per chi ha almeno 70 anni con le due condizioni
 * della legge 50/2026, fino al 31/12/2027 (messaggio INPS n. 1377/2026). Le sezioni del modulo del
 * servizio dell'INPS, con le parole del fac-simile dell'INPS; i dati in comune con il certificato
 * della riforma (paziente, anamnesi, diagnosi, codici, medico) sono gli stessi campi. Niente
 * documenti: nel certificato di prima si allegano con un altro servizio dell'INPS.
 */
export function PreReformSections({
  c,
  set,
  k,
  locked = false,
  problems = [],
}: {
  c: DisabilityCertificateInput;
  set: Set;
  k: (s: string) => string;
  /** I problemi attivi del paziente con il codice ICD-9-CM (D437). */
  problems?: ProblemCode[];
  /** L'integrativo collegato: i dati del soggetto sono quelli del certificato inviato (D437). */
  locked?: boolean;
}) {
  const p = c.patient;
  const pr = c.preReform;
  const setPr = (patch: Partial<typeof pr>) => set({ preReform: { ...pr, ...patch } });
  const setPatient = (patch: Partial<typeof p>) => set({ patient: { ...p, ...patch } });
  const domicile = p.domicile ?? { ...emptyAddress(), facility: null };
  const has = (d: DisabilityDeclaration) => c.declarations.includes(d);
  const declare = (d: PreReformDeclaration, on: boolean) =>
    set({
      declarations: toggled(c.declarations, d, on, [
        'neoplasia',
        'gravita',
        'intrasportabilita',
        'fatto_di_terzi',
      ]),
    });
  const declaration = (d: PreReformDeclaration) => (
    <div className="casella" key={d}>
      <input
        type="checkbox"
        id={k(`prima-${d}`)}
        checked={has(d)}
        onChange={(ev) => declare(d, ev.target.checked)}
      />
      <label htmlFor={k(`prima-${d}`)}>{PRE_REFORM_DECLARATION_LABELS[d]}</label>
    </div>
  );

  // L'integrativo di prima: la diagnosi, le risposte per l'indennità di accompagnamento e la
  // richiesta di visita domiciliare (circolare INPS n. 42/2025, par. 1.2; D437).
  const supplementary = c.kind === 'supplementary';

  return (
    <>
      {supplementary ? (
        <Section id={k('integrativo-prima')} title="Certificato integrativo">
          <p className="aiuto">
            L’integrativo di prima si trasmette se la domanda è già presentata e abbinata al
            certificato introduttivo: per chiedere la visita domiciliare, almeno 5 giorni prima
            della visita ambulatoriale, o per inserire, integrare o rettificare le risposte per
            l’indennità di accompagnamento (circolare INPS n. 42/2025, par. 1.2).
          </p>
        </Section>
      ) : (
        <Section
          id={k('non-autosufficienza')}
          title="Condizione di non autosufficienza (legge 20 aprile 2026, n. 50)"
        >
          <p className="aiuto">
            Il certificato di prima vale fino al 31/12/2027 per chi ha almeno 70 anni con tutte e
            due le condizioni (messaggio INPS n. 1377/2026). Dopo l’invio il paziente presenta la
            domanda amministrativa entro 90 giorni, con il numero del certificato.
          </p>
          <YesNo
            id={k('prima-cronica')}
            label="Almeno una patologia cronica"
            value={c.elderly.chronicDisease}
            onChange={(v) => set({ elderly: { ...c.elderly, chronicDisease: v } })}
          />
          <YesNo
            id={k('prima-autonomia')}
            label="Condizioni cliniche con la progressiva riduzione delle funzioni fisiologiche e il rischio di perdita dell’autonomia (art. 27, c. 2, del D.Lgs. 29/2024)"
            value={c.elderly.functionalDecline}
            onChange={(v) => set({ elderly: { ...c.elderly, functionalDecline: v } })}
          />
        </Section>
      )}

      <fieldset disabled={locked} className="senza-bordo">
        <Section id={k('soggetto')} title="Sezione 1 – Dati del soggetto">
          <p className="aiuto">
            Proposti dalla cartella; il servizio dell’INPS li prende dai suoi archivi: si
            controllano. La cartella resta com’è.
          </p>
          <div className="campi-in-riga">
            <Text
              id={k('prima-codice-fiscale')}
              label="Codice fiscale"
              max={16}
              narrow
              value={p.fiscalCode}
              onChange={(v) => setPatient({ fiscalCode: v })}
            />
            <Text
              id={k('prima-cognome')}
              label="Cognome"
              max={200}
              value={p.lastName}
              onChange={(v) => setPatient({ lastName: v })}
            />
            <Text
              id={k('prima-nome')}
              label="Nome"
              max={200}
              value={p.firstName}
              onChange={(v) => setPatient({ firstName: v })}
            />
          </div>
          <fieldset className="scelta-in-riga">
            <legend>Sesso</legend>
            {(['M', 'F'] as const).map((x) => (
              <div className="casella" key={x}>
                <input
                  type="radio"
                  id={k(`prima-sesso-${x}`)}
                  name={k('prima-sesso')}
                  checked={pr.sex === x}
                  onChange={() => setPr({ sex: x })}
                />
                <label htmlFor={k(`prima-sesso-${x}`)}>{x}</label>
              </div>
            ))}
          </fieldset>
          <div className="campi-in-riga">
            <Text
              id={k('prima-nascita')}
              label="Data di nascita"
              type="date"
              narrow
              value={p.birthDate}
              onChange={(v) => setPatient({ birthDate: v })}
            />
            <Text
              id={k('prima-luogo-nascita')}
              label="Luogo di nascita"
              max={200}
              value={p.birthPlace}
              onChange={(v) => setPatient({ birthPlace: v })}
            />
          </div>
          <AddressFields
            id={k('prima-residenza')}
            of="della residenza"
            value={p.residence}
            onChange={(patch) => setPatient({ residence: { ...p.residence, ...patch } })}
          />
          <Text
            id={k('prima-asl')}
            label="ASL di appartenenza"
            max={200}
            value={pr.asl}
            onChange={(v) => setPr({ asl: v })}
          />
          <div className="casella">
            <input
              type="checkbox"
              id={k('prima-domicilio-diverso')}
              checked={p.domicile !== null}
              onChange={(ev) =>
                setPatient({
                  domicile: ev.target.checked ? { ...emptyAddress(), facility: null } : null,
                })
              }
            />
            <label htmlFor={k('prima-domicilio-diverso')}>Domicilio diverso dalla residenza</label>
          </div>
          {p.domicile && (
            <fieldset>
              <legend>Domicilio</legend>
              <AddressFields
                id={k('prima-domicilio')}
                of="del domicilio"
                value={domicile}
                onChange={(patch) => setPatient({ domicile: { ...domicile, ...patch } })}
              />
            </fieldset>
          )}
        </Section>
      </fieldset>

      <Section id={k('clinici')} title="Sezione 2 – Elementi clinici">
        {!supplementary && (
          <>
            <Text
              id={k('prima-anamnesi')}
              label="Anamnesi (facoltativa)"
              area
              max={LONG}
              value={c.history}
              onChange={(v) => set({ history: v })}
            />
            <Text
              id={k('prima-obiettivita')}
              label="Obiettività (facoltativa)"
              area
              max={LONG}
              value={pr.objectivity}
              onChange={(v) => setPr({ objectivity: v })}
            />
          </>
        )}
        <Text
          id={k('prima-diagnosi')}
          label="Diagnosi"
          area
          max={LONG}
          value={c.diagnosis}
          onChange={(v) => set({ diagnosis: v })}
        />
        <Icd9Codes
          id={k('prima-codice')}
          legend={`Codici ICD-9-CM (fino a ${DISABILITY_ICD9_MAX})`}
          codes={c.icd9}
          fromProblems={problems}
          onChange={(icd9) => set({ icd9 })}
        />
      </Section>

      {!supplementary && (
        <>
          <Section id={k('ulteriori')} title="Ulteriori elementi di rilievo">
            <Text
              id={k('prima-specificazione')}
              label="Ulteriore specificazione della patologia (facoltativa)"
              area
              max={LONG}
              value={pr.furtherSpecification}
              onChange={(v) => setPr({ furtherSpecification: v })}
            />
            <Text
              id={k('prima-terapia')}
              label="Terapia (facoltativa)"
              area
              max={LONG}
              value={pr.therapy}
              onChange={(v) => setPr({ therapy: v })}
            />
          </Section>

          <Section id={k('fine')} title="Il certificato è rilasciato ai fini della domanda di">
            <fieldset>
              <legend>Uno o più</legend>
              {PRE_REFORM_PURPOSES.map((x) => (
                <div className="casella" key={x}>
                  <input
                    type="checkbox"
                    id={k(`prima-fine-${x}`)}
                    checked={pr.purposes.includes(x)}
                    onChange={(ev) =>
                      setPr({
                        purposes: toggled(pr.purposes, x, ev.target.checked, PRE_REFORM_PURPOSES),
                      })
                    }
                  />
                  <label htmlFor={k(`prima-fine-${x}`)}>{PRE_REFORM_PURPOSE_LABELS[x]}</label>
                </div>
              ))}
            </fieldset>
          </Section>
        </>
      )}

      <Section id={k('si-certifica')} title="Si certifica che la persona è">
        <Answer
          id={k('prima-deambulazione')}
          label="Impossibilitata a deambulare senza l’aiuto permanente di un accompagnatore"
          value={pr.walking}
          onChange={(v) => setPr({ walking: v })}
        />
        <Answer
          id={k('prima-atti')}
          label="Non in grado di compiere gli atti quotidiani della vita senza assistenza continua"
          value={pr.dailyLife}
          onChange={(v) => setPr({ dailyLife: v })}
        />
        {supplementary ? (
          <fieldset>
            <legend>Richiesta di visita domiciliare (facoltativa)</legend>
            {declaration('intrasportabilita')}
          </fieldset>
        ) : (
          <>
            <fieldset>
              <legend>Le altre attestazioni (facoltative)</legend>
              {declaration('neoplasia')}
              {declaration('gravita')}
              {declaration('intrasportabilita')}
            </fieldset>
            <YesNo
              id={k('prima-anffas')}
              label="Affetta da patologia di competenza ANFFAS"
              value={pr.anffas}
              onChange={(v) => setPr({ anffas: v })}
            />
          </>
        )}
      </Section>

      {!supplementary && (
        <Section id={k('segnalazioni')} title="Segnalazioni">
          <Icd9Codes
            id={k('prima-codice-intellettiva')}
            legend="Patologie di disabilità intellettiva e/o relazionale (codice ICD-9-CM, facoltativo)"
            searchLabel="Cerca il codice della disabilità intellettiva e/o relazionale"
            codes={pr.intellectualDisability ? [pr.intellectualDisability] : []}
            max={1}
            onChange={(codes) => setPr({ intellectualDisability: codes[0] ?? null })}
          />
          <fieldset>
            <legend>Art. 41 della legge 183/2010 (facoltativo)</legend>
            {declaration('fatto_di_terzi')}
          </fieldset>
          <Text
            id={k('prima-specialista')}
            label="Specialista in commissione (facoltativo)"
            max={300}
            value={pr.commissionSpecialist}
            onChange={(v) => setPr({ commissionSpecialist: v })}
            help="Solo se il servizio dell’INPS lo chiede per la regione di residenza del paziente."
          />
        </Section>
      )}

      <Section id={k('medico-curante')} title="Medico curante">
        <div className="campi-in-riga">
          <Text
            id={k('prima-iscrizione')}
            label="Numero di iscrizione all’ordine provinciale dei medici"
            max={20}
            narrow
            value={c.doctor.orderNumber}
            onChange={(v) => set({ doctor: { ...c.doctor, orderNumber: v } })}
            help="Solo le cifre significative, senza zeri davanti."
          />
          <Text
            id={k('prima-luogo')}
            label="Luogo"
            max={200}
            value={c.doctor.place}
            onChange={(v) => set({ doctor: { ...c.doctor, place: v } })}
          />
          <Text
            id={k('prima-data')}
            label="Data"
            type="date"
            narrow
            value={c.doctor.date}
            onChange={(v) => set({ doctor: { ...c.doctor, date: v } })}
          />
        </div>
      </Section>
    </>
  );
}
