@echo off
title 51Talk Big Team 01 Dashboard Server (Port 8080)
color 0b
cd /d "%~dp0"
echo ======================================================================
echo   STARTING 51TALK BIG TEAM 01 DASHBOARD SERVER (PORT 8080)
echo ======================================================================
echo.
echo  Dashboard:  http://127.0.0.1:8080/
echo  Mega bridge: http://127.0.0.1:8080/mega_send_bridge.html
echo  Allocation: http://127.0.0.1:8080/allocation_rules.html
echo.
echo  Send-to-Mega from GitHub Pages needs THIS window running on Master.
echo  Keep this window open. Press Ctrl+C to stop.
echo.

set "NODE_EXE="
where node >nul 2>&1
if not errorlevel 1 (
  for /f "delims=" %%i in ('where node') do (
    if not defined NODE_EXE set "NODE_EXE=%%i"
  )
)
if not defined NODE_EXE if exist "C:\Program Files\nodejs\node.exe" set "NODE_EXE=C:\Program Files\nodejs\node.exe"
if not defined NODE_EXE (
  echo ERROR: Node.js not found. Install Node or open GitHub Pages instead.
  pause
  exit /b 1
)

if not exist "scratch" mkdir scratch
echo [%DATE% %TIME%] START_DASHBOARD_SERVER launching serve.js>> "scratch\mega_send.log"

rem If something already answers on 8080, reuse it and open the dashboard.
powershell -NoProfile -Command ^
  "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8080/mega_send_bridge.html' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 500) { exit 0 } else { exit 1 } } catch { exit 1 }"
if not errorlevel 1 (
  echo  Port 8080 already serving Dashboard — opening browser.
  start "" "http://127.0.0.1:8080/#teams"
  echo  Left existing server running. Close that Node window to stop it.
  pause
  exit /b 0
)

echo  Starting serve.js with: %NODE_EXE%
start "" "http://127.0.0.1:8080/#teams"
"%NODE_EXE%" serve.js
echo.
echo  Server stopped.
pause
