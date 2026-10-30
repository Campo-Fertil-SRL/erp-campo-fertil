#!/usr/bin/env bash
# Trae los datos de las pruebas online (Neon) al ERP del VPS (FB-108). Solo LEE Neon. En el VPS: backup de seguridad
# de lo que haya, confirmación escribiendo RESTAURAR y restauración todo o nada; después la app aplica sola las
# migraciones que falten. La dirección de Neon se pide sin mostrarla y no se guarda en ningún archivo.
# Uso (como root, en la carpeta del proyecto):  bash scripts/vps/traer-de-neon.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
read -r -s -p "Pegá la dirección de la base de Neon (postgresql://…) y Enter: " DB_URL; echo
case "$DB_URL" in postgresql://*|postgres://*) ;; *) echo "[ERP] Eso no parece una dirección postgresql://" >&2; exit 1 ;; esac
echo "[ERP] 1/3 Copiando los datos de Neon (solo lectura)…"
salida=$(DB_URL="$DB_URL" scripts/db/backup-db.sh erp_desde_neon | tail -1)
unset DB_URL
archivo=$(echo "$salida" | grep -oE 'backups/[^ ]+\.sql')
echo "$salida"
echo "[ERP] 2/3 Restaurando en el VPS (se detiene la app mientras tanto)…"
docker compose -f docker-compose.yml -f docker-compose.production.yml stop app
scripts/db/restore-db.sh "$archivo"
echo "[ERP] 3/3 Iniciando la app (aplica las migraciones que falten)…"
docker compose -f docker-compose.yml -f docker-compose.production.yml up -d
echo "[ERP] Listo: entrá con los usuarios de siempre."
