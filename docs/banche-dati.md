# Banche dati pubbliche (tappa 5)

Il servizio importa nel database ciò che `sync/` scarica e controlla. Lo script resta com'è: l'importazione legge la sua cartella (`--dest`), cioè `stato.json` e i file in `correnti/`, e non scarica nulla.

```
sync/banche_dati.py  →  dati-pubblici/correnti/…, stato.json  →  importazione  →  database  →  regole e ricerche
                                                       ↑
                              trascrizioni controllate dei PDF (A8)
```

## Che cosa si importa

| Tipo                        | Da dove                                                                                                                                                                   | Come            | Serve per                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------ |
| `farmaci`                   | AIFA, anagrafica delle confezioni (CSV)                                                                                                                                   | file di `sync/` | ricerca farmaci, R22 (D210)                                                                |
| `farmaci_classe`            | AIFA, classe A e H per principio attivo (CSV)                                                                                                                             | file di `sync/` | R8, prezzo, equivalenti                                                                    |
| `farmaci_trasparenza`       | AIFA, lista di trasparenza dei farmaci equivalenti (CSV)                                                                                                                  | file di `sync/` | prezzo di riferimento, equivalenti (D202)                                                  |
| `farmaci_carenti`           | AIFA, elenco dei medicinali carenti (CSV)                                                                                                                                 | file di `sync/` | R21, carenze in terapia e in Oggi (D202)                                                   |
| `registri_aifa`             | AIFA, registri di monitoraggio e piani terapeutici attivi (CSV)                                                                                                           | file di `sync/` | dati del farmaco, per ATC (D206)                                                           |
| `farmaci_dpc`               | Regione Piemonte, farmaci PHT in DPC (PDF)                                                                                                                                | trascrizione    | R5, R7, indicazione DPC                                                                    |
| `comuni`                    | ISTAT, elenco dei comuni (XLSX)                                                                                                                                           | file di `sync/` | anagrafica, codice fiscale, D12                                                            |
| `prestazioni`               | Regione Piemonte, catalogo delle prestazioni (PDF)                                                                                                                        | trascrizione    | ricerca prestazioni, R14                                                                   |
| `esenzioni`                 | DPCM LEA e atti regionali (PDF)                                                                                                                                           | trascrizione    | R9                                                                                         |
| `esenzioni_prestazioni`     | DPCM LEA, allegato 8, terza parte (da trascrivere); la D.D. 1167/2022 della Regione Piemonte è superata (D328)                                                            | trascrizione    | R17                                                                                        |
| `diagnosi`                  | Ministero della salute, manuale ICD-9-CM 2007 (PDF) e DM 28/10/2020                                                                                                       | trascrizione    | ricerca delle diagnosi (D186)                                                              |
| `diagnosi_indice`           | Ministero della salute, manuale ICD-9-CM 2007 (PDF), indice alfabetico delle malattie e dei traumatismi                                                                   | trascrizione    | codici proposti dalle parole del medico (D455)                                             |
| `diagnosi_sigle`            | elenco delle sigle delle diagnosi, scritto dalle fonti ufficiali che le dicono per intero, con la voce dell'indice alfabetico                                             | trascrizione    | codici proposti dalle sigle del medico (D459)                                              |
| `diagnosi_icd10im`          | Ministero della Salute, elenco sistematico ICD-10-IM (XLSX)                                                                                                               | file di `sync/` | problemi in ICD-10-IM (D311)                                                               |
| `transcodifica_icd10im`     | Ministero della Salute, transcodifica ICD-9-CM e ICD-10-IM (XLSX)                                                                                                         | file di `sync/` | codice ICD-9-CM per le uscite (D311)                                                       |
| `prestazioni_aggiuntive`    | ACN 2022-2024, allegato 6, e AIR del Piemonte 2024 (PDF)                                                                                                                  | trascrizione    | prestazioni aggiuntive e distinta (D212)                                                   |
| `presidi`                   | DPCM LEA, allegato 3 (Gazzetta del 2017); poi l'allegato 2                                                                                                                | trascrizione    | scelta del presidio con il codice (D218)                                                   |
| `inail_comuni`              | INAIL, tabelle del certificato di infortunio: tutti i comuni, anche cessati, con i periodi di validità (XLSX, foglio COMUNI)                                              | file di `sync/` | luogo di nascita valido alla data di nascita, codice catastale del codice fiscale (D318)   |
| `inail_asl`                 | INAIL, stesso file: ASL dei comuni attivi (foglio ISTAT_ASL)                                                                                                              | file di `sync/` | ASL di residenza e domicilio nel certificato di infortunio (D318)                          |
| `inail_cap`                 | INAIL, stesso file: CAP e sede INAIL competente dei comuni attivi (foglio SEDI_INAIL_CAP)                                                                                 | file di `sync/` | CAP e sede INAIL (D318)                                                                    |
| `inail_nazioni`             | INAIL, nazioni e cittadinanze (XLSX)                                                                                                                                      | file di `sync/` | nazione e cittadinanza con il codice Belfiore (D318)                                       |
| `malattie_professionali`    | DM 15/11/2023, elenco delle malattie dell'art. 139 (Gazzetta del 13/01/2024, PDF)                                                                                         | trascrizione    | lista, codice identificativo e ICD-10 nel certificato di malattia professionale (D320)     |
| `malattie_infettive`        | DM 7/8/2026, allegato A, elenco delle malattie infettive sottoposte a sorveglianza (Gazzetta del 29/10/2026, PDF), con i codici PREMAL e l'allerta delle specifiche v1.15 | trascrizione    | malattia, codici e termine nella segnalazione di malattia infettiva all'ASL (D426)         |
| `documentazione_disabilita` | DM 10/4/2025, n. 94, documentazione da allegare al certificato medico introduttivo per diabete di tipo 2, autismo e sclerosi multipla (Gazzetta del 27/06/2025, PDF)      | trascrizione    | documentazione per i codici ICD-9-CM scelti nel certificato introduttivo per l'INPS (D427) |

Non importati per ora: l'elenco dei registri AIFA chiusi. Si aggiungono con un tipo e una mappatura nuovi. Le diagnosi ICD-9-CM: `docs/icd9cm.md`. ICD-10-IM: `docs/icd10im.md`; i dati veri non sono nel programma, per la licenza (D311).

L'anagrafica porta anche lo **stato amministrativo** della confezione («Autorizzata» o «Sospesa»), per le variazioni AIFA sui farmaci in terapia (D205), e i **collegamenti alla scheda tecnica e al foglio illustrativo** del farmaco nella Banca Dati Farmaci dell'AIFA (LINK_RCP, LINK_FI): l'importazione accetta solo la forma del servizio, e la consultazione li mostra solo in https su aifa.gov.it e per il farmaco del loro AIC. Il programma non scarica i documenti: il medico li apre sul sito dell'AIFA (D391).

## Lettura dei file

- **CSV**: come `sync/` (`ispeziona_csv`). Codifica utf-8 (con o senza BOM), poi cp1252, poi latin-1. Separatore: il più frequente nella prima riga tra `;` `,` tab `|`. Campi tra virgolette e virgolette raddoppiate come il modulo `csv` di Python. Una prova confronta, cella per cella, il lettore con Python sugli stessi file.
- **XLSX**: il primo foglio, o quello che la mappatura nomina (`foglio`: le tabelle dell'INAIL hanno copertina, introduzione e versioni prima dei dati, D318); testi condivisi o in linea, celle mancanti come testo vuoto, numeri come li scrive il file (una data di Excel resta il numero dei giorni: vedi `dateExcel`). Lettore minimo su `fflate`.
- **Intestazioni**: confrontate senza date, senza maiuscole e con gli spazi compattati, con le stesse espressioni di `sync/` (`_norma_cella`). Così «Prezzo al 15/6/2026» e «Prezzo al 30/6/2026» sono la stessa colonna. Anche questo lo verifica una prova contro Python.
- L'intestazione si cerca nelle prime 20 righe: la prima che contiene tutte le colonne della mappatura.

## Mappature

`packages/reference/data/mappature.json` collega le colonne dei file ai campi dei tipi (D54). Per ogni mappatura:

- `fonte` e `chiave`: il file in `correnti/<fonte>/<chiave>`; `*` vale qualsiasi testo (la cartella AIFA davanti alla chiave può cambiare);
- `colonne`: campo → intestazione; `null` = **da completare**. Con `*` l'intestazione vale per qualunque testo in quel punto e gli spazi non contano: solo dove il file mette la versione o la spiegazione dei valori nel nome della colonna (ICD-10-IM, D311). Due colonne che rispondono alla stessa intestazione fermano il file;
- `costanti`: campo → valore uguale per tutto il file (la classe di un elenco);
- `nessunValore`: campo facoltativo → espressioni (su tutta la cella) dei valori che nel file vogliono dire «nessun valore», per esempio «-» al posto di un prezzo. Solo quelli visti nei file veri, con il motivo nella nota; il rapporto d'importazione dice quante celle sono state lette così (D148);
- `zeriDavanti`: campo → lunghezza. Un codice di sole cifre più corto riprende gli zeri davanti che il file ha tolto (l'AIC della lista di trasparenza, D202); il rapporto d'importazione dice quanti valori. Un codice con altri caratteri resta com'è, e il controllo della forma lo segnala;
- `valori`: campo → valore della cella → valore da usare, dove il file scrive con un numero ciò che il tipo dice a parole (i segni 0, 1 e 2 dell'elenco ICD-10-IM, D311). Un valore che la mappatura non elenca resta com'è, e il controllo del campo lo rifiuta;
- `saltaRigheSenza`: campi senza i quali una riga si salta invece di fermare il file. Solo dove il file vero ha righe che non sono dati (la coda dell'elenco dei registri AIFA, D206); il rapporto dice quante righe;
- `foglio`: per un XLSX, il foglio con i dati, per nome. Lo stesso file può avere più mappature, una per foglio: il rapporto ha una riga per foglio e ogni foglio è una serie a sé, con la stessa impronta (le tabelle dell'INAIL, D318). Un foglio che non c'è ferma il file;
- `dateExcel`: campi data che il file scrive come data di Excel, cioè il numero dei giorni dal 30/12/1899 in una cella con il formato data (46023 è l'1/1/2026). Diventano giornate solo i numeri interi dal 61 (1/3/1900: prima Excel conta un 29/2/1900 che non esiste); il rapporto dice quante. Solo dove il file vero lo fa: nelle tabelle dell'INAIL, le date dei comuni della Sardegna passati alle province nuove (D318). Senza, il numero resta un valore fuori forma e il file non entra;
- `vecchiaDopoGiorni`: soglia di A6; `null` = da completare (D62).

I campi possono essere testo (con la forma attesa: AIC, ATC, codice catastale), numero (scritto all'italiana o con il punto; l'euro in fondo, «5,63 €», non fa parte del numero), sì o no, data (GG/MM/AAAA o AAAA-MM-GG, solo date vere: niente 31/02) e periodo («GG/MM/AAAA - GG/MM/AAAA», salvato in due date; D311).

**Versioni con il periodo nelle righe** (ICD-10-IM, D311). Una versione vale dal primo giorno di validità delle sue righe («periodo»), non dal giorno dello scaricamento; a una data contano solo le righe il cui periodo la comprende. Così una versione nuova scaricata prima della sua entrata in vigore non copre quella che vale ancora.

Stato, con la data della lettura in ogni riga:

| Mappatura                                                 | Stato                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `istat-comuni`                                            | Completa. Intestazioni lette dal file ISTAT al 21/02/2026 tramite un'estrazione testuale: da confermare (D56)                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `aifa-anagrafica`                                         | Completa (D148). Intestazioni lette il 18/11/2026 da `confezioni_fornitura.csv`: 160.101 righe, tutti gli AIC di 9 cifre e tutti gli ATC nella forma attesa. Con la ditta titolare dell'AIC (`RAGIONE_SOCIALE`, D151) e lo stato amministrativo (`STATO_AMMINISTRATIVO`, D205: nel file del 20/11/2026, 160.067 «Autorizzata» e 33 «Sospesa»). Ricontrollata il 3/12/2026 sul file scaricato quel giorno (D326): stesse intestazioni; 160.071 righe, tutti gli AIC di 9 cifre e tutti gli ATC nella forma attesa; 160.038 «Autorizzata» e 33 «Sospesa»                                 |
| `aifa-classe-a`                                           | Completa (D148). File del 30/6/2026 in cp1252: 10.766 righe, AIC e prezzi tutti validi. **Non ha la colonna della nota AIFA**. Ricontrollata il 3/12/2026 sul file del 31/7/2026, il più recente sulla pagina (D326): stesse intestazioni, tranne la data nella colonna della lista di trasparenza, che non si importa; 10.767 righe, AIC e prezzi tutti validi (tre prezzi senza i decimali)                                                                                                                                                                                          |
| `aifa-classe-h`                                           | Completa (D148). File del 30/6/2026: 2.487 righe; l'intestazione «Codice AIC» va a capo dentro le virgolette; 117 prezzi senza valore («-» e il prezzo dell'ossigeno a metro cubo, `nessunValore`). Ricontrollata il 3/12/2026 sul file del 31/7/2026 (D326): stesse intestazioni; 2.497 righe, tutti gli AIC di 9 cifre; ancora 117 prezzi senza valore (31 «-» e 86 a metro cubo)                                                                                                                                                                                                    |
| `aifa-trasparenza`                                        | Completa (D202). File del 19/11/2026, prezzi del 16/11/2026, cp1252: 8.598 righe, nessun problema. AIC senza gli zeri davanti (`zeriDavanti`: 8.594 con 8 cifre, 4 con 7); gruppi di equivalenza uguali a quelli della classe A (8.400 AIC in comune). **La colonna «Nota» è un'annotazione in parole, non la nota AIFA** (corregge D148). Soglia: 32 giorni. Ricontrollata il 3/12/2026 (D326): sulla pagina c'è lo stesso file, con la stessa impronta; con la lista di classe A del 31/7/2026 gli AIC in comune sono 8.441, tutti con lo stesso gruppo di equivalenza               |
| `aifa-carenti`                                            | Completa (D202). File aggiornato al 17/11/2026, cp1252: 2.516 righe, nessun problema. Intestazione alla terza riga; «Nota AIFA» è un testo che va a capo nelle virgolette; tre AIC compaiono due volte. Nessuna soglia: AIFA non dichiara una cadenza. Ricontrollata il 3/12/2026 sul file aggiornato all'1/12/2026 (D326): stesse colonne, ancora cp1252 con l'intestazione alla terza riga; 2.539 righe, nessun problema; ancora tre AIC due volte                                                                                                                                   |
| `aifa-registri`                                           | Completa (D206). File del 19/11/2026, utf-8 con BOM: 374 registri, nessun problema; nessun AIC, si collegano per ATC. Alcuni ATC fra spazi (la lettura li toglie); due righe in fondo senza il farmaco, saltate e contate (`saltaRigheSenza`). Nessuna soglia: AIFA non dichiara una cadenza. Ricontrollata il 3/12/2026 (D326): sulla pagina c'è lo stesso file del 19/11/2026, con la stessa impronta                                                                                                                                                                                |
| `salute-icd10im-elenco`, `salute-icd10im-transcodifica`   | Complete (D311), con le colonne lette l'1/12/2026 nei file della versione gamma 2.2 attraverso un servizio che legge le pagine: il sito del Ministero blocca questo ambiente. Le intestazioni della tabella di transcodifica intera sono da confermare al primo giro. I file veri non sono stati importati (licenza CC BY-NC-ND 4.0, `docs/icd10im.md`)                                                                                                                                                                                                                                |
| `inail-comuni`, `inail-asl`, `inail-cap`, `inail-nazioni` | Complete (D318). Colonne lette il 2/12/2026 nei file della pagina delle tabelle di decodifica del certificato di infortunio, letta con un servizio che legge le pagine; i file veri, provati con il lettore del programma fuori dal repository: comuni 16.439 righe (7.894 attivi; 377 inizi e 377 fini scritti come date di Excel), ASL 7.899, CAP 8.456, nazioni 296, nessun problema. Nel foglio delle ASL restano tre comuni cessati nel 2026 (Lirio, Castegnero, Nanto); i CAP coprono esattamente i comuni attivi. Nessuna soglia di vecchiaia: l'INAIL non dichiara una cadenza |
| `trascrizione-*`                                          | Complete: il formato è nostro (sotto)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

**Se AIFA cambia le colonne.** `sync/` mette il file nuovo «da verificare» (colonne cambiate). Dopo il controllo: si correggono i nomi delle colonne nella mappatura, si alza la `versione` del file e si rilancia l'importazione. Con una colonna nulla il rapporto dice «mappatura da completare» e riporta l'intestazione vera, letta da `stato.json`.

## Trascrizioni dei PDF (A8)

I PDF non si estraggono da soli. Una persona copia i dati in un CSV (UTF-8, separatore `;`) e compila una scheda JSON con lo stesso nome, accanto al CSV (D57):

```json
{
  "tipo": "farmaci_dpc",
  "serie": "piemonte-dpc",
  "fonte": "piemonte_dpc",
  "chiave": "farmaci_pht_dpc.pdf",
  "sha256_origine": "impronta SHA-256 del PDF, come in stato.json",
  "atto": "Elenco dei farmaci PHT in DPC, aggiornamento del …",
  "in_vigore_dal": "AAAA-MM-GG",
  "trascritto_da": "Nome e cognome",
  "trascritto_il": "AAAA-MM-GG",
  "controllato_da": "Nome e cognome"
}
```

- `fonte`, `chiave` e `sha256_origine` vanno indicati tutti e tre, oppure nessuno (atto che `sync/` non scarica: si importa con la nota «origine non verificabile»).
- Se il PDF in uso in `sync/` ha un'impronta diversa, la trascrizione è **superata** e non entra: va trascritta la versione nuova. L'impronta si guarda prima del controllo: una trascrizione da controllare il cui PDF è cambiato è superata (D327).
- `altre_origini` (facoltativo, D327): gli altri PDF da cui viene la trascrizione, quando ne unisce più d'uno, ognuno con `fonte`, `chiave` e `sha256_origine`, controllati come il primo. Vale solo con il primo file d'origine. Oggi la usa la scheda delle note del nomenclatore (allegati 4 e 4D del DPCM LEA).
- Un PDF che non ha dati per il programma si dichiara letto in `letti-senza-dati.json`, con la sua impronta (D327, «Ripasso delle fonti dei LEA» più sotto).
- `serie` (facoltativa) lega le versioni successive della stessa tabella, per esempio due determine sul catalogo.
- `ambito` (facoltativo, D232) dice dove vale l'atto: `{"regione": "Piemonte"}`, `{"asl": "ASL TO3"}` o tutti e due. Senza, l'atto vale in tutta Italia. Oggi lo legge il catalogo delle prestazioni aggiuntive: un accordo aziendale vale solo per gli archivi della sua ASL, uno regionale solo per gli studi della sua regione. I nomi si confrontano senza maiuscole, accenti e segni. **Una serie vale in un solo ambito** (D239): una versione nuova dice lo stesso ambito delle versioni di prima, altrimenti l'importazione si ferma con «ambito_diverso» (l'atto di un'altra regione o di un'ASL va in una serie sua, campo `serie`). Un atto `solo_modifiche` che non ripete l'ambito lo eredita dalla versione che modifica. Un ambito sbagliato si corregge reimportando lo stesso CSV, alla stessa data, con l'ambito giusto: la versione nuova sostituisce quella sbagliata, che resta nello storico. Lo stesso codice due volte in una tabella delle prestazioni aggiuntive ferma l'importazione.
- **Da controllare (D159).** Finché nessuno l'ha controllata, `controllato_da` è `null`: la trascrizione non entra in uso e ogni importazione la segnala come «trascrizione da controllare», tra le cose da guardare a mano. Chi la controlla scrive nome e cognome; dal giro successivo entra, con il suo nome nella versione.

### Trascrizioni che il programma porta con sé (D159)

Le trascrizioni stanno in due posti (D295): quelle degli atti nazionali (diagnosi ICD-9-CM, allegati del DPCM LEA, prestazioni aggiuntive dell'ACN) in `packages/reference/data/trascrizioni/`, quelle degli atti di una regione nella cartella `data/trascrizioni/` del suo pacchetto regionale, per il Piemonte `packages/regions/piemonte/data/trascrizioni/` (catalogo, prestazioni aggiuntive dell'AIR). Il programma le legge tutte, nell'ordine: prima la nazionale, poi i pacchetti; lo stesso percorso in due cartelle non entra da nessuna delle due. Sono le cartelle per difetto: `BANCHE_DATI_TRASCRIZIONI` e `--trascrizioni` le sostituiscono con una cartella sola. Oggi:

| File (in `piemonte_catalogo/`, nel pacchetto) | Atto                                     | In vigore dal | Voci in vigore |
| --------------------------------------------- | ---------------------------------------- | ------------- | -------------- |
| `dd590-2026-allegato-a`                       | D.D. 590/2026, allegato A: il catalogo   | 21/09/2026    | 5107           |
| `dd710-2026-dal-2026-10-30`                   | D.D. 710/2026, allegati A e C, modifiche | 30/10/2026    | 5149           |
| `dd710-2026-dal-2027-01-13`                   | D.D. 710/2026, allegato B, modifiche     | 13/01/2027    | 5093           |

Sono estratte in automatico dai PDF e restano **da controllare**. Che cosa è diverso dal PDF e che cosa controllare: `docs/catalogo-regionale.md`.

| File (in `icd9cm/`)              | Atto                                                            | In vigore dal | Voci in vigore |
| -------------------------------- | --------------------------------------------------------------- | ------------- | -------------- |
| `icd9cm-2007-elenco-sistematico` | versione italiana 2007 della ICD-9-CM (DM 18/12/2008)           | 01/01/2009    | 16293          |
| `dm-2020-10-28-covid19`          | DM 28/10/2020, integrazioni per la COVID-19, modifiche          | 02/02/2021    | 16317          |
| `icd9cm-2007-indice-alfabetico`  | versione italiana 2007 della ICD-9-CM, indice alfabetico (D455) | 01/01/2009    | 75150          |
| `icd9cm-sigle-diagnosi`          | sigle delle diagnosi con la voce dell'indice alfabetico (D459)  | 01/01/2009    | 12             |

Estratte dal manuale da Simone, con un controllo esterno e le correzioni della simulazione del controllo; restano **da controllare** (le controlla la dottoressa). Che cosa è diverso dal PDF e che cosa controllare: `docs/icd9cm.md`.

| File (in `lea/`)                     | Atto                                                                                       | In vigore dal | Voci in vigore |
| ------------------------------------ | ------------------------------------------------------------------------------------------ | ------------- | -------------- |
| `allegato-8-malattie-croniche`       | DPCM LEA, allegato 8: codici delle malattie croniche (D190)                                | 30/10/2026    | 247            |
| `allegato-8-prestazioni`             | DPCM LEA, allegato 8, terza parte: prestazioni delle esenzioni (D338)                      | 30/10/2026    | 966            |
| `allegato-7-malattie-rare`           | DPCM LEA, allegato 7: codici delle malattie rare (D195)                                    | 30/10/2026    | 370            |
| `allegato-3-presidi`                 | DPCM LEA, allegato 3: presidi per diabete e malattie rare (D218)                           | 19/03/2017    | 30             |
| `allegato-2-ausili-monouso`          | DPCM LEA, allegato 2: ausili monouso, con l'allegato M del DM 3/8/2026 (D236)              | 30/10/2026    | 87             |
| `allegato-4a-densitometria`          | DPCM LEA, allegato 4A: fattori di rischio per la densitometria ossea (D350)                | 19/03/2017    | 44             |
| `allegato-9-assistenza-termale`      | DPCM LEA, allegato 9: assistenza termale, fino al 29/10/2026 (D350)                        | 19/03/2017    | 174            |
| `allegato-9-assistenza-termale-2026` | DM 3/8/2026, allegato F: assistenza termale, che sostituisce l'allegato 9 (D415)           | 30/10/2026    | 174            |
| `allegato-10-maternita`              | DPCM LEA, allegato 10: tutela della maternità, con gli aggiornamenti del 2026 (D350, D415) | 30/10/2026    | 94             |

Gli allegati 7 e 8 sono estratti in automatico dai PDF della pagina del Ministero (versione del 29/9/2026), l'allegato 2 dalle celle del PDF del Ministero, l'allegato 3 dalla Gazzetta del 2017. Tutti **da controllare** (sotto, «Esenzioni del DPCM LEA» e «Presidi del DPCM LEA»).

| File (in `ppip/`)          | Atto                                                                | In vigore dal | Voci |
| -------------------------- | ------------------------------------------------------------------- | ------------- | ---- |
| `acn-2022-2024-allegato-6` | ACN della medicina generale 2022-2024, allegato 6 (serie nazionale) | 15/01/2026    | 16   |
| `air-piemonte-2024`        | AIR del Piemonte 2024, art. 35, comma 4 (serie regionale)           | 01/01/2025    | 1    |

Trascritte qui dalle pagine 146 e 147 del supplemento della Gazzetta (lettura ottica, controllata a vista voce per voce) e dal PDF della delibera; restano **da controllare**. Il catalogo di un giorno unisce le serie in vigore nella regione e nell'ASL dell'archivio (`ambito`); a parità di codice vale la serie più recente, e a parità di data l'atto più vicino: ASL, poi regione, poi Italia (D213, D232). Così un accordo aziendale si aggiunge come serie nuova, con il suo ambito. Colonne: `codice`, `sezione`, `descrizione`, `autorizzazione` (sì/no), `compenso` (euro, con la virgola), `note`. Che cosa è diverso dagli atti e che cosa controllare: `docs/ppip.md`.

| File (in `malattie-professionali/`) | Atto                                                      | In vigore dal | Voci |
| ----------------------------------- | --------------------------------------------------------- | ------------- | ---- |
| `dm-2023-11-15-elenco-art-139`      | DM 15/11/2023, elenco delle malattie dell'art. 139 (D320) | 13/01/2024    | 380  |

Trascritta dalla griglia delle tabelle del PDF della Gazzetta n. 10 del 13/01/2024; resta **da controllare** (sotto, «Elenco delle malattie professionali (art. 139)»).

### Esenzioni del DPCM LEA (D190)

Che cosa c'è nella trascrizione dell'allegato 8:

- i 66 codici della prima parte, uno per condizione (013, 0A31, 0031…), con la descrizione della condizione; 0A02, 0B02 e 0C02, scritti insieme nell'elenco, sono tre codici;
- i 181 codici della tabella di corrispondenza, uno per malattia ICD9-CM (013.250, 0031.402…), descritti «condizione: malattia» quando le due sono diverse. Le celle che nel PDF vanno a capo, sopra e sotto la riga del codice, sono ricomposte;
- HIV-2 (p. 6) non è un codice a parte: è 020.042 con il codice aggiuntivo 079.53;
- il testo è come stampato (anche «cretinina» nella condizione 061), tranne gli spazi dopo una parentesi aperta e il punto e virgola alla fine delle malattie in elenco.

Che cosa controllare: un campione di codici e descrizioni contro il PDF, in particolare le righe ricomposte (colonna `origine`: «prima parte, su più righe»; le malattie di 006, 016, 052, 061 e 068); la data di inizio, oggi il 30/10/2026, da cui in Piemonte valgono le esenzioni 068, 069 e 070. Per l'allegato 7 la data è la stessa: gli aggiornamenti delle malattie rare del 2026 valgono in Piemonte dal 30/10/2026 (D.D. 710/2026, punto 7). Le note dei due file non nominano la regione (D303): la data e la sua fonte stanno qui.

**Un catalogo parziale non rende «inesistenti» le altre esenzioni.** Il catalogo dice che un codice non esiste solo per le famiglie di codici che contiene: con le sole malattie croniche, un'esenzione per reddito (E…) o per gravidanza (M…) non è inesistente, è non nota, e R9 non la blocca per questo (la blocca solo se non è registrata per il paziente o è scaduta). Le famiglie: i codici che cominciano con una cifra (malattie croniche), quelli con R e una lettera (malattie rare), gli altri per le lettere iniziali.

Che cosa resta fuori, e perché:

- **l'allegato 10** (tutela della maternità) come elenco delle esenzioni: elenca le prestazioni per periodo, senza i codici di esenzione da riportare in ricetta. Dal 4/12/2026 è una banca dati da consultare, con il 4A e il 9 (D350, «Allegati 4A, 9 e 10 dei LEA»); dal 9/12/2026 lo usa la regola R32, con i codici che dà il pacchetto della regione (D425).

L'allegato 4D, che prima restava fuori, ora c'è, con l'allegato 4 che dice a quali prestazioni si applica ogni nota: «Note del nomenclatore», qui sotto (D276).

**Allegato 7, malattie rare (D195).** Trascritto anche questo, da controllare: 370 codici (116 gruppi e 254 malattie) nella serie `lea-esenzioni-malattie-rare`, dal 30/10/2026. Il PDF si legge cella per cella: nome della malattia o del gruppo, esempi di malattie afferenti, sinonimi, malattie del gruppo con un codice proprio («… (codice RN1200)»), sezione e sottosezione. Dal testo impaginato, invece, nomi ed esempi si mescolavano (98 nomi su 370 erano sbagliati nella prima prova). Con i due allegati il catalogo copre le famiglie delle croniche e delle rare. Che cosa controllare: un campione di codici e nomi contro il PDF, i gruppi con molte righe (per esempio RCG071, RCG078, RNG262) e la riga di RNG262, dove le lettere spaziate «D I S G E N E S I A …» sono ricomposte.

**Confronto con i decreti del 2026 (D236).** I PDF del Ministero (29/9/2026) dovevano avere già le modifiche dei due decreti di agosto; si è controllato con gli allegati dei decreti mandati da Simone il 21/11/2026 (`docs/provenienze.md`). Allegato 7: le modifiche dei fogli R1–R6 del DM 3/8/2026 (malattie e gruppi nuovi, denominazioni, esempi, spostamenti, sinonimi, esempi tolti) ci sono tutte. Allegato 8: le condizioni nuove dell'allegato D del DPCM 7/8/2026 e il foglio D1 del DM (denominazioni) ci sono. Due differenze di scrittura fra PDF e decreto, con lo stesso senso: la trascrizione segue il PDF, e sono fra le cose da controllare:

- condizione 051: il PDF scrive «… DEFICIT FISICI, SENSORIALI E NEUROPSICHICI E DEL NEUROSVILUPPO», il foglio D1 «… DEFICIT FISICI, SENSORIALI, NEUROPSICHICI E DEL NEUROSVILUPPO»;
- gruppo RFG102: il PDF scrive l'esempio «Sindrome di Allan-Herndon-Dudley», il foglio R3 «ALLAN-HERNDON-DURDLEY, SINDROME DI».

I fogli D2–D4 dei due decreti, sulle prestazioni delle esenzioni, sono confrontati con la terza parte (qui sotto). Le prove fissano alcune modifiche dei fogli R e D1 (`packages/reference/test/lea.test.ts`).

**Terza parte dell'allegato 8: le prestazioni di ogni esenzione (D338).** Trascritta il 3/12/2026 dallo stesso PDF della prima parte, nella scheda `allegato-8-prestazioni`: 966 voci delle 66 condizioni, una riga per voce, nell'ordine dell'allegato. Ogni voce ha il tipo (889 prestazioni con il codice del nomenclatore, 49 visite di controllo e 28 testi scritti senza codice), la descrizione, il simbolo (H, R, $, ($), (§)), le note della sezione che la riguardano, la frequenza, il gruppo delle alternative («OPPURE») e la condizione della colonna di sinistra, come stampati. Il PDF si legge con le parole, la loro posizione e i riquadri ombreggiati delle alternative. Ogni codice è un codice del nomenclatore in vigore, controllato sui codici del catalogo regionale letto. Una prestazione senza codice, o una voce senza codice e senza descrizione, ferma l'importazione.

Che cosa è diverso dal PDF: due codici corretti, con il codice stampato nella colonna `come_nel_pdf`, che non si importa. 91.49.02 della 054 è 91.49.2 nel nomenclatore. 92.12.3 della 009 non è un codice del nomenclatore né del catalogo e ha la descrizione di 99.12.3, come nella 006 e nella 028; lo scrive così già il foglio D3 del DPCM 7/8/2026.

Confronto con i decreti del 2026 (3/12/2026): i fogli D2–D4 del DPCM 7/8/2026 (prestazioni delle esenzioni nuove 068, 069 e 070; aggiunte a 005, 007, 008, 009, 016 e 044; tolte a 009) e del DM 3/8/2026 (147 descrizioni nuove; elenchi cambiati di 007, 013, 016, 017, 028, 035 e 039; tolte a 016, 027, 035 e 039) sono tutti nella trascrizione. Il confronto è automatico sul testo dei PDF; le differenze, guardate a mano, sono solo la colonna della frequenza letta insieme alla descrizione. La condizione dell'asma grave (007) è scritta in tre modi con lo stesso senso; la trascrizione segue il PDF.

Che cosa controllare, con un campione di voci contro il PDF:

- la lettura delle condizioni: valgono per le voci accanto e sotto, fino alla condizione dopo; in 009 «Negli assistiti con controindicazioni alla RM» sta dentro un riquadro delle alternative e vale solo per le sue voci;
- le incoerenze lasciate come stampate, in 024: 88.72.3 «non associabile a 88.72.3» e 93.18.1 descritta come rieducazione cardio-respiratoria di gruppo;
- i simboli H e R, che il PDF non spiega;
- le visite di controllo di 0A02 e 0B02, senza il testo della «* NOTA» delle altre, e quella di 055, con un testo diverso;
- le due correzioni.

R17 la usa dalla versione 2026-12-03.5 delle regole (`docs/regole.md`): blocca le prestazioni che l'esenzione non comprende e segnala, senza bloccare, quelle che il programma non può verificare.

**Elenco esenzioni–prestazioni per R17 (D196).** Il SAR blocca le prestazioni non associate all'esenzione dal 28/06/2022 (D.D. 1167/2022). Il suo elenco è stato sostituito dall'allegato C della D.D. 1452/2023, in vigore dal 20/07/2023: 9871 righe, 48 esenzioni. È però precedente al nuovo nomenclatore, in vigore dal 30/12/2024: dei 1170 codici di prestazione distinti, solo 437 (37%) esistono nel catalogo regionale 2026, pari al 78% delle righe. Gli atti successivi letti (D.D. 868/2024, 990/2024, 444/2025, 590/2026, 710/2026) aggiornano il catalogo, non l'elenco. Per questo non si importa: usato per bloccare, fermerebbe ricette giuste. R17 resta «non verificabile» finché la Regione o il CSI Piemonte non danno l'elenco in uso nel SAR. Il ripasso del 3/12/2026 (D328) non ha trovato un elenco più nuovo: la D.G.R. 12/3/2024, n. 3-8294, punto 6, applica alle prestazioni del nomenclatore le esenzioni «nel rispetto delle modalità individuate in allegato 8 al DPCM LEA». Da allora la fonte della R17 è la legge (DM 329/1999, art. 3, comma 2; DM 279/2001, art. 7, comma 2; DPCM 12/1/2017, art. 53 e allegato 8), con la delibera fra le aggiunte del Piemonte, e `sync/` non scarica più il PDF del 2022. Dalla versione 2026-12-03.5 delle regole R17 usa la terza parte dell'allegato 8 (D338, sopra). Con le versioni di prima, o se la scheda non è importata, il controllo dice al medico che non si fa e che la ricetta in esenzione non porta prestazioni che l'esenzione non copre.

### Note del nomenclatore (D276)

Le note della specialistica vengono dall'allegato 4D del DPCM LEA, l'elenco delle note, e dall'allegato 4, il nomenclatore, che accanto a ogni codice stampa il numero della sua nota. Sono i PDF del Ministero del 29/9/2026, già aggiornati dai decreti di agosto 2026, in vigore dal 30/10/2026 (D216). Trascrizione `lea/allegato-4-note`, tipo `note_prestazioni`, serie `lea-note-nomenclatore`.

Che cosa c'è:

- una riga per codice del nomenclatore con una nota: 374 codici, ognuno con una nota sola, 112 note diverse delle 113 dell'allegato 4D;
- il tipo della nota, dalla colonna «TIPO NOTA» dell'allegato 4D: `condizione` (condizione di erogabilità, 221 codici) o `appropriatezza` (indicazione di appropriatezza prescrittiva, 153 codici). Un altro valore ferma l'importazione;
- il testo della nota come stampato, con le righe del PDF unite da uno spazio. Alcune note rimandano ad altri allegati, che non sono trascritti: «allegato 4 B» (nota 1), «allegato 4 A» (nota 29), «allegato 4 (FAR)» (nota 42), «allegato Genetica» e «Allegato 4 GEN» (note 62, 76, 92 e 93);
- le colonne `parte_pagina_4` e `pagina_4d`, che dicono dove si trova la riga nei PDF: servono al controllo e non si importano.

Come si è controllata la trascrizione: ogni numero di nota dell'allegato 4 c'è nell'allegato 4D, e nessun codice ha due note.

Che cosa controllare: un campione di codici e numeri di nota contro le cinque parti dell'allegato 4; un campione di testi contro l'allegato 4D, in particolare le note lunghe; il tipo delle note.

Nel programma, quando la trascrizione è controllata e importata (A8), ogni prestazione scelta dalla ricerca porta la sua nota. Sulla riga si vedono numero, tipo e testo, e il medico può indicare la lettera della condizione, se la nota ne ha. R24 controlla che una condizione di erogabilità abbia il numero della nota (`docs/regole.md`).

**Ciclo e sedute nel catalogo regionale (D276).** Le trascrizioni del catalogo hanno due colonne in più, `ciclo` e `sedute`, dalle colonne «Prestazione Ciclo» e «Numero Sedute» della D.D. 590/2026. `ciclo` vale «sì» dove il PDF stampa «S» ed è vuota dove non stampa niente; `sedute` è il numero più alto di sedute del ciclo. Le voci a ciclo sono 52, tutte con le sedute; nessuna delle voci aggiunte dalla D.D. 710/2026 è a ciclo. Le controlla R10 (`docs/regole.md`).

### Presidi del DPCM LEA (D218, D236)

L'allegato 3 del DPCM 12/1/2017 è il nomenclatore dei presidi per persone affette da patologia diabetica e da malattie rare (art. 13). I decreti del 2026 non lo toccano (D216), quindi si trascrive dal supplemento ordinario n. 15 alla GU n. 65 del 18/3/2017, pagine 52 e 53. Il DPCM vale dal giorno dopo la pubblicazione, 19/3/2017.

Che cosa c'è nella trascrizione (`lea/allegato-3-presidi`), 30 righe:

- 18 presidi (`tipo` = `presidio`), ognuno con il suo codice e il titolo del gruppo dell'allegato («Lancette pungidito», «Aghi»…);
- le 12 malattie rare che danno diritto a questi presidi (`tipo` = `malattia_rara`, gruppo «Malattie rare»), con il loro codice di esenzione;
- il testo come stampato, compresa la parentesi non chiusa di RCG074. «Penna pungidito» ha nel PDF due spazi, qui uno;
- il codice come lo scrive l'allegato. Lo stesso codice può valere per più presidi (W0101060201 per quattro). L'apparecchio per la glicemia ha due codici nella stessa cella, scritti «W0201060102 / Z12040115». L'allegato chiama la colonna «Codice», senza dire di quale classificazione: qui si chiama così.

Come si è controllata la trascrizione: ogni cella si ritrova nel testo del PDF e ogni codice sta sulla riga della sua descrizione nel testo impaginato; le due pagine sono state guardate anche come immagine. Che cosa controllare: un confronto a vista delle 30 righe con le pagine 52 e 53, che sono poche.

Nel programma, quando la trascrizione è controllata e importata (A8): nella prescrizione dei presidi per diabetici si sceglie la voce dal nomenclatore, e prodotto e codice si riempiono da soli; sotto, l'elenco delle malattie rare dell'art. 13. Si può sempre scrivere a mano.

**Allegato 2, ausili monouso (D236).** È il nomenclatore dell'art. 11 (dispositivi medici monouso), che il DM 3/8/2026 aggiorna con l'allegato M (fogli M1–M4). Si trascrive dal PDF dell'allegato 2 della pagina del Ministero (versione del 29/9/2026, mandato da Simone il 18/11/2026), che ha già tutte le modifiche dell'allegato M; il foglio M è servito da controllo. In vigore dal 30/10/2026, come il DM. Serie `lea-presidi-ausili-monouso`, dello stesso tipo dell'allegato 3: la scheda dei presidi la offre per la categoria «Dispositivi medici monouso».

Che cosa c'è nella trascrizione (`lea/allegato-2-ausili-monouso`), 87 voci in 21 gruppi, nell'ordine dell'allegato:

- **gruppo**: il titolo stampato più vicino, con il suo codice («09.18.04 sacche per stomia, a un pezzo, a fondo chiuso»). Il lubrificante per cateterismo (09.21.18.003) nell'allegato non ha un titolo, né nel PDF del Ministero né nella Gazzetta del 2017: il gruppo è il suo nome;
- **descrizione**: il testo della voce come stampato, con le righe unite, senza le note («NOTA…») e senza le spiegazioni in corsivo sotto la voce. Le voci che da sole dicono solo una misura, un formato o una taglia hanno davanti l'etichetta stampata sopra di loro e «: », perché la descrizione diventa il prodotto della prescrizione: «medicazioni in alginato (classe M040402 - Cnd): cm 15 x 15 (…)», «sacca di raccolta dell'urina, da gamba: monouso», «mutanda di fissaggio, elasticizzata, riutilizzabile, priva di lattice: extra-grande». Dei paragrafi che fanno da etichetta (09.30.12, 09.30.18, 09.30.21) si prende il nome del dispositivo fino alla prima parentesi chiusa. Le due serie dei 09.30.21 hanno lo stesso paragrafo all'inizio: la seconda ha anche le parole, in grassetto nel PDF, che la distinguono, dopo «[…]» («… allo scopo di realizzare una più elevata capacità di assorbimento»). Così tutte le 87 descrizioni sono diverse;
- il testo come stampato, compresi «monuso» (09.30.42), «ipoallegenico» (09.30.24.063), «moderate perdita» (09.30.04.060) e la parentesi non chiusa di 09.18.05.006; cm² con l'esponente, come nel PDF;
- **quantità** (`quantita`), come stampata: per i 09.15 all'anno; per gli altri al mese, secondo l'art. 1 dell'allegato 11; i 09.31.06 scrivono l'unità, per esempio «2/anno»; «20 + 60» resta com'è;
- **intestazione della quantità** (`intestazione_quantita`): quella stampata sulla colonna del gruppo («quantità/anno», «quantità erogabile», «quantità massima erogabile»). I 09.30.12, 09.30.21 e 09.30.24 non hanno un'intestazione loro: si prende quella più vicina sopra la voce, della classe 09.30 («quantità massima erogabile»). Vuota, con la quantità, dove la tabella non ha la colonna (09.18.24, 09.18.30, 04.49, lubrificante). Quantità e intestazione si importano e la scheda dei presidi le scrive sotto la voce scelta, senza controlli sul fabbisogno (D237, D238);
- una colonna che non si importa: `pagina_pdf`.

Confronto con l'allegato M del DM 3/8/2026: refusi (M1: 09.15.03.021 e 09.15.03.024, «laringectomizzati», voci che nella Gazzetta del 2017 non ci sono), denominazioni (M2: 09.15 «ausili per tracheostomia/laringectomia», 09.24.21 «catetere maschile esterno per urina», 09.24.21.003 «guaina (catetere maschile esterno)»), descrizioni e note dei gruppi (M3, M4: 09.15, 09.18, 09.18.07, 09.18.24). Tutto è già nel PDF del Ministero. Le descrizioni dei gruppi e le note non sono nella trascrizione: restano nel PDF. Le prove fissano M1 e M2.

Come si è controllata la trascrizione: il testo di ogni voce viene dalle celle delle tabelle del PDF e coincide con la sua riga nel testo impaginato; ogni etichetta e ogni titolo si ritrovano nel PDF; i codici del testo impaginato sono 87, ognuno una volta, e tutti nella trascrizione; le 10 pagine sono state guardate anche come immagine, riga per riga. Due celle del codice (09.30.12.045 e 09.30.18.057) l'estrazione le perde: sono ricostruite dalla riga con lo stesso testo e controllate sull'immagine.

Che cosa controllare: le 87 righe con le 10 pagine del PDF, in particolare le descrizioni composte con l'etichetta (04.49, 09.27, 09.30.12, 09.30.18, 09.30.21, 09.30.39) e il gruppo del lubrificante. Da sapere:

- la NOTA 2 dei 04.49 cita la rete elastica con il codice 04.49.27.003, ma la voce è 04.49.27.903 (così anche nella Gazzetta del 2017);
- le medicazioni del gruppo 04.49 compaiono nella categoria «Dispositivi medici monouso», tranne quelle che il medico titolare sceglie come medicazioni avanzate, nella pagina dell'archivio (D237, D238). Quelle stanno solo nella categoria «Medicazioni avanzate», con la regola dello specialista (prima lo specialista, poi il medico per al massimo 6 mesi, D123), e il servizio non le registra in un'altra categoria, nemmeno al rinnovo. Finché il titolare non sceglie, nessuna;
- le quantità si mostrano accanto alla voce scelta, ma non si controllano: il fabbisogno lo decide il medico (D237). L'allegato 11 dice che la prescrizione riporta i dispositivi «e i relativi codici identificativi», «ferme restando le quantità massime mensili indicate dal nomenclatore»; secondo le note dell'allegato 2, per le stomie valgono per ogni stomia e per alcune voci si possono superare fino al 50% nei primi mesi;
- l'allegato 11 (modalità di erogazione) e l'allegato 1 del DM (modifiche degli articoli 11, 14, 17, 18, 27, 33, 35 e 38) sono testo, non elenchi: non si trascrivono. Il PDF dell'allegato 11 del Ministero ha già la modifica dell'allegato V del DM (art. 1, comma 4: tolto «inclusi nel repertorio»). All'art. 11 il DM aggiunge i laringectomizzati e gli assistiti affetti da malattie rare; le categorie dei presidi citano articoli e allegati, non il loro testo, e non cambiano.

Il prodotto della prescrizione di presidi arriva a 500 caratteri, nel servizio e nell'interfaccia: la voce più lunga dell'allegato 2 (09.30.24.063) ne ha 401.

Nella dimostrazione nel browser i due nomenclatori si vedono prima del controllo, perché Simone e la dottoressa possano guardarli dove servono (D236): la copia della dimostrazione dice, al posto di chi li ha controllati, che nessuno l'ha fatto, e il riquadro lo scrive.

**Farmaci nella dimostrazione** (D257, D261, D326): le liste intere di AIFA di classe A e H del 31/7/2026 e l'anagrafica intera delle confezioni del 3/12/2026, più le 13 confezioni d'esempio, entrano con `sync/` e l'importazione veri al posto dei file del sito d'esempio. L'anagrafica ha 160.071 confezioni: 13.041 nelle due liste e 147.030 fuori, 68.465 con obbligo di prescrizione, 78.560 senza (di cui 74.301 omeopatici) e 5 senza regime scritto. La classe di quelle fuori non si deduce (D59): il programma dice che non sono negli elenchi. I file e la loro provenienza sono in `apps/demo/dati/aifa/`. Fino al 3/12/2026 c'erano le liste del 30/6/2026 e l'anagrafica del 20/11/2026.

**Regime di fornitura** (D261): la colonna FORNITURA dell'anagrafica si mostra accanto al farmaco, con le parole di AIFA («Medicinali soggetti a prescrizione medica», «Medicinali non soggetti a prescrizione medica, da banco.»…), nella ricetta, nella scheda della terapia e in «Farmaci e prestazioni». Per i farmaci fuori dalle liste A e H è ciò che dice se serve la ricetta. Sulla ricetta SSN la R8 informa che il farmaco non è negli elenchi di classe A e H (`docs/regole.md`).

### Elenco delle malattie professionali (art. 139) (D320)

L'elenco delle malattie per cui la denuncia dell'art. 139 del DPR 1124/1965 è obbligatoria è l'allegato del DM 15 novembre 2023, pubblicato nella Gazzetta Ufficiale, Serie generale n. 10 del 13/01/2024 (pagine 18–32 della Gazzetta, 22–36 del PDF; impronta in `docs/provenienze.md`). È l'ultimo aggiornamento: il 2/12/2026 non risultano decreti successivi. Il decreto non scrive una data da cui vale: `in_vigore_dal` è il giorno della pubblicazione. Serve al certificato di malattia professionale (`docs/infortuni.md`): lista, codice identificativo e ICD-10 della malattia.

Il codice identificativo, dice la nota (#) del decreto, è numero della lista, numero del gruppo, numero progressivo dell'agente e codice della malattia (ICD-10): nella colonna del codice sta «lista.gruppo.agente.», per esempio «I.2.04.»; le righe dell'agente III.6.10 hanno un numero in più («III.6.10.02.»). Le liste sono tre (I: origine lavorativa di elevata probabilità; II: di limitata probabilità; III: possibile); nessuna lista ha un gruppo 3.

Che cosa c'è nella trascrizione (`malattie-professionali/dm-2023-11-15-elenco-art-139`), 380 righe, una per malattia, nell'ordine della Gazzetta:

| Gruppo | I.1 | I.2 | I.4 | I.5 | I.6 | II.1 | II.2 | II.6 | II.7 | III.1 | III.2 | III.6 |
| ------ | --- | --- | --- | --- | --- | ---- | ---- | ---- | ---- | ----- | ----- | ----- |
| Righe  | 131 | 28  | 23  | 6   | 72  | 7    | 8    | 62   | 2    | 4     | 2     | 35    |

- colonne: `lista`, `gruppo`, `titolo_gruppo`, `numero_agente`, `agente`, `lavorazione` (quando l'agente ne ha più d'una: I.2.03, I.2.04, I.2.05, I.2.12, con il testo dell'agente vuoto), `sezione` (il sottotitolo della tabella che vale per gli agenti che seguono), `titolo` (per esempio «SINDROME DA SOVRACCARICO BIOMECCANICO DELLA SPALLA:»), `malattia`, `codice`, `codice_stampato`, `icd10`, `ordine`, `pagina_pdf`, `nota` (della trascrizione), `nota_del_decreto` (la nota (°) del gruppo 7 della lista II, con le sue otto voci);
- il testo come stampato; le parole spezzate a fine riga sono unite senza spazio dopo il trattino, che resta («IMMUNO-ALLERGICO», «TIO-ACIDI»); «1,3- BUTADIENE» resta con lo spazio, come stampato;
- dove la Gazzetta non stampa il codice (I.1.26 tre righe, I.1.27 sette, I.1.52 una, I.6.15 una) la colonna `codice` lo compone da lista, gruppo e numero dell'agente e `codice_stampato` resta vuota;
- i codici stampati senza il punto finale (I.1.18, I.1.25, I.4.21, I.6.08, I.6.30, II.1.05, II.2.01–II.2.04, III.6.13) o con «1» al posto di «I» (1.6.30, il tumore della vescica) sono nella forma regolare, con lo stampato accanto;
- sotto l'agente 42 della lista II, gruppo 6, la Gazzetta stampa II.6.43. (tumore del polmone) e I.6.14. (sarcoma dei tessuti molli, linfoma non Hodgkin), che non corrispondono all'agente: restano come stampati, con la nota;
- III.2.01 non ha l'ICD-10; III.6.10.02–III.6.10.18 e III.6.13 non hanno la malattia (le prime hanno lo stesso ICD-10 di III.6.10.01);
- l'ICD-10 come stampato: un codice, più codici separati da spazi o un intervallo («C82-C96»).

Come si è controllata la trascrizione: le righe vengono dalla griglia delle tabelle del PDF, confrontata con una seconda lettura per posizione del testo; dove il testo è anomalo (49 righe: i codici non stampati o stampati male, le righe dell'agente II.6.42, le righe senza malattia o senza ICD-10) le pagine sono state guardate come immagine. Nessuna correzione.

Nel programma, quando la trascrizione è controllata e importata (A8): nel certificato di malattia professionale si cerca per parole, per codice identificativo (anche solo l'inizio, «III.6.10») o per ICD-10 (un codice trova anche gli intervalli che lo contengono), e la riga scelta porta lista, codice, malattia e ICD-10; il servizio controlla che il codice scritto sia nell'elenco in uso. Fino ad allora lista e codice si scrivono a mano e i codici non si controllano. Nella dimostrazione c'è la copia «da controllare», come per i nomenclatori dei presidi.

Che cosa controllare: le 380 righe con le pagine 22–36 del PDF, in particolare i codici composti, le righe dell'agente II.6.42, le lavorazioni del gruppo 2 della lista I, i titoli e le sezioni, la nota (°) della lista II, gruppo 7. Da sapere: il manuale del servizio online dell'INAIL (2016) e il Mod. 5 SS bis citano l'elenco del DM 11/12/2009 «e s.m.i.»; quale elenco usino oggi le tabelle del servizio lo diranno quelle di CMP Gest, chieste all'INAIL (D320).

### Malattie infettive sottoposte a sorveglianza (PREMAL) (D426)

L'elenco delle malattie infettive che il medico segnala all'ASL è l'allegato A del DM 7 marzo 2022, sostituito dal DM 7 agosto 2026, pubblicato nella Gazzetta Ufficiale, Serie generale n. 252 del 29/10/2026 ed efficace dalla pubblicazione (l'atto alle pagine 17–21 della Gazzetta, 19–23 del PDF; la tabella dell'allegato alle pagine 21–23 del PDF; impronta in `docs/provenienze.md`). Aggiunge le infezioni da Hantavirus (079.81) all'elenco del DM 22 luglio 2022.

La tabella del decreto ha una colonna sola, «CODICE ICD9-CM - MALATTIA», e non dice quali malattie generano allerta: lo definisce l'art. 1, c. 1, lett. b, del DM 7 marzo 2022, e la colonna «Allerta sanitaria» delle specifiche funzionali dei tracciati PREMAL v1.15 del Ministero (ottobre 2026, pagine 142–146) segna le 33 che la generano. Dalle specifiche vengono anche il codice PREMAL di ogni malattia e il suo nome nel sistema.

Che cosa c'è nella trascrizione (`malattie-infettive/dm-2026-08-07-allegato-a`), 80 righe, una per malattia, nell'ordine della Gazzetta (32 a pagina 21 del PDF, 34 a pagina 22, 14 a pagina 23):

- colonne: `codice` (i codici ICD-9-CM come stampati: uno, più codici o un intervallo), `malattia`, `testo_stampato` (la riga com'è, con le parti che vanno a capo unite da uno spazio), `codice_premal`, `malattia_premal`, `allerta` («sì» o «no»), `ordine`, `pagina_pdf`, `pagina_specifiche`, `nota` (della trascrizione), `nota_del_decreto`;
- chikungunya, zika e zika congenita hanno nel decreto lo stesso codice, 066.3: il codice PREMAL le distingue (0663CH, 0663ZI, 0663ZC);
- le infezioni e le tossinfezioni di origine alimentare: la Gazzetta stampa i codici delle une e delle altre nella stessa riga; codice e malattia uniscono le due parti, con la nota;
- le infezioni correlate all'assistenza hanno il codice 000.0, che non è dell'ICD-9-CM: il decreto lo dice provvisorio, con la sua nota;
- sei malattie hanno nelle specifiche un nome diverso da quello del decreto (per esempio «BORRELIOSI», nelle specifiche «MALATTIA DI LYME (BORRELIOSI)»): il programma usa il nome del decreto e tiene l'altro accanto.

Come si è controllata la trascrizione: il testo della tabella si è letto dal PDF della Gazzetta, decodificando i caratteri del carattere incorporato, e confrontato con le pagine viste come immagine e con l'allegato A del DM 22 luglio 2022; codici PREMAL, nomi e allerta dalla tabella delle specifiche, vista come immagine.

Nel programma, quando la trascrizione è controllata e importata (A8): nella segnalazione di malattia infettiva si cerca per parole, per codice ICD-9-CM (anche solo l'inizio) o per codice PREMAL; la riga scelta porta malattia, codici e allerta, e con l'allerta il termine di 12 o 48 ore (`docs/malattie-infettive.md`).

Che cosa controllare: le 80 righe con le pagine 21–23 del PDF della Gazzetta, in particolare le righe con più codici e quelle che vanno a capo; codici PREMAL e allerta con le pagine 142–146 delle specifiche.

### Documentazione del certificato introduttivo (DM 94/2025) (D427)

Il DM 10 aprile 2025, n. 94 (Gazzetta Ufficiale, Serie generale n. 147 del 27/06/2025, in vigore dal 12/07/2025; impronta in `docs/provenienze.md`) dà i criteri per l'accertamento della disabilità nel periodo della sperimentazione per tre patologie, e per ognuna la documentazione da allegare al certificato medico introduttivo (punto 2.1) e quella che si può allegare (punto 2.2): diabete mellito di tipo 2 (pagine 16–17 della Gazzetta, 18–19 del PDF), disturbo dello spettro autistico (pagina 35, 37 del PDF), sclerosi multipla (pagina 54, 56 del PDF). Si applica fino al regolamento dell'art. 12, c. 1, del D.Lgs. 62/2024 (DL 19/2026, art. 7, c. 1, convertito dalla legge 50/2026). Normattiva dà come ultimo aggiornamento dell'atto il 20/04/2026, con gli articoli 1–4 nel testo in vigore dal 12/07/2025, versione 1: le note dell'atto dicono che il 20/04/2026 è la legge 50/2026 (Gazzetta n. 91), che converte il DL 19/2026, il cui art. 7, c. 1 fa valere il decreto fino al regolamento; l'elenco degli aggiornamenti all'atto è vuoto, e il testo non è cambiato (letto il 9/12/2026).

Che cosa c'è nella trascrizione (`documentazione-disabilita/dm-2025-04-10-94`), 45 righe, una per voce, nell'ordine della Gazzetta:

- colonne: `patologia` (il titolo della parte), `categoria_icd9cm` e `quinta_cifra_esclusa`, `parte` (2.1 o 2.2), `livello` (0 un paragrafo, 1 una voce, 2 una voce sotto la precedente, 3 una voce numerata sotto quella), `voce` (come stampata), `ordine`, `pagina_gazzetta`, `pagina_pdf`, `nota`;
- le categorie non sono del decreto, che chiede la «versione di ICD vigente»: sono quelle del catalogo ICD-9-CM 2007 (250 diabete mellito, senza le quinte cifre 1 e 3 del tipo I; 299 disturbi pervasivi dello sviluppo; 340 sclerosi multipla), come fa il servizio dell'INPS per le tre patologie (tutorial del 25/05/2026, pagine 32–36);
- il testo del PDF non si estrae (i caratteri sono glifi senza codici): la trascrizione è fatta dalle pagine viste come immagine ad alta risoluzione.

Nel programma, quando la trascrizione è controllata e importata (A8): nel certificato introduttivo, con un codice delle tre categorie, le voci del decreto per quella patologia, con la fonte, nel modulo e nella scheda (`docs/invalidita-civile.md`).

Che cosa controllare: le 45 righe con le pagine 18–19, 37 e 56 del PDF della Gazzetta, in particolare i livelli delle voci annidate delle complicanze del diabete (2.2) e la grammatica stampata (ordine 43); le categorie e le quinte cifre escluse con il catalogo ICD-9-CM.

### Allegati 4A, 9 e 10 dei LEA (D350)

Trascritti il 4/12/2026 nella banca dati `lea_elenchi`, una riga per voce nell'ordine del PDF, come stampati; l'8/12/2026 il 9 dell'allegato F del DM 3/8/2026 (D415):

- **4A** (44 voci): i fattori di rischio per la densitometria ossea, con le due note sulla chemioterapia e sulla radioterapia. Al 4A rimanda la nota 29 del nomenclatore: nella ricetta si apre sotto la nota.
- **9** (174 voci): le malattie che danno diritto alle cure termali, per gruppo, con il codice ICD-9-CM (114) e le forme cliniche (23); le prestazioni (35) per tutti gli assistiti, per gli assicurati dell'INAIL e dell'INPS, con i cicli dell'INPS nel gruppo e le cure fondamentali e complementari nella condizione. Due versioni nella stessa serie (D415): quella del PDF della pagina, dal 19/3/2017 al 29/10/2026, e dal 30/10/2026 l'allegato F del DM 3/8/2026, che sostituisce l'allegato 9 (art. 9). L'allegato F ha le stesse voci e cambia quattro descrizioni, come stampate: 719.34 («interfalangeee»), 716.50 (senza la virgola), 89.93.4 («controllate») e 691, che diventa «Dermatite seborroica non specificata», mentre nell'ICD-9-CM il 691 è la dermatite atopica. Il DM non è fra i PDF della pagina: la scheda non ha un'origine in sync, e la prova del pacchetto controlla che la nota dica da quali PDF viene, con le impronte di `docs/provenienze.md`. La consultazione mostra la versione in uso alla data.
- **10** (94 voci): 10A, prestazioni in funzione preconcezionale; 10B, per periodo della gravidanza (sottosezione: trimestre; gruppo: settimane); 10C, testo e criteri. 91.23.7, stampato con la descrizione del test combinato dell'HIV, è corretto in 91.23.F, il codice di quella prestazione nel nomenclatore (D350). Il PDF della pagina ha già gli aggiornamenti del 2026: l'88.78 da 28 a 32 settimane «Solo in caso di sospetta patologia fetale e/o annessiale o materna» (DM 3/8/2026, allegato T) e la R accanto a 91.15.F (DPCM 7/8/2026, allegato E). Per questo vale dal 30/10/2026 (D415); il testo del 2017 non è trascritto.

Come sono verificati e che cosa resta fuori: D350. Si consultano in «Farmaci e prestazioni», scheda «Allegati dei LEA». Dal 9/12/2026 l'allegato 10 serve anche alla ricetta specialistica, con i codici di esenzione della regione dello studio: la regola R32 controlla le prestazioni con il codice preconcezionale e con quello della gravidanza (D425, `docs/ricetta.md`); il 4A e il 9 restano da consultare.

Che cosa controllare: un campione di voci contro i tre PDF, in particolare i gruppi dell'allegato 9 e i periodi dell'allegato 10; la correzione di 91.23.7.

### Atti che modificano una tabella (D157)

La Regione non ripubblica il catalogo intero. Pubblica le voci che finiscono e quelle che cominciano. Esempio, la D.D. 710/2026:

- l'allegato A elenca le voci prescrivibili fino al 29/10/2026;
- l'allegato B elenca la radioterapia prescrivibile fino al 12/01/2027;
- l'allegato C elenca le voci dal 30/10/2026, nuove o al posto di altre: per esempio 45.30.1 diventa 45.30.1A.

Si trascrivono solo queste voci, con `"solo_modifiche": true` nella scheda (e la `serie` che modificano) e una prima colonna `operazione`:

```csv
operazione;codice_regionale;codice_nomenclatore;descrizione;branca;tariffa;note
toglie;45.30.1;;;Gastroenterologia;;
aggiunge;45.30.1A;45.30.1;ASPORTAZIONE O DEMOLIZIONE DI LESIONE DEL DUODENO IN CORSO DI EGDS POLIPECTOMIA;Gastroenterologia;220,10;
```

- **Ricostruzione.** All'importazione la versione intera si ricostruisce dalla versione della serie in vigore il giorno prima dell'atto. Prima si tolgono le voci tolte, poi si aggiungono le nuove. Una voce aggiunta con la chiave di una voce presente la sostituisce. Il risultato è una versione come le altre, immutabile, che vale dalla data dell'atto (A5).
- **Chiave delle voci.**
  - Prestazioni: codice del catalogo e branca. Se la branca manca, valgono tutte le righe del codice.
  - Esenzioni: codice.
  - Esenzioni e prestazioni: le due colonne.
  - DPC: principio attivo e ATC.

  Maiuscole, accenti e spazi non contano: nel PDF «Gastroenterologia» va a capo dentro la cella e diventa «Gastroentero logia».

- **Un atto per data.** Se le voci cominciano o finiscono in date diverse, servono atti diversi. Per la D.D. 710/2026: A e C dal 30/10/2026 in un atto, B dal 13/01/2027 in un altro. Gli atti si applicano in ordine di data, dopo le versioni intere.
- **Controlli.**
  - Senza una versione prima dell'atto: «manca la versione su cui l'atto è scritto».
  - Una voce da togliere che la base non ha: «righe non valide», e l'atto non si applica. Vuol dire che la base non è quella su cui l'atto è scritto.

Colonne dei CSV trascritti:

| Tipo                    | Colonne                                                                    | Note                                                                                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `farmaci_dpc`           | `principio_attivo;atc;nota_aifa;piano_terapeutico`                         | `piano_terapeutico`: `sì` o `no`                                                                                                                                                              |
| `prestazioni`           | `codice_regionale;codice_nomenclatore;descrizione;branca;tariffa;note`     | tariffa scritta all'italiana (`20,66`)                                                                                                                                                        |
| `esenzioni`             | `codice;descrizione`                                                       | il catalogo completo, non solo le patologie                                                                                                                                                   |
| `esenzioni_prestazioni` | `esenzione;prestazione`                                                    | una riga per ogni prestazione associata                                                                                                                                                       |
| `diagnosi`              | `codice;descrizione;codice_padre;termini_inclusi;note;capitolo;sezione`    | il padre è il codice senza l'ultima cifra; le altre colonne (pagina, origine) non si importano                                                                                                |
| `diagnosi_indice`       | `identificativo;padre;livello;voce;codici;rimando;nota;tabella;pagina_pdf` | una riga per voce stampata; il padre è la voce del livello sopra; i codici come stampati, «-» per la colonna vuota di una tabella; l'origine non si importa (D455)                            |
| `diagnosi_sigle`        | `sigla;parole;fonte;pagina_pdf;citazione;voce_indice;codice_indice;codice` | una riga per sigla, da 3 a 6 lettere maiuscole; le parole che la fonte stampa davanti alla sigla; la voce dell'indice con il codice come stampato e il codice terminale che si propone (D459) |

## Controlli all'importazione

| Controllo                                                                                             | Esito                                                                                                      |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Il file in `correnti/` ha l'impronta scritta da `sync/` in `stato.json`                               | altrimenti **errore**, non si importa                                                                      |
| La mappatura ha una colonna per ogni campo obbligatorio                                               | altrimenti «da completare», con l'intestazione vera                                                        |
| Il file ha tutte le colonne della mappatura                                                           | altrimenti «colonne mancanti», con quali                                                                   |
| Ogni valore ha la forma attesa (AIC 9 cifre, codice catastale, ATC, numeri)                           | altrimenti «righe non valide», con riga, campo e motivo; `--accetta-scarti` importa le righe valide (D61)  |
| Diagnosi: ogni codice una volta, il padre è il codice senza l'ultima cifra e c'è (anche dopo un atto) | altrimenti «righe non valide», con la voce e il motivo; `--accetta-scarti` toglie le voci sbagliate (D186) |
| Stessa serie e stessa impronta già importate                                                          | «già importato»: un secondo giro non cambia nulla                                                          |
| Una versione nuova in attesa di verifica in `sync/`                                                   | segnalata; resta in uso quella precedente                                                                  |
| Comuni con un codice catastale che inizia con X                                                       | avviso: è la lettera dei luoghi inventati (D12, D64)                                                       |

Le forme dei codici: AIC di 9 cifre (tutti i 160.101 dell'anagrafica AIFA letta il 18/11/2026; la lista di trasparenza li scrive invece senza lo zero iniziale, a 8 cifre, e per questo non è ancora mappata); codice catastale con una lettera e tre cifre (DM 23/12/1976 e file ISTAT); codice ISTAT di 6 cifre e sigla di due lettere (file ISTAT); ATC con la struttura a livelli lettera, due cifre, lettera, lettera, due cifre (struttura dell'OMS; tutti gli ATC dell'anagrafica AIFA la rispettano).

## Versioni e date (A5, A6)

- Ogni importazione è una versione **immutabile** (`reference_dataset` e tabelle `ref_*`, con divieto di modifica, cancellazione e svuotamento nel database).
- Data d'inizio: per i file di `sync/` il giorno del download; per le trascrizioni la data dell'atto.
- **A5.** Alla data di una ricetta, per ogni serie vale la versione con la data d'inizio più recente non successiva; a parità di data, l'ultima importata. Esempio provato: il 29/10/2026 vale il catalogo precedente, dal 30/10/2026 quello nuovo.
- **A6.** `GET /api/banche-dati` e ogni ricerca restituiscono `versioni`: tipo, titolo, data d'inizio e su che cosa si basa, data del download, righe, atto, ultimo controllo della fonte (`checkedAt`). `stale` dice se la versione è più vecchia del previsto e `staleReasons` perché (D156, sotto). Non blocca nulla: il controllo finale resta del SAC.

## Aggiornamento continuo (D156)

Banche dati e tabelle di codici si aggiornano da sole ogni notte, e quando serve anche subito. Sono le stesse per tutti gli studi del servizio: le aggiorna chi gestisce il servizio, una volta per tutti, e gli studi non devono fare nulla (D191). Un solo giro fa tutto: `sync/` scarica dalle fonti solo ciò che è cambiato (A1), l'importazione controlla e mette in uso le versioni nuove (A3, A5), il giro resta nel registro (`reference_update_run`).

Il giro si avvia in tre modi:

- **ogni notte**, all'ora di `BANCHE_DATI_AGGIORNAMENTO` (per esempio `03:30`, ora dello studio). L'orologio tiene conto del cambio dell'ora. Se il servizio era spento all'ora prevista, il giro perso parte un minuto dopo l'avvio;
- **con il comando** `pnpm banche-dati:aggiorna` sul server, di chi gestisce il servizio, anche da un'attività pianificata;
- **con il pulsante «Aggiorna adesso»**, solo per l'amministratore dello studio (`admin.reference_data`), in Strumenti › Banche dati, per non aspettare la notte. Il giro è lo stesso e vale per tutti gli studi del servizio, e la pagina lo dice (D194).

In Strumenti › Banche dati tutti gli utenti vedono quando parte il prossimo giro, com'è andato l'ultimo e che cosa aspetta un controllo.

Le regole del giro:

- **Uno alla volta.** Un secondo giro trova il primo in corso e non parte. Un giro rimasto «in corso» per più di 6 ore si chiude come interrotto. Alla chiusura del servizio il download si ferma e il giro resta interrotto.
- **Cadenza dei controlli.** Tutte le fonti, ogni notte (A1): le richieste condizionate rendono leggero un controllo che non trova nulla di nuovo.
- **Che cosa dice l'esito.** Le regole sono quelle di `sync/` e del comando d'importazione:
  - `ok`;
  - `da_verificare`: una versione nuova trattenuta, un PDF da trascrivere, un file sparito dalla pagina;
  - `errore`: una fonte che non risponde, un file non valido, un'impronta diversa;
  - `interrotto`.
- **Che cosa resta di ogni giro.**
  - Il rapporto JSON di `sync/` (`ultimo-rapporto.json`), il rapporto dell'importazione e le cose da controllare.
  - Per ogni serie in uso: l'ultimo controllo riuscito della sua fonte, se il controllo di quel giro è fallito, e se una versione più nuova aspetta qualcuno.

**Più vecchia del previsto** (A6), con il motivo accanto alla data della versione:

- l'ultimo aggiornamento non è riuscito a controllare la sua fonte;
- l'aggiornamento di ogni notte manca, cioè nessun giro è partito dopo l'ultima ora prevista;
- una versione più nuova aspetta la verifica in `sync/` (A3), oppure il file nuovo non è entrato in uso (colonne, righe non valide);
- per le trascrizioni: il PDF trascritto è cambiato alla fonte, oppure la stessa fonte ha documenti nuovi da trascrivere. È il caso del catalogo regionale quando la Regione pubblica una determina nuova;
- la versione supera la soglia d'età della sua fonte (`vecchiaDopoGiorni`). C'è solo dove la fonte dichiara una cadenza regolare. Oggi è il caso della lista di trasparenza dell'AIFA, pubblicata «ogni mese, il 15»: 31 giorni più una notte, 32. L'ISTAT non dichiara una cadenza per l'elenco dei comuni (pagina letta il 3/12/2026; l'elenco in vigore è del 21/02/2026): niente soglia, come per le altre fonti (D337). AIFA pubblica l'anagrafica ogni giorno, ma il contenuto può restare uguale, quindi una soglia d'età darebbe avvisi falsi: vale il controllo di ogni notte. Le altre fonti non hanno una cadenza regolare.

Senza giri registrati e senza soglia, `stale` è `null`: non si sa, e non si avvisa.

**Configurazione** (variabili d'ambiente del servizio, `.env.example`):

| Variabile                   | Che cosa                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| `BANCHE_DATI_DIR`           | cartella dei dati di `sync/`; senza, il servizio non aggiorna nulla (sviluppo e prove)      |
| `BANCHE_DATI_TRASCRIZIONI`  | cartella delle trascrizioni dei PDF                                                         |
| `BANCHE_DATI_FONTI`         | `pubbliche` (`sync/fonti.json`, per difetto), `esempio` (sito d'esempio) o un file di fonti |
| `BANCHE_DATI_AGGIORNAMENTO` | ora dell'aggiornamento di ogni notte, `HH:MM`; senza, solo comando e pulsante               |
| `SYNC_CONTATTO`             | email nello User-Agent di `sync/`, perché i gestori dei siti sappiano chi scarica           |

In sviluppo e nelle prove non c'è `BANCHE_DATI_DIR`, quindi il servizio non chiama nessun sito (regola 7). Le prove usano il sito d'esempio servito in locale.

## Che cosa ne ricavano le regole

Solo fatti che hanno una fonte; l'assenza da un elenco non diventa mai un «no» (D59).

| Fatto                                                  | Da dove                                                                                                                                                                  | Regola            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| A carico del SSN                                       | il farmaco è nell'elenco di classe A in vigore                                                                                                                           | R8                |
| Nota AIFA                                              | DPC (le liste di classe non hanno la colonna, e la «Nota» della lista di trasparenza è un'annotazione in parole, D202)                                                   | R7                |
| Piano terapeutico obbligatorio                         | DPC, solo se dice `sì`                                                                                                                                                   | R5                |
| Esenzione esistente                                    | catalogo delle esenzioni                                                                                                                                                 | R9                |
| Prestazioni di un'esenzione                            | elenco esenzione → prestazioni                                                                                                                                           | R17               |
| Prescrivibile dal medico di medicina generale          | **non noto**: serve una fonte strutturata                                                                                                                                | R8                |
| Regime di fornitura                                    | anagrafica (`FORNITURA`): ricetta a ricalco (R23); medicinali ospedalieri e dello specialista, che non si vendono al pubblico (R8, D402)                                 | R8, R23           |
| Confezione sospesa                                     | anagrafica in vigore alla data (`STATO_AMMINISTRATIVO` «Sospesa»): variazioni in terapia e ricerca (D205), ricetta (D210)                                                | R22               |
| Registro o piano AIFA                                  | elenco dei registri attivi, per ATC (D206): mostrato nei dati del farmaco, non usato dalle regole                                                                        | —                 |
| Unità per confezione                                   | anagrafica (`DESCRIZIONE`, «- 28 COMPRESSE»): solo compresse, capsule e bustine, con la posologia nella stessa unità (D252); unità e posologia danno i giorni di terapia | R4, R11, R30, R31 |
| Sostanza dell'allegato III-bis                         | anagrafica (`PA_ASSOCIATI`): la prima parola di ogni principio attivo; il sufentanil solo nelle forme sublinguali (D403)                                                 | R23, R30          |
| Solo per fleboclisi, antibiotico monodose, interferone | anagrafica: forma farmaceutica, codice ATC e contenitori della descrizione (D401, D402); per l'interferone anche l'esenzione 016 in ricetta                              | R3                |
| Farmaco carente                                        | elenco AIFA dei carenti in vigore alla data: la carenza cominciata più di recente, se no la prima prevista (D202)                                                        | R21               |
| Nota AIFA abolita o non nell'elenco                    | elenchi delle note in vigore e abolite nei dati delle regole, letti sulla pagina «Elenco Note AIFA» il 3/12/2026 (D326)                                                  | R26               |

Con un fatto non noto le regole si comportano come senza banca dati (D42): non bloccano e lo dicono.

## Dati dei farmaci dalle fonti aperte, dato per dato (8/12/2026, D396, D401)

Per ogni dato dei farmaci che le regole chiedono si è guardato sulla fonte ufficiale che cosa copre e a quali condizioni si usa (D396, punto 2). I numeri sono contati sull'anagrafica AIFA delle confezioni del 3/12/2026 (160.071 confezioni).

| Dato                                   | Fonte aperta                                                                                                                                                                 | Copertura                                                          | Condizioni d'uso                                                                               | Esito                                                                                                                                                          | Iter e tempi                                                                                                                         |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Codice ATC                             | anagrafica AIFA delle confezioni (`CODICE_ATC`)                                                                                                                              | tutte le confezioni                                                | CC BY 4.0, citando l'AIFA                                                                      | R3: antibiotici (J01) e interferoni (L03AB)                                                                                                                    | fatto l'8/12/2026                                                                                                                    |
| Forma farmaceutica                     | anagrafica (`FORMA`)                                                                                                                                                         | tutte                                                              | CC BY 4.0                                                                                      | R3: medicinali solo per fleboclisi, antibiotici da iniettare o da infondere; R23: sufentanil sublinguale                                                       | fatto l'8/12/2026                                                                                                                    |
| Regime di fornitura                    | anagrafica (`FORNITURA`)                                                                                                                                                     | 160.064 (5 vuoti, 2 «N.D.»)                                        | CC BY 4.0                                                                                      | R8: medicinali ospedalieri e dello specialista, che non si vendono al pubblico (7.587 confezioni); R23: ricetta a ricalco                                      | fatto l'8/12/2026                                                                                                                    |
| Principio attivo                       | anagrafica (`PA_ASSOCIATI`)                                                                                                                                                  | tutte                                                              | CC BY 4.0                                                                                      | R23 e R30: sostanze dell'allegato III-bis, dalla prima parola di ogni componente (D403)                                                                        | fatto l'8/12/2026                                                                                                                    |
| Contenitori della confezione           | anagrafica (`DESCRIZIONE`), letti da `packContainers`                                                                                                                        | 44.168 confezioni; 12.423 delle 13.167 da iniettare o da infondere | CC BY 4.0                                                                                      | R3: confezione monodose                                                                                                                                        | fatto l'8/12/2026                                                                                                                    |
| Unità per confezione                   | anagrafica (`DESCRIZIONE`)                                                                                                                                                   | 32,3%: compresse, capsule e bustine (D252)                         | CC BY 4.0                                                                                      | R4, R11, R30, R31, con la posologia nella stessa unità                                                                                                         | allargare l'elenco delle unità cambia D252: domanda per la fermata; la lettera 4 chiede all'AIFA le unità come dato a sé (domanda 5) |
| Classe                                 | liste di classe A e H dell'AIFA (D261)                                                                                                                                       | le confezioni delle liste                                          | CC BY 4.0                                                                                      | R8                                                                                                                                                             | fatto prima (D261)                                                                                                                   |
| Nota AIFA della confezione             | nessuna fonte aperta per codice AIC: le liste di classe non hanno la colonna, le note dicono i principi attivi nei loro testi, l'elenco della DPC le dà per principio attivo | —                                                                  | —                                                                                              | R7, come prima, dall'elenco della DPC                                                                                                                          | lettera 4 all'AIFA (domanda 4); se l'associazione non c'è fra i dati aperti, la licenza di una banca dati dopo la partita IVA (D395) |
| Sezioni 4.3 e 4.5 della scheda tecnica | testo della confezione sul sito dell'AIFA, non dati                                                                                                                          | —                                                                  | condizioni del sito dell'AIFA: si collega, non si copia (D391)                                 | collegamento alla scheda tecnica; nessun controllo automatico di controindicazioni e interazioni, che farebbe del programma un dispositivo medico (D293, D384) | lettera 4 (domanda 1): il permesso di mostrare le due sezioni come testo                                                             |
| Leggi delle regole                     | Normattiva, servizio dei dati aperti (`api.normattiva.it`)                                                                                                                   | gli articoli citati dalle regole                                   | testi degli atti ufficiali, fuori dalla legge sul diritto d'autore (legge n. 633/1941, art. 5) | R2, R3, R4, R8, R30, R31 (D402)                                                                                                                                | fatto l'8/12/2026; impronte in `docs/provenienze.md`                                                                                 |
| Allegato III-bis del DPR 309/1990      | Normattiva, servizio dei dati aperti                                                                                                                                         | tutto l'allegato                                                   | come le leggi                                                                                  | R23, R30 (D403)                                                                                                                                                | fatto l'8/12/2026                                                                                                                    |

La tabella dell'AIFA di classificazione dei medicinali, fonte di R2, R3 e R4 nei requisiti, l'8/12/2026 risponde «pagina non trovata»: le regole citano la legge. Il sito di Normattiva e l'esportazione degli atti vogliono una sessione del browser; il servizio dei dati aperti risponde da qui.

## Ripasso delle fonti dell'AIFA (3/12/2026, D326)

Per la regola sui file che servono (richiesta di Simone del 2/12/2026) ogni fonte dell'AIFA è stata riletta sulla pagina ufficiale e confrontata con la nostra copia, per data e impronta. Le impronte sono in `docs/provenienze.md`, «Fonti dell'AIFA».

- **Più nuove della nostra copia**: le liste di classe A e H del 31/7/2026 (avevamo quelle del 30/6/2026), l'anagrafica delle confezioni del 3/12/2026 (avevamo quella del 20/11/2026) e l'elenco dei farmaci carenti aggiornato all'1/12/2026 (avevamo quello del 17/11/2026). Le mappature valgono anche per loro (sopra, «Mappature»). La dimostrazione usa le liste e l'anagrafica nuove; il sito d'esempio tiene i suoi estratti del 30/6/2026, che servono solo alle prove.
- **Uguali**, con la stessa impronta: la lista di trasparenza (farmaci equivalenti), l'elenco dei registri attivi del 19/11/2026 e l'elenco DPC del Piemonte del 9/7/2026, ancora l'ultimo sulla pagina della Regione.
- **Note AIFA**: la pagina «Elenco Note AIFA» elenca 41 note, 30 in vigore e 11 segnate «abolita»; per ogni nota abolita si è letto l'atto che la abolisce (tabella in `docs/provenienze.md`). I due elenchi entrano nei dati delle regole (versione 2026-12-03.1, R26: una nota abolita o che l'elenco non ha si dice alla ricetta, senza fermarla). `sync/` osserva la pagina ogni notte (fonte `aifa_elenco_note`): una nota nuova, un titolo che cambia (una nota che diventa «abolita») o un collegamento che sparisce diventano «da verificare», e gli elenchi si aggiornano con una versione nuova delle regole. Le note dell'elenco DPC della regione sono tutte in vigore. L'AIFA non pubblica un elenco aperto delle note per confezione: la nota della banca dati viene dall'elenco DPC.

**Il giro vero.** Il 3/12/2026 `sync/` ha scaricato i 18 file della fonte `aifa_liste` (pagina «Liste dei farmaci» e dati aperti) e l'importazione ha caricato in un database di prova quelli con una mappatura:

| File                                          | Righe importate | Note                                                     |
| --------------------------------------------- | --------------- | -------------------------------------------------------- |
| Lista di classe A per principio attivo (31/7) | 10.767          |                                                          |
| Lista di classe H per principio attivo (31/7) | 2.497           | 117 prezzi senza valore, come dice la mappatura          |
| Lista di trasparenza                          | 8.598           | gli zeri davanti all'AIC ripresi in tutte le righe       |
| Farmaci carenti (aggiornato all'1/12)         | 2.539           |                                                          |
| Registri attivi (19/11)                       | 374             | 2 righe in fondo senza il farmaco, saltate come previsto |
| Anagrafica delle confezioni (3/12)            | 160.071         |                                                          |

**Le liste che il programma non importa.** Gli altri file della fonte si scaricano e si conservano con le loro versioni, ma oggi nessuna regola e nessuna pagina li usa: senza mappatura l'importazione li lascia fuori e lo scrive nel rapporto. Se una funzione ne avrà bisogno, si aggiungeranno con un tipo di banca dati e una mappatura nuovi, controllati sul file vero.

| File (nome stabile, senza la cartella)                           | Che cosa contiene, letto nel file del 3/12/2026                                                                                                                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Classe-A_per_nome-commerciale`, `Classe-H_per_nome-commerciale` | le stesse liste di classe A e H, ordinate per nome commerciale                                                                                                                                    |
| `Elenco_Registri_PT_chiusi`                                      | i registri chiusi, con le colonne di quelli attivi più la data di fine del monitoraggio, il tipo e lo stato dell'accordo (MEA)                                                                    |
| `Strutture_registri_regioni`                                     | per ogni medicinale con registro: patologia, indicazione rimborsata, struttura sanitaria abilitata e regione                                                                                      |
| `lista-farmaci-malattie-rare`                                    | farmaci per le malattie rare, con le determinazioni e le indicazioni (aggiornamento del 25/11/2026)                                                                                               |
| `elenco-farmaci-MR-l648`                                         | farmaci erogabili a totale carico del SSN ai sensi della legge 648/1996 (aggiornamento del 25/11/2026; il daraxonrasib, inserito con il comunicato dell'AIFA del 3/12/2026, non c'è ancora: D348) |
| `Lista-farmaci-orfani`                                           | farmaci orfani: descrizione, date, AIC a 6 cifre, ATC, principio attivo, classe                                                                                                                   |
| `lista_farmaci_valutati_inserimento_classe_Cnn`                  | farmaci valutati per l'inserimento nella classe C(nn), con la procedura e il provvedimento dell'AIFA                                                                                              |
| `programmi_uso_compassionevole`                                  | programmi di uso terapeutico (aggiornamento del 05/11/2026)                                                                                                                                       |
| `Liste_sostanze_attive`                                          | sostanze attive con il numero di domande, per procedura (settembre 2022)                                                                                                                          |
| `PA_confezioni`                                                  | per ogni confezione: principio attivo, quantità e unità di misura                                                                                                                                 |
| `atc`                                                            | i codici ATC con la descrizione                                                                                                                                                                   |

Togliendo la data dai nomi dei file, `sync/` toglieva anche le cifre attaccate prima: «elenco-farmaci-MR-l648_25.11.2026» diventava «…-l6». Ora una data comincia dove prima non c'è una cifra, in `sync/` e nella stessa lettura delle intestazioni del programma; fra tutti i file scaricati e quelli del sito d'esempio cambia solo quel nome.

## Ripasso delle fonti dei LEA (3/12/2026, D327)

Per la regola sui file che servono ogni file dei LEA è stato riletto sulla pagina del Ministero «Il DPCM e gli allegati», aggiornata all'1/10/2026, e confrontato con la nostra copia per dimensione e impronta. Le impronte sono in `docs/provenienze.md`, «Fonti dei LEA».

- **Uguali**: i PDF da cui vengono le trascrizioni (allegati 2, 3, 4D, 7 e 8) e gli altri allegati. L'allegato 4 ora è un PDF solo, con lo stesso testo delle cinque parti da cui è stata fatta la trascrizione. Le trascrizioni non cambiano e non c'è niente da reimportare.
- **Nuovo**: il testo del DPCM 12/1/2017 aggiornato al 2026. Non cambia il programma: le categorie dei presidi citano articoli e allegati, non il loro testo.
- **Gazzetta Ufficiale**: nei numeri dall'1/10/2026 (n. 228) al 2/12/2026 (n. 281) nessun atto nuovo sui LEA. Il n. 282 del 3/12/2026 alle 7 era ancora in caricamento: si rilegge prima dell'unione. Letto il 4/12/2026: nessun atto sui LEA (D342); il n. 283 del 4/12/2026 si legge quando è caricato.

**Da dove li prende il programma.** La pagina è una fonte di `sync/`, `salute_lea_allegati`: diciannove PDF, compresi i cinque della Gazzetta del 2017 che la pagina prende da trovanorme (il nome del file viene dalla risposta). Ha `verifica_sempre`: il primo giro registra i file; dopo, un file nuovo o cambiato resta da verificare finché una persona non lo accetta (`sync/LEGGIMI.md`).

**Ogni scheda dice da quale PDF viene.** Le cinque schede dei LEA hanno `fonte`, `chiave` e `sha256_origine` del PDF della pagina. Quella delle note del nomenclatore ne ha due, l'allegato 4 e, in `altre_origini`, l'allegato 4D:

```json
"altre_origini": [
  { "fonte": "salute_lea_allegati", "chiave": "Allegato_4_D_….pdf", "sha256_origine": "…" }
]
```

L'importazione controlla ogni file d'origine come il primo. Se uno non è nello stato di `sync/`, la trascrizione non entra («PDF d'origine non trovato»); se uno è cambiato, è superata. La versione importata ricorda l'impronta del primo; il secondo si controlla a ogni importazione.

**PDF letti e senza dati per il programma.** Un PDF che non ha dati da importare si dichiara nella cartella delle trascrizioni, in `letti-senza-dati.json`:

```json
{
  "documenti": [
    {
      "fonte": "salute_lea_allegati",
      "chiave": "Allegato_1_Prevenzione_collettiva_e_sanit_pubblica.pdf",
      "sha256_origine": "impronta del PDF letto, come in stato.json",
      "documento": "DPCM 12/1/2017, allegato 1: prevenzione collettiva e sanità pubblica",
      "motivo": "descrive i programmi e le attività di prevenzione collettiva: non serve alla ricetta",
      "letto_da": "Nome e cognome",
      "letto_il": "AAAA-MM-GG"
    }
  ]
}
```

Finché il PDF in uso ha l'impronta letta, l'importazione lo riporta come «letto, senza dati per il programma», con il motivo, e non chiede niente a nessuno: il giro resta «ok». Se il PDF cambia, torna a chiedere la trascrizione, con «va riletto». Lo stesso documento due volte nell'elenco, in due elenchi o insieme a una trascrizione rende non valide quelle dichiarazioni: non si saprebbe quale lettura conta. I testi di `documento` e `motivo` si leggono nel rapporto dell'importazione: niente codici delle decisioni né percorsi.

| PDF della pagina                                                        | Nel programma                                                                                                                                                         |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| allegati 2, 3, 4 e 4D, 4A, 7, 8, 9, 10                                  | trascritti: nove PDF in otto schede (4A, 9 e 10 dal 4/12/2026, D350); il 9 dal 30/10/2026 è l'allegato F del DM 3/8/2026, in una scheda senza PDF della pagina (D415) |
| testo del DPCM aggiornato, allegati 1, 4B, 4C, 4RAD, 5, 6A, 6B, 11 e 12 | letti, senza dati per il programma: dieci PDF, ognuno con il motivo                                                                                                   |

**Al primo giro vero.** Il sito del Ministero risponde 403 a questo ambiente. Se bloccasse anche il computer che fa l'aggiornamento, `sync/` segnerebbe la fonte come errore e le schede dei LEA avrebbero «PDF d'origine non trovato»: le versioni già importate restano in uso, quelle nuove non entrano. Da confermare al primo giro, come per `salute_icd9cm` e `salute_nsis_class`.

## Rotte

Servono una sessione; non sono dati dei pazienti, quindi niente registro degli accessi alla cartella. Parametro facoltativo `data=AAAA-MM-GG` per consultare le banche dati a una data (A5).

| Rotta                                       | Risposta                                                                                                                                                                                                          |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/banche-dati`                      | versioni in uso                                                                                                                                                                                                   |
| `GET /api/farmaci?q=`                       | farmaci per nome, principio attivo, AIC o ATC, con versioni                                                                                                                                                       |
| `GET /api/farmaci/:aic`                     | il farmaco e gli equivalenti del suo gruppo, dalle liste di classe e dalla lista di trasparenza (D202)                                                                                                            |
| `GET /api/prestazioni?q=`                   | prestazioni per descrizione, branca, codice regionale o nazionale                                                                                                                                                 |
| `GET /api/esenzioni?q=`                     | esenzioni per codice o descrizione                                                                                                                                                                                |
| `GET /api/comuni/:codice`                   | comune per codice catastale                                                                                                                                                                                       |
| `GET /api/diagnosi?q=`                      | diagnosi ICD-9-CM per parole o codice, con i padri, se è una categoria, quante voci in tutto e le versioni (D186)                                                                                                 |
| `GET /api/diagnosi/:codice`                 | la voce di un codice (con o senza punto); `disponibile: false` se nessun catalogo è in uso                                                                                                                        |
| `GET /api/presidi/nomenclatore`             | presidi del nomenclatore con il codice e malattie rare che danno diritto a quelli dell'allegato 3, in vigore oggi (D218)                                                                                          |
| `GET /api/malattie-professionali?q=&lista=` | righe dell'elenco dell'art. 139 per parole, codice identificativo o ICD-10, con lista facoltativa (I, II, III), quante in tutto, atto, chi l'ha controllato; `disponibile: false` se l'elenco non è in uso (D320) |
| `GET /api/lea/allegati/:allegato`           | l'allegato 4A, 9 o 10 del DPCM LEA, voce per voce come stampato, con l'atto e chi l'ha controllato; `disponibile: false` se non è in uso (D350)                                                                   |
| `GET /api/banche-dati/aggiornamenti`        | ora e prossimo aggiornamento, giro in corso, ultimo giro con le cose da controllare, ultimi dieci giri                                                                                                            |
| `POST /api/banche-dati/aggiornamenti`       | avvia subito un giro (solo l'amministratore dello studio); 409 se uno è in corso o se il servizio non è configurato                                                                                               |

Le banche dati pubbliche non sono dati del medico: non entrano nella sua esportazione.

## Comandi

```sh
pnpm banche-dati:importa -- --dati ~/dati-pubblici --trascrizioni ~/trascrizioni
pnpm banche-dati:importa -- --esempio      # sync sul sito d'esempio, poi importazione (dati dimostrativi)
pnpm banche-dati:aggiorna -- --dati ~/dati-pubblici --trascrizioni ~/trascrizioni   # giro completo (D156)
pnpm banche-dati:aggiorna -- --esempio     # giro completo sul sito d'esempio
```

`banche-dati:aggiorna` prende la cartella, le trascrizioni e le fonti anche dalle variabili del servizio (`BANCHE_DATI_DIR`, `BANCHE_DATI_TRASCRIZIONI`, `BANCHE_DATI_FONTI`): un'attività pianificata del server lo può lanciare senza opzioni.

Codici d'uscita come `sync/`: `0` tutto a posto, `1` almeno un errore, `2` qualcosa da completare o verificare.

## Esempi e prove

- `fixtures/banche-dati/sito/`: sito d'esempio con le stesse fonti di `sync/fonti.json` (`fonti-prova.json`); le fonti d'esempio di un pacchetto regionale stanno in `fixtures/banche-dati/regions/<chiave>/fonti-prova.json`, con il loro sito in `sito/regions/<chiave>/` (D303). I file AIFA sono estratti dei file veri, con le intestazioni vere: righe copiate senza cambiare un byte (D148; fonte AIFA, licenza CC BY 4.0). Valgono le mappature del repository: le mappature di prova non ci sono più.
- Gli estratti coprono i casi dei file veri: anagrafica in utf-8 con `\n`, liste di classe in cp1252 con `\r\n` e il simbolo dell'euro, l'intestazione della classe H che va a capo, due prezzi della classe H che non sono numeri, un farmaco (paracetamolo) fuori dalle liste di classe.
- `fixtures/banche-dati/trascrizioni/`: trascrizioni d'esempio nazionali, con le impronte vere dei PDF d'esempio; quelle di un pacchetto regionale stanno in `fixtures/banche-dati/regions/<chiave>/trascrizioni/` (D303). Per il Piemonte la riga DPC (dulaglutide, nota 100, piano terapeutico) è quella dell'elenco della Regione del 9/7/2026; catalogo ed esenzioni sono inventati.
- `fixtures/banche-dati/genera.py`: rigenera gli esempi (serve `openpyxl`), anche quelli dei pacchetti regionali con il loro `regions/<chiave>/genera.py`; le due righe ISTAT stanno in `istat-comuni-esempio.json`.
- Tabelle INAIL (D318): i due file d'esempio hanno i fogli, le intestazioni e alcune righe dei file veri, controllate una per una (Agrigento e Girgenti con lo stesso codice ISTAT, Assemini prima e dopo la provincia nuova con le date di Excel, Roma con tre ASL, Torino con più CAP, apolide e Italia fra le nazioni); la pagina d'esempio elenca anche il file delle variazioni, che i filtri non prendono.
- Comuni immaginari (D318): i pazienti di prova nascono in comuni che non esistono, con il codice catastale che comincia per X (il loro codice fiscale non può essere di una persona vera). Con le banche dati d'esempio (prove, dimostrazione, `banche-dati:importa -- --esempio`) il programma aggiunge ai comuni dell'INAIL una serie a sé, `inail-comuni-immaginari` (X001–X999, codice ISTAT 999 seguito dal numero, validi dal 1900), così il controllo fra codice fiscale e comune di nascita si prova fino in fondo. Non viene da `sync/` e in uno studio vero non c'è (`apps/api/src/reference/imaginary-towns.ts`).
- Le prove (`apps/api/test/banche-dati.test.ts`) servono il sito in locale, lanciano `sync/banche_dati.py` vero e importano il suo output (D63).

## Che cosa non è stato provato

- L'aggiornamento di ogni notte sulle fonti vere: provato solo sul sito d'esempio, con un orologio finto per l'ora e per i due cambi dell'ora. Il primo giro sui siti veri va fatto da un computer dello studio (requisiti, «Ambiente di test»).
- Due istanze del servizio insieme: un giro solo alla volta è garantito dal database (vincolo sul giro in corso), provato con due avvii nello stesso servizio.
- I moduli dei certificati non sono ancora tra le fonti controllate: gli atti dei modelli ufficiali entreranno in `sync/fonti.json` con la tappa 13.

- L'importazione nel database dei file AIFA interi: il 3/12/2026 `sync/` ha scaricato dal sito vero dell'AIFA i 18 file della fonte `aifa_liste` e l'importazione ha caricato in un database di prova quelli con una mappatura, come atteso (D326, «Ripasso delle fonti dell'AIFA»); il giro di ogni notte sul sito vero, da un computer dello studio, resta da provare. Il file ISTAT completo non si raggiunge dal cloud.
- Le intestazioni ISTAT vengono da un'estrazione testuale, non dai byte del file: da confermare al primo giro.
- Un XLSX scritto da Excel: l'esempio lo scrive `openpyxl`, che usa testi in linea. I testi condivisi, tipici di Excel, sono provati con un file costruito nella prova.
- I tempi d'importazione del file ISTAT completo e dell'anagrafica AIFA, che supera i 50 MB: l'importazione procede a blocchi di 1000 righe, ma non è stata misurata su file così grandi.
