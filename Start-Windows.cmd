@echo off
setlocal
cd /d "%~dp0"
set PYTHONUTF8=1
if not exist ".update\journal.json" goto start
rem An update was cut off. Undo it with the Python outside .venv, because .venv may be half replaced.
where py >nul 2>nul
if errorlevel 1 goto recover_python
py -3 ".update\run\updater.py" recover --root "%CD%"
if errorlevel 1 goto recover_failed
goto start
:recover_python
python ".update\run\updater.py" recover --root "%CD%"
if errorlevel 1 goto recover_failed
:start
if not exist ".venv\Scripts\python.exe" goto missing
".venv\Scripts\python.exe" desktop\windows.py start
set RESULT=%ERRORLEVEL%
if not "%RESULT%"=="0" pause
exit /b %RESULT%
:recover_failed
echo The interrupted update could not be undone yet. Your records are safe. See logs\update.log and try again.
pause
exit /b 1
:missing
echo Run Install-Windows.cmd first.
pause
exit /b 1
