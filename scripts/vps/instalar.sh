#!/usr/bin/env bash
# Instalación del ERP en un VPS con Ubuntu (FB-108): Docker, firewall, .env con contraseñas aleatorias y arranque con
# HTTPS automático (Caddy). Se puede volver a correr: no pisa un .env existente ni toca los datos.
# Uso (como root, dentro de la carpeta del proyecto):  bash scripts/vps/instalar.sh [dominio]
#   Sin dominio se usa <ip>.sslip.io (dirección de prueba que apunta sola a la IP del servidor, con HTTPS).
set -euo pipefail
cd "$(dirname "$0")/../.."
[ "$(id -u)" = "0" ] || { echo "[ERP] Corré este script como root." >&2; exit 1; }

echo "[ERP] 1/5 Docker"
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker >/dev/null 2>&1 || true

echo "[ERP] 2/5 Firewall (solo SSH, http y https)"
if command -v ufw >/dev/null; then
  ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
fi

echo "[ERP] 3/5 Configuración (.env)"
ip=$(curl -fsS --max-time 10 https://api.ipify.org || hostname -I | awk '{print $1}')
dominio="${1:-$(echo "$ip" | tr . -).sslip.io}"
clave() { openssl rand -base64 33 | tr -dc 'A-Za-z0-9' | head -c 28; }
nuevo=0
if [ ! -f .env ]; then
  nuevo=1
  cat > .env <<ENV
# Generado por scripts/vps/instalar.sh el $(date +%F). NO se sube a GitHub.
POSTGRES_PASSWORD=$(clave)
SEED_ADMIN_EMAIL=admin@erp.local
SEED_ADMIN_PASSWORD=$(clave)
APP_ENV=Producción
ERP_DOMINIO=$dominio
DB_POOL_MAX=10
BACKUP_RETENCION_DIAS=30
BACKUP_CADA_HORAS=24
BACKUP_AUTO_CONSERVAR=14
STORAGE_DRIVER=local
ENV
  chmod 600 .env
elif [ -n "${1:-}" ]; then
  # Cambio de dominio sobre una instalación existente
  if grep -q '^ERP_DOMINIO=' .env; then sed -i "s|^ERP_DOMINIO=.*|ERP_DOMINIO=$dominio|" .env; else echo "ERP_DOMINIO=$dominio" >> .env; fi
fi
mkdir -p backups
dominio=$(grep '^ERP_DOMINIO=' .env | cut -d= -f2-)

echo "[ERP] 4/5 Construyendo e iniciando (la primera vez tarda unos minutos)"
docker compose -f docker-compose.yml -f docker-compose.production.yml up -d --build

echo "[ERP] 5/5 Esperando que responda…"
estado=""
for i in $(seq 90); do
  estado=$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q app)" 2>/dev/null || true)
  [ "$estado" = "healthy" ] && break
  sleep 5
done
[ "$estado" = "healthy" ] || echo "[ERP] AVISO: la app todavía no responde (estado: ${estado:-desconocido}). Mirá: docker compose logs app --tail 50"
echo
echo "================================================================"
echo " ERP instalado: https://$dominio"
if [ "$nuevo" = "1" ]; then
  echo " Usuario administrador inicial: $(grep '^SEED_ADMIN_EMAIL=' .env | cut -d= -f2-)"
  echo " Contraseña inicial:            $(grep '^SEED_ADMIN_PASSWORD=' .env | cut -d= -f2-)"
  echo " (anotala en un lugar seguro; si después traés los datos de Neon, valen los usuarios de siempre)"
fi
echo "================================================================"
