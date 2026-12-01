# Rilasci

Numerazione decisa alla fermata dell'1/12/2026 (D306): **X.Y.Z**, con Y per le funzioni nuove e Z per le correzioni. Fino al primo accreditamento al Gateway del Fascicolo le versioni sono 0.Y.Z; il primo accreditamento è la 1.0.0.

La versione sta in un posto solo, `PROGRAM_VERSION` in `packages/domain/src/release.ts`. La legge il servizio per il token del Gateway (`subject_application_version`) e la legge `accreditamento:prova` per i risultati della fase 1. Una prova vuole che sia l'ultima riga di questo registro.

Per ogni rilascio si scrivono:

- **le aree toccate**: servono anche per la Lombardia, dove ogni rilascio va comunicato con l'Allegato 3 (`docs/lombardia.md`, domanda per ARIA);
- **l'impronta dei moduli del CDA2 e del Gateway** (`packages/integrations/accreditamento/impronta-moduli.json`, D305). Se è uguale a quella del rilascio accreditato, il rilascio si dichiara equivalente, senza rifare la fase 1; se è diversa, la fase 1 va rifatta.

| Versione | Data      | Aree toccate                                                                                                                    | Impronta dei moduli del Gateway | Accreditamento                      |
| -------- | --------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------- |
| 0.1.0    | 1/12/2026 | Prima numerazione: il programma come è oggi, con le sezioni del Profilo che hanno i dati in cartella (D307). Non in produzione. | `f1522d5ba0de…`                 | Nessuno: la fase 1 vera non è fatta |
