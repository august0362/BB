"""Isolated developer Tank Studio launcher (offline tool under tools/).

Copies data/bangbang.sqlite3 to a temporary directory before starting the
loopback-only HTTP server with --enable-tank-studio so production SQLite data
is never modified and default game ports do not collide with run.bat.
"""
from __future__ import annotations

import argparse
import http.client
import json
import os
from pathlib import Path
import shutil
import socket
import sys
import tempfile
import threading
import webbrowser


ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "server") not in sys.path:
    sys.path.insert(0, str(ROOT / "server"))

DEFAULT_HTTP_PORT_START = 18084
DEFAULT_NATIVE_PORT_START = 49219


def _available_port(start: int, count: int = 30) -> int:
    for port in range(start, start + count):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            if os.name == "nt":
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            try:
                probe.bind(("127.0.0.1", port))
            except OSError:
                continue
            return port
    raise RuntimeError(f"No available loopback port found starting at {start}.")


def _studio_is_ready(port: int) -> bool:
    conn: http.client.HTTPConnection | None = None
    try:
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=1.0)
        conn.request("GET", "/api/dev/tank-studio/tanks")
        resp = conn.getresponse()
        resp.read()
        return resp.status == 200
    except OSError:
        return False
    finally:
        if conn is not None:
            conn.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="BangBang Developer Tank Studio launcher")
    parser.add_argument(
        "--port",
        type=int,
        default=0,
        help="Loopback HTTP port (default: auto-select starting at 18084)",
    )
    parser.add_argument(
        "--native-port",
        type=int,
        default=0,
        help="Loopback native port (default: auto-select starting at 49219)",
    )
    parser.add_argument("--no-browser", action="store_true", help="Do not auto-open the browser")
    parser.add_argument(
        "--with-dev-fixtures",
        action="store_true",
        help="Set BB_ENABLE_DEV_FIXTURES=1 so dev-only custom tanks support live practice",
    )
    parser.add_argument("--check", action="store_true", help="Verify prerequisites and exit")
    parser.add_argument("--log-level", default="WARNING", help="Server log level (default: WARNING)")
    args = parser.parse_args()

    os.chdir(ROOT)
    source_db = (ROOT / "data" / "bangbang.sqlite3").resolve()
    studio_html = (ROOT / "client" / "dist" / "dev" / "tank-studio" / "index.html").resolve()

    missing: list[str] = []
    if not source_db.is_file():
        missing.append(f"Missing reference database: {source_db}")
    if not studio_html.is_file():
        missing.append(
            f"Missing built Tank Studio bundle: {studio_html}\n"
            "Run `npm --prefix client run build` first."
        )

    if args.check:
        if missing:
            print(
                json.dumps(
                    {"ok": False, "errors": missing, "database": str(source_db), "studioHtml": str(studio_html)},
                    ensure_ascii=False,
                )
            )
            return 1
        print(
            json.dumps(
                {"ok": True, "database": str(source_db), "studioHtml": str(studio_html)},
                ensure_ascii=False,
            )
        )
        return 0

    if missing:
        for err in missing:
            print(err, file=sys.stderr, flush=True)
        return 1

    http_port = args.port if args.port > 0 else _available_port(DEFAULT_HTTP_PORT_START)
    native_port = args.native_port if args.native_port > 0 else _available_port(DEFAULT_NATIVE_PORT_START)

    tmp_dir = Path(tempfile.mkdtemp(prefix="bangbang_tank_studio_"))
    temp_db = tmp_dir / "bangbang.sqlite3"
    shutil.copy2(source_db, temp_db)

    os.environ["BB_DATABASE"] = str(temp_db)
    os.environ["BB_ENABLE_TANK_STUDIO"] = "1"
    os.environ["BB_ACCELERATION"] = "auto"
    if args.with_dev_fixtures:
        os.environ["BB_ENABLE_DEV_FIXTURES"] = "1"

    studio_url = f"http://127.0.0.1:{http_port}/dev/tank-studio/"
    print("BANG BANG — Developer Tank Studio", flush=True)
    print(f"Tank Studio URL : {studio_url}", flush=True)
    print(f"Temp DB copy    : {temp_db} (data/bangbang.sqlite3 untouched)", flush=True)
    if args.with_dev_fixtures:
        print("Dev fixtures    : ENABLED (BB_ENABLE_DEV_FIXTURES=1)", flush=True)
    else:
        print("Dev fixtures    : disabled (pass --with-dev-fixtures to enable custom dev practice)", flush=True)
    print("Press Ctrl+C in this window to stop the server.", flush=True)

    stopping = threading.Event()

    def _wait_and_open() -> None:
        for _ in range(180):
            if stopping.wait(0.25):
                return
            if not _studio_is_ready(http_port):
                continue
            print("Tank Studio is READY.", flush=True)
            if not args.no_browser:
                try:
                    webbrowser.open(studio_url, new=2)
                except OSError:
                    print(f"Open in browser: {studio_url}", flush=True)
            return
        print("Tank Studio did not respond within 45s; check errors above.", flush=True)

    probe_thread = threading.Thread(target=_wait_and_open, daemon=True)
    probe_thread.start()

    from bangbang.network import http_server

    sys.argv = [
        str(ROOT / "server" / "app.py"),
        "--bind",
        "127.0.0.1",
        "--port",
        str(http_port),
        "--html5-local",
        "--native-port",
        str(native_port),
        "--enable-tank-studio",
        "--log-level",
        args.log_level,
    ]

    try:
        http_server.main()
        return 0
    except KeyboardInterrupt:
        print("\nStopped Tank Studio.", flush=True)
        return 0
    finally:
        stopping.set()
        probe_thread.join(timeout=2.0)
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
