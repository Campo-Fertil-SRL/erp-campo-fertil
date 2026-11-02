#!/usr/bin/env bash
# Actualización automática (FB-137): la corre el cron del servidor cada 5 minutos. Si hay una versión nueva publicada
# en main, hace backup y actualiza (scripts/vps/actualizar.sh). Si lo nuevo es solo documentación ([sin-online]), solo
# baja los archivos, sin backup ni reinicio. Nunca corre dos a la vez. Deja el resultado en backups/estado-actualizacion.txt.
main() {
  set -uo pipefail
  cd "$(dirname "$0")/../.."
  exec 9>/tmp/erp-actualizar.lock
  flock -n 9 || exit 0
  git fetch -q origin main || { echo "[ERP] $(date -u +%FT%TZ) no se pudo consultar GitHub"; exit 1; }
  [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] && exit 0
  estado() { printf 'resultado=%s\nfecha=%s\nmensaje=%s\n' "$1" "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$2" > backups/estado-actualizacion.txt; echo "[ERP] $(date -u +%FT%TZ) $2"; }
  # ¿Hay algún cambio que no sea solo documentación?
  nuevos=$(git log --format=%s HEAD..origin/main)
  if ! grep -vq '\[sin-online\]' <<<"$nuevos"; then
    git pull -q --ff-only origin main && estado ok "Solo documentación: archivos actualizados sin reiniciar" || estado error "No se pudo bajar la documentación"
    exit 0
  fi
  if bash scripts/vps/actualizar.sh; then estado ok "Actualizado a la versión $(grep '"version"' package.json | grep -oE '[0-9.]+') (con backup previo)"
  else estado error "Falló la actualización: sigue la versión anterior. Ver /var/log/erp-actualizar.log"; exit 1; fi
}
main "$@"
