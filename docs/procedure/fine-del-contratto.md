# Fine del contratto: esportazione e cancellazione dei dati dello studio

Bozza (D408) per l'articolo 13 delle condizioni del servizio e per la clausola 10, lettera d), dell'accordo sul trattamento dei dati (`docs/contratti/`). Dove serve una scelta di SCRIPT c'è «da completare».

## I tempi

Il contratto finisce per qualunque causa (recesso, risoluzione, scadenza) in un giorno, la «fine del contratto». Da lì:

1. **Per 30 giorni** (il giorno della fine non si conta) gli utenti dello studio entrano ancora per consultare ed esportare i dati (art. 13.1). L'esportazione completa la fa il medico titolare dal programma (`docs/esportazione.md`); se lo studio la chiede a SCRIPT, SCRIPT la consegna con un mezzo sicuro (da completare: quale).
2. **Dal 31° al 60° giorno** SCRIPT cancella i dati dello studio dal servizio, con il comando qui sotto (art. 13.2). Il comando si rifiuta prima del 31° giorno; dopo il 60° cancella lo stesso e avvisa del ritardo, che si dice allo studio nella conferma scritta.
3. **Entro 33 giorni dalla cancellazione** i dati spariscono anche dalle copie di salvataggio: non si toccano, perché sono bloccate per 30 giorni apposta, e la pulizia di ogni notte le toglie alla loro scadenza ([Salvataggio e ripristino](salvataggio-ripristino.md)). L'attestazione stampa il giorno da cui nessuna copia ha più i dati.
4. **La conferma scritta** allo studio, via PEC, con l'attestazione, passato quel giorno.

## La cancellazione

Si fa in una finestra di manutenzione annunciata come le altre ([Rilasci e aggiornamenti del programma](aggiornamenti.md)): il servizio si ferma per tutti gli studi. Sul server, dalla cartella del rilascio in uso (`/opt/mmg/attuale`) e con l'ambiente del servizio e, sopra, quello delle migrazioni (`/srv/mmg/segreti/migrazioni.env`), come per `pnpm studio:crea` ([Messa in produzione](messa-in-produzione.md)): la cancellazione spegne i trigger e riscrive le tabelle, e questo lo può fare solo il proprietario delle tabelle (D442).

1. `pnpm studio:cancella -- --elenco`: gli studi, con l'identificativo, gli utenti e i pazienti. Si controlla che sia lo studio giusto.
2. `pnpm studio:cancella -- --studio ID --mostra`: che cosa si cancella, tabella per tabella; le righe del registro degli accessi che restano svuotate; la storia delle modifiche che si toglie; gli utenti che restano come tracce nei registri di altri studi; lo spazio libero che serve per riscrivere le tabelle (`df -h` sul disco dei dati). Non cambia niente.
3. Un salvataggio completo appena prima (`systemctl start mmg-salvataggio.service`, poi `systemctl status` finché non è finito): se qualcosa andasse storto, si ripristina.
4. `systemctl stop mmg-servizio`: il comando si rifiuta se al database sono collegati altri programmi.
5. `pnpm studio:cancella -- --studio ID --conferma --righe N --contratto-finito-il AAAA-MM-GG`, con il numero stampato da `--mostra`. Se nel frattempo i dati sono cambiati, non cancella niente: si rifà il punto 2. Alla fine stampa l'attestazione: la si salva com'è, nell'archivio di SCRIPT (da completare: dove), senza modificarla.
6. Se l'attestazione dice «DA RISCRIVERE ANCORA»: la cancellazione è fatta, ma la riscrittura delle tabelle si è fermata (di solito per lo spazio). Si libera spazio e si riscrivono le tabelle elencate, una per una, con `psql "$DATABASE_URL" -c 'VACUUM (FULL, ANALYZE) nome_tabella'`.
7. `systemctl start mmg-servizio` e il controllo di sempre (`pnpm --filter @mmg/api ripristino:verifica` in sola lettura, poi la pagina d'ingresso).

## Che cosa resta, e perché

- **Nei registri degli altri studi**: una consultazione nell'AFT, un'attività registrata su un loro paziente, una riga del loro registro degli accessi sono di quegli studi. Il medico che vi è nominato resta come traccia, con il solo nome mostrato e i ruoli, senza credenziali, posta, codice fiscale e secondo fattore, e non entra più; lo studio resta con il solo nome se altri registri lo nominano. Quando nessuno li nomina più, un secondo `--mostra` li trova e si cancellano.
- **Nel registro degli accessi**: le righe dello studio restano svuotate, con numero, ora e impronte, perché la catena resti verificabile; l'evento della cancellazione dichiara quante sono e la loro impronta.
- **Nel registro degli amministratori del server**: i comandi lanciati, con l'identificativo dello studio, senza dati dei pazienti.

## La conferma scritta

Passato il giorno stampato nell'attestazione, si controlla che nei salvataggi non resti niente di prima della cancellazione: `rclone lsl` sul contenitore dei salvataggi completi e su quello del giornale, guardando la data più vecchia. Se la pulizia si è fermata (si ferma quando l'ultimo salvataggio completo ha più di 26 ore, e il controllo dà l'allarme), prima si sistemano i salvataggi. Poi la PEC allo studio, firmata da chi rappresenta SCRIPT (da completare: il testo della lettera), con l'attestazione e la data da cui nessuna copia ha più i dati.

## Che cosa controlla il programma

- `apps/api/test/cancellazione-studio.test.ts`: due studi nella stessa AFT; si cancella prima lo studio del collega, che resta come traccia nei registri dell'altro, poi lo studio che ha creato l'AFT, che non lascia niente, poi ciò che restava del primo. Controlla che dello studio non resti niente fuori dalle tracce, che l'altro studio veda ancora i suoi registri, che la catena regga e riveli le righe svuotate ritoccate, che il controllo del database ripristinato non trovi problemi e che le tabelle toccate siano riscritte; anche che ogni tabella abbia una regola per la cancellazione e che i giorni dei salvataggi siano quelli della pulizia.
- Il comando si ferma su ogni tabella che nessuna regola copre (`apps/api/src/admin/studio-erasure.ts`).
