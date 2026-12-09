# Certificato medico mod. SS3 per l'INPS

Il mod. SS3 è il certificato medico «propedeutico alla domanda di invalidità o di inabilità in ambito previdenziale» (scheda dell'INPS): accompagna, per esempio, la domanda dell'assegno ordinario di invalidità, a cui «deve essere allegata» (scheda dell'INPS dell'assegno). Non è il certificato dell'invalidità civile (`docs/invalidita-civile.md`). Il medico certificatore lo compila e lo invia con il servizio online dell'INPS «Certificato SS3 - Istanza di invalidità». Il programma lo prepara con i dati della cartella, controlla i campi obbligatori, stampa la scheda per compilare il servizio, registra l'invio con il numero dato dall'INPS e mostra il giorno entro cui il paziente presenta la domanda.

## Fonti

In `docs/provenienze.md`, sezione «Certificato medico mod. SS3 (INPS)», con byte e impronte:

- **Scheda dell'INPS** «Certificato medico – mod. SS3» (pubblicata l'1/6/2026, aggiornata il 22/10/2026): il servizio per i medici certificatori abilitati presso una struttura dell'INPS, con il manuale utente.
- **Manuale utente** del servizio (16 pagine, 22/10/2026): registrazione del medico, ricerca del paziente nell'archivio anagrafico dell'INPS, documento di riconoscimento, dati del certificato, salvataggio e invio, numero, attestato e certificato in PDF, ricerca dei certificati.
- **Modello SS3** (cod. AP42), allegato 2 della circolare n. 153 del 14/12/2011: i campi del certificato su carta, con gli obbligatori segnati.
- **Circolare dell'INPS n. 91 del 2/7/2012**: l'invio telematico dal 1° luglio 2012, i medici già accreditati, la ricevuta con il numero da consegnare al paziente, i 90 giorni per la domanda.
- **Scheda dell'INPS** «Assegno ordinario di invalidità per persone con capacità lavorativa ridotta» (aggiornata il 24/8/2026): «Alla domanda deve essere allegata la certificazione medica (mod. SS3)».

## Il certificato

| Sezione                     | Che cosa                                                                                                                                                                                                                                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dati del paziente           | Cognome, nome e codice fiscale, con cui il servizio cerca il paziente nell'archivio dell'INPS e compila da sé i dati anagrafici e di nascita; il sesso, la data e il luogo di nascita, che nel programma vengono dalla cartella e servono a riconoscere il paziente sulla scheda. La data di nascita è obbligatoria. |
| Documento di riconoscimento | Il tipo (il menu del servizio; nel manuale si vede «Carta d'identità»), il numero, chi l'ha rilasciato e la data di rilascio, non dopo oggi e non prima della nascita.                                                                                                                                               |
| Dati del certificato        | Anamnesi lavorativa pregressa e occupazione attuale; anamnesi remota e prossima (in particolare evidenza ricoveri ospedalieri); obiettività; terapia; diagnosi. Testo libero, tutti obbligatori; non sono ammessi i caratteri di controllo.                                                                          |
| Medico certificatore        | Cognome e nome dal profilo; il numero di iscrizione all'ordine provinciale dei medici, che il servizio chiede alla registrazione del medico; il luogo e la data del certificato.                                                                                                                                     |

Il telefono del paziente, obbligatorio sul modello di carta, il servizio online non lo chiede: il programma non lo chiede. Il codice fiscale del medico, sul modello, non è obbligatorio, e il servizio lo prende dalle credenziali.

## L'invio

Il certificato si trasmette solo dal servizio online dell'INPS, con le credenziali del medico (SPID, CIE): il programma non lo manda (regola 7). Il servizio è per i medici certificatori abilitati presso una struttura dell'INPS (scheda); la circolare n. 91 del 2012 diceva che i medici già accreditati per i certificati dell'invalidità civile e convenzionati con il Servizio sanitario nazionale non chiedono di nuovo l'abilitazione. Al primo accesso il medico registra i suoi dati di iscrizione all'albo (manuale, pp. 2–3).

Con «Invia» il servizio memorizza il certificato definitivamente: non si modifica più. Poi mostra il numero univoco del certificato e fa scaricare l'attestato e il certificato in PDF (manuale, pp. 9–11). Il medico consegna al paziente la stampa del certificato con la ricevuta e il numero (circolare n. 91). Nel programma si registrano il giorno e l'ora dell'invio, non dopo adesso e non prima della data del certificato, e il numero dell'INPS, come lo scrive il servizio. Il programma mostra il giorno entro cui il paziente presenta la domanda: 90 giorni dopo l'invio, «pena la scadenza di validità» del certificato (circolare n. 91). La domanda la presenta il paziente, anche con un patronato, riportando il numero del certificato.

La scheda (PDF) ha i dati nell'ordine delle sezioni del servizio e, per una bozza, i problemi; per un certificato inviato il numero e il giorno della domanda. Non è il certificato: quello è il PDF che il servizio fa scaricare dopo l'invio, e si allega nella cartella come gli altri documenti.

## Ciclo

| Stato            | Come si arriva                               | Che cosa si fa                             |
| ---------------- | -------------------------------------------- | ------------------------------------------ |
| Da inviare       | «Nuovo certificato»: la bozza                | Modifica, controlli, scheda, invio, scarto |
| Inviato all'INPS | L'invio registrato, con giorno, ora e numero | Scheda                                     |
| Scartato         | Mai mandato all'INPS                         | Nulla: i dati restano, con il motivo       |

Dopo l'invio il certificato non si modifica più, come nel servizio. Un certificato non si cancella: una bozza mai inviata si scarta con il motivo.

## Dove si vede e chi

- **Cartella › Certificato SS3**: i certificati del paziente con lo stato, il modulo, la scheda, l'invio e lo scarto. Solo medici (`certificate.sign_send`), con il registro degli accessi per ogni azione. Il certificato è del medico che lo scrive: gli altri medici dell'archivio lo leggono e ne stampano la scheda, non lo cambiano; il tentativo va nel registro come negato.
- **Oggi**: «Certificati mod. SS3 da inviare all'INPS», con il paziente e il giorno della bozza, senza la diagnosi. Solo al medico, solo i suoi.
- **Esportazione**: la tabella `ss3_certificate` (`docs/esportazione.md`).

Il certificato è nazionale: nel nucleo, senza parti nei pacchetti regionali.

## Prove

- `packages/domain/test/certificato-ss3.test.ts`: campi obbligatori nell'ordine della scheda, codice fiscale, sesso, caratteri di controllo, date, giorno della domanda, ciclo.
- `apps/api/test/certificato-ss3.test.ts`: bozza proposta dalla cartella, controlli, numero di iscrizione dall'ultimo certificato, invio, scheda, permessi, Oggi, scarto, registro, niente cancellazioni.
- `apps/web/test/certificato-ss3.test.ts`: dal modulo al servizio.
- `apps/api/test/e2e/interfaccia.test.ts`, «certificato medico mod. SS3 per l'INPS (D428)»: dalla cartella all'invio registrato, con la scheda e Oggi.
- I sabotaggi sono nel registro di `docs/avanzamento.md`.

## Da completare, non provato

- Le voci del menu «Documento» del servizio: il manuale mostra solo «Carta d'identità». Il campo resta libero, e le voci vanno lette nel servizio (fermata).
- L'abilitazione della Dr.ssa Rocca al servizio (fermata).
- Il servizio dell'INPS stesso, i dati veri di uno studio, la stampa su carta.
