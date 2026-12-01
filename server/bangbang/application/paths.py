"""Centralized filesystem path constants for BangBang backend."""
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[1]       # .../server/bangbang
SERVER_DIR = PACKAGE_ROOT.parent                         # .../server
ROOT = SERVER_DIR.parent                                 # .../BangBang_Offline-main
DATA_DIR = ROOT / "data"
WWW_DIR = ROOT / "www"
NATIVE_DIR = SERVER_DIR / "native"
GAMEPLAY_DATA_DIR = PACKAGE_ROOT / "gameplay" / "data"
AI_DATA_DIR = PACKAGE_ROOT / "ai" / "data"
LOCALE_CATALOG_PATH = WWW_DIR / "html5" / "m81331_locale_catalog.json"
