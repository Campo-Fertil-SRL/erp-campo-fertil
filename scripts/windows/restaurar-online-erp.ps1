# RESTAURAR PRUEBAS ONLINE: carga un backup en la base de pruebas (Neon).
# Antes: backup de seguridad verificado de la base online y confirmación escribiendo RESTAURAR.
# La restauración es todo o nada: si algo falla, la base queda como estaba.
. (Join-Path $PSScriptRoot '_comun.ps1')
. (Join-Path $PSScriptRoot '_online.ps1')
$log = Iniciar-Log 'restaurar-online'
Titulo 'RESTAURAR LAS PRUEBAS ONLINE'
if (-not (Asegurar-Docker)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
$url = Url-Pruebas
if (-not $url) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
$lista = @(Get-ChildItem $script:DirBackupsOnline, $script:DirBackups -Filter '*.sql' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 20)
if (-not $lista.Count) { ERR 'No hay backups para restaurar.'; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
for ($i = 0; $i -lt $lista.Count; $i++) { Write-Host ("  {0,2} - {1}  ({2})" -f ($i + 1), $lista[$i].Name, $lista[$i].LastWriteTime.ToString('dd/MM/yyyy HH:mm')) }
$n = Read-Host 'Número del backup a cargar en las PRUEBAS ONLINE (ENTER cancela)'
if ($n -notmatch '^\d+$' -or [int]$n -lt 1 -or [int]$n -gt $lista.Count) { Info 'Cancelado: no se modificó nada.'; Terminar-Log; Pausa; exit 0 }
$archivo = $lista[[int]$n - 1]
if ((Get-Content $archivo.FullName -Tail 5 | Out-String) -notmatch 'dump complete') { ERR 'Ese archivo no parece un backup completo.'; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
Paso '1/3 Backup de seguridad de la base online actual'
if (-not (Backup-Online $url 'erp_online_pre_restauracion')) { ERR 'Sin backup de seguridad no se restaura.'; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
Write-Host ''
$c = Read-Host "Esto REEMPLAZA los datos de las pruebas online con '$($archivo.Name)'. Escribí RESTAURAR para continuar"
if ($c -cne 'RESTAURAR') { Info 'Cancelado: no se modificó nada.'; Terminar-Log; Pausa; exit 0 }
Paso '2/3 Restaurando (todo o nada)'
$imagen = Imagen-Pg $url
if (-not $imagen) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
$env:DB_URL = $url
$dir = Split-Path $archivo.FullName -Parent
$r = Ejecutar 'docker' @('run', '--rm', '-e', 'DB_URL', '-v', "$($dir):/entrada:ro", $imagen, 'sh', '-c', "set -f; { echo 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'; cat '/entrada/$($archivo.Name)'; } | psql `$DB_URL -v ON_ERROR_STOP=1 -q -1")
if ($r.Codigo -ne 0) { ERR 'La restauración falló y NO se aplicó (la base online quedó como estaba).'; Mostrar-Error-Online $r.Salida $url } else {
    Paso '3/3 Verificación'
    $v = Ejecutar 'docker' @('run', '--rm', '-e', 'DB_URL', $imagen, 'sh', '-c', "set -f; psql `$DB_URL -Atc 'select count(*) from usuarios'")
    if ($v.Codigo -eq 0) { OK "Restaurado. Usuarios en la base: $($v.Salida.Trim())" } else { ADV 'Restaurado, pero no se pudo verificar.' }
    Info 'La próxima publicación online aplica sola las migraciones más nuevas si el backup era anterior.'
}
Remove-Item Env:DB_URL -ErrorAction SilentlyContinue
$e = Mostrar-Resumen
Terminar-Log
Pausa
exit $e
