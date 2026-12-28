#!/bin/sh
# Arranque del contenedor: aplica migraciones pendientes (nunca resetea), sincroniza
# permisos/catálogos (idempotente) e inicia la aplicación.
set -e
cd /app
echo "[ERP] Esperando la base de datos y aplicando migraciones pendientes..."
# v0.99.0: la migración de FB-496 fallaba (la columna ya la creaba la de FB-495) y
# quedaba marcada como fallida. Ya está corregida: si quedó fallida, se la marca para
# volver a aplicarla. Si no está fallida, este comando no hace nada.
node_modules/.bin/prisma migrate resolve --rolled-back 20270112000000_fb496_movimiento_interno >/dev/null 2>&1 || true
intentos=0
until node_modules/.bin/prisma migrate deploy; do
  intentos=$((intentos + 1))
  if [ "$intentos" -ge 10 ]; then
    echo "[ERP] ERROR: no se pudieron aplicar las migraciones. La base NO fue modificada por este intento."
    exit 1
  fi
  echo "[ERP] Reintentando en 3 s ($intentos/10)..."
  sleep 3
done
echo "[ERP] Sincronizando permisos y catálogos base..."
node_modules/.bin/tsx prisma/seed.ts
echo "[ERP] Iniciando la aplicación en el puerto ${PORT:-3000}"
exec node_modules/.bin/next start -p "${PORT:-3000}" -H 0.0.0.0
