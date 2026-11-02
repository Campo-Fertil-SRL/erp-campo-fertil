#!/usr/bin/env bash
# Backup diario a Google Drive (FB-126): hace un backup completo y verificado de la base y lo sube a la carpeta
# «Backups ERP» del Drive conectado (remoto rclone «gdrive»). En Drive se conservan los de los últimos 30 días.
# Lo corre el cron del servidor todas las noches (/etc/cron.d/erp-drive); también se puede correr a mano.
# Deja el resultado en backups/estado-drive.txt. Solo LEE la base.
set -uo pipefail
cd "$(dirname "$0")/../.."
CARPETA="${ERP_DRIVE_CARPETA:-Backups ERP}"
DIAS="${ERP_DRIVE_DIAS:-30}"
estado() { printf 'resultado=%s\nfecha=%s\nmensaje=%s\n' "$1" "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$2" > backups/estado-drive.txt; echo "[ERP] $2"; }
command -v rclone >/dev/null && rclone listremotes 2>/dev/null | grep -q '^gdrive:$' || { estado error "Google Drive no está conectado (ERP.bat → 14)"; exit 1; }
salida=$(scripts/db/backup-db.sh erp_drive 2>&1) || { estado error "Falló el backup: $(echo "$salida" | tail -1)"; exit 1; }
archivo=$(echo "$salida" | grep -oE 'backups/erp_drive_[^ ]+\.sql' | tail -1)
[ -n "$archivo" ] || { estado error "No se encontró el backup recién hecho"; exit 1; }
if ! rclone copy "$archivo" "gdrive:$CARPETA" --retries 5 2>/tmp/erp-drive.err; then
  estado error "No se pudo subir a Drive: $(tail -1 /tmp/erp-drive.err)"; exit 1
fi
# Se verifica que en Drive esté entero (mismo tamaño) antes de borrar la copia local
local_tam=$(stat -c %s "$archivo")
drive_tam=$(rclone size "gdrive:$CARPETA/$(basename "$archivo")" --json 2>/dev/null | grep -oE '"bytes":[0-9]+' | cut -d: -f2)
[ "$local_tam" = "${drive_tam:-0}" ] || { estado error "El archivo en Drive no quedó completo"; exit 1; }
rm -f "$archivo"
rclone delete "gdrive:$CARPETA" --min-age "${DIAS}d" --include 'erp_drive_*.sql' 2>/dev/null || true
estado ok "Backup subido a Google Drive: $CARPETA/$(basename "$archivo") ($(( local_tam / 1024 )) KB)"
