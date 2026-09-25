# DETENER ERP: detiene los servicios SIN borrar la base, los volúmenes ni ningún dato.
. (Join-Path $PSScriptRoot '_comun.ps1')
$log = Iniciar-Log 'detener'
Titulo 'DETENER ERP'
if (-not (Docker-Instalado) -or -not (Docker-Funcionando)) { OK 'Docker no está funcionando: el ERP ya está detenido.'; Terminar-Log; Pausa; exit 0 }
Paso 'Deteniendo servicios (los datos se conservan)'
$r = Compose @('stop')
if ($r.Codigo -eq 0) { OK 'ERP detenido. La base de datos y los archivos quedan guardados.' } else { ERR "No se pudo detener: $($r.Salida)" }
[void](Mostrar-Resumen)
Terminar-Log
Pausa
