@echo off
setlocal
cd /d "%~dp0"
echo ===================================================
echo   OpenShelves - Build, Push to Git ^& Deploy Live
echo ===================================================
echo.
node "%~dp0scripts\deploy.mjs" %*
set "EXIT_CODE=%ERRORLEVEL%"
echo.
if %EXIT_CODE% EQU 0 (
    echo [DONE] Pushed to Git and deployed to https://openshelves.online/
) else (
    echo [FAILED] Deployment stopped with exit code %EXIT_CODE%.
)
pause
exit /b %EXIT_CODE%
