@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
title BangBang Offline - Stop Server
if not exist "%~dp0runtime\python\python.exe" (
  echo Thieu Python portable. Khong the dung server BangBang.
  pause
  exit /b 1
)
"%~dp0runtime\python\python.exe" -I -B -X utf8 "%~dp0server\portable_launcher.py" --stop %*
set "BB_EXIT=%ERRORLEVEL%"
if "%~1"=="" (
  echo.
  timeout /t 2 /nobreak >nul 2>&1
)
exit /b %BB_EXIT%
