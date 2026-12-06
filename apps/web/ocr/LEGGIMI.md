# Riconoscimento del testo dei referti (D370)

I file con cui il browser legge le scansioni dei referti di laboratorio. Li serve il nostro dominio (regola 8); il plugin `apps/web/vite-ocr.ts` li mette accanto alla pagina con nomi fissi.

| File servito                  | Da dove viene                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| `ocr-ita.traineddata`         | `ita.traineddata` di questa cartella                                                  |
| `ocr-worker.js`               | `ocr-worker.js` di questa cartella, nostro                                            |
| `ocr-tesseract.min.js`        | `tesseract.js/dist/worker.min.js`, pacchetto npm `tesseract.js` 7.0.0 (Apache-2.0), senza gli indirizzi della CDN |
| `ocr-core-simd-lstm.wasm.js`  | pacchetto npm `tesseract.js-core` 7.0.0 (Apache-2.0), per i browser con SIMD           |
| `ocr-core-lstm.wasm.js`       | pacchetto npm `tesseract.js-core` 7.0.0 (Apache-2.0), per gli altri                    |

I valori predefiniti di Tesseract puntano a una CDN (jsdelivr): noi passiamo sempre i percorsi dei nostri file, quindi non si usano. Perché il codice servito non nomini CDN (regola 8), nella costruzione il plugin rende relativi i due indirizzi del Worker di Tesseract e sostituisce il modulo dei valori predefiniti del lato pagina (`src/worker/browser/defaultOptions.js`) con uno senza indirizzi; se una versione nuova li scrive in un altro modo, la costruzione si ferma. La prova `apps/web/test/nessuna-cdn.test.ts` controlla l'interfaccia costruita.

## Il modello italiano

`ita.traineddata` è il modello italiano «fast» del progetto Tesseract, copiato senza modifiche dal repository ufficiale `tesseract-ocr/tessdata_fast`: https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/ita.traineddata. Licenza Apache 2.0 (`LICENSE`, dallo stesso repository). L'impronta è in `SHA256SUMS`, controllata dalla prova delle provenienze (`packages/brand/test/provenienza.test.ts`).

Verificato il 6/12/2026: il file è identico (stessa impronta SHA-256) nelle versioni 4.0.0 e 4.1.0 del repository e nel ramo principale, quindi è l'ultima versione; dentro dice «4.00.00alpha:ita:synth20170629». Scelto fra i tre modelli ufficiali con una prova su un referto vero trasformato in immagine, senza salvarlo:

| Modello                         | Dimensione | Esito                                                                                                  |
| ------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------ |
| `tessdata_fast`                 | 2,7 MB     | scelto: il più veloce, e il più vicino alla lettura del testo (46 righe su 49 identiche, tutti i valori giusti) |
| `tessdata` (con il motore vecchio) | 16 MB   | più lento, più valori incerti                                                                          |
| `tessdata_best`                 | 8,9 MB     | non si carica con `tesseract.js-core` 7.0.0 (manca una funzione del motore per i modelli a virgola mobile) |

Provato anche nel browser (Chromium) il 6/12/2026, con le pagine dello stesso referto trasformate in immagini a 200 punti per pollice: PDF di sole immagini, 45 esami riconosciuti su 49 e 44 identici alla lettura del testo; PDF con la prima pagina di testo e le altre di immagini, 47 e 46; una pagina in PNG e una in JPEG, tutti gli esami riconosciuti identici. Negli esami riconosciuti nessun valore e nessun limite è diverso; le differenze sono in qualche lettera dei nomi e delle unità, che il medico corregge. Le pagine si disegnano alla risoluzione delle immagini che contengono: a 300 punti per pollice rispetto alle misure della pagina, un PDF con misure strane dava 29 esami su 49.

Il modello del pacchetto npm `@tesseract.js-data/ita` 1.0.0 non serve: la sua cartella `4.0.0` è il modello `tessdata` 4.0.0, la `4.0.0_best_int` è un file ricavato, che non è nel repository ufficiale.
