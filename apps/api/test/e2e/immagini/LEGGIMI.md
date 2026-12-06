# Immagini inventate per le prove nel browser

`referto-scansione.png` è la «scansione» del referto inventato con cui la prova nel browser legge un'immagine e un PDF di sole immagini (D370). La pagina ha dati inventati: un laboratorio, un paziente e un codice fiscale che non esistono, una data fissa e tre esami. Le righe e l'intestazione sono in `referto-scansione.ts`.

L'immagine la disegna e la fotografa Chromium, una volta sola, con `genera.ts`:

```sh
pnpm --filter @mmg/api exec tsx test/e2e/immagini/genera.ts
```

Una fotografia fatta a ogni giro delle prove cambiava di qualche punto da una macchina all'altra della CI, e con lei il riconoscimento del testo: nel giro 901 uno «0» dell'intervallo non era stato letto (D371). Con un'immagine fissa, ogni macchina e ogni browser leggono lo stesso file.

L'impronta è in `SHA256SUMS`; la prova delle provenienze (`packages/brand/test/provenienza.test.ts`) la confronta con il file. Dopo aver rifatto l'immagine si aggiorna l'impronta.
