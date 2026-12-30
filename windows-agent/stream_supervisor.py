#!/usr/bin/env python3
"""
CloudRig.np — Permanent Self-Healing Windows Stream Supervisor

Runs automatically on Windows logon (via Startup folder -> start_hidden.vbs).
Ensures all 3 required services stay alive forever and eliminates
"Unable to reach stream server" errors after PC reboots:

  1. moonlight-web (C:\\moonlight-web\\package\\web-server.exe run on port 8080)
  2. cloudflared HTTPS tunnel:
       - Uses a permanent named tunnel if ~/.cloudflared/config.yml exists
       - Otherwise uses a quick tunnel and AUTOMATICALLY pushes every new
         https://*.trycloudflare.com URL straight to POST {API_URL}/api/agent/stream-url
  3. host_agent.py (heartbeat + timer expiry / Force Stop enforcement)

Also periodically probes the active tunnel URL; if it becomes unreachable,
restarts cloudflared automatically and syncs the fresh URL to the website.
"""

from __future__ import annotations

import logging
import os
import re
import socket
import subprocess
import sys
import threading
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path

import requests
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"
LOG_PATH = BASE_DIR / "supervisor.log"
LOCK_PORT = 49155  # single-instance localhost guard

MOONLIGHT_DIR = Path(r"C:\moonlight-web\package")
MOONLIGHT_EXE = MOONLIGHT_DIR / "web-server.exe"
MOONLIGHT_PORT = 8080
TUNNEL_URL_REGEX = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")
IGNORED_TUNNEL_HOSTS = {
    "https://api.trycloudflare.com",
    "https://www.trycloudflare.com",
    "https://developers.trycloudflare.com",
    "https://trycloudflare.com",
}
NAMED_CONFIG = Path.home() / ".cloudflared" / "config.yml"
STATE_URL_PATH = BASE_DIR / "current_tunnel_url.txt"
METRICS_READY_URL = "http://127.0.0.1:20241/ready"
TUNNEL_GRACE_SECONDS = 360.0  # fresh trycloudflare.com DNS can take ~5 minutes to propagate
CONSECUTIVE_FAIL_LIMIT = 10   # require ~10 minutes of real failures before restarting a connected tunnel

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)


def setup_logger() -> logging.Logger:
    logger = logging.getLogger("supervisor")
    logger.setLevel(logging.INFO)
    logger.handlers.clear()
    fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s", "%Y-%m-%d %H:%M:%S")

    # Under pythonw.exe, sys.stdout is None — only attach console handler when available
    if sys.stdout is not None:
        try:
            ch = logging.StreamHandler(sys.stdout)
            ch.setFormatter(fmt)
            logger.addHandler(ch)
        except Exception:
            pass

    fh = RotatingFileHandler(LOG_PATH, maxBytes=2 * 1024 * 1024, backupCount=3, encoding="utf-8")
    fh.setFormatter(fmt)
    logger.addHandler(fh)
    return logger


def acquire_single_instance_lock() -> socket.socket | None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.bind(("127.0.0.1", LOCK_PORT))
        sock.listen(1)
        return sock
    except OSError:
        sock.close()
        return None


def find_cloudflared() -> str | None:
    candidates = [
        r"C:\Program Files (x86)\cloudflared\cloudflared.exe",
        r"C:\Program Files\cloudflared\cloudflared.exe",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    return "cloudflared"


def is_port_open(port: int, host: str = "127.0.0.1") -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(1.0)
        return s.connect_ex((host, port)) == 0


DEFAULT_HOST_ID = "4081161355"
DEFAULT_APP_ID = "714343245"
TARGET_APP_TITLE = "vodka"


def build_direct_stream_url(base_url: str) -> str:
    """Appends Moonlight Web direct-launch params so players skip the host/app picker."""
    clean = base_url.rstrip("/")
    host_id = DEFAULT_HOST_ID
    app_id = DEFAULT_APP_ID
    try:
        res = requests.get(
            f"http://127.0.0.1:{MOONLIGHT_PORT}/api/apps",
            params={"host_id": host_id},
            timeout=4,
        )
        if res.ok:
            data = res.json()
            apps = data.get("apps") or []
            for app in apps:
                title = str(app.get("title", "")).lower()
                if TARGET_APP_TITLE in title and app.get("app_id"):
                    app_id = str(app["app_id"])
                    break
    except Exception:
        pass
    return f"{clean}/stream.html?hostId={host_id}&appId={app_id}"


def sync_stream_url_to_api(api_url: str, secret: str, stream_url: str, logger: logging.Logger) -> bool:
    direct_url = build_direct_stream_url(stream_url)
    endpoint = f"{api_url}/api/agent/stream-url"
    headers = {"X-AGENT-SECRET": secret, "Content-Type": "application/json"}
    for attempt in range(1, 4):
        try:
            res = requests.post(
                endpoint,
                json={"stream_url": direct_url},
                headers=headers,
                timeout=12,
            )
            if res.ok:
                logger.info("Synced direct stream URL to website: %s", direct_url)
                return True
            logger.warning(
                "Stream URL sync attempt %d returned HTTP %s: %s",
                attempt,
                res.status_code,
                res.text[:200],
            )
        except requests.RequestException as exc:
            logger.warning("Stream URL sync attempt %d failed: %s", attempt, exc)
        time.sleep(3)
    return False


def is_cloudflared_ready() -> bool:
    """Checks cloudflared's local /ready endpoint (immune to ISP DNS lag)."""
    try:
        res = requests.get(METRICS_READY_URL, timeout=4)
        return res.status_code == 200
    except requests.RequestException:
        return False


def is_url_reachable_via_doh_or_http(url: str) -> bool:
    """First checks direct HTTP; if local DNS fails, falls back to Cloudflare DoH check."""
    try:
        res = requests.get(url, timeout=8, allow_redirects=True)
        return res.status_code < 500 and res.status_code != 404
    except requests.RequestException:
        # Local ISP/Windows negative DNS cache often lies about fresh trycloudflare domains.
        # Ask Cloudflare's own DNS-over-HTTPS whether the tunnel hostname actually exists.
        try:
            host = url.replace("https://", "").split("/")[0]
            doh = requests.get(
                "https://cloudflare-dns.com/dns-query",
                params={"name": host, "type": "A"},
                headers={"Accept": "application/dns-json"},
                timeout=6,
            )
            if doh.ok:
                data = doh.json()
                answers = data.get("Answer") or []
                if answers:
                    return True
        except Exception:
            pass
        return False


def read_named_tunnel_url() -> str | None:
    """Reads permanent HTTPS base URL from NAMED_TUNNEL_URL env or ~/.cloudflared/config.yml."""
    env_url = os.getenv("NAMED_TUNNEL_URL", "").strip().rstrip("/")
    if env_url.startswith("https://"):
        return env_url
    if NAMED_CONFIG.exists():
        try:
            text = NAMED_CONFIG.read_text(encoding="utf-8", errors="replace")
            m = re.search(r"^\s*hostname:\s*([a-zA-Z0-9.-]+)\s*$", text, re.MULTILINE)
            if m:
                return f"https://{m.group(1).strip().lower()}"
        except Exception:
            pass
    return None


class CloudflaredWatcher:
    def __init__(self, api_url: str, secret: str, logger: logging.Logger) -> None:
        self.api_url = api_url
        self.secret = secret
        self.logger = logger
        self.proc: subprocess.Popen[str] | None = None
        self.current_url: str | None = None
        self.last_synced_url: str | None = None
        self.started_at: float = 0.0
        self.fail_streak: int = 0
        self.url_lock = threading.Lock()
        self.stop_event = threading.Event()
        self.named_mode = NAMED_CONFIG.exists()
        self.named_url = read_named_tunnel_url() if self.named_mode else None

    def _read_output(self, proc: subprocess.Popen[str]) -> None:
        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                if self.stop_event.is_set() or proc is not self.proc:
                    break
                text = line.strip()
                if not text:
                    continue
                match = TUNNEL_URL_REGEX.search(text)
                if match:
                    url = match.group(0).lower().rstrip("/")
                    if url in IGNORED_TUNNEL_HOSTS:
                        continue
                    with self.url_lock:
                        if self.current_url == url:
                            continue
                        self.current_url = url
                    self.logger.info("Detected Cloudflare tunnel URL: %s", url)
                    try:
                        STATE_URL_PATH.write_text(url + "\n", encoding="utf-8")
                    except Exception:
                        pass
                    if sync_stream_url_to_api(self.api_url, self.secret, url, self.logger):
                        with self.url_lock:
                            self.last_synced_url = url
        except Exception as exc:
            self.logger.warning("cloudflared output reader stopped: %s", exc)

    def start(self) -> None:
        cf = find_cloudflared()
        if not cf:
            self.logger.error("cloudflared executable not found.")
            return

        self.named_mode = NAMED_CONFIG.exists()
        self.named_url = read_named_tunnel_url() if self.named_mode else None

        if self.named_mode:
            args = [
                cf,
                "tunnel",
                "--config",
                str(NAMED_CONFIG),
                "--metrics",
                "127.0.0.1:20241",
                "--no-autoupdate",
                "run",
            ]
            self.logger.info(
                "Starting permanent named Cloudflare tunnel using %s (URL: %s)",
                NAMED_CONFIG,
                self.named_url or "unknown",
            )
        else:
            args = [
                cf,
                "tunnel",
                "--url",
                f"http://127.0.0.1:{MOONLIGHT_PORT}",
                "--metrics",
                "127.0.0.1:20241",
                "--no-autoupdate",
            ]
            self.logger.info("Starting Cloudflare quick tunnel for 127.0.0.1:%d", MOONLIGHT_PORT)

        with self.url_lock:
            self.current_url = self.named_url if self.named_mode else None
            self.last_synced_url = None
        self.started_at = time.monotonic()
        self.fail_streak = 0

        self.proc = subprocess.Popen(
            args,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=CREATE_NO_WINDOW,
        )
        t = threading.Thread(target=self._read_output, args=(self.proc,), daemon=True)
        t.start()

        # In named mode, immediately sync the permanent URL straight to the website
        if self.named_mode and self.named_url:
            try:
                STATE_URL_PATH.write_text(self.named_url + "\n", encoding="utf-8")
            except Exception:
                pass
            if sync_stream_url_to_api(self.api_url, self.secret, self.named_url, self.logger):
                with self.url_lock:
                    self.last_synced_url = self.named_url

    def ensure_healthy(self) -> None:
        if self.proc is None or self.proc.poll() is not None:
            if self.proc is not None:
                self.logger.warning("cloudflared exited with code %s — restarting...", self.proc.returncode)
            self.start()
            return

        if self.named_mode:
            # Ensure permanent URL stays synced and restart if /ready stays down
            if self.named_url:
                with self.url_lock:
                    synced = self.last_synced_url
                if synced != self.named_url:
                    if sync_stream_url_to_api(self.api_url, self.secret, self.named_url, self.logger):
                        with self.url_lock:
                            self.last_synced_url = self.named_url
            if (time.monotonic() - self.started_at) < 45.0:
                return
            if is_cloudflared_ready():
                self.fail_streak = 0
                return
            self.fail_streak += 1
            self.logger.warning(
                "Named tunnel /ready returned not-ready (%d/%d)",
                self.fail_streak,
                CONSECUTIVE_FAIL_LIMIT,
            )
            if self.fail_streak >= CONSECUTIVE_FAIL_LIMIT:
                self.logger.warning("Restarting named cloudflared tunnel after %d failures...", self.fail_streak)
                self.restart()
            return

        with self.url_lock:
            url = self.current_url
            synced = self.last_synced_url

        if url and synced != url:
            if sync_stream_url_to_api(self.api_url, self.secret, url, self.logger):
                with self.url_lock:
                    self.last_synced_url = url

        # Give fresh quick tunnels ample time to register & propagate DNS
        if (time.monotonic() - self.started_at) < TUNNEL_GRACE_SECONDS:
            return

        # Primary health signal: cloudflared's own /ready endpoint (no ISP DNS flakiness!)
        ready = is_cloudflared_ready()
        if ready and url:
            # Verify via HTTP or Cloudflare DoH only if needed; never kill a healthy ready tunnel on 1 blip
            if is_url_reachable_via_doh_or_http(url):
                self.fail_streak = 0
                return
            self.fail_streak += 1
            self.logger.warning(
                "Tunnel %s failed external check (%d/%d) despite local ready=true",
                url,
                self.fail_streak,
                CONSECUTIVE_FAIL_LIMIT,
            )
        elif not ready:
            self.fail_streak += 1
            self.logger.warning(
                "cloudflared /ready returned not-ready (%d/%d)",
                self.fail_streak,
                CONSECUTIVE_FAIL_LIMIT,
            )
        else:
            # No URL captured yet after grace period
            self.fail_streak += 1
            self.logger.warning(
                "cloudflared running without detected URL (%d/%d)",
                self.fail_streak,
                CONSECUTIVE_FAIL_LIMIT,
            )

        if self.fail_streak >= CONSECUTIVE_FAIL_LIMIT:
            self.logger.warning("Restarting cloudflared after %d consecutive failures...", self.fail_streak)
            self.restart()

    def restart(self) -> None:
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.terminate()
                self.proc.wait(timeout=8)
            except Exception:
                try:
                    self.proc.kill()
                except Exception:
                    pass
        self.start()

    def stop(self) -> None:
        self.stop_event.set()
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.terminate()
            except Exception:
                pass


def start_moonlight(logger: logging.Logger) -> subprocess.Popen | None:
    if not MOONLIGHT_EXE.exists():
        logger.error("moonlight-web not found at %s", MOONLIGHT_EXE)
        return None
    logger.info("Starting moonlight-web server on port %d...", MOONLIGHT_PORT)
    return subprocess.Popen(
        [str(MOONLIGHT_EXE), "run"],
        cwd=str(MOONLIGHT_DIR),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=CREATE_NO_WINDOW,
    )


def start_host_agent(logger: logging.Logger) -> subprocess.Popen:
    python_exe = BASE_DIR / ".venv" / "Scripts" / "python.exe"
    exe = str(python_exe) if python_exe.exists() else sys.executable
    logger.info("Starting host_agent.py...")
    return subprocess.Popen(
        [exe, str(BASE_DIR / "host_agent.py")],
        cwd=str(BASE_DIR),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=CREATE_NO_WINDOW,
    )


def is_host_agent_running() -> bool:
    try:
        out = subprocess.check_output(
            ["powershell", "-NoProfile", "-Command",
             "Get-CimInstance Win32_Process -Filter \"Name='python.exe' OR Name='pythonw.exe'\" | Select-Object -ExpandProperty CommandLine"],
            text=True,
            timeout=6,
            creationflags=CREATE_NO_WINDOW,
        )
        return "host_agent.py" in out
    except Exception:
        return False


def main() -> None:
    logger = setup_logger()
    lock = acquire_single_instance_lock()
    if lock is None:
        logger.info("Another stream_supervisor instance is already running. Exiting.")
        return

    load_dotenv(dotenv_path=ENV_PATH)
    api_url = os.getenv("API_URL", "").strip().rstrip("/")
    agent_secret = os.getenv("AGENT_SECRET", "").strip()

    if not api_url or not agent_secret:
        logger.error("Missing API_URL or AGENT_SECRET in %s", ENV_PATH)
        return

    logger.info("=== CloudRig Stream Supervisor started (API: %s) ===", api_url)

    moonlight_proc: subprocess.Popen | None = None
    agent_proc: subprocess.Popen | None = None
    tunnel = CloudflaredWatcher(api_url, agent_secret, logger)
    health_counter = 0

    try:
        while True:
            # 1. Keep moonlight-web listening on port 8080
            if not is_port_open(MOONLIGHT_PORT):
                if moonlight_proc is None or moonlight_proc.poll() is not None:
                    moonlight_proc = start_moonlight(logger)
                    time.sleep(3)

            # 2. Keep cloudflared running & synced to the live website
            if is_port_open(MOONLIGHT_PORT):
                if health_counter % 6 == 0:  # full URL reachability check every ~60s
                    tunnel.ensure_healthy()
                elif tunnel.proc is None or tunnel.proc.poll() is not None:
                    tunnel.ensure_healthy()

            # 3. Keep host_agent.py running
            if agent_proc is None or agent_proc.poll() is not None:
                if not is_host_agent_running():
                    agent_proc = start_host_agent(logger)

            health_counter += 1
            time.sleep(10)
    except KeyboardInterrupt:
        logger.info("Supervisor stopping...")
    except Exception:
        logger.exception("Supervisor loop encountered unexpected fatal error")
    finally:
        tunnel.stop()
        lock.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as _exc:
        try:
            with open(LOG_PATH, "a", encoding="utf-8") as _f:
                import traceback
                _f.write(f"\nFATAL: {_exc}\n{traceback.format_exc()}\n")
        except Exception:
            pass
