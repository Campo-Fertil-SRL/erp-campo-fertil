# BORRAR CAMPOS (FB-075): borra campos, lotes, siembras, labores, cosechas, gastos agrícolas, usos ganaderos y
# comisiones agrícolas, para volver a importar el archivo de campos desde cero. Todo lo demás se conserva.
# Se elige dónde: en esta PC (local) o en las pruebas online. Antes: cuenta lo que se borra, backup de seguridad
# verificado y confirmación escribiendo BORRAR. Todo o nada: si algo falla, la base queda como estaba.
. (Join-Path $PSScriptRoot '_comun.ps1')
. (Join-Path $PSScriptRoot '_online.ps1')
$log = Iniciar-Log 'borrar-campos'
Titulo 'BORRAR CAMPOS PARA VOLVER A IMPORTARLOS'
Write-Host '  1 - En esta PC (ERP local)'
Write-Host '  2 - En las pruebas online'
$donde = Read-Host 'Elegí dónde borrar (1 o 2)'
if ($donde -ne '1' -and $donde -ne '2') { Info 'Cancelado: no se modificó nada.'; Terminar-Log; Pausa; exit 0 }
$online = ($donde -eq '2')
if (-not (Asegurar-Docker)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
$dirSql = Join-Path $script:Raiz 'scripts\db'
if ($online) {
    $url = Url-Pruebas
    if (-not $url) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
    $imagen = Imagen-Pg $url
    if (-not $imagen) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
} else {
    if (-not (Asegurar-Env)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
    $c = Estado-Contenedor 'db'
    if ($c.Estado -ne 'running') { [void](Compose @('up', '-d', 'db')) }
    if (-not (Esperar-Base)) { ERR 'La base de datos local no responde.'; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
}

# Ejecuta un archivo de scripts\db en la base elegida
function Ejecutar-Sql([string]$archivo, [string[]]$opciones) {
    if ($online) {
        $ops = ($opciones | ForEach-Object { "'$_'" }) -join ' '
        $env:DB_URL = $url
        $r = Ejecutar 'docker' @('run', '--rm', '-e', 'DB_URL', '-v', "$($dirSql):/sql:ro", $imagen, 'sh', '-c', "set -f; psql `$DB_URL -X $ops -v ON_ERROR_STOP=1 -f /sql/$archivo")
        Remove-Item Env:DB_URL -ErrorAction SilentlyContinue
        return $r
    }
    # Local: la carpeta backups está compartida con el contenedor de la base
    $temp = "_tmp_$archivo"
    Copy-Item (Join-Path $dirSql $archivo) (Join-Path $script:DirBackups $temp) -Force
    $r = Compose (@('exec', '-T', 'db', 'psql', '-U', 'erp', '-d', 'erp', '-X') + $opciones + @('-v', 'ON_ERROR_STOP=1', '-f', "/backups/$temp"))
    Remove-Item (Join-Path $script:DirBackups $temp) -Force -ErrorAction SilentlyContinue
    return $r
}
function Mostrar-Error([string]$salida) { if ($online) { Mostrar-Error-Online $salida $url } else { Info $salida } }

function Contar {
    $r = Ejecutar-Sql 'contar-agricultura.sql' @('-At', '-F', '|')
    if ($r.Codigo -ne 0) { ERR 'No se pudieron contar los datos.'; Mostrar-Error $r.Salida; return $false }
    foreach ($grupo in @('BORRA', 'QUEDA')) {
        Write-Host ''
        Write-Host $(if ($grupo -eq 'QUEDA') { '  SE CONSERVA:' } else { '  SE BORRA:' }) -ForegroundColor $(if ($grupo -eq 'QUEDA') { 'Green' } else { 'Yellow' })
        foreach ($l in ($r.Salida -split "`n")) {
            $p = $l.Trim() -split '\|'
            if ($p.Count -eq 3 -and $p[0] -eq $grupo) { Write-Host ("     {0,-58} {1,6}" -f $p[1], $p[2]) }
        }
    }
    return $true
}

$lugar = $(if ($online) { 'las pruebas online' } else { 'el ERP de esta PC' })
Paso "1/4 Datos de agricultura en $lugar"
if (-not (Contar)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
Write-Host ''
Info 'También se conservan: choferes, unidades, viajes, liquidaciones, adelantos, cuentas, cultivos y reglas de comisión.'
Info 'Los ingenieros agrónomos y las campañas se conservan: al volver a importar el archivo de campos se usan los mismos.'

Paso '2/4 Backup de seguridad'
if ($online) {
    $backup = Backup-Online $url 'erp_online_pre_borrar_campos'
    $volver = 'ERP.bat → 11'
} else {
    $backup = Crear-Backup 'erp_pre_borrar_campos'
    $volver = 'ERP.bat → 5'
}
if (-not $backup) { ERR 'Sin backup de seguridad no se borra nada.'; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
Info "Si hiciera falta volver atrás: $volver y elegir $(Split-Path $backup -Leaf)"

Write-Host ''
$c = Read-Host "Esto BORRA de $lugar todo lo indicado arriba. Escribí BORRAR para continuar"
if ($c -cne 'BORRAR') { Info 'Cancelado: no se modificó nada.'; Terminar-Log; Pausa; exit 0 }

Paso '3/4 Borrando (todo o nada)'
$r = Ejecutar-Sql 'limpiar-agricultura.sql' @('-q', '-1')
if ($r.Codigo -ne 0) {
    ERR 'El borrado falló y NO se aplicó (la base quedó como estaba).'
    Mostrar-Error $r.Salida
} else {
    OK 'Campos borrados. Ya podés volver a importar el archivo de campos (Campos → Importar).'
    Paso '4/4 Verificación'
    [void](Contar)
}
$e = Mostrar-Resumen
Terminar-Log
Pausa
