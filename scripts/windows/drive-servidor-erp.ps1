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
    # Restos de un intento anterior: un túnel viejo en esta PC o un rclone esperando en el servidor
    Get-CimInstance Win32_Process -Filter "Name='ssh.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match '53682' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    [void](Remoto "pkill -f 'rclone config creat[e] gdrive' 2>/dev/null; rclone config delete gdrive 2>/dev/null; true")
    Write-Host ''
    Write-Host '  Ahora aparece un enlace que empieza con http://127.0.0.1:53682/auth…' -ForegroundColor White
    Write-Host '  Abrilo: Ctrl + clic sobre el enlace (o copialo y pegalo en el navegador).' -ForegroundColor White
    Write-Host '  Iniciá sesión con la cuenta de Google donde querés los backups y tocá «Permitir».' -ForegroundColor White
    Write-Host '  Cuando el navegador diga «Success», esta ventana sigue sola.' -ForegroundColor White
    Write-Host ''
    # Una sola conexión: el túnel (el navegador de esta PC habla con el servidor por el puerto 53682) y rclone
    # esperando el permiso de Google (acceso solo a lo que crea el ERP). Se ve todo en esta ventana.
    & ssh -t -i $script:Llave -o StrictHostKeyChecking=accept-new -o ExitOnForwardFailure=yes -L 53682:127.0.0.1:53682 $script:Servidor 'rclone config create gdrive drive scope=drive.file config_is_local=true config_change_team_drive=false'
    $listo = (Remoto "rclone lsd gdrive: --max-depth 1 >/dev/null 2>&1 && echo si").Salida -match 'si'
    if (-not $listo) { ERR 'No quedó conectado Google Drive (¿se cerró el navegador sin tocar «Permitir»?). Volvé a intentar con ERP.bat → 14.'; Fin 1 }
    OK 'Google Drive conectado'
}

Paso '4/4 Programando el backup diario y haciendo la primera subida'
$r = Remoto 'cd /opt/erp && bash scripts/vps/drive-activar.sh' -Mostrar
if ($r.Codigo -ne 0 -or $r.Salida -notmatch 'Backup subido a Google Drive') { ERR 'No se pudo subir el primer backup a Drive.'; Fin 1 }
OK 'Listo: todas las noches (00:30) el servidor sube un backup a tu Google Drive → carpeta «Backups ERP» (se conservan 30 días).'
Fin 0
