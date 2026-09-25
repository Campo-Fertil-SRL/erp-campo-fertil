# ABRIR ERP: abre el navegador en el ERP (si no está en marcha, lo inicia).
. (Join-Path $PSScriptRoot '_comun.ps1')
$s = Salud-App
if ($s -and $s.ok) { try { Start-Process (Url-ERP) -ErrorAction Stop } catch { Write-Host "Abrí $(Url-ERP) en el navegador." }; exit 0 }
Write-Host 'El ERP no está en marcha: iniciándolo...' -ForegroundColor Yellow
& (Join-Path $PSScriptRoot 'iniciar-erp.ps1')
