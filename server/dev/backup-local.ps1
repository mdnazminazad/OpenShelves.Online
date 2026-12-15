param(
    [string]$BackupDir = ''
)

$ErrorActionPreference = 'Stop'
$serverDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

if ([string]::IsNullOrWhiteSpace($BackupDir)) {
    $BackupDir = Join-Path $serverDir 'backups'
} elseif (-not [System.IO.Path]::IsPathRooted($BackupDir)) {
    $BackupDir = Join-Path $serverDir $BackupDir
}
$BackupDir = [System.IO.Path]::GetFullPath($BackupDir)

$listener = Get-NetTCPConnection -State Listen -LocalPort 3306 -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $listener) {
    throw 'MySQL is not listening on port 3306. Start it with run-local.bat, then retry.'
}
$owner = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
if (-not $owner -or $owner.ProcessName -ne 'mysqld') {
    throw 'Port 3306 is not owned by mysqld. Refusing to back up the wrong service.'
}

$databaseDir = Join-Path $BackupDir 'database'
$existingDumps = @(Get-ChildItem -LiteralPath $databaseDir -Filter 'openshelves-*.sql.gz' -File -ErrorAction SilentlyContinue)
$keep = [int][Math]::Max(14, $existingDumps.Count + 1)
$startedAt = (Get-Date).AddSeconds(-3)
$oldBackupDir = [Environment]::GetEnvironmentVariable('BACKUP_DIR', 'Process')
$oldBackupKeep = [Environment]::GetEnvironmentVariable('BACKUP_KEEP', 'Process')
$locationPushed = $false

try {
    $env:BACKUP_DIR = $BackupDir
    $env:BACKUP_KEEP = [string]$keep
    Push-Location $serverDir
    $locationPushed = $true

    Write-Host "Writing database and uploaded-media backup to: $BackupDir"
    Write-Host "Keeping at least $keep SQL dumps so existing backups are not pruned."
    npm run backup
    if ($LASTEXITCODE -ne 0) {
        throw "npm run backup failed with exit code $LASTEXITCODE."
    }

    $latest = Get-ChildItem -LiteralPath $databaseDir -Filter 'openshelves-*.sql.gz' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if (-not $latest -or $latest.LastWriteTime -lt $startedAt) {
        throw 'The backup command finished without creating a new SQL dump.'
    }

    $fileStream = [System.IO.File]::OpenRead($latest.FullName)
    $gzipStream = $null
    try {
        $gzipStream = [System.IO.Compression.GZipStream]::new(
            $fileStream,
            [System.IO.Compression.CompressionMode]::Decompress
        )
        $buffer = New-Object byte[] 65536
        while ($gzipStream.Read($buffer, 0, $buffer.Length) -gt 0) { }
    } finally {
        if ($gzipStream) {
            $gzipStream.Dispose()
        } else {
            $fileStream.Dispose()
        }
    }

    Write-Host "Verified gzip SQL dump: $($latest.FullName)"
    Write-Host ("Dump size: {0:N1} MB" -f ($latest.Length / 1MB))
} finally {
    if ($locationPushed) {
        Pop-Location
    }
    if ($null -eq $oldBackupDir) {
        Remove-Item Env:BACKUP_DIR -ErrorAction SilentlyContinue
    } else {
        $env:BACKUP_DIR = $oldBackupDir
    }
    if ($null -eq $oldBackupKeep) {
        Remove-Item Env:BACKUP_KEEP -ErrorAction SilentlyContinue
    } else {
        $env:BACKUP_KEEP = $oldBackupKeep
    }
}
