"""BangBang Offline Tank Development SDK (M11)."""
from __future__ import annotations

from pathlib import Path
import sys

_SERVER_DIR = str(Path(__file__).resolve().parents[2] / "server")
if _SERVER_DIR not in sys.path:
    sys.path.insert(0, _SERVER_DIR)

from tools.tank_sdk.asset_pipeline import (
    REQUIRED_ASSET_SPECS,
    build_asset_manifest,
    build_custom_catalogs,
    generate_placeholder_assets,
    read_png_dimensions,
    sha256_file,
    validate_asset_manifest,
)

__all__ = (
    "REQUIRED_ASSET_SPECS",
    "build_asset_manifest",
    "build_custom_catalogs",
    "generate_placeholder_assets",
    "read_png_dimensions",
    "sha256_file",
    "validate_asset_manifest",
)
