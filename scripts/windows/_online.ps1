# Funciones para la base de PRUEBAS ONLINE (Neon u otro PostgreSQL remoto) desde esta PC (FB-055).
# La dirección de la base se guarda SOLO en ".env.pruebas" (no se sube a GitHub) y nunca se muestra en pantalla ni en los registros.
$script:ArchivoPruebas = Join-Path $script:Raiz '.env.pruebas'
$script:DirBackupsOnline = Join-Path $script:DirBackups 'online'
if (-not (Test-Path $script:DirBackupsOnline)) { New-Item -ItemType Directory -Path $script:DirBackupsOnline | Out-Null }

function Url-Pruebas {
    if (Test-Path $script:ArchivoPruebas) {
        foreach ($l in Get-Content $script:ArchivoPruebas) { if ($l -match '^\s*DATABASE_URL_PRUEBAS\s*=\s*(.+?)\s*$') { return $matches[1].Trim('"') } }
    }
    Info 'Falta la dirección de la base de pruebas online (se pide una sola vez y queda guardada en esta PC).'
    Info 'En Neon: Dashboard → Connect → copiar la "connection string" (la que empieza con postgresql://).'
    $seg = Read-Host 'Pegá la dirección (no se muestra)' -AsSecureString
    $url = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seg))
    if ($url -notmatch '^postgres(ql)?://') { ERR 'Eso no parece una dirección de PostgreSQL (tiene que empezar con postgresql://).'; return $null }
    [System.IO.File]::WriteAllText($script:ArchivoPruebas, "# Base de PRUEBAS ONLINE. No se sube a GitHub.`r`nDATABASE_URL_PRUEBAS=$url`r`n", (New-Object System.Text.UTF8Encoding $false))
    OK 'Dirección guardada en .env.pruebas (solo en esta PC).'
    return $url
}

# pg_dump / psql de la imagen oficial de PostgreSQL: no hace falta instalar nada más que Docker.
# Sin comillas dobles internas (Windows PowerShell 5.1 las altera al pasarlas a docker); "set -f" evita que el "?" de la URL se tome como comodín.

# Muestra el error real de docker/pg_dump/psql (últimas líneas), sin la dirección ni la contraseña de la base.
function Mostrar-Error-Online([string]$salida, [string]$url) {
    $texto = "$salida"
    if ($url) {
        $texto = $texto.Replace($url, '<dirección de la base>')
        if ($url -match '://[^:/@]+:([^@]+)@') { $texto = $texto.Replace($matches[1], '****') }
    }
    $lineas = @($texto -split "`n" | Where-Object { $_.Trim() } | Select-Object -Last 6)
    foreach ($l in $lineas) { Write-Host "     $l" -ForegroundColor DarkGray }
}

# Las herramientas tienen que ser de la misma versión (o más nueva) que el servidor: se consulta la versión de la
# base online (Neon puede crear proyectos con PostgreSQL 17 o 18) y se usa la imagen que corresponde.
function Imagen-Pg([string]$url) {
    $env:DB_URL = $url
    $r = Ejecutar 'docker' @('run', '--rm', '-e', 'DB_URL', 'postgres:17-alpine', 'sh', '-c', "set -f; psql `$DB_URL -Atc 'show server_version_num'")
    Remove-Item Env:DB_URL -ErrorAction SilentlyContinue
    if ($r.Codigo -ne 0) {
        ERR 'No se pudo conectar con la base online (revisá la conexión a internet o la dirección guardada en .env.pruebas).'
        Mostrar-Error-Online $r.Salida $url
        Info 'Si la dirección está mal: borrá el archivo .env.pruebas de esta carpeta y volvé a intentar (la pide de nuevo).'
        return $null
    }
    if ($r.Salida -match '(?m)^\s*(\d+)\d{4}\s*$' -and [int]$matches[1] -gt 17) { return "postgres:$([int]$matches[1])-alpine" }
    return 'postgres:17-alpine'
}

function Backup-Online([string]$url, [string]$prefijo = 'erp_online') {
    $imagen = Imagen-Pg $url
    if (-not $imagen) { return $null }
    $nombre = '{0}_{1}.sql' -f $prefijo, (Get-Date -Format 'yyyy-MM-dd_HHmm')
    $env:DB_URL = $url
    $r = Ejecutar 'docker' @('run', '--rm', '-e', 'DB_URL', '-v', "$($script:DirBackupsOnline):/salida", $imagen, 'sh', '-c', "set -f; pg_dump `$DB_URL --no-owner --no-privileges -f /salida/$nombre")
    Remove-Item Env:DB_URL -ErrorAction SilentlyContinue
    $ruta = Join-Path $script:DirBackupsOnline $nombre
    if ($r.Codigo -ne 0 -or -not (Test-Path $ruta)) { ERR 'Falló el backup de la base online.'; Mostrar-Error-Online $r.Salida $url; return $null }
    $cola = Get-Content $ruta -Tail 5 -ErrorAction SilentlyContinue | Out-String
    if ($cola -notmatch 'dump complete') { ERR "El backup $nombre parece incompleto."; return $null }
    OK ("Backup online creado y verificado: {0} ({1})" -f $nombre, (Tamano (Get-Item $ruta).Length))
    return $ruta
}
