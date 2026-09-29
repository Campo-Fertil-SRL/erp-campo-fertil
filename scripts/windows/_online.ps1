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

# pg_dump / psql de la imagen oficial de PostgreSQL 17: no hace falta instalar nada más que Docker.
# Sin comillas dobles internas (Windows PowerShell 5.1 las altera al pasarlas a docker); "set -f" evita que el "?" de la URL se tome como comodín.
function Backup-Online([string]$url, [string]$prefijo = 'erp_online') {
    $nombre = '{0}_{1}.sql' -f $prefijo, (Get-Date -Format 'yyyy-MM-dd_HHmm')
    $env:DB_URL = $url
    $r = Ejecutar 'docker' @('run', '--rm', '-e', 'DB_URL', '-v', "$($script:DirBackupsOnline):/salida", 'postgres:17-alpine', 'sh', '-c', "set -f; pg_dump `$DB_URL --no-owner --no-privileges -f /salida/$nombre")
    Remove-Item Env:DB_URL -ErrorAction SilentlyContinue
    $ruta = Join-Path $script:DirBackupsOnline $nombre
    if ($r.Codigo -ne 0 -or -not (Test-Path $ruta)) { ERR 'Falló el backup de la base online (revisá la conexión a internet o la dirección guardada en .env.pruebas).'; return $null }
    $cola = Get-Content $ruta -Tail 5 -ErrorAction SilentlyContinue | Out-String
    if ($cola -notmatch 'dump complete') { ERR "El backup $nombre parece incompleto."; return $null }
    OK ("Backup online creado y verificado: {0} ({1})" -f $nombre, (Tamano (Get-Item $ruta).Length))
    return $ruta
}
