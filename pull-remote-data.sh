#!/usr/bin/env bash
# Scarica DB + uploads (+ docker-compose.yml) dal server remoto dove wishlist
# gira in Docker, e li prepara per l'import in locale con:  ./run.sh --restore
#
# Uso:
#   ./pull-remote-data.sh utente@server [porta]
#   es:  ./pull-remote-data.sh root@1.2.3.4 22
#
# Variabili opzionali:
#   REMOTE_DIR   cartella sul remoto (default: /home/wishlist)
#   DEST         cartella di destinazione locale (default: sorgente di run.sh)
set -euo pipefail

REMOTE="${1:-${REMOTE:-}}"
PORT="${2:-${REMOTE_PORT:-22}}"
REMOTE_DIR="${REMOTE_DIR:-/home/wishlist}"
DEST="${DEST:-/home/daniel/Documents/AltrePersone/wishlist}"

if [ -z "$REMOTE" ]; then
    echo "Uso: $0 utente@server [porta]" >&2
    echo "  es: $0 root@1.2.3.4 22" >&2
    echo "Puoi anche impostare la variabile d'ambiente REMOTE." >&2
    exit 1
fi

mkdir -p "$DEST/data" "$DEST/uploads"

# Backup della copia locale già presente (se esiste), prima di sovrascriverla
if [ -f "$DEST/data/prod.db" ]; then
    cp -p "$DEST/data/prod.db" "$DEST/data/prod.db.$(date +%Y%m%d%H%M%S).bak"
fi

echo "== Download da $REMOTE:$REMOTE_DIR (porta $PORT) =="

if command -v rsync >/dev/null 2>&1; then
    RSH="ssh -p $PORT"
    rsync -avz --progress -e "$RSH" "$REMOTE:$REMOTE_DIR/data/prod.db" "$DEST/data/prod.db"
    rsync -avz --progress -e "$RSH" "$REMOTE:$REMOTE_DIR/uploads/"      "$DEST/uploads/"
    rsync -avz -e "$RSH" "$REMOTE:$REMOTE_DIR/docker-compose.yml"       "$DEST/docker-compose.yml" || true
else
    echo "(rsync non disponibile: uso tar su ssh)"
    ssh -p "$PORT" "$REMOTE" "tar czf - -C '$REMOTE_DIR' data/prod.db uploads docker-compose.yml 2>/dev/null" \
        | tar xzf - -C "$DEST"
fi

echo
echo "== Fatto. File scaricati in: $DEST =="
ls -la "$DEST/data/prod.db"
echo
echo "Ora importa nei dati del progetto e avvia:"
echo "  cd /home/daniel/workspace/wishlist_finance && ./run.sh --restore"
