# Vulnerabilità e aggiornamenti

Bozza (D324) per il requisito NF4.10, «Procedura per vulnerabilità e aggiornamenti di sicurezza» (`docs/lombardia.md`). Copre le dipendenze del programma, il programma stesso e la piattaforma su cui gira; per i computer dello studio dice che cosa tocca a SCRIPT. Dove serve una scelta di SCRIPT c'è «da completare».

## Che cosa fa già il programma

- **Controllo «Vulnerabilità» su GitHub** (`.github/workflows/vulnerabilita.yml`): `pnpm audit` legge gli avvisi del registro npm per tutte le dipendenze, di produzione e di sviluppo. Gira a ogni invio al repository, a ogni pull request verso `main`, ogni lunedì alle 05:17 UTC anche senza invii (un avviso nuovo arriva senza che il codice cambi) e a mano. Si ferma con qualsiasi avviso, anche di gravità bassa: è il livello per difetto di `pnpm audit`. Una caduta si lavora come le altre prove su GitHub (D304).
- **Override** delle dipendenze indirette in `package.json` («pnpm» › «overrides»), uno per avviso, scritti nel registro in fondo.
- **Licenze**: una prova accetta per le dipendenze di produzione solo licenze permissive (MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD, Zlib, OFL-1.1; `packages/brand/test/provenienza.test.ts`).
- **Inventario dei componenti**: dice in un minuto se un pacchetto colpito è fra quelli di produzione, a quale versione e chi lo usa ([Inventario dei componenti](inventario-componenti.md)).
- **Programma per lo scanner** (`scanner/`, D419): il controllo «Programma per lo scanner» su GitHub (`.github/workflows/scanner.yml`), a ogni invio che lo tocca e ogni lunedì alle 05:41 UTC, legge gli avvisi dei pacchetti NuGet (`dotnet list package --vulnerable --include-transitive`) e confronta l'SDK fissato in `scanner/global.json` con le uscite di .NET pubblicate da Microsoft (`scripts/scanner-dotnet.py`): diventa rosso se ne esce una di sicurezza più nuova. Si aggiorna `global.json`, che porta il runtime nuovo nel programma, poi le voci «piattaforma» del registro delle licenze (`scanner/licenze.json`, con le impronte) e l'inventario (`docs/procedure/inventario-componenti-scanner.cdx.json`), e si distribuisce il programma nuovo.
- **Il worker di NAPS2** (`NAPS2.Worker.exe`, solo per gli scanner TWAIN su Windows) porta dentro il suo runtime .NET, oggi 10.0.15: si aggiorna solo con una versione nuova di NAPS2 SDK. Un avviso sul runtime di .NET si guarda anche per il worker: se lo tocca, si aggiorna NAPS2 SDK appena esce la versione corretta, e intanto si decide nel registro se tenere TWAIN.
- **Versioni fisse**: le prove su GitHub installano dal lockfile senza cambiarlo (`pnpm install --frozen-lockfile`), con Node 22 e PostgreSQL 16.

## Quando arriva un avviso

1. **Da dove arriva**: il controllo «Vulnerabilità» rosso; un avviso di chi ospita il servizio o dei progetti della piattaforma; una segnalazione da fuori (il canale per le segnalazioni è da completare).
2. **Si legge l'avviso**: pacchetto, versioni colpite, versione corretta, gravità, condizioni in cui si sfrutta.
3. **Si guarda se tocca il programma**, con l'inventario. Un pacchetto solo fra gli strumenti di sviluppo (lint, prove, generazione delle migrazioni) non arriva al servizio, ma si corregge lo stesso: gira sui computer di chi sviluppa e nelle prove su GitHub.
4. **Si corregge**: aggiornando la dipendenza diretta, o con un override per quella indiretta, alla versione corretta più vicina. Poi prove intere e lint, l'inventario rigenerato (`pnpm --filter @mmg/brand inventario:componenti`) e un rilascio di correzione, la Z di X.Y.Z (`docs/rilasci.md`).
5. **Moduli del Fascicolo**: l'impronta dei moduli del CDA2 e del Gateway copre i loro file, non le librerie che usano (`@xmldom/xmldom`, `pdf-lib`, `xmllint-wasm`, `xpath`, `zod`). Se l'aggiornamento tocca una di queste, si rifà la fase 1 in locale (`accreditamento:prova`) e si confrontano i risultati. Se basta per dichiarare il rilascio equivalente, o se l'impronta deve comprendere anche le versioni di quelle librerie: da decidere.
6. **Se non si può correggere subito** (manca la versione corretta, o rompe qualcosa): decisione scritta nel registro, con il motivo, che cosa si fa intanto e quando si riguarda. Se e come escludere l'avviso dal controllo, e per quanto tempo: da completare.
7. **Tempi**, secondo la gravità: entro quanto si corregge e si porta in produzione, da completare.
8. **Se l'avviso può aver già esposto dati**: [Incidenti di sicurezza](incidenti.md).

## Aggiornamenti senza avvisi

- **Dipendenze**: ogni quanto si aggiornano anche senza avvisi, e chi lo fa: da completare. Ogni aggiornamento passa dalle prove intere e rigenera l'inventario.
- **Piattaforma**: Node 22 e PostgreSQL 16 nelle prove; in produzione Ubuntu 24.04 LTS con gli aggiornamenti di sicurezza automatici (`unattended-upgrades`, senza riavvio automatico: il controllo del server avvisa quando serve), Node 22 da nodejs.org e PostgreSQL 16 di Ubuntu, aggiornati dagli amministratori di SCRIPT ([Messa in produzione](messa-in-produzione.md)). Le date di fine supporto si leggono sulle pagine dei progetti e si scrivono qui con la data della lettura: da completare.
- **Banche dati di `sync/`**: Python con la sola libreria standard; sul server il Python 3 di Ubuntu 24.04 LTS. Le banche dati hanno le loro procedure (`docs/banche-dati.md`).
- **Manutenzioni e rilasci**: fuori dall'orario degli studi, con le fasce e il preavviso dei livelli di servizio: [Rilasci e aggiornamenti del programma](aggiornamenti.md).
- **Computer dello studio**: il programma vuole solo un browser aggiornato. Chi ne cura gli aggiornamenti, e che cosa SCRIPT raccomanda agli studi: da completare.

## Registro degli avvisi

Senza dati dei pazienti. «Dove» dice se il pacchetto arriva al servizio (produzione) o resta negli strumenti di sviluppo.

| Data       | Avviso                                               | Pacchetto e dove                                       | Che cosa si è fatto                                                                                                                                                                                                                                                                                                  | Rilascio |
| ---------- | ---------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 02/12/2026 | GHSA-ghv9-86vm-4v8m                                  | cross-spawn sotto ESLint; sviluppo                     | Override `cross-spawn@>=7.0.0 <7.1.0` a `^7.1.0` (installata la 7.1.2). Secondo l'avviso letto con `pnpm audit`, riguarda solo Windows.                                                                                                                                                                              | 0.16.0   |
| 02/12/2026 | GHSA-67mh-4wv8-2f99                                  | esbuild sotto drizzle-kit; sviluppo                    | Override `@esbuild-kit/core-utils>esbuild` a `^0.25.0` (installata la 0.25.12): riguarda il server di sviluppo di esbuild. Le migrazioni generate non cambiano.                                                                                                                                                      | 0.16.0   |
| 05/12/2026 | GHSA-3924-r96c-gp9w                                  | minimatch sotto ESLint; sviluppo                       | Override `minimatch@>=11.0.6 <11.0.10` a `^11.0.10` (installata la 11.0.10). Gravità bassa; secondo il titolo dell'avviso letto con `pnpm audit`, riguarda la cache condivisa dei modelli di minimatch. Avviso uscito il giorno stesso: il controllo è caduto sulla pull request #97, che non toccava le dipendenze. | 0.25.0   |
| 08/12/2026 | .NET 10.0.16, uscita di sicurezza (23 vulnerabilità) | Runtime .NET del programma per lo scanner; distribuito | SDK 10.0.116 in `scanner/global.json`: il programma porta il runtime 10.0.16; registro delle licenze e inventario aggiornati (D419). Il worker di NAPS2 resta al runtime 10.0.15, finché NAPS2 SDK non esce con uno più nuovo.                                                                                       |

Dopo gli override, `pnpm audit` del 02/12/2026: nessun avviso, né per tutte le dipendenze né per quelle di produzione.
