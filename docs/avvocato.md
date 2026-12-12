# Domande per l'avvocato

I requisiti chiedono la revisione di un avvocato prima del lancio. Le domande sono state raccolte alla fermata del 7/12/2026 (D394). Il 10/12/2026 le abbiamo chiuse noi, su richiesta di Simone (D449, D450). Per ognuna sono scritte la scelta più prudente, le fonti e il motivo. **Non è il parere di un avvocato.** Se SCRIPT chiederà un parere e il parere cambia una scelta, cambiano il programma, i contratti (`docs/contratti/`) e, dove serve, il sito di SCRIPT.

Le fonti sono lette sui testi ufficiali, con le impronte in `docs/provenienze.md`, «Domande per l'avvocato chiuse il 10/12/2026».

## 1. Condivisione della scheda fra i medici dell'AFT (D161, D352, `docs/aft.md`)

- **Scelta.** Il consenso del paziente resta, sia quello alla condivisione sia quello per i dati precedenti. In più, i medici dell'AFT che condividono le schede firmano fra loro un accordo di contitolarità (art. 26 GDPR); la bozza è in `docs/contratti/accordo-contitolarita.md`. Lo studio mette il contenuto essenziale dell'accordo nella sua informativa ai pazienti. Il programma non cambia: la scheda si condivide solo con il consenso registrato.
- **Fonti.**
  - Garante, linee guida sul dossier sanitario (provv. 4/6/2015, n. 331), par. 4: i medici dell'aggregazione sono più titolari, e per condividere le informazioni serve il consenso informato del paziente.
  - Garante, provv. 7/3/2019, n. 55: per la cura il consenso non serve più (art. 9, par. 2, lett. h GDPR); per il dossier resta, «attualmente».
  - GDPR, art. 26: se due o più titolari determinano insieme le finalità e i mezzi del trattamento sono contitolari, e fissano con un accordo interno le rispettive responsabilità, soprattutto per i diritti dei pazienti. Il contenuto essenziale dell'accordo va messo a disposizione del paziente, che può esercitare i suoi diritti verso ciascun titolare.
- **Motivo.** Per le AFT il Garante non ha mai tolto il consenso: tenerlo è la scelta sicura. I medici dell'AFT decidono insieme perché e come condividere, quindi sono contitolari. L'accordo serve con il consenso e senza.

## 2. Allegati nella scheda condivisa con l'AFT (D389, D394)

- **Scelta.** Come oggi: gli allegati non entrano nella scheda condivisa, che porta solo i dati essenziali. Il medico dell'AFT che ha bisogno di un documento lo chiede al medico del paziente.
- **Fonti.** GDPR, art. 5, par. 1, lett. c: i dati sono «limitati a quanto necessario rispetto alle finalità» (minimizzazione).
- **Motivo.** Referti e lettere portano molti più dati di quelli che servono per la continuità delle cure. Il consenso del punto 1 riguarda la scheda essenziale, non i documenti.

## 3. Documento finito nella cartella del paziente sbagliato (D376, D394, D397)

- **Scelta.** Come oggi:
  - il documento non si cancella e non resta: si sposta, con la sua storia, nella cartella del paziente giusto;
  - nella cartella sbagliata resta solo la traccia: la voce, la data, chi l'ha spostato e il motivo, senza il file, senza il nome del file e senza i dati dell'altro paziente;
  - se il paziente giusto non è fra gli assistiti dello studio, il file si cancella, con la stessa traccia.
- **Lo storico delle modifiche.** Il nome del file resta solo lì. Il database non lascia cambiare lo storico a nessuno, e il programma non lo mostra e non lo esporta per quella riga. Il personale di SCRIPT ci arriva solo per l'assistenza, e ogni accesso si registra (accordo sul trattamento, allegato III). Non si fa nessuna procedura per togliere il nome.
- **Fonti.** GDPR, art. 5, par. 1, lett. d (esattezza) e lett. f (integrità e riservatezza); art. 5, par. 2 (responsabilizzazione: il titolare deve poter dimostrare di rispettare i principi).
- **Motivo.** Così la cartella di ogni paziente è esatta, e il documento non si vede più dove non deve. Una procedura per cambiare lo storico, anche sorvegliata, aprirebbe una porta per alterare il registro che dimostra chi ha fatto che cosa. È un rischio più grande del nome di un file che nessuno vede dal programma.

## 4. File ICD-10-IM del Ministero (D311, `docs/icd10im.md`)

- **Scelta.** Senza il permesso scritto del Ministero della Salute e della Regione Friuli Venezia Giulia i file non entrano nel programma, in nessuna forma: né come sono, né modificati, né i soli codici. I dati veri restano fuori dal programma e dalla dimostrazione, come oggi. La richiesta di permesso (`docs/lettere.md`, lettera 5) parte appena c'è la partita IVA (D395).
- **Fonti.** Licenza Creative Commons Attribuzione-NonCommerciale-NonOpereDerivate 4.0, codice legale in italiano.
  - Art. 1: «NonCommerciale significa in una maniera tale che non sia prevalentemente intesa o diretta al perseguimento di un vantaggio commerciale o di un compenso monetario».
  - Art. 2: si può riprodurre e condividere il materiale «esclusivamente per scopi di tipo NonCommerciale»; si può produrre materiale elaborato, ma non condividerlo.
- **Motivo.** Il programma è a pagamento: anche i codici mostrati senza modifiche servono un servizio venduto. Con una lettura prudente l'uso non è «NonCommerciale», e solo il permesso scritto toglie il dubbio.

## 5. Documenti del sito dell'AIFA (D391)

- **Scelta.** Come oggi, solo collegamenti trasparenti alla scheda tecnica e al foglio illustrativo:
  - davanti al collegamento c'è «Sul sito dell'AIFA»;
  - il documento si apre in una finestra nuova, sul sito dell'AIFA;
  - il programma non copia il testo e non mostra parti del sito dentro le sue pagine.

  Senza permesso nessun testo dell'AIFA entra nel programma. La richiesta per le sezioni (`docs/lettere.md`, lettera 4) parte dopo la partita IVA.

- **Fonti.** Condizioni d'uso del sito dell'AIFA (https://www.aifa.gov.it/copyright). Vietano il «deep linking», cioè «l'utilizzo non trasparente, su siti di soggetti terzi, di parti del Sito». Per usare i documenti a fini di lucro chiedono il permesso scritto.
- **Motivo.** Il collegamento dice dove porta e apre il sito dell'AIFA, con il suo indirizzo e le sue condizioni: è trasparente. Il permesso serve per usare i documenti, e il programma non li usa: porta il medico sul sito.

## 6. Scale e punteggi (D383, D390)

- **GDS: fatto** (D450). Non si usa più la traduzione italiana che porta «Copyright "Memory Assessment Clinics, Inc." 1985». Le 15 domande sono ora una nostra traduzione della forma breve inglese, che l'autore dichiara di pubblico dominio. Punti e chiavi non cambiano.
- **MMSE.** Senza la licenza del titolare dei diritti non entra come modulo, come oggi (D383). Il medico può scrivere nel diario il punteggio che ha ottenuto somministrando il test: un numero non riproduce il test.
- **Fonti.** Pagina della GDS del suo autore all'Università di Stanford: «The original scale is in the public domain due to it being partly the result of Federal support». Le righe della GDS in `docs/provenienze.md`.
- **Motivo.**
  - La nostra traduzione di un testo di pubblico dominio non ha bisogno del permesso di nessuno.
  - Il MMSE è un'opera protetta: il modulo la riprodurrebbe, il punteggio no.
- **Scale di altri autori negli atti delle Regioni** (D467). L'indice di Barthel, la IADL di Lawton, lo SPMSQ, il D.M.I., la CIRS e la NPI della Cartella Geriatrica del Piemonte non entrano come moduli senza il permesso del titolare dei diritti; entra la sintesi della valutazione sanitaria, testo della Regione. Katz e Lawton dell'Umbria (D390) sono nella stessa condizione: escono dal catalogo del programma (D468).
  - Fonti: legge 633/1941, art. 5; le condizioni dei titolari: Mapi Research Trust per l'indice di Barthel («Permission is required to modify the Barthel Index or to use it for commercial purposes») e per la CIRS (© 1968 American Geriatrics Society, gestita da Wiley), npiTEST per la NPI («permission for commercial use required»), The Gerontological Society of America per la IADL di Lawton.
  - Motivo: l'art. 5 toglie la protezione al testo dell'atto ufficiale, ma un'opera di altri riprodotta nell'atto può restare dei suoi autori. Senza un parere, la scelta prudente è quella dell'MMSE.
- **Scale dello studio** (D468). Lo studio che ha il diritto di usare una di queste scale la aggiunge lui, incollando il testo, con la sua dichiarazione: SCRIPT non la distribuisce.
  - Fonti: le condizioni dei titolari per l'uso clinico, per esempio il Mapi Research Trust per il Barthel («Students, physicians, clinical practice, not-funded academic users: You may access the questionnaire … directly»).
  - Motivo: chi riproduce è lo studio, per la sua attività clinica e nei suoi dati, come con i profili d'importazione (punto 7).

## 7. Importazione dal programma di oggi (`docs/importazione.md`, requisiti)

- **Scelta.**
  - Il programma legge solo i file che il medico esporta o stampa con le funzioni del programma di oggi.
  - Li legge con i lettori generali che usa per ogni file: CSV, HTML, testo, Word, ODT, PDF e ZIP (D379, D386).
  - Nessuna analisi del programma di oggi: non si guarda il suo codice e non si leggono il suo archivio interno o i suoi formati riservati.
  - Nel repository nessun profilo per altri programmi, come oggi: il profilo d'importazione lo costruisce il medico, nello studio, sul suo file.
- **Fonti.**
  - Licenza del programma di oggi, art. 7: vieta il reverse engineering e ogni analisi per riprodurne i contenuti.
  - GDPR, art. 28, par. 3, lett. g: chi tratta i dati per conto del titolare, finito il servizio, li cancella o li restituisce, come sceglie il titolare.
- **Motivo.** L'art. 7 riguarda il programma, non i dati del medico e dei suoi pazienti. Leggere un file che il medico ottiene con le funzioni di quel programma, con lettori che non ne sanno nulla, non è analizzarlo. La base giusta non è l'art. 20 del GDPR, che è un diritto del paziente: i dati sono del medico, che ne è titolare (regola 4 del progetto). Se il programma di oggi li tiene per conto del medico, chi lo fornisce li deve restituire (art. 28, par. 3, lett. g).

## 8. Contratti e informative (D393, D395, D404, D405, `docs/contratti/`)

- **Le bozze nel loro insieme.** Restano come sono, con le aggiunte di questo punto. Le clausole tipo della Commissione non si cambiano (clausola 2).
- **Medicina di gruppo.** Come oggi, firma ogni medico, per i dati dei suoi assistiti. I medici firmano anche l'accordo di contitolarità (`docs/contratti/accordo-contitolarita.md`), per i dati che trattano insieme: la condivisione nell'AFT e le parti dello studio che usano in comune, come l'agenda, le richieste dei pazienti e la segreteria.
- **Limite di responsabilità.** Il limite della 15.1 resta. Il codice civile annulla solo i patti che escludono o limitano la responsabilità per dolo o colpa grave (art. 1229), e la 15.1 li lascia fuori.
- **Clausole da approvare per iscritto.** L'articolo 21 si allarga alle altre clausole che possono rientrare nell'art. 1341, secondo comma:
  - 8.2: gli interventi urgenti per la sicurezza che fermano il Servizio;
  - 8.3: una funzione tolta con il preavviso;
  - 10.2: il cambio del canone;
  - 13.1 e 13.2: il termine per l'esportazione e poi la cancellazione.
- **Aruba.** Prima del primo studio vero, SCRIPT chiede per iscritto ad Aruba la clausola del terzo beneficiario della clausola 7.7, lettera e. Se Aruba non la concede, i dati veri non vanno su Aruba: si sceglie un altro fornitore in Italia che la concede. Sempre prima del primo studio, SCRIPT si assicura per la responsabilità civile e per i rischi informatici. La procedura per la messa in produzione lo chiede (`docs/procedure/messa-in-produzione.md`, «Che cosa serve prima»).
- **Conservazione dopo la fine del contratto.** Basta così: la conservazione resta al medico, che riceve l'esportazione completa (13.1, 13.3). È la scelta fra restituzione e cancellazione che l'art. 28, par. 3, lett. g lascia al titolare.
- **Informative e sito.** L'informativa ai pazienti la scrive lo studio: il programma non propone testi (D317). Ci deve essere il contenuto essenziale della contitolarità (punto 1) e, con Ready!, il passaggio delle richieste alla cartella (punto 10). I testi del sito di SCRIPT seguono le scelte di questo documento.
- **Fonti.**
  - Codice civile, artt. 1229, 1341 e 1342.
  - Decisione di esecuzione (UE) 2021/915, clausola 2 e clausola 7.7, lettere d ed e.
  - Condizioni di Aruba, versione 1.4 del 14/10/2026.
  - GDPR, artt. 26 e 28.
- **Motivo.**
  - L'art. 1341, secondo comma, dice che le clausole che elenca non hanno effetto se non sono approvate specificamente per iscritto. Una approvazione in più non nuoce; una che manca toglie effetto alla clausola.
  - Nelle clausole tipo che abbiamo scelto, la 7.7, lettera e, è obbligatoria: senza, SCRIPT non rispetta l'accordo con gli studi.
  - Per la lettera d, SCRIPT resta pienamente responsabile verso lo studio per quello che fa Aruba. Il limite delle condizioni di Aruba non vale verso gli studi, e la differenza la copre l'assicurazione.

## 9. Confine con il dispositivo medico (`docs/dispositivo-medico.md`)

- **Scelta.** Si tiene il confine di oggi (D293, D294, D382–D385):
  - niente suggerimenti sul singolo paziente;
  - niente calcoli automatici che aiutano a decidere;
  - nessuna classe I dichiarata da noi.

  Ogni funzione nuova si confronta con `docs/dispositivo-medico.md` prima di farla. Quando la revisione del regolamento (COM(2025) 1023) sarà approvata, si fa una fermata (D384).

- **Fonti.** Quelle di `docs/dispositivo-medico.md`: MDCG 2019-11 rev. 1, manuale sui casi di confine, sentenze C-329/16 e C-427/24 della Corte di giustizia, D.Lgs. 137/2022, art. 27.
- **Motivo.** La lettura di oggi è già quella prudente: resta fuori ciò che potrebbe essere un dispositivo, anche di classe I. Il rischio delle sanzioni dell'art. 27 nasce solo se una funzione nuova esce dal confine: per questo ogni funzione nuova si confronta prima.

## 10. Collegamento con Ready! (D438, D449)

- **Nomine.** Nella versione completa Ready! e la cartella sono un solo programma dello studio (D449). Basta quindi un solo accordo sul trattamento, che descrive lo scambio nell'allegato II (`docs/contratti/accordo-trattamento-dati.md`). Ready! venduto da solo ha il suo accordo, fuori da questo repository.
- **Informativa dell'app.** Dice che le richieste e i documenti mandati dall'app passano alla cartella del medico, per la cura.
- **Destinatari scelti con dati sanitari** (per esempio i pazienti con una certa esenzione):
  - solo il medico costruisce l'elenco, e solo per la cura e la prevenzione;
  - il messaggio è neutro e non dice il criterio;
  - l'invio va nel registro;
  - niente elenchi con dati sanitari per altri fini.
- **Allegati.** Ready! li cancella quando la richiesta è presa in carico nella cartella e chiusa. Nella cartella restano con i tempi della cartella.
- **Promemoria, numeri della ricetta e documenti clinici nell'app.** No: nell'app la risposta è solo testo. Il promemoria e i documenti passano dai canali di sempre (art. 3-bis del DM 2/11/2011).
- **Fonti.**
  - GDPR, art. 5, par. 1, lett. a, b, c ed e; art. 9, par. 2, lett. h, e par. 3; art. 13, par. 1, lett. c; art. 28, par. 3.
  - Garante, provv. 7/3/2019, n. 55.
  - DM 2/11/2011, art. 3-bis (letto il 10/12/2026, `docs/ricetta.md`).
- **Motivo.**
  - Lo stesso titolare e lo stesso responsabile, per lo stesso servizio: basta un accordo che descriva tutto il trattamento (art. 28, par. 3).
  - L'informativa dice le finalità del trattamento (art. 13, par. 1, lett. c).
  - Scegliere i pazienti con dati sanitari è lecito senza consenso solo per la cura (art. 9, par. 2, lett. h; provv. n. 55/2019). Il messaggio neutro protegge chi divide il telefono o la posta con altri.
  - Gli allegati tenuti per sempre in due posti sarebbero una conservazione più lunga del necessario (art. 5, par. 1, lett. e).
  - L'app non è fra i canali dell'art. 3-bis. L'ordinanza n. 651/2020, che ammetteva le applicazioni di messaggi, era per l'emergenza.

## 11. Tabelle di crescita dell'OMS con la GPL-3 (D486, 12/12/2026, `docs/pediatri.md`)

- **Scelta.** Nel programma per i pediatri le tabelle di crescita dell'OMS entrano solo dalle copie dei pacchetti in R dell'OMS `anthro` e `anthroplus`, che l'OMS distribuisce con la GPL-3. Diventano un file di dati a sé, sotto la GPL-3, con gli avvisi, la provenienza, che cosa è cambiato, il testo della licenza e lo script della conversione. Il programma le legge come dato e non le incorpora nel suo codice. Le tabelle del sito dell'OMS non si usano.
- **Fonti** (impronte in `docs/pediatri.md`, «Fonti lette»).
  - Politica dell'OMS sui permessi (letta il 12/12/2026): «Permission is required for commercial uses and licensing of WHO materials», anche per la «licensing of materials or other technical information in electronic database products and services».
  - `DESCRIPTION` dei due pacchetti: «World Health Organization [cph]», licenza «GPL-3» e «GPL (>= 3)».
  - GPL-3: § 4 («You may charge any price or no price for each copy that you convey»); § 5, lett. a, b e c, e l'ultimo capoverso, sull'aggregato; definizione di «convey».
- **Motivo.**
  - Il titolare dei diritti ha dato le tabelle con una licenza che permette l'uso commerciale: non serve un altro permesso.
  - Un file di dati letto dal programma e tenuto a sé è un aggregato: la licenza non si estende al resto del programma. Nella dimostrazione nel browser il file è servito a parte, non dentro il codice JavaScript.
  - La GPL-3 non chiede niente per l'uso attraverso la rete; il file che arriva nel browser porta con sé l'avviso e la licenza.
