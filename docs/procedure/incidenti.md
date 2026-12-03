# Incidenti di sicurezza

Bozza (D324) per il requisito NF4.13, «Procedura per gli incidenti di sicurezza» (`docs/lombardia.md`). Le norme sono lette sul testo italiano del Regolamento (UE) 2016/679 pubblicato su EUR-Lex, il 02/12/2026 (`docs/provenienze.md`). Non è una consulenza legale: i requisiti chiedono la revisione di professionisti prima dell'uso con pazienti reali. Dove serve una scelta di SCRIPT c'è «da completare».

## Ruoli e definizione

- Il medico è **titolare del trattamento** dei dati dei suoi pazienti; SCRIPT, che fornisce il servizio, ne è **responsabile del trattamento** (art. 28; requisiti, «Vincoli legali e di licenza»). Il contratto di nomina è da fare. Il ruolo di chi ospita il servizio e degli altri fornitori di SCRIPT si scrive nei loro contratti: da completare.
- **Violazione dei dati personali** (art. 4, punto 12): «la violazione di sicurezza che comporta accidentalmente o in modo illecito la distruzione, la perdita, la modifica, la divulgazione non autorizzata o l'accesso ai dati personali trasmessi, conservati o comunque trattati». Comprende quindi anche un dato perso senza attacco, per esempio un ripristino da un salvataggio con ore di dati in meno.

## Che cosa chiede il GDPR

| Articolo | Chi                       | Che cosa                                                                                                                                                                                                                                                                                                                        |
| -------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 33(2)    | SCRIPT, come responsabile | «Il responsabile del trattamento informa il titolare del trattamento senza ingiustificato ritardo dopo essere venuto a conoscenza della violazione.»                                                                                                                                                                            |
| 28(3)(f) | SCRIPT, come responsabile | Assiste il titolare negli obblighi degli articoli da 32 a 36, «tenendo conto della natura del trattamento e delle informazioni a disposizione del responsabile del trattamento».                                                                                                                                                |
| 33(1)    | Il medico, come titolare  | Notifica all'autorità di controllo (in Italia il Garante per la protezione dei dati personali) «senza ingiustificato ritardo e, ove possibile, entro 72 ore dal momento in cui ne è venuto a conoscenza», salvo che sia improbabile un rischio per le persone; oltre le 72 ore, con i motivi del ritardo.                       |
| 33(3)    | Il medico, con SCRIPT     | La notifica descrive almeno: natura della violazione, con categorie e numero approssimativo di interessati e di registrazioni; un punto di contatto; le probabili conseguenze; le misure prese o proposte.                                                                                                                      |
| 33(4)    | Il medico, con SCRIPT     | Le informazioni che non ci sono subito si danno in fasi successive, senza ulteriore ingiustificato ritardo.                                                                                                                                                                                                                     |
| 33(5)    | Il medico, con SCRIPT     | Ogni violazione si documenta: circostanze, conseguenze, rimedi.                                                                                                                                                                                                                                                                 |
| 34       | Il medico                 | Con un rischio elevato per le persone, la violazione si comunica ai pazienti senza ingiustificato ritardo, in linguaggio semplice. Non serve se i dati erano resi incomprensibili, per esempio cifrati, se le misure prese dopo hanno tolto il rischio elevato, o, con sforzi sproporzionati, si fa una comunicazione pubblica. |

Il canale per la notifica al Garante, e se le convenzioni con gli enti collegati (servizi della regione, Sistema TS, Fascicolo) chiedono di avvisarli: da completare.

## Che cosa dà il programma

- **Registro degli accessi**: chi ha aperto quale cartella e quando, con la catena delle impronte e senza possibilità di modificarlo. Dice quali pazienti e quali dati sono stati visti (art. 33(3), lettera a).
- **Registro delle azioni di amministrazione** (`docs/amministrazione.md`).
- **Avvisi dei blocchi del conto**, nella pagina «Blocchi del conto»: chi, quando, quanti tentativi, da quali indirizzi e postazioni.
- **Avvisi sugli accessi anomali** (Garante, linee guida sul dossier sanitario, par. 7, lett. c): cartelle diverse aperte da un utente in un giorno, accessi in una fascia oraria, consultazioni dell'AFT. Sono spenti finché lo studio non dà le soglie: da completare.
- **Registro tecnico del servizio** (le righe che il servizio scrive per chi lo gestisce, `apps/api/src/logging.ts`): delle richieste metodo, rotta («/api/pazienti/:id»), indirizzo di chi chiede e codice della risposta; degli errori tipo, codici e righe del codice. Mai l'indirizzo con i parametri, gli identificativi, i testi cercati o i valori citati nei messaggi d'errore: lo controlla una prova (`apps/api/test/registro-tecnico.test.ts`). Gli indirizzi di chi chiede sono dati personali degli utenti, non dei pazienti: per quanto si tengono e chi li legge, da completare.
- **Per contenere**: dal server `pnpm utente:ripristina -- --utente NOME --sospendi` sospende qualsiasi utente e chiude le sue sessioni; la riattivazione si fa solo dal server. Da Strumenti l'amministratore dello studio sospende gli altri utenti, con le sessioni chiuse, ma non un titolare con pazienti né l'ultimo titolare attivo (`docs/amministrazione.md`). Le credenziali dei servizi le cambia il medico, presso l'ente e nel programma. Per la chiave dei segreti: [Malware e ransomware](malware-ransomware.md).

## Passi

1. **Accorgersene**: segnalazione, avviso, guasto. Si scrive subito l'ora: i tempi del GDPR contano da quando si sa.
2. **Contenere**: sospendere gli utenti coinvolti, chiudere le sessioni, staccare il servizio se serve. Prima di ripristinare si conservano le prove: registro tecnico, registri del server, una copia del database com'era. Dove e per quanto si conservano: da completare.
3. **Valutare**, con il registro degli accessi e il registro tecnico: che cosa è successo, quali studi, quali dati, quanti pazienti, se i dati erano cifrati, quali conseguenze sono probabili.
4. **Informare i medici** titolari dei dati coinvolti, senza ingiustificato ritardo (art. 33(2)), con quello che si sa delle informazioni dell'art. 33(3), anche a fasi. Canale, testo e chi lo manda: da completare.
5. **Assistere i medici** nella notifica al Garante e nella comunicazione ai pazienti (art. 28(3)(f)): i dati per la notifica e l'elenco dei pazienti coinvolti, preso dal registro degli accessi.
6. **Rimediare**: chiudere la causa, cambiare credenziali e chiavi, ripristinare se serve ([Salvataggio e ripristino](salvataggio-ripristino.md)).
7. **Documentare** l'incidente nel registro qui sotto (art. 33(5)), anche quando non c'è stata notifica.
8. **Rivedere** questa procedura e le altre, se l'incidente mostra che cosa cambiare.

## Recapiti

Da completare: chi in SCRIPT riceve le segnalazioni e a qualsiasi ora; il responsabile della protezione dei dati, se nominato (i requisiti chiedono di valutarne la nomina); il canale del Garante.

## Registro degli incidenti

Per ogni incidente: inizio e momento in cui ce ne si è accorti, che cosa è successo, studi coinvolti, numero dei pazienti coinvolti, dati coinvolti, conseguenze probabili, misure, quando sono stati informati i medici, se e quando i medici hanno notificato al Garante e comunicato ai pazienti, chi l'ha seguito, che cosa cambia. Senza dati dei pazienti: i nomi li tiene il titolare.

Nessun incidente registrato.
