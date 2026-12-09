# ACTUALIZAR ERP: backup -> descarga de la nueva versión -> construcción -> migraciones -> comprobación.
# Si algo falla, vuelve automáticamente a la versión anterior. Nunca borra la base.
# Con -Probar: instala una versión de prueba (todavía sin publicar) para probarla en esta PC antes de publicarla.
param([switch]$Probar)
. (Join-Path $PSScriptRoot '_comun.ps1')
$log = Iniciar-Log 'actualizar'
Titulo $(if ($Probar) { 'PROBAR UNA VERSIÓN NUEVA (sin publicar)' } else { 'ACTUALIZAR ERP' })
function Fin([int]$codigo) { [void](Mostrar-Resumen); Info "Registro detallado: $log"; Terminar-Log; Pausa; exit $codigo }

Paso 'Verificando estado'
if (-not (Existe-Comando 'git')) { ERR 'Git no está instalado. Ejecutá "PREPARAR ERP".'; Fin 1 }
# Conecta o repara la carpeta (por ejemplo, descargada como ZIP) y consulta la última versión en GitHub.
$con = Conectar-Repositorio
if (-not $con.Ok) { ERR "No se pudo consultar GitHub (¿hay Internet?): $($con.Error)"; Fin 1 }
OK 'Conectado con GitHub'
# Versión de prueba: se descarga la rama que indique quien la preparó (por ejemplo «v0830-sueldos»)
$refRemota = 'refs/remotes/origin/main'
if ($Probar) {
    Info 'Esta opción instala una versión que todavía NO está publicada, para probarla en esta PC.'
    Info 'Antes se hace un backup automático. Cuando la versión se publique, «Actualizar ERP» sigue como siempre.'
    $rama = (Read-Host 'Escribí el nombre de la versión de prueba (te lo pasan junto con el aviso)').Trim()
    if ($rama -notmatch '^[A-Za-z0-9._/-]{1,80}$' -or $rama -match '\.\.') { ERR 'Nombre de versión inválido.'; Fin 1 }
    $f = Git-Repo @('fetch', 'origin', "+refs/heads/$($rama):refs/remotes/origin/prueba")
    if ($f.Codigo -ne 0) { ERR "No se encontró la versión «$rama» en GitHub: $($f.Salida)"; Fin 1 }
    $refRemota = 'refs/remotes/origin/prueba'
    OK "Versión de prueba «$rama» descargada"
}
# Carpeta descargada como ZIP: sus archivos del programa se reemplazan por los de GitHub en la primera actualización.
$desdeZip = Test-Path (Marca-Zip)
$dockerOk = (Docker-Instalado) -and (Docker-Funcionando)
if (-not $dockerOk) { $dockerOk = Asegurar-Docker }
if (-not $desdeZip) {
    $cambios = (Git-Repo @('status', '--porcelain', '--untracked-files=no')).Salida.Trim()
    if ($cambios) {
        ERR 'Hay archivos del programa modificados en esta PC. Para no perderlos, la actualización se canceló.'
        Info $cambios
        Fin 1
    }
}
$anterior = (Git-Repo @('rev-parse', 'HEAD')).Salida.Trim()
$remoto = (Git-Repo @('rev-parse', $refRemota)).Salida.Trim()
$imagen = $dockerOk -and ((Ejecutar 'docker' @('image', 'inspect', 'erp-app:latest')).Codigo -eq 0)
if ($anterior -eq $remoto -and -not $desdeZip -and ($imagen -or -not $dockerOk)) {
    OK $(if ($Probar) { 'El ERP ya tiene esa versión de prueba.' } else { 'El ERP ya está en la última versión.' })
    if ($dockerOk -and (Estado-Contenedor 'app').Estado -ne 'running') { [void](Compose @('up', '-d')); if (Esperar-App) { OK 'ERP iniciado' } }
    Fin 0
}
if ($desdeZip) { Info 'Primera actualización de esta carpeta: se instalan los archivos del programa de la última versión publicada.' }
else {
    $nuevos = (Git-Repo @('log', '--oneline', "$anterior..$remoto")).Salida
    if ($nuevos) { Info 'Cambios que se van a instalar:'; $nuevos -split "`n" | ForEach-Object { Info "  - $_" } }
}

# Reemplaza los archivos del programa por la nueva versión. Solo toca archivos del repositorio:
# .env, backups, logs y la base de datos (volumen de Docker) nunca se modifican.
function Aplicar-Codigo {
    if ($desdeZip) { $p = Git-Repo @('reset', '-q', '--hard', $remoto) }
    else { $p = Git-Repo @('merge', '--ff-only', $remoto) }
    if ($p.Codigo -ne 0) { return $p.Salida }
    if ($desdeZip) { Remove-Item (Marca-Zip) -Force -ErrorAction SilentlyContinue }
    return $null
}

if (-not $dockerOk) {
    # Sin Docker no hay base en marcha: se actualizan solo los archivos del programa. La construcción,
    # con backup previo, se hace en el próximo INICIAR ERP.
    Paso 'Actualizando archivos del programa (Docker no está disponible)'
    $e = Aplicar-Codigo
    if ($e) { ERR "No se pudo aplicar la actualización: $e"; Fin 1 }
    [System.IO.File]::WriteAllText((Join-Path $script:Raiz '.actualizacion-pendiente'), $anterior)
    OK 'Archivos actualizados. Al iniciar el ERP se hará el backup y se construirá la nueva versión.'
    Fin 0
}
[void](Asegurar-Env)

Paso 'Backup previo'
if (-not (Crear-Backup 'erp_pre_actualizacion')) { ERR 'Sin backup no se actualiza. No se modificó nada.'; Fin 1 }

Paso 'Descargando la nueva versión'
if ($imagen) { [void](Ejecutar 'docker' @('tag', 'erp-app:latest', 'erp-app:anterior')) }
$e = Aplicar-Codigo
if ($e) { ERR "No se pudo aplicar la actualización: $e"; Fin 1 }
OK 'Código actualizado'

function Volver-Atras([string]$motivo) {
    ERR $motivo
    Info 'Volviendo a la versión anterior...'
    if ($desdeZip) {
        # No hay versión anterior en Git (venía de un ZIP): se deja el código nuevo y se reintenta al iniciar.
        [System.IO.File]::WriteAllText((Join-Path $script:Raiz '.actualizacion-pendiente'), $anterior)
    } else { [void](Git-Repo @('reset', '--keep', $anterior)) }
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
# Se carga la versión nueva de la rutina de construcción (con reintentos si se corta Internet).
$fc = Join-Path $PSScriptRoot '_construir.ps1'
if (Test-Path $fc) { . $fc }
if (Get-Command Construir-App -ErrorAction SilentlyContinue) { $b = Construir-App } else { $b = Compose @('build') -Mostrar }
if ($b.Codigo -ne 0) {
    $m = if (Get-Command Mensaje-Falla-Construccion -ErrorAction SilentlyContinue) { Mensaje-Falla-Construccion $b } else { 'Falló la construcción de la nueva versión.' }
    Volver-Atras "$m (el ERP anterior siguió funcionando)."
}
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
