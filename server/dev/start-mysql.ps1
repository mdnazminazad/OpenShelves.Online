# Starts the local development MySQL that lives in <repo>/.local-mysql (127.0.0.1:3306 only).
# Run it in its own terminal and leave it open:  powershell -File server\dev\start-mysql.ps1
$listener = Get-NetTCPConnection -State Listen -LocalPort 3306 -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
    $owner = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
    if ($owner -and $owner.ProcessName -eq 'mysqld') {
        Write-Host "MySQL is already listening on port 3306 (PID $($owner.Id)); leaving it running."
        exit 0
    }
    $processName = if ($owner) { $owner.ProcessName } else { 'an unknown process' }
    throw "Port 3306 is already in use by $processName; refusing to start another MySQL instance."
}
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..\.local-mysql')
& "$root\server\bin\mysqld.exe" --console "--datadir=$root\data" --bind-address=127.0.0.1 --port=3306 --mysqlx=OFF --character-set-server=utf8mb4
