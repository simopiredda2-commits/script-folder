# sync – fonti della Regione Piemonte

Le fonti del pacchetto del Piemonte, in `fonti.json` accanto a questo file. Lo script le legge insieme a quelle nazionali (`sync/fonti.json`); il resto è in `sync/LEGGIMI.md`.

| Fonte | Cosa | Stato |
|---|---|---|
| `piemonte_dpc` | Regione Piemonte: farmaci PHT in distribuzione per conto (PDF), aggiornamento del 9/7/2026 | verificata il 3/12/2026: stessa impronta della copia del 18/11/2026 |
| `piemonte_catalogo` | Regione Piemonte: catalogo delle prestazioni, D.D. 710/2026 (PDF), con l'impronta confrontata con la copia da cui vengono le trascrizioni | verificata il 3/12/2026 |
| `piemonte_bur_osserva` | Bollettino regionale: indice del numero corrente, con la sezione degli atti e i supplementi; segnala gli atti nuovi su catalogo, esenzioni, farmaci, ricette e medicina generale, senza scaricarli | verificata il 3/12/2026 sugli indici di 14 numeri e sul n. 48 |

Il Bollettino si osserva con tre opzioni delle pagine osservate (`sync/LEGGIMI.md`): `segui` per leggere la sezione degli atti e i supplementi elencati nell'indice, `titolo_dopo_il_link` perché nell'indice il titolo dell'atto sta dopo il link, `riconosci_dal_titolo` perché l'indirizzo di un atto passa a un altro atto a ogni numero. Le pagine non dichiarano la codifica: lo script le legge in Windows-1252 quando non sono in UTF-8. A gennaio, finché non esce il primo numero dell'anno, legge il numero corrente dell'anno prima e lo scrive nel rapporto.

Restano fuori (`non_scaricabili` in `fonti.json`):

- AURA e SAR, che sono servizi con credenziali e non banche dati da scaricare;
- l'elenco regionale delle esenzioni e delle prestazioni associate. L'ultimo pubblicato (D.D. 1167/2022, con l'allegato C della D.D. 1452/2023) è precedente al nomenclatore in vigore, e dal 2024 la Regione rimanda all'allegato 8 del DPCM sui LEA (D.G.R. 3-8294/2024, punto 6). Fino al 3/12/2026 lo script scaricava ogni notte il PDF del 2022, che l'importazione non usa.
