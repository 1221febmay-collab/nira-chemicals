@echo off
rem Nira Chemicals V10 - open the app in an Edge app window (portable path).
rem Uses a local "profile" folder next to this file for app storage.
setlocal
set "BASE=%~dp0"
set "APP_URL=file:///%BASE:\=/%index.html"
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not exist "%BASE%profile" mkdir "%BASE%profile"
if not exist "%EDGE%" goto fallback
start "" "%EDGE%" --no-first-run --no-default-browser-check --user-data-dir="%BASE%profile" --app="%APP_URL%"
exit /b 0
:fallback
start "" "%BASE%index.html"
exit /b 0
