# Bozza degli strumenti con l'intelligenza artificiale

Bozza grafica dei tre strumenti con l'intelligenza artificiale che non decidono (`CLAUDE.md`, «Che cosa resta», punto 4; D290), da far vedere a Simone prima di costruirli: valori dei referti da validare, codici ICD-9-CM proposti dal testo del medico, ricerca nelle linee guida e nelle schede tecniche senza i dati del paziente. Sotto, le regole comuni e che cosa resta fuori (regola 3, D293, D294, `docs/dispositivo-medico.md`).

Aggiornata il 6/12/2026 con «Esami nel tempo e intervalli delle linee guida» (D367–D369, D372): una scheda per esame con l'ultimo valore, l'intervallo del referto e il grafico dei valori nel tempo; aperta la scheda, il grafico grande, i valori dei referti e la scheda della linea guida con «Leggi il passo»; il limite di una linea guida scelto dal medico, da approvare; la pressione con le classi dell'ESH, senza colore. Le fasce delle schede sono sei blu della tinta di SCRIPT, a passi regolari, con una linea bianca fra l'una e l'altra; in giallo, come una selezione, solo la fascia scelta dal medico come limite (D373). La prima parte dice ora che la lettura dei referti è costruita, nel browser (D370, D371), e la variante della ricerca con il riassunto è segnata come scartata (D366).

- Pagina privata su claude.ai: https://claude.ai/artifact/UADVbSDEeUUwDfsCVmZz1x (5/12/2026, aggiornata il 6/12/2026).
- Tutto è finto tranne gli esami nel tempo: lì le schede si aprono, «Leggi il passo» mostra il passo o il motivo per cui manca, e il limite si cambia nella pagina, senza registrare niente. Il servizio di intelligenza artificiale non c'è: nel programma sarà un simulatore finché non si sceglie un fornitore nell'UE, con la valutazione d'impatto sulla protezione dei dati (regole 7 e 8).

## Che cosa è inventato e da dove viene il resto

- Inventati: la paziente (Anna Bianchi, 67 anni), il medico, il laboratorio, i cinque referti dal 12/12/2024 al 28/11/2026 con i valori e gli intervalli stampati, le misure della pressione, il limite dell'LDL scelto dal medico il 28/11/2026, la nota del diario, la domanda di ricerca. I valori sono coerenti tra loro: l'LDL è calcolato con la formula di Friedewald dal colesterolo totale, dall'HDL e dai trigliceridi; il filtrato con l'equazione CKD-EPI 2021 dalla creatinina, per una donna di 65–67 anni.
- I passi delle fonti nella ricerca sono segnaposto tra parentesi quadre. L'unico testo di una fonte copiato nella bozza è il passo della Nota 13 negli esami nel tempo: è un atto pubblico, ed è scritto come è stampato.
- Dai dati del programma, ricontrollati sui file:
  - le descrizioni dei codici ICD-9-CM 250.00 e 401.9, da `packages/reference/data/trascrizioni/icd9cm/icd9cm-2007-elenco-sistematico.csv` (versione italiana 2007, D186);
  - le descrizioni dei codici LOINC 1558-6, 59261-8, 2093-3, 2085-9, 2571-8, 13457-7, 2160-0 e 98979-8, da `packages/integrations/fse-ufficiale/loinc/2.16.840.1.113883.6.1.csv` (versione 2.82, D310).
- Dalle fonti, lette sui file ufficiali il 6/12/2026, con impronte e indirizzi in `docs/provenienze.md`, «Fonti della classe del software e degli intervalli delle linee guida»:
  - LDL: Nota 13 dell'AIFA, aggiornata dalla determina DG 26/2023, tabella delle categorie di rischio, pagina 2;
  - emoglobina glicata, obiettivi: SID e AMD, «La terapia del diabete mellito di tipo 2», Sistema Nazionale Linee Guida dell'ISS, aggiornamento del 27/10/2025, raccomandazioni 1.1, 1.2.1 e 1.2.2;
  - emoglobina glicata e glicemia nella diagnosi: AMD e SID, «Standard italiani per la cura del diabete mellito 2018», I.A, pagina 4;
  - filtrato glomerulare: KDIGO 2024, tabella 2, pagina S137;
  - pressione: linee guida ESH 2023, tabella 1.

  I nomi delle classi di KDIGO e dell'ESH sono tradotti da noi. Condizioni d'uso: la Nota 13 è un atto pubblico; KDIGO ha la licenza CC BY-NC-ND 4.0, che esclude l'uso commerciale; la linea guida SID-AMD non dichiara una licenza; l'articolo dell'ESH ha tutti i diritti riservati; gli Standard 2018 vietano di riprodurne qualsiasi parte senza l'autorizzazione di AMD e SID. Per il programma vanno chiarite prima di costruire (voce M8 del collaudo, D372).

## File della pagina pubblicata

`index.html` è la sola copia nel repository. Con la pagina si pubblicano, copiati identici (confrontati byte per byte il 5/12/2026):

- `caratteri/`: `special-gothic-expanded-one-latin-400-normal.woff2`, `ibm-plex-sans-latin-{400-normal,400-italic,500-normal,600-normal}.woff2`, `ibm-plex-mono-latin-{400,500}-normal.woff2`, dai pacchetti `@fontsource` 5.3.0 (licenza OFL 1.1, cartella `files/` di ogni pacchetto);
- `marchi/`: `con-nome.svg` da `packages/brand/assets/logo/` e `script_simbolo.svg` da `packages/brand/assets/script/` (impronta in `SHA256SUMS`).

Per aprirla in locale si mettono quei file accanto a `index.html`, nelle due cartelle.

## Prove

Con il Chromium di `/opt/pw-browsers`, a 1280, 720 e 400 px (6/12/2026): nessun errore, nessuno scorrimento orizzontale della pagina né delle tabelle dei valori, caratteri e marchi caricati; le otto schede degli esami si aprono, il fuoco va al titolo della scheda aperta, il limite scelto cambia i segni, la frase con chi l'ha scelto, il grafico e la fascia gialla sulla scheda, «Leggi il passo» apre e chiude il passo. Non provati: WebKit, Firefox, lettori di schermo, la pagina dentro la cornice di claude.ai.
