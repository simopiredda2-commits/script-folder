# Livelli di servizio

Bozza dell'8/12/2026 (D395, D405). Fanno parte delle [condizioni del servizio](condizioni-del-servizio.md), di cui usano le definizioni. Fra parentesi quadre i dati che si completano alla firma (`README.md`).

## 1. Disponibilità

1.1. Il Servizio è disponibile almeno il **99,5% del tempo di ogni mese** solare.

1.2. Il Servizio è indisponibile quando non risponde alle richieste degli Utenti o non permette di aprire una cartella. Lo misura il controllo da fuori, che prova il Servizio ogni minuto da una rete diversa da quella del Servizio; i minuti in cui la prova fallisce sono minuti di indisponibilità.

1.3. Non contano come indisponibilità:

- le manutenzioni programmate dell'articolo 2, nei limiti di quell'articolo;
- i disservizi dei servizi pubblici con cui il Servizio si collega (ricetta elettronica, anagrafe degli assistiti, INPS, INAIL, Fascicolo sanitario elettronico);
- i guasti della connessione, delle postazioni o della rete dello Studio;
- i casi di forza maggiore (articolo 16 delle condizioni del servizio).

1.4. Ogni mese SCRIPT calcola la disponibilità e la comunica allo Studio che la chiede; dopo ogni indisponibilità oltre un'ora, SCRIPT manda allo Studio, entro 5 giorni lavorativi, una relazione con la causa e i rimedi.

## 2. Manutenzioni

2.1. Le manutenzioni programmate che fermano il Servizio si fanno **fra le 22 e le 6**, oppure la domenica e nei festivi nazionali, e non durano più di 4 ore.

2.2. SCRIPT le annuncia almeno **5 giorni lavorativi prima**, con un avviso nel Servizio e per posta elettronica al referente dello Studio. Le manutenzioni annunciate dal fornitore dell'infrastruttura con un preavviso più breve (Aruba ne dà almeno 48 ore) si comunicano allo Studio appena SCRIPT le riceve, e non contano come indisponibilità solo se cadono nelle fasce del punto 2.1.

2.3. Gli interventi urgenti per la sicurezza si fanno quando servono; SCRIPT ne dà notizia appena possibile e, se cadono nell'orario degli studi, contano come indisponibilità.

## 3. Salvataggi e ripristino

3.1. **Perdita massima di dati: un'ora di lavoro.** Il Servizio salva tutti i dati ogni giorno e registra le modifiche almeno ogni ora, fuori dal server, in un'altra regione italiana, con i salvataggi cifrati.

3.2. **Ripristino entro 4 ore** da quando SCRIPT decide di ripristinare dopo un guasto o un incidente.

3.3. I salvataggi si conservano per 30 giorni. Ogni mese SCRIPT prova a ripristinare un salvataggio vero su un server separato e ne scrive l'esito, che dà allo Studio su richiesta.

## 4. Assistenza

4.1. Canali: posta elettronica [indirizzo dell'assistenza] e telefono [numero], negli orari del punto 4.2; PEC [indirizzo] per le comunicazioni formali.

4.2. Gravità e tempi, con la presa in carico misurata dalla segnalazione dello Studio:

| Gravità | Che cosa                                                                                             | Orari dell'assistenza                  | Presa in carico           | Soluzione o rimedio provvisorio                               |
| ------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------- | ------------------------------------------------------------- |
| 1       | Il Servizio non risponde, o per tutti gli Utenti non si possono aprire le cartelle o fare le ricette | orario degli studi                     | entro 1 ora               | entro 4 ore                                                   |
| 2       | Una funzione importante non va, ma c'è un modo per lavorare                                          | dal lunedì al venerdì, dalle 9 alle 18 | entro 4 ore               | entro 2 giorni lavorativi                                     |
| 3       | Altri errori del programma                                                                           | dal lunedì al venerdì, dalle 9 alle 18 | entro 1 giorno lavorativo | nel rilascio successivo, o con la data comunicata allo Studio |
| 4       | Domande e richieste                                                                                  | dal lunedì al venerdì, dalle 9 alle 18 | entro 2 giorni lavorativi | —                                                             |

4.3. La gravità la propone lo Studio e la conferma SCRIPT; se SCRIPT la abbassa, dice perché.

## 5. Violazioni dei dati personali

5.1. SCRIPT dà notizia allo Studio di una violazione dei dati personali **entro 24 ore** da quando ne viene a conoscenza, con le informazioni della clausola 9.2 dell'accordo sul trattamento, perché il titolare possa notificarla al Garante entro 72 ore (art. 33 del regolamento (UE) 2016/679).

## 6. Crediti

6.1. Se in un mese la disponibilità scende sotto il 99,5%, lo Studio ha diritto a un credito sul canone di quel mese: il 10% sotto il 99,5%, il 25% sotto il 99%, il 50% sotto il 95%. Il credito è del 10% anche quando un ripristino supera le 4 ore. I crediti di un mese non superano il 50% del suo canone.

6.2. SCRIPT calcola i crediti dalle sue misure e li applica da sola nella fattura successiva, senza che lo Studio debba chiederli.

6.3. Se la disponibilità scende sotto il 99% per due mesi di fila, o per tre mesi in sei, lo Studio può recedere subito, senza preavviso e senza costi; restano l'esportazione e i 30 giorni dell'articolo 13 delle condizioni del servizio.

## 7. Obiettivi senza crediti

7.1. Cartella aperta in meno di un secondo e risultati della ricerca mentre si scrive (requisiti), misurati sul server, senza la rete dello Studio.
