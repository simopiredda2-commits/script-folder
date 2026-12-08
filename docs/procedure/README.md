# Procedure di SCRIPT

Bozze delle procedure scritte che servono a chi gestisce il servizio (D324). Le chiede il confronto con la qualificazione della Lombardia (`docs/lombardia.md`, requisiti NF4.4 e NF4.10–NF4.14), ma valgono per ogni studio: i requisiti chiedono backup cifrati con prova di ripristino, cifratura, registro degli accessi e un fornitore che sia responsabile del trattamento (`docs/requisiti.md`, «Requisiti non funzionali» e «Vincoli legali e di licenza»).

Ogni procedura dice che cosa fa già il programma, con il file o la prova che lo controlla, e che cosa deve decidere o fare SCRIPT. Dove serve una scelta di SCRIPT (chi ospita il servizio, persone, recapiti, tempi) c'è «da completare»: nessun valore è stato messo al posto suo. Le norme citate sono state lette sulla fonte (`docs/provenienze.md`); non sono una consulenza legale, e i requisiti chiedono la revisione di professionisti prima dell'uso con pazienti reali.

| Procedura                                                 | Requisito                               | Che cosa c'è nel programma                                                                                                                     |
| --------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [Emergenze](emergenze.md)                                 | NF4.4                                   | Ricetta rossa, code di invio, esiti segnati dal medico, file per l'INAIL, invii da seguire in Oggi                                             |
| [Vulnerabilità e aggiornamenti](vulnerabilita.md)         | NF4.10                                  | Controllo degli avvisi a ogni invio e ogni lunedì, override registrati, licenze controllate                                                    |
| [Salvataggio e ripristino](salvataggio-ripristino.md)     | NF4.11                                  | Prova di ripristino e prova dei salvataggi con il giornale a ogni invio; controllo del database ripristinato                                   |
| [Malware e ransomware](malware-ransomware.md)             | NF4.12                                  | Registro e storico non modificabili, protezioni controllate dopo il ripristino, file caricati controllati                                      |
| [Incidenti di sicurezza](incidenti.md)                    | NF4.13                                  | Registro degli accessi con catena di impronte, avvisi dei blocchi, registro tecnico senza dati dei pazienti                                    |
| [Rilasci e aggiornamenti del programma](aggiornamenti.md) | NF4.10                                  | Avviso di versione nuova nelle pagine aperte, «Novità», avvisi di SCRIPT con le fasce e il preavviso controllati                               |
| [Messa in produzione](messa-in-produzione.md)             | NF4.6, NF4.11, NF4.12                   | Configurazione del server in `deploy/` controllata dalle prove: salvataggi con il giornale, controllo e allarmi, registro degli amministratori |
| [Fine del contratto](fine-del-contratto.md)               | Accordo sul trattamento, clausola 10 d) | Cancellazione dei dati di uno studio dal server, con le tracce nei registri degli altri studi, la catena verificabile e l'attestazione         |
| [Inventario dei componenti](inventario-componenti.md)     | NF4.14                                  | Inventario CycloneDX 1.7 generato dal lockfile e controllato da una prova                                                                      |

## Come si usano

- Sono bozze: diventano procedure quando SCRIPT completa le parti mancanti, le approva e le data. Ogni procedura approvata porta in testa versione, data e chi l'ha approvata (da completare).
- Si rileggono a ogni rilascio che tocca l'area (`docs/rilasci.md`) e a scadenza fissa (da completare: ogni quanto e chi).
- I registri (avvisi trattati, prove di ripristino, incidenti) stanno in fondo alla procedura che li chiede, finché SCRIPT non sceglie un altro posto: senza dati dei pazienti.
