#!/usr/bin/env python3
"""Controlla che l'SDK .NET fissato in scanner/global.json porti l'ultimo runtime con le correzioni
di sicurezza (D419, procedura delle vulnerabilità D324).

    python3 scripts/scanner-dotnet.py [FILE]

FILE è il releases.json del canale; senza, si legge dal sito di Microsoft. Esce con 1 se Microsoft
ha pubblicato un'uscita più nuova con correzioni di sicurezza: si aggiorna global.json all'SDK
della stessa fascia, poi il registro delle licenze (scanner/licenze.json) e l'inventario.
Un'uscita più nuova senza correzioni di sicurezza si segnala soltanto.
"""
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = 'https://builds.dotnet.microsoft.com/dotnet/release-metadata/{}/releases.json'


def main() -> int:
    sdk = json.loads((ROOT / 'scanner' / 'global.json').read_text())['sdk']['version']
    major, minor, patch = sdk.split('.')
    channel, band = f'{major}.{minor}', f'{major}.{minor}.{patch[0]}'
    if len(sys.argv) > 1:
        data = json.loads(Path(sys.argv[1]).read_text())
    else:
        with urllib.request.urlopen(SITE.format(channel), timeout=30) as r:
            data = json.load(r)
    releases = data['releases']  # dalla più nuova
    ours = next((i for i, r in enumerate(releases) if any(s['version'] == sdk for s in r.get('sdks', []))), None)
    if ours is None:
        print(f'✕ Errore: l\'SDK {sdk} di global.json non è tra le uscite di .NET {channel}.')
        return 1
    newer = releases[:ours]
    current = releases[ours]
    print(f'SDK {sdk}, runtime {current["release-version"]} del {current["release-date"]}.')
    security = [r for r in newer if r.get('security')]
    for r in newer:
        same_band = [s['version'] for s in r.get('sdks', []) if s['version'].startswith(band)]
        cves = len(r.get('cve-list') or [])
        tag = f'correzioni di sicurezza ({cves} CVE)' if r.get('security') else 'senza correzioni di sicurezza'
        print(f'  Uscita più nuova: {r["release-version"]} del {r["release-date"]}, {tag}; SDK {", ".join(same_band) or "—"}.')
    if security:
        print('✕ Errore: da aggiornare global.json, poi scanner/licenze.json e l\'inventario (docs/scanner.md).')
        return 1
    print('✓ Fatto: nessuna uscita più nuova con correzioni di sicurezza.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
