#!/usr/bin/env bash
# FB-453: lleva el ERP del VPS (Hostinger) a la nube: copia TODOS los datos a la base Neon nueva y los archivos del
# servidor (certificados de ARCA, cuenta de mail) cifrados en esa misma base. La base del VPS NO se modifica: solo se
# lee. Para que nadie cargue datos en el VPS mientras tanto (se perderían), el ERP del VPS se detiene y queda detenido.
# Volver atrás: `docker compose -f docker-compose.yml -f docker-compose.production.yml up -d` (todo sigue como estaba).
# Uso (como root, en /opt/erp):  bash scripts/vps/llevar-a-neon.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DC=(docker compose -f docker-compose.yml -f docker-compose.production.yml)
echo "[ERP] Mudanza a Neon. Necesitás la dirección de la base Neon NUEVA (la conexión directa, sin «-pooler»)."
read -r -p "Pegá la dirección de Neon (postgresql://…) y Enter: " DB_URL; clear
# Igual que traer-de-neon.sh: se limpian las marcas que agrega la consola web al pegar y las opciones (?sslmode=…)
DB_URL=$(printf '%s' "$DB_URL" | sed -e 's/\x1b\[20[01]~//g' -e 's/\^\[\[20[01]~//g' | tr -d '[:space:][:cntrl:]')
DB_URL="postgresql://$(printf '%s' "$DB_URL" | sed -E 's#^.*postgres(ql)?://##; s#postgres(ql)?://.*$##')"
case "$DB_URL" in postgresql://?*@?*) ;; *) echo "[ERP] Eso no parece una dirección postgresql://usuario:clave@servidor/base" >&2; exit 1 ;; esac
case "$DB_URL" in *-pooler*) echo "[ERP] Esa es la conexión «pooled»: usá la directa (la misma dirección sin «-pooler»)." >&2; exit 1 ;; esac
DB_URL="${DB_URL%%\?*}"
export PGSSLMODE=require

# La clave que cifra los archivos del servidor en la base: se guarda en el VPS (fuera de Git) para no perderla
CLAVE_ARCH=/root/erp-clave-archivos.txt
if [ -s "$CLAVE_ARCH" ]; then ERP_CLAVE_ARCHIVOS=$(cat "$CLAVE_ARCH"); else ERP_CLAVE_ARCHIVOS=$(head -c 32 /dev/urandom | base64 | tr -d '\n=+/' | cut -c1-40); (umask 077; printf '%s\n' "$ERP_CLAVE_ARCHIVOS" > "$CLAVE_ARCH"); fi

echo "[ERP] 1/4 Deteniendo el ERP del VPS (para que nadie cargue datos durante la mudanza)…"
"${DC[@]}" stop app
echo "[ERP] 2/4 Backup completo y verificado del VPS…"
salida=$(scripts/db/backup-db.sh erp_para_neon | tail -1); echo "$salida"
archivo=$(echo "$salida" | grep -oE 'backups/[^ ]+\.sql')
echo "[ERP] 3/4 Copiando los datos a Neon (pide escribir RESTAURAR)…"
DB_URL="$DB_URL" scripts/db/restore-db.sh "$archivo"
echo "[ERP] 4/4 Pasando los archivos del servidor (ARCA, mail) a Neon, cifrados…"
"${DC[@]}" run --rm --no-deps -T -e DATABASE_URL="$DB_URL?sslmode=require" -e ERP_CLAVE_ARCHIVOS="$ERP_CLAVE_ARCHIVOS" \
  -v "$(pwd)/scripts/nube:/app/scripts/nube:ro" --entrypoint node app node_modules/.bin/tsx scripts/nube/subir-archivos.ts
unset DB_URL
# El VPS deja de actualizarse solo (si no, una versión nueva lo volvería a encender)
rm -f /etc/cron.d/erp-actualizar
echo
echo "[ERP] Listo. Los datos ya están en Neon y el ERP del VPS quedó detenido (sus datos siguen intactos)."
echo "[ERP] En Vercel → Settings → Environment Variables cargá ERP_CLAVE_ARCHIVOS con este valor (sin compartirlo por chat):"
echo
echo "    $ERP_CLAVE_ARCHIVOS"
echo
echo "[ERP] (también quedó guardado en el VPS, en $CLAVE_ARCH)."
