# Starts the local development MySQL that lives in <repo>/.local-mysql (127.0.0.1:3306 only).
# Run it in its own terminal and leave it open:  powershell -File server\dev\start-mysql.ps1
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..\.local-mysql')
& "$root\server\bin\mysqld.exe" --console "--datadir=$root\data" --bind-address=127.0.0.1 --port=3306 --mysqlx=OFF --character-set-server=utf8mb4
