/* global self, importScripts */
/*
 * Worker del riconoscimento del testo (D370). Carica il Worker di Tesseract (ocr-tesseract.min.js)
 * e corregge prima un messaggio: Tesseract 7.0.0 accetta il modello già caricato ({ code, data })
 * per la lingua, ma nell'avvio del motore prende `data` al posto di `code` come nome della lingua.
 * Il modello arriva dalla pagina, dal nostro dominio: nessuna risorsa da altri siti (regola 8).
 */
self.addEventListener('message', (event) => {
  const job = event.data;
  if (job && job.action === 'initialize' && job.payload && Array.isArray(job.payload.langs))
    job.payload.langs = job.payload.langs.map((l) => (typeof l === 'string' ? l : l.code));
});
importScripts('ocr-tesseract.min.js');
