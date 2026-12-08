import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * I salvataggi della produzione (D407), con i comandi di `deploy/salvataggi` così come sono: un
 * database di prova archivia il giornale delle modifiche, cifrato, su un Object Storage finto; un
 * salvataggio completo, altri dati dopo, poi il ripristino con la chiave privata e la pulizia.
 * Servono Postgres 16, age, rclone e zstd (nella CI li installa il passo delle prove; in cloud
 * l'hook di avvio).
 */
const SCRIPT = resolve(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'deploy',
  'prove',
  'prova-salvataggi.sh',
);

describe('salvataggi, controllo e registro degli amministratori (D407)', () => {
  it(
    'salvataggio, giornale, ripristino con la chiave privata e pulizia',
    { timeout: 300_000 },
    () => {
      const out = execFileSync('bash', [SCRIPT], { encoding: 'utf8', timeout: 280_000 });
      expect(out).toMatch(
        /^Salvataggio completo \d{4}-\d{2}-\d{2}T\d{6}Z\.tar\.zst\.age: \d+ byte\.$/m,
      );
      expect(out).toMatch(/^oggetti cifrati: [1-9]\d*$/m);
      expect(out).toContain('ripristino: 2000 righe, 1000 scritte dopo il salvataggio');
      expect(out).toContain('archiviazione nel database ripristinato: off');
      expect(out).toContain('pulizia: tolti 2 file di 40 giorni fa, restano 1 salvataggi completi');
      // Il controllo del server: un allarme per il servizio che nella prova non c'è, nessuno in più
      // con gli stessi problemi, uno nuovo per il contenitore senza salvataggi.
      expect(out).toContain(
        'controllo: allarmi 1, 1 con gli stessi problemi (solo il servizio), 2 senza salvataggi: 1',
      );
    },
  );

  it('registro degli amministratori: giorni esportati in catena, un giorno cambiato o tolto si trova', () => {
    const out = execFileSync('bash', [resolve(SCRIPT, '..', 'prova-registro.sh')], {
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(out.split('\n').filter(Boolean)).toEqual([
      'esportati: 3 giorni, catena sul server: 4 righe',
      'Registro verificato: 3 giorni, errori: 0.',
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}: il file non è quello registrato quel giorno\.$/),
      'Registro verificato: 3 giorni, errori: 1.',
      expect.stringMatching(/^Manca il registro dal \d{4}-\d{2}-\d{2} al giorno prima del /),
      expect.stringMatching(/: la catena non continua dal giorno prima\.$/),
      'Registro verificato: 2 giorni, errori: 2.',
    ]);
  });
});
