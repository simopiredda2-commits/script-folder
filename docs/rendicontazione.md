# Rendicontazione degli accordi

La rendicontazione che gli accordi chiedono al medico, oltre alle prestazioni aggiuntive (`docs/ppip.md`). Il primo pezzo sono gli accessi a domicilio (D353), il secondo l'elenco dei vaccinati antinfluenzali (D354); screening e indicatori di AFT seguono, con i valori «da completare» dove mancano le regole dell'ASL (D287).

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

## Vaccinati antinfluenzali (D354)

**Che cosa chiede l'accordo.** L'AIR 2024 del Piemonte (art. 37, punto 7) chiede l'elenco nominativo dei vaccinati, con la data di nascita e, fino a 64 anni, la categoria di rischio, sul portale indicato dalla Regione, entro il 31 gennaio dell'anno dopo; il compenso è quello dell'allegato 6 dell'ACN. Il testo è nel pacchetto del Piemonte, con la fonte, e la pagina dell'elenco lo mostra da lì.

**Dove si scrivono stagione e categoria.** Nella vaccinazione, fra le voci cliniche. Quando il vaccino scelto dalla banca dati è un antinfluenzale (ATC J07BB), il programma propone la stagione della data: da agosto quella che comincia quell'anno. La categoria la sceglie il medico fra quelle della stagione, raccolte per gruppo, con la descrizione e la fonte sotto: il programma non la propone (regola 3). Stagione e categoria si controllano sul catalogo; una categoria senza la stagione non si scrive. La vaccinazione fotografa l'archivio del paziente: l'elenco è dell'archivio in cui il paziente era quando è stato vaccinato, anche se poi cambia medico. Per correggere si annulla la voce e se ne scrive una nuova.

**Il catalogo delle categorie.** Una stagione per file, nazionale più regionale; le categorie della regione con lo stesso codice prendono il posto di quelle nazionali.

| Livello   | File                                                                   | Che cosa c'è                                                                                                                                                  | Fonte                                                                                                                                       |
| --------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Nazionale | `packages/reference/data/antinfluenzale/stagione-2026-2027.json`       | 29 categorie in quattro gruppi, con le descrizioni stampate e codici nostri; le patologie a)–l) una per una                                                   | Circolare del Ministero della Salute del 23/06/2026, prot. 0005134, paragrafo 4.3.3, Tabella 2                                              |
| Piemonte  | `packages/regions/piemonte/data/antinfluenzale/air-piemonte-2024.json` | Che cosa chiede l'accordo per l'elenco; per la stagione 2026-2027 il giorno da cui vaccinano i medici (13/10/2026), la registrazione, il personale scolastico | AIR 2024, art. 37, punto 7; nota della Direzione Sanità prot. 22528 del 25/09/2026; pagina della Regione «Vaccinazione antinfluenzale 2026» |

Una stagione nuova è un file nuovo, con la circolare dell'anno; il pacchetto della regione aggiunge la sua stagione quando c'è la nota della Regione. Le fonti, con le impronte, sono in `docs/provenienze.md`, «Vaccinazioni antinfluenzali».

**L'elenco della stagione.** Dall'archivio, sezione «Vaccinazioni antinfluenzali», o dai riepiloghi: le vaccinazioni in vigore con quella stagione, per cognome, con la data di nascita, l'età il giorno della vaccinazione e la categoria; «Da scegliere» dove l'accordo la vuole e manca; sopra, che cosa chiede l'accordo, con la scadenza. Sotto, le vaccinazioni con un vaccino antinfluenzale nei mesi della stagione (dal 1° agosto al 31 luglio) ma senza la stagione: nell'elenco non entrano. Lo leggono il titolare dell'archivio e la segreteria; non chi ha solo l'accesso concesso. Le vaccinazioni riservate le vede solo il medico: alla segreteria la pagina dice che non ci sono, senza contarle.

**Il CSV.** Due formati, descritti come dati in `apps/api/distinte/antinfluenzale-formati.json`:

- «elenco-vaccinati»: cognome, nome, codice fiscale, data di nascita, data della vaccinazione, categoria e descrizione della categoria, i campi che l'accordo chiede;
- «registro-vaccinazioni»: una riga per vaccinazione, con l'età, il vaccino, l'AIC e il lotto.

Il formato del portale si aggiunge ai dati quando la Regione lo dirà. Ogni lettura e ogni scaricamento restano nel registro degli accessi, paziente per paziente.

**Che cosa controllare** (`docs/avanzamento.md`, «Che cosa resta aperto»):

- con la Dr.ssa Rocca, le categorie trascritte e il personale scolastico; se nell'elenco vanno anche i vaccinati che hanno comprato il vaccino;
- con l'ASL, l'allegato «Nota informativa sulla vaccinazione antinfluenzale» della nota della Regione, che non è sulle pagine della Regione né dell'ASL TO4; se i 64 anni si contano il giorno della vaccinazione, come fa il programma; quale voce delle prestazioni aggiuntive paga la vaccinazione: il programma non la scrive da solo;
- con il CSI, il portale: nome, formato e codici delle categorie; un formato da aggiungere ai dati, o un invio da fare nel pacchetto del Piemonte.
