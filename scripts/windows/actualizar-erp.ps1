# ACTUALIZAR ERP: backup -> descarga de la nueva versión -> construcción -> migraciones -> comprobación.
# Si algo falla, vuelve automáticamente a la versión anterior. Nunca borra la base.
. (Join-Path $PSScriptRoot '_comun.ps1')
$log = Iniciar-Log 'actualizar'
Titulo 'ACTUALIZAR ERP'
function Fin([int]$codigo) { [void](Mostrar-Resumen); Info "Registro detallado: $log"; Terminar-Log; Pausa; exit $codigo }

Paso 'Verificando estado'
if (-not (Existe-Comando 'git')) { ERR 'Git no está instalado. Ejecutá "PREPARAR ERP".'; Fin 1 }
if (-not (Test-Path (Join-Path $script:Raiz '.git'))) { ERR 'Esta carpeta no está conectada al repositorio. Ejecutá "PREPARAR ERP".'; Fin 1 }
$dockerOk = (Docker-Instalado) -and (Docker-Funcionando)
if (-not $dockerOk) { $dockerOk = Asegurar-Docker }
$cambios = (Ejecutar 'git' @('status', '--porcelain', '--untracked-files=no')).Salida.Trim()
if ($cambios) {
    ERR 'Hay archivos del programa modificados en esta PC. Para no perderlos, la actualización se canceló.'
    Info $cambios
    Fin 1
}
$rama = (Ejecutar 'git' @('rev-parse', '--abbrev-ref', 'HEAD')).Salida.Trim()
$anterior = (Ejecutar 'git' @('rev-parse', 'HEAD')).Salida.Trim()
$f = Ejecutar 'git' @('fetch', 'origin', $rama)
if ($f.Codigo -ne 0) { ERR "No se pudo consultar GitHub (¿hay Internet?): $($f.Salida)"; Fin 1 }
$remoto = (Ejecutar 'git' @('rev-parse', "origin/$rama")).Salida.Trim()
$imagen = $dockerOk -and ((Ejecutar 'docker' @('image', 'inspect', 'erp-app:latest')).Codigo -eq 0)
if ($anterior -eq $remoto -and ($imagen -or -not $dockerOk)) {
    OK 'El ERP ya está en la última versión.'
    if ($dockerOk -and (Estado-Contenedor 'app').Estado -ne 'running') { [void](Compose @('up', '-d')); if (Esperar-App) { OK 'ERP iniciado' } }
    Fin 0
}
$nuevos = (Ejecutar 'git' @('log', '--oneline', "$anterior..$remoto")).Salida
if ($nuevos) { Info 'Cambios que se van a instalar:'; $nuevos -split "`n" | ForEach-Object { Info "  - $_" } }

if (-not $dockerOk) {
    # Sin Docker no hay base en marcha: se actualizan solo los archivos del programa. La construcción,
    # con backup previo, se hace en el próximo INICIAR ERP.
    Paso 'Actualizando archivos del programa (Docker no está disponible)'
    $p = Ejecutar 'git' @('merge', '--ff-only', "origin/$rama")
    if ($p.Codigo -ne 0) { ERR "No se pudo aplicar la actualización: $($p.Salida)"; Fin 1 }
    [System.IO.File]::WriteAllText((Join-Path $script:Raiz '.actualizacion-pendiente'), $anterior)
    OK 'Archivos actualizados. Al iniciar el ERP se hará el backup y se construirá la nueva versión.'
    Fin 0
}
[void](Asegurar-Env)

Paso 'Backup previo'
if (-not (Crear-Backup 'erp_pre_actualizacion')) { ERR 'Sin backup no se actualiza. No se modificó nada.'; Fin 1 }

Paso 'Descargando la nueva versión'
if ($imagen) { [void](Ejecutar 'docker' @('tag', 'erp-app:latest', 'erp-app:anterior')) }
$p = Ejecutar 'git' @('merge', '--ff-only', "origin/$rama")
if ($p.Codigo -ne 0) { ERR "No se pudo aplicar la actualización: $($p.Salida)"; Fin 1 }
OK 'Código actualizado'

function Volver-Atras([string]$motivo) {
    ERR $motivo
    Info 'Volviendo a la versión anterior...'
    [void](Ejecutar 'git' @('reset', '--keep', $anterior))
    if ((Ejecutar 'docker' @('image', 'inspect', 'erp-app:anterior')).Codigo -eq 0) {
        [void](Ejecutar 'docker' @('tag', 'erp-app:anterior', 'erp-app:latest'))
        [void](Compose @('up', '-d', '--no-build'))
        if (Esperar-App) { OK 'El ERP volvió a la versión anterior y sigue funcionando. Tus datos están intactos.' }
        else { ERR 'La versión anterior tampoco arrancó. Ejecutá "DIAGNOSTICAR ERP". Tus datos están en el backup previo.' }
    }
    Fin 1
}

Paso 'Actualizando dependencias y construyendo (puede tardar varios minutos)'
[void](Compose @('pull', 'db'))
$b = Compose @('build', '--pull') -Mostrar
if ($b.Codigo -ne 0) { Volver-Atras 'Falló la construcción de la nueva versión (el ERP anterior siguió funcionando).' }
OK 'Nueva versión construida'

Paso 'Reiniciando con la nueva versión (aplica migraciones)'
$u = Compose @('up', '-d')
if ($u.Codigo -ne 0) { Volver-Atras "No se pudieron reiniciar los servicios: $($u.Salida)" }
$s = Esperar-App
if (-not $s) {
    (Compose @('logs', '--tail', '30', 'app')).Salida -split "`n" | ForEach-Object { Info $_ }
    Volver-Atras 'La nueva versión no arrancó correctamente.'
}
OK "Actualizado a la versión $($s.version) (etapa $($s.etapa))"
[void](Ejecutar 'docker' @('image', 'prune', '-f'))
Aplicar-Retencion
Fin 0
