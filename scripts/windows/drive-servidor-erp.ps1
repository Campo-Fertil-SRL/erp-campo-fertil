# BACKUP DIARIO A GOOGLE DRIVE (FB-126): conecta el servidor del ERP con tu Google Drive (una sola vez) y deja
# programado que todas las noches suba solo un backup a la carpeta «Backups ERP» de tu Drive (se conservan 30 días).
# Pasos: conexión con el servidor (ver _servidor.ps1) → instala rclone en el servidor → rclone en esta PC abre el
# navegador para que inicies sesión en Google y permitas el acceso (solo a los archivos que crea el ERP) → ese permiso
# se le pasa al servidor por SSH → programa y hace la primera subida.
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
    # El permiso de Google se pide en ESTA PC con rclone (abre el navegador solo) y después se le pasa al servidor:
    # no hacen falta túneles ni enlaces a mano. rclone para Windows se descarga una vez en %LOCALAPPDATA%\erp-rclone.
    $dirRclone = Join-Path $env:LOCALAPPDATA 'erp-rclone'
    $rclone = Get-ChildItem $dirRclone -Recurse -Filter 'rclone.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $rclone) {
        Info 'Descargando rclone para Windows (una sola vez)…'
        try {
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            if (-not (Test-Path $dirRclone)) { New-Item -ItemType Directory -Path $dirRclone | Out-Null }
            $zip = Join-Path $dirRclone 'rclone.zip'
            Invoke-WebRequest -UseBasicParsing -Uri 'https://downloads.rclone.org/v1.68.2/rclone-v1.68.2-windows-amd64.zip' -OutFile $zip
            Expand-Archive -Path $zip -DestinationPath $dirRclone -Force
            Remove-Item $zip -Force
        } catch { ERR "No se pudo descargar rclone: $($_.Exception.Message)"; Fin 1 }
        $rclone = Get-ChildItem $dirRclone -Recurse -Filter 'rclone.exe' | Select-Object -First 1
        if (-not $rclone) { ERR 'No se encontró rclone.exe después de descargarlo.'; Fin 1 }
    }
    # rclone usa el puerto 53682 de esta PC: se cierran restos de intentos anteriores (túneles ssh o rclone esperando)
    Get-CimInstance Win32_Process -Filter "Name='ssh.exe' OR Name='rclone.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match '53682|authorize' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    try { Get-NetTCPConnection -LocalPort 53682 -State Listen -ErrorAction Stop | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.Name -in @('ssh', 'rclone')) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } } } catch { }
    Start-Sleep -Seconds 1
    Write-Host ''
    Write-Host '  Se abre el navegador: iniciá sesión con la cuenta de Google donde querés los backups y tocá «Permitir».' -ForegroundColor White
    Write-Host '  Cuando diga «Success!», volvé a esta ventana (sigue sola).' -ForegroundColor White
    Write-Host ''
    # «eyJzY29wZSI6ImRyaXZlLmZpbGUifQ» = {"scope":"drive.file"}: acceso solo a los archivos que crea el ERP
    $r = Ejecutar $rclone.FullName @('authorize', 'drive', 'eyJzY29wZSI6ImRyaXZlLmZpbGUifQ')
    # rclone entrega el permiso entre «--->» y «<---End paste»: como JSON, o (versiones nuevas) en base64 con el JSON adentro
    $token = $null
    $bloque = [regex]::Match($r.Salida, '--->\s*(.+?)\s*<---', 'Singleline').Groups[1].Value.Trim()
    if ($bloque.StartsWith('{')) { $token = $bloque }
    elseif ($bloque) {
        try {
            $b = $bloque.Replace('-', '+').Replace('_', '/'); while ($b.Length % 4) { $b += '=' }
            $json = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b))
            $o = $json | ConvertFrom-Json
            $token = $(if ($o.token) { [string]$o.token } elseif ($o.access_token) { $json } else { $null })
        } catch { $token = $null }
    }
    if ($token -and $token -notmatch 'access_token') { $token = $null }
    if (-not $token) { ERR 'No llegó el permiso de Google (¿se cerró el navegador sin tocar «Permitir»?). Volvé a intentar con ERP.bat → 14.'; Info $r.Salida; Fin 1 }
    # Se pasa al servidor en base64 (sin comillas ni espacios que se rompan en el camino)
    $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($token.Trim()))
    [void](Remoto "rclone config delete gdrive 2>/dev/null; t=`$(echo $b64 | base64 -d); rclone config create gdrive drive scope=drive.file config_change_team_drive=false token=`$t --non-interactive >/dev/null 2>&1; true")
    $listo = (Remoto "rclone lsd gdrive: --max-depth 1 >/dev/null 2>&1 && echo si").Salida -match 'si'
    if (-not $listo) { ERR 'El servidor no pudo usar el permiso de Google. Volvé a intentar con ERP.bat → 14.'; Fin 1 }
    OK 'Google Drive conectado'
}

Paso '4/4 Programando el backup diario y haciendo la primera subida'
$r = Remoto 'cd /opt/erp && bash scripts/vps/drive-activar.sh' -Mostrar
if ($r.Codigo -ne 0 -or $r.Salida -notmatch 'Backup subido a Google Drive') { ERR 'No se pudo subir el primer backup a Drive.'; Fin 1 }
OK 'Listo: todas las noches (00:30) el servidor sube un backup a tu Google Drive → carpeta «Backups ERP» (se conservan 30 días).'
Fin 0
