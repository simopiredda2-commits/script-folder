#!/usr/bin/env bash
# Prova il programma per lo scanner pubblicato (D378, D419), su Linux, Mac e Windows (Git Bash):
# la cartella LICENZE è completa, le librerie di NAPS2 sono file separati, e il programma, avviato
# con lo scanner simulato, risponde solo con il codice, fa una scansione di prova e si chiude.
#
#   scripts/scanner-pubblicato.sh CARTELLA [PORTA]
#
# CARTELLA è quella di «dotnet publish App -c Release -r RID -o CARTELLA», lanciato in scanner/,
# oppure la cartella Contents/MacOS dell'applicazione per il Mac, che ha le licenze in Contents/Resources.
set -euo pipefail

dir=${1:?Uso: scripts/scanner-pubblicato.sh CARTELLA [PORTA]}
# Su Windows (Git Bash) la cartella arriva con le barre rovesciate, che nei caratteri jolly sono
# caratteri di escape: si passa alla forma con le barre normali.
if command -v cygpath >/dev/null 2>&1; then dir=$(cygpath -u "$dir"); fi
port=${2:-53799}
base="http://127.0.0.1:$port"
lic="$dir/LICENZE"
[[ -d $lic || ! -d $dir/../Resources/LICENZE ]] || lic="$dir/../Resources/LICENZE"
work=$(mktemp -d)
pid=

fail() {
  echo "✕ Errore: $*" >&2
  exit 1
}
cleanup() {
  [[ -n $pid ]] && kill "$pid" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

# Licenze: i testi, l'elenco dei componenti, i caratteri, i file dei pacchetti e del runtime.
for f in TERZE-PARTI.txt LGPL-2.1-or-later.txt MIT.txt Apache-2.0.txt BSD-3-Clause.txt \
  OFL-ibm-plex-sans.txt OFL-ibm-plex-mono.txt OFL-special-gothic-expanded-one.txt; do
  [[ -s $lic/$f ]] || fail "manca LICENZE/$f"
done
for pattern in "piattaforma/Microsoft.NETCore.App.Runtime.*/THIRD-PARTY-NOTICES.TXT" \
  "piattaforma/Microsoft.AspNetCore.App.Runtime.*/THIRD-PARTY-NOTICES.TXT" \
  "pacchetti/NAPS2.Sdk-*/LICENSE" "pacchetti/SkiaSharp.NativeAssets.*/THIRD-PARTY-NOTICES.txt"; do
  compgen -G "$lic/$pattern" >/dev/null || fail "manca LICENZE/$pattern"
done
grep -q "^NAPS2.Sdk " "$lic/TERZE-PARTI.txt" || fail "TERZE-PARTI.txt senza NAPS2.Sdk"

# Le librerie di NAPS2 sono file separati, che si possono sostituire (GNU LGPL 2.1, sezione 6).
for l in NAPS2.Sdk NAPS2.Images NAPS2.Images.Skia NAPS2.Escl NAPS2.Internals; do
  [[ -s $dir/$l.dll ]] || fail "manca $l.dll come file a sé"
done

exe="$dir/Scanner"
if [[ -e $dir/Scanner.exe ]]; then
  exe="$dir/Scanner.exe"
  # Su Windows anche il worker a 32 bit per gli scanner TWAIN, con gli avvisi di quello che contiene.
  [[ -s $dir/NAPS2.Worker.exe ]] || fail "manca NAPS2.Worker.exe"
  for p in System.Drawing.Common Microsoft.Win32.SystemEvents NAPS2.Images.Gdi; do
    compgen -G "$lic/worker/$p-*/LICENSE*" >/dev/null || fail "manca la licenza di $p (worker)"
  done
fi
[[ -x $exe ]] || fail "manca il programma $exe"

# L'abbinamento allo studio in una cartella della prova, non in quella dell'utente (D433).
data="$work/dati"
if command -v cygpath >/dev/null 2>&1; then data=$(cygpath -w "$data"); fi
"$exe" --simulatore --senza-browser --porta "$port" --dati "$data" &
pid=$!
for _ in $(seq 1 60); do
  curl -fs "$base/api/identita" -o "$work/identita.json" 2>/dev/null && break
  kill -0 "$pid" 2>/dev/null || fail "il programma si è fermato all'avvio"
  sleep 0.5
done
grep -q '"programma":"programma-per-lo-scanner"' "$work/identita.json" || fail "il programma non risponde"

# Senza il codice niente; con il codice l'elenco degli scanner.
status=$(curl -s -o /dev/null -w '%{http_code}' "$base/api/scanner")
[[ $status == 403 ]] || fail "senza codice la risposta è $status, non 403"
code=$(curl -fs "$base/" | sed -n 's/.*<meta name="codice" content="\([^"]*\)".*/\1/p')
[[ -n $code ]] || fail "la pagina non ha il codice"
curl -fs -H "X-Token: $code" "$base/api/scanner" -o "$work/scanner.json" || fail "elenco degli scanner"
grep -q '"id":"simulato-alimentatore"' "$work/scanner.json" || fail "manca lo scanner simulato"
# Senza abbinamento allo studio il programma non chiama nessuno (D433).
curl -fs -H "X-Token: $code" "$base/api/stato" -o "$work/stato.json" || fail "stato del programma"
grep -q '"abbinato":false' "$work/stato.json" || fail "il programma risulta abbinato"

# Una prova fronte e retro, in bianco e nero: tre fogli, sei pagine, in un PDF.
curl -fs -X POST -H "X-Token: $code" -H 'Content-Type: application/json' \
  -d '{"scanner":"simulato-alimentatore","lato":"fronte-retro","colori":"bianco-e-nero","dpi":150}' \
  -D "$work/intestazioni.txt" -o "$work/prova.pdf" "$base/api/prova" || fail "scansione di prova"
tr -d '\r' <"$work/intestazioni.txt" | grep -qi '^x-pagine: 6$' || fail "la prova non ha 6 pagine"
[[ $(head -c 5 "$work/prova.pdf") == "%PDF-" ]] || fail "la prova non è un PDF"

# La chiusura dalla pagina ferma il programma.
status=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "X-Token: $code" \
  -H 'Content-Type: application/json' -d '{}' "$base/api/chiudi")
[[ $status == 202 ]] || fail "la chiusura risponde $status, non 202"
for _ in $(seq 1 30); do
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.5
done
kill -0 "$pid" 2>/dev/null && fail "il programma non si è chiuso"
wait "$pid" || true
pid=
echo "✓ Fatto: licenze complete, programma non abbinato, scansione di prova di 6 pagine, programma chiuso."
