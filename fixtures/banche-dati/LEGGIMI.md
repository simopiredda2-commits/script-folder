# Banche dati d'esempio

File per provare l'importazione delle banche dati pubbliche senza raggiungere siti reali (vedi `docs/banche-dati.md`).

- `sito/`: un sito finto con le stesse fonti di `sync/fonti.json`; le prove lo servono in locale e ci lanciano sopra `sync/banche_dati.py` vero.
- `fonti-prova.json`: le fonti di `sync/` puntate al sito finto (`__BASE__` diventa l'indirizzo del server).
- `trascrizioni/`: trascrizioni d'esempio dei PDF, con le impronte dei PDF del sito finto.
- `genera.py`: rigenera tutto (`python3 -I fixtures/banche-dati/genera.py`, serve `openpyxl`).
- `istat-comuni-esempio.json`: le due righe del file ISTAT dei comuni da cui `genera.py` scrive l'XLSX.
- `regions/<chiave>/`: i dati d'esempio di un pacchetto regionale (fonti, trascrizioni e il suo `genera.py`, che `genera.py` lancia), con il sito in `sito/regions/<chiave>/` (D303).

Che cosa è vero:

- **AIFA**: intestazioni e righe copiate senza cambiare un byte dai file AIFA letti il 18/11/2026 (anagrafica delle confezioni; liste di classe A e H del 30/6/2026) e il 20/11/2026 (una confezione di ranitidina «Sospesa» e una di ENTRESTO dell'anagrafica, D205 e D206; righe dell'elenco dei registri e piani terapeutici attivi del 19/11/2026, con tre righe della coda del file che l'importazione salta, D206). Fonte: AIFA, dati aperti con licenza CC BY 4.0 (https://www.aifa.gov.it/open-data). Amlodipina, metformina e atorvastatina con un equivalente di marca, dulaglutide, ceftriaxone in classe H, paracetamolo fuori dalle liste di classe, e due prezzi della classe H che non sono numeri. Valgono le mappature del repository (`packages/reference/data/mappature.json`).
- **ISTAT**: le intestazioni e le due righe di Agliè e Airasca, lette il 18/11/2026 dal file aggiornato al 21/02/2026 (`istat-comuni-esempio.json`).

- **ICD-9-CM, indice alfabetico** (D455): 587 righe vere della trascrizione del programma, scelte perché portano ai codici dell'elenco di prova, con le voci sopra e i rimandi.
- **ICD-10-IM** (D311): le intestazioni dell'elenco sistematico e della tabella di transcodifica del Ministero della Salute, lette l'1/12/2026 nei file della versione gamma 2.2. Le righe sono inventate: i codici sono quelli della classificazione dell'OMS, i titoli li abbiamo scritti noi, le coppie della transcodifica sono di prova. I file veri hanno la licenza CC BY-NC-ND 4.0 e non entrano nel repository (`docs/icd10im.md`).
- **INAIL** (D318): nomi dei fogli, intestazioni e 33 righe delle tabelle di decodifica del certificato di infortunio, copiate senza cambiarle dai file letti il 2/12/2026 (comuni, ASL e CAP V4.0 del 22/05/2026; nazioni e cittadinanze V1.0 dell'11/06/2021), con le date di Excel dove le ha il file vero. Ogni riga è stata confrontata con il file vero. I fogli d'introduzione e la pagina sono nostri. Il sito dell'INAIL non dichiara una licenza: sono poche righe di fatti, solo per le prove.

Inventato: catalogo delle prestazioni, esenzioni, righe ICD-10-IM, atti di prova, persone che trascrivono. I prezzi e le classi sono quelli dei file del 30/6/2026 e non si aggiornano: servono a provare il programma, non a prescrivere. Nessun dato di pazienti.
