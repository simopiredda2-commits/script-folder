# Bozza degli strumenti con l'intelligenza artificiale

Bozza grafica dei tre strumenti con l'intelligenza artificiale che non decidono (`CLAUDE.md`, «Che cosa resta», punto 4; D290), da far vedere a Simone prima di costruirli: valori dei referti da validare, codici ICD-9-CM proposti dal testo del medico, ricerca nelle linee guida e nelle schede tecniche senza i dati del paziente. Sotto, le regole comuni e che cosa resta fuori (regola 3, D293, D294, `docs/dispositivo-medico.md`).

- Pagina privata su claude.ai: https://claude.ai/artifact/UADVbSDEeUUwDfsCVmZz1x (5/12/2026).
- Tutto è finto: menu, caselle e pulsanti non fanno niente. Il servizio di intelligenza artificiale non c'è: nel programma sarà un simulatore finché non si sceglie un fornitore nell'UE, con la valutazione d'impatto sulla protezione dei dati (regole 7 e 8).
- Una variante da scegliere: la ricerca con un breve riassunto sopra i passi delle fonti.

## Che cosa è inventato e che cosa viene dai dati del programma

- Inventati: la paziente (Anna Bianchi, 67 anni), il medico, il laboratorio, il referto con i valori e gli intervalli stampati, la nota del diario, la domanda di ricerca.
- I passi delle fonti nella ricerca sono segnaposto tra parentesi quadre: nessun testo di scheda tecnica o di linea guida è scritto nella bozza.
- Dai dati del programma, ricontrollati sui file:
  - le descrizioni dei codici ICD-9-CM 250.00 e 401.9, da `packages/reference/data/trascrizioni/icd9cm/icd9cm-2007-elenco-sistematico.csv` (versione italiana 2007, D186);
  - le descrizioni dei codici LOINC 59261-8, 2093-3, 2085-9, 2571-8, 13457-7 e 2160-0, da `packages/integrations/fse-ufficiale/loinc/2.16.840.1.113883.6.1.csv` (versione 2.82, D310).

## File della pagina pubblicata

`index.html` è la sola copia nel repository. Con la pagina si pubblicano, copiati identici (confrontati byte per byte il 5/12/2026):

- `caratteri/`: `special-gothic-expanded-one-latin-400-normal.woff2`, `ibm-plex-sans-latin-{400-normal,400-italic,500-normal,600-normal}.woff2`, `ibm-plex-mono-latin-{400,500}-normal.woff2`, dai pacchetti `@fontsource` 5.3.0 (licenza OFL 1.1, cartella `files/` di ogni pacchetto);
- `marchi/`: `con-nome.svg` da `packages/brand/assets/logo/` e `script_simbolo.svg` da `packages/brand/assets/script/` (impronta in `SHA256SUMS`).

Per aprirla in locale si mettono quei file accanto a `index.html`, nelle due cartelle.

## Prove

Con il Chromium di `/opt/pw-browsers`, a 1280, 720 e 400 px: nessun errore, nessuno scorrimento orizzontale della pagina, caratteri e marchi caricati. Non provati: WebKit, Firefox, lettori di schermo, la pagina dentro la cornice di claude.ai.
