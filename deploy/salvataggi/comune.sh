# Configurazione e controlli comuni ai comandi dei salvataggi (D407). Si legge con «.».
#
# La configurazione è in /etc/mmg/salvataggi.conf (o nel file di MMG_SALVATAGGI_CONF):
#   MMG_REMOTO=salvataggi:contenitore      dove vanno i salvataggi, come remoto di rclone
#   MMG_CHIAVE_PUBBLICA=/etc/mmg/…age.pub  la chiave pubblica di age per cui si cifra
#   RCLONE_CONFIG=/etc/mmg/rclone.conf     le credenziali dell'Object Storage
# La chiave privata non sta sul server: la custodisce SCRIPT e serve solo per ripristinare
# (MMG_CHIAVE_PRIVATA, sulla macchina del ripristino).
set -euo pipefail
: "${MMG_SALVATAGGI_CONF:=/etc/mmg/salvataggi.conf}"
if [ -r "$MMG_SALVATAGGI_CONF" ]; then
  # shellcheck disable=SC1090
  . "$MMG_SALVATAGGI_CONF"
fi
: "${MMG_REMOTO:?MMG_REMOTO mancante: dove vanno i salvataggi (in $MMG_SALVATAGGI_CONF)}"
export RCLONE_CONFIG="${RCLONE_CONFIG:-/etc/mmg/rclone.conf}"
for programma in age rclone zstd; do
  if ! command -v "$programma" > /dev/null; then
    echo "Manca il programma $programma: apt-get install age rclone zstd" >&2
    exit 1
  fi
done

# Il nome del salvataggio completo più recente che ha il riepilogo, cioè finito; vuoto se nessuno.
ultimo_completo() {
  rclone lsf --files-only --include '*.tar.zst.age.json' "$MMG_REMOTO/completi" 2> /dev/null |
    sort | tail -n 1 | sed 's/\.json$//'
}

# I secondi dal 1970 dell'ora nel nome di un salvataggio («2026-12-08T023000Z.tar.zst.age»).
ora_del_nome() {
  local t=${1%%.*}
  local giorno=${t%%T*} ora=${t#*T}
  date -u -d "$giorno ${ora:0:2}:${ora:2:2}:${ora:4:2}" +%s
}
