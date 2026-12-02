# Certificati di infortunio all'INAIL

Il medico che presta la prima assistenza scrive il certificato medico di infortunio sul lavoro e lo manda all'INAIL entro le 24 del giorno dopo la visita. Il programma lo propone dalla cartella, lo controlla come le specifiche e le tabelle dell'INAIL, lo mette nel file XML per l'«Invio tramite file» sul sito dell'INAIL e tiene il protocollo che il sito dà. Decisione D318; fonti lette e verificate il 2/12/2026.

## Fonti

Tutte in `docs/provenienze.md`, sezione «Certificati medici dell'INAIL», con byte e impronte.

- **Art. 53 del DPR 1124/1965**, nel testo vigente dal 24/09/2015 (d.lgs. 151/2015, art. 21): invio per via telematica, contestuale alla compilazione.
- **Manuale utente «Certificati medici di infortunio» V1.05** (13/05/2026): termine (§ 2.3), invio tramite file (§ 6), certificati inviati e PDF (§ 7), forma del protocollo.
- **Specifiche dello schema XML 2.1** (in vigore dal 13/05/2026) e **schema `CertificatiInfortunioOffLineV2_1`**, copiato senza modifiche in `packages/integrations/inail-ufficiale/`: campi, lunghezze, formati, controlli, identificativo del certificato.
- **Tabelle di decodifica**: comuni con codice ISTAT, ASL, sedi INAIL e CAP (V4.0, in esercizio dal 22/05/2026); nazioni e cittadinanze (V1.0 dell'11/06/2021).
- **Circolari INAIL** n. 10 del 21/03/2016 (che cosa riceve il lavoratore, che cosa dà al datore di lavoro), n. 25 del 14/06/2022, n. 17 del 29/04/2026 (modello unico) e n. 23 dell'11/05/2026 (servizio nuovo dal 13/05/2026).

## Il certificato

Il modulo segue le sezioni del modulo dell'INAIL:

| Sezione              | Che cosa                                                                                                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dati del certificato | Tipo (primo, continuativo, definitivo), data della visita e del rilascio, comune della visita, malattia infettiva; l'identificativo lo dà il programma.                                                     |
| Evento               | Come dichiarato dal lavoratore: data (con la malattia infettiva, data di manifestazione) e ora, luogo, comune (in Italia o all'estero), indirizzo, abbandono del lavoro, cause e circostanze, accertamenti. |
| Dati sanitari        | Esame obiettivo, diagnosi, prognosi (periodo, assenza di prognosi, prognosi riservata, nessuna), prescrizioni, osservazioni, esiti precedenti, invalidità riconosciute, ricovero, decesso.                  |
| Lavoratore           | Codice fiscale, nome, sesso, nascita (comune valido alla data di nascita, o nazione), cittadinanza, recapiti (almeno uno), residenza, domicilio, domicilio per le cure.                                     |
| Rapporto di lavoro   | Facoltativo: datore di lavoro, sede, mansione.                                                                                                                                                              |

La bozza si propone dalla cartella: lavoratore dall'anagrafica, comune di nascita dal codice catastale (anche dal codice fiscale), comuni della residenza e dello studio con l'ASL quando il comune ne ha una sola, telefono con il prefisso 39 se il numero è italiano, mansione dalla professione. Il medico completa e corregge; le correzioni restano nel certificato.

Comuni e nazioni si cercano per nome nelle tabelle dell'INAIL e si scelgono: il certificato porta il codice ISTAT del comune valido alla data che conta (per il luogo di nascita la data di nascita) e il codice della nazione. CAP e ASL si scelgono fra quelli del comune. Senza le tabelle i codici si scrivono a mano, e la pagina lo dice.

## Controlli

Prima del file il programma ripete i controlli delle specifiche 2.1, con le parole dei campi:

- obbligatorietà, lunghezze e formati dello schema; i caratteri che un file XML non ammette;
- le regole fra i campi: la prognosi secondo i casi, la data del decesso con l'autopsia e il riscontro diagnostico, la malattia infettiva e l'abbandono del lavoro, almeno un recapito, il domicilio in Italia con la residenza all'estero;
- con le tabelle dell'INAIL: comune della visita nel foglio delle ASL, comune di nascita valido alla data di nascita con il suo codice nel codice fiscale (all'estero la nazione), ASL e CAP del comune scelto, nazioni e cittadinanza.

Sono controlli di forma: nessuna valutazione clinica (regola 3). Restano dell'INAIL quelli che chiedono i suoi archivi, come l'identificativo già usato.

## Ciclo

| Stato                | Come si arriva                                                                   | Che cosa si fa                                                                                   |
| -------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Bozza                | «Nuovo certificato di infortunio», o «Continuativo» e «Definitivo» da un inviato | Modifica, controlli, «Prepara il file per l'INAIL», scarto con il motivo                         |
| Nel file per l'INAIL | Il file con il certificato è pronto                                              | Scaricare il file, caricarlo sul sito dell'INAIL, segnare il protocollo; riaprire per correggere |
| Inviato              | Il protocollo dato dal sito, con il giorno dell'invio                            | Copia per il lavoratore, dati per il datore di lavoro, continuativo, definitivo                  |
| Scartato             | Mai arrivato all'INAIL                                                           | Nulla: i dati restano, con il motivo                                                             |

Il file porta fino a 20 certificati dello stesso medico e dello stesso archivio. Resta com'è stato scritto, con l'impronta, e si scarica di nuovo identico. Un certificato riaperto torna bozza: il file di prima non va caricato.

L'identificativo è il progressivo del medico, che non si azzera e che l'INAIL non accetta due volte. Chi ha già mandato certificati con un altro programma sceglie il primo numero in «Certificati di infortunio da inviare».

## Copie per il lavoratore

Dalla circolare INAIL n. 10 del 2016: il medico dà al lavoratore il certificato con il numero identificativo, la data di rilascio e i giorni di prognosi; il lavoratore dà al datore di lavoro questi tre dati.

- **Copia per il lavoratore** (PDF): i tre dati in testa, poi tutto il certificato in righe, con i nomi dei comuni e delle nazioni; luogo e data, firma del medico.
- **Dati per il datore di lavoro** (PDF): il lavoratore e i tre dati. Niente diagnosi, esame obiettivo o cause dell'evento.

Si stampano dal file in poi. Prima il certificato può ancora cambiare.

## Dove si vede

- **Cartella › Infortunio sul lavoro**: i certificati del paziente con lo stato e il termine, il modulo, le azioni. Solo medici.
- **Archivio › Certificati di infortunio** (`/archivio/infortuni`): i certificati del medico ancora da mandare, con la scelta per il file, i file preparati e il numero dei certificati.
- **Oggi**: la coda «Certificati di infortunio da inviare all'INAIL», con l'avviso quando il termine è all'ultimo giorno o passato, e i pazienti.

## Chi fa che cosa

Il certificato contiene la diagnosi: lo scrivono e lo leggono solo i medici, con il registro degli accessi per ogni azione. Il certificato è del medico che lo scrive: gli altri medici dell'archivio lo leggono e ne stampano le copie, ma non lo cambiano; il tentativo va nel registro come negato. Il file lo scarica solo il medico che lo ha preparato. La segreteria non vede i certificati di infortunio.

## Prove

- Dominio: controlli dello schema e delle tabelle, termine, stati (`packages/domain/test/certificato-infortunio*.test.ts`).
- File: XML controllato con lo schema ufficiale (`packages/integrations/test/inail-*.test.ts`).
- Tabelle: lettore e importazione dal sito d'esempio (`packages/reference/test/inail-tabelle.test.ts`, `apps/api/test/banche-dati.test.ts`).
- Servizio: bozza dalla cartella, controlli, file, protocollo, copie, permessi, registro, Oggi (`apps/api/test/certificato-infortunio.test.ts`).
- Browser: dal menu della cartella al protocollo, con accessibilità e misure dei bersagli (`apps/api/test/e2e/interfaccia.test.ts`); nella dimostrazione fino al file e alla copia nel visore.

I pazienti di prova nascono in comuni immaginari (codici con la X): le banche dati d'esempio aggiungono questi comuni alle tabelle dell'INAIL, in una serie a sé che uno studio vero non ha.

## Da completare, non provato

- **Invio dal programma** con il servizio dei gestionali dell'INAIL (CMI Gest): un pezzo a sé, con un simulatore (D319).
- **Certificato di malattia professionale** (Mod. 5 SS bis) e **Mod. 500** per gli infortuni domestici: dopo.
- **Non provato**: il file caricato sul sito vero dell'INAIL, che vuole il medico con le sue credenziali (prova del collaudo); `sync/` sul sito vero dell'INAIL; le tabelle vere importate nel database.
