# Funciones comunes de los scripts del ERP (se cargan con ". _comun.ps1").
# Compatible con Windows PowerShell 5.1 y PowerShell 7. No modifica configuración global de Windows.

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$script:Raiz = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$script:DirBackups = Join-Path $script:Raiz 'backups'
$script:DirLogs = Join-Path $script:Raiz 'logs'
$script:ArchivoEnv = Join-Path $script:Raiz '.env'
$script:RepoUrl = 'https://github.com/andylema10-svg/erp-agro-transporte.git'
$script:Resumen = New-Object System.Collections.ArrayList
Set-Location $script:Raiz
foreach ($d in @($script:DirBackups, $script:DirLogs)) { if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d | Out-Null } }

function Iniciar-Log([string]$nombre) {
    $archivo = Join-Path $script:DirLogs ("{0}_{1}.log" -f $nombre, (Get-Date -Format 'yyyy-MM-dd_HHmmss'))
    try { Start-Transcript -Path $archivo -Append | Out-Null } catch { }
    # Conserva solo los últimos 60 logs
    Get-ChildItem $script:DirLogs -Filter '*.log' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 60 | Remove-Item -Force -ErrorAction SilentlyContinue
    return $archivo
}
function Terminar-Log { try { Stop-Transcript | Out-Null } catch { } }

function Titulo([string]$t) {
    Write-Host ''
    Write-Host ('=' * 60) -ForegroundColor DarkGreen
    Write-Host ("  $t") -ForegroundColor Green
    Write-Host ('=' * 60) -ForegroundColor DarkGreen
}
function Paso([string]$t) { Write-Host ''; Write-Host ">> $t" -ForegroundColor Cyan }
function OK([string]$t) { Write-Host "  [OK]          $t" -ForegroundColor Green; [void]$script:Resumen.Add(@('OK', $t)) }
function ADV([string]$t) { Write-Host "  [ADVERTENCIA] $t" -ForegroundColor Yellow; [void]$script:Resumen.Add(@('ADVERTENCIA', $t)) }
function ERR([string]$t) { Write-Host "  [ERROR]       $t" -ForegroundColor Red; [void]$script:Resumen.Add(@('ERROR', $t)) }
function Info([string]$t) { Write-Host "  $t" -ForegroundColor Gray }

function Mostrar-Resumen {
    $e = @($script:Resumen | Where-Object { $_[0] -eq 'ERROR' }).Count
    $a = @($script:Resumen | Where-Object { $_[0] -eq 'ADVERTENCIA' }).Count
    Write-Host ''
    if ($e -gt 0) { Write-Host "RESULTADO: $e error(es), $a advertencia(s)." -ForegroundColor Red }
    elseif ($a -gt 0) { Write-Host "RESULTADO: funcionando, con $a advertencia(s)." -ForegroundColor Yellow }
    else { Write-Host 'RESULTADO: todo correcto.' -ForegroundColor Green }
    return $e
}

function Pausa { if ($env:ERP_SIN_PAUSA -ne '1') { Write-Host ''; Read-Host 'Presioná ENTER para cerrar' | Out-Null } }

# Ejecuta un programa externo; devuelve @{Codigo; Salida}. Nunca lanza excepción.
function Ejecutar([string]$exe, [string[]]$argumentos, [switch]$Mostrar) {
    $salida = & $exe @argumentos 2>&1 | ForEach-Object { "$_" }
    $codigo = $LASTEXITCODE
    if ($Mostrar) { $salida | ForEach-Object { Write-Host "     $_" -ForegroundColor DarkGray } }
    return @{ Codigo = $codigo; Salida = ($salida -join "`n") }
}
# Git solo para esta carpeta: `safe.directory` por línea de comandos (no toca la configuración global),
# así funciona aunque la carpeta se haya creado con otro usuario o con permisos de administrador.
function Git-Repo([string[]]$argumentos, [switch]$Mostrar) { return Ejecutar 'git' (@('-c', "safe.directory=$($script:Raiz -replace '\\', '/')", '-C', $script:Raiz) + $argumentos) -Mostrar:$Mostrar }
function Repo-Tiene-Commit { return (Git-Repo @('rev-parse', '--verify', '-q', 'HEAD^{commit}')).Codigo -eq 0 }
function Marca-Zip { return (Join-Path (Join-Path $script:Raiz '.git') 'erp-desde-zip') }

# Conecta (o repara) la carpeta con el repositorio de GitHub sin tocar los archivos.
# Una carpeta descargada como ZIP queda marcada: su primera actualización reemplaza los archivos
# del programa por los de GitHub (nunca toca .env, backups, logs ni la base de datos).
function Conectar-Repositorio {
    if (-not (Test-Path (Join-Path $script:Raiz '.git'))) {
        $i = Git-Repo @('init', '-q')
        if ($i.Codigo -ne 0) { return @{ Ok = $false; Error = $i.Salida } }
    }
    if ((Git-Repo @('remote', 'get-url', 'origin')).Codigo -eq 0) { [void](Git-Repo @('remote', 'set-url', 'origin', $script:RepoUrl)) }
    else { [void](Git-Repo @('remote', 'add', 'origin', $script:RepoUrl)) }
    $f = Git-Repo @('fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main')
    if ($f.Codigo -ne 0) { return @{ Ok = $false; Error = $f.Salida } }
    if (-not (Repo-Tiene-Commit)) {
        # Carpeta sin historial (ZIP o conexión anterior incompleta): se apunta a la versión de GitHub
        # sin modificar ningún archivo; la próxima actualización instala los archivos nuevos.
        $sha = (Git-Repo @('rev-parse', 'refs/remotes/origin/main')).Salida.Trim()
        $r = Git-Repo @('update-ref', 'refs/heads/main', $sha)
        if ($r.Codigo -ne 0) { return @{ Ok = $false; Error = $r.Salida } }
        [void](Git-Repo @('symbolic-ref', 'HEAD', 'refs/heads/main'))
        [void](Git-Repo @('reset', '-q', '--mixed', 'HEAD'))
        [void](Git-Repo @('config', 'branch.main.remote', 'origin'))
        [void](Git-Repo @('config', 'branch.main.merge', 'refs/heads/main'))
        [System.IO.File]::WriteAllText((Marca-Zip), (Get-Date -Format 's'))
    }
    if (-not (Repo-Tiene-Commit)) { return @{ Ok = $false; Error = 'No se pudo registrar la versión descargada.' } }
    return @{ Ok = $true; Error = '' }
}

function Compose([string[]]$argumentos, [switch]$Mostrar) { return Ejecutar 'docker' (@('compose') + $argumentos) -Mostrar:$Mostrar }

function Tamano([long]$bytes) { if ($bytes -ge 1MB) { return ('{0:N1} MB' -f ($bytes / 1MB)) } else { return ('{0:N0} KB' -f [Math]::Ceiling($bytes / 1KB)) } }

function Existe-Comando([string]$c) { return [bool](Get-Command $c -ErrorAction SilentlyContinue) }

function Leer-Env {
    $h = @{}
    if (Test-Path $script:ArchivoEnv) {
        foreach ($l in Get-Content $script:ArchivoEnv) {
            if ($l -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') { $h[$matches[1]] = $matches[2].Trim('"') }
        }
    }
    return $h
}

function Escribir-Env-Valor([string]$clave, [string]$valor) {
    $lineas = @()
    if (Test-Path $script:ArchivoEnv) { $lineas = @(Get-Content $script:ArchivoEnv) }
    $encontrado = $false
    $nuevas = foreach ($l in $lineas) { if ($l -match "^\s*$clave\s*=") { $encontrado = $true; "$clave=$valor" } else { $l } }
    if (-not $encontrado) { $nuevas = @($nuevas) + "$clave=$valor" }
    [System.IO.File]::WriteAllText($script:ArchivoEnv, ((@($nuevas) -join "`r`n") + "`r`n"), (New-Object System.Text.UTF8Encoding $false))
}

function Clave-Aleatoria([int]$largo = 24) {
    $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'.ToCharArray()
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $bytes = New-Object byte[] $largo
    $rng.GetBytes($bytes)
    $s = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
    return $s.Substring(0, $largo - 2) + 'k7'  # garantiza al menos una letra y un número
}

# Crea .env con contraseñas aleatorias si no existe. Nunca pisa uno existente.
function Asegurar-Env {
    if (Test-Path $script:ArchivoEnv) {
        $e = Leer-Env
        if (-not $e['POSTGRES_PASSWORD'] -or -not $e['SEED_ADMIN_PASSWORD']) { ERR 'El archivo .env existe pero le faltan POSTGRES_PASSWORD o SEED_ADMIN_PASSWORD.'; return $false }
        # FB-055: el entorno local se muestra como LOCAL (antes "Entorno local de pruebas")
        if ($e['APP_ENV'] -eq 'Entorno local de pruebas') { Escribir-Env-Valor 'APP_ENV' 'LOCAL' }
        OK 'Configuración (.env) presente'
        return $true
    }
    $ejemplo = Join-Path $script:Raiz '.env.example'
    if (-not (Test-Path $ejemplo)) { ERR 'Falta .env.example en el proyecto.'; return $false }
    Copy-Item $ejemplo $script:ArchivoEnv
    $adminPass = Clave-Aleatoria 12
    Escribir-Env-Valor 'POSTGRES_PASSWORD' (Clave-Aleatoria 28)
    Escribir-Env-Valor 'SEED_ADMIN_PASSWORD' $adminPass
    $cred = Join-Path $script:Raiz 'CREDENCIALES-INICIALES.txt'
    $texto = "ERP Agro-Transporte - acceso inicial`r`n`r`nUsuario: admin@erp.local`r`nClave:   $adminPass`r`n`r`nCambiala desde Usuarios después del primer ingreso.`r`nEste archivo no se sube a GitHub. Podés borrarlo cuando ya no lo necesites.`r`n"
    [System.IO.File]::WriteAllText($cred, $texto, (New-Object System.Text.UTF8Encoding $true))
    OK 'Configuración (.env) creada con contraseñas aleatorias'
    Info 'El usuario y la clave inicial quedaron en CREDENCIALES-INICIALES.txt (se abre a continuación).'
    Start-Process notepad.exe $cred -ErrorAction SilentlyContinue
    return $true
}

function Puerto-ERP { $e = Leer-Env; if ($e['ERP_PUERTO'] -match '^\d+$') { return [int]$e['ERP_PUERTO'] } else { return 3000 } }
function Url-ERP { return "http://localhost:$(Puerto-ERP)" }

function Puerto-Ocupado([int]$p) {
    try { return [bool](Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue) }
    catch { return $false }
}

# Rutas habituales de Docker Desktop (por si el PATH de esta ventana todavía no las incluye).
function Carpetas-Docker {
    $r = @()
    foreach ($par in @(@($env:ProgramFiles, 'Docker\Docker'), @(${env:ProgramW6432}, 'Docker\Docker'), @($env:LOCALAPPDATA, 'Programs\Docker\Docker'))) {
        if ($par[0]) { $c = Join-Path $par[0] $par[1]; if (Test-Path $c) { $r += $c } }
    }
    return $r
}
function Ruta-DockerCli {
    $c = Get-Command docker -ErrorAction SilentlyContinue
    if ($c) { return $c.Source } else { return $null }
}
# Busca "Docker Desktop.exe": carpetas habituales, junto al comando docker, registro de Windows y menú Inicio.
function Ruta-DockerDesktop {
    foreach ($c in Carpetas-Docker) { $exe = Join-Path $c 'Docker Desktop.exe'; if (Test-Path $exe) { return $exe } }
    $cli = Ruta-DockerCli
    if ($cli) {
        $d = Split-Path $cli -Parent
        for ($i = 0; $i -lt 4 -and $d; $i++) {
            $exe = Join-Path $d 'Docker Desktop.exe'
            if (Test-Path $exe) { return $exe }
            $d = Split-Path $d -Parent
        }
    }
    foreach ($k in @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Docker Desktop', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Docker Desktop')) {
        try {
            $loc = (Get-ItemProperty -Path $k -ErrorAction Stop).InstallLocation
            if ($loc -and (Test-Path (Join-Path $loc 'Docker Desktop.exe'))) { return (Join-Path $loc 'Docker Desktop.exe') }
        } catch { }
    }
    foreach ($m in @(@($env:ProgramData, $env:APPDATA) | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Microsoft\Windows\Start Menu\Programs' })) {
        $lnk = Get-ChildItem -Path $m -Filter 'Docker Desktop*.lnk' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($lnk) {
            try { $t = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk.FullName).TargetPath; if ($t -and (Test-Path $t)) { return $t } } catch { }
        }
    }
    return $null
}
# Busca el comando docker: en el PATH, en las carpetas de instalación y en el PATH recién actualizado por un instalador.
function Docker-Instalado {
    if (Existe-Comando 'docker') { return $true }
    foreach ($c in Carpetas-Docker) {
        $bin = Join-Path $c 'resources\bin'
        if (Test-Path (Join-Path $bin 'docker.exe')) { $env:Path = "$bin;$env:Path"; return $true }
    }
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    return (Existe-Comando 'docker')
}
function Docker-Funcionando { $r = Ejecutar 'docker' @('info', '--format', '{{.ServerVersion}}'); return ($r.Codigo -eq 0) }

# Inicia Docker Desktop si está instalado pero apagado, y espera hasta 3 minutos.
function Asegurar-Docker {
    if (-not (Docker-Instalado)) { ERR 'Docker no está instalado. Ejecutá "PREPARAR ERP" para instalarlo.'; return $false }
    if (Docker-Funcionando) { OK 'Docker funcionando'; return $true }
    $exe = Ruta-DockerDesktop
    Info 'Iniciando Docker Desktop (puede tardar hasta 2 minutos)...'
    if ($exe) {
        Info "Docker Desktop: $exe"
        Start-Process $exe | Out-Null
    } else {
        # Versiones recientes permiten iniciarlo desde el propio comando docker.
        Info "Comando docker encontrado en: $(Ruta-DockerCli). Probando 'docker desktop start'..."
        $r = Ejecutar 'docker' @('desktop', 'start')
        if ($r.Codigo -ne 0) {
            ERR "No se encontró Docker Desktop para iniciarlo (el comando docker está en $(Ruta-DockerCli)). Probablemente la instalación quedó incompleta: ejecutá ""PREPARAR ERP"" para reinstalarlo."
            [System.IO.File]::WriteAllText((Join-Path $script:Raiz '.docker-reinstalar'), 'pendiente')
            return $false
        }
    }
    for ($i = 0; $i -lt 90; $i++) {
        Start-Sleep -Seconds 2
        if (Docker-Funcionando) { OK 'Docker iniciado'; return $true }
    }
    ERR 'Docker Desktop no terminó de iniciar. Si lo acabás de instalar, reiniciá la PC. Si no, abrilo una vez desde el menú Inicio (puede pedir aceptar sus términos) y volvé a intentar.'
    return $false
}

function Estado-Contenedor([string]$servicio) {
    $r = Compose @('ps', '-a', '--format', '{{.Service}}|{{.State}}|{{.Health}}')
    foreach ($l in ($r.Salida -split "`n")) {
        $p = $l.Trim().Split('|')
        if ($p.Count -ge 2 -and $p[0] -eq $servicio) {
            $salud = ''
            if ($p.Count -ge 3) { $salud = $p[2] }
            return @{ Estado = $p[1]; Salud = $salud }
        }
    }
    return @{ Estado = 'inexistente'; Salud = '' }
}

function Salud-App {
    try {
        $r = Invoke-WebRequest -Uri ((Url-ERP) + '/api/salud') -UseBasicParsing -TimeoutSec 5
        return ($r.Content | ConvertFrom-Json)
    } catch { return $null }
}

function Esperar-App([int]$segundos = 300) {
    $inicio = Get-Date
    while (((Get-Date) - $inicio).TotalSeconds -lt $segundos) {
        $s = Salud-App
        if ($s -and $s.ok) { return $s }
        $c = Estado-Contenedor 'app'
        if ($c.Estado -eq 'exited' -or $c.Estado -eq 'dead') { return $null }
        Start-Sleep -Seconds 3
    }
    return $null
}

function Esperar-Base([int]$segundos = 90) {
    for ($i = 0; $i -lt ($segundos / 3); $i++) {
        $r = Compose @('exec', '-T', 'db', 'pg_isready', '-U', 'erp', '-d', 'erp')
        if ($r.Codigo -eq 0) { return $true }
        Start-Sleep -Seconds 3
    }
    return $false
}

# Genera un backup verificado. Devuelve la ruta del archivo o $null.
function Crear-Backup([string]$prefijo = 'erp_backup') {
    $c = Estado-Contenedor 'db'
    if ($c.Estado -ne 'running') { [void](Compose @('up', '-d', 'db')) }
    if (-not (Esperar-Base)) { ERR 'La base de datos no responde: no se pudo hacer el backup.'; return $null }
    $marca = Get-Date -Format 'yyyy-MM-dd_HHmm'
    $nombre = '{0}_{1}.sql' -f $prefijo, $marca
    $n = 1
    while (Test-Path (Join-Path $script:DirBackups $nombre)) { $nombre = '{0}_{1}_{2}.sql' -f $prefijo, $marca, $n; $n++ }
    $r = Compose @('exec', '-T', 'db', 'pg_dump', '-U', 'erp', '-d', 'erp', '--no-owner', '--no-privileges', '-f', "/backups/$nombre")
    $ruta = Join-Path $script:DirBackups $nombre
    if ($r.Codigo -ne 0 -or -not (Test-Path $ruta)) { ERR "Falló el backup: $($r.Salida)"; return $null }
    $cola = Get-Content $ruta -Tail 5 -ErrorAction SilentlyContinue | Out-String
    if ((Get-Item $ruta).Length -lt 1000 -or $cola -notmatch 'dump complete') { ERR "El backup $nombre parece incompleto."; return $null }
    OK ("Backup creado y verificado: {0} ({1})" -f $nombre, (Tamano (Get-Item $ruta).Length))
    return $ruta
}

function Aplicar-Retencion {
    $dias = 30
    $e = Leer-Env
    if ($e['BACKUP_RETENCION_DIAS'] -match '^\d+$') { $dias = [int]$e['BACKUP_RETENCION_DIAS'] }
    $todos = @(Get-ChildItem $script:DirBackups -Filter '*.sql' | Where-Object { $_.Name -match '^erp_(backup|pre)' } | Sort-Object LastWriteTime -Descending)
    $borrar = @($todos | Select-Object -Skip 5 | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$dias) })
    foreach ($b in $borrar) { Remove-Item $b.FullName -Force }
    if ($borrar.Count) { Info "Retención: se eliminaron $($borrar.Count) backup(s) de más de $dias días (siempre se conservan los 5 más recientes)." }
}
