# CloudRig Nepal — One-Click TURN Server Setup for moonlight-web
# Enables Moonlight + Tailscale-grade UDP WebRTC on remote 4G/5G & iPhone!
#
# Supports:
#   1) Cloudflare Realtime TURN (Recommended: 1,000 GB FREE/month)
#   2) Metered.ca OpenRelay     (20 GB FREE/month, static username/credential)

param(
    [ValidateSet("cloudflare", "metered")]
    [string]$Provider = "",
    [string]$KeyId = "",
    [string]$ApiToken = "",
    [string]$Username = "",
    [string]$Credential = "",
    [string]$TurnHost = "global.relay.metered.ca",
    [switch]$IncludeNat1to1
)

$ErrorActionPreference = "Stop"
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$MoonlightDir = "C:\moonlight-web\package"
$ServerDir = Join-Path $MoonlightDir "server"
$ConfigPath = Join-Path $ServerDir "config.json"
$WebServerExe = Join-Path $MoonlightDir "web-server.exe"
$OverlayDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PythonExe = Join-Path (Split-Path -Parent $OverlayDir) ".venv\Scripts\python.exe"
if (-not (Test-Path $PythonExe)) { $PythonExe = "python" }

if (-not $Provider) {
    Write-Host ""
    Write-Host "=== CloudRig WebRTC TURN Setup ===" -ForegroundColor Cyan
    Write-Host "1) Cloudflare Realtime TURN (Recommended - 1,000 GB free/month)"
    Write-Host "2) Metered.ca OpenRelay     (20 GB free/month)"
    $choice = Read-Host "Choose 1 or 2"
    $Provider = if ($choice -eq "2") { "metered" } else { "cloudflare" }
}

if (-not (Test-Path $ServerDir)) {
    throw "Directory not found: $ServerDir"
}

$WebrtcBlock = [ordered]@{
    ice_servers = @(
        [ordered]@{
            urls = @("stun:stun.l.google.com:19302", "stun:stun1.l.google.com:3478")
            username = ""
            credential = ""
        }
    )
    ice_server_script = $null
    port_range = [ordered]@{ min = 50700; max = 50750 }
    nat_1to1 = $null
    include_loopback_candidates = $true
}

if ($IncludeNat1to1) {
    $pubIp = (Invoke-RestMethod "https://api.ipify.org" -TimeoutSec 5).Trim()
    $WebrtcBlock.nat_1to1 = [ordered]@{
        ips = @($pubIp)
        ice_candidate_type = "host"
    }
    Write-Host "Added nat_1to1 public IP: $pubIp" -ForegroundColor Gray
}

if ($Provider -eq "cloudflare") {
    if (-not $KeyId)    { $KeyId    = Read-Host "Enter Cloudflare TURN Key ID (uid)" }
    if (-not $ApiToken) { $ApiToken = Read-Host "Enter Cloudflare TURN API Token (secret)" }
    $KeyId = $KeyId.Trim()
    $ApiToken = $ApiToken.Trim()
    if (-not $KeyId -or -not $ApiToken) {
        throw "Both Cloudflare TURN Key ID and API Token are required."
    }

    Write-Host "Testing Cloudflare TURN credentials..." -ForegroundColor Yellow
    $headers = @{
        "Authorization" = "Bearer $ApiToken"
        "Content-Type"  = "application/json"
    }
    $body = '{"ttl": 86400}'
    $testResp = Invoke-RestMethod `
        -Method Post `
        -Uri "https://rtc.live.cloudflare.com/v1/turn/keys/$KeyId/credentials/generate-ice-servers" `
        -Headers $headers `
        -Body $body `
        -TimeoutSec 12

    if (-not $testResp.iceServers) {
        throw "Cloudflare API did not return iceServers. Double-check your Key ID and API Token."
    }
    Write-Host "Cloudflare TURN credentials verified!" -ForegroundColor Green

    $TurnEnvPath = Join-Path $ServerDir "turn.env"
    $HelperDst = Join-Path $ServerDir "fetch_cloudflare_turn.py"
    $HelperBat = Join-Path $ServerDir "fetch_cloudflare_turn.bat"

    [System.IO.File]::WriteAllText(
        $TurnEnvPath,
        "CLOUDFLARE_TURN_KEY_ID=$KeyId`nCLOUDFLARE_TURN_API_TOKEN=$ApiToken`n",
        $Utf8NoBom
    )
    Copy-Item (Join-Path $OverlayDir "fetch_cloudflare_turn.py") $HelperDst -Force
    [System.IO.File]::WriteAllText(
        $HelperBat,
        "@echo off`r`n`"$PythonExe`" `"$HelperDst`"`r`n",
        $Utf8NoBom
    )

    $WebrtcBlock.ice_server_script = $HelperBat
} else {
    if (-not $Username)   { $Username   = Read-Host "Enter Metered.ca TURN username" }
    if (-not $Credential) { $Credential = Read-Host "Enter Metered.ca TURN credential (password)" }
    $Username = $Username.Trim()
    $Credential = $Credential.Trim()
    $TurnHost = $TurnHost.Trim()
    if (-not $Username -or -not $Credential) {
        throw "Both Metered.ca username and credential are required."
    }

    $WebrtcBlock.ice_servers = @(
        [ordered]@{
            urls = @("stun:stun.relay.metered.ca:80", "stun:stun.l.google.com:19302")
            username = ""
            credential = ""
        },
        [ordered]@{
            urls = @(
                "turn:${TurnHost}:80",
                "turn:${TurnHost}:80?transport=tcp",
                "turn:${TurnHost}:443",
                "turns:${TurnHost}:443?transport=tcp"
            )
            username = $Username
            credential = $Credential
        }
    )
}

$ConfigObj = [ordered]@{
    data_storage = [ordered]@{
        type = "json"
        path = "server/data.json"
        session_expiration_check_interval = [ordered]@{ secs = 300; nanos = 0 }
    }
    webrtc = $WebrtcBlock
    web_server = [ordered]@{
        bind_address = "0.0.0.0:8080"
        certificate = $null
        url_path_prefix = ""
        session_cookie_secure = $false
        session_cookie_expiration = [ordered]@{ secs = 86400; nanos = 0 }
        first_login_create_admin = $true
        first_login_assign_global_hosts = $true
        forwarded_header = $null
    }
    moonlight = [ordered]@{
        default_http_port = 47989
        pair_device_name = "roth"
    }
    log = [ordered]@{
        level_filter = "INFO"
        file_path = $null
        dev_venator = $false
    }
}

$json = $ConfigObj | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText($ConfigPath, $json, $Utf8NoBom)

Write-Host "Validating config with web-server.exe config print..." -ForegroundColor Yellow
Push-Location $MoonlightDir
try {
    & $WebServerExe -c $ConfigPath config print | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "web-server.exe rejected generated config.json"
    }
} finally {
    Pop-Location
}
Write-Host "Config validated: $ConfigPath" -ForegroundColor Green

Write-Host "Restarting web-server.exe (supervisor will relaunch it automatically)..." -ForegroundColor Yellow
Get-Process web-server -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 6
$running = Get-Process web-server -ErrorAction SilentlyContinue
if ($running) {
    Write-Host "web-server.exe is back online (PID $($running.Id)) with TURN enabled!" -ForegroundColor Green
} else {
    Write-Host "Starting web-server.exe directly..." -ForegroundColor Yellow
    Start-Process -FilePath $WebServerExe -ArgumentList "run" -WorkingDirectory $MoonlightDir -WindowStyle Hidden
    Start-Sleep -Seconds 3
    Write-Host "web-server.exe started with TURN enabled!" -ForegroundColor Green
}
