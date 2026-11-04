# Conexión por SSH de esta PC con el servidor del ERP (FB-125/126), compartida por ERP.bat → 10 y → 14.
# Usa una llave propia de esta PC (%USERPROFILE%\.ssh\erp_servidor). La primera vez la crea y muestra un comando
# para pegar UNA vez en la consola del servidor (Hostinger → Consola web). El servidor se puede cambiar con
# ERP_SERVIDOR=root@… en el .env de esta carpeta.
$script:EnvPc = Leer-Env
$script:Servidor = $(if ($script:EnvPc['ERP_SERVIDOR']) { $script:EnvPc['ERP_SERVIDOR'] } else { 'root@erp.campofertilsrl.com' })
$script:Llave = Join-Path (Join-Path $env:USERPROFILE '.ssh') 'erp_servidor'
# ServerAlive: si la conexión queda trabada (sin respuesta del servidor), se corta sola en ~30 s en vez de colgarse
$script:OptsSsh = @('-i', $script:Llave, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=3')

# Prueba la conexión con un límite de tiempo (FB-157): si en 45 s no responde, la corta y avisa, nunca queda colgada.
function Probar-Servidor {
    $out = [System.IO.Path]::GetTempFileName(); $err = [System.IO.Path]::GetTempFileName()
    try {
        $args1 = ($script:OptsSsh | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '
        $p = Start-Process -FilePath 'ssh' -ArgumentList "$args1 $($script:Servidor) ""echo erp-ok""" -NoNewWindow -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
        if (-not $p.WaitForExit(45000)) {
            try { $p.Kill() } catch { }
            $script:ErrorSsh = 'el servidor no respondió en 45 segundos'
            return $false
        }
        $script:ErrorSsh = (Get-Content $err -Raw -ErrorAction SilentlyContinue)
        return ((Get-Content $out -Raw -ErrorAction SilentlyContinue) -match 'erp-ok')
    } finally { Remove-Item $out, $err -ErrorAction SilentlyContinue }
}

function Explicar-Sin-Conexion {
    ERR "No se pudo conectar con $($script:Servidor): $($script:ErrorSsh)"
    Info 'Revisá: 1) que el ERP abra en el navegador (https://erp.campofertilsrl.com); 2) que esta red no bloquee el puerto 22 (probá con otra conexión, ej. datos del celular); 3) en Hostinger → VPS que el servidor esté encendido.'
}

# Deja lista la conexión (llave + permiso en el servidor). Devuelve $true si quedó conectada.
function Conectar-Servidor {
    if (-not (Existe-Comando 'ssh') -or -not (Existe-Comando 'scp') -or -not (Existe-Comando 'ssh-keygen')) {
        ERR 'Falta el cliente SSH de Windows.'
        Info 'Instalalo en: Configuración → Aplicaciones → Características opcionales → Agregar → «Cliente OpenSSH». Después volvé a intentar.'
        return $false
    }
    $dirSsh = Split-Path $script:Llave -Parent
    if (-not (Test-Path $dirSsh)) { New-Item -ItemType Directory -Path $dirSsh | Out-Null }
    if (-not (Test-Path $script:Llave)) {
        # -N '""' = sin frase de paso (forma que entiende Windows PowerShell 5.1, el que usa ERP.bat)
        $r = Ejecutar 'ssh-keygen' @('-t', 'ed25519', '-q', '-N', '""', '-C', "erp-pc-$env:COMPUTERNAME", '-f', $script:Llave)
        if ($r.Codigo -ne 0 -or -not (Test-Path $script:Llave)) { ERR "No se pudo crear la llave SSH: $($r.Salida)"; return $false }
        OK 'Llave de esta PC creada'
    }
    if (-not (Probar-Servidor)) {
        # Sin respuesta (no es falta de permiso): no tiene sentido pedir que se autorice la llave
        if ($script:ErrorSsh -match 'no respondió|timed out|Connection refused|Could not resolve|Network is unreachable|Connection reset|Connection closed') { Explicar-Sin-Conexion; return $false }
        $pub = (Get-Content "$($script:Llave).pub" -Raw).Trim()
        # El «x;» del principio y el «#» del final esquivan las marcas que agrega la consola web de Hostinger al pegar
        $comando = "x; mkdir -p ~/.ssh && echo '$pub' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys && echo LISTO #"
        try { Set-Clipboard -Value $comando } catch { }
        ADV 'Esta PC todavía no tiene permiso para conectarse al servidor (se hace una sola vez).'
        Write-Host ''
        Write-Host '  1) Entrá a Hostinger → VPS → «Consola web».' -ForegroundColor White
        Write-Host '  2) Pegá este comando (ya quedó copiado) y apretá Enter; tiene que decir LISTO:' -ForegroundColor White
        Write-Host ''
        Write-Host "     $comando" -ForegroundColor Yellow
        Write-Host ''
        Read-Host '  3) Cuando diga LISTO, volvé acá y presioná ENTER' | Out-Null
        if (-not (Probar-Servidor)) { Explicar-Sin-Conexion; Info 'Si fue un problema de permiso, revisá que el comando haya dicho LISTO y volvé a intentar.'; return $false }
    }
    OK "Conectado con $($script:Servidor)"
    return $true
}
