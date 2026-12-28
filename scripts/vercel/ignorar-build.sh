#!/usr/bin/env bash
# FB-453: Vercel ejecuta esto antes de construir (vercel.json → ignoreCommand): salir con 0 = NO construir; 1 = construir.
# No se construye si el último commit dice [sin-online] o si solo cambió documentación, pruebas, lanzadores de Windows o
# archivos del servidor propio (Docker/VPS). Ante cualquier duda, se construye.
set -u
msg=$(git log -1 --pretty=%B 2>/dev/null || true)
case "$msg" in *"[sin-online]"*) echo "[ERP] Commit marcado [sin-online]: no se construye."; exit 0;; esac
base="${VERCEL_GIT_PREVIOUS_SHA:-}"
if [ -z "$base" ] || ! git cat-file -e "$base" 2>/dev/null; then echo "[ERP] Sin construcción anterior a mano: se construye."; exit 1; fi
cambios=$(git diff --name-only "$base" HEAD 2>/dev/null) || exit 1
relevantes=$(echo "$cambios" | grep -vE '^(docs/|tests/|scripts/windows/|scripts/vps/|\.github/|README\.md$|CLAUDE\.md$|AGENTS\.md$|[^/]*\.bat$|docker/|Dockerfile|docker-compose[^/]*\.yml$|netlify\.toml$)' | grep -v '^$' || true)
if [ -z "$relevantes" ]; then echo "[ERP] Solo cambió documentación / lanzadores / servidor propio: no se construye."; exit 0; fi
echo "[ERP] Hay cambios en la aplicación: se construye."; exit 1
