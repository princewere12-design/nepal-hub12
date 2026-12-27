# Mobile-Browser Pay-to-Play PC Game Rental System

A complete, production-ready web platform and Windows host agent allowing players to open a website on their **mobile phone browser** (Chrome/Safari), pay in **NPR (Rs)** via eSewa/Fonepay QR, wait for admin approval, and play fullscreen WebRTC game streams from a Windows PC **without installing Moonlight or Tailscale**.

## Project Structure

- `supabase/schema.sql` — Complete PostgreSQL schema (`packages`, `sessions`, `system_config`), RLS policies, single-active-session partial unique index, default NPR seed data, and private `payment-screenshots` bucket setup.
- `src/app/page.tsx` — Mobile-first dark gaming storefront with live PC status badge, NPR packages, QR preview, and checkout form.
- `src/app/session/[token]/page.tsx` — Waiting screen (auto-polls every 3s), protected fullscreen `<iframe>` player with collapsible floating HUD pill, and instant unmount on expiry/stop.
- `src/app/admin/page.tsx` — Password-protected admin console (HMAC-signed HTTP-only cookie) with pending queue, screenshot viewer, one-click approve/reject, active timer controls (`+15m`, `+30m`, `Force Stop`), stream/QR config, and package manager.
- `src/app/api/...` — Server-side Next.js Route Handlers using the Supabase `SERVICE_ROLE_KEY`.
- `windows-agent/` — Python 3.10+ control agent (`host_agent.py`), AutoHotkey v2 lockdown (`lockdown.ahk`), `requirements.txt`, `.env.example`, and complete setup guide.

## Quick Start

1. Run [`supabase/schema.sql`](supabase/schema.sql) in your Supabase SQL Editor.
2. Copy [`.env.example`](.env.example) to `.env.local`, fill in your keys, and run:
   ```bash
   npm install
   npm run dev
   ```
3. Follow the complete deployment & Windows setup instructions in [`windows-agent/README.md`](windows-agent/README.md).
