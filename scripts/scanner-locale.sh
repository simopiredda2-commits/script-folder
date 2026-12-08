#!/usr/bin/env bash
# Prepara questa macchina per il programma per lo scanner (D419): l'SDK .NET della versione di
# scanner/global.json in ~/.dotnet, dal sito di Microsoft con il suo script d'installazione, e su
# Linux il motore SANE di prova (libsane1, sane-utils) per le prove con il driver vero di NAPS2.
# Si lancia a ogni sessione nuova, solo quando serve lavorare sul programma (circa 200 MB).
#
#   scripts/scanner-locale.sh                     installa ciò che manca
#   eval "$(scripts/scanner-locale.sh --env)"     poi: dotnet dalla cartella giusta
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
dir="$HOME/.dotnet"
if [[ ${1:-} == --env ]]; then
  echo "export DOTNET_ROOT=\"$dir\" PATH=\"$dir:\$PATH\" DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1"
  exit 0
fi
version=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["sdk"]["version"])' "$root/scanner/global.json")
if ! "$dir/dotnet" --list-sdks 2>/dev/null | grep -q "^$version "; then
  script=$(mktemp)
  curl -fsSL https://builds.dotnet.microsoft.com/dotnet/scripts/v1/dotnet-install.sh -o "$script"
  bash "$script" --version "$version" --install-dir "$dir" --no-path
  rm -f "$script"
fi
if [[ $(uname) == Linux ]] && ! dpkg -s libsane1 sane-utils >/dev/null 2>&1; then
  if [[ $(id -u) == 0 ]]; then
    apt-get install -y -q libsane1 sane-utils || { apt-get update -q && apt-get install -y -q libsane1 sane-utils; }
  else
    echo "! Avviso: per le prove con SANE servono libsane1 e sane-utils (sudo apt-get install libsane1 sane-utils)."
  fi
fi
echo "✓ Fatto: SDK .NET $version in $dir. Poi: eval \"\$(scripts/scanner-locale.sh --env)\""
