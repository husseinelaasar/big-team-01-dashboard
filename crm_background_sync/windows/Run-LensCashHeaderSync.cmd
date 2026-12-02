@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Run-LensCashHeaderSync.ps1" %*
echo.
pause
exit /b %ERRORLEVEL%
