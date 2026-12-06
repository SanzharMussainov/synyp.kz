# Brings the local site back after Windows sign-in: Docker Desktop, the main database
# container toptap-dev-db-1, then the pinned release on 127.0.0.1:3001
# (scripts/local-app.ps1 start). Meant for the logon task "Synyp local site"
# (docs/SAFE_LOCAL_COMMANDS.md, "Автозапуск после входа в Windows"); safe to run by hand.
# Starts only what already exists: no image pulls, no new containers, no migrations, no
# changes to Docker settings. A running site is only checked. Log without secrets:
# .docker-local\local-autostart.log (git-ignored).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$logDirectory = Join-Path $root '.docker-local'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$log = Join-Path $logDirectory 'local-autostart.log'
function Write-Log([string]$text) {
    Add-Content -LiteralPath $log -Encoding UTF8 -Value ("{0} {1}" -f (Get-Date -Format 's'), ($text -replace 'postgres(ql)?://\S+', '<connection>'))
}
# docker writes progress to stderr; only the exit code matters here.
function Test-Docker { & docker --context desktop-linux info *> $null; $LASTEXITCODE -eq 0 }
function Wait-Until([scriptblock]$condition, [int]$seconds, [string]$what) {
    $deadline = (Get-Date).AddSeconds($seconds)
    while (-not (& $condition)) {
        if ((Get-Date) -gt $deadline) { throw "${what}: not ready after $seconds s" }
        Start-Sleep -Seconds 3
    }
}
try {
    if (-not (Test-Docker)) {
        $desktop = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\Docker Desktop.exe'
        if (-not (Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue)) {
            if (-not (Test-Path -LiteralPath $desktop)) { throw "Docker Desktop not found at $desktop" }
            Start-Process -FilePath $desktop
            Write-Log 'Docker Desktop started'
        }
        Wait-Until { Test-Docker } 300 'Docker'
    }
    $state = & docker --context desktop-linux inspect -f '{{.State.Status}}' toptap-dev-db-1 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'container toptap-dev-db-1 not found; it is not created here' }
    if ($state -ne 'running') {
        & docker --context desktop-linux start toptap-dev-db-1 *> $null
        if ($LASTEXITCODE -ne 0) { throw "docker start toptap-dev-db-1 failed (state was $state)" }
        Write-Log "database container started (was $state)"
    }
    Wait-Until { & docker --context desktop-linux exec toptap-dev-db-1 pg_isready -q *> $null; $LASTEXITCODE -eq 0 } 120 'PostgreSQL'
    # In this process, not a child: local-app.ps1 hands the server to Start-Process with its
    # own log files, so nothing here waits for the server to exit.
    $result = & (Join-Path $PSScriptRoot 'local-app.ps1') start
    Write-Log ('site: ' + (@($result) | Select-Object -Last 1))
} catch {
    Write-Log ('failed: ' + $_.Exception.Message)
    exit 1
}
