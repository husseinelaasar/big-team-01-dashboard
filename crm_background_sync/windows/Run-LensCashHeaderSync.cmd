@echo off
REM Bypass PowerShell ExecutionPolicy for one run (no permanent policy change).
setlocal
cd /d "%~dp0.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Run-LensCashHeaderSync.ps1" %*
exit /b %ERRORLEVEL%
