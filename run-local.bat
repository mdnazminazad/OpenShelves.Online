@echo off
setlocal
set "ROOT=%~dp0"

call :checkport 3306 mysqld
if errorlevel 3 (
  echo ERROR: Port 3306 is occupied by a process other than MySQL.
  exit /b 3
)
if errorlevel 2 (
  echo ERROR: Could not inspect port 3306. No services were started.
  exit /b 2
)
if errorlevel 1 (
  echo MySQL already listening on port 3306; reusing it.
) else (
  start "OpenShelves MySQL" powershell.exe -NoExit -ExecutionPolicy Bypass -File "%ROOT%server\dev\start-mysql.ps1"
  timeout /t 10 /nobreak >nul
  call :checkport 3306 mysqld
  if errorlevel 3 (
    echo ERROR: Port 3306 is occupied by a process other than MySQL.
    exit /b 3
  )
  if errorlevel 2 (
    echo ERROR: Could not verify MySQL on port 3306.
    exit /b 2
  )
  if errorlevel 1 (
    echo MySQL is ready on port 3306.
  ) else (
    echo ERROR: MySQL did not start on port 3306.
    exit /b 1
  )
)

call :checkport 5000 node
if errorlevel 3 (
  echo ERROR: Port 5000 is occupied by a process other than Node.js.
  exit /b 3
)
if errorlevel 2 (
  echo ERROR: Could not inspect port 5000.
  exit /b 2
)
if errorlevel 1 (
  echo API already listening on port 5000; skipping duplicate start.
) else (
  start "OpenShelves API" cmd.exe /k "cd /d ""%ROOT%server"" && npm run dev"
  timeout /t 3 /nobreak >nul
)

call :checkport 3000 node
if errorlevel 3 (
  echo ERROR: Port 3000 is occupied by a process other than Node.js.
  exit /b 3
)
if errorlevel 2 (
  echo ERROR: Could not inspect port 3000.
  exit /b 2
)
if errorlevel 1 (
  echo Frontend already listening on port 3000; skipping duplicate start.
) else (
  start "OpenShelves frontend" cmd.exe /k "cd /d ""%ROOT%"" && npm run dev -- --configLoader runner"
  timeout /t 10 /nobreak >nul
)

start "" "http://localhost:3000/admin"
exit /b 0

:checkport
powershell.exe -NoProfile -Command "$port=%~1; $expected='%~2'; try { $l=Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction Stop | Select-Object -First 1; if (-not $l) { exit 0 }; $p=Get-Process -Id $l.OwningProcess -ErrorAction Stop; if ($p.ProcessName -ieq $expected) { exit 1 }; exit 3 } catch { exit 2 }" >nul 2>&1
exit /b %ERRORLEVEL%
