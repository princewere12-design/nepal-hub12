#!/usr/bin/env python3
"""
CloudRig Nepal — Dynamic Cloudflare Realtime TURN Credential Helper
for moonlight-web (`webrtc.ice_server_script`).

Reads CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_API_TOKEN from:
  C:\\moonlight-web\\package\\server\\turn.env

Caches fresh TURN credentials in:
  C:\\moonlight-web\\package\\server\\turn_cache.json
for 12 hours (Cloudflare TTL = 24 hours) so stream startup has ~0 ms overhead.

Outputs a valid JSON array of RTCIceServer objects to stdout, as required by
moonlight-web's `webrtc.ice_server_script`. Falls back cleanly to Google STUN
on any error so streams never break.
"""

from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

SERVER_DIR = Path(r"C:\moonlight-web\package\server")
ENV_PATH = SERVER_DIR / "turn.env"
CACHE_PATH = SERVER_DIR / "turn_cache.json"
TTL_SECONDS = 86400  # 24 hours (max 48h on Cloudflare Realtime TURN)
CACHE_REFRESH_SECONDS = 43200  # Refresh after 12 hours

FALLBACK_SERVERS = [
    {
        "urls": [
            "stun:stun.cloudflare.com:3478",
            "stun:stun.l.google.com:19302",
        ],
        "username": "",
        "credential": "",
    }
]


def load_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"').strip("'")
    return values


def normalize_servers(raw_servers: object) -> list[dict[str, object]]:
    out: list[dict[str, object]] = []
    if not isinstance(raw_servers, list):
        return out
    for item in raw_servers:
        if not isinstance(item, dict):
            continue
        urls = item.get("urls")
        if isinstance(urls, str):
            urls = [urls]
        if not isinstance(urls, list) or not urls:
            continue
        out.append(
            {
                "urls": [str(u) for u in urls],
                "username": str(item.get("username") or ""),
                "credential": str(item.get("credential") or ""),
            }
        )
    return out


def fetch_cloudflare_ice_servers(key_id: str, api_token: str) -> list[dict[str, object]]:
    url = f"https://rtc.live.cloudflare.com/v1/turn/keys/{key_id}/credentials/generate-ice-servers"
    body = json.dumps({"ttl": TTL_SECONDS}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {api_token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    # Cloudflare returns {"iceServers": [...]} (object or list)
    ice = payload.get("iceServers")
    if isinstance(ice, dict):
        ice = [ice]
    servers = normalize_servers(ice)
    if not servers:
        raise ValueError("Cloudflare returned empty iceServers")
    return servers


def main() -> int:
    now = time.time()

    # Fast path: serve cached credentials if still fresh
    if CACHE_PATH.exists():
        try:
            cached = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
            fetched_at = float(cached.get("fetched_at", 0))
            servers = normalize_servers(cached.get("servers"))
            if servers and (now - fetched_at) < CACHE_REFRESH_SECONDS:
                sys.stdout.write(json.dumps(servers))
                return 0
        except Exception:
            pass

    env = load_env(ENV_PATH)
    key_id = env.get("CLOUDFLARE_TURN_KEY_ID", "")
    api_token = env.get("CLOUDFLARE_TURN_API_TOKEN", "")
    if not key_id or not api_token:
        sys.stdout.write(json.dumps(FALLBACK_SERVERS))
        return 0

    try:
        servers = fetch_cloudflare_ice_servers(key_id, api_token)
        try:
            CACHE_PATH.write_text(
                json.dumps({"fetched_at": now, "servers": servers}, indent=2),
                encoding="utf-8",
            )
        except Exception:
            pass
        sys.stdout.write(json.dumps(servers))
        return 0
    except (urllib.error.URLError, TimeoutError, ValueError, json.JSONDecodeError):
        # If cache exists even if slightly stale (<23h), prefer it over STUN-only
        if CACHE_PATH.exists():
            try:
                cached = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
                fetched_at = float(cached.get("fetched_at", 0))
                servers = normalize_servers(cached.get("servers"))
                if servers and (now - fetched_at) < (TTL_SECONDS - 3600):
                    sys.stdout.write(json.dumps(servers))
                    return 0
            except Exception:
                pass
        sys.stdout.write(json.dumps(FALLBACK_SERVERS))
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
