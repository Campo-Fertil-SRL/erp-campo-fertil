# BACKUP ERP: copia completa de la base PostgreSQL en la carpeta "backups".
. (Join-Path $PSScriptRoot '_comun.ps1')
$log = Iniciar-Log 'backup'
Titulo 'BACKUP ERP'
if (-not (Asegurar-Docker)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
if (-not (Asegurar-Env)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
Paso 'Generando copia de seguridad'
$ruta = Crear-Backup
if ($ruta) { Aplicar-Retencion; Info "Carpeta de backups: $script:DirBackups" }
$e = Mostrar-Resumen
Terminar-Log
Pausa
exit $e
