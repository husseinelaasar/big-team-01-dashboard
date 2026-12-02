@echo off
REM Change Master pipeline to every hour at :10. Keep Hourly task DISABLED.
cd /d "%~dp0\.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Set-MasterPipelineHourlyAt10.ps1" %*
exit /b %ERRORLEVEL%
