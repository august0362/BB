"""Entrypoint for ``python -m tools.tank_sdk``."""
from __future__ import annotations

from tools.tank_sdk.cli import main

if __name__ == "__main__":
    raise SystemExit(main())
