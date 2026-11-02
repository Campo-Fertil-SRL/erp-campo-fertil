#!/usr/bin/env bash
# Deja programado el backup diario a Google Drive (FB-126), una vez conectado el Drive (remoto rclone «gdrive»):
# crea la carpeta, programa el cron (todas las noches, 00:30 hora de Argentina) y hace la primera subida.
set -euo pipefail
cd "$(dirname "$0")/../.."
rclone lsd gdrive: --max-depth 1 >/dev/null 2>&1 || { echo "[ERP] Google Drive no está conectado." >&2; exit 1; }
rclone mkdir "gdrive:${ERP_DRIVE_CARPETA:-Backups ERP}"
cat > /etc/cron.d/erp-drive <<CRON
# Backup diario del ERP a Google Drive (scripts/vps/drive-subir.sh)
# 03:30 UTC = 00:30 de Argentina (el cron de Ubuntu usa la hora del servidor, UTC)
30 3 * * * root /bin/bash $(pwd)/scripts/vps/drive-subir.sh >> /var/log/erp-drive.log 2>&1
CRON
chmod 644 /etc/cron.d/erp-drive
echo "[ERP] Programado: todas las noches a las 00:30 (hora de Argentina)."
bash scripts/vps/drive-subir.sh
