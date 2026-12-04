# Fascicolo Sanitario Elettronico 2.0 e Profilo Sanitario Sintetico

Documento preparato durante le tappe 9 e 10 (D110), per decidere alla fermata finale le tappe 11 (Profilo Sanitario Sintetico con un simulatore del Gateway) e 12 (condivisione tra i medici dell'AFT). Fonti lette il 18/11/2026; quello che non ho letto è scritto in fondo.

## In breve

- **Che cos'è il Profilo Sanitario Sintetico (PSS)**: il riassunto della storia clinica del paziente e della sua situazione attuale. Lo scrive e lo aggiorna il medico di famiglia. Serve a chi incontra il paziente per la prima volta, anche in emergenza (DM 7/9/2023, art. 4).
- **È già dovuto**: il decreto del 2025 sui contenuti voleva il PSS di tutti i medici di famiglia entro il 30 settembre 2025. Un programma per medici di famiglia che non lo produce non basta allo studio.
- **Che cosa contiene**: un elenco fissato dal decreto, con dati obbligatori e facoltativi. Obbligatori: allergie e reazioni avverse, patologie croniche, terapie croniche prescritte dal medico, anamnesi familiare, organi mancanti, trapianti, malformazioni. Facoltativi: peso, altezza, BMI, pressione, fattori di rischio. I dati anagrafici arrivano dall'Anagrafe nazionale degli assistiti. Tabella sotto.
- **Dati oscurati**: le voci che il paziente ha chiesto di oscurare non devono mai essere visibili ad altri tramite il PSS (art. 4, c. 3; art. 9). Il programma le segna già (D116) e le terrà fuori.
- **Come arriva nel Fascicolo**: il programma produce un documento nel formato nazionale (CDA2 di HL7 Italia), lo mette in un PDF firmato con firma PAdES e lo fa validare dal Gateway nazionale, con i certificati della regione dello studio: di test da Sogei, di produzione dai referenti di ogni Regione (D298). Poi lo manda ai servizi del Fascicolo della regione, che lo pubblicano sul Gateway: in Piemonte con la V09 (D280), dal pacchetto della regione (D297).
- **Prima di usarlo con pazienti veri**: il programma va accreditato. Sono tre fasi con Sogei, Agenas e la Regione, e ci sono impegni del fornitore (SCRIPT). È una decisione di Simone, non una cosa che posso fare io.
- **Consensi**: per consultare il Fascicolo serve il consenso del paziente, dato separatamente per finalità; la verifica la fa il Fascicolo (art. 8, c. 11). In cartella resta quello che il paziente ha espresso in studio (D115).

## Fonti lette

| Fonte                                                                                                                                                                                                               | Che cosa ne ho preso                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DM 7 settembre 2023, «Fascicolo sanitario elettronico 2.0» (GU n. 249 del 24/10/2023), sulla Gazzetta Ufficiale                                                                                                     | Art. 4 (PSS), 6 (dati a maggiore tutela), 8 (consensi), 9 (oscuramento), 11, 12 (chi alimenta il Fascicolo, entro 5 giorni), 13 (validazione e firma), 16; allegato A, paragrafo 2.7 (contenuti del PSS) e 4.1 (profili di accesso)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| DM 11 novembre 2025 (GU n. 286 del 10/12/2025)                                                                                                                                                                      | Modifica gli art. 22 (notifiche) e 27-bis (fasi: 30/6/2025, 31/12/2025, 31/3/2026) e l'allegato D; non tocca gli art. 4, 8 e 9                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| DM 27 giugno 2025, «Indicazioni attuative per la definizione dei contenuti informativi del Profilo sanitario sintetico» (GU n. 202 del 1/9/2025)                                                                    | Allegato 1: per ogni dato, obbligatorio o facoltativo, da dove può arrivare, che cosa sarà compilabile solo con i servizi dell'Ecosistema dati sanitari (EDS). La tabella è stampata con un carattere codificato: l'ho decodificata e riletta riga per riga                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Ministero della salute, repository pubblico `ministero-salute/it-fse-support` su GitHub: `README.md` e `doc/accreditamento/README.md`                                                                               | Gateway: certificati X.509 di autenticazione e di firma (Sogei), validazione dei CDA, pubblicazione; accreditamento in tre fasi                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Stesso repository, `doc/integrazione-gateway/README.md`, versione 2.26 del 30/10/2026 (tappa 11)                                                                                                                    | Servizi del Gateway (validazione, pubblicazione, sostituzione, eliminazione, stato), i due token JWT e i loro campi, gli errori (RFC 7807), le tabelle dei valori (16.3) e la correlazione tra tipo di documento e classe (16.4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Stesso repository, `doc/middleware-regionale`, `doc/faq`, `doc/esempi/CDA/PSS.xml` (tappa 11)                                                                                                                       | Una Regione può mettere un suo nodo tra il programma e il Gateway, con le stesse interfacce; si valida prima di firmare; documento PDF con il CDA dentro, firmato PAdES; esempio di PSS che passa la validazione                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Repository pubblico `ministero-salute/it-fse-catalogs`, commit `25b7b6b` (tappa 11)                                                                                                                                 | Lo schematron del PSS (versione 4.0) e i dizionari dei codici con cui il Gateway controlla i documenti. Copiati in `packages/integrations/fse-ufficiale/` (D131)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| DGR Regione Piemonte 1 dicembre 2025, n. 19-1912 (BU 49S2 del 4/12/2025) (tappa 11)                                                                                                                                 | Il Piemonte usa il Gateway nazionale centralizzato (nota della Direzione sanità del 4/7/2025 al Dipartimento per la trasformazione digitale)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| DM 7 settembre 2023, art. 20 (tappa 11)                                                                                                                                                                             | Accesso in emergenza: chi cura un paziente che non può esprimere il consenso legge per primo il PSS, mai i dati oscurati                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| CSI Piemonte, «Modulo regionale di accesso semplificato dalle CCE – Specifiche di integrazione dei servizi di accesso», LCCE--SRS-01 V13, aprile 2026 (servizi.piemonte.it), mandato da Simone il 25/11/2026 (D265) | Per aprire il Fascicolo del paziente nella pagina regionale dei medici direttamente dalla cartella: servizio SOAP 1.2 `getAuthentication` con utente, password e PIN RUPAR del medico (tutti obbligatori dalla V07), il ruolo, l'IP della postazione, l'applicazione DMAWACCE e il codice fiscale del paziente; controlla consenso e presenza nel Fascicolo e dà un token che vale una volta (non generato, già usato o scaduto: WEB_001); l'IP della postazione si traccia, non si confronta. TLS 1.2 con certificato X.509 del fornitore, accesso consentito su richiesta scritta. Descrive anche l'accesso diretto alla pagina dentro una sessione Shibboleth, senza token (6.4). Non riguarda l'invio del PSS. Costruito con un simulatore (D220) |
| Stesso documento, V03, settembre 2019 (sistemapiemonte.it), letto il 20/11/2026: superato dalla V13                                                                                                                 | Per aprire il Fascicolo del paziente nella pagina regionale dei medici direttamente dalla cartella: servizio SOAP `getAuthentication` con le credenziali RUPAR del medico, il ruolo e il codice fiscale del paziente; controlla consenso e presenza nel Fascicolo e dà un token da usare una volta nell'indirizzo della pagina; TLS 1.2 con certificato X.509 del fornitore, accesso consentito su richiesta scritta. Non riguarda l'invio del PSS. Del 2019: con l'autenticazione forte di oggi (D102, D109) va chiesto al CSI se vale ancora. Non costruito                                                                                                                                                                                         |

## Che cosa contiene il PSS e dove sta nel programma

Obbligatorietà dall'allegato 1 del DM 27/6/2025. «EDS» vuol dire: compilabile solo quando ci saranno i servizi dell'Ecosistema dati sanitari, in alcuni casi anche dopo un aggiornamento del decreto del 2023. La colonna «Nel programma oggi» è del 18/11/2026, prima della tappa 11: le sezioni che il Profilo scrive oggi sono in «Fase 1 dell'accreditamento in locale».

| Contenuto                                                                                          | Nel decreto del 2025                                                   | Nel programma oggi                                                                                           |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Cognome, nome, codice fiscale del paziente                                                         | Obbligatori                                                            | Anagrafe                                                                                                     |
| Sesso, nascita, domicilio, residenza, recapiti, ID ANPR                                            | Resi disponibili dall'Anagrafe nazionale assistiti, dal codice fiscale | Anagrafe (in parte); ANA non collegata                                                                       |
| Caregiver                                                                                          | Facoltativo                                                            | Non c'è (le deleghe sono un'altra cosa)                                                                      |
| Cognome, nome, codice fiscale, telefono, email e PEC del medico                                    | Obbligatori                                                            | Codice fiscale sì; telefono, email e PEC del medico da aggiungere                                            |
| Capacità motoria                                                                                   | Alla prima compilazione, poi se cambia                                 | Non c'è                                                                                                      |
| Attuale situazione clinica                                                                         | Obbligatoria, limitatamente alle patologie croniche                    | Problemi; manca l'indicazione «cronico»                                                                      |
| Organi mancanti, trapianti, rilevanti malformazioni                                                | Obbligatori                                                            | Non ci sono come voci a sé                                                                                   |
| Reazioni avverse a farmaci o alimenti                                                              | Obbligatorie, alla prima compilazione e poi aggiornate                 | Allergie e reazioni (solo «da farmaco» sì o no)                                                              |
| Allergie cutanee, respiratorie o sistemiche                                                        | Obbligatorie                                                           | Allergie, senza il tipo                                                                                      |
| Allergie a veleno di imenotteri                                                                    | Obbligatorie                                                           | Allergie, senza il tipo                                                                                      |
| Protesi e impianti permanenti                                                                      | Alla prima compilazione, se osservati                                  | Non ci sono                                                                                                  |
| Ausili                                                                                             | Facoltativi                                                            | Presidi (in parte)                                                                                           |
| Terapie croniche, con attenzione a TAO e insulina                                                  | Obbligatorie, limitatamente a quelle prescritte dal medico di famiglia | Terapie croniche                                                                                             |
| Anamnesi familiare                                                                                 | Obbligatoria                                                           | Anamnesi, sezione familiare                                                                                  |
| Fattori di rischio (fumo, alcol, sostanze)                                                         | Facoltativi                                                            | Stili di vita                                                                                                |
| Patologie in atto, codificate                                                                      | Obbligatorie, limitatamente alle croniche                              | Problemi in ICD-9-CM; manca «cronico». Dal D311 anche in ICD-10-IM, con il codice ICD-9-CM scelto dal medico |
| Altezza, peso, BMI, ultima pressione                                                               | Facoltativi                                                            | Parametri                                                                                                    |
| Esenzioni per patologia                                                                            | Dall'Anagrafe nazionale assistiti                                      | Esenzioni                                                                                                    |
| Tutte le terapie in atto, vaccinazioni, gravidanze e parti                                         | EDS                                                                    | Terapie sì; vaccinazioni e gravidanze nel modello, non nell'interfaccia                                      |
| Donazione degli organi, ADI, ADP, reti di patologia, piani di cura, trattamenti, visite e ricoveri | Aggiornamento del decreto ed EDS                                       | Non ci sono                                                                                                  |

Il BMI è tra i dati facoltativi del PSS: è un dato in più per la domanda della fermata su BMI scritto o calcolato (D113).

Le note di allergie, vaccinazioni e reti di patologia entrano nel Profilo come commento, senza i segni dell'evidenza che il medico mette nel testo (`**…**`, `==…==`, D315): nel documento vanno solo le parole. Il cambio tocca `compose.ts`, coperto dall'impronta dei moduli: il rilascio 0.8.0 non è equivalente alla 0.7.0.

## Come arriva nel Fascicolo

1. **Compilazione**: il programma propone i dati dalla cartella, senza le voci oscurate; il medico li controlla e li completa. Il decreto del 2025 prevede anche un servizio nazionale di supporto alla compilazione (EDS), «previa verifica da parte del medico».
2. **Documento**: CDA2 secondo le specifiche HL7 Italia, controllato con gli schematron e i dizionari pubblicati dal Ministero; inserito in un PDF e firmato in formato PAdES.
3. **Validazione e pubblicazione al Gateway**: il servizio `/v1/documents/validation`, poi la pubblicazione. Si autentica con un token JWT e una firma del token, con certificati X.509 di autenticazione e di firma: quelli di test li rilascia Sogei, quelli di produzione i referenti di ogni Regione (D298).
4. **Indicizzazione**: il documento è registrato tramite INI (art. 13, c. 3). La Regione o l'ASL è titolare della conservazione del PSS (art. 4, c. 5).
5. **Aggiornamenti**: il medico lo aggiorna quando cambia qualcosa. Se il paziente cambia medico, il nuovo ne scrive uno nuovo e i precedenti restano consultabili (art. 4, c. 6 e 7).

## Accreditamento del programma

Dal processo pubblicato dal Ministero (`doc/accreditamento/README.md`):

1. **Accreditamento** negli ambienti di test del fornitore, con certificati di test chiesti a Sogei, solo con i codici fiscali fittizi della lista del Ministero. Si controllano: CDA conformi a HL7 Italia, schematron e dizionari; firma PAdES; chiamata giusta del servizio di validazione. Richiesta con il modulo di Agenas e una dichiarazione di presa di responsabilità del fornitore; esiti in un repository del Ministero; valuta Sogei.
2. **Verifica tecnica** presso la Regione o l'Azienda, a loro discrezione.
3. **Produzione** con un periodo di monitoraggio.

Sono passi esterni e con impegni di SCRIPT come fornitore: li decide e li fa Simone.

Letti il 26/11/2026 (`docs/avanzamento.md`, «Che cosa dicono già i documenti pubblici»):

- **Lista nazionale dei casi di prova**: nel repository `it-fse-accreditamento-v2`, che sostituisce il precedente. Il 26/11/2026 era alla versione 9.0.0 del 19/03/2026, con i casi 444 e 476 per il PSS. Riletta il 1/12/2026 (D305): la checklist è la 9.1.1 (commit `0e7b35b` del 30/11/2026) e il caso 444 non c'è più. Per il PSS il caso obbligatorio è il 476, dalla versione 8.2.7 del 4/12/2025 (tabella delle versioni nel README).
- **Certificati di produzione per una cartella dei medici** (linee guida regionali V05 §4):
  - il fornitore lo inseriscono gli amministratori regionali nella console «Provisioning» del Ministero;
  - il responsabile dei certificati del fornitore entra con SPID o CIE e genera la coppia di certificati;
  - per un programma in cloud c'è un certificato unico, con il codice fiscale della società.
- **Autocertificazione con i servizi della Regione**:
  - per PSS, BdS e PCP, FSE--PRJ-01-V01 §2: mail a supporto.fse@csi.it, kit del CSI, piano V04, report V02, «Valutazione finale», verifica insieme a CSI e Regione;
  - per il modulo di accesso semplificato, LCCE V13 §8: in produzione serve un certificato della società per l'autenticazione del client, di un'autorità accreditata da AgID.

### Che cosa hanno detto Sogei e il repository dell'accreditamento (26/11/2026)

Fonti:

- la risposta di Sogei (fse_support) a Simone, email del 26/11/2026: resta a Simone, non entra nel repository;
- `ministero-salute/it-fse-accreditamento-v2`, `README.md` del ramo main, 10.556 byte, SHA-256 `8af2203a1feed6ffe2877ec8c7e751938c5b57066ae7c7b38b0713d639d07bca` (`docs/provenienze.md`), riletto il 26/11/2026 sulla copia con la stessa impronta;
- `ministero-salute/it-fse-support`, `README.md`, «Richiesta certificati x509», 3.437 byte, SHA-256 `7e68eebf681f53b92cbe48fbb1c55cb17398485fc7e41f417c509e910aa0e58b`.

**Certificati del Gateway** (Sogei):

- **di test**: Sogei li dà solo a fornitori che sono già società costituite. Arriveranno dopo la costituzione di SCRIPT, chiesti con le due CSR (una per l'autenticazione, una per la firma) mandate per email, come dice «Richiesta certificati x509» di it-fse-support. Le chiavi private delle CSR vanno conservate: con i certificati servono per entrare nel Gateway (it-fse-support);
- **di produzione**: non li dà Sogei. Si chiedono ai referenti di ogni Regione. Per questo il programma tiene una coppia di certificati per regione e usa quella della regione dello studio del medico (D298).

**Documentazione**: quella dell'accreditamento è nel repository `ministero-salute/it-fse-accreditamento-v2` (Sogei).

**Risultati della fase 1** (README di it-fse-accreditamento-v2, «Procedura di caricamento dei risultati»):

- si mandano con una pull request in quel repository;
- vanno nella cartella `GATEWAY/{commonName auth}/{subject_application_vendor}/{subject_application_id}/{subject_application_version}`. Nel percorso valgono solo i caratteri `[a-zA-Z0-9.-_]`: gli spazi diventano `_`, gli altri caratteri si omettono;
- dentro ci sono `data.json`, con i riferimenti di tracciatura dei test, e `report-checklist.xlsx`, con il riassunto dei casi eseguiti. I PDF usati nelle chiamate non si mandano;
- si usano solo i codici fiscali dell'elenco `Test Case/CF WHITELIST.txt`, e nessun dato di persone identificate o identificabili;
- la pull request si apre dopo l'informativa privacy e la dichiarazione di presa di responsabilità, allegata all'EUSurvey;
- nelle chiamate di validazione per l'accreditamento il campo `activity` vale `VALIDATION_FOR_ACCREDITAMENTO`.

**Versioni equivalenti** (stesso README, «Gestione equivalenza versione software»):

- una release successiva a una versione già validata si può autodichiarare equivalente, senza rifare la convalida;
- vale se non cambia il codice dei moduli che gestiscono i CDA2 e il colloquio con il Gateway: stesse tipologie di documento, stessi servizi chiamati, stessa gestione degli errori e casi di applicabilità;
- si dichiara con una pull request intitolata «Dichiarazione di versioni equivalenti», con il solo `versions.json` (fornitore, applicazione, versione validata, data e ora, versioni equivalenti).

**Che cosa vuol dire per il programma**: i moduli dei CDA2 e del colloquio con il Gateway restano separati dal resto, così i rilasci che non li toccano si dichiarano equivalenti. Dal 1/12/2026 lo mostra un'impronta di quei moduli, controllata da una prova (D305, qui sotto).

### Fase 1 dell'accreditamento in locale (1/12/2026, D305)

Fatta tutta in locale, con il simulatore del Gateway: il Gateway di prova non si chiama (regola 7). Le scelte sono in D305, i passi e i sabotaggi in `docs/avanzamento.md` («Accreditamento FSE 2.0, fase 1»), le fonti in `docs/provenienze.md`.

**Che cosa c'è**:

- i 22 casi del Profilo della checklist 9.1.1, trascritti in `packages/integrations/accreditamento/casi-pss.json` con commit e impronte dei file del Ministero, che restano fuori dal repository;
- lo XSD del Gateway (`POCD_MT000040UV02` di `it-fse-catalogs`), copiato senza modifiche in `packages/integrations/fse-ufficiale/xsd/` e controllato con libxml2 (`xmllint-wasm`), prima dello schematron;
- l'activity `VALIDATION_FOR_ACCREDITAMENTO` nel cliente e nel simulatore;
- i due token nella forma della guida di integrazione (16.1, tabelle 54 e 55): nel token di autenticazione solo i campi riservati, nel token di firma i campi applicativi, iss con il nome comune del certificato di firma. Il programma, dalla tappa 11, li aveva al contrario e il simulatore lo seguiva: trovato nella rilettura e corretto;
- per il tempo scaduto e la rete assente, un messaggio che invita il medico a ripetere la validazione, come chiedono le istruzioni della checklist per il caso 46;
- il giro dei casi (`runPssAccreditation`): documento, PDF con il CDA allegato, firma PAdES del simulatore, XSD, schematron e validazione. Per i casi KO c'è il guasto descritto dal Ministero, per il token il campo cambiato, per il timeout un Gateway che non risponde;
- `report-checklist.xlsx` e `data.json` come li chiede il README, con data, timestamp, traceID e workflowInstanceID vuoti: li dà solo il Gateway di prova;
- l'impronta dei moduli del CDA2 e del colloquio con il Gateway (`packages/integrations/src/fse/module-fingerprint.ts`). Ci sono documento, codici, PDF e firma, certificati, token, cliente, controlli locali con i file ufficiali e, nel servizio, composizione, PDF, chiamate ed errori. Restano fuori, con il motivo, il simulatore, gli strumenti dell'accreditamento e i servizi regionali.

**Come si rifà**:

- `pnpm --filter @mmg/api accreditamento:prova -- --uscita DIR [--versione X.Y.Z]` esegue i casi e scrive report, `data.json`, riepilogo, CDA e PDF in DIR, fuori dal repository;
- con una checklist nuova: `pnpm --filter @mmg/api accreditamento:casi -- --ministero DIR`, dalla copia locale di `it-fse-accreditamento-v2`;
- dopo un cambiamento voluto dei moduli: `pnpm --filter @mmg/integrations accreditamento:impronta`. Quel rilascio non è equivalente a quello accreditato.

**Che cosa ne è venuto**:

- 16 casi su 22 come atteso: token e timeout; dieci guasti trovati dallo schematron prima dell'invio, due dai dizionari; il caso 478;
- tre casi KO non si producono, perché il programma non scrive quegli elementi (180, 183, 184). Lo stato funzionale senza dati (182) non lo trova nessun controllo locale, ma il programma non lo produce;
- **il caso 476 non passa**. È obbligatorio al primo accreditamento e vuole quindici sezioni. Il Profilo ne scrive sei di quelle: allergie (48765-2), terapie (10160-0), problemi (11450-4), anamnesi familiare (10157-6), stile di vita (29762-2), stato funzionale (47420-5); in più i parametri vitali (8716-3), che il 476 non chiede.
  - Mancano nove sezioni: vaccinazioni (11369-6), gravidanze e parto (10162-6), protesi, impianti e ausili (46264-8), piani di cura (18776-5), trattamenti e procedure (47519-4), visite e ricoveri (46240-8), assenso o dissenso alla donazione degli organi (42348-3), esenzioni (57827-8), reti di patologia (PSSIT99).
  - Il 477 vuole anche gli esami (30954-2).
  - Costruirle è una domanda per la fermata: servono i dati nella cartella, le pagine, il CDA2 e la verifica clinica della Dr.ssa Rocca.

**Dopo la fermata dell'1/12/2026** (D306, D307): il Profilo scrive anche esenzioni, vaccinazioni, gravidanze e parto, e gli esami di laboratorio per il caso 477. In locale 17 casi su 22 vanno come atteso. Ai casi 476 e 477 mancano sei sezioni, che vogliono dati nuovi: protesi, impianti e ausili; piani di cura; trattamenti e procedure; visite e ricoveri; assenso o dissenso alla donazione degli organi; reti di patologia. La versione del programma ha la numerazione dei rilasci: 0.1.0, con il registro in `docs/rilasci.md`.

**Le sei sezioni del caso 476** (D308, D309): la cartella registra protesi, impianti e ausili (codice CND), visite e ricoveri, interventi e procedure (ICD-9-CM, con la diagnosi e il ricovero), il piano di cura (terapie e vaccinazioni dalla banca dati dei farmaci, visite, procedure), la dichiarazione sulla donazione degli organi e le reti di patologia. Il Profilo le scrive come vogliono lo schematron e i casi del Ministero. In locale 20 casi su 22 vanno come atteso; 476 e 477 passano. Le reti di patologia hanno il codice solo con il catalogo della regione, che per il Piemonte è da completare (domanda al CSI): finché manca, la rete va con il nome. Versione 0.2.0.

**I dati in codice** (D308, D310): il vaccino si sceglie dalla banca dati dei farmaci e va in AIC, con l'ATC come traduzione; la voce «Gravidanze e parto» ha undici numeri facoltativi della storia ostetrica, ognuno un'osservazione con il codice LOINC del value set della guida e il valore intero; gli esami hanno il codice LOINC del dizionario intero del Ministero e, con un'unità UCUM esatta, il valore e l'intervallo come numeri (PQ e IVL_PQ); il piano di cura ha anche l'esame da fare, con il codice LOINC. Il simulatore del Gateway controlla i codici LOINC e le unità UCUM sui dizionari. I dati di prova della fase 1 usano i dati in codice: in locale 20 casi su 22 come atteso. Versione 0.3.0.

**Che cosa manca alla fase 1 vera** (`docs/avanzamento.md`, «Che cosa resta aperto», punto 10):

- i certificati di test di Sogei, dopo la costituzione di SCRIPT; dal certificato di autenticazione viene il nome della cartella di consegna;
- il modulo EUSurvey, la dichiarazione di presa di responsabilità firmata e l'account GitHub per la pull request dei risultati.

## Che cosa farebbe la tappa 11 (proposta)

- Completare il modello dei dati per il PSS:
  - indicazione «cronico» sui problemi;
  - tipo dell'allergia;
  - organi mancanti, trapianti, malformazioni, protesi e impianti;
  - capacità motoria;
  - telefono, email e PEC del medico.
- Comporre il PSS dalla cartella, senza le voci oscurate, con la verifica del medico; versioni conservate.
- Produrre il CDA2 secondo la guida HL7 Italia e controllarlo in locale con gli schematron del Ministero (da leggere: licenza e versione), poi il PDF con il CDA e la firma PAdES (simulata nelle prove).
- Un simulatore del Gateway, per validazione e pubblicazione con JWT, con risposte positive, errori e assenza di rete, come per SAR e Sistema TS. Ogni invio registrato.
- Nessuna chiamata a servizi veri (regola 7) e nessun dato reale (regola 1); i codici fiscali delle prove restano inventati.

## Tappa 12: condivisione nell'AFT (da progettare)

Condividere la cartella tra i medici dell'AFT che usano il programma: le voci oscurate mai; le riservate solo al medico titolare; la base giuridica e le regole dell'AFT vanno lette sull'accordo collettivo nazionale e sugli atti regionali prima di costruire. Con gli altri programmi solo formati pubblici (D104).

## Che cosa si è chiarito per la tappa 11

- **In Piemonte**: la Regione usa il Gateway nazionale centralizzato (DGR 19-1912/2025). Le specifiche ammettono un nodo regionale tra il programma e il Gateway, con le stesse interfacce: l'indirizzo del servizio è un'impostazione, non un valore scritto nel codice.
- **Codifiche** (dallo schematron 4.0 e dai dizionari ufficiali):
  - problemi in ICD-9-CM; un problema codificato in ICD-10-IM va con il codice ICD-9-CM che il medico ha scelto, e senza quel codice non entra (D311, `docs/icd10im.md`);
  - stato clinico del problema con i due codici del Ministero, attivo (LA16666-2) e non attivo (LA18632-2). Dei sei stati della cartella (D313): attivo, ricorrente e intermittente vanno come attivi; non attivo come non attivo, con il problema aperto e senza fine; risolto come non attivo, chiuso con la data di risoluzione; il sospetto non entra, perché il Profilo non ha lo stato di verifica e lo leggerebbe come una diagnosi. Nella tabella leggibile la parola dello stato in cartella;
  - organi mancanti con il dizionario ICD-10 «Organi mancanti»;
  - farmaci in AIC con l'ATC come traduzione;
  - allergeni non farmaci con il dizionario «Allergeni (No Farmaci)», dove ci sono anche i veleni di vespa e d'api;
  - parentela con RoleCode HL7;
  - capacità motoria con il suo dizionario (autonomo, assistito, allettato, su sedia a rotelle);
  - vie di somministrazione con HL7 RouteOfAdministration.
- **Sezioni obbligatorie del documento**: allergie e intolleranze, terapie farmacologiche, lista dei problemi, anamnesi familiare. Se una sezione non ha dati si scrive l'assenza con i codici ufficiali («nessuna allergia nota», «nessuna informazione»), mai una sezione vuota.
- **Oscuramento**: nel documento non entrano le voci oscurate (art. 4, c. 3). L'oscuramento di un documento intero si segnala con il codice P99 nei metadati della pubblicazione. Per il PSS ci sono anche il codice P81 («Versioni precedenti Profilo Sanitario Sintetico») e la riservatezza del documento (N, R o V).
- **Flusso**: si valida prima di firmare. Poi si firma PAdES e si pubblica; il Gateway risponde «preso in carico» e manda i dati a INI ed EDS. La pubblicazione è rifiutata se il documento ha più di 5 giorni.

## Che cosa è costruito (tappa 11)

Il Profilo si compone dalla cartella. Il medico lo controlla, lo valida, lo firma e lo pubblica nel simulatore del Gateway; poi lo stato della transazione conferma l'invio a INI. Le scelte sono in `docs/decisioni.md` (D130–D141); che cosa manca e che cosa non è stato provato, in `docs/avanzamento.md`.

**Rimandi alla parte leggibile** (D322, rilascio 0.15.0). Ogni voce rimanda con `reference` alla sua riga della tabella leggibile. Dal D322 la nota di un'allergia, la posologia di una terapia, il valore di uno stile di vita e il motivo di una visita o di un ricovero hanno un ID loro nella cella, e la parte della voce che li descrive rimanda a quello (`text` e `originalText`, come nella guida HL7 Italia): chi legge il documento, compreso il programma quando lo importa (`docs/importazione.md`), ritrova il testo dal rimando. Cambia `cda.ts`, quindi l'impronta dei moduli del Gateway; la fase 1 in locale, rifatta, dà lo stesso esito (22 casi, 20 come atteso).

## Pubblicazione con i servizi del Fascicolo regionale (D280)

Dal 26/11/2026 il Profilo non si pubblica più direttamente sul Gateway: va al Fascicolo della Regione Piemonte, che lo pubblica sul Gateway. Fonti: le specifiche del CSI per le cartelle dei medici, FSE-PSS-SRS-01-V09 (maggio 2026), e le politiche di invio FSE-INT-SRS-01-V02 (`docs/provenienze.md`). Le scelte sono in D280.

1. **Validazione** sul Gateway nazionale, come prima: il workflowInstanceId e la struttura (Locality) vanno poi alla Regione.
2. **Firma** PAdES del medico.
3. **ComunicazioneMetadati** (SOAP, WS-Security con utente e password RUPAR, PIN cifrato con il certificato della Regione): CREATE per il primo Profilo del medico, REPLACE per la versione nuova dopo RicercaDocumenti. La Regione risponde con un identificativo temporaneo.
4. **EsitoCaricamentoDocumento**: «ELAB» finché la Regione non ha finito, «OK» con l'OID del documento, «KO» con la motivazione.
5. Dopo, sul Profilo pubblicato: **UPDATE** dei metadati per oscurarlo su richiesta dell'assistito («V» con P99) o per togliere l'oscuramento; **CancellazioneMetadati** per cancellarlo. Solo il medico che l'ha scritto.

I campi del messaggio sono quelli delle tabelle della V09: tra gli altri, TipoAttivitaClinica «ERP», IstituzioneAutore con «010» e il codice ASL del medico, il regime dalla tabella della V09.

**La coda** segue le politiche della Regione, che dal 26/11/2026 stanno nel pacchetto del Piemonte (D297): la coda è nazionale e prende fermo, intervallo, ripetizioni, giorni e chi avvisare dalla pubblicazione della regione dello studio. Per il Piemonte:

| Che cosa succede                                                                                   | Che cosa fa il programma                                                                           |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Dalle 00 alle 07                                                                                   | Non manda niente: i messaggi partono alle 07 (con il servizio vero)                                |
| Tempo scaduto, rete assente, nessun esito positivo esplicito, FSE_ER_000, errori di sistema di INI | Rimanda dopo 5 minuti, fino a tre volte; poi uno al giorno per dieci giorni; poi «non arrivato»    |
| Altri errori                                                                                       | «Da correggere»: non rimanda da sé; il medico corregge e preme «Riprova»                           |
| «Non arrivato» dopo dieci giorni                                                                   | Il programma dice di segnalarlo al supporto del Fascicolo del CSI (supporto.fse@csi.it)            |
| Richiesta del supporto del CSI                                                                     | L'amministratore sospende gli invii in Strumenti › Fascicolo sanitario; alla ripresa partono       |
| Ogni messaggio                                                                                     | Nel registro degli invii, senza credenziali, con il documento indicato dall'impronta e la risposta |

Altre regole della coda (D280): un messaggio alla volta per documento, nell'ordine in cui è stato fatto, anche con due richieste insieme; il messaggio che sta partendo è di quel giro della coda, anche con più istanze del servizio, e lo scarto aspetta che finisca; dopo «KO» il Profilo resta scartato e se ne prepara una versione nuova; se la Regione non trova la versione da sostituire, il messaggio è da correggere con l'indicazione di segnalarlo al CSI.

**Da chiedere al CSI** (`docs/avanzamento.md`, domande per il CSI): WSDL e spazi dei nomi dei servizi di cancellazione, esito e ricerca; l'algoritmo di HashDoc; il formato di transactionData; i codici di errore; il trasporto del documento in MTOM; che cosa succede con un CREATE ripetuto dopo un tempo scaduto; il kit di prova e il piano dei test per il FSE 2.0.

## Aprire il Fascicolo regionale dalla cartella (D220)

Dalla cartella il medico apre il Fascicolo del paziente nella pagina regionale dei medici, senza riscrivere le credenziali: il modulo di accesso semplificato del CSI, LCCE V13 (fonti, sopra). Il programma chiede l'accesso con utente, password e PIN RUPAR del medico, per l'applicazione DMAWACCE, e apre la pagina regionale in una scheda nuova, con un token che vale una volta. L'IP della postazione va nella richiesta e la Regione lo traccia: dalla V13 non è più un controllo della pagina (WEB_002 non c'è più). Il consenso del paziente alla consultazione lo controlla la Regione.

- Errori come nella V13: AUTH_ER_510 (PIN mancante) e AUTH_ER_516 (credenziali mancanti) portano, come AUTH_ER_501, a «Credenziali dei servizi»; gli altri arrivano al medico con il loro codice. AUTH_ER_518 e FSE_ER_507 compaiono solo negli esempi della V13: se arrivano, passano con il testo del servizio.
- Pagine regionali da aprire con il token, senza Shibboleth (V13, 6.3, p. 21): `https://medtok.fsepiemonte.it/dmawa/lcce` da Internet e `https://medtokrup.fsepiemonte.it/dmawa/lcce` dalla RUPAR, con il token nel parametro `tokenCCEMed`. Vanno nella configurazione dell'adattatore vero: nel codice non ci sono (regola 7).

- Pagina «Fascicolo regionale» della cartella, per i medici, con il filtro dei documenti delle specifiche.
- È la destinazione «fascicolo» delle chiamate di contesto (D297): un meccanismo solo, con le destinazioni date dal pacchetto della regione dello studio. Parametri e parole che nominano la regione arrivano dal pacchetto.
- Servizio: `GET /api/chiamate-di-contesto` (destinazioni, parametri, parole e stato del collegamento), `POST /api/pazienti/:id/chiamate-di-contesto/fascicolo` (l'indirizzo con il token); ogni richiesta nel registro degli accessi, come apertura del Fascicolo regionale.
- Oggi con un simulatore, spento in produzione. Da chiedere al CSI:
  - con l'autenticazione forte di oggi, se per una cartella in cloud vale il token di `getAuthentication` o l'accesso diretto dentro Shibboleth (V13, 6.4);
  - quanto dura il token (la V13 dice solo che scaduto dà WEB_001; nel simulatore la durata è un'impostazione, vuota per difetto);
  - se `ipClient` è obbligatorio: lo schema lo dà facoltativo (0..1), la tabella degli errori ha AUTH_ER_512 se manca;
  - il nome del parametro del token: `tokenCCEMed` in 6.3 (p. 21), `tokenLCCE` nei facsimili delle dichiarazioni di certificazione (p. 34–35); con Shibboleth, `token` in 6.3 e `tokenLCCE` nel facsimile;
  - l'accesso per il programma (richiesta scritta, certificato X.509 del fornitore).

## Guida HL7 Italia, pubblicazione del 25/05/2026 (D337)

La guida CDA2 del PSS di HL7 Italia ha una pubblicazione del 25/05/2026, più nuova di quelle lette per D281 (10/09/2025 per lo schematron, 10/04/2026 per la pagina iniziale); indirizzi e impronte in `docs/provenienze.md`, «Fonti degli ultimi gruppi del ripasso». Le note tecniche sul PSS del portale del Fascicolo, che prima da qui non si raggiungeva, sono registrate nella sezione «Sistema TS, AgID e HL7» dello stesso file. Nella pubblicazione nuova cambiano nove template, fra cui il documento, le Allergie e i Commenti.

Prova in locale: lo schematron compilato della guida (`hl7itig-2.16.840.1.113883.3.1937.777.63.4.32_svrl.xsl`), eseguito con Saxon-JS sui quattro documenti del programma che lo XSD e lo schematron 4.0 del Gateway accettano (casi 476, 477, 478 e 46 dell'accreditamento). Ogni documento dà 49 segnalazioni, 48 errori e un avviso; le 44 distinte sono le stesse in tutti e quattro. Con la pubblicazione del 10/09/2025 erano 50.

- Errori della guida, confermati sullo XSD ufficiale del CDA2: `birthPlace` (lo XSD ha `birthplace`), `realtedSubject` (`relatedSubject`), `manufaturedMaterial` (`manufacturedMaterial`) e il codice LOINC 47519-4 chiesto con l'OID di ICD-9-CM (`2.16.840.1.113883.6.103`). Queste non si seguono.
- Solo con la pubblicazione del 25/05/2026: nelle Allergie l'agente con il value set della guida e lo stato dell'allergia con il sistema `2.16.840.1.113883.2.9.77.22.11.7`; nelle persone assegnate (AssignedEntity) `@root`, `@extension` e un solo `telecom`; nella Lista dei problemi la data di fine (`high`) obbligatoria; nei Piani di cura l'attributo `@value`; `@assigningAuthorityName`; altre parti chiuse (`participantRole`, il `value` di alcune osservazioni).
- Le altre ci sono anche con la pubblicazione del 10/09/2025.

Il programma resta sui controlli del Ministero (D281: la guida dove non contrasta con il Ministero). L'allineamento alla pubblicazione nuova, parte D (11) di `docs/avanzamento.md`, è fatto il 4/12/2026 (D351, rilascio 0.24.0): segnalazione per segnalazione, con lo XSD e lo schematron 4.0 sempre verdi.

### Allineamento alla guida, segnalazione per segnalazione (D351)

Le 44 segnalazioni distinte dello schematron della guida sui documenti dei casi 46, 476, 477 e 478, lette con la regola, il testo della pagina del modello, lo schematron 4.0, lo XSD e i dizionari del Gateway. I numeri sono quelli dell'elenco del 4/12/2026.

| Segnalazioni             | Che cosa chiede la guida                                                             | Esito                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| 1                        | `assigningAuthorityName` nell'id del documento                                       | Seguita: il nome dell'organizzazione del Fascicolo delle impostazioni                              |
| 3                        | Un solo `telecom` per chi firma                                                      | Seguita: la PEC, poi la posta, poi il telefono                                                     |
| 7                        | La data dell'osservazione dell'anamnesi familiare                                    | Seguita dove c'è: la data della voce in cartella; senza, «UNK»                                     |
| 26                       | Atto dell'esenzione senza `text`                                                     | Seguita                                                                                            |
| 27, 28                   | Fornitura del dispositivo senza `id` e `text`                                        | Seguita; il rimando alla descrizione nel codice (`originalText`)                                   |
| 31, 32                   | `representedOrganization` con `classCode="ORG"`                                      | Seguita                                                                                            |
| 33, 34                   | Codice della rete senza `originalText`, atto senza `text`                            | Seguita con il codice; senza codice restano, legame con la tabella                                 |
| 2, 19; 4, 24; 39; 13, 29 | `birthPlace`, `realtedSubject`, `manufaturedMaterial`, 47519-4 con l'OID di ICD-9-CM | Errori della guida (D337)                                                                          |
| 25                       | Sezioni ammesse                                                                      | Errore: gli OID di 4.2.3, 4.2.13 e 4.2.14 hanno uno spazio                                         |
| 5, 6                     | `codeSystemName` e `displayName` del gruppo familiare come date                      | Errore: tipo «ts»; i valori sono già quelli della guida                                            |
| 8                        | `typeCode` sull'osservazione dell'età d'esordio                                      | Errore: lo XSD non ha l'attributo; `SUBJ` è sulla relazione                                        |
| 9, 10                    | Codice dell'osservazione della gravidanza                                            | Il testo della guida e b196 ammettono «UNK»                                                        |
| 11                       | Data puntuale nel piano di cura                                                      | Il testo della guida e b220 ammettono l'intervallo                                                 |
| 14, 30                   | Procedura solo fra i trapianti (11.48)                                               | Il testo ammette ICD-9-CM; i trapianti «possono»                                                   |
| 20, 35                   | Agente solo fra gli allergeni non farmaci (11.56)                                    | Il testo vuole ATC o AIC per i farmaci (b99)                                                       |
| 38                       | Voce 4.3.2.3 obbligatoria nelle terapie                                              | Scelta fra 4.3.2.1 e 4.3.2.3 (b101)                                                                |
| 23, 42                   | Problema solo fra gli organi mancanti                                                | Il valore del problema è in ICD-9-CM                                                               |
| 40, 41                   | Regole del problema sull'atto dell'allergia                                          | Errore di contesto; la fine di un'allergia attiva contrasta con b75                                |
| 21, 36                   | Criticità nel sistema 11.6                                                           | Contrasta con b85 (2.16.840.1.113883.5.1063)                                                       |
| 22, 37                   | Stato dell'allergia nel sistema 11.7                                                 | Contrasta con b89                                                                                  |
| 44                       | Stato del problema in LOINC                                                          | Le risposte «LA» non sono nel dizionario LOINC del Gateway (`/msg/vocabulary`): resta 11.11 (b165) |
| 43                       | Fine dell'osservazione del problema                                                  | Solo per i problemi conclusi: la fine di un problema in corso non si inventa (b152)                |
| 15, 16                   | `id` di chi ha eseguito il ricovero                                                  | Non si sa: c'è solo la struttura                                                                   |
| 17, 18                   | Codice della rete di patologia                                                       | Manca il catalogo regionale: da completare                                                         |
| 12                       | Avviso: codice del ricovero fuori dall'insieme di valori                             | Resta: dizionario 11.14 del Ministero, vincolo «extensible»                                        |

Dopo le modifiche, sul caso 476: 36 segnalazioni distinte (41 in tutto), tutte fra quelle non seguite della tabella; le 8 seguite non ci sono più e non ne compaiono di nuove.

## Ancora da leggere

- Il DM 30/12/2024 (GU n. 33 del 10/2/2025) e il paragrafo 5.2 del DM 31/12/2024 sull'EDS: riguardano fasi e servizi dell'EDS, non servono a costruire la tappa 11.
- Con la Regione, durante l'accreditamento: gli identificativi (OID) dei documenti e del repository, il custode del documento, la struttura del medico nel formato XON e l'uso del codice P81.
