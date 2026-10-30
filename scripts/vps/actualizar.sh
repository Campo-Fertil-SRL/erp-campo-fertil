#!/usr/bin/env bash
# Actualiza el ERP del VPS a la última versión publicada (FB-108): backup previo verificado, descarga, construcción y
# reinicio. Las migraciones se aplican solas al iniciar (nunca resetean). Si la construcción falla, sigue la versión
# anterior funcionando.
# Uso (como root, en la carpeta del proyecto):  bash scripts/vps/actualizar.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
echo "[ERP] 1/3 Backup de seguridad…"
scripts/db/backup-db.sh erp_pre_actualizacion
echo "[ERP] 2/3 Descargando la versión nueva…"
git pull --ff-only origin main
echo "[ERP] 3/3 Construyendo y reiniciando…"
docker compose -f docker-compose.yml -f docker-compose.production.yml up -d --build
echo "[ERP] Versión: $(grep '"version"' package.json | grep -oE '[0-9.]+')"
