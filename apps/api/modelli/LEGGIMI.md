# Modelli dei certificati del programma

Un file per modello: `<chiave>.json`. Due tipi:

- **ufficiali** (`"official": true`): il testo viene solo dall'atto ufficiale indicato nella fonte (D142, D143);
- **proposti** (`"official": false` con `proposal`, D160): per un certificato che non ha un modello ufficiale. Il testo lo scrive il programma dai requisiti di legge della fonte, e `proposal` dice che cosa resta da verificare. Nell'interfaccia si vedono come «modello proposto, da verificare».

Le regole:

- non si riformula e non si completa a memoria;
- i dati del paziente e del medico sono segnaposto che il programma riempie;
- quello che il modello chiede di scrivere al medico è un campo.

Il servizio legge e controlla i file all'avvio (`apps/api/src/templates/catalog.ts`): un file sbagliato ferma l'avvio invece di dare un certificato sbagliato.

## Formato

| Chiave          | Che cosa                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------- |
| `key`           | Chiave stabile, uguale al nome del file: minuscole, cifre e trattini                                            |
| `title`         | Titolo stampato                                                                                                 |
| `version`       | Data dell'atto da cui viene il testo (AAAA-MM-GG); per i proposti, la data in cui è stato scritto               |
| `official`      | `true` per i modelli ufficiali, `false` per i proposti                                                          |
| `proposal`      | Solo per i proposti: che cosa resta da verificare prima dell'uso                                                |
| `source`        | Fonte: `act` (atto e allegato), `publication` (GU o BUR), `url`, `checkedOn` (data del confronto), `note`       |
| `validityMonths`| Validità in mesi, se l'atto la fissa; altrimenti `null`                                                         |
| `forDoctor`     | Note per il medico, non stampate: che cosa chiede l'atto prima del rilascio                                     |
| `fields`        | Campi che il medico compila: `key`, `label`, `type` (`testo`, `testo_lungo`, `data`, `scelta`, `numero`), `required`, `options`, `help`, `max`; e, dal D321, `onlyWhen`, `requiredWhen`, `notBefore`, `notAfterIssue` (sotto) |
| `body`          | Paragrafi del testo, con i segnaposto; dentro un paragrafo `\n` va a capo senza spazio in più. Vuoto solo con `officialForm` |
| `signature`     | Riga sotto lo spazio della firma del medico                                                                     |
| `reference`     | Facoltativo: riferimento normativo sotto il titolo; per difetto l'atto e la pubblicazione della fonte           |
| `notes`         | Facoltativo: note del modello, stampate in fondo in corpo più piccolo, senza segnaposto                         |
| `placeDateLabel`| Facoltativo: parola davanti a luogo e data (per difetto «Luogo e data:»; vuota per non scriverla)               |
| `otherSignatures`| Facoltativo: altre firme, a sinistra di quella del medico (per esempio «In fede, il dichiarante»)              |
| `officialForm`  | Facoltativo, solo per gli ufficiali: il modulo dell'ente su cui si stampa il certificato (D321, sotto)            |

Una scelta con `"boxes": true` si stampa come nel modello cartaceo, una casella per valore con la X su quello scelto («[X] No   [ ] Pregressa   [ ] In atto»); sullo schermo è una riga di pulsanti, in colonna se i valori sono frasi lunghe. Se la scelta è facoltativa, sullo schermo c'è anche «Nessuna scelta».

Campi condizionati e date (D321):

- `onlyWhen: { "field": "esiti", "value": "SI" }`: il campo vale solo con quel valore di una scelta del modello; con un altro resta vuoto e sullo schermo non si vede. `required` vale quando si vede;
- `requiredWhen: { "field": "prestazione", "value": "…" }`: il campo, facoltativo, diventa obbligatorio con quel valore;
- `notBefore: "data_infortunio"`: una data che non può essere prima di un'altra data del modello;
- `notAfterIssue: true`: una data che non può essere dopo il rilascio.

## Modelli sul modulo ufficiale di un ente (D321)

Un modello ufficiale con `officialForm` non ha un testo suo (`body` vuoto): il certificato si stampa sul PDF dell'ente, nella cartella `moduli/` con il suo `LEGGIMI.md` e le impronte, compilato nei suoi campi. Il programma scrive i testi nei campi e segna le caselle con l'aspetto «segnato» del modulo; poi il PDF non resta compilabile.

| Chiave    | Che cosa                                                                                                                                                                                                                                       |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file`    | Il PDF, relativo a questa cartella: `moduli/<nome>.pdf`                                                                                                                                                                                       |
| `sha256`  | L'impronta del PDF: se il file è diverso il servizio non parte                                                                                                                                                                                 |
| `texts`   | I testi: `label` (la parola del modulo, per i messaggi), `fields` (i campi di testo del PDF, nell'ordine delle righe: un testo lungo continua nel campo dopo), `value` (con i segnaposto), `optional` (i dati mancanti non fermano il rilascio), `dateFormat` (`GG/MM/AA`, per una data sola) |
| `marks`   | Le caselle: `when` (una scelta del modello e un suo valore) e `boxes` (i campi del PDF, pulsanti o caselle, con lo stato «segnato»). Ogni valore di una scelta segnata sul modulo ha le sue caselle                                               |

Il testo nei campi è in Helvetica, a 10 punti o meno se non entra; il numero di caratteri di ogni campo del PDF si rispetta. Un testo che non entra si dice prima del rilascio. Una prova controlla che il PDF abbia tutti i campi e le caselle che il modello nomina. Un modulo nuovo dell'ente si aggiunge accanto al vecchio, che resta per ristampare i certificati già rilasciati.

**Moduli senza campi** (D452), come una scansione: al posto di `fields` e `boxes` si danno i punti della pagina, `spots`, ognuno `{ "page": 1, "x": …, "y": … }` in punti dal basso a sinistra. Per un testo il punto è l'inizio della riga di base, con `width`, lo spazio della riga: il testo sta su una riga, a 10 punti o meno. Per una casella è il centro, dove il programma scrive una X; `"spots": []` vuol dire che quel valore non segna niente (per esempio «No»). `pages` dice le pagine che si stampano (tutte se manca), per i moduli con pagine da non allegare. Il PDF di un modulo della regione sta nel suo pacchetto: `"file": "regions/<chiave>/moduli/<nome>.pdf"` è `packages/regions/<chiave>/data/moduli/<nome>.pdf`. Un punto fuori dalla pagina, o su una pagina che non si stampa, ferma la lettura dei modelli.

## Modelli dei pacchetti regionali (D347)

I modelli di una regione stanno in `regions/<chiave>/`, con la chiave del pacchetto (regola 9, D288). Hanno il formato e le regole dei modelli nazionali, e li vede solo uno studio di quella regione (`templatesForRegion` in `apps/api/src/templates/catalog.ts`). Un modello regionale non può avere la chiave di un modello nazionale: il servizio non parte. L'elenco dei modelli di un pacchetto è nel `LEGGIMI.md` della sua cartella.

## Struttura comune (D158)

Tutti i modelli si stampano con la stessa struttura: intestazione del medico, titolo, riferimento normativo, testo, luogo e data, firme, note in fondo. Se il testo scrive già luogo e data con i segnaposto `{{rilascio.…}}`, la riga comune non si ripete. Regole delle pagine: un paragrafo che sta in una pagina non si spezza; l'ultimo paragrafo resta sulla pagina di luogo, data e firme; le note restano insieme.

## Modelli ufficiali presenti

| File                            | Atto                                                    | Validità |
| ------------------------------- | ------------------------------------------------------- | -------- |
| `sportivo-non-agonistico.json`  | DM Salute 8 agosto 2014, allegato 2 (GU n. 243/2014)     | 12 mesi  |
| `porto-armi-anamnestico.json`   | DM Sanità 28 aprile 1998, allegato 1 (GU n. 143/1998)    | 3 mesi   |
| `mod-500-medico.json`           | INAIL, Mod. 500 – Medico, aggiornato all'11/02/2021 (allegato 4 della circolare n. 6/2021), sul PDF ufficiale (D321) | —        |

## Modelli proposti presenti

| File                         | Base di legge                                                                         | Validità |
| ---------------------------- | ------------------------------------------------------------------------------------- | -------- |
| `patente-anamnestico.json`   | Art. 119, comma 3, del Codice della strada; allegato III del D.Lgs. 59/2011; artt. 320–323 del DPR 495/1992 | 3 mesi   |

## Segnaposto

- Paziente: `{{paziente.cognome}}`, `{{paziente.nome}}`, `{{paziente.sesso}}`, `{{paziente.nato_a}}`, `{{paziente.nato_il}}`, `{{paziente.codice_fiscale}}`, `{{paziente.residenza}}`; dal D321 `{{paziente.provincia_nascita}}` (dalla banca dati dei comuni), `{{paziente.comune_residenza}}`, `{{paziente.provincia_residenza}}`, `{{paziente.indirizzo}}`, `{{paziente.numero_civico}}`, `{{paziente.cap}}`, `{{paziente.telefono}}`, `{{paziente.email}}`.
- Medico: `{{medico.nome_cognome}}`, `{{medico.codice_fiscale}}`, `{{medico.codice_regionale}}`; dal D321 `{{medico.timbro}}`, il testo del timbro dell'impaginazione.
- Rilascio: `{{rilascio.luogo}}`, `{{rilascio.data}}`.
- Campi del modello: `{{campo.<key>}}`; le date si stampano come GG/MM/AAAA.
