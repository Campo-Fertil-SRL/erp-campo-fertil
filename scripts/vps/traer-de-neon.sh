#!/usr/bin/env bash
# Trae los datos de las pruebas online (Neon) al ERP del VPS (FB-108). Solo LEE Neon. En el VPS: backup de seguridad
# de lo que haya, confirmación escribiendo RESTAURAR y restauración todo o nada; después la app aplica sola las
# migraciones que falten. La dirección de Neon se pide en la consola y no se guarda en ningún archivo.
# Uso (como root, en la carpeta del proyecto):  bash scripts/vps/traer-de-neon.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
# Se ve al pegarla (en la consola web, sin verla parecía que no se pegaba); después se borra de la pantalla
read -r -p "Pegá la dirección de la base de Neon (postgresql://…) y Enter: " DB_URL; clear
# La consola web de Hostinger agrega marcas al pegar (ESC[200~ … ESC[201~) y a veces el texto se pega dos veces:
# se quitan las marcas, los espacios y lo que sobre después de la primera dirección.
DB_URL=$(printf '%s' "$DB_URL" | sed -e 's/\x1b\[20[01]~//g' -e 's/\^\[\[20[01]~//g' | tr -d '[:space:][:cntrl:]')
DB_URL="postgresql://$(printf '%s' "$DB_URL" | sed -E 's#^.*postgres(ql)?://##; s#postgres(ql)?://.*$##')"
case "$DB_URL" in postgresql://?*@?*) ;; *) echo "[ERP] Eso no parece una dirección postgresql://usuario:clave@servidor/base" >&2; exit 1 ;; esac
# Las opciones de la dirección (?sslmode=require&…) se reemplazan por la variable PGSSLMODE: así un pegado incompleto
# o duplicado de esa parte no rompe la conexión (Neon exige SSL)
DB_URL="${DB_URL%%\?*}"
export PGSSLMODE=require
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
