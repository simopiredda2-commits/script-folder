# Farmaci AIFA per la dimostrazione

Dati aperti di AIFA, solo per la dimostrazione nel browser (D256, D261, D326). Il programma vero li prende da `sync/`, con gli stessi file.

- `Classe-A_per_principio-attivo_31-07-2026.csv.gz` e `Classe-H_per_principio-attivo_31-07-2026.csv.gz`: le liste intere di AIFA del 31/7/2026, lette il 3/12/2026, senza cambiare un byte: 10.767 codici AIC nella classe A e 2.497 nella classe H. Fino alla D326 c'erano le liste del 30/6/2026, lette il 18/11/2026. La pagina d'esempio delle liste collega gli estratti con il nome del 30/6/2026: nella dimostrazione collega questi file, con il loro nome (`apps/demo/scripts/prepara-database.ts`).
- `confezioni_fornitura.csv.gz`: l'anagrafica intera delle confezioni di AIFA, letta il 3/12/2026, senza cambiare un byte (D261, D326). Sono 160.071 confezioni: 160.038 «Autorizzata» e 33 «Sospesa». 13.041 hanno un codice AIC in una delle due liste; le altre 147.030 nelle liste non ci sono: 68.465 con obbligo di prescrizione, 78.560 senza (di cui 2.522 da banco e 74.301 omeopatiche, cioè con «Omeopatico» nella colonna TIPO_PROCEDURA), 5 senza regime scritto. Fino alla D326 c'era l'anagrafica del 20/11/2026; fino alla D257 c'erano solo le confezioni delle due liste.
- `SHA256SUMS`: impronte dei contenuti non compressi, che sono quelle dei file d'origine. Le impronte sono anche in `docs/provenienze.md`.

Fonte: AIFA, dati aperti con licenza CC BY 4.0 (https://www.aifa.gov.it/open-data): liste dei farmaci (https://www.aifa.gov.it/liste-dei-farmaci) e anagrafica delle confezioni (https://drive.aifa.gov.it/farmaci/confezioni_fornitura.csv). I prezzi e le classi sono quelli del 31/7/2026 e non si aggiornano: servono a provare il programma, non a prescrivere.

Si rifanno con:

    python3 -I apps/demo/scripts/estrai-aifa.py CLASSE_A.csv CLASSE_H.csv ANAGRAFICA.csv apps/demo/dati/aifa

Con liste di una data nuova si aggiornano anche i nomi in `apps/demo/scripts/prepara-database.ts` e in `apps/api/test/dati-dimostrativi.test.ts`.
