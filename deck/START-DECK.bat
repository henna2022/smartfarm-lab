@echo off
title Smart Farm Lab Deck
cd /d "%~dp0"

if not exist "index.html" goto NOFILE

set PY=
where py >nul 2>&1 && set PY=py
if not defined PY where python >nul 2>&1 && set PY=python
if not defined PY where python3 >nul 2>&1 && set PY=python3
if not defined PY goto NOPY

set PORT=8800

echo.
echo   ====================================
echo    Smart Farm Lab Deck
echo    Slide Deck  (51 slides)
echo   ====================================
echo.
echo    Opening browser in a moment...
echo.
echo    F11         fullscreen
echo    Right/Space next slide
echo    Left        previous slide
echo    ESC         close video
echo.
echo    KEEP THIS BLACK WINDOW OPEN.
echo    Close it after the class.
echo.

start "" /min cmd /c "timeout /t 2 >nul & start "" http://localhost:%PORT%/"

%PY% -m http.server %PORT% --bind 127.0.0.1 >nul 2>&1
if errorlevel 1 goto PORTBUSY
goto END

:PORTBUSY
echo.
echo    Port %PORT% is busy. Trying 8801...
start "" /min cmd /c "timeout /t 2 >nul & start "" http://localhost:8801/"
%PY% -m http.server 8801 --bind 127.0.0.1 >nul 2>&1
goto END

:NOFILE
echo.
echo    [!] index.html not found.
echo        Put this file in the same folder as the deck.
echo.
pause
goto END

:NOPY
echo.
echo    [!] Python is not installed.
echo.
echo        Option 1: install Python from Microsoft Store, run again
echo        Option 2: double-click index.html (presenter view needs Python)
echo.
pause

:END
