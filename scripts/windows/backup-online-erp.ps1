# BACKUP PRUEBAS ONLINE: copia de la base de pruebas (Neon) en backups\online de esta PC. Solo lee la base.
. (Join-Path $PSScriptRoot '_comun.ps1')
. (Join-Path $PSScriptRoot '_online.ps1')
$log = Iniciar-Log 'backup-online'
Titulo 'BACKUP DE LAS PRUEBAS ONLINE'
if (-not (Asegurar-Docker)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
$url = Url-Pruebas
if ($url) { Paso 'Copiando la base de pruebas online'; [void](Backup-Online $url); Info "Carpeta: $script:DirBackupsOnline" }
$e = Mostrar-Resumen
Terminar-Log
Pausa
exit $e
