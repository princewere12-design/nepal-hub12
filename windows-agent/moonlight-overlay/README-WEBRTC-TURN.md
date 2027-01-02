# Enabling Moonlight + Tailscale Quality & Remote iPhone WebRTC

Why you need this for remote 4G/5G and iPhone players:
- `trycloudflare.com` quick tunnels proxy **TCP/HTTPS/WSS only**, not UDP WebRTC.
- **Desktop & Android** can fall back to TCP WebSocket, which has higher latency when a packet drops.
- **iPhone (Safari AND Chrome)** both use Apple WebKit, which lacks standard `MediaSource` (and `moonlight-web` does not support `ManagedMediaSource`), so iPhones **require WebRTC + native `<video>` hardware decoding**.

## Option A (Recommended — Works for 100% of Remote iPhones & 4G/5G Players)
Add a free **TURN server** (Cloudflare Calls TURN or Metered.ca OpenRelay) to `C:\moonlight-web\package\server\config.json`:

1. Copy `config.json.example` to `C:\moonlight-web\package\server\config.json`.
2. Replace `REPLACE_WITH_TURN_HOST`, `REPLACE_WITH_TURN_USERNAME`, and `REPLACE_WITH_TURN_CREDENTIAL` with your TURN credentials from Cloudflare Calls or Metered.ca.
3. If your ISP uses CGNAT, remove the `"nat_1to1"` block so WebRTC relies on STUN/TURN cleanly.
4. Restart `web-server.exe` (or reboot the PC so `CloudRigSupervisor` restarts it).

## Option B (Direct UDP — No TURN Cost, Lowest Possible Latency)
If your ISP gives you a public IP (`49.244.128.187`, not behind CGNAT):
1. Remove the second (`turn:...`) entry from `ice_servers` in `C:\moonlight-web\package\server\config.json`.
2. Forward **UDP ports `50700-50750`** on your router to this PC (`192.168.2.7`).
3. Allow UDP `50700-50750` in Windows Firewall (run in **Admin PowerShell**):
   ```powershell
   New-NetFirewallRule -DisplayName "Moonlight WebRTC UDP" -Direction Inbound -Protocol UDP -LocalPort 50700-50750 -Action Allow
   ```
4. Restart `web-server.exe`.

## Option C (Verify JSON Before Starting)
```powershell
C:\moonlight-web\package\web-server.exe config print
```
Make sure it prints valid JSON with zero errors before restarting `web-server.exe`.
