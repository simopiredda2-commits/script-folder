# Contratti di SCRIPT con gli studi

Bozze dell'8/12/2026 (D395, D404, D405) e del 10/12/2026 (D450). SCRIPT le firma dopo la partita IVA. Le domande per l'avvocato le abbiamo chiuse noi il 10/12/2026, con la scelta più prudente (`docs/avvocato.md`, punto 8): non è il parere di un avvocato. Le bozze non sono consulenza legale.

## Che cosa c'è

| Documento                                                       | Che cosa regola                                                                                                                                                           | Chi firma                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| [Condizioni del servizio](condizioni-del-servizio.md)           | Il servizio: che cosa fa e che cosa no, obblighi delle parti, dati dello studio, prezzo, durata, recesso, fine del contratto, responsabilità                              | SCRIPT e lo studio, con il modulo d'ordine (allegato A)                          |
| [Accordo sul trattamento dei dati](accordo-trattamento-dati.md) | SCRIPT responsabile del trattamento (art. 28 GDPR), sulle clausole contrattuali tipo della Commissione europea, con le misure di sicurezza (art. 32) e i sub-responsabili | Ogni medico titolare dello studio e SCRIPT; chi entra dopo aderisce (clausola 5) |
| [Livelli di servizio](livelli-di-servizio.md)                   | Disponibilità, manutenzioni, salvataggi e ripristino, assistenza, avvisi, crediti                                                                                         | Fa parte delle condizioni del servizio                                           |
| [Accordo di contitolarità](accordo-contitolarita.md)            | I trattamenti che i medici fanno insieme (condivisione nell'AFT, parti comuni dello studio): informativa, consenso, diritti dei pazienti, violazioni (art. 26 GDPR)       | I medici fra loro; SCRIPT non firma                                              |

Per i dati personali prevale l'accordo sul trattamento (clausola 4 delle clausole tipo); per il resto le condizioni del servizio; i livelli di servizio ne sono parte.

## Le scelte

- **Clausole tipo della Commissione** (decisione di esecuzione (UE) 2021/915) per l'accordo sul trattamento: il testo è quello ufficiale, copiato dalla fonte e controllato parola per parola; le scelte di questo servizio stanno negli allegati (D404).
- **Ogni medico è titolare dei dati dei suoi assistiti** (requisiti, «Privacy (GDPR)»; D317): in medicina di gruppo firma ogni medico; chi entra nello studio dopo aderisce con la clausola 5. Per i dati che trattano insieme (condivisione nell'AFT, parti comuni dello studio) i medici firmano anche l'accordo di contitolarità (D450).
- **Aruba solo con la clausola del terzo beneficiario** (clausola 7.7, lettera e): chiesta per iscritto prima del primo studio vero; senza, i dati veri vanno a un altro fornitore in Italia. SCRIPT si assicura per la responsabilità civile e i rischi informatici (D450).
- **I dati sono del medico** (regola 4): esportazione completa in formato aperto in ogni momento, anche durante il recesso e nei 30 giorni dopo la fine del contratto; nessun blocco dei dati per un pagamento mancato (D404).
- **Niente foro speciale, niente rinnovo tacito, recesso dello studio senza penali**: meno clausole da approvare per iscritto (artt. 1341 e 1342 del codice civile) e un contratto equo per chi lo firma (D404).
- **Valori dei livelli di servizio**: disponibilità mensile del 99,5%, perdita massima di un'ora di lavoro, ripristino entro 4 ore, notizia di una violazione dei dati entro 24 ore (D405). Non superano quello che garantisce l'infrastruttura (Aruba: 99,95% annuo per il Virtual Data Center).

## Che cosa si completa alla firma

Sono dati che oggi non esistono; nei testi sono fra parentesi quadre.

- I dati di SCRIPT: ragione sociale, sede, partita IVA, PEC, indirizzo e telefono dell'assistenza, referente per la protezione dei dati.
- Il prezzo: il listino di SCRIPT, nel modulo d'ordine.
- Il contratto con Aruba: regione del Virtual Data Center e dell'Object Storage scelte all'attivazione; l'elenco dei sub-fornitori di Aruba, che Aruba dà su richiesta (art. 21.4 delle sue condizioni).
- L'allegato III dell'accordo confrontato con la produzione vera: le misure segnate «esercizio» si preparano con la messa in produzione (D393) e si controllano una per una prima di firmare.
- L'elenco interno degli amministratori di sistema di SCRIPT, con le funzioni di ognuno (provvedimento del Garante del 27/11/2008, lettere b–d).

## Fonti

Lette l'8/12/2026; impronte in `docs/provenienze.md`, «Contratti di SCRIPT».

- Clausole contrattuali tipo fra titolari e responsabili del trattamento: decisione di esecuzione (UE) 2021/915 della Commissione, del 4/6/2021 (GU L 199 del 7/6/2021), testo italiano su EUR-Lex (CELEX 32021D0915).
- Regolamento (UE) 2016/679, artt. 28, 32, 33 e 34; il 10/12/2026 anche gli artt. 5, 9, 12, 13, 26, 30 e 82 (D450).
- Garante per la protezione dei dati personali, «Misure e accorgimenti prescritti ai titolari dei trattamenti effettuati con strumenti elettronici relativamente alle attribuzioni delle funzioni di amministratore di sistema», 27/11/2008 (GU n. 300 del 24/12/2008), come modificato il 25/6/2009.
- Codice civile, artt. 1229, 1341 e 1342, testo vigente su Normattiva (servizio dei dati aperti).
- Aruba S.p.A.: condizioni di fornitura dei servizi Aruba Cloud e Data Center, versione 1.4 del 14/10/2026 (testo italiano, che fa fede, mandato da Simone l'8/12/2026; negli articoli usati dice lo stesso del testo inglese); livelli di servizio (SLA), versione 1.4 del 2/11/2026.
