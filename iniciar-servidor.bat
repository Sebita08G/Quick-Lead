@echo off
title QUICK LEAD - Servidor LAN
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js no esta instalado.
  echo Descargalo desde https://nodejs.org/
  echo Instala Node.js y vuelve a ejecutar este archivo.
  pause
  exit /b 1
)
echo Iniciando servidor LAN de QUICK LEAD...
start "" /B cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"
node server.js
pause
