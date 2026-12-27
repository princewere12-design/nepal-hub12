@echo off
title CloudRig Game Rental Stack Launcher
echo ======================================================
echo   Starting CloudRig Game Rental Services on This PC
echo ======================================================
echo.

echo [1/3] Starting moonlight-web (port 8080)...
start "Moonlight Web" /D "C:\moonlight-web\package" "C:\moonlight-web\package\web-server.exe" run

echo [2/3] Starting Cloudflare HTTPS quick tunnel...
if exist "C:\Program Files (x86)\cloudflared\cloudflared.exe" (
  start "Cloudflare Tunnel" "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://127.0.0.1:8080 --no-autoupdate
) else (
  start "Cloudflare Tunnel" cloudflared tunnel --url http://127.0.0.1:8080 --no-autoupdate
)

echo [3/3] Starting Windows host_agent.py...
start "Host Agent" /D "%~dp0" "%~dp0.venv\Scripts\python.exe" host_agent.py

echo.
echo All 3 services started in separate windows!
echo If Cloudflare prints a new https://*.trycloudflare.com URL,
echo paste it into https://nepal-hub12.vercel.app/admin -> Stream Settings.
echo.
pause
