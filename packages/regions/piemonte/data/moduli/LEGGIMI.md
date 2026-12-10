# Moduli della Regione Piemonte

Moduli in PDF della Regione Piemonte su cui il programma stampa i modelli `ausili-assorbenza-domicilio` e `ausili-assorbenza-rsa` (`apps/api/modelli/regions/piemonte/`, D452), copiati senza cambiarli, con il loro nome. `SHA256SUMS` contiene le impronte; una prova controlla che ogni PDF della cartella abbia l'impronta scritta lì.

## Provenienza

| Qui                                                    | Che cos'è                                                                                                                                                                                                       | Da dove viene                                                                                                                                                                                        |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Modello_prescrizione_ausili_assorbenza_RSA.pdf`       | «Allegato A – Modello di prescrizione ausili per l'assorbenza per pazienti con incontinenza stabilizzata o irreversibile (avanzato)», 4 pagine con la tabella dei dispositivi; PDF del 29/3/2023; 284.269 byte | Mandato da Simone il 10/12/2026 (D448): è il modello che la dottoressa usa per i pazienti in RSA. Confrontato con l'allegato A della D.D. 738/2023 il 10/12/2026: stesso testo, 982 parole su 982 (D452). |
| `Modello_prescrizione_ausili_assorbenza_domicilio.pdf` | «Modello di prescrizione ausili per l'assorbenza per pazienti con incontinenza stabilizzata o irreversibile (semplificato)», 3 pagine, scansione del 25/11/2019; 910.377 byte                                  | Mandato da Simone il 10/12/2026 (D448): è il modello che la dottoressa usa per i pazienti a domicilio. Confrontato con le pagine 16-18 della D.G.R. 47-7790/2018 il 10/12/2026: stesso testo, salvo la lettura della scansione (D452). |

Tutti e due sono moduli in bianco, senza dati di pazienti o di medici (controllati a vista il 10/12/2026).

## Confronto con le fonti ufficiali (10/12/2026, D452)

Gli atti, dal Bollettino Ufficiale della Regione Piemonte, letti tutti: nessuno dopo i due qui sotto cambia i modelli, e una ricerca degli atti del 2025 e del 2026 non ne trova.

| Atto | Bollettino | Byte | SHA-256 | Che cosa dice dei modelli |
| --- | --- | --- | --- | --- |
| D.G.R. 30/10/2018, n. 47-7790 | n. 45 dell'8/11/2018 | 967.802 | `20501aea364409ecd25f0a3fac425a7f9fdd5949791ac0133ccfedddff7e8525` | I due modelli: semplificato alle pagine 16-18, avanzato dalla 19 |
| D.G.R. 1/4/2021, n. 3-3042 | n. 15 del 15/4/2021 | 830.034 | `31e2681f11705c53deea3caba54a6ef55c5a2ede7c7bbdaf10490b105b8ee760` | Linee di indirizzo nuove; nessun modello |
| D.G.R. 21/3/2023, n. 22-6627 | n. 13, supplemento 2, del 30/3/2023 | 2.516.245 | `5c547c687f926bcd8e10cc6d400713b8c61c809e74d3a235a9f53341c67b6f43` | «Con DGR n. 47-7790 e s.m.i. … due modelli prescrittivi»; nessun modello (allegato letto con l'OCR) |
| D.D. 29/3/2023, n. 738 | n. 14 del 6/4/2023 | 303.788 | `6244ee1b9d5eb0b299a40a9bb32bfdd28a3f85c583395869c6fb9281703582cb` | Allegato A: l'avanzato con i codici ISO nuovi |
| D.G.R. 11/12/2023, n. 12-7878 | n. 50, supplemento 4, del 14/12/2023 | 281.443 | `0bb1a0f451c83ff5d499c0e1a765508818a465c0906a441cbf07ae786dc01654` | Accordo per il supporto in farmacia e criteri dei prodotti; nessun modello |
| D.G.R. 30/12/2024, n. 12-694 | — | 221.467 | `b3606ef029925bb622e34e8a590d1c01b7f789061e6339130731a388c0818d90` | Accordo con le farmacie; nessun modello |

## La tabella dei dispositivi (10/12/2026, D458)

`assorbenza-dispositivi.csv` è la trascrizione delle 66 righe della tabella della pagina 2 del modello avanzato, che nel PDF è un'immagine: codice ISO, descrizione, livello e formato come sono stampati, letti con l'OCR cella per cella e confrontati a vista con l'immagine, tutte le righe. Le colonne `gravissima`, `grave`, `media`, `lieve`, `medullolesi` e `fecale` hanno il «Massimo pezzi erogabili» della tabella 3 della D.G.R. 22-6627/2023 (allegato 1, appendice: 3.a pannoloni, 3.b sagomati, 3.c pull on e traverse, poi i prodotti per i bambini), come stampato, vuote dove la tabella non ha un numero; `nota` è la nota della tabella. Differenze di sola scrittura: le maiuscole della traversa e «Con» a inizio riga scritto «con». `packages/regions/piemonte/scripts/assorbenza-dispositivi.py` ne fa i campi e i punti del modello `ausili-assorbenza-rsa`. Prima dell'uso la controlla una persona diversa da chi l'ha scritta (A8).
