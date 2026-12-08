#!/usr/bin/env bash
# Fa l'applicazione per il Mac del programma per lo scanner (D378, D419) dal programma pubblicato:
# il pacchetto .app con Info.plist (nome dal marchio, versione da scanner/Directory.Build.props,
# senza icona nel Dock: il programma si usa dalla sua pagina), firmato «ad hoc» e messo in uno zip.
# La firma con un certificato Developer ID e l'autenticazione di Apple sono atti di SCRIPT
# (docs/scanner.md): senza, il Mac chiede conferma alla prima apertura.
#
#   scripts/scanner-mac.sh PUBBLICATO USCITA RID     (RID: osx-arm64 oppure osx-x64)
set -euo pipefail

src=${1:?Uso: scripts/scanner-mac.sh PUBBLICATO USCITA RID}
out=${2:?Uso: scripts/scanner-mac.sh PUBBLICATO USCITA RID}
rid=${3:?Uso: scripts/scanner-mac.sh PUBBLICATO USCITA RID}
root=$(cd "$(dirname "$0")/.." && pwd)
brand="$root/scanner/App/marchio/marchio.json"
[[ -s $brand ]] || { echo "✕ Errore: manca il marchio, prima pnpm --filter @mmg/brand scanner:marchio" >&2; exit 1; }

product=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["prodotto"])' "$brand")
version=$(sed -n 's:.*<Version>\(.*\)</Version>.*:\1:p' "$root/scanner/Directory.Build.props")
app="$out/$product – programma per lo scanner.app"

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp -R "$src/." "$app/Contents/MacOS/"
# Le licenze non sono codice: vanno fra le risorse. In Contents/MacOS la firma prenderebbe le loro
# cartelle con il punto nel nome (nome-versione) per pacchetti di codice, e si fermerebbe.
mv "$app/Contents/MacOS/LICENZE" "$app/Contents/Resources/LICENZE"
cat >"$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>it</string>
  <key>CFBundleDisplayName</key><string>$product – programma per lo scanner</string>
  <key>CFBundleExecutable</key><string>Scanner</string>
  <key>CFBundleIdentifier</key><string>script.programma-scanner</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>$product Scanner</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSUIElement</key><true/>
  <key>NSHumanReadableCopyright</key><string>SCRIPT</string>
</dict>
</plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"
(cd "$out" && ditto -c -k --keepParent "$(basename "$app")" "programma-scanner-$rid.zip")
echo "✓ Fatto: $out/programma-scanner-$rid.zip"
