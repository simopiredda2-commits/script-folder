# File ufficiali del Fascicolo Sanitario Elettronico 2.0

Copie dei file con cui il Gateway nazionale controlla i documenti CDA2. Servono al simulatore del Gateway e alle prove (tappa 11, D131): il Profilo Sanitario Sintetico prodotto dal programma si controlla con le regole ufficiali, non con una nostra copia scritta a mano. Il programma non chiama i servizi del Ministero (regola 7).

## Provenienza

Repository pubblico del Ministero della salute `ministero-salute/it-fse-catalogs` su GitHub, commit `25b7b6b2fb297540f76ddb89bf047a34fbb93c22` (letto il 18/11/2026). Riletto il 26/11/2026 al commit `d636fc6c6b4170c64b6ff202534efbe2bdf86035`: schematron, dizionari ed estratto LOINC identici; aggiunto il dizionario `2.16.840.1.113883.1.11.19700`, che la guida v1.5 vuole per l'assenza di allergie (D281). Il README del repository dice che contiene «i file schematron» e «i dizionari» «utilizzati in fase di verifica dei CDA2 dal gateway FSE2.0». L'1/12/2026, al commit `d130e73`, aggiunte all'estratto LOINC le righe dei codici delle sezioni Vaccinazioni, Gravidanze e parto, Indagini diagnostiche ed esami, Esenzioni e del numero della dose (11369-6, 10162-6, 30954-2, 57827-8, 30973-2), copiate dal file del Ministero con la stessa versione 2.82 (D307). Lo stesso giorno, al commit `d130e73`, le righe dei codici delle sezioni Protesi, impianti e ausili, Piani di cura, Trattamenti e procedure, Visite e ricoveri e Assenso o dissenso alla donazione degli organi (46264-8, 18776-5, 47519-4, 46240-8, 42348-3), con la stessa versione 2.82 (D309).

| Qui                                  | Nel repository del Ministero              | Che cos'è                                                       |
| ------------------------------------ | ----------------------------------------- | --------------------------------------------------------------- |
| `schematron/schematron_PSS_v4.0.sch` | `schematron/schematron_PSS_v4.0.sch`      | Regole del Profilo Sanitario Sintetico (schematron 4.0)         |
| `dizionari/<OID>.csv`                | `terminology/<OID>.csv`                   | Dizionari dei codici usati dal Profilo, copiati senza modifiche |
| `loinc/2.16.840.1.113883.6.1.csv`    | `terminology/2.16.840.1.113883.6.1.csv`   | Il dizionario LOINC intero, copiato senza modifiche (D310)      |
| `icd9cm/procedure.csv`               | `terminology/2.16.840.1.113883.6.103.csv` | Solo le righe delle procedure ICD-9-CM (D309)                   |
| `loinc/LOINC_short_license.txt`      | `LOINC_short_license.txt`                 | Avviso di licenza di LOINC                                      |
| `xsd/CDA.xsd`                        | `schema/POCD_MT000040UV02/CDA.xsd`        | Schema del CDA2 con cui il Gateway controlla la sintassi (D305) |
| `xsd/coreschemas/*.xsd`              | `schema/POCD_MT000040UV02/*.xsd`          | I dieci schemi che `CDA.xsd` include                            |

I dizionari copiati:

| OID                               | Contenuto                                                     |
| --------------------------------- | ------------------------------------------------------------- |
| 2.16.840.1.113883.5.112           | Vie di somministrazione (HL7 RouteOfAdministration)           |
| 2.16.840.1.113883.11.22.9         | Allergie assenti o non note                                   |
| 2.16.840.1.113883.11.22.15        | Terapie assenti o non note                                    |
| 2.16.840.1.113883.11.22.17        | Problemi assenti o non noti                                   |
| 2.16.840.1.113883.2.9.77.22.11.2  | Allergeni (non farmaci)                                       |
| 2.16.840.1.113883.2.9.77.22.11.9  | Codici delle osservazioni dell'anamnesi familiare             |
| 2.16.840.1.113883.2.9.77.22.11.10 | Cronicità del problema                                        |
| 2.16.840.1.113883.2.9.77.22.11.11 | Stato clinico del problema e dell'allergia                    |
| 2.16.840.1.113883.2.9.77.22.11.13 | Codice dell'autore del Profilo (MMG, PLS)                     |
| 2.16.840.1.113883.2.9.77.22.11.15 | Capacità motoria                                              |
| 2.16.840.1.113883.2.9.77.22.11.17 | Organi mancanti (ICD-10)                                      |
| 2.16.840.1.113883.5.4             | ActCode (tipi di allergia e intolleranza, gravità)            |
| 2.16.840.1.113883.1.11.19700      | ObservationIntoleranceType (assenza di allergie)              |
| 2.16.840.1.113883.5.1063          | ObservationValue (criticità)                                  |
| 2.16.840.1.113883.5.111           | RoleCode (parentela)                                          |
| 2.16.840.1.113883.5.1             | Sesso amministrativo                                          |
| 2.16.840.1.113883.5.25            | Riservatezza del documento                                    |
| 2.16.840.1.113883.2.9.6.1.48      | Classificazione Nazionale dei Dispositivi medici (CND) (D309) |
| 2.16.840.1.113883.2.9.77.22.11.14 | Tipi di visita e di ricovero (EncounterCode_PSSIT) (D309)     |
| 2.16.840.1.113883.1.11.12839      | Unità di misura UCUM (D310)                                   |

Le impronte SHA-256 sono in `SHA256SUMS`; una prova le controlla, così un file cambiato a mano si vede.

L'1/12/2026, al commit `d130e730615c98c040ecdce6c156adf0e1937e1c`, per le sezioni del Profilo che mancavano al caso 476 (D309), aggiunti senza modifiche due dizionari: la Classificazione Nazionale dei Dispositivi medici (CND, `2.16.840.1.113883.2.9.6.1.48`, 8.343 codici) per protesi, impianti e ausili, e i tipi di visita e di ricovero (`2.16.840.1.113883.2.9.77.22.11.14`, 22 codici). Dal dizionario ICD-9-CM (`2.16.840.1.113883.6.103`, 20.696 righe) l'estratto `icd9cm/procedure.csv` tiene la prima riga e le 4.461 righe delle procedure (codici di due cifre, con al più due decimali), copiate byte per byte: le diagnosi il programma le ha dal catalogo del Ministero (D186). Rispetto al commit `d636fc6` del 26/11/2026 i file del Ministero sono identici.

Per i dati in codice del Profilo (D310), lo stesso 1/12/2026 al commit `d130e73`: il dizionario LOINC intero (`loinc/2.16.840.1.113883.6.1.csv`, 109.334 codici, versione 2.82, 6,9 MB) prende il posto dell'estratto, perché gli esami si scelgono da tutto il dizionario e il simulatore del Gateway controlla ogni codice; e il dizionario delle unità UCUM (`2.16.840.1.113883.1.11.12839`, 1.357 unità). Le righe dell'estratto erano identiche a quelle del file intero. Le descrizioni del LOINC sono in inglese e abbreviate, e non si correggono: nel file intero una sola ha un carattere perso («Ta?? Forest», codice 103718-3).

Nelle descrizioni del Ministero alcuni caratteri sono andati persi (`???` al posto dell'apostrofo, del trattino o della «À», `??` al posto di «à» o «ù»). I file restano come sono; il lettore li corregge solo per mostrarli, con le regole di D309, controllate sull'estrazione del manuale del Ministero.

Gli XSD (D305) vengono dal commit `d130e730615c98c040ecdce6c156adf0e1937e1c` (1/12/2026), con lo schematron del PSS identico a quello copiato. Sono gli schemi `POCD_MT000040UV02`, quelli che dichiara il `typeId` del Profilo del programma e dei documenti d'esempio del Ministero. Nel repository del Ministero gli undici file stanno nella stessa cartella, ma `CDA.xsd` include `./coreschemas/POCD_MT000040UV02.xsd`, come nella distribuzione di HL7: qui `CDA.xsd` sta sopra e gli altri dieci in `coreschemas/`. Il contenuto dei file non cambia.

## Licenza

Il repository del Ministero non indica una licenza. I file sono pubblicati perché i produttori di software li usino per controllare i documenti prima dell'accreditamento; se tenerli nel repository va bene è una domanda per la fermata (D131). LOINC si usa con l'avviso di `loinc/LOINC_short_license.txt`.

Gli XSD sono di HL7 International, con l'avviso dentro i file, che restano identici agli originali. `POCD_MT000040UV02.xsd`: «Copyright (c) 2017 Health Level Seven International», licenza secondo la IP Policy di Open Health Tools, con la Eclipse Public License come licenza principale. `datatypes.xsd`, `datatypes-base.xsd` e `datatypes-rX-cs.xsd`: licenza di Health Level Seven in stile BSD, che permette di ridistribuirli mantenendo l'avviso. Gli altri sette non hanno un avviso proprio e fanno parte della stessa distribuzione HL7 del CDA.

In `voc.xsd` compare, come codice del vocabolario HL7 (ActClass), la parola del nome del prodotto: la prova del nome salta questo file solo finché ha l'impronta dell'originale (D305).

## Aggiornare

Quando il Ministero pubblica una versione nuova dello schematron o dei dizionari: copiare il file, aggiornare questa pagina e `SHA256SUMS`, e rifare le prove. Le prove dicono se il Profilo prodotto dal programma rispetta ancora le regole.
