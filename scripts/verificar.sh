#!/usr/bin/env bash
# FB-238: verificación local antes de subir (reemplaza correr todo en GitHub en cada cambio).
# Uso: TEST_DATABASE_URL=postgresql://usuario:clave@localhost:5432/erp_test npm run verificar
# La base de pruebas tiene que tener «test» en el nombre (nunca la real). Rápido: npm run verificar -- --rapido (sin build).
set -euo pipefail
cd "$(dirname "$0")/.."
inicio=$(date +%s)
paso() { printf '\n▶ %s\n' "$1"; }
[ -n "${TEST_DATABASE_URL:-}" ] || { echo "Falta TEST_DATABASE_URL (base de pruebas con «test» en el nombre)"; exit 1; }
export DATABASE_URL="$TEST_DATABASE_URL"
paso "Prisma generate";            npx prisma generate >/dev/null
paso "Tipos (tsc)";                npx tsc --noEmit
paso "Migraciones vs. schema";     npx prisma migrate deploy >/dev/null && npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script | grep -q "empty migration" || { echo "El schema tiene cambios sin migración"; exit 1; }
paso "Scripts del servidor (bash -n)"; for f in scripts/vps/*.sh scripts/db/*.sh scripts/*.sh; do bash -n "$f"; done
if command -v pwsh >/dev/null; then
  paso "Scripts de Windows (sintaxis)"
  pwsh -NoProfile -Command '$f=0; foreach($s in Get-ChildItem scripts/windows/*.ps1){$t=$null;$e=$null;[System.Management.Automation.Language.Parser]::ParseFile($s.FullName,[ref]$t,[ref]$e)|Out-Null; if($e.Count){$f++;$e|%{Write-Host "$($s.Name) L$($_.Extent.StartLineNumber): $($_.Message)"}}}; exit $f'
fi
paso "Pruebas (vitest)";           npx vitest run --reporter=dot
if [ "${1:-}" != "--rapido" ]; then paso "Build de producción"; npx next build >/dev/null; fi
printf '\n✔ Todo bien en %ss\n' "$(( $(date +%s) - inicio ))"
