# Windows Host Agent & Complete Setup Guide

This guide walks you step-by-step through deploying the entire **Mobile-Browser Pay-to-Play PC Game Rental System**:

1. Setting up **Supabase** (PostgreSQL + RLS + Private Screenshot Storage)
2. Deploying the **Next.js** app to **Vercel**
3. Configuring your **Windows Host PC** (`GameGuest` via Duo Stream, `moonlight-web`, Cloudflare Tunnel, `host_agent.py`, and `lockdown.ahk`)

---

## Step 1: Set Up Supabase Database & Storage

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New Query**.
3. Copy the entire contents of [`supabase/schema.sql`](../supabase/schema.sql) and click **Run**.
   - This creates:
     - `public.packages` (seeded with `30 Mins = Rs 50`, `1 Hour = Rs 90`, `2 Hours = Rs 160`)
     - `public.sessions` (with a unique partial index preventing two simultaneous `active` sessions)
     - `public.system_config` (single row `id = 1`)
     - Strict Row Level Security (RLS) policies
     - Private storage bucket `payment-screenshots` (5 MB max, PNG/JPG/WebP)
4. Go to **Storage** and verify the `payment-screenshots` bucket exists with **Public = OFF (Private)**.
   - *(If your project blocked creating it via SQL, create it manually in Storage → New Bucket → name `payment-screenshots`, Private, 5 MB limit.)*
5. Go to **Settings → API** and copy:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role secret` key → `SUPABASE_SERVICE_ROLE_KEY` (**never expose publicly!**)

---

## Step 2: Deploy Next.js Frontend & Backend API to Vercel

1. Push this repository to GitHub (confirm `.env.local` and `windows-agent/.env` are NOT committed — they are already in `.gitignore`).
2. Import the repo into [vercel.com](https://vercel.com) → **Add New Project**.
3. Add these **Environment Variables** in Vercel (**Settings → Environment Variables**):

| Variable | Example / Description |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://abcdefgh.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Your Supabase `anon` key |
| `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase `service_role` key (Server-Only) |
| `ADMIN_PASSWORD` | Strong password for logging into `/admin` |
| `SESSION_COOKIE_SECRET` | 64-char random hex (`openssl rand -hex 32`) |
| `AGENT_SECRET` | Long random secret shared with `windows-agent/.env` |

4. Click **Deploy**.
5. Once live, open `https://your-app.vercel.app/admin`, log in with `ADMIN_PASSWORD`, and configure:
   - **WebRTC Stream URL** (after completing Step 3C below)
   - **eSewa / Fonepay QR Image URL** (defaults to `/qr.jpg` already bundled in `public/qr.jpg`, or paste any custom image URL)
   - Package prices & durations if you want to customize them.

---

## Step 3: Set Up the Windows Gaming PC

### 3A. Create a Restricted Guest Account (`GameGuest`) via Duo Stream

1. Create a **standard (non-Administrator)** Windows user named `GameGuest`:
   - Open **Settings → Accounts → Other users → Add account** (or run in Admin PowerShell):
     ```powershell
     net user GameGuest "StrongGuestPass123!" /add
     ```
2. Install **Duo Stream** (or configure Sunshine/Apollo for the `GameGuest` session) so players connect inside the isolated `GameGuest` desktop session rather than your admin desktop.
3. Log into `GameGuest` once to:
   - Confirm only the intended game(s) are accessible on Desktop/launcher.
   - Disable unnecessary system notifications, OneDrive prompts, and browser shortcuts.
   - Keep `GameGuest` as a **Standard User** (never Administrator).
4. Optional hardening inside `GameGuest`:
   - Use **Group Policy** (`gpedit.msc` on Windows Pro) or Registry to disable `Ctrl+Alt+Del` Task Manager / Sign Out options while keeping your admin account untouched.

### 3B. Install & Run `moonlight-web` (`moonlight-web-stream`)

1. Download or build [`moonlight-web-stream`](https://github.com/MrCreativ3001/moonlight-web-stream) on your Windows host.
2. Pair it with your Sunshine / Duo Stream host (`localhost` / local IP) so streaming works from a local browser (e.g. `http://127.0.0.1:8080`).
3. Ensure WebRTC audio, gamepad passthrough, and touch controls work smoothly on your phone over Wi-Fi first.
4. *(Recommended)* Install `moonlight-web` as a Windows Service using [NSSM](https://nssm.cc/) (for example, service name `moonlight-web`), so `host_agent.py` can cleanly restart it via `net stop` / `net start` whenever a player's time expires!
   ```powershell
   # Example using NSSM (run in Admin PowerShell)
   nssm install moonlight-web "C:\path\to\web-server.exe"
   nssm set moonlight-web AppDirectory "C:\path\to\moonlight-web"
   nssm start moonlight-web
   ```

### 3C. Expose `moonlight-web` Over HTTPS with Cloudflare Tunnel (`cloudflared`)

Mobile browsers require **HTTPS** for WebRTC, clipboard, and gamepad APIs inside an `<iframe>`.

1. Install Cloudflare Tunnel (`cloudflared`):
   ```powershell
   winget install Cloudflare.cloudflared
   ```
2. Authenticate and create a named tunnel (requires a domain on Cloudflare):
   ```powershell
   cloudflared tunnel login
   cloudflared tunnel create game-stream
   cloudflared tunnel route dns game-stream stream.yourdomain.com
   ```
   *(For quick testing before using a custom domain, you can run `cloudflared tunnel --url http://127.0.0.1:8080`, which prints a temporary `https://*.trycloudflare.com` URL.)*
3. Configure `C:\Users\<YourUser>\.cloudflared\config.yml`:
   ```yaml
   tunnel: <TUNNEL-UUID>
   credentials-file: C:\Users\<YourUser>\.cloudflared\<TUNNEL-UUID>.json

   ingress:
     - hostname: stream.yourdomain.com
       service: http://127.0.0.1:8080
     - service: http_status:404
   ```
4. Install `cloudflared` as a Windows Service so it starts automatically on boot:
   ```powershell
   cloudflared service install
   ```
5. Verify `https://stream.yourdomain.com` allows being framed by your Vercel domain (check `moonlight-web` headers — do not send `X-Frame-Options: DENY`).
6. Copy `https://stream.yourdomain.com` into **Admin Dashboard → Stream & Payment Settings → WebRTC Stream URL**.

### 3D. Install & Configure `host_agent.py`

1. Install **Python 3.10+** on Windows (check **"Add Python to PATH"** during setup).
2. Open PowerShell inside the `windows-agent` folder:
   ```powershell
   cd C:\path\to\game-rental\windows-agent
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```
3. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
4. Edit `windows-agent/.env`:
   ```env
   API_URL=https://your-game-rental-app.vercel.app
   AGENT_SECRET=your_exact_agent_secret_matching_vercel
   GAME_EXE_NAME=GTA5.exe
   STREAM_SERVICE_NAME=moonlight-web
   POLL_INTERVAL_SECONDS=5
   ```
   *(Note: `GAME_EXE_NAME` supports comma-separated exe names, e.g. `GTA5.exe,cs2.exe`. Leave `STREAM_SERVICE_NAME` empty if you aren't using a Windows service yet.)*
5. Test it manually:
   ```powershell
   .\.venv\Scripts\python.exe host_agent.py
   ```
   - Watch the console and `agent.log` for `Heartbeat OK — idle`.
   - Open your website `/` on your phone: the badge should turn green **`Available Now`** within 5 seconds!
   - *(Note: stopping/restarting Windows services via `net stop` / `net start` requires Administrator privileges. Run `host_agent.py` as an elevated Scheduled Task — see 3F below.)*

### 3E. Install AutoHotkey v2 & Test `lockdown.ahk`

1. Install **AutoHotkey v2** from [autohotkey.com](https://www.autohotkey.com/) (or `winget install AutoHotkey.AutoHotkey`).
2. Double-click `windows-agent\lockdown.ahk` to test:
   - `Win`, `Alt+Tab`, `Alt+Esc`, `Alt+F4`, `Ctrl+Shift+Esc`, and `Ctrl+Esc` are blocked.
   - Press **`Ctrl + Alt + Shift + F12`** to exit the lockdown script during maintenance (you'll hear a confirmation beep and see a brief tooltip).

### 3F. Auto-Start on Login

#### 1. Auto-start `lockdown.ahk` inside `GameGuest`
1. Log into `GameGuest`.
2. Press `Win + R`, type `shell:startup`, and press Enter.
3. Create a shortcut pointing to `C:\path\to\game-rental\windows-agent\lockdown.ahk` (or `"C:\Program Files\AutoHotkey\v2\AutoHotkey64.exe" "C:\path\to\lockdown.ahk"`).

#### 2. Auto-start `host_agent.py` (with Administrator privileges for `taskkill` + `net stop/start`)
Use **Windows Task Scheduler** (`taskschd.msc`) from your Admin account:
1. Click **Create Task...**
2. **General**:
   - Name: `GameRentalHostAgent`
   - Select **Run whether user is logged on or not** (or **Run only when user is logged on** if you want `LockWorkStation` to reliably lock the interactive session — **recommended**: create the task to run as `SYSTEM` or run on `GameGuest` logon with highest privileges; test `LockWorkStation` once with Force Stop!).
   - Check **Run with highest privileges**.
3. **Triggers → New**:
   - Begin the task: **At log on** (Any user, or specifically `GameGuest`) — and optionally add a second trigger **At startup**.
4. **Actions → New**:
   - Program/script: `C:\path\to\game-rental\windows-agent\.venv\Scripts\pythonw.exe` *(use `python.exe` while testing so you can see the window)*
   - Add arguments: `host_agent.py`
   - Start in: `C:\path\to\game-rental\windows-agent`
5. **Settings**:
   - Uncheck *Stop the task if it runs longer than 3 days*.
   - Check *If the task fails, restart every 1 minute*.

---

## Quick Verification Checklist

- [ ] `supabase/schema.sql` executed; `payment-screenshots` bucket is Private.
- [ ] Vercel site loads `/`, shows live packages (`Rs 50`, `Rs 90`, `Rs 160`) and QR code.
- [ ] `host_agent.py` is polling and `/` displays **`Available Now`**.
- [ ] Submitting a booking on mobile redirects to `/session/<token>` showing **Waiting for Admin Approval**.
- [ ] Opening `/admin`, inspecting the screenshot, and clicking **Approve & Start Timer** auto-launches the fullscreen `<iframe>` on the phone within 3 seconds.
- [ ] Clicking **Force Stop Now** (or letting timer hit `00:00`) unmounts the `<iframe>` immediately on mobile, and within ~5 seconds `host_agent.py` kills the game, restarts `moonlight-web`, and locks Windows.
