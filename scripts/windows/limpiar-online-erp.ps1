# LIMPIAR PRUEBAS ONLINE (FB-060): deja solo los maestros (choferes, unidades y campos) y borra todos los movimientos
# y los clientes, proveedores, tarifas y artículos. Antes: cuenta lo que se borra, backup de seguridad verificado y
# confirmación escribiendo BORRAR. Todo o nada: si algo falla, la base online queda como estaba.
. (Join-Path $PSScriptRoot '_comun.ps1')
. (Join-Path $PSScriptRoot '_online.ps1')
$log = Iniciar-Log 'limpiar-online'
Titulo 'LIMPIAR LAS PRUEBAS ONLINE (DEJAR SOLO CHOFERES, UNIDADES Y CAMPOS)'
if (-not (Asegurar-Docker)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
$url = Url-Pruebas
if (-not $url) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
$imagen = Imagen-Pg $url
if (-not $imagen) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
$dirSql = Join-Path $script:Raiz 'scripts\db'

function Contar {
    $env:DB_URL = $url
    $r = Ejecutar 'docker' @('run', '--rm', '-e', 'DB_URL', '-v', "$($dirSql):/sql:ro", $imagen, 'sh', '-c', "set -f; psql `$DB_URL -X -At -F '|' -v ON_ERROR_STOP=1 -f /sql/contar-limpieza.sql")
    Remove-Item Env:DB_URL -ErrorAction SilentlyContinue
    if ($r.Codigo -ne 0) { ERR 'No se pudieron contar los datos de la base online.'; Mostrar-Error-Online $r.Salida $url; return $false }
    foreach ($grupo in @('QUEDA', 'BORRA')) {
        Write-Host ''
        Write-Host $(if ($grupo -eq 'QUEDA') { '  SE CONSERVA:' } else { '  SE BORRA:' }) -ForegroundColor $(if ($grupo -eq 'QUEDA') { 'Green' } else { 'Yellow' })
        foreach ($l in ($r.Salida -split "`n")) {
            $p = $l.Trim() -split '\|'
            if ($p.Count -eq 3 -and $p[0] -eq $grupo) { Write-Host ("     {0,-58} {1,6}" -f $p[1], $p[2]) }
        }
    }
    return $true
}

Paso '1/4 Datos de la base online'
if (-not (Contar)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
Write-Host ''
Info 'También se conservan: usuarios, roles y permisos, parámetros, listas (tipos y estados de equipo, cultivos, campañas, orígenes y destinos, productos, zonas), cuentas de caja y banco, centros de costo y la auditoría.'
Info 'Las numeraciones de lo que se borra (viajes, liquidaciones, adelantos, órdenes de compra…) vuelven a empezar desde 1.'

Paso '2/4 Backup de seguridad de la base online'
$backup = Backup-Online $url 'erp_online_pre_limpieza'
if (-not $backup) { ERR 'Sin backup de seguridad no se borra nada.'; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
Info "Si hiciera falta volver atrás: ERP.bat → 11 y elegir $(Split-Path $backup -Leaf)"

Write-Host ''
$c = Read-Host 'Esto BORRA de las pruebas online todo lo indicado arriba. Escribí BORRAR para continuar'
if ($c -cne 'BORRAR') { Info 'Cancelado: no se modificó nada.'; Terminar-Log; Pausa; exit 0 }

Paso '3/4 Limpiando (todo o nada)'
$env:DB_URL = $url
$r = Ejecutar 'docker' @('run', '--rm', '-e', 'DB_URL', '-v', "$($dirSql):/sql:ro", $imagen, 'sh', '-c', "set -f; psql `$DB_URL -X -q -v ON_ERROR_STOP=1 -1 -f /sql/limpiar-dejar-maestros.sql")
Remove-Item Env:DB_URL -ErrorAction SilentlyContinue
if ($r.Codigo -ne 0) {
    ERR 'La limpieza falló y NO se aplicó (la base online quedó como estaba).'
    Mostrar-Error-Online $r.Salida $url
} else {
    OK 'Limpieza aplicada.'
    Paso '4/4 Verificación'
    [void](Contar)
}
$e = Mostrar-Resumen
Terminar-Log
Pausa
exit $e
