# RESTAURAR ERP: reemplaza los datos actuales por los de un backup elegido.
# Antes de restaurar SIEMPRE se hace un backup de seguridad del estado actual.
. (Join-Path $PSScriptRoot '_comun.ps1')
$log = Iniciar-Log 'restaurar'
Titulo 'RESTAURAR ERP DESDE UN BACKUP'
if (-not (Asegurar-Docker)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
if (-not (Asegurar-Env)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }

$lista = @(Get-ChildItem $script:DirBackups -Filter '*.sql' | Sort-Object LastWriteTime -Descending)
if (-not $lista.Count) { ERR 'No hay backups en la carpeta "backups".'; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
Paso 'Backups disponibles'
for ($i = 0; $i -lt [Math]::Min($lista.Count, 30); $i++) {
    Write-Host ("  {0,2}) {1}   {2:dd/MM/yyyy HH:mm}   {3}" -f ($i + 1), $lista[$i].Name, $lista[$i].LastWriteTime, (Tamano $lista[$i].Length))
}
$sel = Read-Host "`nNúmero del backup a restaurar (ENTER para cancelar)"
if (-not ($sel -match '^\d+$') -or [int]$sel -lt 1 -or [int]$sel -gt $lista.Count) { Info 'Cancelado. No se modificó nada.'; Terminar-Log; Pausa; exit 0 }
$elegido = $lista[[int]$sel - 1]

Write-Host ''
Write-Host '  ATENCIÓN: restaurar REEMPLAZA todos los datos actuales del ERP' -ForegroundColor Yellow
Write-Host "  por los del backup $($elegido.Name)." -ForegroundColor Yellow
Write-Host '  Antes se guardará automáticamente una copia del estado actual.' -ForegroundColor Yellow
$conf = Read-Host "`nEscribí RESTAURAR para confirmar"
if ($conf -ne 'RESTAURAR') { Info 'Cancelado. No se modificó nada.'; Terminar-Log; Pausa; exit 0 }

Paso 'Copia de seguridad del estado actual'
$seguridad = Crear-Backup 'erp_pre_restauracion'
if (-not $seguridad) { ERR 'No se pudo asegurar el estado actual: la restauración se canceló sin tocar nada.'; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }

function Restaurar-Archivo([string]$nombre) {
    $sql = 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'
    $r1 = Compose @('exec', '-T', 'db', 'psql', '-U', 'erp', '-d', 'erp', '-v', 'ON_ERROR_STOP=1', '-q', '-c', $sql)
    if ($r1.Codigo -ne 0) { return $r1 }
    return Compose @('exec', '-T', 'db', 'psql', '-U', 'erp', '-d', 'erp', '-v', 'ON_ERROR_STOP=1', '-q', '-f', "/backups/$nombre")
}

Paso 'Restaurando'
[void](Compose @('stop', 'app'))
$r = Restaurar-Archivo $elegido.Name
if ($r.Codigo -ne 0) {
    ERR 'La restauración falló. Se vuelve al estado anterior automáticamente...'
    $r2 = Restaurar-Archivo (Split-Path $seguridad -Leaf)
    if ($r2.Codigo -eq 0) { OK 'Se recuperó el estado anterior.' } else { ERR "No se pudo recuperar automáticamente. El backup de seguridad está en: $seguridad" }
} else {
    OK "Datos restaurados desde $($elegido.Name)"
}

Paso 'Comprobando integridad'
[void](Compose @('up', '-d'))
$s = Esperar-App
if ($s) {
    $c = Compose @('exec', '-T', 'db', 'psql', '-U', 'erp', '-d', 'erp', '-tAc', 'select (select count(*) from usuarios) || '' usuarios, '' || (select count(*) from _prisma_migrations) || '' migraciones''')
    OK "ERP funcionando con los datos restaurados ($($c.Salida.Trim()))"
} else { ERR 'El ERP no arrancó después de restaurar. Ejecutá "DIAGNOSTICAR ERP".' }
$e = Mostrar-Resumen
Terminar-Log
Pausa
exit $e
