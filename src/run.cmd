@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "NODE_EXE=node"
if exist "%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" set "NODE_EXE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"

title 历法台 · 观象
echo.
echo   历法台 · 观象
echo   http://127.0.0.1:8790/
echo.
echo   太阳、太阴、群星、居舍、水文、天地、四季，皆环此而生；地块，止此一块。
echo   太阴为主，群星为辅，佐以天地水文四季。
echo.

start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Milliseconds 1400; Start-Process 'http://127.0.0.1:8790/'"
"%NODE_EXE%" server\index.mjs

if errorlevel 1 pause
