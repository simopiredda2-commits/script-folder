# Inventario dei componenti

Bozza (D324) per il requisito NF4.14, «Inventario aggiornato dei componenti software, open source compresi» (`docs/lombardia.md`, che lo collega anche a NF4.18, facoltativo). Dove serve una scelta di SCRIPT c'è «da completare».

## Il file

`docs/procedure/inventario-componenti.cdx.json`, nel formato standard CycloneDX 1.7, fatto con la libreria ufficiale di CycloneDX (`packages/brand/scripts/component-inventory.ts`).

- **Che cosa elenca**: i pacchetti delle dipendenze di produzione di tutto il workspace, come li installa pnpm (gli stessi di `pnpm licenses list --prod`, compresi quelli richiesti come «peer»), una voce per nome e versione. Oggi 89 componenti.
- **Di ogni componente**: identificativo purl, impronta SHA-512 del pacchetto presa dal lockfile, licenza e sito.
- **Il grafo**: le dipendenze fra i componenti, dal lockfile; l'applicazione, con la versione del rilascio (`PROGRAM_VERSION`), dipende dalle 18 dipendenze di produzione dirette dei progetti.
- **Riproducibile**: niente numero di serie e niente data, liste in ordine. Due generazioni dallo stesso lockfile danno lo stesso file.

## Come resta aggiornato

- Dopo ogni cambio delle dipendenze si rigenera: `pnpm --filter @mmg/brand inventario:componenti`.
- Una prova (`packages/brand/test/inventario-componenti.test.ts`) lo rigenera e lo confronta con quello nel repository: un cambio delle dipendenze senza l'inventario aggiornato la fa diventare rossa. Controlla anche il file sullo schema CycloneDX 1.7, identico a quello pubblicato da CycloneDX (verificato il 02/12/2026, con le impronte degli schemi fissate nella prova); che le dipendenze dirette siano quelle dei `package.json` alla versione installata; che ogni componente abbia purl, impronta e licenza e che il grafo li raggiunga tutti.
- Le licenze ammesse le controlla un'altra prova ([Vulnerabilità e aggiornamenti](vulnerabilita.md)).
- Se si consegna con ogni rilascio, insieme alle aree toccate (`docs/rilasci.md`), a chi, in che modo e se firmato: da completare.

## Che cosa non c'è nell'inventario

| Che cosa                                                                        | Dove si tiene                                                                                                          |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Strumenti di sviluppo (lint, prove, compilazione, generazione delle migrazioni) | Nel lockfile; non arrivano al servizio. Gli avvisi li controlla lo stesso il controllo «Vulnerabilità».                |
| Piattaforma: Node.js, PostgreSQL, sistema operativo, servizi di chi ospita      | Da completare con chi ospita il servizio: elenco con le versioni in produzione, aggiornato a ogni cambio.              |
| Python per `sync/`                                                              | Solo la libreria standard, senza pacchetti esterni; la versione sul server è da completare.                            |
| File ufficiali e dati: schemi, moduli PDF, banche dati, trascrizioni            | Non sono componenti software: registro in `docs/provenienze.md` e `docs/banche-dati.md`, con fonte, data e impronta.   |
| Caratteri del programma e marchio di SCRIPT                                     | I caratteri sono pacchetti npm e sono nell'inventario; i file del marchio di SCRIPT hanno le impronte in `SHA256SUMS`. |

## Registro

Le versioni dell'inventario sono nella storia del repository, una per ogni cambio delle dipendenze. Qui si scrivono solo le consegne a terzi: data, a chi, versione del rilascio. Nessuna consegna registrata.
