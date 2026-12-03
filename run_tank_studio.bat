@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
title BangBang - Tank Studio (Dev)

set "PY_EXE="
if exist "%~dp0runtime\python\python.exe" (
  set "PY_EXE=%~dp0runtime\python\python.exe"
) else (
  where python >nul 2>&1
  if not errorlevel 1 set "PY_EXE=python"
)

if "%PY_EXE%"=="" (
  echo Khong tim thay Python portable ^(%~dp0runtime\python\python.exe^) hoac python trong PATH.
  echo Hay giai nen day du goi game hoac cai Python 3.
  if not "%BB_NO_PAUSE%"=="1" pause
  exit /b 1
)

"%PY_EXE%" -I -B -X utf8 "%~dp0tools\tank_studio_launcher.py" %*
set "BB_EXIT=%ERRORLEVEL%"
if not "%BB_EXIT%"=="0" (
  echo.
  echo Khong khoi dong duoc Tank Studio. Xem thong bao phia tren.
  if not "%BB_NO_PAUSE%"=="1" pause
)
exit /b %BB_EXIT%
