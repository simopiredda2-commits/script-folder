# Rendicontazione degli accordi

La rendicontazione che gli accordi chiedono al medico, oltre alle prestazioni aggiuntive (`docs/ppip.md`). Il primo pezzo sono gli accessi a domicilio (D353); vaccinazioni antinfluenzali, screening e indicatori di AFT seguono, con i valori «da completare» dove mancano le regole dell'ASL (D287).

## Accessi a domicilio (D353)

**Dove si scrivono.** Nella nota del diario, con il contatto «A domicilio»: ora di inizio e di fine (obbligatorie, come vogliono i requisiti), poi, se il paziente è in un programma, l'assistenza e le voci da rendicontare, scelte fra quelle del catalogo dello studio. Il testo della nota resta l'atto clinico del medico. Le voci si fotografano con il compenso, la fonte e la versione del catalogo: un catalogo nuovo non cambia gli accessi già scritti. Per correggere un accesso si annulla la nota e se ne scrive una nuova.

**Il catalogo delle cure domiciliari.** È un dato versionato, nazionale più regionale; le voci della regione con lo stesso codice prendono il posto di quelle nazionali.

| Livello   | File                                                                | Assistenze e voci                                                                                                                                                                   | Fonte                                             |
| --------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Nazionale | `packages/reference/data/domiciliari/acn-2022-2024.json`            | ADI e ADP: accesso a 18,90 euro; riepilogo al Distretto entro il giorno 10 del mese dopo                                                                                            | ACN 2022-2024, allegati 9 e 8, artt. 5 e 6        |
| Piemonte  | `packages/regions/piemonte/data/domiciliari/air-piemonte-2024.json` | ADI: attivazione e dimissione a 75 euro, accesso a 27 euro; ADP-PID: scheda a 75 euro (con la prima visita), visita a 40 euro, rendicontate a ogni visita sul portale della Regione | AIR 2024, art. 35, commi 2 e 3, e norma finale 12 |

Le pagine dell'ACN con gli allegati 8 e 9 sono immagini: lette a vista il 4/12/2026 (`docs/provenienze.md`, «Cure domiciliari»). Gli AIR del 2025 e del 2026 non cambiano l'art. 35 né la norma finale 12.

**Il riepilogo del mese.** Dall'archivio, sezione «Accessi a domicilio», o dai riepiloghi: per assistenza, con il numero degli accessi di ogni assistito, l'importo e la scadenza che dice il catalogo; sotto, tutti gli accessi del mese. Le note annullate non contano. Lo leggono il titolare dell'archivio e la segreteria; non chi ha solo l'accesso concesso.

**Il CSV.** Due formati, descritti come dati in `apps/api/distinte/domiciliari-formati.json`:

- «acn-riepilogo»: assistenza, cognome, nome e numero degli accessi, una riga per assistenza e paziente (ACN, allegati 8 e 9, art. 6, comma 1);
- «registro-accessi»: data, ore, assistito con il codice fiscale, assistenza, voci e importo, una riga per accesso.

Il CSV non ha il testo delle note. Ogni lettura e ogni scaricamento restano nel registro degli accessi, paziente per paziente.

**Che cosa controllare** (`docs/avanzamento.md`, «Che cosa resta aperto»):

- con la Dr.ssa Rocca, le voci e i compensi del catalogo, e che l'accesso ADI dell'AIR (27 euro) prenda il posto di quello dell'ACN;
- con l'ASL, come vuole il riepilogo dell'ADI e dell'ADP;
- con il CSI, il portale per l'ADP-PID: un formato da aggiungere ai dati, o un invio da fare nel pacchetto del Piemonte.
