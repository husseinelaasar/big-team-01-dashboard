@echo off
REM Local CRM → website overlay refresh (no file sharing).
REM Uses machine-local .env (CRM_BEARER_TOKEN + CRM_USER_ID). Never paste tokens into chat.
setlocal
cd /d "%~dp0\.."

if not exist ".env" (
  echo [ERROR] Missing .env in %cd%
  echo Copy .env.example to .env and set CRM_BEARER_TOKEN + CRM_USER_ID
  pause
  exit /b 2
)

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found in PATH
  pause
  exit /b 2
)

echo Running local site refresh...
node src\refresh_site.js
set CODE=%ERRORLEVEL%
echo.
echo Exit code: %CODE%
if exist "state\last_site_refresh.json" (
  echo Last refresh summary:
  type state\last_site_refresh.json
)
echo.
echo Overlay written to repo root: crm_live_overlay.js / crm_live_status.js
echo Team KPIs still come from Master Excel pipeline.
pause
exit /b %CODE%
