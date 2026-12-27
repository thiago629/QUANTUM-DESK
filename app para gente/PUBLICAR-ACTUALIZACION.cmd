@echo off
set NoDefaultCurrentDirectoryInExePath=1
chcp 65001 >nul
node "%~dp0herramientas\publicar.mjs"
pause
