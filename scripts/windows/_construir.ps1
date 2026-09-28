# Construcción de la imagen del ERP tolerante a cortes de Internet (se carga con ". _construir.ps1" después de _comun.ps1).
# 1) Reintenta cuando el error es de conexión (Docker Hub o npm no responden).
# 2) Si Docker Hub sigue sin responder y la imagen base ya está en la PC, construye con el constructor clásico,
#    que la usa sin consultar Internet (con una copia del Dockerfile sin las cachés de compilación). La variable DOCKER_BUILDKIT se cambia solo para este proceso.

$script:ImagenBase = 'node:22-alpine'

function Error-De-Red([string]$salida) {
    return $salida -match 'TLS handshake timeout|failed to fetch anonymous token|i/o timeout|no such host|connection reset|connection refused|dial tcp|failed to resolve source metadata|failed to do request|Client\.Timeout|context deadline exceeded|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ENOTFOUND|network is unreachable|temporary failure in name resolution|unexpected EOF'
}

function Construir-App {
    $esperas = @(0, 20, 60)
    $ultimo = $null
    for ($i = 0; $i -lt $esperas.Count; $i++) {
        if ($esperas[$i] -gt 0) {
            Info "Problema de conexión con Internet (Docker Hub o npm). Reintento $($i + 1) de $($esperas.Count) en $($esperas[$i]) segundos..."
            Start-Sleep -Seconds $esperas[$i]
        }
        $ultimo = Compose @('build') -Mostrar
        if ($ultimo.Codigo -eq 0) {
            # Deja la imagen base guardada en la PC para poder construir aunque Docker Hub no responda la próxima vez.
            if ((Ejecutar 'docker' @('image', 'inspect', $script:ImagenBase)).Codigo -ne 0) { [void](Ejecutar 'docker' @('pull', $script:ImagenBase)) }
            return $ultimo
        }
        if (-not (Error-De-Red $ultimo.Salida)) { return $ultimo }
    }
    if ((Ejecutar 'docker' @('image', 'inspect', $script:ImagenBase)).Codigo -eq 0) {
        Info 'Docker Hub no responde: se construye con la imagen base que ya está en esta PC...'
        # El constructor clásico no admite las cachés de compilación (--mount): se usa una copia del Dockerfile sin ellas.
        $raiz = $script:Raiz
        $clasico = Join-Path $raiz 'Dockerfile.clasico'
        (Get-Content (Join-Path $raiz 'Dockerfile') -Raw) -replace '--mount=type=cache,target=\S+\s+', '' | Set-Content -Path $clasico -Encoding UTF8
        $antes = $env:DOCKER_BUILDKIT
        $env:DOCKER_BUILDKIT = '0'
        try { $r = Ejecutar 'docker' @('build', '-f', $clasico, '-t', 'erp-app:latest', $raiz) -Mostrar } finally { $env:DOCKER_BUILDKIT = $antes; Remove-Item $clasico -ErrorAction SilentlyContinue }
        if ($r.Codigo -eq 0) { return $r }
        $ultimo = $r
    }
    return $ultimo
}

function Mensaje-Falla-Construccion($r) {
    if ($r -and (Error-De-Red $r.Salida)) { return 'No hay conexión con los servidores de descarga (Docker Hub / npm). Revisá Internet y volvé a ejecutar el acceso directo en unos minutos.' }
    return 'Falló la construcción de la nueva versión.'
}
