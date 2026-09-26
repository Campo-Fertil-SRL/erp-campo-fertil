# PREPARAR ERP: revisa la PC e instala lo que falte (Git y Docker Desktop) de forma automática.
# Solo pide permisos de administrador para instalar programas. No cambia políticas globales de Windows.
. (Join-Path $PSScriptRoot '_comun.ps1')
$log = Iniciar-Log 'preparar'
Titulo 'PREPARAR ERP (revisión del entorno)'
$reiniciar = $false

function Refrescar-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }

function Instalar-Winget([string]$id, [string]$nombre) {
    if (-not (Existe-Comando 'winget')) { Info "Esta PC no tiene 'winget': se usa la descarga directa de $nombre."; return $false }
    Info "Instalando $nombre con winget (Windows puede pedir permiso de administrador: aceptá)..."
    try {
        $p = Start-Process winget -ArgumentList @('install', '--id', $id, '-e', '--silent', '--accept-package-agreements', '--accept-source-agreements') -Verb RunAs -Wait -PassThru
        Info "winget terminó con código $($p.ExitCode)"
    } catch { Info "No se pudo ejecutar winget: $($_.Exception.Message)"; return $false }
    Refrescar-Path
    return $true
}

function Instalar-DockerDirecto {
    $destino = Join-Path $env:TEMP 'DockerDesktopInstaller.exe'
    Info 'Descargando Docker Desktop desde docker.com (unos 600 MB, puede tardar)...'
    try { Invoke-WebRequest -Uri 'https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe' -OutFile $destino -UseBasicParsing }
    catch { ERR "No se pudo descargar Docker Desktop: $($_.Exception.Message)"; return $false }
    Info 'Instalando Docker Desktop (Windows pedirá permiso de administrador: aceptá)...'
    try {
        $p = Start-Process $destino -ArgumentList @('install', '--quiet', '--accept-license') -Verb RunAs -Wait -PassThru
        Info "El instalador terminó con código $($p.ExitCode)"
    } catch { ERR "No se pudo ejecutar el instalador: $($_.Exception.Message)"; return $false }
    return $true
}

function Instalar-GitDirecto {
    try {
        $rel = Invoke-RestMethod -Uri 'https://api.github.com/repos/git-for-windows/git/releases/latest' -UseBasicParsing
        $asset = $rel.assets | Where-Object { $_.name -match '^Git-.*-64-bit\.exe$' } | Select-Object -First 1
        if (-not $asset) { ERR 'No se encontró el instalador de Git.'; return $false }
        $destino = Join-Path $env:TEMP $asset.name
        Info "Descargando $($asset.name)..."
        Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $destino -UseBasicParsing
        $p = Start-Process $destino -ArgumentList @('/VERYSILENT', '/NORESTART', '/SUPPRESSMSGBOXES') -Verb RunAs -Wait -PassThru
        Info "El instalador de Git terminó con código $($p.ExitCode)"
        Refrescar-Path
        return $true
    } catch { ERR "No se pudo instalar Git automáticamente: $($_.Exception.Message)"; return $false }
}

Paso 'Sistema'
$os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
if ($os) {
    if ([int]$os.BuildNumber -ge 19041) { OK "$($os.Caption) (compilación $($os.BuildNumber))" }
    else { ERR "Windows demasiado antiguo para Docker Desktop (compilación $($os.BuildNumber); se necesita Windows 10 2004 o posterior)." }
}
OK "PowerShell $($PSVersionTable.PSVersion)"
$mem = [Math]::Round((Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue).TotalPhysicalMemory / 1GB)
if ($mem -and $mem -lt 6) { ADV "La PC tiene $mem GB de RAM; Docker funciona mejor con 8 GB o más." }

Paso 'Git'
if (Existe-Comando 'git') { OK ('Git instalado: ' + (Ejecutar 'git' @('--version')).Salida.Trim()) }
else {
    if (-not (Instalar-Winget 'Git.Git' 'Git') -or -not (Existe-Comando 'git')) { [void](Instalar-GitDirecto) }
    if (Existe-Comando 'git') { OK 'Git instalado' } else { ERR 'Git no quedó instalado (ACTUALIZAR ERP lo necesita). El resto del ERP funciona igual.' }
}

Paso 'Docker Desktop'
$marcaReinstalar = Join-Path $script:Raiz '.docker-reinstalar'
if ((Docker-Instalado) -and -not (Ruta-DockerDesktop) -and -not (Docker-Funcionando)) {
    ADV "Se encontró el comando docker ($(Ruta-DockerCli)) pero no el programa Docker Desktop: se reinstala."
    [void](Instalar-Winget 'Docker.DockerDesktop' 'Docker Desktop')
    if (-not (Ruta-DockerDesktop)) { [void](Instalar-DockerDirecto) }
    if (Ruta-DockerDesktop) { OK "Docker Desktop instalado en $(Split-Path (Ruta-DockerDesktop) -Parent)"; $reiniciar = $true; Remove-Item $marcaReinstalar -ErrorAction SilentlyContinue }
    else { ERR 'Docker Desktop no quedó instalado. Mandá el archivo más reciente de la carpeta "logs".' }
} elseif ((Docker-Instalado) -or (Ruta-DockerDesktop)) {
    OK ('Docker Desktop instalado' + $(if (Ruta-DockerDesktop) { " en $(Split-Path (Ruta-DockerDesktop) -Parent)" } else { '' }))
} else {
    $wsl = Ejecutar 'wsl' @('--status')
    if ($wsl.Codigo -ne 0) {
        Info 'Habilitando WSL2 (requisito de Docker)...'
        $p = Start-Process wsl -ArgumentList @('--install', '--no-distribution') -Verb RunAs -Wait -PassThru
        if ($p.ExitCode -eq 0) { OK 'WSL2 habilitado'; $reiniciar = $true } else { ADV 'No se pudo habilitar WSL2 automáticamente; el instalador de Docker lo intentará.' }
    }
    [void](Instalar-Winget 'Docker.DockerDesktop' 'Docker Desktop')
    if (-not (Docker-Instalado) -and -not (Ruta-DockerDesktop)) { [void](Instalar-DockerDirecto) }
    $marcaReinstalar = Join-Path $script:Raiz '.docker-reinstalar'
if ((Docker-Instalado) -and -not (Ruta-DockerDesktop) -and -not (Docker-Funcionando)) {
    ADV "Se encontró el comando docker ($(Ruta-DockerCli)) pero no el programa Docker Desktop: se reinstala."
    [void](Instalar-Winget 'Docker.DockerDesktop' 'Docker Desktop')
    if (-not (Ruta-DockerDesktop)) { [void](Instalar-DockerDirecto) }
    if (Ruta-DockerDesktop) { OK "Docker Desktop instalado en $(Split-Path (Ruta-DockerDesktop) -Parent)"; $reiniciar = $true; Remove-Item $marcaReinstalar -ErrorAction SilentlyContinue }
    else { ERR 'Docker Desktop no quedó instalado. Mandá el archivo más reciente de la carpeta "logs".' }
} elseif ((Docker-Instalado) -or (Ruta-DockerDesktop)) { OK 'Docker Desktop instalado'; $reiniciar = $true }
    else { ERR 'Docker Desktop no quedó instalado. Mandá el archivo más reciente de la carpeta "logs".' }
}
if (-not $reiniciar -and (Docker-Instalado)) {
    if (Asegurar-Docker) {
        $cv = Compose @('version', '--short')
        if ($cv.Codigo -eq 0) { OK "Docker Compose $($cv.Salida.Trim())" } else { ERR 'Docker Compose no está disponible (actualizá Docker Desktop).' }
    }
}

Paso 'Proyecto'
foreach ($a in @('docker-compose.yml', 'Dockerfile', '.env.example', 'package.json', (Join-Path 'prisma' 'schema.prisma'))) {
    if (Test-Path (Join-Path $script:Raiz $a)) { } else { ERR "Falta el archivo $($a): la carpeta del proyecto está incompleta." }
}
OK "Carpeta del proyecto: $script:Raiz"
if ($script:Raiz -match '\s') { Info '(La ruta contiene espacios: está contemplado.)' }
if ((Existe-Comando 'git') -and -not (Test-Path (Join-Path $script:Raiz '.git'))) {
    Info 'Conectando esta carpeta con el repositorio para poder actualizar (puede abrirse el navegador para iniciar sesión en GitHub)...'
    [void](Ejecutar 'git' @('init', '-q'))
    [void](Ejecutar 'git' @('remote', 'add', 'origin', $script:RepoUrl))
    $f = Ejecutar 'git' @('fetch', 'origin', 'main')
    if ($f.Codigo -eq 0) {
        [void](Ejecutar 'git' @('reset', '-q', 'origin/main'))
        [void](Ejecutar 'git' @('branch', '-q', '-M', 'main'))
        [void](Ejecutar 'git' @('branch', '-q', '--set-upstream-to=origin/main', 'main'))
        OK 'Carpeta conectada al repositorio (ACTUALIZAR ERP ya funciona)'
    } else { ADV 'No se pudo conectar con GitHub todavía; ACTUALIZAR ERP lo necesitará. Se reintenta la próxima vez.'; Remove-Item -Recurse -Force (Join-Path $script:Raiz '.git') -ErrorAction SilentlyContinue }
} elseif (Test-Path (Join-Path $script:Raiz '.git')) { OK 'Conectada al repositorio de GitHub' }
[void](Asegurar-Env)
$p = Puerto-ERP
if ((Docker-Instalado) -and (Docker-Funcionando) -and (Estado-Contenedor 'app').Estado -eq 'running') { OK "ERP en marcha en el puerto $p" }
elseif (Puerto-Ocupado $p) { ADV "El puerto $p está ocupado por otro programa (INICIAR ERP elegirá otro automáticamente)." }
else { OK "Puerto $p libre" }
$libreGB = [Math]::Round((Get-Item $script:Raiz).PSDrive.Free / 1GB, 1)
if ($libreGB -lt 10) { ADV "Espacio libre: $libreGB GB (se recomiendan al menos 10 GB)" } else { OK "Espacio libre: $libreGB GB" }

Paso 'Accesos directos'
try {
    $escritorio = [Environment]::GetFolderPath('Desktop')
    $sh = New-Object -ComObject WScript.Shell
    foreach ($a in @(@('ERP - Menú', 'ERP.bat'), @('ERP - Iniciar', 'INICIAR ERP.bat'))) {
        $lnk = $sh.CreateShortcut((Join-Path $escritorio "$($a[0]).lnk"))
        $lnk.TargetPath = Join-Path $script:Raiz $a[1]
        $lnk.WorkingDirectory = $script:Raiz
        $lnk.Save()
    }
    OK 'Accesos directos creados en el Escritorio: "ERP - Menú" y "ERP - Iniciar"'
} catch { ADV 'No se pudieron crear los accesos directos en el Escritorio.' }

$e = Mostrar-Resumen
if ($reiniciar) {
    Write-Host ''
    Write-Host '  ÚNICA ACCIÓN NECESARIA: reiniciá la PC para terminar la instalación de Docker.' -ForegroundColor Yellow
    Write-Host '  Después, abrí "ERP - Iniciar" en el Escritorio. Si Docker Desktop muestra sus términos, aceptalos.' -ForegroundColor Yellow
}
Terminar-Log
Pausa
exit $e
