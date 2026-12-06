# Brings the local site back after Windows sign-in: Docker Desktop, the main database
# container toptap-dev-db-1, then the pinned release on 127.0.0.1:3001
# (scripts/local-app.ps1 start). Started by the owner's shortcut in the Startup folder
# (docs/SAFE_LOCAL_COMMANDS.md, autostart section); safe to run by hand. ASCII only:
# Windows PowerShell 5.1 reads a file without BOM in the ANSI code page.
# Starts only what already exists: no image pulls, no new containers, no migrations, no
# changes to Docker settings. A running site is only checked. Log without secrets:
# .docker-local\local-autostart.log (git-ignored).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$logDirectory = Join-Path $root '.docker-local'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$log = Join-Path $logDirectory 'local-autostart.log'
$container = 'toptap-dev-db-1'
$docker = @(
    (Get-Command docker.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source),
    (Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'),
    (Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe')
) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1

function Write-Log([string]$text) {
    Add-Content -LiteralPath $log -Encoding UTF8 -Value ("{0} {1}" -f (Get-Date -Format 's'), ($text -replace 'postgres(ql)?://\S+', '<connection>'))
}

# Runs a program outside PowerShell's native-command handling: in Windows PowerShell 5.1
# redirected stderr turns into a terminating error under ErrorActionPreference Stop, and a
# docker call can hang while Docker Desktop starts. Returns the exit code (-1 when the
# time limit passed and the process was killed) and the trimmed standard output.
function Invoke-Program([string]$file, [string[]]$arguments, [int]$seconds) {
    foreach ($argument in $arguments) {
        if ($argument -match '[\s"]') { throw "argument needs quoting: $argument" }
    }
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $file
    $info.Arguments = $arguments -join ' '
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $process = [System.Diagnostics.Process]::Start($info)
    try {
        # Both pipes are drained, so a chatty stderr cannot block the program.
        $output = $process.StandardOutput.ReadToEndAsync()
        $null = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit($seconds * 1000)) {
            try { $process.Kill() } catch { }
            return [pscustomobject]@{ Code = -1; Output = '' }
        }
        $text = if ($output.Wait(5000)) { $output.Result.Trim() } else { '' }
        [pscustomobject]@{ Code = $process.ExitCode; Output = $text }
    } finally {
        $process.Dispose()
    }
}
function Invoke-Docker([string[]]$arguments, [int]$seconds = 20) {
    Invoke-Program $docker (@('--context', 'desktop-linux') + $arguments) $seconds
}
# The engine answers: lighter than docker info, which also runs every CLI plugin and took
# over 10 s under load. The generous limit is for a busy machine right after sign-in.
function Test-Engine { (Invoke-Docker @('version', '-f', '{{.Server.Version}}') 60).Code -eq 0 }
function Wait-Until([scriptblock]$condition, [int]$seconds, [string]$what) {
    $deadline = (Get-Date).AddSeconds($seconds)
    while (-not (& $condition)) {
        if ((Get-Date) -gt $deadline) { throw "${what}: not ready after $seconds s" }
        Start-Sleep -Seconds 3
    }
}
function Start-LocalSite {
    if (-not $docker) { throw 'docker.exe not found' }
    if (-not (Test-Engine)) {
        if (-not (Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue)) {
            $desktop = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\Docker Desktop.exe'
            if (-not (Test-Path -LiteralPath $desktop)) { $desktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe' }
            if (-not (Test-Path -LiteralPath $desktop)) { throw 'Docker Desktop.exe not found' }
            Start-Process -FilePath $desktop
            Write-Log 'Docker Desktop started'
        }
        Wait-Until { Test-Engine } 300 'Docker'
        Write-Log 'Docker ready'
    }
    $inspect = Invoke-Docker @('inspect', '-f', '{{.State.Status}}', $container)
    if ($inspect.Code -ne 0) { throw "container $container not found; it is not created here" }
    if ($inspect.Output -ne 'running') {
        if ((Invoke-Docker @('start', $container) 60).Code -ne 0) { throw "docker start $container failed (state was $($inspect.Output))" }
        Write-Log "database container started (was $($inspect.Output))"
    }
    Wait-Until { (Invoke-Docker @('exec', $container, 'pg_isready', '-q') 15).Code -eq 0 } 120 'PostgreSQL'
    # In this process, not a child: local-app.ps1 hands the server to Start-Process with its
    # own log files, so nothing here waits for the server. Each line it prints is logged,
    # including the server log excerpt it shows when the start fails.
    & (Join-Path $PSScriptRoot 'local-app.ps1') start | ForEach-Object { Write-Log ('site: ' + $_) }
}

# Dot-sourcing (. .\scripts\local-autostart.ps1) only defines the functions, for checks.
if ($MyInvocation.InvocationName -ne '.') {
    try { Start-LocalSite } catch { Write-Log ('failed: ' + $_.Exception.Message); exit 1 }
}
