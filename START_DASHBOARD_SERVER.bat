@echo off
title 51Talk Big Team 01 Dashboard Server (Port 8080)
color 0b
cd /d "%~dp0"
echo ======================================================================
echo   STARTING 51TALK BIG TEAM 01 DASHBOARD SERVER (PORT 8080)
echo ======================================================================
echo.
echo  Dashboard:  http://127.0.0.1:8080/
echo  Allocation: http://127.0.0.1:8080/allocation_rules.html
echo.
echo  Prefer this over file:/// so live CRM sync (/api) works.
echo  Or use GitHub Pages: https://husseinelaasar.github.io/big-team-01-dashboard/
echo.
echo  Keep this window open. Press Ctrl+C to stop.
echo.
where node >nul 2>&1
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" (
    "C:\Program Files\nodejs\node.exe" serve.js
  ) else (
    echo ERROR: Node.js not found. Install Node or open GitHub Pages instead.
    pause
    exit /b 1
  )
) else (
  node serve.js
)
pause