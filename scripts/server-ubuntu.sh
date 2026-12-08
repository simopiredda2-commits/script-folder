#!/usr/bin/env bash
# Prove su GitHub (D412). Sul runner apt prende i pacchetti dai server dell'elenco
# /etc/apt/apt-mirrors.txt, in ordine di priorità; il primo è il server regionale di Ubuntu
# (per esempio us-west-2.ec2.archive.ubuntu.com). Quando quel server non risponde, apt aspetta
# 30 secondi per ogni file prima di passare ad archive.ubuntu.com, e l'installazione di WebKit
# supera i 45 minuti del lavoro (D286). Qui il server regionale esce dall'elenco, se ne resta
# almeno un altro: apt va subito ad archive.ubuntu.com, con security.ubuntu.com di riserva.
# APT_ELENCO e SUDO servono solo a provare lo script su un file finto.
set -euo pipefail
elenco="${APT_ELENCO:-/etc/apt/apt-mirrors.txt}"
sudo="${SUDO-sudo}"
regionale='\.ec2\.archive\.ubuntu\.com'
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
