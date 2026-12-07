# Diagnosi ICD-10-IM (D311)

**Stato.** Il programma sa importare l'elenco sistematico ICD-10-IM e la tabella di transcodifica del Ministero della Salute, cercare fra i codici validi a una data e codificare un problema in ICD-10-IM. Con il problema c'è il codice ICD-9-CM che il medico sceglie per le uscite che vogliono ancora ICD-9-CM. **I dati veri non sono nel programma né nella dimostrazione.** I file del Ministero hanno la licenza CC BY-NC-ND 4.0, e il loro uso in un prodotto commerciale è una domanda per la fermata. Nel sito d'esempio e nella dimostrazione ci sono righe inventate, venti nell'elenco e nove nella tabella: i codici sono quelli della classificazione dell'OMS, i titoli li abbiamo scritti noi.

## Che cosa dicono le fonti

- **DM 23/10/2025** (GU n. 286 del 10/12/2025):
  - dal 1/1/2027 ICD-10-IM e CIPI, nella versione 2025, si usano per la SDO e per gli altri flussi informativi nazionali; sostituiscono ICD-9-CM in tutti i sistemi informativi sanitari, nazionali, regionali, aziendali e territoriali (art. 1);
  - il Ministero le rende disponibili sul suo portale almeno 30 giorni prima (art. 1, c. 3);
  - si aggiornano almeno ogni due anni, con un decreto (art. 2);
  - nel 2026 c'è una sperimentazione (art. 3);
  - ci sono schemi di transcodifica nei due sensi fra ICD-9-CM e ICD-10-IM (art. 4).
- **Pagina «La classificazione delle diagnosi ICD-10-IM»** del Ministero, aggiornata il 13/02/2026:
  - la versione «gamma» è un prototipo per la sperimentazione, usato solo nel 2026;
  - la versione finale «Delta» entra in uso dal 1/1/2027;
  - per gli usi ufficiali nei flussi NSIS vale ICD-9-CM per tutto il 2026;
  - per usare bene ICD-10-IM servono i volumi 2 e 3 dell'ICD-10 dell'OMS (manuale di istruzioni e indice alfabetico), sul Portale italiano delle classificazioni sanitarie.
- **Pagina «Documentazione tecnica»**, aggiornata il 04/06/2026:
  - elenco sistematico e tabella di transcodifica della versione gamma 2.2 (XLSX), con le patch dalla 2.1;
  - la CIPI;
  - l'archivio della versione 2.1;
  - la guida alle patch e il protocollo di sperimentazione 4.0.
- **Licenza**, scritta in testa ai file: «Il contenuto del presente documento è di proprietà esclusiva del Ministero della Salute e della Regione Autonoma Friuli Venezia Giulia, titolari del relativo diritto d'autore. Il presente documento è distribuito con licenza CC BY-NC-ND 4.0», con la citazione da usare.
- **Dove serve ancora ICD-9-CM**:
  - il Profilo Sanitario Sintetico: lo schematron 4.0 accetta per i problemi solo ICD-9-CM (`2.16.840.1.113883.6.103`);
  - il certificato di malattia: l'INPS vuole la «Codifica ICD9_CM - 2007» (DM 18/4/2012, disciplinare tecnico);
  - il SIAP (specifiche 1.3, `docs/siap.md`): le patologie croniche dell'assistito vogliono ICD-9-CM, mentre il problema del contatto ammette ICD-9-CM o ICD-10-IM.

  Per il Profilo e per il certificato non risultano ancora specifiche nuove.

Le pagine sono state lette l'1/12/2026 con un servizio che legge le pagine web, perché il sito del Ministero blocca lo scaricamento da questo ambiente. Lo stesso servizio ha letto le intestazioni dei file e le prime righe; i file interi non sono stati scaricati.

## I file e le colonne

`sync/` prende dalla pagina «Documentazione tecnica» solo i due file interi: non le patch, la CIPI e l'archivio. Le chiavi dei file sono `ElencoSist_ICD10IM_v.Gamma2.2.xlsx` e `TabellaTranscod_ICD9CM-ICD10IM_v.Gamma2.2.xlsx`. La versione finale avrà un nome nuovo ed entrerà come versione nuova della stessa serie. Se il nome cambia forma, il giro non trova i file e il rapporto lo dice.

**Elenco sistematico** (gamma 2.2), colonne lette l'1/12/2026: PATCH, STATUS, Identificativo, Codice, Titolo, Tipo, Padre, Dettaglio IM, Codice Terminale, Codice Daga, Codice Asterisco, Definizioni, Inclusioni, Esclusioni, Codici associati, Note generali, Suggerimenti, Modificatori, Transcodifica ICD-9-CM, Periodo di validità.

| Colonna                               | Nel programma                                             |
| ------------------------------------- | --------------------------------------------------------- |
| Identificativo                        | una riga, con la sua versione                             |
| Codice                                | capitolo (I, II…), blocco (A00-A09) o codice (A00, A00.0) |
| Titolo                                | titolo                                                    |
| Tipo                                  | chapter, block, cat 3…cat 6                               |
| Padre                                 | il codice sopra; per i capitoli, l'intervallo dei codici  |
| Codice Terminale «0 = no 1 = si»      | sì o no: si usa per codificare                            |
| Codice Daga «0 = no daga 1 = … 2 = …» | no, esplicita, possibile                                  |
| Codice Asterisco «0 = no … 1 = si …»  | sì o no                                                   |
| Inclusioni, Esclusioni, Note generali | testi                                                     |
| Periodo di validità «(Per la SDO: …)» | due date: da quando a quando vale la riga                 |

Le altre colonne non servono al medico di famiglia e non si leggono. Mappare meno colonne rende l'importazione più robusta: una colonna mappata che manca la ferma. La colonna «Transcodifica ICD-9-CM» dell'elenco non si usa: la transcodifica viene dalla sua tabella.

**Tabella di transcodifica**: una riga per coppia di codici e periodo, molti a molti. Colonne: Codice Identificativo (i due codici e il giorno d'inizio), Codice ICD-9-CM, Titolo ICD-9-CM, Codice ICD-10-IM, Titolo ICD-10-IM, Data di validità. Il codice ICD-10-IM porta la croce o l'asterisco della doppia classificazione quando c'è (A18.11†, H13.8*).

Le intestazioni con la versione o la spiegazione nel nome si riconoscono con l'asterisco della mappatura: «Codice ICD-10-IM, versione Gamma 2.1 potenziata» e «CodiceICD-10-IM,versioneGamma2.1» valgono entrambe per `Codice ICD-10-IM*`. Due colonne che rispondono alla stessa intestazione fermano l'importazione, invece di sceglierne una a caso. **Da confermare al primo giro**: le intestazioni del file intero della tabella sono state lette da un lettore automatico e non sono sicure. Se non tornano, l'importazione si ferma con il nome della colonna che manca.

## Che cosa fa il programma

- **Versione in uso.** Vale dal primo giorno di validità delle sue righe, non dal giorno dello scaricamento («periodo»). Così la versione finale, se arriva prima del 2027, non copre la versione gamma fino al 31/12/2026.
- **Righe a una data.** Contano solo le righe il cui periodo comprende quella data, come vuole la colonna per la SDO.
- **Controlli all'importazione.** Ogni riga una volta sola, e per lo stesso codice periodi che non si sovrappongono: altrimenti a una data varrebbero due righe. Il padre non si controlla: è il file ufficiale, e scartare una riga per un padre fuori posto toglierebbe un codice buono.
- **Ricerca**, come per ICD-9-CM:
  - per parole in qualunque ordine o per codice, con o senza punto;
  - i titoli dei padri, blocco e capitolo compresi, danno il senso ai titoli brevi;
  - capitoli e blocchi non sono risultati;
  - un codice non terminale porta ai sottocodici;
  - la croce e l'asterisco si dicono a parole.

  Cerca nella classificazione, non suggerisce diagnosi (regola 3).

- **Problema in cartella.**
  - Il medico sceglie la classificazione: ICD-9-CM o ICD-10-IM. La scelta compare quando l'elenco ICD-10-IM è in uso alla data della voce.
  - Per difetto il programma propone ICD-10-IM dal 1/1/2027 e ICD-9-CM prima.
  - Con ICD-10-IM, sotto il codice compaiono i codici ICD-9-CM che la tabella di transcodifica gli collega, ognuno con «Usa». Il codice ICD-9-CM per il Profilo e i certificati lo sceglie il medico, anche quando la tabella ne dà uno solo, oppure lo cerca nel catalogo ICD-9-CM.
- **Uscite.**
  - Il Profilo Sanitario Sintetico prende il codice ICD-9-CM scelto. Un problema in ICD-10-IM senza quel codice non entra nel Profilo, con il motivo.
  - Il contatto del SIAP prende per ora lo stesso codice ICD-9-CM, come i problemi in ICD-9-CM (D291). Il tracciato ammetterebbe anche il codice ICD-10-IM: quale mandare si decide con il modulo d'invio, insieme al CSI. Un codice come V70.0 esiste in tutte e due le classificazioni con significati diversi, e il confronto del SIAP non dice come il tracciato distingue la classificazione.
  - Il certificato di malattia ha la sua diagnosi in ICD-9-CM, come prima.
- **Cronologia, esportazione e reimportazione** conservano la classificazione e il codice scelto.

## Che cosa non c'è e che cosa non è stato provato

- I file veri non sono stati importati: il sito del Ministero blocca questo ambiente, e la licenza è da chiarire.
- La CIPI, la classificazione delle procedure: il medico di famiglia scrive le procedure con il dizionario ICD-9-CM del Profilo (D309).
- La ricodifica dei problemi già scritti in ICD-9-CM, con la tabella nel verso opposto: il programma la sa leggere, ma non c'è ancora la pagina.
- L'anamnesi familiare e la diagnosi che ha motivato un intervento restano in ICD-9-CM, come le vuole il Profilo.
- I volumi 2 e 3 dell'OMS non sono nel programma.

## Domande per la fermata

1. **Licenza.** I file sono CC BY-NC-ND 4.0, cioè senza uso commerciale e senza opere derivate. Per usarli nel programma serve un permesso del Ministero e della Regione Friuli Venezia Giulia, oppure il parere di un avvocato sull'uso per gli obblighi del DM. Fino ad allora i dati veri restano fuori.
2. **Dal 1/1/2027** il programma propone ICD-10-IM per i problemi nuovi: va bene alla Dr.ssa Rocca? Sì, risposta del 7/12/2026 (D396).
3. **Profilo e certificato di malattia**: da quando accettano ICD-10-IM (domanda già nei requisiti). Per il SIAP, la domanda va al CSI con il modulo d'invio.
