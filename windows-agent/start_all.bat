@echo off
title CloudRig Game Rental Permanent Supervisor Launcher
echo ============================================================
echo   Starting CloudRig Self-Healing Stream Supervisor
echo ============================================================
echo.
echo Keeps moonlight-web, cloudflared HTTPS tunnel, and host_agent.py
echo running continuously and auto-syncs the tunnel URL to your website!
echo.
wscript.exe "%~dp0start_hidden.vbs"
echo Started in background! Logs:
echo   - "%~dp0supervisor.log"
echo   - "%~dp0agent.log"
echo.
pause
