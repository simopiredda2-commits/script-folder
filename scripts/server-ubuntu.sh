#!/usr/bin/env bash
# Prove su GitHub (D412). Sul runner apt prende i pacchetti dai server dell'elenco
# /etc/apt/apt-mirrors.txt, in ordine di priorità; il primo è il server regionale di Ubuntu
# (per esempio us-west-2.ec2.archive.ubuntu.com). Quando quel server non risponde, apt aspetta
# 30 secondi per ogni file prima di passare ad archive.ubuntu.com, e l'installazione di WebKit
# supera i 45 minuti del lavoro (D286). Qui il server regionale esce dall'elenco, se ne resta
# almeno un altro: apt va subito ad archive.ubuntu.com, con security.ubuntu.com di riserva.
# Prima ancora escono le sorgenti di apt del deposito di Microsoft (packages.microsoft.com), che
# l'immagine del runner porta con sé e che le prove non usano (D481): quando quel server risponde
# 403, «apt-get update» si ferma con un errore e l'installazione dei browser cade, anche se i
# pacchetti vengono tutti da Ubuntu.
# APT_ELENCO, APT_SORGENTI e SUDO servono solo a provare lo script su file finti.
set -euo pipefail
elenco="${APT_ELENCO:-/etc/apt/apt-mirrors.txt}"
sudo="${SUDO-sudo}"
regionale='\.ec2\.archive\.ubuntu\.com'
sorgenti="${APT_SORGENTI:-/etc/apt/sources.list.d}"
if [ -d "$sorgenti" ]; then
  for file in "$sorgenti"/*.list "$sorgenti"/*.sources; do
    if [ -f "$file" ] && grep -q 'packages\.microsoft\.com' "$file"; then
      $sudo rm -f "$file"
      echo "Tolta la sorgente di apt di Microsoft, che le prove non usano: $file"
    fi
  done
fi
if [ ! -f "$elenco" ]; then
  echo "Nessun elenco dei server in $elenco: apt usa le sorgenti del runner."
  exit 0
fi
if grep -q "$regionale" "$elenco" && grep -vq "$regionale" "$elenco"; then
  nuovo="$(mktemp)"
  grep -v "$regionale" "$elenco" >"$nuovo"
  $sudo cp "$nuovo" "$elenco"
  rm -f "$nuovo"
  echo "Tolto dall'elenco il server regionale di Ubuntu."
fi
echo "Server di Ubuntu per apt:"
cat "$elenco"
