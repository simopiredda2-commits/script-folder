# File ufficiali dell'INAIL

Copie dei file con cui l'INAIL controlla i certificati medici di infortunio inviati tramite file (D318). Servono alle prove: il file XML che il programma prepara per il medico si controlla con lo schema ufficiale, non con una copia scritta a mano. Il programma non chiama i servizi dell'INAIL (regola 7).

## Provenienza

Pagina dell'INAIL «Certificato medico di infortunio - Supporto al servizio online» (Atti e documenti → Moduli e modelli → Assicurazione → Prestazioni → Certificati medici), ultimo aggiornamento della pagina 27/05/2026, letta il 02/12/2026.

| Qui                                    | Sulla pagina dell'INAIL                                                                                    | Che cos'è                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `CertificatiInfortunioOffLineV2_1.xml` | «XML schema versione 2.1», in vigore dal 13 maggio 2026, `CertificatiInfortunioOffLineV2_1.xml` (13,98 kB) | Lo schema XSD dei certificati di infortunio inviati tramite file |

Il file si chiama `.xml` sulla pagina dell'INAIL, ma è uno schema XSD: lo teniamo con il suo nome e i suoi byte, compresi i fine riga CRLF. Lo stesso schema è anche nello ZIP «Schema, specifiche e tabelle» del 22/05/2026 (`CertificatiInfortunioOffLineV2.1.xsd`), con un refuso nella prima riga (`<?xml version="2.1"`): le specifiche della pagina (foglio aggiornato al 07/05/2026) dicono che è stato corretto, e il file della pagina è quello corretto. A parte la prima riga, i due file sono uguali (controllato il 02/12/2026).

`SHA256SUMS` contiene l'impronta; una prova controlla che il file sia identico alla copia letta.
