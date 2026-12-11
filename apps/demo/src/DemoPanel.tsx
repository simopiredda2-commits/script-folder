import { START_URL } from './start';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ACCESS_CHANGED, PHONE_SCAN, secondFactorCode, stopService, type Ready } from './bridge';
import { openProgramPage } from './navigation';
import { autoReduce } from './panel-state';
import { pairSimulatedPc, simulatedPcState, watchSimulatedPc } from './scanner-pc';

type Code = Awaited<ReturnType<typeof secondFactorCode>>['code'];

const group = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

/**
 * Il riquadro della dimostrazione (D221), fuori dall'interfaccia del programma: utenti di prova,
 * password, codice del secondo fattore di chi sta entrando, ripartenza da capo.
 */
export function DemoPanel({ ready, seconds }: { ready: Ready; seconds: number }) {
  const [open, setOpen] = useState(true);
  const [code, setCode] = useState<Code>(null);
  /** La sessione per cui il riquadro ha già deciso se ridursi. */
  const decidedFor = useRef<number | null>(null);
  /** Quando lo si è aperto a mano l'ultima volta. */
  const openedByHand = useRef(0);
  const pill = useRef<HTMLButtonElement>(null);
  /** La scansione dal telefono (D418): il codice chiesto e, sulla pagina del telefono, il ritorno. */
  const [phone, setPhone] = useState<{ code: string; back: string | null } | null>(null);

  /** Il PC simulato per lo scanner (D433), e il codice per cui il riquadro si è già aperto. */
  const [pc, setPc] = useState(simulatedPcState);
  const pcOpenedFor = useRef<number | undefined>(undefined);

  // Creato il codice in Strumenti, il riquadro si apre: il PC simulato si abbina da qui.
  useEffect(
    () =>
      watchSimulatedPc((s) => {
        setPc(s);
        if (s.codiceDel !== undefined && s.codiceDel !== pcOpenedFor.current) {
          pcOpenedFor.current = s.codiceDel;
          openedByHand.current = Date.now();
          setOpen(true);
        }
      }),
    [],
  );

  // Chiesto il codice, il riquadro si apre: nella dimostrazione la pagina del telefono si prova qui.
  useEffect(() => {
    const on = (e: Event) => {
      setPhone({ code: (e as CustomEvent<string>).detail, back: null });
      openedByHand.current = Date.now();
      setOpen(true);
    };
    window.addEventListener(PHONE_SCAN, on);
    return () => window.removeEventListener(PHONE_SCAN, on);
  }, []);

  // Ridotto, il pulsante sta in basso a destra, nel piede del programma: il piede gli fa posto
  // della sua larghezza, così non copre né le scritte del piede né il contenuto (richiesta di
  // Simone del 23/11/2026). La larghezza cambia con il codice.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const button = pill.current;
    if (open || !button) return;
    root.style.setProperty('--dimo-posto', `${Math.ceil(button.getBoundingClientRect().width)}px`);
    root.classList.add('dimo-ridotto');
    return () => root.classList.remove('dimo-ridotto');
  }, [open, code?.code]);

  useEffect(() => {
    let alive = true;
    const tick = () =>
      void secondFactorCode().then((state) => {
        if (!alive) return;
        setCode(state.code);
        // Dopo l'accesso il riquadro si riduce da sé, una volta per sessione: resta il pulsante con
        // il codice. Se lo si è aperto a mano dopo l'accesso resta aperto: non si chiude mentre lo
        // si legge (D241).
        const next = autoReduce(state, decidedFor.current, openedByHand.current);
        decidedFor.current = next.decidedFor;
        if (next.reduce) setOpen(false);
      });
    tick();
    const timer = window.setInterval(tick, 1000);
    window.addEventListener(ACCESS_CHANGED, tick);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener(ACCESS_CHANGED, tick);
    };
  }, []);

  if (!open)
    return (
      <button
        ref={pill}
        type="button"
        className="dimo-apri"
        onClick={() => {
          openedByHand.current = Date.now();
          setOpen(true);
        }}
        aria-expanded="false"
      >
        Dimostrazione
        {/* Di chi è il codice, non solo il numero (suggerimento S5, D259). */}
        {code && (
          <span>
            codice per {code.username}:{' '}
            <span className="dimo-codice-breve">{group(code.code)}</span>
          </span>
        )}
      </button>
    );

  return (
    <aside className="dimo" aria-labelledby="dimo-titolo">
      <div className="dimo-testata">
        <h2 id="dimo-titolo">Dimostrazione</h2>
        <span className="dimo-etichetta">Dati inventati</span>
        <button
          type="button"
          className="dimo-chiudi"
          onClick={() => setOpen(false)}
          aria-expanded="true"
          aria-label="Riduci il riquadro della dimostrazione"
        >
          Riduci
        </button>
      </div>
      <p>
        Programma, database e simulatori girano in questo browser (avvio in {seconds} s). Niente
        esce dal computer. Pazienti inventati: non scrivere dati di persone vere.
      </p>
      {phone && (
        <section aria-labelledby="dimo-telefono">
          <h3 id="dimo-telefono">Scansione dal telefono</h3>
          {phone.back === null ? (
            <>
              <p>
                Qui il programma gira in questo browser: il telefono non lo raggiunge e il codice QR
                non si può usare. La pagina che il telefono aprirebbe si prova qui.
              </p>
              <button
                type="button"
                className="dimo-ricomincia"
                onClick={() => {
                  setPhone({ ...phone, back: `${location.pathname}${location.search}` });
                  openProgramPage(`/scansione#${phone.code}`);
                }}
              >
                Apri qui la pagina del telefono
              </button>
            </>
          ) : (
            <>
              <p>
                Scegli una o più immagini con «Scegli dalle foto», mettile in ordine e mandale. Poi
                torna al computer: il documento aspetta negli allegati della voce, da guardare e da
                allegare.
              </p>
              <button
                type="button"
                className="dimo-ricomincia"
                onClick={() => {
                  setPhone(null);
                  openProgramPage(phone.back!);
                }}
              >
                Torna al computer
              </button>
            </>
          )}
        </section>
      )}
      {(pc.stato !== 'non-abbinato' || pc.codice || pc.problema) && (
        <section aria-labelledby="dimo-scanner">
          <h3 id="dimo-scanner">Scanner sul PC</h3>
          {pc.stato === 'abbinato' && (
            <>
              <p>
                PC simulato abbinato allo studio «{pc.studio}» come «{pc.nome}»: aspetta le
                richieste. Entra come <code>medico</code>, apri una voce con gli allegati, per
                esempio una terapia, e scegli <strong>Scansiona con lo scanner</strong>.
              </p>
              {pc.ultima && <p>Ultima richiesta: {pc.ultima}</p>}
              {pc.codice && (
                <p>
                  Il PC simulato è già abbinato: per abbinarlo di nuovo, togli prima l’abbinamento
                  in Strumenti.
                </p>
              )}
            </>
          )}
          {pc.stato === 'abbinamento' && <p>Abbinamento in corso…</p>}
          {pc.stato !== 'abbinato' && pc.stato !== 'abbinamento' && pc.codice && (
            <>
              <p>
                Qui il programma per lo scanner non c’è: fa la sua parte un PC simulato, con uno
                scanner simulato. Nel programma vero il testo copiato da Strumenti si incolla nella
                sua pagina; qui basta il pulsante.
              </p>
              <button
                type="button"
                className="dimo-ricomincia"
                onClick={() => void pairSimulatedPc()}
              >
                Abbina il PC simulato
              </button>
            </>
          )}
          {pc.problema && <p>{pc.problema}</p>}
        </section>
      )}
      <section aria-labelledby="dimo-utenti">
        <h3 id="dimo-utenti">Per entrare</h3>
        <table>
          <thead>
            <tr>
              <th scope="col">Nome utente</th>
              <th scope="col">Ruolo</th>
            </tr>
          </thead>
          <tbody>
            {ready.users.map((u) => (
              <tr key={u.username}>
                <td>
                  <code>{u.username}</code>
                </td>
                <td>
                  {u.roles.join(', ')}
                  {u.note && <span className="dimo-tenue"> ({u.note})</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Password di tutti: <code>{ready.password}</code>. Postazione: un nome qualsiasi, per
          esempio <code>Ambulatorio</code>.
        </p>
        <p>
          Per le ricette entra come <code>medico</code>: <strong>Pazienti</strong>, apri un
          paziente, <strong>Nuova ricetta</strong>. Farmaci d’esempio: amlodipina, atorvastatina,
          metformina. La banca dati è l’anagrafica AIFA intera: anche classe C, come l’alprazolam, e
          farmaci senza obbligo di ricetta, come l’ibuprofene da banco. Per inviare una ricetta SSN
          serve prima l’accesso regionale: dal nome in alto, <strong>Credenziali</strong>,{' '}
          <strong>Entra con SPID o CIE</strong>, poi <strong>Entra con SPID (simulato)</strong>.
          L’amministratore dello studio non apre le cartelle.
        </p>
        <p>
          Per lo scanner sul PC entra come <code>amministratore</code>: <strong>Strumenti</strong>,{' '}
          <strong>Scanner dei PC</strong>, crea il codice; il PC simulato si abbina da questo
          riquadro.
        </p>
      </section>
      <section aria-labelledby="dimo-anagrafe">
        <h3 id="dimo-anagrafe">{ready.registry.name} simulata</h3>
        <p>All’avvio l’anagrafe regionale simulata ha mandato, da vedere in «Oggi»:</p>
        <ul>
          {ready.registry.exemption && <li>un’esenzione nuova per {ready.registry.exemption};</li>}
          {ready.registry.demographics && (
            <li>un’ASL diversa per {ready.registry.demographics}, da confermare;</li>
          )}
          {ready.registry.deceased && (
            <li>il decesso di {ready.registry.deceased}, da confermare;</li>
          )}
          {ready.registry.revoked && <li>la revoca di {ready.registry.revoked};</li>}
          {ready.registry.doctorChanges.length > 0 && (
            <li>
              la scelta di {ready.registry.doctorChanges.join(' e di ')} per la collega{' '}
              {ready.registry.colleague}: il cambio di medico, da decidere con «Sposta» o «Non
              spostare»;
            </li>
          )}
          <li>un nuovo assistito, {ready.registry.newPatient}, da registrare.</li>
        </ul>
      </section>
      <section aria-labelledby="dimo-aft">
        <h3 id="dimo-aft">AFT</h3>
        <p>
          La Dott.ssa Marchi è nell’{ready.aft.name} insieme a un medico di un altro studio,{' '}
          {ready.aft.colleague} ({ready.aft.studio}), che condivide i suoi pazienti.
        </p>
        <p>
          In <strong>Strumenti › AFT</strong> si consulta la scheda di {ready.aft.patient}, che ha
          dato il consenso: codice fiscale <code>{ready.aft.fiscalCode}</code>, con il motivo
          dell’accesso.
        </p>
      </section>
      <section aria-labelledby="dimo-chat">
        <h3 id="dimo-chat">Chat dello studio</h3>
        <p>
          Il fumetto tondo in basso a destra apre la chat, sopra la pagina su cui si lavora. Nello
          studio {ready.chat.colleague} risponde dopo qualche secondo a chi le scrive in una
          conversazione a due; nell’AFT {ready.chat.aftColleague} ha menzionato la sua paziente con
          il consenso, che si consulta dal messaggio.
        </p>
      </section>
      <section aria-labelledby="dimo-richieste">
        <h3 id="dimo-richieste">Richieste dall’app dello studio</h3>
        <p>
          In <strong>Richieste</strong>, insieme a quelle registrate allo sportello, ci sono tre
          richieste arrivate da Ready!, l’app dello studio, qui simulata:
        </p>
        <ul>
          <li>
            {ready.requests.ricetta}: una ricetta con due farmaci, uno scritto con una lettera in
            meno;
          </li>
          <li>
            {ready.requests.solite}: «le solite medicine», scritta dalla figlia, in scadenza, con la
            risposta alla domanda dello studio;
          </li>
          <li>
            {ready.requests.referto}: un’impegnativa con il referto del laboratorio in PDF, per
            ripetere gli esami dell’ultima volta.
          </li>
        </ul>
        <p>
          <strong>Prepara con l’IA</strong> propone le terapie nominate, da scegliere, e prepara le
          ricette da firmare per il medico; per il referto, <strong>Leggi il referto</strong> porta
          i valori negli esami, da controllare.
        </p>
      </section>
      <section aria-labelledby="dimo-invii">
        <h3 id="dimo-invii">Invii senza risposta</h3>
        <p>
          Una ricetta e un certificato di malattia di {ready.interrupted.patient}, firmati da{' '}
          {ready.interrupted.doctor}, sono rimasti «in invio»: come se il servizio si fosse fermato
          mentre aspettava {ready.interrupted.service} e l’INPS.
        </p>
        <p>
          Il medico segna l’esito chiesto all’ente: la ricetta in{' '}
          <strong>Ricette › Invii senza risposta</strong>, il certificato nella cartella del
          paziente, in <strong>Certificati</strong>, dove porta anche Oggi, da{' '}
          <strong>Certificati di malattia da inviare all’INPS</strong>.
        </p>
        <p>
          Se il certificato non è arrivato, si rimanda; se la trasmissione resta impossibile, si
          rilascia su carta, da <strong>Su carta, se la trasmissione non è possibile</strong>: si
          stampano il certificato per l’INPS e l’attestato per il datore di lavoro, da firmare e
          timbrare, con le istruzioni per il lavoratore.
        </p>
        <p>
          Anche una ricetta di {ready.interrupted.redPatient} è rimasta «in invio»: per lei{' '}
          <strong>Stampa la ricetta rossa</strong>, come vuole la regione quando{' '}
          {ready.interrupted.service} non dà esito. Il numero del modulo è quello del codice a barre
          del ricettario; qui va bene <code>010260000000101</code>. Il PDF si apre per la stampa sul
          modulo; la ricetta parte da sola in DPCM e si segue in{' '}
          <strong>Ricette › Ricette rosse in DPCM</strong>.
        </p>
      </section>
      <section aria-labelledby="dimo-presidi">
        <h3 id="dimo-presidi">Presidi</h3>
        <p>
          Nella cartella, in <strong>Presidi</strong>, si sceglie dal nomenclatore del DPCM LEA:
          allegato 2 (ausili monouso) e allegato 3 (diabete e malattie rare). Qui si vede prima che
          una persona abbia controllato la trascrizione; nel programma entra dopo il controllo.
        </p>
      </section>
      <section aria-labelledby="dimo-catalogo">
        <h3 id="dimo-catalogo">Visite ed esami da prescrivere</h3>
        <p>
          Nella cartella, in <strong>Visite ed esami da prescrivere</strong>, si sceglie dal
          catalogo regionale delle prestazioni della regione dello studio, trascritto dagli atti
          della regione. Anche qui si vede prima che una persona abbia controllato la trascrizione;
          nel programma entra dopo il controllo. Lo stesso vale per le note del nomenclatore
          (allegati 4 e 4D del DPCM LEA) e per le sedute dei cicli, per esempio cercando
          «rieducazione».
        </p>
      </section>
      <section aria-labelledby="dimo-codice">
        <h3 id="dimo-codice">Secondo fattore</h3>
        {/* Si annuncia il codice quando cambia, non il conto alla rovescia di ogni secondo (D232). */}
        <p aria-live="polite" className={code ? undefined : 'dimo-tenue'}>
          {code ? (
            <>
              Codice per <code>{code.username}</code>:{' '}
              <strong className="dimo-codice">{group(code.code)}</strong>
            </>
          ) : (
            <>
              Dopo la password il programma chiede di collegare un’app di autenticazione: qui
              comparirà il codice che l’app mostrerebbe.
            </>
          )}
        </p>
        {code && <p className="dimo-tenue">Cambia fra {code.secondsLeft} s.</p>}
      </section>
      <p className="dimo-tenue">
        Si riparte da capo con «Ricomincia da capo». I documenti si aprono in un visore qui dentro e
        si scaricano con la conferma di claude.ai, dove lo permette; la stampa non è attiva nella
        dimostrazione.
      </p>
      <button
        type="button"
        className="dimo-ricomincia"
        // All'indirizzo d'avvio: da una pagina interna il Worker non si troverebbe (D232).
        onClick={() => {
          stopService();
          location.replace(START_URL);
        }}
      >
        Ricomincia da capo
      </button>
    </aside>
  );
}
