# Certificato medico introduttivo per l'INPS

Con la riforma della disabilità (D.Lgs. 3 maggio 2024, n. 62) il certificato medico introduttivo avvia all'INPS il procedimento della valutazione di base: invalidità civile, condizione di disabilità della legge 104/1992 e, se il medico li indica, cecità, sordità, sordocecità, collocamento mirato e inclusione scolastica. Il medico lo trasmette con il servizio online dell'INPS. Il programma lo prepara con i dati della cartella, lo controlla con i campi obbligatori del servizio, dice quale documentazione del DM 10 aprile 2025, n. 94 serve per i codici scelti, stampa la scheda nell'ordine dei passaggi del servizio e registra il numero che l'INPS dà all'invio. È il secondo dei moduli del punto 1 di D385 (D427). Per chi ha almeno 70 anni con le due condizioni della legge 50/2026 prepara, fino al 31/12/2027, il certificato di prima della riforma (D436).

## Fonti

In `docs/provenienze.md`, sezione «Certificato medico introduttivo (INPS)», con byte e impronte:

- **D.Lgs. 3 maggio 2024, n. 62**, art. 8: la trasmissione telematica all'INPS (c. 1), i medici certificatori (c. 2), il contenuto del certificato (c. 3), l'elezione di domicilio presso un patronato o un'associazione (c. 4), il certificato nel Fascicolo (c. 5); art. 12, c. 2, lett. m: la valutazione agli atti, senza la visita diretta.
- **Scheda dell'INPS** «Certificato medico introduttivo - Invalidità civile» (aggiornata il 28/10/2026), con il servizio online e i tutorial per i medici certificatori: compilazione e invio (25/05/2026), allegazione della documentazione sanitaria e firma digitale (7/7/2025); le FAQ sulla riforma (7/4/2025) e il vademecum del questionario WHODAS 2.0 (5/8/2025).
- **DM 10 aprile 2025, n. 94** (Gazzetta Ufficiale n. 147 del 27/6/2025): la documentazione da allegare al certificato per il diabete mellito di tipo 2, il disturbo dello spettro autistico e la sclerosi multipla.
- **Legge 20 aprile 2026, n. 50** e **messaggio dell'INPS n. 1377 del 23/4/2026**: per chi ha almeno 70 anni, nelle province della riforma, le procedure di prima quando il medico segnala le due condizioni, «non oltre la data del 31 dicembre 2027».
- **Circolare dell'INPS n. 42 del 17/2/2025**: i contenuti del certificato di prima (par. 1.1), l'integrativo di prima con il messaggio n. 1263/2016 (par. 1.2), i 90 giorni per la domanda e la ricevuta (par. 1.3), i documenti sanitari allegati con un altro servizio (par. 1.15). Con il **messaggio n. 3883 del 25/10/2019**: la casella dell'indennità di accompagnamento non è più obbligatoria per il medico. Il fac-simile «Mod. P» della **deliberazione del Consiglio di amministrazione dell'INPS n. 51/2023** (il certificato oncologico introduttivo) dà le parole delle voci.
- **Brochure dell'INPS** «INPS per la Disabilità» (aggiornata il 23/11/2026): le fasi della sperimentazione, la legge 50/2026, i criteri annunciati per altre quattro patologie.
- **Messaggi dell'INPS** n. 639 del 23/2/2026 (la terza fase della sperimentazione e l'abilitazione dei medici certificatori), n. 4014 del 28/11/2024 (prime istruzioni), n. 10578 del 19/4/2010 (il caricamento dei dati del certificato da file XML, che il programma non prepara: D435) e n. 1980 del 23/6/2025 (il certificato integrativo, D437).

## Dove vale

La riforma vale dal 1° gennaio 2027 in tutto il territorio. Fino al 31 dicembre 2026 vale nelle province della sperimentazione; altrove resta il certificato di prima, con la domanda amministrativa entro 90 giorni. Il servizio dell'INPS sceglie da sé il certificato dalla residenza o dal domicilio del paziente: il programma non tiene l'elenco delle province e prepara il certificato della riforma. Per chi ha almeno 70 anni con le due condizioni restano le procedure di prima fino al 31/12/2027 (messaggio n. 1377/2026): il programma prepara anche quel certificato («Il certificato di prima»). Il certificato di prima per chi ha meno di 70 anni, fuori dalle province della sperimentazione fino al 31/12/2026, non lo prepara: si scrive nel servizio dell'INPS.

## Il certificato

| Passaggio del servizio        | Che cosa                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 – Anagrafica                | Cognome, nome, codice fiscale, nascita, cellulare, email, PEC, numero di identificazione della tessera sanitaria, documento d'identità (tipo, numero, chi l'ha rilasciato, emissione e scadenza), residenza; il domicilio solo se diverso, anche presso una struttura residenziale. Per un minore il cellulare e l'email del rappresentante legale. |
| 2 – Rappresentante legale     | Per il minore, l'interdetto, l'inabilitato, chi ha l'amministratore di sostegno: in qualità di (genitore dichiarante, unico o affidatario, tutore, curatore, amministratore di sostegno), cognome, nome, codice fiscale, nascita.                                                                                                                   |
| Paziente di almeno 70 anni    | Le due condizioni della legge 50/2026, con sì o no: almeno una patologia cronica; la progressiva riduzione delle funzioni con il rischio di perdere l'autonomia.                                                                                                                                                                                    |
| 3 – Diagnosi                  | Il paziente informato che il certificato avvia il procedimento; gli accertamenti in più; «già invalido per cause di»; anamnesi e catamnesi, decorso e prognosi, diagnosi (al più 1000 caratteri ciascuno); da uno a cinque codici ICD-9-CM; le attestazioni del medico (malattia neoplastica in atto, intrasportabilità e le altre).                |
| 4 – Certificazione del medico | La valutazione agli atti, l'adesione ai servizi proattivi dell'INPS, l'elezione di domicilio (patronato o associazione: ANMIC, UICI, ENS, ANFFAS), il numero di iscrizione all'ordine (solo le cifre significative), il luogo e la data.                                                                                                            |
| 5 – Documentazione sanitaria  | Almeno un PDF fra gli allegati del paziente, al più 2 MB ciascuno.                                                                                                                                                                                                                                                                                  |

La bozza propone i dati dalla cartella: anagrafica, recapiti e residenza; per il certificato di prima anche il sesso e l'ASL di appartenenza. Il domicilio no: in cartella è un testo libero, e si scrive nel certificato se è diverso dalla residenza. Il rappresentante legale dai familiari (il tutore; per un minore un genitore, con il ruolo scelto dal medico; per un maggiorenne il curatore o l'amministratore di sostegno con la rappresentanza in ambito sanitario); il numero di iscrizione all'ordine dall'ultimo certificato del medico; il luogo dal profilo del medico; la data di oggi. Il numero della tessera sanitaria e il documento d'identità la cartella non li tiene: si scrivono. Tutto si corregge nel certificato; la cartella resta com'è.

I codici ICD-9-CM si cercano nel catalogo in uso (D186) o si scrivono; con il catalogo, la descrizione è quella del catalogo e un codice che non c'è è un problema. Senza il catalogo nelle banche dati, un avviso dice che i codici non sono controllati.

I documenti sono fra gli allegati del paziente che il medico vede: quelli delle voci riservate solo a chi legge le riservate. Un documento tolto dagli allegati dopo la scelta è un problema.

## La documentazione del DM 94/2025

Per tre patologie il DM 94/2025 elenca la documentazione da allegare (punto 2.1) e quella da allegare se disponibile (punto 2.2). Il servizio dell'INPS lo ricorda quando il codice è della patologia; il programma fa lo stesso con la banca dati `documentazione_disabilita` (`docs/banche-dati.md`): con un codice della categoria 250 (non del tipo I, quinta cifra 1 o 3), 299 o 340 mostra le voci del decreto, con la fonte. Le categorie non sono del decreto, che chiede la «versione di ICD vigente»: le ha scelte il produttore sul catalogo ICD-9-CM 2007, e vanno controllate con la trascrizione. Il programma non controlla che cosa c'è nei documenti allegati: lo sa il medico.

## Paziente di almeno 70 anni

Dal 1° giugno 2026, nelle province della riforma, per chi ha almeno 70 anni alla data del certificato il medico dice sì o no alle due condizioni della legge 50/2026. Con tutte e due, fino al 31/12/2027, il servizio dell'INPS porta al certificato di prima, e il paziente presenta la domanda amministrativa entro 90 giorni. Nel programma il certificato della riforma con le due condizioni ha un problema e il pulsante «Passa al certificato di prima della riforma»; dopo l'invio del certificato di prima, il giorno entro cui presentare la domanda. Senza risposta alle due domande il certificato non si invia.

## Il certificato di prima

Con le due condizioni il servizio dell'INPS passa al certificato di prima della riforma. Le schermate del servizio mandate da Simone il 9/12/2026, con un paziente vero (non entrano nel repository), mostrano i passaggi e i campi:

1. I dati del paziente presi dagli archivi dell'INPS, da controllare; il domicilio, se è diverso dalla residenza; la «condizione di non autosufficienza», con sì o no alle due condizioni dell'art. 27, c. 2, lettere a) e b), del D.Lgs. 29/2024.
2. Il tipo di certificato: introduttivo, introduttivo oncologico (non attivo nella schermata), integrativo.
3. Se il paziente ha già certificati introduttivi trasmessi, il servizio lo dice e offre di compilarne uno nuovo o di importare i dati di uno di quelli.
4. Il modulo, in una pagina:
   - sezione 1, dati del soggetto: codice fiscale, cognome, nome, sesso, nascita, residenza con il CAP e l'ASL di appartenenza (obbligatoria);
   - sezione 2, elementi clinici: anamnesi, obiettività, diagnosi (obbligatoria); fino a cinque codici ICD-9-CM, scritti o scelti per ramo, sezione e patologia;
   - ulteriori elementi di rilievo: ulteriore specificazione della patologia, terapia;
   - il fine della domanda (obbligatorio, uno o più): invalidità civile, cecità, sordità, sordocecità (legge 107/2010), handicap, disabilità;
   - «si certifica che la persona è»: impossibilitata a deambulare senza l'aiuto permanente di un accompagnatore, e non in grado di compiere gli atti quotidiani della vita senza assistenza continua (obbligatorie, sì o no; compare anche «non mi esprimo», in grigio nella schermata); affetta da malattia neoplastica in atto; affetta da patologia in situazione di gravità del DM 2 agosto 2007; con controindicazioni mediche allo spostamento dal domicilio; affetta da patologia di competenza ANFFAS (obbligatoria, sì o no, con l'elenco nel servizio);
   - la segnalazione dell'art. 41 della legge 183/2010: una o più infermità potrebbero dipendere da fatto illecito di terzi;
   - la patologia psichiatrica, scelta come i codici;
   - la specializzazione del medico che fa parte della commissione, obbligatoria per chi risiede in Emilia-Romagna;
   - luogo (obbligatorio) e data.
5. Il certificato si salva o si trasmette.

Nel programma (D436) è lo stesso certificato, con il tipo «di prima della riforma»:

- **Il passaggio**: nel certificato della riforma, con almeno 70 anni e le due condizioni, il pulsante «Passa al certificato di prima della riforma»; nel certificato di prima, «Torna al certificato della riforma». I dati in comune restano: paziente, residenza e domicilio, le due condizioni, anamnesi, diagnosi, codici ICD-9-CM, attestazioni, medico. L'attestazione ANFFAS è una casella nel certificato della riforma e un sì o no in quello di prima: un «sì» passa dall'uno all'altro.
- **Le sezioni**, nell'ordine del modulo del servizio: la condizione di non autosufficienza; i dati del soggetto, con il sesso e l'ASL di appartenenza; gli elementi clinici (anamnesi, obiettività, diagnosi, fino a cinque codici ICD-9-CM); gli ulteriori elementi di rilievo (ulteriore specificazione della patologia, terapia); il fine della domanda; «si certifica che la persona è», con sì, no o «non mi esprimo» per la deambulazione e gli atti quotidiani, le altre attestazioni e l'ANFFAS; le segnalazioni (il codice della disabilità intellettiva e/o relazionale, l'art. 41 della legge 183/2010, lo specialista in commissione); il medico curante, con il luogo e la data. Le parole delle voci sono quelle del fac-simile «Mod. P» dell'INPS, l'unico fac-simile pubblico del certificato di prima.
- **I controlli**: almeno 70 anni alla data del certificato, tutte e due le condizioni, la data non dopo il 31/12/2027; i campi obbligatori delle schermate (sesso, residenza, ASL, diagnosi, almeno un fine della domanda, deambulazione, atti quotidiani, ANFFAS, luogo e data) e il medico, con il numero di iscrizione all'ordine; i codici ICD-9-CM, anche quello della disabilità intellettiva, nella forma e, con il catalogo in uso, nel catalogo. I testi non hanno un massimo: il servizio non lo dice.
- **Che cosa non ha**: documento d'identità, recapiti, tessera sanitaria, rappresentante legale e documenti sanitari. Nel certificato di prima non ci sono: i documenti si allegano con un altro servizio dell'INPS (circolare 42/2025, par. 1.15), e la documentazione del DM 94/2025 è della riforma.
- **La scheda** ha i dati nell'ordine del modulo; dopo l'invio, il giorno entro cui presentare la domanda e la ricevuta, che si stampa dal servizio e si consegna al paziente, con il numero del certificato da riportare nella domanda (circolare 42/2025, par. 1.3).

## Minori e valutazione agli atti

Per un minore servono i dati del rappresentante legale, e il cellulare e l'email sono i suoi. Con la valutazione agli atti, senza la visita diretta, il servizio dell'INPS chiede anche il questionario WHODAS 2.0 con le risposte del paziente, tranne per i minori: si compila nel servizio, e il programma lo ricorda con un avviso.

## L'invio

Il certificato si trasmette solo dal servizio online dell'INPS, con le credenziali del medico (SPID, CIE, CNS): il programma non lo manda (regola 7). Il medico di famiglia deve essere abilitato come medico certificatore: chiede l'abilitazione alla struttura dell'INPS con il modulo AP110, per posta elettronica certificata, e al primo accesso dichiara il dossier formativo della FNOMCeO e la firma digitale (messaggio n. 639 del 23/2/2026). Il servizio ha anche il caricamento dei dati da un file XML: il programma non lo prepara (D435); se arrivano le specifiche, si decide allora. Dopo l'invio il servizio dà il numero del certificato, il certificato da scaricare e l'attestato di trasmissione, da consegnare al paziente (FAQ n. 2); con il certificato di prima, la ricevuta con il numero (circolare 42/2025, par. 1.3). Nel programma si registrano il giorno e l'ora dell'invio, non dopo adesso e non prima della data del certificato, e il numero dell'INPS, come lo scrive il servizio (per esempio «2025AA00059 C.I.»). Un certificato con problemi non si registra come inviato.

La scheda (PDF) ha i dati nell'ordine dei passaggi (per il certificato di prima, nell'ordine del modulo), la documentazione del DM 94/2025 per i codici scelti e, per una bozza, i problemi e gli avvisi: serve per compilare il servizio. Non è il certificato: quello è il PDF che il servizio fa scaricare dopo l'invio, e si allega nella cartella come gli altri documenti.

## Ciclo

| Stato            | Come si arriva                               | Che cosa si fa                             |
| ---------------- | -------------------------------------------- | ------------------------------------------ |
| Da inviare       | «Nuovo certificato»: la bozza                | Modifica, controlli, scheda, invio, scarto |
| Inviato all'INPS | L'invio registrato, con giorno, ora e numero | Scheda                                     |
| Scartato         | Mai mandato all'INPS                         | Nulla: i dati restano, con il motivo       |

Dopo l'invio il certificato non si modifica più: l'INPS non annulla un certificato trasmesso, e per correggerlo il medico manda dal servizio un certificato integrativo (FAQ n. 8; messaggio n. 1980/2025), che il programma prepara dal certificato inviato (D437). Un certificato non si cancella: una bozza mai inviata si scarta con il motivo.

## Le aggiunte (D437)

- **Registrazione**: «Apri il servizio dell'INPS» in una scheda nuova (il programma non lo chiama); nella scheda del certificato i «Dati da copiare nel servizio dell'INPS», per sezione, con «Copia» per ogni dato. Dopo l'invio si legano al certificato il PDF scaricato dal servizio e la ricevuta firmata dal paziente (PDF, JPEG o PNG): un file nuovo prende il posto del vecchio, che resta nello storico come tolto.
- **Integrativo**: «Prepara il certificato integrativo» sul certificato inviato, solo per il medico che l'ha scritto: una bozza con i dati di quello inviato e il suo numero, con i giudizi vuoti. L'integrativo di prima ha solo diagnosi e codici, le risposte per l'indennità di accompagnamento e la richiesta di visita domiciliare, almeno 5 giorni prima della visita ambulatoriale (circolare 42/2025, par. 1.2).
- **Preparazione**: i codici ICD-9-CM dai problemi attivi del paziente, uno per clic; documento e tessera sanitaria dall'ultimo certificato non scartato.
- **Allegati**: un'immagine JPEG o PNG di una voce diventa un PDF A4, allegato nuovo della stessa voce, perché il servizio accetta solo PDF.

## Dove si vede e chi

- **Cartella › Certificato introduttivo**: i certificati del paziente con lo stato, il modulo a passaggi, la scheda, l'invio e lo scarto. Solo medici (`certificate.sign_send`), con il registro degli accessi per ogni azione. Il certificato è del medico che lo scrive: gli altri medici dell'archivio lo leggono e ne stampano la scheda, non lo cambiano; il tentativo va nel registro come negato.
- **Oggi**: «Certificati introduttivi da inviare all'INPS», con il paziente e il giorno della bozza, senza la diagnosi. Solo al medico, solo i suoi.
- **Esportazione**: la tabella `disability_certificate` e, fra gli allegati, i documenti dell'invio con il loro certificato (`docs/esportazione.md`).

Il certificato è nazionale: nel nucleo, senza parti nei pacchetti regionali. Anche quello di prima: lo specialista in commissione, che il servizio chiede per i residenti di una sola regione, è un campo libero, senza controlli (regola 9).

## Prove

- `packages/domain/test/certificato-introduttivo.test.ts`: controlli, età al giorno del certificato, minori, 70 anni, il certificato di prima con i suoi campi obbligatori, i 70 anni, le due condizioni e il 31/12/2027, documentazione del DM 94/2025 per i codici, ciclo.
- `packages/reference/test/documentazione-disabilita.test.ts`: la trascrizione e i suoi controlli.
- `apps/api/test/certificato-introduttivo.test.ts`: bozza proposta, catalogo ICD-9-CM, documentazione, allegati, invio, permessi, Oggi, minore, 70 anni e certificato di prima (con la scheda e la domanda entro 90 giorni), scarto, registro, niente cancellazioni.
- `apps/api/test/certificato-introduttivo-integrativo.test.ts`: codici dai problemi, dati da copiare, integrativo (anche di prima), documenti dell'invio con le regole del database, immagini in PDF, registro.
- `apps/web/test/certificato-introduttivo.test.ts`: dal modulo al servizio, anche per il certificato di prima.
- `apps/api/test/e2e/interfaccia.test.ts`, «certificato medico introduttivo per l'INPS (D427)»: dalla cartella all'invio registrato, con la documentazione del DM 94/2025, la scheda e Oggi; il passaggio al certificato di prima, compilato e controllato, e il ritorno.
- I sabotaggi sono nel registro di `docs/avanzamento.md`.

## Da completare, non provato

- La trascrizione del DM 94/2025 va controllata da una persona diversa da chi l'ha fatta (A8); finché non lo è, il programma non mostra la documentazione. Nella dimostrazione è in uso come copia da controllare.
- Le voci del menu «già invalido per cause di» non si vedono nei tutorial: la prima edizione del tutorial (marzo 2025) dice solo che il menu segnala «uno stato di invalidità per cause di guerra, servizio o altro». Il campo resta libero, e le voci vanno lette nel servizio (fermata).
- Il file XML dell'«Area download» non è in programma (D435). Il 9/12/2026, con le credenziali della dottoressa, che è già abilitata, lo ZIP non si è scaricato, e l'INPS, sentito da Simone, non ha trovato le istruzioni; non sono nei documenti pubblici dell'INPS (`docs/provenienze.md`). Se arrivano le specifiche, si decide allora.
- Il certificato di prima (D436): le voci sono quelle del fac-simile «Mod. P», il certificato oncologico; le schermate del servizio mostrano le stesse voci, ma le parole esatte del certificato introduttivo ordinario si confrontano nel servizio (collaudo E16). Nella schermata «non mi esprimo» era in grigio: il programma lo offre come il fac-simile, e la circolare 42/2025 dice che la casella dell'accompagnamento non è più obbligatoria; se il servizio non lo accetta, si risponde sì o no. Non provati: il massimo dei testi nel servizio e, nel servizio vero, le schermate dell'integrativo di prima (D437).
- I criteri per artrite reumatoide, cardiopatie, broncopatie e malattie oncologiche: il regolamento del Ministro della salute previsto dal DL 27/12/2024, n. 202, art. 19-quater, c. 3, non è ancora uscito: la brochure dell'INPS del 23/11/2026 dice che l'approccio «sarà esteso», e non c'è nei sommari della Gazzetta fino al n. 285 del 7/12/2026. Quando esce in Gazzetta, la sua documentazione si trascrive nella stessa banca dati, con la sua fonte.
- Le aggiunte (D437), non provate: le schermate del servizio per l'integrativo; «Copia» in un browser vero (le prove nel browser non danno gli appunti); immagini molto grandi; il filtro dei problemi riservati fra i codici proposti, perché nelle prove ogni medico li legge.
- Il servizio dell'INPS stesso, i dati veri di uno studio, la stampa su carta.
