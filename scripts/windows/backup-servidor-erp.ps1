# BACKUP DEL SERVIDOR (FB-125): hace un backup en el servidor del ERP (https://erp.campofertilsrl.com) y lo baja a
# esta PC (backups\servidor), así siempre hay una copia fuera del servidor. Solo LEE la base.
# Conexión por SSH: ver _servidor.ps1 (la primera vez se autoriza la PC pegando un comando en la consola del servidor).
. (Join-Path $PSScriptRoot '_comun.ps1')
. (Join-Path $PSScriptRoot '_servidor.ps1')
$log = Iniciar-Log 'backup-servidor'
Titulo 'BACKUP DEL SERVIDOR (erp.campofertilsrl.com)'
function Fin([int]$codigo) { [void](Mostrar-Resumen); Info "Registro detallado: $log"; Terminar-Log; Pausa; exit $codigo }

$dirDestino = Join-Path $script:DirBackups 'servidor'
if (-not (Test-Path $dirDestino)) { New-Item -ItemType Directory -Path $dirDestino | Out-Null }
$e = $script:EnvPc
$servidor = $script:Servidor
$opts = $script:OptsSsh

Paso '1/3 Conectando con el servidor'
if (-not (Conectar-Servidor)) { Fin 1 }

Paso '2/3 Haciendo el backup en el servidor'
$r = Ejecutar 'ssh' ($opts + @($servidor, 'cd /opt/erp && bash scripts/db/backup-db.sh erp_pc')) -Mostrar
$ruta = [regex]::Match($r.Salida, 'backups/erp_pc_[0-9_-]+\.sql').Value
if ($r.Codigo -ne 0 -or -not $ruta) { ERR 'El servidor no pudo hacer el backup.'; Fin 1 }
OK "Backup hecho en el servidor: $ruta"

Paso '3/3 Bajándolo a esta PC'
$nombre = Split-Path $ruta -Leaf
$local = Join-Path $dirDestino $nombre
$r = Ejecutar 'scp' ($opts + @("${servidor}:/opt/erp/$ruta", $local))
$cola = $(if (Test-Path $local) { Get-Content $local -Tail 5 -ErrorAction SilentlyContinue | Out-String } else { '' })
if ($r.Codigo -ne 0 -or $cola -notmatch 'dump complete') { ERR "No se pudo bajar el backup completo: $($r.Salida)"; if (Test-Path $local) { Remove-Item $local -Force }; Fin 1 }
OK ("Backup guardado en esta PC: backups\servidor\{0} ({1})" -f $nombre, (Tamano (Get-Item $local).Length))
# Copia extra opcional (ej. carpeta de Google Drive u OneDrive), la misma que usa el backup automático local
if ($e['BACKUP_COPIA_DIR'] -and (Test-Path $e['BACKUP_COPIA_DIR'])) {
    try { Copy-Item $local (Join-Path $e['BACKUP_COPIA_DIR'] $nombre) -Force; OK "Copia también en $($e['BACKUP_COPIA_DIR'])" } catch { ADV "No se pudo copiar a $($e['BACKUP_COPIA_DIR'])" }
}
# En esta PC se conservan los últimos 30; en el servidor, los últimos 3 de estos (los automáticos diarios siguen aparte)
Get-ChildItem $dirDestino -Filter 'erp_pc_*.sql' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 30 | Remove-Item -Force -ErrorAction SilentlyContinue
[void](Ejecutar 'ssh' ($opts + @($servidor, 'ls -1t /opt/erp/backups/erp_pc_*.sql 2>/dev/null | tail -n +4 | xargs -r rm -f')))
Info "Carpeta: $dirDestino"
Fin 0
