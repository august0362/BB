"""Run frontend TypeScript typecheck and Vite production build inside client/."""
from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CLIENT_DIR = ROOT / "client"


def _npm() -> str:
    npm = shutil.which("npm.cmd") or shutil.which("npm")
    if not npm:
        raise RuntimeError("npm executable not found on PATH")
    return npm


def main() -> int:
    npm = _npm()
    for script in ("typecheck", "build"):
        print(f"[build_client] Running npm run {script}...", flush=True)
        proc = subprocess.run([npm, "run", script], cwd=str(CLIENT_DIR))
        if proc.returncode != 0:
            return proc.returncode
    print("[build_client] Build succeeded -> client/dist/", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
