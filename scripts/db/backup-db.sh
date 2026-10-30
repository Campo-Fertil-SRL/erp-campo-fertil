#!/usr/bin/env bash
# backup-db: copia completa de CUALQUIER PostgreSQL del ERP (local en Docker, Neon de pruebas, VPS, etc.).
# Uso:  scripts/db/backup-db.sh                      → base local de Docker Compose (servicio "db")
#       DB_URL='postgresql://…' scripts/db/backup-db.sh [prefijo]   → base remota autorizada
# El archivo queda en backups/ (fuera de Git) y se verifica que esté completo. Solo LEE la base.
set -euo pipefail
cd "$(dirname "$0")/../.."
DIR="${BACKUPS_DIR:-backups}"; mkdir -p "$DIR"
prefijo="${1:-erp_backup}"
archivo="$DIR/${prefijo}_$(date +%Y-%m-%d_%H%M).sql"
[ -e "$archivo" ] && archivo="${archivo%.sql}_$$.sql"
opts=(--no-owner --no-privileges)
if [ -n "${DB_URL:-}" ]; then
  if command -v pg_dump >/dev/null && { [ "${PG_LOCAL:-}" = "1" ] || [ "$(pg_dump --version | grep -oE "[0-9]+" | head -1)" -ge 17 ]; }; then
    pg_dump "$DB_URL" "${opts[@]}" -f "$archivo"
  else
    # Sin pg_dump 17 en la máquina: se usa el de la imagen oficial de PostgreSQL. pg_dump no copia una base más nueva
    # que él (ej. Neon con PostgreSQL 18), así que se usa la imagen de la versión del servidor si es 17 o más.
    ver=$(docker run --rm -e DB_URL postgres:17-alpine sh -c 'psql "$DB_URL" -Atc "SHOW server_version_num"' 2>/dev/null | tr -dc '0-9' || true)
    mayor=$(( ${ver:-170000} / 10000 )); [ "$mayor" -ge 17 ] || mayor=17
    docker run --rm -e DB_URL -v "$(pwd)/$DIR:/salida" "postgres:${mayor}-alpine" sh -c "pg_dump \"\$DB_URL\" ${opts[*]} -f /salida/$(basename "$archivo")"
  fi
else
  docker compose exec -T db pg_dump -U erp -d erp "${opts[@]}" > "$archivo"
fi
# Se verifica que pg_dump haya terminado (una base vacía da un archivo chico pero completo)
if ! tail -5 "$archivo" | grep -q "dump complete"; then
  echo "[ERP] ERROR: el backup $archivo parece incompleto." >&2; exit 1
fi
echo "[ERP] Backup creado y verificado: $archivo ($(du -h "$archivo" | cut -f1))"
