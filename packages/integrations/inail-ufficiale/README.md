# File ufficiali dell'INAIL

Copie dei file con cui l'INAIL controlla i certificati medici di infortunio: lo schema del file per l'«Invio tramite file» (D318) e, per l'invio dal programma con il servizio dei gestionali (D319), il descrittore del servizio e la codifica dei suoi errori. Servono alle prove: il file XML e il messaggio del servizio si controllano con i file ufficiali, non con copie scritte a mano; la decodifica degli errori del programma si confronta con il file dell'INAIL. Il programma non chiama i servizi dell'INAIL (regola 7).

## Provenienza

Pagina dell'INAIL «Certificato medico di infortunio - Supporto al servizio online» (Atti e documenti → Moduli e modelli → Assicurazione → Prestazioni → Certificati medici), ultimo aggiornamento della pagina 27/05/2026, letta il 02/12/2026.

| Qui                                    | Sulla pagina dell'INAIL                                                                                    | Che cos'è                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `CertificatiInfortunioOffLineV2_1.xml` | «XML schema versione 2.1», in vigore dal 13 maggio 2026, `CertificatiInfortunioOffLineV2_1.xml` (13,98 kB) | Lo schema XSD dei certificati di infortunio inviati tramite file |

Il file si chiama `.xml` sulla pagina dell'INAIL, ma è uno schema XSD: lo teniamo con il suo nome e i suoi byte, compresi i fine riga CRLF. Lo stesso schema è anche nello ZIP «Schema, specifiche e tabelle» del 22/05/2026 (`CertificatiInfortunioOffLineV2.1.xsd`), con un refuso nella prima riga (`<?xml version="2.1"`): le specifiche della pagina (foglio aggiornato al 07/05/2026) dicono che è stato corretto, e il file della pagina è quello corretto. A parte la prima riga, i due file sono uguali (controllato il 02/12/2026).

### Servizio dei gestionali (D319)

Catalogo delle API dell'INAIL (ONE Catalog), ambiente di collaudo, servizio «CMI-CertificatoMedicoInfortunioGest», letto il 02/12/2026. Nel catalogo di produzione, letto lo stesso giorno, il servizio dei gestionali non c'è: c'è solo quello per le strutture («CMI-CertificatoMedicoInfortunio»).

| Qui                                                   | Nel catalogo                                                                                   | Che cos'è                                                                                                                                                           |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CMI-CertificatoMedicoInfortunioGest-descrittore-1.0` | «Specifiche», `CMI-CertificatoMedicoInfortunioGest-descrittore-1.0` (versione 1.0, 6.999 byte) | Il descrittore OpenAPI 3.0.1 del servizio: indirizzo, intestazioni, nomi e tipi dei campi della richiesta e della risposta                                          |
| `20260513-CMI-CodificaErrori_v1.5.xlsx`               | «Risorse», `20260513-CMI-CodificaErrori_v1.5.xlsx` (58.369 byte)                               | La codifica degli errori e degli avvisi del servizio, versione 1.5, in produzione dal 13/05/2026; identica nel catalogo di produzione del servizio per le strutture |

Il descrittore si chiama così, senza estensione, nel catalogo: lo teniamo con il suo nome e i suoi byte, compresi i caratteri rovinati del testo introduttivo («Integrit??»).

`SHA256SUMS` contiene le impronte; una prova controlla che i file siano identici alle copie lette.
