# Collects the encrypted Synyp backups from the server to the owner's computer, the second
# storage when there is no second server (docs/DEPLOY_PRODUCTION.md, 10.5). Run daily by a
# Windows scheduled task; safe to run by hand. The archives stay encrypted: the private key
# is not needed here. ASCII only (Windows PowerShell 5.1).
#   powershell -NoProfile -ExecutionPolicy Bypass -File pull-backups.ps1 -Server user@host `
#     -KeyFile <ssh key> -KnownHosts <pinned host keys> -Target <folder>
# The key is limited on the server to ops/backup/pull-gate.sh: "list", "mark" and scp of an
# archive. scp -O keeps the old protocol, where the server sees which file is requested.
# Every archive is checked against its sha256 before it gets its final name. After a full
# pull the marker offsite-last-success is written on the server for ops/monitor/check.sh,
# then copies older than KeepDays are deleted here (the newest seven pairs always stay).
param(
    [Parameter(Mandatory = $true)][string]$Server,
    [Parameter(Mandatory = $true)][string]$KeyFile,
    [Parameter(Mandatory = $true)][string]$KnownHosts,
    [Parameter(Mandatory = $true)][string]$Target,
    [string]$RemoteDir = '/var/lib/synyp/backup',
    [ValidateRange(7, 3650)][int]$KeepDays = 30
)
$ErrorActionPreference = 'Stop'
$pattern = '^synyp-[a-zA-Z0-9.-]+\.(dump|tar)\.gpg$'
if ($RemoteDir -notmatch '^/[a-zA-Z0-9_./-]+$') { throw 'RemoteDir: unexpected characters' }
New-Item -ItemType Directory -Force -Path $Target | Out-Null
$log = Join-Path $Target 'pull.log'
function Write-Log([string]$text) {
    $line = '{0} {1}' -f (Get-Date -Format 's'), $text
    Add-Content -LiteralPath $log -Encoding UTF8 -Value $line
    Write-Output $line
}
$options = @('-q', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'IdentitiesOnly=yes',
    '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=20', '-o', "UserKnownHostsFile=$($KnownHosts -replace '\\', '/')",
    '-i', $KeyFile)
try {
    # Reads the names first, so a half-written run on the server is never taken: an archive
    # counts only when its .sha256 file exists (ops/backup/create.sh writes it last).
    $names = @(& ssh @options $Server 'list')
    if ($LASTEXITCODE -ne 0) { throw "server is not reachable (ssh code $LASTEXITCODE)" }
    $names = @($names | ForEach-Object { $_.Trim() -replace '\.sha256$', '' } | Where-Object { $_ -match $pattern })
    if ($names.Count -eq 0) { throw 'no archives on the server' }
    $new = 0
    foreach ($name in $names) {
        $final = Join-Path $Target $name
        if ((Test-Path -LiteralPath $final) -and (Test-Path -LiteralPath "$final.sha256")) { continue }
        $partial = Join-Path $Target "$name.partial"
        & scp -O @options "${Server}:$RemoteDir/$name" $partial
        if ($LASTEXITCODE -ne 0) { throw "download failed: $name" }
        & scp -O @options "${Server}:$RemoteDir/$name.sha256" "$partial.sha256"
        if ($LASTEXITCODE -ne 0) { throw "download failed: $name.sha256" }
        $expected = ((Get-Content -LiteralPath "$partial.sha256" -TotalCount 1) -split '\s+')[0]
        $actual = (Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash
        if ($expected -notmatch '^[a-f0-9]{64}$' -or $actual -ne $expected) { throw "checksum mismatch: $name" }
        Move-Item -Force -LiteralPath $partial -Destination $final
        Move-Item -Force -LiteralPath "$partial.sha256" -Destination "$final.sha256"
        $new++
    }
    & ssh @options $Server 'mark'
    if ($LASTEXITCODE -ne 0) { throw 'the marker was not written on the server' }
    # Archives only, by exact name; the key and other files in the folder are never touched.
    $removed = 0
    foreach ($kind in @('^synyp-[0-9][a-zA-Z0-9.-]*\.dump\.gpg$', '^synyp-avatars-[a-zA-Z0-9.-]+\.tar\.gpg$')) {
        $files = @(Get-ChildItem -LiteralPath $Target -File | Where-Object { $_.Name -match $kind } | Sort-Object Name -Descending)
        foreach ($file in @($files | Select-Object -Skip 7)) {
            if ($file.Name -notmatch '-(\d{8})T\d{6}Z-') { continue }
            $taken = [datetime]::ParseExact($Matches[1], 'yyyyMMdd', [Globalization.CultureInfo]::InvariantCulture)
            if ($taken -lt (Get-Date).AddDays(-$KeepDays)) {
                Remove-Item -Force -LiteralPath $file.FullName
                Remove-Item -Force -LiteralPath "$($file.FullName).sha256" -ErrorAction SilentlyContinue
                $removed++
            }
        }
    }
    Write-Log "OK: $new new, $($names.Count) on the server, $removed old removed here"
    exit 0
} catch {
    Write-Log "FAILED: $($_.Exception.Message)"
    exit 1
}
