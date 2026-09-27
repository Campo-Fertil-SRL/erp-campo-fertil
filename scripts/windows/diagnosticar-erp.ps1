# DIAGNOSTICAR ERP: revisa todo el entorno y muestra un resumen entendible.
. (Join-Path $PSScriptRoot '_comun.ps1')
$log = Iniciar-Log 'diagnostico'
Titulo 'DIAGNÓSTICO DEL ERP'

Paso 'Docker'
if (-not (Docker-Instalado)) { ERR 'Docker no está instalado (ejecutá "PREPARAR ERP").' }
elseif (-not (Docker-Funcionando)) { ERR 'Docker está instalado pero apagado (INICIAR ERP lo enciende solo).' }
else {
    OK ('Docker funcionando (versión ' + (Ejecutar 'docker' @('version', '--format', '{{.Server.Version}}')).Salida.Trim() + ')')
    $cv = Compose @('version', '--short')
    if ($cv.Codigo -eq 0) { OK "Docker Compose $($cv.Salida.Trim())" } else { ERR 'Docker Compose no disponible.' }

    Paso 'Servicios'
    foreach ($svc in @(@('db', 'Base de datos'), @('app', 'Aplicación'))) {
        $c = Estado-Contenedor $svc[0]
        if ($c.Estado -eq 'running' -and ($c.Salud -eq 'healthy' -or -not $c.Salud)) { OK "$($svc[1]): en marcha" }
        elseif ($c.Estado -eq 'running') { ADV "$($svc[1]): en marcha, salud '$($c.Salud)' (puede estar arrancando)" }
        elseif ($c.Estado -eq 'inexistente') { ADV "$($svc[1]): todavía no creada (ejecutá INICIAR ERP)" }
        else { ERR "$($svc[1]): $($c.Estado) (ejecutá INICIAR ERP)" }
    }
    $vol = Ejecutar 'docker' @('volume', 'inspect', 'erp_pgdata')
    if ($vol.Codigo -eq 0) { OK 'Volumen de datos erp_pgdata presente (la base es persistente)' } else { ADV 'Todavía no existe el volumen de datos (se crea en el primer inicio).' }

    if ((Estado-Contenedor 'db').Estado -eq 'running') {
        Paso 'Base de datos'
        if (Esperar-Base 6) {
            OK 'PostgreSQL responde'
            $t = Compose @('exec', '-T', 'db', 'psql', '-U', 'erp', '-d', 'erp', '-tAc', "select pg_size_pretty(pg_database_size('erp'))")
            if ($t.Codigo -eq 0) { Info "Tamaño de la base: $($t.Salida.Trim())" }
        } else { ERR 'PostgreSQL no responde' }
    }
    if ((Estado-Contenedor 'app').Estado -eq 'running') {
        Paso 'Aplicación'
        $s = Salud-App
        if ($s -and $s.ok) { OK "Responde en $(Url-ERP) — versión $($s.version), etapa $($s.etapa), $($s.entorno)" }
        elseif ($s) { ERR 'La aplicación responde pero no puede conectarse a la base.' }
        else { ERR "La aplicación no responde en $(Url-ERP)" }
        $m = Compose @('exec', '-T', 'app', 'node_modules/.bin/prisma', 'migrate', 'status')
        if ($m.Codigo -eq 0) { OK 'Migraciones de base de datos al día' } else { ADV 'Hay migraciones pendientes o con problemas (INICIAR ERP las aplica).' }
        $logs = (Compose @('logs', '--since', '24h', 'app')).Salida
        $errs = @($logs -split "`n" | Where-Object { $_ -match '\b(Error|ERROR|FATAL)\b' })
        if ($errs.Count) { ADV "$($errs.Count) línea(s) de error en el registro de las últimas 24 h. Últimas:"; $errs | Select-Object -Last 5 | ForEach-Object { Info $_ } }
        else { OK 'Sin errores en el registro de las últimas 24 h' }
    }
}

Paso 'Configuración y archivos'
if (Test-Path $script:ArchivoEnv) { OK 'Archivo de configuración .env presente' } else { ADV 'No hay .env (INICIAR ERP lo crea automáticamente).' }
foreach ($a in @('docker-compose.yml', 'Dockerfile', '.env.example', (Join-Path 'prisma' 'schema.prisma'))) { if (-not (Test-Path (Join-Path $script:Raiz $a))) { ERR "Falta el archivo $a" } }
$p = Puerto-ERP
if ((Estado-Contenedor 'app').Estado -ne 'running' -and (Puerto-Ocupado $p)) { ADV "El puerto $p está ocupado por otro programa (INICIAR ERP elige otro automáticamente)." }

Paso 'Espacio y backups'
$unidad = (Get-Item $script:Raiz).PSDrive
$libreGB = [Math]::Round($unidad.Free / 1GB, 1)
if ($libreGB -lt 5) { ERR "Poco espacio libre en el disco $($unidad.Name): $libreGB GB" } elseif ($libreGB -lt 15) { ADV "Espacio libre en el disco $($unidad.Name): $libreGB GB" } else { OK "Espacio libre en el disco $($unidad.Name): $libreGB GB" }
$ult = Get-ChildItem $script:DirBackups -Filter '*.sql' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $ult) { ADV 'Todavía no hay ningún backup (usá BACKUP ERP).' }
elseif ($ult.LastWriteTime -lt (Get-Date).AddDays(-7)) { ADV ("Último backup hace {0} días: {1}" -f [int]((Get-Date) - $ult.LastWriteTime).TotalDays, $ult.Name) }
else { OK ("Último backup: {0} ({1:dd/MM/yyyy HH:mm})" -f $ult.Name, $ult.LastWriteTime) }
$cb = Estado-Contenedor 'backup'
if ($cb.Estado -eq 'running') { OK 'Backup automático: activo' } else { ADV "Backup automático: no está funcionando ($($cb.Estado)). Se activa con INICIAR ERP." }
$est = Join-Path $script:DirBackups 'estado-backup-automatico.txt'
if (Test-Path $est) {
    $kv = @{}; foreach ($l in (Get-Content $est)) { $i = $l.IndexOf('='); if ($i -gt 0) { $kv[$l.Substring(0, $i)] = $l.Substring($i + 1) } }
    if ($kv['resultado'] -eq 'ok') { OK ("Último backup automático correcto: {0}" -f $kv['archivo']) } else { ERR ("El último backup automático falló: {0}" -f $kv['mensaje']) }
}

$e = Mostrar-Resumen
Info "Informe guardado en: $log"
Terminar-Log
Pausa
exit $e
