@echo off
setlocal
cd /d "%~dp0"
title Quick Lead - Servidor LAN

where node >nul 2>nul
if errorlevel 1 (
  echo No se encontro Node.js.
  echo Instala la version LTS desde https://nodejs.org/ y vuelve a intentarlo.
  pause
  exit /b 1
)

if not exist "node_modules\socket.io" (
  echo Instalando la dependencia necesaria para la conexion LAN...
  call npm install
  if errorlevel 1 (
    echo No se pudieron instalar las dependencias.
    pause
    exit /b 1
  )
)

start "" http://localhost:3000/lan.html?role=host
call npm start
pause
