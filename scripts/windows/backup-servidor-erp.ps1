# BACKUP DEL SERVIDOR (FB-125): hace un backup en el servidor del ERP (https://erp.campofertilsrl.com) y lo baja a
# esta PC (backups\servidor), así siempre hay una copia fuera del servidor. Solo LEE la base.
# Usa SSH con una llave propia de esta PC (%USERPROFILE%\.ssh\erp_servidor). La primera vez la crea y muestra un
# comando para pegar UNA vez en la consola del servidor (Hostinger → Consola web); después ya no pide nada.
# El servidor se puede cambiar con ERP_SERVIDOR=root@… en el .env de esta carpeta.
. (Join-Path $PSScriptRoot '_comun.ps1')
$log = Iniciar-Log 'backup-servidor'
Titulo 'BACKUP DEL SERVIDOR (erp.campofertilsrl.com)'
function Fin([int]$codigo) { [void](Mostrar-Resumen); Info "Registro detallado: $log"; Terminar-Log; Pausa; exit $codigo }

$e = Leer-Env
$servidor = $(if ($e['ERP_SERVIDOR']) { $e['ERP_SERVIDOR'] } else { 'root@erp.campofertilsrl.com' })
$dirDestino = Join-Path $script:DirBackups 'servidor'
if (-not (Test-Path $dirDestino)) { New-Item -ItemType Directory -Path $dirDestino | Out-Null }

Paso '1/4 Verificando SSH'
if (-not (Existe-Comando 'ssh') -or -not (Existe-Comando 'scp') -or -not (Existe-Comando 'ssh-keygen')) {
    ERR 'Falta el cliente SSH de Windows.'
    Info 'Instalalo en: Configuración → Aplicaciones → Características opcionales → Agregar → «Cliente OpenSSH». Después volvé a ERP.bat → 10.'
    Fin 1
}
$dirSsh = Join-Path $env:USERPROFILE '.ssh'
if (-not (Test-Path $dirSsh)) { New-Item -ItemType Directory -Path $dirSsh | Out-Null }
$llave = Join-Path $dirSsh 'erp_servidor'
if (-not (Test-Path $llave)) {
    # -N '""' = sin frase de paso (forma que entiende Windows PowerShell 5.1, el que usa ERP.bat)
    $r = Ejecutar 'ssh-keygen' @('-t', 'ed25519', '-q', '-N', '""', '-C', "erp-pc-$env:COMPUTERNAME", '-f', $llave)
    if ($r.Codigo -ne 0 -or -not (Test-Path $llave)) { ERR "No se pudo crear la llave SSH: $($r.Salida)"; Fin 1 }
    OK 'Llave de esta PC creada'
}
$opts = @('-i', $llave, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=20')
function Probar { return (Ejecutar 'ssh' ($opts + @($servidor, 'echo erp-ok'))).Salida -match 'erp-ok' }

Paso '2/4 Conectando con el servidor'
if (-not (Probar)) {
    $pub = (Get-Content "$llave.pub" -Raw).Trim()
    # El «x;» del principio y el «#» del final esquivan las marcas que agrega la consola web de Hostinger al pegar
    $comando = "x; mkdir -p ~/.ssh && echo '$pub' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys && echo LISTO #"
    try { Set-Clipboard -Value $comando } catch { }
    ADV 'Esta PC todavía no tiene permiso para conectarse al servidor (se hace una sola vez).'
    Write-Host ''
    Write-Host '  1) Entrá a Hostinger → VPS → «Consola web».' -ForegroundColor White
    Write-Host '  2) Pegá este comando (ya quedó copiado) y apretá Enter; tiene que decir LISTO:' -ForegroundColor White
    Write-Host ''
    Write-Host "     $comando" -ForegroundColor Yellow
    Write-Host ''
    Read-Host '  3) Cuando diga LISTO, volvé acá y presioná ENTER' | Out-Null
    if (-not (Probar)) { ERR "No se pudo conectar con $servidor. Revisá que el comando haya dicho LISTO y volvé a intentar."; Fin 1 }
}
OK "Conectado con $servidor"

Paso '3/4 Haciendo el backup en el servidor'
$r = Ejecutar 'ssh' ($opts + @($servidor, 'cd /opt/erp && bash scripts/db/backup-db.sh erp_pc')) -Mostrar
$ruta = [regex]::Match($r.Salida, 'backups/erp_pc_[0-9_-]+\.sql').Value
if ($r.Codigo -ne 0 -or -not $ruta) { ERR 'El servidor no pudo hacer el backup.'; Fin 1 }
OK "Backup hecho en el servidor: $ruta"

Paso '4/4 Bajándolo a esta PC'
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
