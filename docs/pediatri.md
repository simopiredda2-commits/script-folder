# Pediatri di libera scelta: ricognizione (D485)

Ricognizione del 12/12/2026, chiesta da Simone: quanto costa portare il programma ai pediatri di libera scelta (PLS). Il programma non cambia. Qui ci sono le fonti lette, che cosa ne viene per il programma, che cosa nel codice è pensato solo per il medico di famiglia, la stima per blocchi e le domande per la fermata. I requisiti (`docs/requisiti.md`) non parlano di pediatri: prima dei blocchi serve la loro parte per il pediatra.

## Fonti lette

| Atto                                                                                                                                                 | Dove                                                                                                                                          | Dimensione                            | SHA-256                                                            | Come si è letto                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accordo collettivo nazionale dei PLS, triennio 2022-2024: intesa della Conferenza Stato-Regioni del 18/3/2026, Rep. Atti n. 28/CSR (codice 26A01507) | Supplemento ordinario n. 11 alla Gazzetta Ufficiale n. 72 del 27/3/2026, `https://www.gazzettaufficiale.it/eli/gu/2026/03/27/72/so/11/sg/pdf` | 23.755.100 byte, 112 pagine           | `b398c243583714a9049fd952691d0af67f464899445d5e1b52f92065daca02b7` | Pagine scansionate, lette con l'OCR (tesseract, italiano): i passi citati sono ricontrollati sul testo                                                                                                |
| Accordo integrativo regionale dei PLS del Piemonte: DGR del 2/2/2026, n. 14-2195 (preintesa del 28/11/2025)                                          | `https://www.regione.piemonte.it/governo/bollettino/abbonati/2026/05/attach/dgr_02195_1050_02022026.pdf`                                      | 979.672 byte, 34 pagine               | `d16c4304b28db1af6f9113d7dbc4510c060e1e267ebd7393a2501357e24128da` | Testo del PDF                                                                                                                                                                                         |
| D.Lgs. 151/2001, art. 47 (congedo per la malattia del figlio), in vigore dall'1/1/2026                                                               | Dati aperti di Normattiva (`dettaglio-atto-urn`, `urn:nir:stato:decreto.legislativo:2001-03-26;151~art47`)                                    | 7.634 byte (risposta)                 | `9fe40f5088033848e1b5391fa07d35e3848da8058938907b477eeab01f1ae24d` | Risposta in JSON                                                                                                                                                                                      |
| Politica dell'OMS su diritti, licenze e permessi                                                                                                     | `https://www.who.int/about/policies/publishing/copyright`                                                                                     | pagina                                | —                                                                  | Letta il 12/12/2026                                                                                                                                                                                   |
| Curve di crescita dell'OMS: Child Growth Standards (0-5 anni, 2006) e Growth Reference (5-19 anni, 2007)                                             | `https://www.who.int/tools/child-growth-standards/standards`, `https://www.who.int/tools/growth-reference-data-for-5to19-years`               | tabelle in Excel e PDF, non scaricate | —                                                                  | Pagine lette il 12/12/2026                                                                                                                                                                            |
| Piano nazionale di prevenzione vaccinale 2023-2025 e calendario nazionale 2026-2030                                                                  | Conferenza Stato-Regioni                                                                                                                      | —                                     | —                                                                  | Ricerca del 12/12/2026: il piano vale fino al 31/12/2026 (Rep. atti n. 243/CSR del 18/12/2025); il calendario 2026-2030 è all'ordine del giorno della Conferenza del 17/12/2026, non ancora approvato |

Le copie dei due PDF restano fuori dal repository. Gli atti hanno in fondo nomi di persone vere (firme, redazione della Gazzetta): qui non si riportano.

L'accordo del Piemonte cita l'accordo nazionale di prima («ACN/2024»): quando si fa il blocco, gli articoli e gli allegati citati si rileggono sull'accordo del 2026.

## Che cosa ne viene per il programma

### Chi assiste il pediatra

- Dalla nascita ai 6 anni il bambino sta solo col pediatra; fra 6 e 14 anni la famiglia sceglie fra pediatra e medico di famiglia (ACN, art. 36, c. 1; art. 30, c. 1). Massimale di 1000 scelte (art. 36, c. 2).
- Sceglie il genitore o il tutore legale (art. 37).
- A 14 anni l'ASL revoca la scelta d'ufficio, dopo averlo comunicato al genitore (art. 39, c. 1, lett. e). Su richiesta del genitore, se il pediatra accetta, l'assistenza continua fino ai 16 anni per una malattia cronica, una disabilità o un disagio psico-sociale documentato (art. 39, c. 2).
- Dopo la revoca il genitore può chiedere la scheda sanitaria entro due anni (art. 41, c. 5, lett. h). Per il programma è l'esportazione che c'è già.
- Il pediatra prende in carico il neonato entro il primo mese (art. 41, c. 6, lett. a). Se il neonato non ha ancora il pediatra, la prima prestazione si attesta con una dichiarazione da consegnare alla scelta (art. 40, c. 4).

### Che cosa fa (ACN, art. 41)

- Tiene la scheda sanitaria individuale informatizzata, condivisa con i pediatri dell'AFT e integrata con il sistema informativo regionale (c. 5, lett. h). Nel programma la condivisione nell'AFT c'è già, con il consenso del paziente (D161, D352). L'accordo del Piemonte chiede lo stesso collegamento fra le schede dei pediatri dell'AFT (art. 10, c. 4).
- Fa gratis questi certificati (c. 6, lett. h):
  - l'idoneità allo sport non agonistico in ambito scolastico, su richiesta della scuola (DM 24/4/2013, art. 3, lettere a e c; DM 8/8/2014);
  - la riammissione a scuola, dove è prevista;
  - il certificato per l'astensione dal lavoro del genitore per la malattia del bambino;
  - le valutazioni multidimensionali per l'assistenza domiciliare e per le strutture residenziali.

  Gli altri certificati sono a pagamento (c. 5, lett. m).

- Segnala le reazioni avverse ai vaccini (c. 5, lett. o): nel programma c'è già il collegamento alla farmacovigilanza (D202).
- Partecipa al piano vaccinale (c. 6, lett. f).
- Scrive il piano di assistenza individuale (PAI) dei bambini con malattie croniche (c. 6, lett. g).
- Fa i bilanci di salute (c. 6, lett. j) e gli screening dei programmi regionali (c. 6, lett. k).
- Debito informativo (art. 6): sistema informativo nazionale, Sistema TS con la ricetta elettronica e dematerializzata, Fascicolo, flusso della Regione.
- Prescrive come il medico di famiglia, con il quesito o il sospetto diagnostico (art. 42). Senza la sua richiesta si accede, fra l'altro, alla neuropsichiatria infantile (art. 42, c. 5).
- Fa visite occasionali ai bambini fuori dal loro ambito, con la ricetta del SSN e la residenza del paziente (art. 43).

### Bilanci di salute

- **Accordo nazionale, allegato 10, «Progetto salute infanzia»**: almeno sei bilanci, di cui almeno cinque fra 0 e 6 anni. Le età sono 60-90 giorni, 6 mesi, 12 mesi, 24 mesi, 3 anni e 5-6 anni, con le loro finestre. Contenuto:
  - esame fisico e misure: peso, lunghezza o altezza, circonferenza cranica;
  - valutazione psicomotoria e sensoriale; dai 24 mesi anche il linguaggio;
  - temi di educazione sanitaria;
  - stato delle vaccinazioni;
  - azioni del secondo livello: riflesso rosso, riflessi pupillari, questionario sull'udito, cover test, stereo test di Lang, podoscopia, acuità visiva.
- **Accordo del Piemonte, art. 14**: undici bilanci, i sei nazionali più cinque regionali (15-30 giorni, 7-8 mesi, 15-18 mesi con l'M-CHAT per l'autismo, 8-9 anni, 12-14 anni). Uno in più per i prematuri, al sesto mese.
  - I dati del libretto di salute si registrano e si trasferiscono all'ASL, solo per via informatica (art. 14, c. 4). Il formato non è nell'accordo: si chiede alla Regione e al CSI, con le altre domande.
  - Il compenso spetta solo per i bilanci fatti in presenza, nelle finestre d'età.
- Per il programma: i bilanci come dati del pacchetto della regione (età, finestre, contenuti, moduli), compilati dal pediatra; quelli da fare nelle scadenze di «Oggi»; il riepilogo per l'ASL, con un simulatore finché non c'è il formato.

### Prestazioni aggiuntive e assistenza ai bambini con malattie croniche

- **Allegato 7, prestazioni aggiuntive**:
  - 18 senza autorizzazione;
  - 2 con l'autorizzazione dell'ASL: Boel test e screening dell'ambliopia;
  - le vaccinazioni dei programmi regionali;
  - le prestazioni diagnostiche degli accordi regionali.

  La distinta va mandata entro il 15 del mese, con data, nome, cognome e codice fiscale, più i dati dell'autorizzazione quando serve. Nel programma il meccanismo c'è (D212, D213): serve il catalogo dei pediatri, e il modulo delle prestazioni da autorizzare oggi segue lo schema dei medici di famiglia (D443).

- **Allegato 8, assistenza domiciliare ai bambini con malattie croniche**:
  - vale per un elenco di malattie;
  - la attiva il pediatra con il Distretto;
  - a casa si compila la scheda degli accessi, pagati per accesso.
- **Allegato 9, assistenza in ambulatorio ai bambini con malattie croniche**: controlli periodici per un altro elenco di malattie.
- Nel programma il riepilogo degli accessi c'è già (D353): servono i cataloghi dei pediatri.

### Certificato per la malattia del figlio

L'art. 47, c. 3, vuole il certificato mandato all'INPS per via telematica dal medico che ha in cura il bambino, con il sistema dei certificati di malattia del 2010. Le modalità le dà un decreto del Presidente del Consiglio, da adottare entro il 30/6/2013, con il parere del Garante (c. 3-bis).

Il decreto non risulta adottato:

- il testo in vigore rimanda ancora al decreto da adottare;
- fra i pareri del Garante non c'è quello sullo schema;
- le fonti della professione parlano di certificato su carta.

Dall'1/1/2026 il congedo vale senza limiti fino ai 3 anni e per 10 giorni lavorativi all'anno dai 3 ai 14 anni (c. 1 e 2).

Per il programma: il certificato su carta con i dati che servono al genitore; l'invio telematico quando ci sarà il decreto, come si è deciso per il file XML dell'INPS (D435).

### Vaccinazioni

Il piano nazionale 2023-2025 vale fino al 31/12/2026; il calendario 2026-2030 aspetta la Conferenza Stato-Regioni del 17/12/2026. Per il programma: il calendario come dato del pacchetto della regione, dalla versione approvata; le vaccinazioni registrate in cartella, come oggi; la registrazione sulla piattaforma della Regione resta da fare (parte D di «Che cosa resta aperto»).

### Curve di crescita e confine con il dispositivo medico

- Le misure dei bilanci (peso, lunghezza o altezza, circonferenza cranica) si registrano e si vedono nel tempo, come gli esami (D368).
- Calcolare il percentile o il punteggio z dalle tabelle è un calcolo automatico che dà un'informazione per la diagnosi: resta fuori, come gli altri calcoli (D382, D383), fino alla fermata sulla revisione del regolamento (D384, D385). Fuori dal dispositivo medico resta la tabella della fonte accanto alle misure, uguale per ogni bambino, come la tabella del BMI (D390): il percentile lo legge e lo scrive il pediatra.
- Le tabelle dell'OMS si usano liberamente solo per scopi non commerciali. Per l'uso commerciale e per inserirle in un prodotto elettronico serve il permesso dell'OMS, con il modulo del sito (pagina sui permessi letta il 12/12/2026). Il modulo lo compila SCRIPT. Le carte italiane della SIEDP (Cacciari e altri, J Endocrinol Invest, 2006, da 2 a 20 anni) sono un articolo di rivista: anche lì serve il permesso di chi ne ha i diritti. Non si è cercato chi sia: prima si sceglie quali carte.
- Le dosi per peso non si calcolano (D382). Il peso più recente accanto alla prescrizione è un dato, non un calcolo.

## Che cosa nel programma è solo da medico di famiglia

| Area                        | Dove                                                                                                                                                                                                                                                                                                | Per il pediatra                                                                                                                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Qualifica del medico        | Non c'è un tipo di medico; ricetta bianca con la lettera F del Sistema TS (`apps/api/src/db/schema/users.ts`, `apps/api/src/prescriptions/white-doctor.ts`)                                                                                                                                         | La qualifica nel profilo e nello studio; la lettera del pediatra si legge nelle specifiche del Sistema TS della ricetta bianca                                                                               |
| Studio                      | Tipo di struttura del SIAP «studio di medicina generale» per difetto, codice transitorio «MM» (`apps/api/src/db/schema/studio.ts`, `apps/web/src/pages/admin/StudioSection.tsx`)                                                                                                                    | «Studio di pediatria» c'è già fra i tipi; il codice transitorio del pediatra si legge nelle specifiche del SIAP                                                                                              |
| Assistiti                   | Nessuna regola sull'età della scelta                                                                                                                                                                                                                                                                | Uscita a 14 anni con la proroga fino ai 16; genitori e tutore come chi decide; dichiarazione della prima prestazione del neonato                                                                             |
| Accordo                     | Prestazioni aggiuntive dell'accordo dei medici di famiglia (`apps/api/src/ppip/service.ts`, `apps/api/src/ppip/authorized-form.ts`, `apps/web/src/pages/PpipReportPage.tsx`); accessi a domicilio (`apps/web/src/pages/HomeVisitsReportPage.tsx`); indicatori del governo clinico per adulti (D365) | Cataloghi degli allegati 7, 8 e 9 dell'accordo dei pediatri; bilanci di salute; indicatori dell'accordo del Piemonte (art. 15: cronicità, vaccinazioni, accessi impropri al pronto soccorso, liste d'attesa) |
| Certificati                 | Malattia INPS, infortunio e malattia professionale INAIL, invalidità previdenziale SS3: per chi lavora                                                                                                                                                                                              | Si nascondono per il pediatra; nuovi: malattia del figlio, riammissione a scuola, sport non agonistico a scuola; invalidità civile dei minori da rileggere sul servizio dell'INPS                            |
| Profilo Sanitario Sintetico | Testo «lo prepara e lo firma il medico di famiglia» (`apps/web/src/pages/HealthProfilePage.tsx`)                                                                                                                                                                                                    | Il testo per il pediatra; i documenti «Territorio» del Fascicolo sono già di medici di famiglia e pediatri (`apps/api/src/db/schema/fse.ts`)                                                                 |
| Presidi                     | Rinnovo dopo la prima prescrizione dello specialista «dal medico di famiglia» (`apps/api/src/clinical/supplies.ts` e pagine)                                                                                                                                                                        | Rileggere la regola della Regione per i pediatri                                                                                                                                                             |
| Schede delle linee guida    | Soglie per adulti (per esempio l'emoglobina dell'OMS dai 15 ai 65 anni), mostrate a ogni paziente (D367)                                                                                                                                                                                            | Ai bambini le schede della loro età (l'OMS 2024 ha le soglie per i bambini) o nessuna                                                                                                                        |
| Scale                       | Catalogo per adulti (D390, D468)                                                                                                                                                                                                                                                                    | Le scale pediatriche, come l'M-CHAT, hanno i loro diritti: le aggiunge lo studio che può usarle, in «Scale dello studio» (D468)                                                                              |
| Dimostrazione               | Dati di un medico di famiglia, senza bambini, per la richiesta di Simone (`apps/api/src/db/demo.ts`, D149)                                                                                                                                                                                          | Una dimostrazione a parte con bambini inventati, se Simone la vuole                                                                                                                                          |
| Integrazioni                | SIRPED («Cartelle cliniche MMG e PLS»), AURA (manuale per medici di famiglia e pediatri), portale dell'ASL TO5 per medici di famiglia e pediatri                                                                                                                                                    | Si riusano: da controllare le parti solo per il pediatra                                                                                                                                                     |

## Stima

| Blocco                        | Che cosa                                                                                                                                        | Dipende da                                                      |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 0. Requisiti (mezzo blocco)   | La parte dei requisiti per il pediatra, in bozza, per la fermata                                                                                | Pediatra di riferimento                                         |
| 1. Qualifica e assistiti      | Tipo di medico nel profilo e nello studio, menu e funzioni per tipo; età della scelta, uscita a 14 anni con proroga, genitori e tutore; neonato | —                                                               |
| 2. Bilanci: meccanismo        | Bilanci come dati, moduli, scadenze in «Oggi», i sei dell'accordo nazionale                                                                     | —                                                               |
| 3. Bilanci: Piemonte          | Gli undici del Piemonte con il prematuro, dati del libretto, riepilogo per l'ASL con un simulatore                                              | Formato della Regione per il trasferimento                      |
| 4. Crescita                   | Misure e grafico nel tempo, tabella della fonte accanto                                                                                         | Permesso dell'OMS (o delle carte scelte); risposta alla fermata |
| 5. Vaccinazioni               | Calendario come dato del pacchetto, stato del bambino, promemoria dei bilanci e del calendario                                                  | Calendario 2026-2030 approvato                                  |
| 6. Certificati                | Malattia del figlio su carta, riammissione, sport non agonistico a scuola, certificati che non servono nascosti                                 | —                                                               |
| 7. Accordo dei pediatri       | Prestazioni aggiuntive, accessi a domicilio e controlli in ambulatorio dei bambini con malattie croniche, indicatori del Piemonte               | Regole dell'ASL dove mancano («da completare»)                  |
| 8. Integrazioni e schede      | Parti solo per il pediatra di SIRPED, AURA, Fascicolo e Sistema TS; schede delle linee guida per età                                            | —                                                               |
| 9. Dimostrazione e istruzioni | Dimostrazione con bambini inventati, «Aiuto», schermate e voci del collaudo per i pediatri                                                      | Risposta alla fermata                                           |

In tutto: nove blocchi e mezzo. Al ritmo di queste settimane sono da una a due settimane di sessioni, più le attese esterne: il permesso dell'OMS, il formato della Regione, il nuovo calendario e il controllo del pediatra.

## Domande per la fermata

1. Un programma solo, con il tipo di medico, o due prodotti separati.
2. Curve di crescita: fin dove si arriva.
3. La dimostrazione per i pediatri, con bambini inventati.
4. Quando si comincia, e chi controlla la parte pediatrica.

Le risposte sono in `docs/decisioni.md`, dopo D485.
