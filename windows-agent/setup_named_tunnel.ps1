# CloudRig Nepal — Option B: One-Click Named Cloudflare Tunnel Setup
# Eliminates temporary trycloudflare.com URLs and "stream server unreachable" errors permanently.
#
# Requirements:
#   - A Cloudflare account (free plan works) with a domain added to Cloudflare DNS.
#
# Usage:
#   Right-click -> Run with PowerShell, or run:
#   powershell -ExecutionPolicy Bypass -File ".\setup_named_tunnel.ps1"

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$EnvFile = Join-Path $ScriptDir ".env"
$CfDir = Join-Path $env:USERPROFILE ".cloudflared"
$ConfigPath = Join-Path $CfDir "config.yml"
$CertPath = Join-Path $CfDir "cert.pem"
$TunnelName = "cloudrig"
$LocalService = "http://127.0.0.1:8080"

function Find-Cloudflared {
    $candidates = @(
        "C:\Program Files (x86)\cloudflared\cloudflared.exe",
        "C:\Program Files\cloudflared\cloudflared.exe"
    )
    foreach ($p in $candidates) {
        if (Test-Path $p) { return $p }
    }
    $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    throw "cloudflared is not installed. Install it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
}

$cf = Find-Cloudflared
Write-Host ""
Write-Host "=== CloudRig Nepal — Named Cloudflare Tunnel Setup (Option B) ===" -ForegroundColor Cyan
Write-Host "Using cloudflared: $cf" -ForegroundColor DarkGray

# 1. Authenticate with Cloudflare (one-time browser click)
if (-not (Test-Path $CertPath)) {
    Write-Host ""
    Write-Host "[1/5] Opening browser for Cloudflare login..." -ForegroundColor Yellow
    Write-Host "      Select the domain you want to use and click Authorize." -ForegroundColor Yellow
    & $cf tunnel login
    if (-not (Test-Path $CertPath)) {
        throw "Login did not create $CertPath. Please retry and authorize your domain in the browser."
    }
} else {
    Write-Host "[1/5] Already authenticated ($CertPath found)." -ForegroundColor Green
}

# 2. Create or reuse named tunnel
Write-Host ""
Write-Host "[2/5] Checking tunnel '$TunnelName'..." -ForegroundColor Cyan
$listJson = & $cf tunnel list --output json 2>$null
$existing = $null
if ($listJson) {
    $tunnels = $listJson | ConvertFrom-Json
    $existing = $tunnels | Where-Object { $_.name -eq $TunnelName } | Select-Object -First 1
}

if (-not $existing) {
    Write-Host "      Creating new tunnel '$TunnelName'..." -ForegroundColor Yellow
    & $cf tunnel create $TunnelName
    $listJson = & $cf tunnel list --output json
    $tunnels = $listJson | ConvertFrom-Json
    $existing = $tunnels | Where-Object { $_.name -eq $TunnelName } | Select-Object -First 1
}

if (-not $existing -or -not $existing.id) {
    throw "Could not find or create tunnel '$TunnelName'."
}
$TunnelId = $existing.id
$CredFile = Join-Path $CfDir "$TunnelId.json"
Write-Host "      Tunnel ID: $TunnelId" -ForegroundColor Green

# 3. Ask for permanent subdomain (e.g. stream.yourdomain.com)
Write-Host ""
$Hostname = (Read-Host "[3/5] Enter your permanent subdomain on Cloudflare (e.g. stream.yourdomain.com)").Trim().ToLower()
$Hostname = $Hostname -replace '^https?://', '' -replace '/.*$', ''
if (-not $Hostname -or $Hostname -notmatch '\.') {
    throw "Invalid hostname '$Hostname'. Example: stream.yourdomain.com"
}

# 4. Route DNS + write UTF-8 (no BOM) config.yml
Write-Host ""
Write-Host "[4/5] Routing DNS $Hostname -> $TunnelName..." -ForegroundColor Cyan
& $cf tunnel route dns --overwrite-dns $TunnelName $Hostname

$yaml = @"
tunnel: $TunnelId
credentials-file: $CredFile

ingress:
  - hostname: $Hostname
    service: $LocalService
    originRequest:
      noTLSVerify: true
      connectTimeout: 30s
  - service: http_status:404
"@

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($ConfigPath, $yaml + "`n", $utf8NoBom)
Write-Host "      Saved config: $ConfigPath" -ForegroundColor Green

# Update NAMED_TUNNEL_URL inside windows-agent\.env cleanly (preserving all secrets)
$NamedUrl = "https://$Hostname"
if (Test-Path $EnvFile) {
    $lines = Get-Content $EnvFile
    $updated = $false
    $newLines = foreach ($line in $lines) {
        if ($line -match '^NAMED_TUNNEL_URL=') {
            $updated = $true
            "NAMED_TUNNEL_URL=$NamedUrl"
        } else {
            $line
        }
    }
    if (-not $updated) { $newLines += "NAMED_TUNNEL_URL=$NamedUrl" }
    [System.IO.File]::WriteAllText($EnvFile, ($newLines -join "`r`n") + "`r`n", $utf8NoBom)
}

# 5. Restart CloudRigSupervisor so it switches permanently to Named Tunnel mode
Write-Host ""
Write-Host "[5/5] Restarting CloudRigSupervisor scheduled task..." -ForegroundColor Cyan
Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='python.exe' OR Name='pythonw.exe'" |
    Where-Object { $_.CommandLine -match 'stream_supervisor\.py' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2
Start-ScheduledTask -TaskName "CloudRigSupervisor" -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "DONE! Permanent Option B Named Tunnel configured:" -ForegroundColor Green
Write-Host "  Public URL: $NamedUrl" -ForegroundColor White
Write-Host "  Direct Stream URL (auto-synced to website): $NamedUrl/stream.html?hostId=4081161355&appId=714343245" -ForegroundColor Cyan
Write-Host ""
Write-Host "Wait ~15 seconds for DNS propagation, then verify in supervisor.log." -ForegroundColor DarkGray
