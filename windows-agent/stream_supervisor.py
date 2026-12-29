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
NAMED_CONFIG = Path.home() / ".cloudflared" / "config.yml"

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


def sync_stream_url_to_api(api_url: str, secret: str, stream_url: str, logger: logging.Logger) -> bool:
    endpoint = f"{api_url}/api/agent/stream-url"
    headers = {"X-AGENT-SECRET": secret, "Content-Type": "application/json"}
    for attempt in range(1, 4):
        try:
            res = requests.post(
                endpoint,
                json={"stream_url": stream_url},
                headers=headers,
                timeout=12,
            )
            if res.ok:
                logger.info("Synced live stream URL to website: %s", stream_url)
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


def is_url_reachable(url: str) -> bool:
    try:
        res = requests.get(url, timeout=8, allow_redirects=True)
        return res.status_code < 500 and res.status_code != 404
    except requests.RequestException:
        return False


class CloudflaredWatcher:
    def __init__(self, api_url: str, secret: str, logger: logging.Logger) -> None:
        self.api_url = api_url
        self.secret = secret
        self.logger = logger
        self.proc: subprocess.Popen[str] | None = None
        self.current_url: str | None = None
        self.last_synced_url: str | None = None
        self.url_lock = threading.Lock()
        self.stop_event = threading.Event()
        self.named_mode = NAMED_CONFIG.exists()

    def _read_output(self, proc: subprocess.Popen[str]) -> None:
        assert proc.stdout is not None
        for line in proc.stdout:
            if self.stop_event.is_set():
                break
            text = line.strip()
            if not text:
                continue
            match = TUNNEL_URL_REGEX.search(text)
            if match:
                url = match.group(0)
                with self.url_lock:
                    self.current_url = url
                self.logger.info("Detected Cloudflare tunnel URL: %s", url)
                if sync_stream_url_to_api(self.api_url, self.secret, url, self.logger):
                    with self.url_lock:
                        self.last_synced_url = url

    def start(self) -> None:
        cf = find_cloudflared()
        if not cf:
            self.logger.error("cloudflared executable not found.")
            return

        if self.named_mode:
            args = [cf, "tunnel", "run"]
            self.logger.info("Starting named Cloudflare tunnel using %s", NAMED_CONFIG)
        else:
            args = [cf, "tunnel", "--url", f"http://127.0.0.1:{MOONLIGHT_PORT}", "--no-autoupdate"]
            self.logger.info("Starting Cloudflare quick tunnel for 127.0.0.1:%d", MOONLIGHT_PORT)

        with self.url_lock:
            self.current_url = None
            self.last_synced_url = None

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

    def ensure_healthy(self) -> None:
        if self.proc is None or self.proc.poll() is not None:
            if self.proc is not None:
                self.logger.warning("cloudflared exited with code %s — restarting...", self.proc.returncode)
            self.start()
            return

        if self.named_mode:
            return

        with self.url_lock:
            url = self.current_url
            synced = self.last_synced_url

        if url and synced != url:
            if sync_stream_url_to_api(self.api_url, self.secret, url, self.logger):
                with self.url_lock:
                    self.last_synced_url = url

        if url and not is_url_reachable(url):
            self.logger.warning("Active tunnel URL %s unreachable — checking again...", url)
            time.sleep(4)
            if not is_url_reachable(url):
                self.logger.warning("Tunnel URL %s still unreachable — restarting cloudflared...", url)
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
