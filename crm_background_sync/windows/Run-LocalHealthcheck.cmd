@echo off
REM Runs CRM API healthcheck using local .env (CRM_BEARER_TOKEN + CRM_USER_ID).
REM Dashboard-website path only. Does not upload or share files.
setlocal
cd /d "%~dp0\.."

if not exist ".env" (
  echo [ERROR] Missing .env in %cd%
  echo Copy .env.example to .env and set CRM_BEARER_TOKEN + CRM_USER_ID=4119820
  pause
  exit /b 2
)

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found in PATH
  pause
  exit /b 2
)

echo Running healthcheck...
node src\healthcheck.js
set CODE=%ERRORLEVEL%
echo.
echo Exit code: %CODE%
if exist "state\heartbeat.json" (
  echo Heartbeat:
  type state\heartbeat.json
)
echo.
pause
exit /b %CODE%
