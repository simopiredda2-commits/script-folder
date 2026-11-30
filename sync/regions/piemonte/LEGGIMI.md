# sync – fonti della Regione Piemonte

Le fonti del pacchetto del Piemonte, in `fonti.json` accanto a questo file. Lo script le legge insieme a quelle nazionali (`sync/fonti.json`); il resto è in `sync/LEGGIMI.md`.

| Fonte | Cosa | Stato al 17/11/2026 |
|---|---|---|
| `piemonte_dpc` | Regione Piemonte: farmaci PHT in distribuzione per conto (PDF) | verificata |
| `piemonte_catalogo` | Regione Piemonte: catalogo delle prestazioni, D.D. 710/2026 (PDF) | da confermare al primo giro |
| `piemonte_esenzioni_prestazioni` | Regione Piemonte: esenzioni e prestazioni associate, D.D. 1167/2022 (PDF) | verificata |
| `piemonte_bur_osserva` | Bollettino regionale: segnala gli atti nuovi su catalogo, esenzioni, DPC e ricette, senza scaricarli | da confermare al primo giro |

Restano fuori AURA e SAR, che sono servizi con credenziali e non banche dati da scaricare (`non_scaricabili` in `fonti.json`).
