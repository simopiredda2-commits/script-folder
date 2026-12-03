# Banche dati d'esempio del pacchetto del Piemonte

I dati d'esempio delle fonti della Regione Piemonte (D303), accanto a quelli nazionali di `fixtures/banche-dati/`:

- `fonti-prova.json`: le fonti di `sync/regions/piemonte/fonti.json` puntate al sito d'esempio (`sito/regions/piemonte/`);
- `trascrizioni/`: trascrizioni d'esempio dei PDF di prova, con le loro impronte;
- `genera.py`: li scrive, lanciato da `fixtures/banche-dati/genera.py`.

Che cosa è vero:

- **DPC**: la riga di DULAGLUTIDE della trascrizione è quella dell'elenco della Regione Piemonte aggiornato al 9/7/2026; il PDF del sito d'esempio è un estratto di prova.
- **AIR**: le righe vere della trascrizione del pacchetto (`packages/regions/piemonte/data/trascrizioni/ppip`).

Inventato: catalogo delle prestazioni, esenzioni e prestazioni associate, persone che trascrivono. Nessun dato di pazienti.

Le esenzioni e le prestazioni associate non hanno un PDF né una fonte, come nel programma: dal 3/12/2026 `sync/` non scarica più l'elenco regionale del 2022, superato, e le prestazioni di ogni esenzione verranno dall'allegato 8 del DPCM sui LEA (D328).
