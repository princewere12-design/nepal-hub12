#!/usr/bin/env python3
"""
Windows Host Control Agent for the Mobile-Browser Pay-to-Play PC Game Rental System.

Polls GET {API_URL}/api/agent/state every POLL_INTERVAL_SECONDS (default 5s) with
the X-AGENT-SECRET header. When the backend signals `should_kill = true` (session
time expired or admin clicked Force Stop), this agent:
  1. Force-kills the configured game executable (`taskkill /F /IM <GAME_EXE_NAME>`).
  2. Restarts the configured WebRTC stream service (`net stop` / `net start`), if set,
     so the player's browser connection drops immediately.
  3. Locks the Windows guest session (`rundll32.exe user32.dll,LockWorkStation`).
"""

from __future__ import annotations

import logging
import os
import subprocess
import sys
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any

import requests
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"
LOG_PATH = BASE_DIR / "agent.log"
KIOSK_STOP_FLAG = BASE_DIR / "stop_kiosk.flag"


def setup_logger() -> logging.Logger:
    logger = logging.getLogger("host_agent")
    logger.setLevel(logging.INFO)
    logger.handlers.clear()

    formatter = logging.Formatter(
        fmt="%(asctime)s [%(levelname)s] %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.setFormatter(formatter)
    logger.addHandler(console_handler)

    file_handler = RotatingFileHandler(
        LOG_PATH,
        maxBytes=2 * 1024 * 1024,  # 2 MB
        backupCount=3,
        encoding="utf-8",
    )
    file_handler.setFormatter(formatter)
    logger.addHandler(file_handler)

    return logger


def run_command(args: list[str], logger: logging.Logger, timeout: int = 20) -> int:
    """Runs a Windows command safely without raising on non-zero exit codes."""
    cmd_str = " ".join(args)
    try:
        completed = subprocess.run(
            args,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        stdout = (completed.stdout or "").strip()
        stderr = (completed.stderr or "").strip()
        if completed.returncode == 0:
            logger.info("Command OK (%s)%s", cmd_str, f": {stdout}" if stdout else "")
        else:
            logger.warning(
                "Command exited %s (%s): %s",
                completed.returncode,
                cmd_str,
                stderr or stdout or "no output",
            )
        return completed.returncode
    except FileNotFoundError:
        logger.error("Executable not found for command: %s", cmd_str)
        return 127
    except subprocess.TimeoutExpired:
        logger.error("Command timed out after %ss: %s", timeout, cmd_str)
        return 124
    except Exception as exc:  # pragma: no cover
        logger.exception("Unexpected error running %s: %s", cmd_str, exc)
        return 1


def enforce_session_end(
    game_exe_name: str,
    stream_service_name: str,
    logger: logging.Logger,
    reason: str,
) -> None:
    logger.warning("=== ENFORCING SESSION END (%s) ===", reason)

    # 0. Signal vodka_kiosk.ahk to exit cleanly (restores taskbar & prevents auto-relaunch)
    try:
        KIOSK_STOP_FLAG.write_text("stop\n", encoding="utf-8")
        logger.info("Wrote kiosk stop flag: %s", KIOSK_STOP_FLAG)
        time.sleep(1.0)
    except Exception as exc:
        logger.warning("Could not write kiosk stop flag: %s", exc)

    # 1. Force-kill the game process(es). Supports comma-separated names too.
    exe_names = [item.strip() for item in game_exe_name.split(",") if item.strip()]
    if exe_names:
        for exe in exe_names:
            logger.info("Force-killing game process: %s", exe)
            run_command(["taskkill", "/F", "/IM", exe], logger, timeout=15)
    else:
        logger.info("GAME_EXE_NAME is empty; skipping taskkill.")

    # 2. Restart WebRTC stream service to sever active browser connection immediately
    if stream_service_name:
        logger.info("Restarting stream service: %s", stream_service_name)
        run_command(["net", "stop", stream_service_name], logger, timeout=30)
        time.sleep(1.5)
        run_command(["net", "start", stream_service_name], logger, timeout=30)
    else:
        logger.info("STREAM_SERVICE_NAME is empty; skipping service restart.")

    # 3. Lock the Windows guest session
    logger.info("Locking Windows workstation session...")
    run_command(["rundll32.exe", "user32.dll,LockWorkStation"], logger, timeout=10)
    logger.info("=== SESSION END ENFORCEMENT COMPLETE ===")


def load_config(logger: logging.Logger) -> tuple[str, str, str, str, float]:
    load_dotenv(dotenv_path=ENV_PATH)

    api_url = os.getenv("API_URL", "").strip().rstrip("/")
    agent_secret = os.getenv("AGENT_SECRET", "").strip()
    game_exe_name = os.getenv("GAME_EXE_NAME", "").strip()
    stream_service_name = os.getenv("STREAM_SERVICE_NAME", "").strip()

    try:
        poll_interval = float(os.getenv("POLL_INTERVAL_SECONDS", "5"))
        if poll_interval < 2:
            poll_interval = 2.0
    except ValueError:
        poll_interval = 5.0

    if not api_url:
        logger.error("Missing API_URL in %s", ENV_PATH)
        sys.exit(1)
    if not agent_secret:
        logger.error("Missing AGENT_SECRET in %s", ENV_PATH)
        sys.exit(1)

    return api_url, agent_secret, game_exe_name, stream_service_name, poll_interval


def poll_state(
    session: requests.Session,
    endpoint: str,
    headers: dict[str, str],
) -> dict[str, Any]:
    response = session.get(endpoint, headers=headers, timeout=10)
    response.raise_for_status()
    data = response.json()
    if not isinstance(data, dict):
        raise ValueError("Unexpected non-object JSON payload from server.")
    return data


def main() -> None:
    logger = setup_logger()
    api_url, agent_secret, game_exe_name, stream_service_name, poll_interval = (
        load_config(logger)
    )

    endpoint = f"{api_url}/api/agent/state"
    headers = {"X-AGENT-SECRET": agent_secret}

    logger.info("Host agent starting")
    logger.info("Polling endpoint: %s (every %.1fs)", endpoint, poll_interval)
    logger.info("Game EXE target(s): %s", game_exe_name or "(none configured)")
    logger.info(
        "Stream service: %s", stream_service_name or "(none configured)"
    )

    http = requests.Session()
    last_status: str | None = None
    last_active_session_id: str | None = None
    last_killed_session_id: str | None = None
    consecutive_errors = 0

    try:
        while True:
            try:
                state = poll_state(http, endpoint, headers)
                consecutive_errors = 0

                status = str(state.get("status", "idle"))
                session_id = state.get("session_id")
                remaining_seconds = int(state.get("remaining_seconds") or 0)
                should_kill = bool(state.get("should_kill", False))

                if status == "active":
                    if last_status != "active" or last_active_session_id != session_id:
                        if KIOSK_STOP_FLAG.exists():
                            try:
                                KIOSK_STOP_FLAG.unlink()
                                logger.info("Cleared kiosk stop flag for new active session.")
                            except Exception as exc:
                                logger.warning("Could not remove kiosk stop flag: %s", exc)
                        logger.info(
                            "Session ACTIVE (id=%s, remaining=%ss)",
                            session_id,
                            remaining_seconds,
                        )
                    else:
                        logger.info(
                            "Heartbeat OK — active session %ss remaining",
                            remaining_seconds,
                        )
                    last_active_session_id = str(session_id) if session_id else None
                else:
                    # Trigger kill if server explicitly requests it OR we observed an
                    # active -> non-active transition locally (belt-and-suspenders).
                    transitioned_from_active = last_status == "active"
                    already_killed_same = (
                        session_id is not None and session_id == last_killed_session_id
                    )

                    if (should_kill or transitioned_from_active) and not already_killed_same:
                        reason = (
                            f"status={status}, should_kill={should_kill}, "
                            f"transition={last_status}->{status}, session_id={session_id}"
                        )
                        enforce_session_end(
                            game_exe_name=game_exe_name,
                            stream_service_name=stream_service_name,
                            logger=logger,
                            reason=reason,
                        )
                        if session_id:
                            last_killed_session_id = str(session_id)
                        elif last_active_session_id:
                            last_killed_session_id = last_active_session_id
                        last_active_session_id = None
                    elif last_status != status:
                        logger.info("PC state changed: %s -> %s", last_status, status)
                    else:
                        logger.info("Heartbeat OK — idle")

                last_status = status

            except requests.exceptions.HTTPError as exc:
                consecutive_errors += 1
                status_code = exc.response.status_code if exc.response is not None else "?"
                logger.error(
                    "HTTP error %s polling %s (streak=%d): %s",
                    status_code,
                    endpoint,
                    consecutive_errors,
                    exc,
                )
            except requests.exceptions.RequestException as exc:
                consecutive_errors += 1
                logger.error(
                    "Network error polling %s (streak=%d): %s",
                    endpoint,
                    consecutive_errors,
                    exc,
                )
            except ValueError as exc:
                consecutive_errors += 1
                logger.error("Invalid JSON from server (streak=%d): %s", consecutive_errors, exc)
            except Exception as exc:  # pragma: no cover
                consecutive_errors += 1
                logger.exception(
                    "Unexpected agent loop error (streak=%d): %s",
                    consecutive_errors,
                    exc,
                )

            time.sleep(poll_interval)
    except KeyboardInterrupt:
        logger.info("Host agent stopped by user (Ctrl+C).")
    finally:
        http.close()


if __name__ == "__main__":
    main()
