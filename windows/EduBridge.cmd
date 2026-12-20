@echo off
setlocal
if not exist "%~dp0runtime\node\node.exe" (
    echo EduBridge could not find its bundled Node.js runtime.
    echo Copy the entire EduBridge folder from the USB drive and try again.
    pause
    exit /b 1
)
"%~dp0runtime\node\node.exe" "%~dp0launch.mjs"
set "EDUBRIDGE_RESULT=%ERRORLEVEL%"
if not "%EDUBRIDGE_RESULT%"=="0" pause
exit /b %EDUBRIDGE_RESULT%
