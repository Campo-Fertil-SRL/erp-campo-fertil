#!/usr/bin/env bash
# restore-db: restaura un backup .sql en un PostgreSQL del ERP (local de Docker o remoto autorizado).
# Uso:  scripts/db/restore-db.sh backups/archivo.sql                 → base local de Docker Compose
#       DB_URL='postgresql://…' scripts/db/restore-db.sh archivo.sql → base remota
# REEMPLAZA los datos de la base destino. Por eso: 1) backup previo verificado de la base destino,
# 2) confirmación escribiendo RESTAURAR, 3) restauración en una transacción (si falla, no se aplica nada).
set -euo pipefail
cd "$(dirname "$0")/../.."
origen="${1:?Indicá el archivo .sql a restaurar}"
[ -f "$origen" ] || { echo "No existe $origen" >&2; exit 1; }
tail -5 "$origen" | grep -q "dump complete" || { echo "[ERP] $origen no parece un backup completo: no se restaura." >&2; exit 1; }
if [ -n "${DB_URL:-}" ]; then echo "[ERP] Destino: base remota indicada en DB_URL"; else echo "[ERP] Destino: base local de Docker"; fi
echo "[ERP] 1/3 Backup de seguridad de la base destino…"
scripts/db/backup-db.sh erp_pre_restauracion
if [ "${CONFIRMAR:-}" != "RESTAURAR" ]; then
  read -r -p "Esto REEMPLAZA los datos de la base destino. Escribí RESTAURAR para continuar: " CONFIRMAR
fi
[ "$CONFIRMAR" = "RESTAURAR" ] || { echo "[ERP] Cancelado: no se modificó nada."; exit 1; }
echo "[ERP] 2/3 Restaurando (todo o nada)…"
sql() { if [ -n "${DB_URL:-}" ]; then
    if command -v psql >/dev/null; then psql "$DB_URL" -v ON_ERROR_STOP=1 -q -1 "$@"; else docker run --rm -i -e DB_URL postgres:17-alpine sh -c 'psql "$DB_URL" -v ON_ERROR_STOP=1 -q -1'; fi
  else docker compose exec -T db psql -U erp -d erp -v ON_ERROR_STOP=1 -q -1; fi; }
{ echo "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"; cat "$origen"; } | sql
echo "[ERP] 3/3 Verificación…"
echo "SELECT 'usuarios=' || count(*) FROM usuarios;" | sql
echo "[ERP] Restauración terminada. Al iniciar, la app aplica sola las migraciones más nuevas si el backup era anterior."
