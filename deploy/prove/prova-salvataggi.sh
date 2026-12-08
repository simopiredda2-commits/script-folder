#!/usr/bin/env bash
# La prova dei salvataggi (D407), con i comandi di deploy/salvataggi così come sono:
#  1. un database di prova archivia il giornale delle modifiche su un Object Storage finto (una
#     cartella, con rclone), cifrato per una chiave pubblica fatta per la prova;
#  2. un salvataggio completo, poi altri dati scritti dopo il salvataggio;
#  3. il ripristino in un'altra cartella con la chiave privata: ci devono essere anche i dati
#     scritti dopo il salvataggio, presi dal giornale; nell'Object Storage niente in chiaro;
#  4. la pulizia toglie ciò che ha più di 30 giorni e tiene il resto.
# Servono Postgres 16 (PG_BIN), age, rclone e zstd. Con root, Postgres gira come utente postgres.
set -euo pipefail
PG_BIN=${PG_BIN:-/usr/lib/postgresql/16/bin}
comandi=$(cd "$(dirname "$(readlink -f "$0")")/../salvataggi" && pwd)
dir=$(mktemp -d /tmp/mmg-prova-salvataggi.XXXXXX)
chmod 755 "$dir"
if [ "$(id -u)" = 0 ]; then
  chown postgres "$dir"
  come() { runuser -u postgres -- env MMG_SALVATAGGI_CONF="$MMG_SALVATAGGI_CONF" "$@"; }
else
  come() { "$@"; }
fi
fine() {
  for d in origine ripristino; do
    if [ -f "$dir/$d/postmaster.pid" ]; then come "$PG_BIN/pg_ctl" -D "$dir/$d" -m immediate stop > /dev/null 2>&1 || true; fi
  done
  rm -rf "$dir"
}
trap fine EXIT

age-keygen -o "$dir/chiave.age" 2> /dev/null
age-keygen -y "$dir/chiave.age" > "$dir/chiave.pub"
printf '[prova]\ntype = local\n' > "$dir/rclone.conf"
cat > "$dir/salvataggi.conf" << EOF
MMG_REMOTO=prova:$dir/oggetti
MMG_CHIAVE_PUBBLICA=$dir/chiave.pub
RCLONE_CONFIG=$dir/rclone.conf
EOF
export MMG_SALVATAGGI_CONF="$dir/salvataggi.conf"
if [ "$(id -u)" = 0 ]; then chown postgres "$dir/chiave.age" "$dir"/*.conf; fi

porta=$((20000 + RANDOM % 30000))
come "$PG_BIN/initdb" -D "$dir/origine" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 > /dev/null
cat >> "$dir/origine/postgresql.conf" << EOF
listen_addresses = ''
unix_socket_directories = '$dir'
port = $porta
wal_level = replica
archive_mode = on
archive_command = 'MMG_SALVATAGGI_CONF=$dir/salvataggi.conf $comandi/archivia-giornale %p %f'
archive_timeout = 60
EOF
come "$PG_BIN/pg_ctl" -D "$dir/origine" -l "$dir/origine.log" -w start > /dev/null
sql() { come "$PG_BIN/psql" -X -q -A -t -h "$dir" -p "$porta" -U postgres -d postgres -c "$1"; }

sql "create table prova (n int, fase text); insert into prova select g, 'prima' from generate_series(1, 1000) g;"
come env PGHOST="$dir" PGPORT="$porta" PGUSER=postgres "$comandi/salvataggio"
sql "insert into prova select g, 'dopo' from generate_series(1001, 2000) g;"
# Il file del giornale con i dati «dopo» si chiude e si archivia: si aspetta che sia arrivato.
segmento=$(sql "select pg_walfile_name(pg_switch_wal());")
for _ in $(seq 1 60); do
  [ "$(sql "select coalesce(last_archived_wal, '') >= '$segmento' from pg_stat_archiver;")" = t ] && break
  sleep 1
done
[ "$(sql "select failed_count from pg_stat_archiver;")" = 0 ] || {
  echo "Archiviazione del giornale con errori:" >&2
  tail -n 20 "$dir/origine.log" >&2
  exit 1
}
# Il controllo del server: nella prova non c'è il servizio, il resto è in ordine. Gli stessi
# problemi non ridanno l'allarme; un contenitore senza salvataggi sì.
controllo() {
  come env MMG_SALVATAGGI_CONF="$1" PGHOST="$dir" PGPORT="$porta" PGUSER=postgres \
    MMG_ALLARME_FILE="$dir/allarmi" MMG_DATI=/ MMG_PORTA=9 MMG_SOGLIA_DISCO=101 \
    MMG_RIAVVIO="$dir/riavvio" STATE_DIRECTORY="$dir/stato" "$comandi/../controllo" > /dev/null
}
allarmi() { grep -c '^Subject:' "$dir/allarmi"; }
printf 'MMG_REMOTO=prova:%s/vuoto\nMMG_CHIAVE_PUBBLICA=%s/chiave.pub\nRCLONE_CONFIG=%s/rclone.conf\n' \
  "$dir" "$dir" "$dir" > "$dir/vuoto.conf"
mkdir "$dir/vuoto"
if [ "$(id -u)" = 0 ]; then chown postgres "$dir/vuoto.conf" "$dir/vuoto"; fi
controllo "$dir/salvataggi.conf"
uno=$(allarmi)
controllo "$dir/salvataggi.conf"
due=$(allarmi)
grep -q '^- Il servizio non risponde' "$dir/allarmi" && ! grep -qi 'giornale\|salvataggio' "$dir/allarmi" &&
  servizio=solo || servizio=altro
controllo "$dir/vuoto.conf"
echo "controllo: allarmi $uno, $due con gli stessi problemi ($servizio il servizio), $(allarmi) senza salvataggi: $(grep -c '^- Non trovo nessun salvataggio completo' "$dir/allarmi")"
come "$PG_BIN/pg_ctl" -D "$dir/origine" -m fast -w stop > /dev/null

# Nell'Object Storage niente in chiaro: tutto cifrato con age, tranne le impronte e i riepiloghi.
if grep -rqa --exclude='*.sha256' --exclude='*.json' 'prima' "$dir/oggetti"; then
  echo "Nell'Object Storage c'è testo in chiaro." >&2
  exit 1
fi
for f in "$dir"/oggetti/completi/*.tar.zst.age "$dir"/oggetti/giornale/*.zst.age; do
  head -c 21 "$f" | grep -q '^age-encryption.org/v1' || {
    echo "Non cifrato: $f" >&2
    exit 1
  }
done
echo "oggetti cifrati: $(find "$dir/oggetti" -name '*.age' | wc -l)"

mkdir "$dir/ripristino"
if [ "$(id -u)" = 0 ]; then chown postgres "$dir/ripristino"; fi
come env MMG_CHIAVE_PRIVATA="$dir/chiave.age" "$comandi/ripristina" --dati "$dir/ripristino" > /dev/null
come "$PG_BIN/pg_ctl" -D "$dir/ripristino" -l "$dir/ripristino.log" -w -t 120 start > /dev/null
for _ in $(seq 1 60); do
  [ "$(sql "select pg_is_in_recovery();")" = f ] && break
  sleep 1
done
echo "ripristino: $(sql "select count(*) from prova;") righe, $(sql "select count(*) from prova where fase = 'dopo';") scritte dopo il salvataggio"
echo "archiviazione nel database ripristinato: $(sql "show archive_mode;")"
come "$PG_BIN/pg_ctl" -D "$dir/ripristino" -m fast -w stop > /dev/null

# La pulizia: un salvataggio e un file del giornale di 40 giorni fa si tolgono, il resto resta.
vecchio=$(date -u -d '40 days ago' +%Y-%m-%dT%H%M%SZ).tar.zst.age
cp "$dir"/oggetti/completi/*.tar.zst.age "$dir/oggetti/completi/$vecchio"
cp "$dir/oggetti/completi/$vecchio" "$dir/oggetti/giornale/000000010000000000000099.zst.age"
touch -d '40 days ago' "$dir/oggetti/completi/$vecchio" "$dir/oggetti/giornale/000000010000000000000099.zst.age"
prima=$(find "$dir/oggetti" -type f | wc -l)
"$comandi/pulizia" > /dev/null
echo "pulizia: tolti $((prima - $(find "$dir/oggetti" -type f | wc -l))) file di 40 giorni fa, restano $(find "$dir/oggetti/completi" -name '*.json' | wc -l) salvataggi completi"
