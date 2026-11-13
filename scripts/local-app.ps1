param([Parameter(Mandatory)][ValidateSet('start','stop','status')][string]$Action)
$ErrorActionPreference = 'Stop'
$releases = Join-Path $env:LOCALAPPDATA 'Synyp\releases'
# Release of 5 November 2026 (10 migrations); still recognised when its process is running.
$legacyRelease = Join-Path $releases '44c9b8113faacc90323cbe6d011661556dc33e88'
# current.txt names the release that matches the main database
# (npm run local:release -- --activate checks the migrations before writing it).
$current = Join-Path $releases 'current.txt'
$release = $legacyRelease
if (Test-Path -LiteralPath $current) {
    $pinned = (Get-Content -LiteralPath $current -Raw).Trim()
    if ($pinned -notmatch '^[0-9a-f]{40}$') { throw 'Unexpected current.txt in the releases folder.' }
    $release = Join-Path $releases $pinned
}
$launcher = Join-Path $PSScriptRoot 'local-server.mjs'
$root = Split-Path -Parent $PSScriptRoot
# The process started by this script is recognised by its id and start time, recorded at
# start; comparing command-line text alone failed for the Cyrillic project path.
$pidFile = Join-Path $root '.docker-local\local-app.pid.json'
function Get-StartStamp($p) { $p.StartTime.ToUniversalTime().ToString('o') }
# The pinned release matches the main database. A project build may come from any branch,
# so it is used only with an explicit opt-in after npm run db:schema-check.
$appDirectory = if (Test-Path -LiteralPath (Join-Path $release '.next/BUILD_ID')) { $release } elseif ($env:SYNYP_LOCAL_ALLOW_PROJECT_BUILD -eq '1') { $root } else { $null }
$port = 3001
$listener = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq $port)
if ($listener.Count) {
    if ($listener.Count -ne 1 -or $listener[0].LocalAddress -ne '127.0.0.1') { throw 'Unexpected listener; refusing to operate.' }
    $ownerId = $listener[0].OwningProcess
    $process = Get-Process -Id $ownerId
    $command = (Get-CimInstance Win32_Process -Filter "ProcessId=$ownerId").CommandLine
    $absolute = $command -match ([regex]::Escape('"' + $launcher + '"') + '$')
    # Earlier cutover started node with a relative launcher. Require a native module loaded from that exact release too.
    $legacy = $command -match '\sstart-local-weekly\.cjs$' -and @($process.Modules | Where-Object { $_.FileName.StartsWith($legacyRelease + '\', [StringComparison]::OrdinalIgnoreCase) }).Count -gt 0
    $recorded = $false
    if (Test-Path -LiteralPath $pidFile) {
        $saved = Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json
        $recorded = ($saved.pid -eq $ownerId) -and ($saved.started -eq (Get-StartStamp $process))
    }
    if ($process.ProcessName -ne 'node' -or -not ($recorded -or $absolute -or $legacy)) {
        "Expected launcher: $launcher"
        "Listener command line: $command"
        throw 'Port 3001 belongs to an unverified process. It was left running.'
    }
    if ($Action -eq 'stop') { Stop-Process -InputObject $process; $process.WaitForExit(10000) | Out-Null; if (-not $process.HasExited) {throw 'Stop timed out'}; 'Synyp stopped'; return }
    $health = Invoke-RestMethod -TimeoutSec 5 -Uri "http://127.0.0.1:$port/api/health"
    if (-not $health.ready) { throw 'Synyp is running but not ready' }
    "Synyp ready: http://127.0.0.1:$port (PID $ownerId)"
    return
}
if ($Action -ne 'start') { 'Synyp stopped'; return }
if (-not $appDirectory) { throw 'Pinned release not found. Starting the project build against the main database requires SYNYP_LOCAL_ALLOW_PROJECT_BUILD=1 after npm run db:schema-check.' }
if (-not (Test-Path -LiteralPath (Join-Path $appDirectory '.next/BUILD_ID') -PathType Leaf)) { throw 'Build the application with npm run build before starting.' }
$env:SYNYP_CONFIG_FILE = (Resolve-Path -LiteralPath (Join-Path $root '.env.local')).Path
# Server output of the latest start, for diagnosis (git-ignored, overwritten on each start).
$logs = Join-Path $root '.docker-local'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$outLog = Join-Path $logs 'local-app.out.log'
$errLog = Join-Path $logs 'local-app.err.log'
$process = Start-Process -FilePath (Get-Command node.exe).Source -WorkingDirectory $appDirectory -ArgumentList ('"' + $launcher + '"') -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errLog -PassThru
"Starting $appDirectory"
@{ pid = $process.Id; started = (Get-StartStamp $process) } | ConvertTo-Json | Set-Content -LiteralPath $pidFile -Encoding ASCII
function Show-StartLog {
    foreach ($file in @($errLog, $outLog)) {
        if (Test-Path -LiteralPath $file) {
            "--- $(Split-Path -Leaf $file) (last lines)"
            Get-Content -LiteralPath $file -Tail 25 | ForEach-Object { $_ -replace 'postgres(ql)?://\S+', '<connection>' }
        }
    }
    try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -Uri "http://127.0.0.1:$port/api/health"; "health: $($r.StatusCode) $($r.Content)" }
    catch { "health: $($_.Exception.Message)" }
    try { "listener PIDs: " + ((Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction Stop).OwningProcess -join ', ') + "; started PID $($process.Id)" } catch { "listener: none" }
}
for ($i = 0; $i -lt 30; $i++) {
    if ($process.HasExited) { Show-StartLog; throw 'Synyp exited before health became ready' }
    try {
        $health = Invoke-RestMethod -TimeoutSec 2 -Uri "http://127.0.0.1:$port/api/health"
        if ($health.ready -and (Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort $port).OwningProcess -eq $process.Id) { "Synyp ready: http://127.0.0.1:$port"; return }
    } catch { }
    Start-Sleep -Seconds 1
}
Show-StartLog
if (-not $process.HasExited) { Stop-Process -InputObject $process }
throw 'Health timeout. Check the existing local PostgreSQL container, runtime configuration and schema compatibility (npm run db:schema-check).'
