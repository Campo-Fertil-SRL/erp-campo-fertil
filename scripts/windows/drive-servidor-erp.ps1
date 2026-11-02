# BACKUP DIARIO A GOOGLE DRIVE (FB-126): conecta el servidor del ERP con tu Google Drive (una sola vez) y deja
# programado que todas las noches suba solo un backup a la carpeta «Backups ERP» de tu Drive (se conservan 30 días).
# Pasos: conexión con el servidor (ver _servidor.ps1) → instala rclone en el servidor → abre el navegador para que
# inicies sesión en Google y permitas el acceso (solo a los archivos que crea el ERP) → programa y hace la primera subida.
# El inicio de sesión de Google viaja por un túnel SSH a esta PC: no hace falta abrir puertos en el servidor.
. (Join-Path $PSScriptRoot '_comun.ps1')
. (Join-Path $PSScriptRoot '_servidor.ps1')
$log = Iniciar-Log 'drive-servidor'
Titulo 'BACKUP DIARIO DEL SERVIDOR A GOOGLE DRIVE'
function Fin([int]$codigo) { [void](Mostrar-Resumen); Info "Registro detallado: $log"; Terminar-Log; Pausa; exit $codigo }
function Remoto([string]$cmd, [switch]$Mostrar) { return Ejecutar 'ssh' ($script:OptsSsh + @($script:Servidor, $cmd)) -Mostrar:$Mostrar }

Paso '1/4 Conectando con el servidor'
if (-not (Conectar-Servidor)) { Fin 1 }

Paso '2/4 Preparando el servidor'
$r = Remoto 'cd /opt/erp && git pull -q && (command -v rclone >/dev/null || (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq rclone >/dev/null)) && rclone version | head -1' -Mostrar
if ($r.Codigo -ne 0) { ERR 'No se pudo preparar el servidor.'; Fin 1 }
OK 'Servidor listo'

Paso '3/4 Conectando con tu Google Drive'
# Conectado = el Drive responde (un intento anterior a medias deja el remoto creado pero sin permiso)
$yaConectado = (Remoto "rclone lsd gdrive: --max-depth 1 >/dev/null 2>&1 && echo si").Salida -match 'si'
$reconectar = $false
if ($yaConectado) {
    Info 'El servidor ya está conectado con un Google Drive.'
    $reconectar = (Read-Host '  ¿Conectarlo de nuevo con otra cuenta? (escribí SI para cambiarla, o ENTER para seguir con la misma)') -ceq 'SI'
}
if (-not $yaConectado -or $reconectar) {
    [void](Remoto "rclone config delete gdrive 2>/dev/null; rm -f /tmp/erp-rclone.log")
    # Túnel: el navegador de esta PC habla con el servidor por SSH (puerto 53682, solo en esta PC)
    $argsTunel = @('-N', '-L', '53682:127.0.0.1:53682', '-i', ('"{0}"' -f $script:Llave), '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ExitOnForwardFailure=yes', $script:Servidor)
    $tunel = Start-Process 'ssh' -ArgumentList $argsTunel -PassThru -WindowStyle Hidden
    try {
        # rclone espera el permiso de Google en el servidor (en segundo plano) con acceso solo a lo que crea el ERP
        [void](Remoto "setsid nohup rclone config create gdrive drive scope=drive.file config_change_team_drive=false < /dev/null > /tmp/erp-rclone.log 2>&1 &")
        $url = $null
        for ($i = 0; $i -lt 30 -and -not $url; $i++) {
            Start-Sleep -Seconds 2
            $url = [regex]::Match((Remoto 'cat /tmp/erp-rclone.log 2>/dev/null').Salida, 'http://127\.0\.0\.1:53682/auth\?state=[A-Za-z0-9_-]+').Value
        }
        if (-not $url) { ERR 'El servidor no generó el enlace de Google.'; Info (Remoto 'tail -5 /tmp/erp-rclone.log').Salida; Fin 1 }
        Write-Host ''
        Write-Host '  Se abre el navegador: iniciá sesión con la cuenta de Google donde querés los backups y tocá «Permitir».' -ForegroundColor White
        Write-Host "  Si no se abre solo, copiá este enlace en el navegador: $url" -ForegroundColor Yellow
        Start-Process $url
        $listo = $false
        for ($i = 0; $i -lt 100 -and -not $listo; $i++) {  # hasta ~5 minutos
            Start-Sleep -Seconds 3
            $listo = (Remoto "rclone lsd gdrive: --max-depth 1 >/dev/null 2>&1 && echo si").Salida -match 'si'
        }
        if (-not $listo) { ERR 'No llegó el permiso de Google (¿se cerró el navegador sin tocar «Permitir»?). Volvé a intentar con ERP.bat → 14.'; Fin 1 }
        OK 'Google Drive conectado'
    } finally {
        if ($tunel -and -not $tunel.HasExited) { Stop-Process -Id $tunel.Id -Force -ErrorAction SilentlyContinue }
    }
}

Paso '4/4 Programando el backup diario y haciendo la primera subida'
$r = Remoto 'cd /opt/erp && bash scripts/vps/drive-activar.sh' -Mostrar
if ($r.Codigo -ne 0 -or $r.Salida -notmatch 'Backup subido a Google Drive') { ERR 'No se pudo subir el primer backup a Drive.'; Fin 1 }
OK 'Listo: todas las noches (00:30) el servidor sube un backup a tu Google Drive → carpeta «Backups ERP» (se conservan 30 días).'
Fin 0
