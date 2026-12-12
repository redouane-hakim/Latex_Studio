@echo off
setlocal
cd /d "%~dp0"
title LaTeXed Studio
if not exist "runtime\node.exe" goto :missing
if not exist "runtime\tectonic.exe" goto :missing
if not exist "frontend\dist\index.html" goto :missing
"runtime\node.exe" "studio\server.mjs" %*
if errorlevel 1 pause
exit /b
:missing
echo Extrayez la totalite du ZIP LaTeXed Studio, puis relancez ce fichier.
pause
exit /b 1
