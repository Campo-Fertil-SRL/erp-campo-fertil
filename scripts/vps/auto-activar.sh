#!/usr/bin/env bash
# Activa la actualización automática (FB-137): cada 5 minutos el servidor mira si hay una versión nueva publicada y,
# si la hay, hace backup (servidor + Google Drive) y actualiza. Para desactivarla: rm /etc/cron.d/erp-actualizar
set -euo pipefail
cd "$(dirname "$0")/../.."
cat > /etc/cron.d/erp-actualizar <<CRON
# Actualización automática del ERP con backup previo (scripts/vps/auto-actualizar.sh)
*/5 * * * * root /bin/bash $(pwd)/scripts/vps/auto-actualizar.sh >> /var/log/erp-actualizar.log 2>&1
CRON
chmod 644 /etc/cron.d/erp-actualizar
echo "[ERP] Actualización automática activada: cada vez que se publique una versión, el servidor hace el backup y se actualiza solo (en menos de 10 minutos)."
