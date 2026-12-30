@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js not found. Open index.html directly.
  pause
  exit /b 1
)
start "Nira Chemicals Preview" /min node "%~dp0dev-server.js"
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:4177/"
