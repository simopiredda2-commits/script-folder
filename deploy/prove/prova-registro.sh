#!/usr/bin/env bash
# La prova del registro degli accessi degli amministratori (D407), con i comandi di
# deploy/registro-amministratori così come sono e journalctl e ausearch finti: l'esportazione dei
# giorni mancanti fino a ieri, la catena, la verifica con la chiave privata; poi nell'Object Storage
# un giorno cambiato e un giorno tolto, che la verifica deve trovare.
set -euo pipefail
comandi=$(cd "$(dirname "$(readlink -f "$0")")/../registro-amministratori" && pwd)
dir=$(mktemp -d /tmp/mmg-prova-registro.XXXXXX)
trap 'rm -rf "$dir"' EXIT
mkdir "$dir/finti" "$dir/stato"
printf '#!/usr/bin/env bash\necho "{\\"MESSAGE\\":\\"Accepted publickey for amministratore\\",\\"argomenti\\":\\"$*\\"}"\n' > "$dir/finti/journalctl"
printf '#!/usr/bin/env bash\necho "type=EXECVE msg=audit(0:1): argc=1 a0=\\"$*\\""\n' > "$dir/finti/ausearch"
chmod +x "$dir"/finti/*
export PATH="$dir/finti:$PATH"
age-keygen -o "$dir/chiave.age" 2> /dev/null
age-keygen -y "$dir/chiave.age" > "$dir/chiave.pub"
printf '[prova]\ntype = local\n' > "$dir/rclone.conf"
cat > "$dir/salvataggi.conf" << FINE
MMG_REMOTO=prova:$dir/salvataggi
MMG_REMOTO_REGISTRO=prova:$dir/registro
MMG_CHIAVE_PUBBLICA=$dir/chiave.pub
RCLONE_CONFIG=$dir/rclone.conf
FINE
export MMG_SALVATAGGI_CONF="$dir/salvataggi.conf" STATE_DIRECTORY="$dir/stato"
verifica() { MMG_CHIAVE_PRIVATA="$dir/chiave.age" "$comandi/verifica-catena" 2>&1 || true; }
# L'ultimo giorno esportato è di 4 giorni fa: si esportano i tre giorni dopo, fino a ieri.
echo "$(date -u -d '4 days ago' +%F) $(printf a | sha256sum | cut -d' ' -f1) $(printf b | sha256sum | cut -d' ' -f1)" > "$dir/stato/catena"
"$comandi/esporta" > /dev/null
echo "esportati: $(find "$dir/registro" -name '*.txt.zst.age' | wc -l) giorni, catena sul server: $(wc -l < "$dir/stato/catena") righe"
verifica | tail -n 1
# Un giorno cambiato.
cambiato=$(date -u -d '2 days ago' +%F)
cp "$dir/registro/$cambiato.txt.zst.age" "$dir/originale"
printf 'registro cambiato\n' | zstd -q -c | age -R "$dir/chiave.pub" > "$dir/registro/$cambiato.txt.zst.age"
verifica
# Lo stesso giorno tolto, con la sua catena.
cp "$dir/originale" "$dir/registro/$cambiato.txt.zst.age"
rm "$dir/registro/$cambiato.txt.zst.age" "$dir/registro/$cambiato.catena"
verifica
