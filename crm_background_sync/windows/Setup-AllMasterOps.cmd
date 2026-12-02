@echo off
REM One double-click Master setup (asks for Admin + Windows password once).
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup-AllMasterOps.ps1"
echo.
pause
exit /b %ERRORLEVEL%
