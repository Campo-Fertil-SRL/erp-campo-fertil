#!/bin/sh
# Backup automático de la base (servicio "backup" de docker-compose).
# - Hace un backup al arrancar si el último automático tiene más de BACKUP_CADA_HORAS, y después revisa cada hora.
#   Así funciona aunque la PC se apague de noche: el backup se hace apenas vuelve a estar prendida.
# - Verifica cada archivo (tamaño mínimo y marca "dump complete" de pg_dump); si falla, lo descarta y lo informa.
# - Conserva los últimos BACKUP_AUTO_CONSERVAR automáticos (nunca toca los manuales ni los previos a actualizar).
# - Si hay una carpeta de copia externa (BACKUP_COPIA_DIR, por ejemplo una carpeta de OneDrive o Google Drive),
#   deja allí también una copia del último backup.
# - Escribe el estado en /backups/estado-backup-automatico.txt (lo muestra el ERP en Configuración → Backups).
# Nunca borra la base ni restaura nada: solo lee (pg_dump) y escribe archivos de backup.
set -u
DIR="${BACKUP_DIR:-/backups}"
HOST="${BACKUP_PGHOST:-db}"
USUARIO="${BACKUP_PGUSER:-erp}"
BASE="${BACKUP_PGDATABASE:-erp}"
CADA_HORAS="${BACKUP_CADA_HORAS:-24}"
CONSERVAR="${BACKUP_AUTO_CONSERVAR:-14}"
COPIA="${BACKUP_COPIA_MONTAJE:-/copia}"
ESTADO="$DIR/estado-backup-automatico.txt"
export PGPASSWORD="${POSTGRES_PASSWORD}"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
estado() { # estado <ok|error> <archivo> <mensaje>
  printf 'resultado=%s\nfecha=%s\narchivo=%s\nmensaje=%s\ncada_horas=%s\nconservar=%s\ncopia_externa=%s\n' \
    "$1" "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$2" "$3" "$CADA_HORAS" "$CONSERVAR" "${BACKUP_COPIA_ACTIVA:-}" > "$ESTADO.tmp" && mv "$ESTADO.tmp" "$ESTADO"
}

ultimo_ok_hace_horas() { # horas desde el último backup automático válido (9999 si no hay)
  ult=$(ls -1t "$DIR"/erp_auto_*.sql 2>/dev/null | head -n 1)
  [ -z "$ult" ] && { echo 9999; return; }
  echo $(( ( $(date +%s) - $(stat -c %Y "$ult") ) / 3600 ))
}

hacer_backup() {
  nombre="erp_auto_$(date '+%Y-%m-%d_%H%M').sql"
  destino="$DIR/$nombre"
  log "Iniciando backup automático: $nombre"
  if ! pg_dump -h "$HOST" -U "$USUARIO" -d "$BASE" --no-owner --no-privileges -f "$destino.parcial" 2>/tmp/pg_dump.err; then
    rm -f "$destino.parcial"
    estado error "" "Falló pg_dump: $(head -c 300 /tmp/pg_dump.err | tr '\n' ' ')"; log "ERROR: $(cat /tmp/pg_dump.err)"; return 1
  fi
  if [ "$(stat -c %s "$destino.parcial")" -lt 1000 ] || ! tail -n 5 "$destino.parcial" | grep -q "dump complete"; then
    rm -f "$destino.parcial"
    estado error "" "El backup quedó incompleto y se descartó"; log "ERROR: backup incompleto"; return 1
  fi
  mv "$destino.parcial" "$destino"
  # Retención: solo los automáticos, siempre quedan los CONSERVAR más recientes
  ls -1t "$DIR"/erp_auto_*.sql 2>/dev/null | tail -n +"$((CONSERVAR + 1))" | while read -r viejo; do rm -f "$viejo"; log "Retención: eliminado $(basename "$viejo")"; done
  msg="Backup verificado ($(du -h "$destino" | cut -f1))"
  if [ -n "${BACKUP_COPIA_ACTIVA:-}" ] && [ -d "$COPIA" ]; then
    if cp "$destino" "$COPIA/$nombre.parcial" && mv "$COPIA/$nombre.parcial" "$COPIA/$nombre"; then
      ls -1t "$COPIA"/erp_auto_*.sql 2>/dev/null | tail -n +"$((CONSERVAR + 1))" | while read -r viejo; do rm -f "$viejo"; done
      msg="$msg; copiado a la carpeta externa"
    else
      msg="$msg; ATENCIÓN: no se pudo copiar a la carpeta externa"
    fi
  fi
  estado ok "$nombre" "$msg"; log "OK: $nombre - $msg"
}

log "Servicio de backup automático iniciado (cada $CADA_HORAS h, se conservan $CONSERVAR)."
until pg_isready -h "$HOST" -U "$USUARIO" -d "$BASE" -q; do sleep 5; done
while true; do
  if [ "$(ultimo_ok_hace_horas)" -ge "$CADA_HORAS" ]; then hacer_backup || true; fi
  [ -n "${BACKUP_UNA_VEZ:-}" ] && exit 0 # para pruebas
  sleep 3600
done
