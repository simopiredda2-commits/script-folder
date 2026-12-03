# Certificati di malattia INPS

Il medico prepara, controlla e invia il certificato all'INPS tramite il Sistema TS. Poi consegna al lavoratore la copia e l'attestato. Se la trasmissione non è possibile, rilascia il certificato su carta. Tappa 8; decisioni D100–D108 e D325. Fonti ripassate il 3/12/2026 con la regola sui file che servono: indirizzi, date e impronte in `docs/provenienze.md`, «Certificati di malattia dell'INPS».

## Fonti

- **Specifiche tecniche per la trasmissione all'INPS dei certificati di malattia**, Sistema TS, versione 3.2 del 17/09/2013, l'ultima nella pagina dei certificati di malattia del Sistema TS:
  - servizi: invio, rettifica, annullamento;
  - schema XSD;
  - codici d'errore.
- **DM 18 aprile 2012** e disciplinare tecnico (GU n. 128 del 4/6/2012), che sostituisce quello del DM 26 febbraio 2010:
  - rettifica (3.3) e annullamento (3.4), con i tempi di prima;
  - attestato al datore di lavoro tramite l'INPS (3.5 e 3.6);
  - consegna per email e SMS (4.2);
  - stampe (6);
  - fac-simile della copia per il lavoratore (allegato A) e dell'attestato (allegato B).
- **DPCM 26 marzo 2008**, articolo 8 (GU n. 124 del 28/5/2008): i dati del certificato.
- **Guida dell'INPS** «Certificazione di malattia e visite mediche di controllo per i lavoratori privati e pubblici», aggiornata a settembre 2026; sostituisce quella del 2024:
  - numero di protocollo (PUC) e copia (passo 1);
  - certificato su carta (passo 3);
  - evento traumatico (articolo 42 della legge 183/2010) e agevolazioni.
- **FAQ dell'INPS** sui certificati di malattia telematici (PDF dell'1/3/2024):
  - il certificato su carta si corregge solo su carta;
  - su carta si attestano esplicitamente le condizioni che esonerano dalla reperibilità;
  - la causa di servizio non è un'agevolazione per i lavoratori privati.
- **Circolari dell'INPS**:
  - n. 117 del 9/9/2011: attestati ai datori di lavoro tramite gli intermediari, copia su carta al lavoratore;
  - n. 113 del 25/7/2013: il DM del 2012 e i suoi campi (ruolo, evento traumatico, agevolazioni, pronto soccorso, giornata lavorata);
  - n. 92 del 4/9/2026: il giorno prima della visita;
  - n. 65 del 16/6/2026: prestazioni ambulatoriali complesse e strutture. Nei casi equiparati alla malattia comune, la reperibilità può essere all'indirizzo della struttura (circolare n. 136/2003). Il modulo ha già la reperibilità diversa dalla residenza, quindi non cambia niente.
- [INPS, normativa di riferimento per la certificazione telematica di malattia](https://www.inps.it/it/it/dettaglio-approfondimento.schede-informative.49909.normativa-di-riferimento-per-la-certificazione-telematica-di-malattia.html).

## Il certificato

| Campo                     | Valori                                                                      | Fonte                                 |
| ------------------------- | --------------------------------------------------------------------------- | ------------------------------------- |
| Tipo                      | Inizio (I), continuazione (C), ricaduta (R)                                 | XSD, `tipoCertificato`                |
| Visita                    | Ambulatoriale (A), domiciliare (D), pronto soccorso (P)                     | XSD, `tipoVisita`                     |
| Ruolo del medico          | Medico SSN (S) o libero professionista (P); per difetto SSN                 | XSD, `ruolo`; allegati A e B          |
| Date                      | Rilascio, inizio della malattia, fine della prognosi                        | XSD                                   |
| Diagnosi                  | Codice ICD-9-CM e/o descrizione (al più 200 caratteri)                      | XSD, `codiceDiagnosi`, `noteDiagnosi` |
| Giornata lavorata, trauma | Sì o no                                                                     | XSD                                   |
| Agevolazioni              | Terapia salvavita (T), causa di servizio (C), invalidità riconosciuta (I)   | XSD, `agevolazioni`                   |
| Residenza                 | Via, civico («SNC» se manca), CAP, comune e provincia (o codice catastale)  | XSD, `indirizzo`                      |
| Reperibilità              | Nominativo presso l'abitazione e indirizzo, solo se diversi dalla residenza | XSD, `reperibilita`; allegato A       |
| Regione e ASL del medico  | Codici dell'elenco del Ministero: la regione dello studio, l'ASL del medico | XSD, `codiceRegione`, `codiceAsl`     |

Giornata lavorata, trauma e agevolazioni, che Simone e la Dr.ssa Rocca avevano chiesto, sono verificati sullo schema XSD (D91) e sulla circolare n. 113/2013. Entrano nei requisiti con queste fonti.

**Nel modulo, accanto ai campi** (D325):

- **giorno prima della visita** (circolare n. 92/2026). L'INPS riconosce anche il giorno prima, con visita domiciliare o ambulatoriale, se non è un sabato, una domenica o un festivo infrasettimanale. Se il lavoratore si dichiara ammalato da più di un giorno prima, la malattia vale dal rilascio. Il pronto soccorso la circolare non lo tratta. È un avviso, non un controllo: la data la dichiara il lavoratore e il riconoscimento lo decide l'INPS. I festivi infrasettimanali l'avviso li nomina, non li calcola;
- **evento traumatico**: serve all'INPS per valutare un'azione verso eventuali terzi responsabili (articolo 42 della legge 183/2010, dalla guida);
- **agevolazioni**: esonerano dalle fasce di reperibilità; la causa di servizio vale solo per alcune categorie di dipendenti pubblici, non per i privati (guida e FAQ).

## Controlli prima dell'invio

Il programma ripete i controlli formali dell'INPS, con i suoi codici. L'errore si vede subito, non dopo uno scarto:

| Codice  | Controllo                                                                           |
| ------- | ----------------------------------------------------------------------------------- |
| 26      | Data di rilascio: oggi o ieri                                                       |
| 23, 24  | Inizio non dopo il rilascio; fine non prima del rilascio                            |
| 25      | Fine entro tre mesi solari dal rilascio                                             |
| 1003    | Giornata lavorata: la malattia comincia il giorno della visita                      |
| 1004    | Giornata lavorata: la fine della prognosi va dopo il giorno della visita            |
| 1007    | Lavoratore di almeno 16 anni                                                        |
| 43      | Codice diagnosi nel formato ICD-9-CM dello schema                                   |
| 421–437 | Residenza: via, civico, comune, provincia o codice catastale, CAP                   |
| 461–491 | Reperibilità: gli stessi controlli, più il nominativo (2–24 lettere, senza accenti) |
| 221–223 | Codici della regione dello studio e dell'ASL del medico                             |
| 233     | Codice fiscale del medico nel profilo                                               |

Restano dell'INPS le verifiche che richiedono i suoi archivi: codice fiscale del lavoratore e anagrafica, codice catastale, posizione del medico.

## Ciclo

`bozza → in invio → inviato`, oppure `errore`. Poi:

- **errore**:
  - rifiuto dell'INPS: si corregge e si rimanda;
  - INPS non raggiungibile o nessuna risposta in tempo: si riprova;
  - rifiuto per l'accesso: si sistemano le credenziali e si rimanda così com'è;
- **in invio, senza risposta** (D233): se il servizio si ferma proprio mentre aspetta l'INPS, il certificato resta «in invio». Dopo 15 minuti la sua scheda lo dice e il medico segna l'esito chiesto all'INPS (`POST /api/certificati/:id/esito-invio`). «Non è arrivato»: torna da inviare, come quando l'INPS non risponde. «È arrivato»: con il protocollo dato dall'INPS (lettere e cifre: nelle specifiche del Sistema TS, versione 3.2, `idCertificato` è una stringa senza formato, da completare con le specifiche di collaudo, D259); come data di ricezione vale l'ora in cui era partito l'invio, e copia e attestato si stampano come sempre. L'esito resta in `certificate_submission` con l'ambiente «manuale»; una risposta tardiva del servizio di prima resta lì e non cambia più il certificato;
- **errore → su carta** (D325), quando la trasmissione non è possibile: sezione «Certificato su carta»;
- **inviato → annullato**, solo entro il giorno successivo alla data di rilascio (3.4). L'INPS restituisce l'identificativo dell'annullamento;
- **inviato → rettificato**, solo entro la fine della prognosi e solo per anticiparla (3.3). Nasce un certificato nuovo con un protocollo nuovo; la sua copia riporta «Rettifica del certificato protocollo …». Il vecchio non vale più e non si stampa;
- **continuazione** di un certificato inviato o su carta: una bozza nuova di tipo C, dal giorno dopo la fine della prognosi, con gli stessi dati.

Ogni chiamata all'INPS, riuscita o no, resta in `certificate_submission` con richiesta (senza credenziali), risposta ed esito. La tabella non si modifica.

**In Oggi** (D324), nel riquadro «Da fare», il conto «Certificati di malattia da inviare all'INPS»: quelli in errore e quelli «in invio» senza risposta da più di 15 minuti, negli archivi dove l'utente firma i certificati. Il conto porta all'elenco più sotto, con il fuoco sul titolo; il nome del paziente porta ai suoi certificati, dove si riprova, si corregge, si segna l'esito o si rilascia su carta. Nell'elenco ci sono il paziente, la data di rilascio e «invio non riuscito» o «invio senza risposta», senza la diagnosi. Un certificato rilasciato su carta esce dall'elenco. Dopo un guasto i certificati non arrivati si ritrovano tutti insieme, non solo paziente per paziente (procedura delle emergenze, `docs/procedure/emergenze.md`). La segreteria e l'amministratore non hanno il conto.

## Certificato su carta

La guida dell'INPS (passo 3) riconosce il certificato su carta «nell'ipotesi eccezionale in cui il medico non ha potuto redigere il certificato telematico». Il programma lo rilascia solo dopo un invio non riuscito per la trasmissione (`POST /api/certificati/:id/cartaceo`, D325):

- **quando**:
  - servizio dell'INPS non raggiungibile;
  - credenziali rifiutate;
  - invio senza risposta, solo dopo che il medico ha chiesto all'INPS e ha segnato che il certificato non è arrivato: potrebbe essere arrivato, e un certificato su carta in più sarebbe un doppione. La risposta dell'INPS resta in `certificate_submission`, come l'esito segnato a mano.
- **Quando no**:
  - un certificato rifiutato dall'INPS per i dati si corregge e si rimanda;
  - una bozza si prova prima a inviare.
- **I controlli** sono quelli dell'invio, con i codici dell'INPS: su carta valgono gli stessi dati.
- **Il motivo** lo scrive il medico: la pagina propone l'errore dell'ultimo invio.
- **Due stampe**, con l'intestazione del medico (o dello studio) com'era al rilascio, i dati dell'articolo 8 del DPCM 26 marzo 2008 e lo spazio per firma e timbro:
  - **certificato per l'INPS**, con la diagnosi (codice, descrizione del codice e note) e il motivo del rilascio su carta;
  - **attestato per il datore di lavoro**, senza diagnosi e senza motivo.
- **Le agevolazioni** si attestano per esteso sulla stampa, come chiedono le FAQ: il medico attesta la condizione segnata, ai fini dell'esclusione dall'obbligo di reperibilità.
- **Le istruzioni per il lavoratore** sono in fondo a ciascuna stampa e nella pagina, con la fonte:
  - il certificato va all'INPS, consegnato o per raccomandata con ricevuta di ritorno, entro due giorni dal rilascio, se il lavoratore è assicurato all'INPS per la malattia;
  - l'attestato va al datore di lavoro entro due giorni;
  - il lavoratore comunica sempre il corretto indirizzo di reperibilità;
  - per i dipendenti pubblici, i controlli li fanno le amministrazioni.
- **Dopo**, il certificato non si trasmette più: per le FAQ «un certificato cartaceo si può correggere solo in modalità cartacea».
  - **Rettifica su carta** (`POST /api/certificati/:id/rettifica-cartacea`), come la rettifica telematica: entro la fine della prognosi e solo per anticiparla. Nasce un certificato su carta nuovo, da stampare, firmare e timbrare, che dice quale rettifica.
  - **Annullamento solo nel programma**, entro il giorno successivo al rilascio: all'INPS non era mai arrivato.
  - **Continuazione** come per un certificato inviato.
- **Consegna solo su carta**, firmato e timbrato: niente email né SMS. «Consegnato su carta» si segna come per la copia e l'attestato.
- **Nel database**, lo stato `paper` con quando, chi e perché (`paper_issued_at`, `paper_issued_by`, `paper_reason`); un vincolo li vuole tutti e tre.

## Copia e attestato

- **Fac-simile del DM 18/4/2012**: la copia per il lavoratore (allegato A) e l'attestato (allegato B) ne seguono voci e ordine:
  - PUC e data della visita;
  - ruolo del medico («Opera nel ruolo di»);
  - codici della regione e dell'ASL del medico;
  - codice della struttura, vuoto per il medico di famiglia;
  - giornata lavorata e pronto soccorso.
- **Copia per il lavoratore**: tutti i dati inviati, compresa la diagnosi, con «DataRicezione» e «IdCertificato» (disciplinare, 6).
- **Attestato**: senza la diagnosi, ma con visita, evento traumatico e agevolazioni, come nel fac-simile.
- **Niente luogo**: il fac-simile del 2012 non ce l'ha (D106 superata, D325).
- **Due cose non vengono dal fac-simile del 2012**:
  - il titolo della reperibilità, che nell'immagine della Gazzetta è tagliato dopo «riportati» ed è finito con «sopra)» del fac-simile del 2010;
  - lo spazio in «26 marzo 2008» nella dicitura in fondo, che nella Gazzetta manca.
- **Stessa copia a ogni stampa**: i dati del lavoratore e del medico si fissano all'invio, quindi la copia resta identica anche se poi cambia l'anagrafica.
- **Si stampano solo** i certificati inviati e validi, e quelli su carta, con le loro due stampe.

## Consegne

| Canale                    | Che cosa                                                                                                        | Fonte                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Stampa                    | Copia e attestato, da consegnare al lavoratore                                                                  | DM, art. 3.2; disciplinare, 6                                        |
| Email al lavoratore       | Copia e attestato in PDF; nel testo nessun dato clinico                                                         | Disciplinare, 4.2                                                    |
| SMS al lavoratore         | Il solo numero di protocollo (PUC), con cui vede l'attestato sul sito dell'INPS                                 | Disciplinare del 2012, 4.2; guida, passo 1                           |
| Email al datore di lavoro | Protocollo con nome e cognome del lavoratore, come nell'attestato, se il lavoratore lo chiede; mai dati clinici | D88, D108; allegato B del 2012; l'attestato lo dà l'INPS (3.5 e 3.6) |
| Su carta                  | Certificato su carta per l'INPS e attestato, firmati e timbrati; niente email né SMS                            | Guida, passo 3; FAQ (D325)                                           |

Ogni consegna resta in `certificate_delivery`, che non si modifica. Email e SMS passano dal simulatore (regola 7). L'SMS con i dati dell'attestato era del disciplinare del 2010; quello del 2012 non l'ha più (D325). Aprire il PDF di copia o attestato non è una consegna (audit D259): resta nel registro degli accessi (`stampa_certificato`), e la consegna su carta la segna chi ha dato il foglio al lavoratore, con «Consegnato su carta» (`POST /api/certificati/:id/consegna-carta`, esito «consegnato»). Le stampe registrate prima all'apertura del PDF restano con l'esito «stampato».

## Chi fa che cosa

- Solo il medico (titolare, sostituto, collega autorizzato) vede, prepara, invia, rilascia su carta e consegna i certificati, perché contengono la diagnosi. La segreteria no, e il tentativo resta nel registro degli accessi.
- Si usano le credenziali del Sistema TS del medico che firma (D100). Per i certificati non serve il codice di sessione: nelle fonti lette il secondo fattore non c'è (D102).

## Prove

- `apps/api/test/certificati.test.ts`, 23 prove:
  - solo il medico;
  - bozza dalla residenza;
  - controlli con i codici;
  - invio con protocollo;
  - credenziali e sostituto;
  - errori e nuovi invii;
  - contenuto della copia e dell'attestato, letto dal PDF;
  - copia identica dopo un cambio di anagrafica;
  - continuazione, rettifica, consegne, annullamento;
  - su carta: quando sì e quando no, dopo un invio senza risposta, le due stampe, consegna, rettifica, annullamento e continuazione, il vincolo del database;
  - tabelle non modificabili.
- `apps/api/test/certificato-cartaceo-pdf.test.ts`: impaginazione su carta, con firma e timbro sulla pagina dei dati, le istruzioni tutte insieme, la data di Roma, e intestazioni da 0 a 16 righe.
- `apps/api/test/certificato-interrotto.test.ts`: l'invio rimasto senza risposta (D233) e la coda in Oggi (D324), con i 15 minuti, l'errore, l'uscita dalla coda dopo l'invio e chi la vede.
- Dominio (`packages/domain/test/certificato-malattia.test.ts`): controlli, codici, indirizzo, ciclo con tutte le transizioni, anche su carta, e l'avviso sul giorno prima della visita.
- Interfaccia (`apps/web/test/certificato-modulo.test.tsx`, `apps/web/test/certificato-cartaceo.test.tsx`): ruolo, avvisi e aiuti del modulo; su carta il motivo proposto, la conferma dell'INPS dopo un invio senza risposta, le istruzioni per il lavoratore, niente email né SMS.
- Nel browser: compilazione, controllo, invio, copia in PDF, continuazione, con axe, bersagli di 44 px e tablet; in Oggi il conto dei certificati da inviare, che porta all'elenco con il fuoco sul titolo, e il nome che porta alla cartella (D324); il rilascio su carta dopo un invio non riuscito, con le due stampe (D325). Nella dimostrazione, dopo «Non è arrivato», la carta proposta accanto al nuovo invio.

## Da completare, non provato

- **Adattatore vero** (SOAP, PIN cifrato), da costruire con il kit e le credenziali di collaudo del Sistema TS.
- **Esito incerto**: non si sa ancora se l'INPS rifiuta un certificato doppio. Il servizio di ricerca (RicercaMalattia) è da usare con l'adattatore vero (D107).
- **ICD-10-IM dal 1/1/2027**: da quando lo accetta l'INPS (domanda già nei requisiti).
- **Email al datore di lavoro con nome e cognome** (D108): da confermare con il consulente privacy.
- **Su carta, che cosa non si fa**: il programma non manda il certificato su carta all'INPS (lo fa il lavoratore) e non lo segue dopo.
- **Dipendenti pubblici, DM 206/2017** (citato dalla guida): con il medico che ha redatto il certificato assente o impedito, il lavoratore può chiedere a un altro medico un certificato che rettifica la prognosi. Il programma non lo prevede: da verificare con le specifiche del Sistema TS e con l'adattatore vero.
- **Prove dal vero**: stampa su carta, firma e timbro, consegna reale di email e SMS non provate.
