#!/usr/bin/env bash
# Netlify ejecuta esto antes de construir: salir con 0 = NO construir (ahorra créditos); 1 = construir.
# - Nunca se construye si solo cambió documentación, pruebas o lanzadores de Windows.
# - Producción solo se construye con una VERSIÓN nueva (cambió "version" en package.json) o si el
#   último commit lleva "[online]" en el mensaje. "[sin-online]" lo evita siempre.
set -u
msg=$(git log -1 --pretty=%B "${COMMIT_REF:-HEAD}" 2>/dev/null || true)
base="${CACHED_COMMIT_REF:-}"
if [ -z "$base" ] || ! git cat-file -e "$base" 2>/dev/null; then echo "[ERP] Primera construcción: se construye."; exit 1; fi
# Versión nueva desde lo último publicado: se construye SIEMPRE, aunque el último commit diga [sin-online]
# (Netlify construye solo el último commit: un [sin-online] subido justo después de una versión no debe taparla).
if [ "${CONTEXT:-}" = "production" ] && git diff "$base" "${COMMIT_REF:-HEAD}" -- package.json | grep -qE '^\+.*"version"'; then echo "[ERP] Versión nueva desde la última publicación: se construye producción."; exit 1; fi
case "$msg" in *"[sin-online]"*) echo "[ERP] Commit marcado [sin-online]: no se construye."; exit 0;; esac
cambios=$(git diff --name-only "$base" "${COMMIT_REF:-HEAD}" 2>/dev/null) || exit 1
relevantes=$(echo "$cambios" | grep -vE '^(docs/|tests/|scripts/windows/|\.github/|README\.md$|CLAUDE\.md$|[^/]*\.bat$|docker/|Dockerfile|docker-compose[^/]*\.yml$)' | grep -v '^$' || true)
if [ -z "$relevantes" ]; then echo "[ERP] Solo cambió documentación / lanzadores / Docker: no se construye."; exit 0; fi
if [ "${CONTEXT:-}" = "production" ]; then
  case "$msg" in *"[online]"*) echo "[ERP] Commit marcado [online]: se construye producción."; exit 1;; esac
  if git diff "$base" "${COMMIT_REF:-HEAD}" -- package.json | grep -qE '^\+.*"version"'; then echo "[ERP] Versión nueva: se construye producción."; exit 1; fi
  echo "[ERP] Producción: sin versión nueva ni [online] → no se construye (usar Deploy Previews)."; exit 0
fi
exit 1
