#!/usr/bin/env bash
# Avvia il dev server di wishlist_finance (SvelteKit) recuperando i dati
# dall'istanza Docker di produzione (se disponibili).
#
# Uso:
#   ./run.sh                 avvia il dev server (ripristina i dati se manca il DB locale)
#   ./run.sh --restore       forza il ripristino dei dati dal deployment Docker
#   ./run.sh --host          argomenti extra vengono passati a `vite dev`
set -euo pipefail

# --- Attiva Node 24 tramite nvm (il progetto richiede node ^24) ---
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
    . "$NVM_DIR/nvm.sh"
    nvm use 24 >/dev/null 2>&1 || nvm install 24
else
    echo "Errore: nvm non trovato in $NVM_DIR" >&2
    exit 1
fi

# --- Posizionati nella root del progetto (dove si trova questo script) ---
cd "$(dirname "$(readlink -f "$0")")"
PROJECT_DIR="$(pwd)"

# --- Sorgente dei dati: istanza Docker di produzione ---
DATA_SRC="/home/daniel/Documents/AltrePersone/wishlist"
DB_SRC="$DATA_SRC/data/prod.db"
UPLOADS_SRC="$DATA_SRC/uploads"
DB_DEST="$PROJECT_DIR/prisma/dev.db"

# --- Argomenti: --restore forza il ripristino, il resto va a `vite dev` ---
FORCE_RESTORE=0
DEV_ARGS=()
for arg in "$@"; do
    if [ "$arg" = "--restore" ]; then
        FORCE_RESTORE=1
    else
        DEV_ARGS+=("$arg")
    fi
done

# --- Ripristino dati: alla prima esecuzione (DB assente) o se forzato ---
if [ "$FORCE_RESTORE" = 1 ] || [ ! -f "$DB_DEST" ]; then
    if [ -f "$DB_SRC" ]; then
        echo "== Ripristino dati da $DATA_SRC =="
        # Backup di sicurezza del DB locale precedente (insieme a -wal/-shm)
        if [ -f "$DB_DEST" ]; then
            BAK="$DB_DEST.bak.$(date +%Y%m%d%H%M%S)"
            cp -p "$DB_DEST" "$BAK"
            [ -f "$DB_DEST-wal" ] && cp -p "$DB_DEST-wal" "$BAK-wal"
            [ -f "$DB_DEST-shm" ] && cp -p "$DB_DEST-shm" "$BAK-shm"
        fi
        # ATTENZIONE: prod.db è in modalità WAL. Va copiato insieme ai file
        # -wal e -shm, altrimenti rimane incoerente ("disk image is malformed").
        rm -f "$DB_DEST" "$DB_DEST-wal" "$DB_DEST-shm"
        cp -p "$DB_SRC" "$DB_DEST"
        for ext in -wal -shm; do
            [ -f "$DB_SRC$ext" ] && cp -p "$DB_SRC$ext" "$DB_DEST$ext"
        done
        mkdir -p "$PROJECT_DIR/uploads"
        [ -d "$UPLOADS_SRC" ] && cp -a "$UPLOADS_SRC/." "$PROJECT_DIR/uploads/"
        echo "== Allineamento schema database =="
        pnpm prisma migrate deploy
        echo "== Dati ripristinati =="
    else
        echo "Nessun backup trovato in $DATA_SRC: uso il database locale esistente."
    fi
fi

echo "Node $(node -v) · pnpm $(pnpm -v)"
exec pnpm dev "${DEV_ARGS[@]}"
