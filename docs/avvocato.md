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

- **Fatto.** La licenza del programma che la dottoressa usa oggi vieta il reverse engineering e ogni analisi per riprodurne i contenuti (art. 7). Nel repository non c'è nessun profilo per altri programmi: il profilo d'importazione lo costruisce la dottoressa, nello studio, sul suo file.
- **Domanda.** Leggere con il nostro programma i dati che il medico esporta o stampa dal programma di oggi (dati suoi e dei suoi pazienti, art. 20 GDPR) urta l'art. 7 di quella licenza?

## 8. Contratti e informative (D393, D395, D404, D405, `docs/contratti/`)

- **Fatto.** Le bozze dei contratti con gli studi: condizioni del servizio con il modulo d'ordine, accordo sul trattamento dei dati sulle clausole tipo della Commissione (decisione di esecuzione (UE) 2021/915), livelli di servizio. Sub-responsabile: Aruba, con il servizio e i salvataggi in Italia; SMS e posta, quando serviranno, si aggiungono con il preavviso di 30 giorni.
- **Domande.**
  - Le bozze, nel loro insieme, vanno bene per un servizio di cartella clinica ai medici di medicina generale?
  - In medicina di gruppo basta che firmi ogni medico per i dati dei suoi assistiti, o lo studio è contitolare (art. 26 GDPR) per i dati in comune, per esempio la condivisione nell'AFT?
  - Il limite di responsabilità ai canoni di 12 mesi per colpa lieve (condizioni, 15.1) e l'elenco delle clausole da approvare per iscritto (condizioni, articolo 21) sono validi e completi?
  - Le condizioni di Aruba non hanno la clausola del terzo beneficiario che la clausola 7.7, lettera e), chiede nel contratto con il sub-responsabile, e limitano la responsabilità di Aruba ai crediti dello SLA e a 12 mesi di canone: come si copre la differenza verso gli studi (un accordo integrativo con Aruba, un'assicurazione di SCRIPT per la responsabilità civile e i rischi informatici)?
  - La conservazione della cartella nei tempi di legge dopo la fine del contratto resta al medico, che riceve l'esportazione (condizioni, 13.3): basta così?
- Le informative dello studio per i pazienti (D317) e i testi del sito di SCRIPT.

## 9. Confine con il dispositivo medico (`docs/dispositivo-medico.md`)

- **Fatto.** La lettura delle linee guida europee e delle sentenze della Corte di giustizia (D293, D294, D382–D385) è stata fatta senza un consulente esterno.
- **Domanda.** Conferma della lettura, e del rischio delle sanzioni del D.Lgs. 137/2022 se si sbaglia.

## 10. Collegamento con Ready! (D438)

- **Scelta di oggi.** Il progetto del collegamento è in una pagina privata; niente codice prima del via di Simone. Ogni scambio dirà quali dati passano, in che verso, quando, con quale sicurezza e con quale traccia nel registro.
- **Domande.**
  - SCRIPT è responsabile del trattamento per due servizi dello stesso studio titolare: le due nomine (art. 28 del GDPR) devono descrivere lo scambio fra i due?
  - L'informativa ai pazienti dell'app deve dire che le loro richieste passano alla cartella del medico?
  - La scelta dei destinatari di una comunicazione in base a dati sanitari (per esempio i pazienti con una certa esenzione): base giuridica e limiti.
  - Referti e altri allegati che passano dall'app alla cartella: per quanto si conservano in ciascuno dei due sistemi?
  - Il promemoria o il numero della ricetta consegnati nell'app: è un canale ammesso? L'art. 3-bis del DM 2/11/2011 elenca il portale del Sistema TS, il Fascicolo, la posta elettronica e l'SMS; l'Ordinanza 651/2020, nell'emergenza, ammetteva anche le applicazioni di messaggi a cui sono registrati il medico e il paziente.
