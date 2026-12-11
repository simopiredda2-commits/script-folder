import { execFileSync } from 'node:child_process';
import { accessSync, constants, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FILE_BODY_LIMIT } from '../src/clinical/followup';
import { UPLOAD_BODY_LIMIT } from '../src/import/limits';

/**
 * La configurazione del server in `deploy/` (D407) contro il codice: i comandi che le unità di
 * systemd e Postgres lanciano ci sono e si possono eseguire, gli script hanno la sintassi giusta, le
 * variabili del servizio sono quelle che il programma legge, nginx lascia passare gli allegati più
 * grandi che il servizio accetta e il giornale delle modifiche si archivia entro la perdita massima
 * di un'ora. Le prove sul server vero sono nella procedura di messa in produzione.
 */
const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const DEPLOY = join(ROOT, 'deploy');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

/** Il percorso sul server di un comando, come file del repository. */
function inRepository(serverPath: string): string {
  for (const [prefix, dir] of [
    ['/opt/mmg/attuale/', ''],
    ['/opt/mmg-controllo/deploy/', 'deploy/'],
  ] as const) {
    if (serverPath.startsWith(prefix)) return dir + serverPath.slice(prefix.length);
  }
  throw new Error(`Comando fuori dal programma: ${serverPath}`);
}

const units = files(DEPLOY).filter((f) => /\.(service|timer)$/.test(f));

describe('configurazione del server (D407)', () => {
  it('gli script hanno la sintassi giusta e si possono eseguire', () => {
    const scripts = files(DEPLOY).filter((f) => read(relative(ROOT, f)).startsWith('#!'));
    expect(scripts.length).toBeGreaterThan(10);
    for (const script of scripts) {
      accessSync(script, constants.X_OK);
      if (read(relative(ROOT, script)).startsWith('#!/usr/bin/env bash')) {
        execFileSync('bash', ['-n', script]);
      }
    }
  });

  it('le unità di systemd lanciano comandi che ci sono, con l’allarme e il servizio di ogni timer', () => {
    let commands = 0;
    for (const unit of units) {
      const text = readFileSync(unit, 'utf8');
      const dir = unit.slice(0, unit.lastIndexOf('/'));
      for (const [, path] of text.matchAll(/^Exec(?:Start|StartPost)=(\/opt\/\S+)/gm)) {
        if (path!.startsWith('/opt/mmg/node/')) continue;
        accessSync(join(ROOT, inRepository(path!)), constants.X_OK);
        commands++;
      }
      for (const [, failure] of text.matchAll(/^OnFailure=(\S+)@%n\.service$/gm)) {
        expect(readdirSync(dir)).toContain(`${failure}@.service`);
      }
      if (unit.endsWith('.timer')) {
        expect(readdirSync(dir)).toContain(unit.slice(dir.length + 1).replace(/timer$/, 'service'));
      }
    }
    expect(commands).toBeGreaterThanOrEqual(7);
  });

  it('il servizio parte dal rilascio in servizio con il file delle variabili sul disco cifrato', () => {
    const unit = read('deploy/systemd/mmg-servizio.service');
    expect(unit).toContain('WorkingDirectory=/opt/mmg/attuale/apps/api');
    expect(unit).toContain('ExecStart=/opt/mmg/node/bin/node --import tsx src/server.ts');
    expect(unit).toContain('EnvironmentFile=/srv/mmg/segreti/servizio.env');
    const pkg = JSON.parse(read('apps/api/package.json')) as { scripts: { start: string } };
    expect(pkg.scripts.start).toBe('tsx src/server.ts');
  });

  it('le variabili del servizio sono quelle documentate in .env.example', () => {
    const documented = read('.env.example');
    const env = Object.fromEntries(
      read('deploy/esempi/servizio.env')
        .split('\n')
        .filter((l) => /^[A-Z_]+=/.test(l))
        .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
    );
    for (const name of Object.keys(env))
      expect(documented, name).toMatch(new RegExp(`\\b${name}\\b`));
    expect(env).toMatchObject({
      APP_AMBIENTE: 'produzione',
      API_HOST: '127.0.0.1',
      APP_PROXY_FIDATI: '127.0.0.1',
      APP_INTERFACCIA: '/opt/mmg/attuale/apps/web/dist',
      COOKIE_SECURE: 'true',
    });
    const nginx = read('deploy/nginx/mmg.conf');
    expect(nginx).toContain(`proxy_pass http://127.0.0.1:${env.API_PORT};`);
  });

  it('le migrazioni le applica il proprietario delle tabelle, il servizio usa il suo ruolo (D442)', () => {
    const vars = (file: string) =>
      Object.fromEntries(
        read(file)
          .split('\n')
          .filter((l) => /^[A-Z_]+=/.test(l))
          .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
      );
    const service = vars('deploy/esempi/servizio.env');
    const migrations = vars('deploy/esempi/migrazioni.env');
    const documented = read('.env.example');
    for (const name of Object.keys(migrations))
      expect(documented, name).toMatch(new RegExp(`\\b${name}\\b`));
    const user = (url: string) => new URL(url).username;
    expect(user(migrations.DATABASE_URL!)).not.toBe(user(service.DATABASE_URL!));
    expect(migrations.APP_UTENTE_SERVIZIO).toBe(user(service.DATABASE_URL!));
    const release = read('deploy/rilascio');
    const at = (text: string) => release.indexOf(text);
    expect(at('. /srv/mmg/segreti/servizio.env')).toBeGreaterThan(-1);
    expect(at('. /srv/mmg/segreti/migrazioni.env')).toBeGreaterThan(
      at('. /srv/mmg/segreti/servizio.env'),
    );
    expect(at('. /srv/mmg/segreti/migrazioni.env')).toBeLessThan(at('pnpm db:migrate'));
    expect(read('deploy/systemd/mmg-servizio.service')).not.toContain('migrazioni.env');
  });

  it('nginx passa subito gli avvisi della chat, senza trattenerli (D479)', () => {
    const nginx = read('deploy/nginx/mmg.conf');
    const port = /^API_PORT=(\d+)$/m.exec(read('deploy/esempi/servizio.env'))![1];
    const block = /location = \/api\/chat\/eventi \{([^}]*)\}/.exec(nginx)?.[1] ?? '';
    expect(block).toContain(`proxy_pass http://127.0.0.1:${port};`);
    expect(block).toContain('proxy_buffering off;');
    // Il battito del servizio arriva prima che nginx chiuda una risposta ferma.
    const [, seconds] = /proxy_read_timeout (\d+)s;/.exec(nginx)!;
    expect(Number(seconds)).toBeGreaterThan(25);
  });

  it('nginx lascia passare gli allegati e i file da importare più grandi che il servizio accetta', () => {
    const [, mb] = /client_max_body_size (\d+)m;/.exec(read('deploy/nginx/mmg.conf'))!;
    expect(Number(mb) * 1024 * 1024).toBeGreaterThanOrEqual(
      Math.max(FILE_BODY_LIMIT, UPLOAD_BODY_LIMIT),
    );
  });

  it('Postgres archivia il giornale con il comando del programma, almeno ogni ora', () => {
    const conf = read('deploy/postgres/mmg.conf');
    const [, command] = /^archive_command = '(\S+) %p %f'$/m.exec(conf)!;
    accessSync(join(ROOT, inRepository(command!)), constants.X_OK);
    const [, minutes] = /^archive_timeout = (\d+)min$/m.exec(conf)!;
    expect(Number(minutes)).toBeLessThanOrEqual(60);
    expect(conf).toMatch(/^listen_addresses = 'localhost'$/m);
  });
});
