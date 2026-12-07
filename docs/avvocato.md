# Domande per l'avvocato

I requisiti chiedono la revisione di un avvocato prima del lancio. Qui le domande aperte, raccolte alla fermata del 7/12/2026 (D394), ognuna con la scelta di oggi nel programma. Se il parere cambia una scelta, cambiano il programma e, dove serve, il sito di SCRIPT. Quando: più avanti (D395). Prima si scrivono da qui i contratti di SCRIPT (`docs/contratti/`, per il punto 8), che l'avvocato rilegge con queste domande.

## 1. Condivisione della scheda fra i medici dell'AFT (D161, D352, `docs/aft.md`)

- **Fatto.** Il paragrafo 4 delle linee guida del Garante sul dossier sanitario (provv. 4/6/2015, n. 331) chiede il consenso informato del paziente perché i medici dell'aggregazione, che sono più titolari, condividano le sue informazioni. È la regola di prima del GDPR.
- **Scelta di oggi.** Il consenso resta: quello alla condivisione e quello per i dati precedenti.
- **Domande.** Dopo il GDPR serve ancora il consenso, o bastano informativa e diritto di opposizione? Serve un accordo di contitolarità (art. 26 GDPR) fra i medici dell'AFT?

## 2. Allegati nella scheda condivisa con l'AFT (D389, D394)

- **Scelta di oggi.** Gli allegati non entrano nella scheda condivisa, che porta i dati essenziali.
- **Domanda.** Con il consenso del punto 1, si possono condividere anche i documenti (referti, lettere)?

## 3. Documento finito nella cartella del paziente sbagliato (D376, D394)

- **Scelta di oggi.** Il documento non si cancella e non resta: si sposta nella cartella del paziente giusto. Nella cartella sbagliata resta solo la traccia, senza il file e senza i dati dell'altro paziente; il registro degli accessi tiene chi, quando e il motivo. Se il paziente giusto non è fra gli assistiti dello studio, il file si cancella, con la stessa traccia.
- **Come è fatto** (D397). Il documento si sposta con la sua storia; nella cartella sbagliata la traccia ha la voce, la data, chi e il motivo, senza il nome del file. Quando il paziente giusto non è dello studio, il file e la sua riga si cancellano; nello storico delle modifiche, che il database non lascia cambiare a nessuno, restano il nome del file e i dati della riga cancellata, non il file. Lo storico non si mostra nella cartella e non si esporta per quella riga.
- **Domanda.** La scelta rispetta insieme l'esattezza dei dati (art. 5, par. 1, lett. d GDPR), la riservatezza del paziente a cui il documento appartiene e la tracciabilità della cartella? Il nome del file che resta nello storico interno basta tenerlo così, o va tolto con una procedura sorvegliata?

## 4. File ICD-10-IM del Ministero (D311, `docs/icd10im.md`)

- **Fatto.** I file sono del Ministero della Salute e della Regione Friuli Venezia Giulia, con licenza CC BY-NC-ND 4.0 (niente uso commerciale, niente opere derivate). Il DM 23/10/2025 porta ICD-10-IM dal 1/1/2027.
- **Scelta di oggi.** I dati veri restano fuori dal programma e dalla dimostrazione; la richiesta di permesso è pronta (`docs/lettere.md`, lettera 5).
- **Domanda.** Importare i file senza modifiche e mostrarne codici e titoli al medico, per gli obblighi del DM, in un programma a pagamento, è un uso che la licenza esclude? Senza permesso, come si può fare?

## 5. Documenti del sito dell'AIFA (D391)

- **Fatto.** Le condizioni del sito (https://www.aifa.gov.it/copyright) vogliono il permesso scritto per l'uso dei documenti a fini di lucro e vietano il «deep linking», cioè «l'utilizzo non trasparente, su siti di soggetti terzi, di parti del Sito».
- **Scelta di oggi.** Il programma mostra solo collegamenti alla scheda tecnica e al foglio illustrativo, preceduti da «Sul sito dell'AIFA», che si aprono in una finestra nuova; non copia il testo. La richiesta di permesso per le sezioni è pronta (`docs/lettere.md`, lettera 4).
- **Domanda.** I collegamenti così fatti sono un uso trasparente, permesso dalle condizioni?

## 6. Scale e punteggi (D383, D390)

- **GDS.** La traduzione italiana a 15 domande è sul sito dell'autore con «Copyright "Memory Assessment Clinics, Inc." 1985», senza condizioni d'uso. Oggi è fra i moduli che compila il medico. Si può usare in un programma a pagamento? Se no, prima del primo studio vero si toglie o si sostituisce con una traduzione con licenza chiara.
- **MMSE.** È protetto da diritto d'autore: oggi non c'è (D383). Serve la licenza del titolare per mostrarlo come modulo?

## 7. Importazione dal programma di oggi (`docs/importazione.md`, requisiti)

- **Fatto.** La licenza del programma che la Dr.ssa Rocca usa oggi vieta il reverse engineering e ogni analisi per riprodurne i contenuti (art. 7). Nel repository non c'è nessun profilo per altri programmi: il profilo d'importazione lo costruisce la Dr.ssa Rocca, nello studio, sul suo file.
- **Domanda.** Leggere con il nostro programma i dati che il medico esporta o stampa dal programma di oggi (dati suoi e dei suoi pazienti, art. 20 GDPR) urta l'art. 7 di quella licenza?

## 8. Contratti e informative

- SCRIPT è responsabile del trattamento per gli studi (art. 28 GDPR): il contratto con lo studio, i sub-responsabili (chi ospita il servizio, l'invio di SMS e di posta), il luogo dei dati (D393).
- Le informative dello studio per i pazienti (D317) e i testi del sito di SCRIPT.

## 9. Confine con il dispositivo medico (`docs/dispositivo-medico.md`)

- **Fatto.** La lettura delle linee guida europee e delle sentenze della Corte di giustizia (D293, D294, D382–D385) è stata fatta senza un consulente esterno.
- **Domanda.** Conferma della lettura, e del rischio delle sanzioni del D.Lgs. 137/2022 se si sbaglia.
