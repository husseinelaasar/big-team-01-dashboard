@echo off
REM DL-2 Master Expand-all publish (website only; no DingTalk/file sharing)
REM Keep 51Talk_Dashboard_Hourly_Update DISABLED while Master is running.
cd /d "%~dp0\.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Run-ExpandAllMasterPublish.ps1" %*
exit /b %ERRORLEVEL%
