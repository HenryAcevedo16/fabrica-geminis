@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
rem ---- Ajustes (edita estas líneas) ----
set MANOS_LOCAL=1
rem set VOZ_PROVEEDOR=elevenlabs
rem set VOZ_PROVEEDOR=fish
rem set FABRICA_SONIDOS=E:\fabrica\sonidos
set PYTHONUTF8=1
set HYPERFRAMES_NO_TELEMETRY=1
set DO_NOT_TRACK=1
rem Las claves NO van aquí: pégalas en el panel (pantalla de claves) o ponlas como variables de usuario de Windows.
rem --------------------------------------
set "FABRICA_PY="
for %%P in (
  "%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
  "%LOCALAPPDATA%\Python\bin\python.exe"
) do (
  if not defined FABRICA_PY if exist %%P (
    %%P --version >nul 2>nul && set "FABRICA_PY=%%~P"
  )
)
if not defined FABRICA_PY (
  python --version >nul 2>nul && set "FABRICA_PY=python"
)
if not defined FABRICA_PY (
  py -3 --version >nul 2>nul && set "FABRICA_PY=py -3"
)
if not defined FABRICA_PY (echo Falta Python 3.11 o mas nuevo: https://www.python.org/downloads/ & pause & exit /b 1)
where node   >nul 2>nul || (echo Falta Node.js 24 LTS: https://nodejs.org/ & pause & exit /b 1)
where ffmpeg >nul 2>nul || (echo Falta ffmpeg: winget install Gyan.FFmpeg & pause & exit /b 1)
if not defined NOCTURNO_PUERTO set "NOCTURNO_PUERTO=8521"
start "" "http://127.0.0.1:%NOCTURNO_PUERTO%"
"%FABRICA_PY%" panel\servidor.py
pause
