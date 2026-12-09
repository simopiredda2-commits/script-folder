# Segnalazione delle malattie infettive all'ASL

Il medico che rileva un caso di malattia infettiva, anche solo sospetto, lo segnala alla struttura dell'Azienda sanitaria competente per territorio, che fa l'indagine epidemiologica e manda i dati alla Regione e al Ministero della Salute (sistema PREMAL). Il programma prepara la segnalazione con i dati della cartella, la controlla, stampa la scheda e l'informativa per il paziente e registra l'invio. È il primo dei moduli del punto 1 di D385 (D426).

## Fonti

In `docs/provenienze.md`, sezione «Malattie infettive (PREMAL)», con byte e impronte:

- **DM 7 marzo 2022** (Gazzetta Ufficiale n. 82 del 7/4/2022), il sistema di segnalazione delle malattie infettive (PREMAL):
  - art. 1, c. 1, lett. b: la malattia «che genera allerta»;
  - art. 4: l'obbligo del medico (c. 1), le malattie fuori elenco (c. 2), il destinatario e l'informativa prima della segnalazione (c. 3), le misure di sicurezza (c. 4), la classificazione del caso (c. 5);
  - art. 5, c. 1: i termini, 12 ore per le malattie che generano allerta e 48 per le altre;
  - allegato B, § 4.1: i dati della segnalazione; allegato C: il modello dell'informativa.
- **DM 7 agosto 2026** (Gazzetta Ufficiale n. 252 del 29/10/2026): l'allegato A in vigore, con le infezioni da Hantavirus (079.81), efficace dalla pubblicazione. Sostituisce quello del DM 22 luglio 2022 (Gazzetta n. 208 del 6/9/2022), che a sua volta aveva sostituito quello del 2022.
- **Specifiche funzionali dei tracciati PREMAL v1.15** (Ministero della Salute, ottobre 2026): il codice PREMAL di ogni malattia e la colonna «Allerta sanitaria» (pagine 142–146).
- **Servizio di riferimento regionale di epidemiologia del Piemonte** (SeREMI), pagina sul sistema PREMAL: il medico segnala al Servizio di Igiene e Sanità Pubblica (SISP) competente per la sua area.

## La segnalazione

| Sezione                                      | Che cosa                                                                                                                                                                                             |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Malattia e caso                              | La malattia dall'elenco dell'allegato A, o fuori elenco (art. 4, c. 2) con l'allerta scelta dal medico; la classificazione (possibile, probabile, confermato); quando è stato rilevato; il focolaio. |
| Paziente                                     | Cognome, nome, sesso, nascita, codice fiscale o codice dello straniero (STP, ENI, TEAM), cittadinanza, professione, residenza e domicilio con le ASL, telefono. Proposti dalla cartella.             |
| Dati sanitari                                | Inizio dei sintomi e comune, data della diagnosi, ricovero con struttura, reparto, motivo e date.                                                                                                    |
| Informazioni per la classificazione del caso | Informazioni cliniche ed epidemiologiche, laboratorio con la data del prelievo ed esiti, note.                                                                                                       |
| Informativa al paziente                      | Data e a chi, o perché non è stata data; titolare del trattamento, responsabile della protezione dei dati, contatti.                                                                                 |
| Medico segnalatore                           | Dal profilo del medico: nome, ruolo, telefono, posta elettronica.                                                                                                                                    |

La bozza propone il paziente dalla cartella: un codice STP o ENI al posto del codice fiscale va nel codice dello straniero. La cittadinanza la cartella non la tiene: si scrive. Il titolare del trattamento proposto è lo studio, con la sua posta certificata, o quella ordinaria, per i contatti. Tutto si corregge nella segnalazione; la cartella resta com'è.

## L'elenco dell'allegato A

L'elenco è una banca dati del programma (`docs/banche-dati.md`, «Malattie infettive sottoposte a sorveglianza (PREMAL)»): 80 malattie, 33 che generano allerta, con i codici ICD-9-CM come li stampa il decreto e il codice PREMAL. Si cerca per parole, per codice ICD-9-CM («055», «066.3») o per codice PREMAL («0663ZI»); senza parole si vede tutto l'elenco. «Scegli» porta la malattia nella segnalazione.

Il servizio prende la malattia dell'elenco dall'elenco in uso, con il suo codice PREMAL: nome, codici e allerta sono quelli del decreto e delle specifiche, non quelli che manda la pagina. Un codice che l'elenco in uso non ha è un problema da correggere. Finché la trascrizione non è controllata (A8) l'elenco non c'è: la ricerca lo dice, la malattia si scrive fuori elenco con l'allerta scelta dal medico, e il controllo avvisa che la malattia non è confrontata con l'elenco.

## Il termine

Dodici ore da quando il caso è stato rilevato per le malattie che generano allerta, quarantotto per le altre (art. 5, c. 1). «Caso rilevato il» è una data con l'ora: la bozza propone il momento in cui è stata aperta, il medico la corregge. Finché la malattia, o per una malattia fuori elenco l'allerta, non c'è, il termine non si sa e la pagina lo dice. Nella segnalazione inviata il termine dice se l'invio è stato nel termine o oltre.

Le date con l'ora si scrivono e si leggono con l'ora di Roma, qualunque sia il fuso del computer: la pagina mostra le ore come le stampa la scheda.

## Controlli

Fermano la registrazione dell'invio: la malattia (dell'elenco con il codice PREMAL e l'allerta; fuori elenco con il nome e l'allerta), la classificazione del caso, quando è stato rilevato (non dopo adesso), cognome, nome, sesso e data di nascita del paziente, l'informativa (data, con la data; non data, con il motivo), cognome e nome del medico nel profilo. Date non future, ricovero e dimissione in ordine, i dati del ricovero solo con il ricovero, testi fino a 2000 caratteri.

Avvisano, e la segnalazione parte lo stesso: il codice fiscale o il codice dello straniero, la residenza o il domicilio, il telefono del paziente e quello del medico, che servono all'indagine dell'ASL.

All'invio: non dopo adesso, non prima del rilevamento, e l'informativa non dopo l'invio, perché si dà prima della segnalazione (art. 4, c. 3). Sono controlli di forma (regola 3): la diagnosi resta del medico.

## L'informativa

Il testo è quello dell'allegato C come stampato nella Gazzetta, compreso «con le modalità di indicate». Il programma scrive il titolare del trattamento, il responsabile della protezione dei dati con la sua posta elettronica e i contatti per i diritti; dove mancano, la stampa lascia le righe da scrivere a mano, come il modello. Si stampa dalla segnalazione con «Informativa (PDF)», da dare al paziente o a chi lo rappresenta prima della segnalazione.

## L'invio

La scheda di segnalazione (PDF) ha i dati dell'allegato B nell'ordine del decreto, il termine, il destinatario e, per una bozza con dati da correggere, che cosa manca. Si manda all'ASL fuori dal programma, con il mezzo che l'ASL indica: il decreto chiede misure che assicurino riservatezza, integrità e certezza del destinatario (art. 4, c. 4), non un canale. Nel programma si registra quando, come (posta elettronica certificata, portale, fax, posta elettronica, telefono, a mano, altro) e a chi, con una nota.

Il destinatario proposto è il servizio che nomina il pacchetto della regione dello studio, con l'ASL del medico: in Piemonte il SISP. Senza il pacchetto, le parole del decreto: la struttura preposta dell'Azienda sanitaria competente per territorio, con l'ASL del medico. Il medico lo cambia all'invio.

## Ciclo

| Stato    | Come si arriva                                           | Che cosa si fa                                           |
| -------- | -------------------------------------------------------- | -------------------------------------------------------- |
| Bozza    | «Nuova segnalazione»                                     | Modifica, controlli, informativa e scheda, invio, scarto |
| Inviata  | L'invio registrato, con data e ora, mezzo e destinatario | Informativa e scheda                                     |
| Scartata | Mai mandata all'ASL                                      | Nulla: i dati restano, con il motivo                     |

Dopo l'invio la segnalazione non si modifica più: le informazioni nuove le raccoglie l'ASL con l'indagine (art. 4, c. 7). Il medico resta quello fissato con l'invio. Una segnalazione non si cancella: una bozza mai inviata si scarta con il motivo.

## Dove si vede e chi

- **Cartella › Malattia infettiva**: le segnalazioni del paziente con lo stato e il termine, il modulo, l'informativa e la scheda, l'invio e lo scarto. Solo medici (`certificate.sign_send`), con il registro degli accessi per ogni azione. La segnalazione è del medico che la scrive: gli altri medici dell'archivio la leggono e ne stampano informativa e scheda, non la cambiano; il tentativo va nel registro come negato.
- **Oggi**: «Segnalazioni di malattia infettiva da inviare», con il paziente, quando è stato rilevato il caso e il termine, senza la malattia. Solo al medico, solo le sue.
- **Esportazione**: la tabella `infectious_disease_report` (`docs/esportazione.md`).

## Pacchetti regionali

Il nome del servizio a cui il medico segnala sta nel pacchetto della regione (`infectiousDiseaseRecipient`, parte «Destinatario delle segnalazioni delle malattie infettive»). Il Piemonte nomina il SISP, come dice il SeREMI. Le altre regioni usano le parole del decreto finché il loro pacchetto non nomina il servizio.

## Prove

- `packages/domain/test/segnalazione-malattia-infettiva.test.ts`: controlli, termini, ciclo, ora di Roma nei campi data e ora (anche con il passaggio all'ora legale e il ritorno).
- `packages/reference/test/malattie-infettive.test.ts`: la trascrizione e la ricerca.
- `apps/api/test/segnalazione-malattia-infettiva.test.ts`: elenco, bozza proposta, permessi, malattia dall'elenco, controlli, invio, informativa prima dell'invio, PDF, scarto, Oggi, destinatario, registro, niente cancellazioni.
- `apps/web/test/segnalazione-malattia-infettiva.test.ts`: dal servizio al modulo e ritorno.
- `apps/api/test/e2e/interfaccia.test.ts`, «segnalazione di malattia infettiva (D426)»: dalla cartella all'invio registrato, con Oggi.
- I sabotaggi sono nel registro di `docs/avanzamento.md`.

## Da completare, non provato

- La trascrizione dell'allegato A va controllata da una persona diversa da chi l'ha fatta (A8); finché non lo è, nel programma non c'è l'elenco. Nella dimostrazione l'elenco è in uso come copia da controllare.
- Come ogni ASL vuole ricevere le segnalazioni (indirizzo di posta certificata, portale, modulo proprio): il programma non lo sa e lo sceglie il medico.
- Il sistema PREMAL non riceve dai medici: i dati li manda l'ASL alla Regione. Se una regione dà ai medici un servizio per segnalare, va nel suo pacchetto.
- I dati veri di uno studio; la stampa su carta.
