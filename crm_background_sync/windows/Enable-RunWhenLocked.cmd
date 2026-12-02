@echo off
REM Run Master publish while session is locked. PC must stay powered on.
REM Elevated PowerShell will prompt for Windows password (never paste in chat).
cd /d "%~dp0\.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Enable-RunWhenLocked.ps1" -AlsoExpandAll -DisableSleep %*
exit /b %ERRORLEVEL%
