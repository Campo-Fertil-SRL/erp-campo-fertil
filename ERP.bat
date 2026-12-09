@echo off
chcp 65001 >nul
title ERP Agro-Transporte
:menu
cls
echo ==================================================
echo            ERP AGRO-TRANSPORTE
echo ==================================================
echo.
echo   1 - Iniciar ERP
echo   2 - Detener ERP
echo   3 - Actualizar ERP
echo   4 - Crear backup
echo   5 - Restaurar backup
echo   6 - Diagnosticar
echo   7 - Abrir ERP en el navegador
echo   8 - Salir
echo   9 - Preparar esta PC (primera vez)
echo.
echo   SERVIDOR (erp.campofertilsrl.com)
echo  10 - Backup del servidor (lo baja a esta PC)
echo  14 - Backup diario del servidor a Google Drive (configurar una vez)
echo.
echo   PRUEBAS ONLINE VIEJAS (Netlify + Neon, ya sin uso)
echo  11 - Restaurar un backup en las pruebas online
echo  12 - Limpiar las pruebas online (dejar solo choferes, unidades y campos)
echo.
echo  13 - Borrar campos para volver a importarlos (local u online)
echo  15 - Probar una version nueva antes de publicarla
echo.
set "op="
set /p op="Elegi una opcion: "
set "S="
if "%op%"=="1" set "S=iniciar"
if "%op%"=="2" set "S=detener"
if "%op%"=="3" set "S=actualizar"
if "%op%"=="4" set "S=backup"
if "%op%"=="5" set "S=restaurar"
if "%op%"=="6" set "S=diagnosticar"
if "%op%"=="7" set "S=abrir"
if "%op%"=="9" set "S=preparar"
if "%op%"=="10" set "S=backup-servidor"
if "%op%"=="11" set "S=restaurar-online"
if "%op%"=="12" set "S=limpiar-online"
if "%op%"=="13" set "S=borrar-campos"
if "%op%"=="14" set "S=drive-servidor"
if "%op%"=="15" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\actualizar-erp.ps1" -Probar & goto menu
if "%op%"=="8" exit /b 0
if not defined S goto menu
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\%S%-erp.ps1"
goto menu
