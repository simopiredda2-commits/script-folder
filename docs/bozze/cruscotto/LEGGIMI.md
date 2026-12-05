# Bozza del cruscotto del governo clinico

Bozza grafica della pagina «Archivio › Governo clinico», da far vedere a Simone prima di costruirla (`CLAUDE.md`, «Che cosa resta», punto 2; D293, D360). Due proposte sugli stessi dati: **A**, una scheda per area; **B**, una tabella unica con il dettaglio a lato. Si passa dall'una all'altra con i pulsanti in alto (`#proposta-a`, `#proposta-b`).

- Pagina privata su claude.ai: https://claude.ai/artifact/FRZeMBbndfJM66ZauAaRjf (5/12/2026).
- Funzionano solo il cambio di proposta, «Come si conta» e «Dettagli»: menu, scelte e pulsanti sono finti.
- Nessun elenco di pazienti da richiamare: solo conteggi con la fonte, chi ha scritto la definizione e la versione; confronto con l'AFT solo con la mediana e il valore dell'AFT nell'insieme (D293, D294, `docs/dispositivo-medico.md`).

## Che cosa è inventato e che cosa viene dalle fonti

- Inventati: medico, studio, AFT, assistiti, numeri e mediane, l'obiettivo del 70 % sull'emoglobina glicata (segnato «obiettivo d'esempio»), la versione degli indicatori e l'ora del calcolo.
- Dalle fonti, ricontrollati sui testi scaricati (copie e impronte in `docs/provenienze.md`):
  - accordo integrativo regionale del Piemonte 2024 (D.G.R. 31-8647/2024): obiettivi di processo e di risultato dell'AFT (artt. 16 e 17); screening oncologici, 2,10 € per caso fino al 40 % degli eleggibili inviati, 2,30 € fino al 60 %, 2,50 € oltre, 0,50 € in più se tutta l'AFT è nella fascia, nella prima con almeno il 25 % (art. 37, c. 6); elenco dei vaccinati antinfluenzali entro il 31 gennaio (art. 37, c. 7);
  - accordo dell'8/4/2026 (D.G.R. 23-2480/2026, D335): quota di 2,82 € per assistito, 1,98 € di processo e 0,84 € di risultato;
  - circolare del Ministero della Salute per la stagione 2026-2027, par. 4.4.3: 75 % obiettivo minimo e 95 % ottimale per i 65 anni e più;
  - ACN, allegati 8 e 9, art. 6, c. 1: riepilogo degli accessi a domicilio al Distretto entro il giorno 10.

## File della pagina pubblicata

`index.html` è la sola copia nel repository. Con la pagina si pubblicano, copiati identici:

- `caratteri/`: `special-gothic-expanded-one-latin-400-normal.woff2`, `ibm-plex-sans-latin-{400-normal,400-italic,500-normal,600-normal}.woff2`, `ibm-plex-mono-latin-{400,500}-normal.woff2`, dai pacchetti `@fontsource` 5.3.0 (licenza OFL 1.1, cartella `files/` di ogni pacchetto);
- `marchi/`: `con-nome.svg` da `packages/brand/assets/logo/` e `script_simbolo.svg` da `packages/brand/assets/script/` (impronta in `SHA256SUMS`).

Per aprirla in locale si mettono quei file accanto a `index.html`, nelle due cartelle.

## Prove

Con il Chromium di `/opt/pw-browsers`, a 1280, 720 e 400 px: nessun errore, nessuno scorrimento orizzontale della pagina, caratteri caricati, «Come si conta» apre il dialogo, «Dettagli» il riquadro a lato (sotto i 1181 px il dialogo). Non provati: WebKit, Firefox, lettori di schermo, la pagina dentro la cornice di claude.ai.
