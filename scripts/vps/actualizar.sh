#!/usr/bin/env bash
# Actualiza el ERP del VPS a la última versión publicada (FB-108): backup previo verificado (y copia en Google Drive,
# FB-137), descarga, construcción y reinicio. Las migraciones se aplican solas al iniciar (nunca resetean). Si la
# construcción falla, sigue la versión anterior funcionando. Sin backup verificado NO se actualiza.
# Uso (como root, en la carpeta del proyecto):  bash scripts/vps/actualizar.sh
# Todo va dentro de main(): bash lee el archivo entero antes de empezar, así el «git pull» que lo reemplaza no lo rompe.
main() {
  set -euo pipefail
  cd "$(dirname "$0")/../.."
  echo "[ERP] 1/3 Backup de seguridad…"
  scripts/db/backup-db.sh erp_pre_actualizacion
  # Se conservan los últimos 10 backups previos a una actualización
  ls -1t backups/erp_pre_actualizacion_*.sql 2>/dev/null | tail -n +11 | xargs -r rm -f
  # Copia fuera del servidor (si Google Drive está conectado); si no se puede, se avisa pero se sigue
  if command -v rclone >/dev/null && rclone lsd gdrive: --max-depth 1 >/dev/null 2>&1; then
    ultimo=$(ls -1t backups/erp_pre_actualizacion_*.sql | head -1)
    if rclone copy "$ultimo" "gdrive:${ERP_DRIVE_CARPETA:-Backups ERP}" --retries 5; then echo "[ERP] Backup copiado a Google Drive"
    else echo "[ERP] AVISO: no se pudo copiar el backup a Google Drive (queda en el servidor)"; fi
  fi
  echo "[ERP] 2/3 Descargando la versión nueva…"
  git pull --ff-only origin main
  echo "[ERP] 3/3 Construyendo y reiniciando…"
  docker compose -f docker-compose.yml -f docker-compose.production.yml up -d --build
  echo "[ERP] Versión: $(grep '"version"' package.json | grep -oE '[0-9.]+')"
}
main "$@"
