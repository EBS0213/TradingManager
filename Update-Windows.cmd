@echo off
setlocal
cd /d "%~dp0"
set PYTHONUTF8=1
rem First update of an older installation. Run it from the newly extracted ZIP, not from the installed folder.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "desktop\first-update.ps1" %1
set RESULT=%ERRORLEVEL%
pause
exit /b %RESULT%
