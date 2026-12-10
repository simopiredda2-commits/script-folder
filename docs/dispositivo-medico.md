# Confine con il dispositivo medico

**Stato: deciso il 26/11/2026, senza consulente esterno** (D293, D294). Il programma resta fuori dal dispositivo medico, con le scelte prudenti scritte qui sotto. La classe I fatta da noi non è fattibile per le funzioni che aiutano a decidere. Il 6/12/2026 Simone ha chiesto di studiare come farlo, come l'altro programma: lo studio è in «Si può fare in classe I?» (D383). Decisione: si integra tutto quello che sta fuori dal dispositivo; i calcoli automatici restano fuori. Le sentenze della Corte di giustizia confermano la linea; oggi il programma non è un dispositivo medico, e fin dove ci si spinge è in «Le sentenze e fin dove ci si spinge» (D384).

- Domanda di Simone del 26/11/2026, dopo la proposta di un governo clinico come MilleGPG: «Valuta fin dove possiamo spingerci senza che debba essere classificato in classe II. Finché possiamo fare noi tutto il lavoro ok. Valuta cosa offre quel tool e capiamo se è classificato come dispositivo medico» (D293).
- Poi: «valutiamo se possiamo arrivare in classe I […] facendo noi tutto il lavoro senza dover avvalerci di consulenti esterni e senza dover pagare somme inutili […] non voglio che questo resti da chiarire». Con il pulsante: «Valutiamo se fattibile in classe I, facendo noi tutto il lavoro come con Ponderis. Se non fattibile ok "Fuori dal DM, scelte prudenti"» (D294).

La regola 3 resta: il programma non diventa un dispositivo medico.

## Le fonti lette

Le due linee guida sono state lette il 26/11/2026, scaricate dal sito della Commissione europea; non entrano nel repository (D92), le impronte sono in `docs/provenienze.md`. Non sono vincolanti: le scrive il gruppo di coordinamento dei dispositivi medici (MDCG) e solo la Corte di giustizia dà l'interpretazione vincolante.

- **MDCG 2019-11 rev. 1**, giugno 2025: qualificazione e classificazione del software nei regolamenti (UE) 2017/745 e 2017/746.
- **Manuale sui casi di confine e sulla classificazione**, versione 5, aprile 2026.
- **EUDAMED**, la banca dati europea dei dispositivi medici: ricerca per nome commerciale, il 26/11/2026.
- **Regolamento (UE) 2017/745** su EUR-Lex, letto il 6/12/2026 con un servizio di lettura delle pagine, perché il sito risponde ai programmi con una verifica: il testo consolidato in italiano del 10/1/2025 per l'allegato VIII (regola 11) e l'articolo 52; l'ultimo testo consolidato, del 9/11/2026, con le modifiche fino al regolamento delegato (UE) 2026/1451, che si legge solo in inglese: l'allegato VIII non ha modifiche. Le citazioni del regolamento sono il testo ufficiale italiano; le traduzioni delle linee guida sono nostre.
- **Pagine pubbliche del fabbricante dell'altro programma** (la pagina del modulo dei calcoli e la presentazione dell'azienda), lette il 6/12/2026 con un servizio di lettura delle pagine; degli altri documenti, solo gli estratti di un servizio di ricerca: i manuali pubblici dei moduli delle interazioni di un altro fornitore di cartelle, le domande e risposte della Commissione europea e due commenti sul regolamento (UE) 2023/607.
- **Sentenze**, lette il 6/12/2026 in italiano su EUR-Lex con un servizio di lettura delle pagine: Corte di giustizia, 7/12/2017, Snitem e Philips France, C-329/16, e 2/7/2026, Diagramm Halbach, C-427/24. Della sentenza del TAR Lazio, Roma, 14/8/2026, n. 14263, solo l'estratto pubblicato da una rivista di giurisprudenza degli appalti.
- **Proposta di revisione dei regolamenti**, COM(2025) 1023 del 16/12/2025, letta il 6/12/2026 in italiano su EUR-Lex con un servizio di lettura delle pagine; lo stato del negoziato da due riviste del settore dell'ottobre 2026, non dai siti del Parlamento e del Consiglio.

## Che cosa dicono

### Quando un software è un dispositivo medico

La linea guida dà cinque passi; contano il terzo e il quarto.

- **Passo 3, che cosa fa sui dati.** Conservare, archiviare, comunicare, comprimere senza perdite e la «ricerca semplice» non bastano per farne un dispositivo medico. La ricerca semplice è il recupero dei record che corrispondono a criteri, come nelle biblioteche. Elaborare, analizzare, interpretare, calcolare, creare o modificare informazioni con uno scopo medico può bastare. Una ricerca non è più «semplice» se contribuisce a uno scopo medico.
- **Passo 4, per chi.** Lo scopo medico deve essere per il singolo paziente. Non lo è il software che soltanto «aggrega dati di popolazione», dà percorsi diagnostici o terapeutici generici, letteratura scientifica, atlanti e modelli, o serve solo a studi epidemiologici o registri.

### La cartella clinica e i suoi moduli

- **La cartella elettronica** che sostituisce quella di carta, per conservare e trasmettere i dati del paziente, non è un dispositivo medico.
- **Moduli non medici**, nell'elenco della linea guida:
  - dati amministrativi del paziente;
  - storia clinica;
  - fatturazione e contabilità;
  - collegamento ai sistemi di rimborso;
  - collegamento ai sistemi di prescrizione e dispensazione dei farmaci.
- **Moduli che sono dispositivi medici**, negli esempi della linea guida:
  - quelli che analizzano i dati del singolo paziente per suggerire aggiustamenti della dose o segnalare possibili interazioni;
  - quelli che danno raccomandazioni terapeutiche o avvisi di interazioni avverse, o che segnalano situazioni ad alto rischio perché si intervenga.
- **Chi fa il programma** deve dire con chiarezza quali moduli sono dispositivi medici e quali no.

### I risultati di laboratorio e le soglie

- **La rappresentazione dei risultati** (punto f.1, sistemi informativi di laboratorio, nota): «il software destinato a modificare la rappresentazione dei risultati disponibili di dispositivi medico-diagnostici in vitro non è considerato un dispositivo medico-diagnostico in vitro, per esempio operazioni aritmetiche di base (per esempio la media, la conversione delle unità) e/o il grafico dei risultati in funzione del tempo, e/o un confronto del risultato con i limiti di accettazione fissati dall'utilizzatore. I risultati sono disponibili, leggibili e comprensibili senza l'intervento del software.» Nella lettura del 26/11/2026 questa nota mancava (D369).
- **Un modulo che valuta la criticità** degli esami richiesti e cambia da solo la priorità con i dati del paziente è invece un software dispositivo medico (stesso punto).
- **La telemedicina** (punto d.1) che soltanto trasmette e mostra le informazioni per il monitoraggio, senza interpretarle, non è un dispositivo medico; «moduli aggiuntivi come gli avvisi su soglia possono essere un dispositivo medico se hanno uno scopo medico».

### La classe

La regola 11 (allegato VIII, punto 6.3), nel testo ufficiale italiano: «Il software destinato a fornire informazioni utilizzate per prendere decisioni a fini diagnostici o terapeutici rientra nella classe IIa, a meno che tali decisioni abbiano effetti tali da poter causare: il decesso o un deterioramento irreversibile delle condizioni di salute di una persona, nel qual caso rientra nella classe III, o un grave deterioramento delle condizioni di salute di una persona o un intervento chirurgico, nel qual caso rientra nella classe IIb. Il software destinato a monitorare i processi fisiologici rientra nella classe IIa, a meno che sia destinato a monitorare i parametri fisiologici vitali, ove la natura delle variazioni di detti parametri sia tale da poter creare un pericolo immediato per il paziente, nel qual caso rientra nella classe IIb. Tutti gli altri software rientrano nella classe I.» Per la classe IIa l'articolo 52 vuole la valutazione della conformità dei capi I e III dell'allegato IX, con un organismo notificato.

- La linea guida dice che la prima parte della regola descrive «in termini molto generali» il modo di agire di ogni software medico e quindi «si applica in generale a tutto il software dispositivo medico», tranne quello senza scopo medico.
- La tabella della linea guida per la regola 11 (allegato III) ha nove caselle: dalla situazione critica a quella non grave, e dall'informazione che «cura o diagnostica» a quella che soltanto «informa la gestione clinica». Anche l'ultima casella, un'informazione che soltanto informa in una situazione non grave, è di classe IIa: «IMDRF risk category II and IMDRF risk category I products are classified as MDR class IIa as per Rule 11». La classe I non c'è: «This table does not take into account MDSW which is Class I».
- La classe I resta al software medico che non serve a decidere diagnosi o terapia e non monitora (sottoregola 11c, «all other MDSW»). Gli esempi sono pochi e lontani da noi: un'app per la fertilità con un algoritmo statistico validato, un'app che aiuta a parlare chi ha un disturbo della comunicazione.
- Il manuale sui casi di confine tratta i **calcolatori medici**: per esempio il punteggio CHA₂DS₂-VASc per il rischio di ictus nella fibrillazione atriale e la clearance della creatinina con Cockcroft-Gault. Sono dispositivi medici, «almeno di classe IIa». Un calcolo del rischio fatto su comportamenti e non su dati fisiologici, come strumento epidemiologico, invece no.

## Che cosa vuol dire per il programma

**Per l'aiuto alla decisione non c'è una classe I.** Un modulo che dà, sul singolo paziente, informazioni usate per decidere diagnosi o terapia è almeno di classe IIa. La classe IIa vuole un organismo notificato, che noi da soli non possiamo sostituire. Quindi il confine utile non è fra la classe I e la classe II: è fra «dispositivo medico» e «non dispositivo medico». Fin lì possiamo fare tutto da noi.

### La classe I fatta da noi (D294)

La classe I si dichiara da soli, senza organismo notificato: per questo Simone ha chiesto se si può arrivare lì facendo noi tutto il lavoro, come per Ponderis. **Per questo programma non è fattibile.**

- Le funzioni che lo farebbero diventare dispositivo medico sono interazioni, dosi, carte del rischio, appropriatezza e promemoria sul singolo paziente. Tutte danno informazioni usate per decidere diagnosi o terapia: sono almeno di classe IIa (sottoregola 11a e tabella dell'allegato III).
- Nessuna funzione utile alla cartella del medico di famiglia è del tipo della classe I.
- Diventare dispositivo medico di classe I non darebbe quindi nessuna funzione in più. Porterebbe invece gli obblighi di un fabbricante di dispositivi medici, che valgono anche in classe I.
- Per Ponderis decide il suo scopo dichiarato: non è in questo repository.

### Fuori dal dispositivo medico: si fa da noi

| Funzione                                                                                                                                 | Perché                                                                                              | Nel programma                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Cartella, ricette, certificati, invii, dati amministrativi, fatturazione delle prestazioni aggiuntive                                    | Moduli non medici dell'elenco della linea guida                                                     | C'è                                                                                                                                  |
| Controlli formali della prescrizione: rimborsabilità, note AIFA, confezioni, esenzioni, piani terapeutici                                | Collegamento ai sistemi di prescrizione e di rimborso                                               | C'è (`docs/regole.md`)                                                                                                               |
| Ricerca con i criteri scritti dal medico                                                                                                 | Ricerca semplice                                                                                    | Da fare                                                                                                                              |
| Indicatori di governo clinico come numeri e percentuali sui pazienti del medico; confronto nell'AFT con soli numeri aggregati; registri  | Dati di popolazione aggregati, registri (passo 4)                                                   | Da fare, con l'AIR (D287, D293)                                                                                                      |
| Ricerca nelle linee guida e nelle schede tecniche senza i dati del paziente                                                              | Letteratura scientifica (passo 4)                                                                   | Da fare (D290)                                                                                                                       |
| Valori dei referti con l'intervallo stampato dal laboratorio; il valore fuori dall'intervallo del referto colorato, con simbolo e parola | Rappresentazione dei risultati: confronto con i limiti fissati dall'utilizzatore (punto f.1)        | C'è: il valore fuori da minimo e massimo del referto in grassetto, con il simbolo e «Sopra» o «Sotto» nel colore degli avvisi (D369) |
| Una scheda per esame: valore, intervallo e segno stampati dal laboratorio, grafico dei valori del paziente nel tempo                     | Rappresentazione dei risultati: grafico nel tempo (punto f.1)                                       | Da fare (D368)                                                                                                                       |
| Il limite di una linea guida scelto dal medico per il singolo paziente, con il valore colorato rispetto a quel limite                    | Confronto con i limiti fissati dall'utilizzatore (punto f.1): il limite non lo sceglie il programma | Proposta per la fermata della bozza (D369)                                                                                           |

### Le scelte prudenti (D294)

La zona di confine si chiude qui, con la lettura più prudente delle linee guida, senza consulente esterno.

| Funzione                                                                                                                                                                                              | Scelta                                                                                                                                                                                                 | Perché                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Elenchi di pazienti da richiamare: quelli dietro un indicatore (per esempio, i diabetici senza emoglobina glicata registrata nell'anno), per un controllo, una cura, una vaccinazione o uno screening | Non si costruiscono                                                                                                                                                                                    | Servono ad agire sul singolo paziente, e una ricerca che contribuisce a uno scopo medico non è più «semplice»                                                                                                                                                                                                                           |
| Elenchi di atti già fatti, per rendicontare: vaccinati, inviati allo screening, prestazioni eseguite                                                                                                  | Si fanno                                                                                                                                                                                               | Sono registri (passo 4)                                                                                                                                                                                                                                                                                                                 |
| Ricerca con i criteri scritti dal medico                                                                                                                                                              | Si fa, senza criteri clinici già pronti forniti dal programma                                                                                                                                          | È la ricerca semplice: i criteri sono del medico                                                                                                                                                                                                                                                                                        |
| R11, contatore delle confezioni                                                                                                                                                                       | Resta com'è                                                                                                                                                                                            | Conta date e quantità delle ricette, come i controlli di rimborsabilità, e non usa dati clinici (diagnosi, valori, dosi rispetto alla scheda tecnica): è il collegamento alla prescrizione, un modulo non medico. Il testo della sua fonte («da validare … con il consulente regolatorio») cambia con la prossima versione delle regole |
| RAO: la classe di priorità per la condizione scelta dal medico                                                                                                                                        | Resta com'è (D285)                                                                                                                                                                                     | La condizione la sceglie il medico dall'elenco dell'atto regionale; il programma riporta la classe che l'atto lega a quella condizione, un dato della ricetta come il tipo di accesso (R14)                                                                                                                                             |
| Strumenti con l'intelligenza artificiale di D290: valori dei referti da validare, codici ICD-9 dal testo del medico, ricerca nelle linee guida                                                        | Restano come deciso, con la conferma del medico                                                                                                                                                        | Convertono e codificano senza interpretare; la ricerca nelle linee guida non usa i dati del paziente (passo 4)                                                                                                                                                                                                                          |
| Valori fuori dall'intervallo del referto evidenziati                                                                                                                                                  | Si fanno (D369; prima esclusi da D71)                                                                                                                                                                  | Confrontare il risultato con i limiti fissati dall'utilizzatore cambia solo la rappresentazione (punto f.1): i limiti sono quelli stampati dal laboratorio e confermati dal medico                                                                                                                                                      |
| Intervalli delle linee guida accanto agli esami e alla pressione                                                                                                                                      | Si fanno come scheda uguale per ogni paziente, senza il valore del paziente sulla banda (D367); il limite per il paziente può sceglierlo il medico (proposta di D369); la pressione resta senza colore | Riferimento di letteratura (passo 4) mostrato accanto al dato, come la posologia della scheda tecnica (R12). Il limite scelto dal medico è un limite fissato dall'utilizzatore (punto f.1). La pressione non è un risultato di laboratorio, e per il monitoraggio gli avvisi su soglia possono essere dispositivo (punto d.1)           |

### Dentro il dispositivo medico: almeno classe IIa, quindi fuori (regola 3)

- Avvisi su interazioni, dosi e allergie quando si prescrive (R12, già fuori dai requisiti).
- Punteggi e calcolatori clinici, come CHA₂DS₂-VASc e Cockcroft-Gault. Anche il BMI resta scritto a mano (D127). Il modulo della scala, con il totale scritto dal medico, invece no (D383).
- Raccomandazioni terapeutiche, terapie messe in ordine di preferenza, giudizi di appropriatezza dei farmaci sul singolo paziente.
- Promemoria nella cartella, proposti dal programma, che segnalano un paziente da controllare o da trattare. Quelli che scrive il medico invece no (D383).
- Rischio clinico del singolo paziente.
- Obiettivi o limiti che il programma sceglie da solo per il singolo paziente dai suoi dati (per esempio l'obiettivo dell'LDL dalla classe di rischio), con il valore confrontato con quelli (D369).

Per l'Unione europea c'è anche il regolamento sullo spazio europeo dei dati sanitari (EHDS), che la linea guida richiama per le cartelle elettroniche. È un regime diverso dal dispositivo medico, da guardare a parte.

### Il referto, l'intervallo del laboratorio e i limiti delle linee guida (D369)

Domande di Simone del 6/12/2026: se la scheda per esame deve essere di classe I e ce ne possiamo occupare noi, va bene; il valore lo dà il referto e l'intervallo lo dà la linea guida, non il programma; un altro programma per medici di famiglia colora il valore fuori intervallo.

- **Chi ha prodotto i dati non decide la qualificazione**: decide che cosa ne fa il programma (passo 3).
- **Il referto trascritto** (valore, unità, data, intervallo e segno del laboratorio) e il grafico nel tempo sono conservazione e rappresentazione: fuori dal dispositivo.
- **Il valore fuori dall'intervallo del referto si colora**: è il confronto con i limiti fissati dall'utilizzatore della nota del punto f.1. I limiti sono quelli stampati dal laboratorio e confermati dal medico. Se il referto dà fasce con parole (negativo, dubbio, positivo), si trascrive la parola del laboratorio, senza calcolo.
- **La scheda della linea guida**, uguale per ogni paziente, è letteratura (passo 4): fuori dal dispositivo.
- **Il limite di una linea guida per il paziente** può sceglierlo il medico: il programma colora rispetto a quello e scrive chi l'ha scelto e la fonte (proposta per la fermata della bozza). Se lo scegliesse il programma dai dati del paziente, darebbe informazioni per decidere: regola 11, almeno classe IIa.
- **La classe I** la regola 11 la lascia a «tutti gli altri software», che non danno informazioni per decidere: per un confronto scelto dal programma non c'è. La strada resta quella di D294: fuori dal dispositivo, con queste scelte.
- **Valori di riferimento e livelli decisionali.** Gli intervalli di riferimento descrivono i valori di una popolazione di riferimento e dipendono dal laboratorio, dal metodo, dall'analizzatore e dalla popolazione; i livelli decisionali sono la concentrazione sopra o sotto la quale si prende una decisione medica (Giavarina, Dorizzi, Guerra, 2001). Un intervallo comune si adotta solo con un metodo standardizzato e una popolazione simile (Ceriotti, 2015); gli intervalli dell'emocromo di Buoro e altri (2015) valgono per un analizzatore. Per questo il confronto si fa con l'intervallo del referto, e le schede delle linee guida danno livelli decisionali solo dove una fonte ufficiale li dà.

## MilleGPG

### Che cosa offre

Le fonti pubbliche trovate sono del 2010–2013: articoli della rivista della SIMG e un articolo su Primary Health Care Research & Development (2013, [doi:10.1017/S1463423613000042](https://doi.org/10.1017/S1463423613000042)). La documentazione di oggi non l'abbiamo trovata.

- È un modulo aggiuntivo della cartella Millewin, fatto da Genomedics e Millennium su indicazione della SIMG, nato con la banca dati Health Search.
- Estrae i dati della cartella e ne ricava indicatori di processo e di esito intermedio. Nel 2010 erano 81; uno studio successivo ne conta 216, in tre aree: audit clinico, appropriatezza farmacologica, rischio clinico.
- Un cruscotto mostra gli indicatori e li confronta con Health Search e con la mediana del gruppo; il coordinatore vede i valori dei medici del suo gruppo. Serve anche agli audit di gruppo.
- L'articolo del 2013 parla anche di promemoria e avvisi nella cartella, per riconoscere i problemi clinici e agire.

### È un dispositivo medico?

- In EUDAMED, il 26/11/2026, non c'è un dispositivo con il nome commerciale «MilleGPG» o «Mille GPG». Con «GPG» ce ne sono 32; i dieci letti sono impianti dentali di un altro fabbricante.
- C'è invece **«MILLEWIN» di Millennium S.p.A., di classe I**.
- Il resto della scheda di Millewin (lo scopo dichiarato, la regola applicata, se è un dispositivo della direttiva di prima) non l'abbiamo letto: il controllo dei permessi di questa sessione ha fermato le altre interrogazioni a EUDAMED.
- Non sappiamo quindi se MilleGPG sia compreso nella registrazione di Millewin o se non sia registrato. La sola assenza dalla banca dati non prova che non sia un dispositivo medico.

### Letto con la linea guida

- Il cruscotto e il confronto aggregato sono dati di popolazione: fuori dal dispositivo medico.
- Appropriatezza farmacologica, rischio clinico e promemoria sul singolo paziente corrispondono agli esempi di moduli medici della linea guida: sarebbero almeno di classe IIa.
- Gli indicatori di MilleGPG e di Health Search non si usano (regola 2): le definizioni vengono da atti pubblici (AIR, ASL, percorsi diagnostico-terapeutici regionali) o le scrive il medico.

### La schermata di GPG

Simone ha mandato la pagina iniziale di GPG, versione «7.0.0 CE» (26/11/2026). È letta solo nella conversazione e non entra nel repository: suggerisce funzioni, non impaginazione, testi o nomi (regola 2, D89).

- **Funzioni che restano fuori dal dispositivo medico**: i conteggi per area (malattie croniche, vaccinazioni, screening) con il dettaglio e la fonte; il confronto con i colleghi dell'AFT con soli numeri aggregati; un indice di completezza dei dati della cartella; gli obiettivi dell'AFT e degli accordi aziendali; la data dell'ultimo calcolo.
- **Funzioni dentro**: le carte del rischio (calcolatori), l'appropriatezza sul singolo paziente, il rischio clinico, le estrazioni di pazienti con l'intelligenza artificiale.
- «CE» accanto alla versione può essere la marcatura di dispositivo medico, coerente con le carte del rischio; può anche voler dire altro. Non è verificato.

## Si può fare in classe I? Studio del 6/12/2026 (D383)

Domande di Simone del 6/12/2026, dopo D382: «ho detto e hai detto che arriviamo al dispositivo medico classe I, quindi tutto ciò che hai tenuto da parte che desse a Folder i connotati del dispositivo medico classe I, direi che possiamo attuarlo». Con il pulsante: «finchè siamo in classe I direi di integrare il tutto a Folder». Poi: «studia il modo per poterlo fare. Se Evolus si è autodichiarato in classe I ci saranno dei validi motivi. Studia come debbano essere inseriti/interpretati i dati affinchè non debba rientrare in classe IIa». Il 26/11/2026 la valutazione aveva concluso che la classe I non è fattibile per le funzioni che aiutano a decidere (D294, più sopra).

### Che cosa dice l'altro fabbricante

- **La pagina pubblica del modulo dei calcoli**: «Versione 1.0 – Certificata MDR Classe I», con l'identificativo UDI. La dichiarazione di conformità, il manuale e l'etichettatura si aprono solo nel browser: non sono letti.
- **Le pagine dell'azienda**: il modulo è «deputato ai calcoli clinici e ai dosaggi farmacologici» ed è certificato «per garantire la massima tutela legale e clinica»; «Massima tutela legale per il medico».
- **Il manuale d'uso** (revisione 1.0 del 3/2/2026, D382): nove calcoli, ognuno con un messaggio sul risultato; lo scopo dichiarato è dare risultati utili alla valutazione e alla diagnosi, perché il medico proponga le terapie.
- Il motivo che il fabbricante scrive è la tutela legale del medico. La regola con cui arriva alla classe I non è nelle pagine pubbliche: sta nella sua documentazione tecnica, che non è pubblica.

### I motivi possibili, confrontati con le fonti

| Motivo                                                                                                                                                             | Che cosa dicono le fonti                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| «Decide il medico: il programma fa solo il conto»                                                                                                                  | La regola 11 guarda all'informazione che il software dà, non a chi decide. Nella tabella della linea guida anche l'informazione che soltanto «informa la gestione clinica», in una situazione non grave, è di classe IIa.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| «È un calcolo semplice, che il medico può rifare a mano»                                                                                                           | Il manuale sui casi di confine tratta proprio i calcolatori che facilitano i calcoli medici di routine: sono dispositivi, almeno di classe IIa. Le operazioni aritmetiche che non fanno un dispositivo sono quelle che cambiano soltanto la rappresentazione di risultati già disponibili: la media, la conversione delle unità, il grafico nel tempo, il confronto con limiti scelti dall'utilizzatore (punto f.1). Un indice o un punteggio è un'informazione nuova.                                                                                                                                                                                                                                                                                                                                                       |
| «Stima un rischio: è prevenzione o prognosi, non diagnosi o terapia»                                                                                               | Il manuale mette almeno in classe IIa anche CHA₂DS₂-VASc, che stima un rischio: conta la decisione per cui si usa, qui la terapia anticoagulante. Lo scopo dichiarato dall'altro fabbricante parla di diagnosi e di terapie, e i dosaggi dei farmaci sono terapia.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| «Era di classe I con la direttiva di prima»                                                                                                                        | Vale per i moduli marcati con la direttiva 93/42/CEE, con cui il software era quasi sempre di classe I: per esempio i moduli delle interazioni di un altro fornitore di cartelle, «classificata come Dispositivo Medico di classe I a fronte della Direttiva 93/42». Con il regolamento (UE) 2023/607 restano sul mercato fino al 31/12/2028, e solo se il fabbricante ha chiesto per tempo, nel 2024, la certificazione a un organismo notificato. Non vale per un modulo nuovo dichiarato con il regolamento (UE) 2017/745, come quello dell'altro programma, né per un programma nuovo come il nostro.                                                                                                                                                                                                                    |
| «L'impatto clinico è limitato: solo calcoli e punteggi standardizzati, nessuna raccomandazione» (argomento di un altro assistente, portato da Simone il 6/12/2026) | La regola 11 non ha una classe sotto la IIa per l'informazione usata per decidere diagnosi o terapia: la gravità della decisione fa solo salire la classe (IIb, III). L'impatto limitato è la categoria I del quadro internazionale IMDRF, e la linea guida la porta in classe IIa: «IMDRF risk category II and IMDRF risk category I products are classified as MDR class IIa as per Rule 11». Anche senza raccomandazioni, il punteggio calcolato è un'informazione nuova sul paziente (vedi «È un calcolo semplice»). Lo stesso argomento ammette che ogni riferimento a diagnosi o terapie lo indebolisce, e lo scopo dichiarato dall'altro fabbricante parla di dosaggi dei farmaci. Se il punteggio lo scrive il medico e il programma non lo calcola, non è nemmeno un dispositivo: sono i moduli delle scale (D383). |

Nessuno dei cinque motivi regge con le fonti. La classe I è una valutazione del fabbricante, che ne risponde. Le linee guida non sono vincolanti, ma le scrivono le autorità degli Stati membri riunite nell'MDCG; l'autorità competente, in Italia il Ministero della Salute, nella sorveglianza del mercato (artt. 93–100) può chiedere di correggere la classe o di ritirare il modulo.

### Come si inseriscono e si interpretano i dati

Non c'è un modo di inserire o di interpretare i dati che porti un calcolatore in classe I. Se il programma ricava dai dati del paziente un indice, un punteggio, una fascia di rischio, un avviso o un consiglio, dà informazioni usate per decidere diagnosi o terapia: regola 11, almeno classe IIa. La classe I resta al software medico che non serve a decidere diagnosi o terapia e non monitora (11c): nella cartella del medico di famiglia non c'è una funzione utile di quel tipo (D294).

C'è invece un modo per avere quasi tutto senza diventare un dispositivo medico, che è meglio della classe I: niente obblighi del fabbricante e niente costi. Tre regole:

1. **Il numero clinico lo scrive chi lo produce**: il medico (il punteggio di una scala, il BMI) o il laboratorio (il filtrato, l'LDL calcolato), mai il programma dai dati del paziente.
2. **L'interpretazione è del medico**: il programma mostra le scale, le formule e le tabelle delle fonti, uguali per ogni paziente, senza mettere il paziente in una fascia.
3. **I conti del programma restano rappresentazione**: il grafico nel tempo, il confronto con i limiti stampati dal laboratorio o scelti dal medico (D369), i numeri aggregati sui pazienti (governo clinico, D360).

| Funzione dell'altro modulo                                          | Da noi, fuori dal dispositivo                                                                                                                                                                                                                                                                                                                                            | Che cosa il programma non fa                                                            |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| BMI                                                                 | Peso e altezza fra i parametri; il medico scrive il BMI (D127); accanto, la tabella delle classi del BMI della fonte, uguale per tutti (D390)                                                                                                                                                                                                                            | Il conto dal peso e dall'altezza                                                        |
| Colesterolo LDL con Friedewald, filtrato glomerulare con EPI-KIDNEY | Il valore del referto, anche letto dal file (D370), con l'intervallo del laboratorio (D369) e il grafico nel tempo (D368)                                                                                                                                                                                                                                                | Il conto da colesterolo, trigliceridi, creatinina, età e sesso                          |
| CHA₂DS₂-VASc, HAS-BLED                                              | Un modulo come quello di carta: le voci con i punti della fonte; il medico spunta le voci e scrive il totale; il programma conserva voci, totale, data e autore, e mostra i totali nel tempo. Fatto, con la CHA₂DS₂-VA (D390)                                                                                                                                            | La somma; le voci spuntate dai dati della cartella; la fascia di rischio e il consiglio |
| GDS, ADL, IADL, MMSE                                                | Lo stesso modulo, fatto per GDS, ADL e IADL (D390); il questionario compilato si può anche allegare (D376). Per ogni scala si controlla la licenza: l'MMSE non entra, perché l'editore vende le traduzioni autorizzate, italiano compreso, e la validità della sua licenza è discussa                                                                                    | La somma e la fascia                                                                    |
| Interazioni, controindicazioni, dosi                                | Alla prescrizione, i collegamenti alla scheda tecnica e al foglio illustrativo del farmaco sul sito dell’AIFA, accanto alla terapia e alle allergie registrate del paziente, che il medico legge (D290, D391); le sezioni dentro il programma solo con il permesso scritto dell’AIFA o una banca dati con licenza                                                        | L'incrocio fra i farmaci, le allergie e i dati del paziente                             |
| Dose dell'anticoagulante dall'INR                                   | Il diario della TAO (D422): l'INR dal referto o scritto, le dosi di ogni giorno e il prossimo controllo scritti dal medico; nessuna dose proposta, nessuna somma, nessun giudizio dell'INR rispetto all'intervallo, né colori né avvisi; gli aiuti per scrivere («Copia dall'ultimo controllo», «Ripeti lo schema della settimana») partono solo dai pulsanti del medico |
| Glicemie del glucometro: medie, tempo nell'intervallo, ipoglicemie  | Le glicemie del paziente (D424): i valori come li ha misurati il paziente, in tabella e in grafico, senza bande, soglie, colori, medie, tempo nell'intervallo né avvisi; nessun valore è alto o basso; il momento della giornata non si ricava dall'ora; le colonne del file le propone il programma e le sceglie il medico                                              |
| Promemoria                                                          | Quelli che il medico scrive per il paziente, con la data, tutti in una pagina (D391); le ricerche con i criteri del medico, anche salvate, senza criteri pronti (D392)                                                                                                                                                                                                   | I promemoria proposti dal programma dai dati clinici                                    |

### Per avere i calcoli automatici

- **Un modulo certificato di un fornitore**, integrato come dice il suo fabbricante, che ne risponde: per esempio quello della banca dati dei farmaci con licenza («Che cosa resta aperto», C.5), per le interazioni e le dosi. Costa la licenza. Da chiedere ai fornitori: quali moduli hanno, con quale classe e fino a quando (i moduli della direttiva di prima arrivano al 2028).
- **Un modulo nostro in classe IIa**, separato dal resto del programma e indicato come dispositivo, come la linea guida ammette per i moduli. Si paga l'organismo notificato; il resto del lavoro si può fare da noi.
- **Un modulo nostro dichiarato da noi in classe I, come l'altro fabbricante**: contro la lettura delle fonti, con il rischio scritto sopra. Gli obblighi del fabbricante valgono anche in classe I:
  - SCRIPT costituita come fabbricante;
  - la persona responsabile del rispetto della normativa (art. 15), con i titoli e l'esperienza che l'articolo chiede; nelle micro e piccole imprese può essere esterna, ma sempre a disposizione;
  - il sistema di gestione della qualità, la documentazione tecnica con la valutazione clinica, la sorveglianza dopo l'immissione sul mercato e la vigilanza;
  - l'UDI e la registrazione in EUDAMED;
  - una copertura finanziaria per la responsabilità per danno (art. 10, paragrafo 16).

  La regola 3 cambierebbe per quel modulo. Dentro il programma si può, come modulo identificato e separato dal resto: è così anche per l'altro programma.

### La proposta

Restare fuori dal dispositivo, con i moduli come quelli di carta: il medico ha nel programma le scale, i punteggi, i promemoria e le schede tecniche, conservati e mostrati nel tempo, senza obblighi e senza costi. Per i calcoli automatici, se servono, un modulo certificato di un fornitore. La classe I dichiarata da noi non la propongo: darebbe le stesse funzioni dell'altro programma, con gli obblighi del fabbricante e il rischio di doverla correggere.

### La decisione (6/12/2026)

Simone, con il pulsante: «Integra tutto ciò che puoi integrare restando in classe I. Nel caso di verifica se l'autorità non è d'accordo è sufficiente ritirarlo o bisogna pagare sanzioni?»

- **Si integra** tutto quello che sta fuori dal dispositivo, nella tabella sopra: sta sotto la classe I, senza obblighi e senza costi. I calcoli automatici nostri no: sarebbero almeno di classe IIa.
- **Non basta ritirarlo.** L'autorità competente chiede di correggere o di ritirare il modulo (artt. 93–100 del regolamento), e in più il D.Lgs. 137/2022, art. 27 (testo vigente letto su Normattiva il 6/12/2026), salvo che il fatto costituisca reato, punisce con una sanzione amministrativa da 26.000 a 120.000 euro il fabbricante che immette sul mercato dispositivi senza una delle procedure di valutazione della conformità dell'art. 52 del regolamento (comma 32) e da 24.200 a 145.000 euro chi appone la marcatura CE su dispositivi non conformi al regolamento (comma 21); le sanzioni sono ridotte di un terzo per le microimprese (comma 48).
- **La classe I dichiarata da noi** per i calcoli resta fuori: per lo studio non è la classe I, che è la condizione di Simone, e porterebbe le sanzioni scritte sopra. La regola 3 resta. Se Simone volesse comunque quella strada, è una decisione nuova, per una fermata.

## Le sentenze e fin dove ci si spinge (6/12/2026, D384)

Domanda di Simone: «Ad ora risulta un dispositivo medico? Se sì (e va benissimo se classe I) che elementi contiene rispetto a un software non dispositivo medico? Valuta tu fin dove possiamo spingerci anche sulla base di eventuali sentenze esistenti o precedenti».

### Che cosa dicono le sentenze

Le linee guida non sono vincolanti; le sentenze della Corte di giustizia sì. Due riguardano il nostro confine.

- **7/12/2017, Snitem e Philips France, C-329/16**, con la direttiva 93/42. Un software è un dispositivo medico quando lo scopo che gli dà il fabbricante è specificamente medico: l'uso in un contesto sanitario non basta (punto 24, che richiama la sentenza Brain Products, C-219/11, del 22/11/2012). È un dispositivo il software che incrocia i dati del paziente con i medicinali che il medico intende prescrivere e gli dà in automatico un'analisi delle controindicazioni, delle interazioni e delle dosi eccessive (punto 25 e dispositivo della sentenza), anche se non agisce sul corpo (punti 28–32). Non lo è il software che ha l'unico scopo di archiviare, memorizzare e trasmettere dati: quello che memorizza i dati sanitari del paziente, quello che indica al medico il nome del generico del medicinale che intende prescrivere, quello che segnala le controindicazioni scritte dal fabbricante del medicinale nelle istruzioni per l'uso (punto 26). In un programma con moduli medici e moduli che non lo sono, solo i primi vanno marcati CE (punto 36).
- **2/7/2026, Diagramm Halbach, C-427/24**, con il regolamento 2017/745. I braccialetti per identificare i pazienti, consegnati senza scritte, non sono dispositivi medici. Contano due cose. La prima è la destinazione d'uso che il fabbricante scrive sull'etichetta, nelle istruzioni e nei materiali pubblicitari o di vendita, per la parte che riguarda davvero l'uso del prodotto: le informazioni di contesto della pubblicità non sono decisive (punti 24–29). La seconda è se il prodotto ha oggettivamente le funzioni mediche della definizione (punto 28). La Corte riprende la sentenza del 2017 con il regolamento: quel software era un dispositivo perché trattava i dati con cui era alimentato e dava al medico informazioni per aiutarlo nella sua attività (punto 42); il software che archivia, memorizza e trasmette dati non lo è, con gli stessi tre esempi (punto 45).
- **TAR Lazio, Roma, 14/8/2026, n. 14263**, letta nell'estratto. In una gara, il software usato con un'apparecchiatura di diagnosi in vitro doveva avere una sua marcatura CE: se ha uno scopo medico è un dispositivo, da solo o insieme all'apparecchiatura. Nelle gare pubbliche la mancanza della marcatura si può contestare.

### Oggi il programma è un dispositivo medico?

No, per la nostra lettura: non ha funzioni che trattano i dati del paziente per dare al medico un'informazione che lo aiuta a decidere, e non le promette.

| Che cosa fa                                                                                              | Perché resta fuori                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cartella, ricetta, certificati, invii (Sistema TS, INPS, INAIL, Fascicolo), importazione ed esportazione | Archivia, memorizza e trasmette (C-329/16, punto 26; C-427/24, punto 45)                                                                           |
| Regole della ricetta                                                                                     | Controlli formali e di rimborsabilità; il controllo di dosi, interazioni e allergie è fuori (R12, `packages/rules/src/rules.ts`)                   |
| Allergie e reazioni avverse                                                                              | Registrate dal medico e mostrate; non si incrociano con i farmaci, che è il caso del punto 25                                                      |
| Banche dati dell'AIFA sul medicinale (lista di trasparenza, carenze)                                     | Informazioni sul medicinale, uguali per ogni paziente, come il nome del generico (punto 26)                                                        |
| Valori dei referti                                                                                       | Grafico nel tempo e colore con l'intervallo del laboratorio o con il limite scelto dal medico (nota f.1 della linea guida, D369)                   |
| Schede delle linee guida accanto agli esami e alla pressione                                             | Uguali per ogni paziente, senza il valore del paziente sulla banda (D367)                                                                          |
| Tabelle RAO                                                                                              | La condizione la sceglie il medico; il programma riporta la classe che l'atto della Regione lega a quella condizione (D285), per la nostra lettura |
| Governo clinico                                                                                          | Numeri aggregati con i criteri della fonte; niente elenchi di pazienti da richiamare (D294)                                                        |

Nessun elemento del programma lo rende un dispositivo; quelli che lo renderebbero tale sono nell'ultimo elenco qui sotto. La classe I non serve: fuori dal dispositivo non ci sono obblighi, e per quelle funzioni la classe I non c'è (D383).

### Fin dove ci si spinge

**Si fa**, fuori dal dispositivo, con le sentenze o con la linea guida:

- tutto quello che archivia, memorizza e trasmette;
- alla ricetta, le sezioni della scheda tecnica come le scrive il fabbricante, accanto alle allergie e alla terapia del paziente, senza incroci (C-329/16, punto 26; D383);
- il generico e i medicinali equivalenti;
- il farmaco scritto senza codice AIC, come arriva da una cartella importata, collegato alla lista dell'AIFA per nome e confezione e confermato dal medico (D387): è codifica del testo, come la scelta dal catalogo, e non guarda il paziente;
- grafici, intervalli del laboratorio, limiti scelti dal medico;
- contenuti uguali per ogni paziente: linee guida, tabelle, schede;
- i moduli delle scale con il totale scritto dal medico, i promemoria e le ricerche del medico con i suoi criteri (D383): il programma conserva quello che il medico produce e non tratta i dati per dargli un'informazione (C-427/24, punto 42);
- la rendicontazione, gli indicatori aggregati e gli elenchi di atti già fatti (D294).

**Si fa con attenzione**, per la nostra lettura:

- gli strumenti con l'intelligenza artificiale (D366): i valori letti dai referti, che il medico conferma; i codici proposti dal testo del medico; la ricerca nelle fonti senza i dati del paziente, che mostra i passi delle fonti con la fonte e la data e non scrive risposte (D460). Restano fuori finché sono trascrizione, codifica e ricerca, e non dicono nulla sul singolo paziente;
- le tabelle RAO (D285);
- le parole. Per la sentenza del 2026 anche la pubblicità fa la destinazione d'uso: nei testi del programma, nel sito e nei materiali di SCRIPT niente promesse cliniche, come «riduce gli errori di terapia», «individua i pazienti a rischio» o «aiuta la diagnosi». Togliere le parole però non basta, se il programma la funzione ce l'ha davvero (punto 28).

**Non si fa**, perché sarebbe un dispositivo almeno di classe IIa (regola 3):

- l'incrocio automatico dei dati del paziente con i farmaci: controindicazioni, interazioni, dosi, allergie (C-329/16, punto 25);
- i calcoli e i punteggi fatti dal programma sul paziente, anche il BMI (D127, D382, D383);
- promemoria, fasce di rischio, obiettivi o elenchi di pazienti da richiamare proposti dal programma (D294);
- la lettura automatica di immagini e tracciati.

Se una di queste funzioni servisse, la strada è quella di D383: un modulo certificato di un fornitore, marcato da solo (C-329/16, punto 36), con il resto del programma fuori dal dispositivo.

### La revisione del regolamento proposta il 16/12/2025

La Commissione europea ha proposto una revisione mirata dei regolamenti (COM(2025) 1023). La regola 11 diventerebbe: «Il software destinato a generare un risultato che conferisce un beneficio clinico ed è utilizzato per la diagnosi, il trattamento, la prevenzione, il monitoraggio, la previsione, la prognosi, la compensazione o l'attenuazione di una malattia o di una condizione rientra nella classe I, a meno che il risultato non sia destinato a una malattia o a una condizione: – in una situazione critica con un rischio di decesso o di deterioramento irreversibile delle condizioni di salute di una persona, nel qual caso rientra nella classe III; – in una situazione grave con un rischio di deterioramento grave delle condizioni di salute di una persona o di intervento chirurgico, o a guidare la gestione clinica in una situazione critica, nei quali casi rientra nella classe IIb; – in una situazione non grave, o a guidare la gestione clinica in una situazione grave o a informare la gestione clinica in una situazione critica o grave, nei quali casi rientra nella classe IIa.»

- **Che cosa cambierebbe.** Per la nostra lettura, in classe I resterebbe solo il software che informa o guida la gestione clinica in una situazione non grave. Un punteggio come CHA₂DS₂-VASc, che informa la terapia contro il rischio di ictus, e le dosi secondo la funzione del rene resterebbero almeno in classe IIa; potrebbero scendere in classe I le scale più leggere, come quelle dell'autonomia. Un'associazione dell'industria (COCIR) e un commento giuridico notano che la difficoltà di interpretazione si sposta sul confine della classe I.
- **A che punto è.** Non è legge. Secondo due riviste del settore, a luglio 2026 in Parlamento sono stati presentati circa 800 emendamenti, che sulla classificazione del software tengono in gran parte la proposta; il 14/10/2026 gli ambasciatori degli Stati nel Consiglio hanno sostenuto l'obiettivo di una posizione comune entro dicembre 2026. Poi vengono il negoziato fra Parlamento, Consiglio e Commissione e le date di applicazione.
- **Per noi.** Anche in classe I il programma diventerebbe un dispositivo medico, con gli obblighi del fabbricante (sistema di qualità, documentazione tecnica, valutazione clinica, sorveglianza dopo la vendita, vigilanza, persona responsabile del rispetto della normativa, registrazione) e con la regola 3 da cambiare. Fino all'approvazione vale D383; quando il testo sarà approvato, fermata: decide Simone (D384).

## Che cosa si fa

- **Governo clinico che non decide**, con la rendicontazione dell'AIR (D287), perché l'AIR chiede già gli indicatori di AFT e l'estrazione dei dati (artt. 16–18 e 22):
  - nel nucleo il meccanismo: indicatori come dato, con fonte e versione (chi conta, su quali pazienti, in quale periodo); conteggi sui pazienti del medico; cruscotto; confronto nell'AFT con soli numeri aggregati; la ricerca con i criteri del medico;
  - nel pacchetto del Piemonte gli indicatori dell'AIR e dell'ASL, con i valori «da completare» finché Regione e ASL non li danno.
- **Niente** promemoria proposti dal programma, calcoli di punteggi o di indici, giudizi di appropriatezza sul singolo paziente. Sì ai moduli delle scale e dei punteggi che scrive il medico, ai promemoria che scrive il medico e alle schede tecniche accanto alla ricetta (D383).
- **Niente elenchi di pazienti da richiamare** dietro gli indicatori; sì agli elenchi di atti già fatti, per rendicontare (D294).
- **Le parole e le funzioni nuove** (D384): i testi del programma e di SCRIPT non promettono effetti clinici; ogni funzione nuova si mette, prima di costruirla, in uno dei tre elenchi di «Fin dove ci si spinge», nella pull request e qui.
- **La pagina**: un cruscotto nuovo, con i colori e i caratteri del programma. Prima di costruirla, una bozza con dati inventati da guardare, quando si arriva all'AIR (risposta di Simone).

## Che cosa non è provato

- È la lettura di Claude Code delle linee guida, scelta da Simone senza consulente esterno (D294): le linee guida non sono vincolanti e la qualificazione dipende dallo scopo dichiarato dal fabbricante. Per questo le scelte sono le più prudenti.
- La scheda EUDAMED di Millewin non è letta per intero; per MilleGPG non c'è documentazione di oggi.
- L'ultimo testo consolidato del regolamento (9/11/2026) è letto in inglese: in italiano EUR-Lex non lo dà ancora. La regola 11 in italiano viene dal testo consolidato del 10/1/2025; l'allegato VIII non è cambiato.
- La nota del punto f.1 parla dei sistemi informativi di laboratorio e dei «limiti di accettazione fissati dall'utilizzatore»: che valga per l'intervallo del referto confermato dal medico e per il limite scelto dal medico è la nostra lettura (D369).
- Lo studio del 6/12/2026 (D383): i motivi dell'altro fabbricante non sono letti nella sua documentazione tecnica, che non è pubblica, e la dichiarazione, il manuale e l'etichettatura del suo sito non si aprono con il servizio di lettura delle pagine. Il modulo come quello di carta, senza somma, è la nostra lettura del passo 3: il programma conserva quello che scrive il medico. Le scadenze dei moduli della direttiva di prima sono lette negli estratti, non sul testo del regolamento (UE) 2023/607; la licenza delle scale è letta nelle fonti (D390, `docs/provenienze.md`), e resta da chiarire quella della traduzione italiana della GDS.
- Le sentenze (D384) sono lette in italiano su EUR-Lex con un servizio di lettura delle pagine; la sentenza Brain Products solo come la richiama quella del 2017; del TAR Lazio solo l'estratto pubblicato. Che le sezioni della scheda tecnica diverse dalle controindicazioni seguano il punto 26, e che i moduli delle scale restino fuori per il punto 42, è la nostra lettura.
- La revisione proposta (COM(2025) 1023): lo stato del negoziato è letto in riviste del settore, non nell'osservatorio legislativo del Parlamento; quali scale scenderebbero in classe I è la nostra lettura di un testo che può ancora cambiare.
