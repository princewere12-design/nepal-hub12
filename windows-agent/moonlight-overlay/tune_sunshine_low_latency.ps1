# CloudRig Nepal — RTX 5070 Ti Ultra-Low-Latency Sunshine/Duo Tuning
# Run in PowerShell as Administrator:
#   powershell -ExecutionPolicy Bypass -File "C:\Users\prince\.gemini\antigravity\scratch\game-rental\windows-agent\moonlight-overlay\tune_sunshine_low_latency.ps1"

$ErrorActionPreference = "Stop"
$ConfPath = "C:\Program Files\Duo\config\MacBook.conf"

if (-not (Test-Path $ConfPath)) {
    throw "Config file not found: $ConfPath"
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    throw "Please run this script in PowerShell as Administrator."
}

$BackupPath = "$ConfPath.bak_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
Copy-Item $ConfPath $BackupPath -Force
Write-Host "Backup saved: $BackupPath" -ForegroundColor Gray

$desired = [ordered]@{
    "minimum_fps_target" = "30"
    "nvenc_preset"       = "1"
    "nvenc_twopass"      = "disabled"
    "fec_percentage"     = "20"
}

$lines = [System.Collections.Generic.List[string]](Get-Content $ConfPath)
foreach ($key in $desired.Keys) {
    $val = $desired[$key]
    $found = $false
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match "^\s*$([regex]::Escape($key))\s*=") {
            $lines[$i] = "$key = $val"
            $found = $true
            break
        }
    }
    if (-not $found) {
        $lines.Add("$key = $val")
    }
}

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllLines($ConfPath, $lines, $Utf8NoBom)

Write-Host "Updated $ConfPath with RTX 5070 Ti low-latency settings:" -ForegroundColor Green
Get-Content $ConfPath | Where-Object { $_ -match 'minimum_fps_target|nvenc_|fec_percentage' }
Write-Host ""
Write-Host "Restart Duo / Sunshine (or reboot your PC) so the new encoder settings take effect." -ForegroundColor Yellow
