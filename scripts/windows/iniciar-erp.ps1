# INICIAR ERP: verifica Docker, levanta la base y la aplicación, aplica migraciones
# pendientes (automático al arrancar la app), comprueba que responda y abre el navegador.
. (Join-Path $PSScriptRoot '_comun.ps1')
. (Join-Path $PSScriptRoot '_construir.ps1')
$log = Iniciar-Log 'iniciar'
Titulo 'INICIAR ERP'

Paso 'Verificando requisitos'
if (-not (Docker-Instalado) -and -not (Ruta-DockerDesktop)) {
    Info 'Primera vez en esta PC: se prepara el entorno automáticamente.'
    $env:ERP_SIN_PAUSA = '1'
    & (Join-Path $PSScriptRoot 'preparar-erp.ps1')
    $env:ERP_SIN_PAUSA = ''
    if (-not (Docker-Instalado) -and -not (Ruta-DockerDesktop)) { Terminar-Log; Pausa; exit 1 }
    if (-not (Docker-Funcionando)) { Write-Host ''; Write-Host '  Docker quedó instalado. Reiniciá la PC y volvé a abrir "ERP - Iniciar" (acceso directo en el Escritorio).' -ForegroundColor Yellow; Terminar-Log; Pausa; exit 0 }
}
if (-not (Asegurar-Docker)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
if (-not (Asegurar-Env)) { [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }

$app = Estado-Contenedor 'app'
if ($app.Estado -ne 'running') {
    $p = Puerto-ERP
    if (Puerto-Ocupado $p) {
        $libre = (3001..3020 | Where-Object { -not (Puerto-Ocupado $_) } | Select-Object -First 1)
        if (-not $libre) { ERR "El puerto $p está ocupado por otro programa y no hay otro libre entre 3001 y 3020."; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
        Escribir-Env-Valor 'ERP_PUERTO' $libre
        ADV "El puerto $p estaba ocupado por otro programa: el ERP usará el puerto $libre."
    }
}

Paso 'Preparando la aplicación'
$img = Ejecutar 'docker' @('image', 'inspect', 'erp-app:latest')
$pendiente = Join-Path $script:Raiz '.actualizacion-pendiente'
if ((Test-Path $pendiente) -and $img.Codigo -eq 0) {
    Info 'Hay una actualización descargada pendiente de instalar.'
    if ((Ejecutar 'docker' @('volume', 'inspect', 'erp_pgdata')).Codigo -eq 0) {
        if (-not (Crear-Backup 'erp_pre_actualizacion')) { ERR 'Sin backup no se instala la actualización.'; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
    }
    $b = Construir-App
    if ($b.Codigo -ne 0) { ERR "$(Mensaje-Falla-Construccion $b) Se sigue usando la versión anterior." } else { OK 'Nueva versión construida'; Remove-Item $pendiente -Force }
} elseif ($img.Codigo -ne 0) {
    Info 'Primera vez: construyendo la aplicación (puede tardar 5 a 10 minutos)...'
    $b = Construir-App
    if ($b.Codigo -ne 0) { ERR "No se pudo construir la aplicación. $(Mensaje-Falla-Construccion $b)"; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
    OK 'Aplicación construida'
    Remove-Item $pendiente -Force -ErrorAction SilentlyContinue
}

Paso 'Levantando servicios'
$u = Compose @('up', '-d')
if ($u.Codigo -ne 0) { ERR "No se pudieron iniciar los servicios: $($u.Salida)"; [void](Mostrar-Resumen); Terminar-Log; Pausa; exit 1 }
if (Esperar-Base) { OK 'Base de datos PostgreSQL funcionando (datos persistentes en el volumen erp_pgdata)' } else { ERR 'La base de datos no responde.' }

Info 'Esperando que el ERP termine de arrancar (aplica migraciones pendientes)...'
$s = Esperar-App
if ($s) {
    OK "ERP funcionando: versión $($s.version), etapa $($s.etapa), $($s.entorno)"
} else {
    ERR 'El ERP no respondió. Últimas líneas del registro:'
    (Compose @('logs', '--tail', '25', 'app')).Salida -split "`n" | ForEach-Object { Info $_ }
    Info 'Ejecutá "DIAGNOSTICAR ERP" para más detalle.'
}

$errores = Mostrar-Resumen
if ($errores -eq 0) {
    $url = Url-ERP
    Write-Host ''
    Write-Host "  El ERP está disponible en: $url" -ForegroundColor Green
    try { Start-Process $url -ErrorAction Stop } catch { Info 'Abrí esa dirección en el navegador.' }
}
Terminar-Log
Pausa
exit $errores
