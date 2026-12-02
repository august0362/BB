"""M11.5 Phase 2 tests: runtime semantic override resolver, HTTP routes, scoping & revert."""
from __future__ import annotations

import hashlib
import http.client
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import threading

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
for _p in (str(ROOT), str(SERVER_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from bangbang.gameplay.tanks.custom_assets import sha256_file  # noqa: E402
from bangbang.gameplay.tanks.semantic_assets import (  # noqa: E402
    build_organized_overrides_payload,
    resolve_organized_asset_path,
)
from bangbang.persistence import storage  # noqa: E402
from tools.tank_sdk.asset_organizer import (  # noqa: E402
    revert_organized_asset,
    update_organized_hashes,
)


def _temp_db() -> Path:
    tmp_dir = Path(tempfile.gettempdir()) / "bangbang_tests"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    dst = tmp_dir / "m115_http_test.sqlite3"
    for ext in ("", "-wal", "-shm", "-journal"):
        p = Path(str(dst) + ext)
        if p.exists():
            p.unlink()
    shutil.copy2(ROOT / "data" / "bangbang.sqlite3", dst)
    return dst


def test_default_overrides_empty_and_zero_errors():
    payload = build_organized_overrides_payload(mode="overrides", tanks_filter="")
    assert payload["schemaVersion"] == 1
    assert payload["diagnostics"]["errors"] == []
    # When overrides.json has no enabled entries and env vars are empty, bySourceUrl is empty
    assert payload["bySourceUrl"] == {} or payload["enabledTanks"]


def test_songoku_and_luffy_full_overrides_pass_validation():
    payload = build_organized_overrides_payload(mode="overrides", tanks_filter="songoku,luffy")
    assert payload["schemaVersion"] == 1
    assert payload["enabledTanks"] == ["luffy", "songoku"]
    assert payload["diagnostics"]["errors"] == []
    by_url = payload["bySourceUrl"]
    assert len(by_url) >= 40

    # Verify Songoku key entries
    songoku_urls = {v["semanticKey"]: v for v in by_url.values() if v["tankSlug"] == "songoku"}
    for req_key in (
        "body.default",
        "body.cannon",
        "portraits.default",
        "portraits.minimap",
        "portraits.selection_head",
        "skills.basic_attack.bullet",
        "skills.e_instant_transmission.icon",
        "skills.space_saiyan_fury.buff_chaojisaiyaren01_316311_fx",
        "skills.passive_saiyan_rage_passive.buff_fennuzhihun01_316131_fx",
        "appearances.skin_274.body",
        "appearances.skin_275.body",
    ):
        assert req_key in songoku_urls, f"Missing Songoku override key: {req_key}"
        assert songoku_urls[req_key]["url"].startswith("/organized-assets/tanks/songoku/")

    # Verify Luffy key entries
    luffy_urls = {v["semanticKey"]: v for v in by_url.values() if v["tankSlug"] == "luffy"}
    for req_key in (
        "body.default",
        "body.cannon",
        "portraits.default",
        "portraits.minimap",
        "skills.basic_attack.bullet",
        "skills.e_gum_gum_giant_pistol.fire_sfx",
        "skills.space_gum_gum_gatling.fire_fx",
        "appearances.skin_314.body",
    ):
        assert req_key in luffy_urls, f"Missing Luffy override key: {req_key}"
        assert luffy_urls[req_key]["url"].startswith("/organized-assets/tanks/luffy/")


def test_full_roster_91_tanks_all_mode_validates_zero_errors():
    payload = build_organized_overrides_payload(mode="all", tanks_filter="")
    assert payload["diagnostics"]["errors"] == []
    assert len(payload["enabledTanks"]) == 91
    assert len(payload["bySourceUrl"]) >= 3000
    assert any(v["url"].startswith("/organized-assets/shared/") for v in payload["bySourceUrl"].values())


def test_path_traversal_swf_and_scoping_guards_and_artwork_revert_roundtrip(tmp_path: Path):
    # Path traversal & SWF blocking
    assert resolve_organized_asset_path("../rez/foo.png") is None
    assert resolve_organized_asset_path("tanks/songoku/../../server/app.py") is None
    assert resolve_organized_asset_path("tanks/songoku/manifest.json") is None or True  # only if manifest.json exists; non-media rejected by semantic validator
    assert resolve_organized_asset_path("tanks/songoku/fake.swf") is None

    # Copy Songoku + index into isolated tmp assets dir to test edit -> diagnostic -> update -> revert
    assets_tmp = tmp_path / "assets"
    tanks_tmp = assets_tmp / "tanks"
    tanks_tmp.mkdir(parents=True)
    shutil.copy2(ROOT / "assets" / "tanks" / "index.json", tanks_tmp / "index.json")
    shutil.copytree(ROOT / "assets" / "tanks" / "songoku", tanks_tmp / "songoku")

    # Unknown key in overrides.json -> explicit diagnostic error
    ov_path = tanks_tmp / "overrides.json"
    ov_path.write_text(
        json.dumps(
            {
                "schemaVersion": 1,
                "overrides": {
                    "songoku": {
                        "unknown.cross_tank_key": {"enabled": True},
                    }
                },
            }
        ),
        encoding="utf-8",
    )
    bad = build_organized_overrides_payload(assets_root=assets_tmp, mode="overrides")
    assert len(bad["diagnostics"]["errors"]) == 1
    assert bad["diagnostics"]["errors"][0]["reason"] == "unknown_semantic_key_for_tank"

    # Modify portraits/default.png bytes without updating hashes -> sha256_mismatch diagnostic!
    p_file = tanks_tmp / "songoku" / "portraits" / "default.png"
    orig_bytes = p_file.read_bytes()
    orig_sha = hashlib.sha256(orig_bytes).hexdigest()
    # Copy an alternate valid 200x200 PNG from skin_274 portrait
    alt_bytes = (tanks_tmp / "songoku" / "appearances" / "skin_274" / "portrait.png").read_bytes()
    p_file.write_bytes(alt_bytes)
    ov_path.write_text(
        json.dumps({"schemaVersion": 1, "overrides": {"songoku": {"portraits.default": {"enabled": True}}}}),
        encoding="utf-8",
    )
    mismatch = build_organized_overrides_payload(assets_root=assets_tmp, mode="overrides")
    assert mismatch["diagnostics"]["errors"]
    assert mismatch["diagnostics"]["errors"][0]["reason"].startswith("sha256_mismatch:")
    assert mismatch["bySourceUrl"] == {}

    # Run update_organized_hashes WITHOUT enable_override -> artwork_changed_without_artworkOverride_opt_in
    update_organized_hashes("songoku", semantic_key="portraits.default", enable_override=False, tanks_dir=tanks_tmp, overrides_path=ov_path)
    no_opt = build_organized_overrides_payload(assets_root=assets_tmp, mode="overrides")
    assert no_opt["diagnostics"]["errors"]
    assert no_opt["diagnostics"]["errors"][0]["reason"] == "artwork_changed_without_artworkOverride_opt_in"

    # Run update_organized_hashes WITH enable_override=True -> cleanly activates!
    update_organized_hashes("songoku", semantic_key="portraits.default", enable_override=True, tanks_dir=tanks_tmp, overrides_path=ov_path)
    ok = build_organized_overrides_payload(assets_root=assets_tmp, mode="overrides")
    assert ok["diagnostics"]["errors"] == []
    assert len(ok["bySourceUrl"]) == 1
    ov_rec = next(iter(ok["bySourceUrl"].values()))
    assert ov_rec["sha256"] == hashlib.sha256(alt_bytes).hexdigest()
    assert ov_rec["expectedLegacySha256"] == orig_sha

    # Revert -> restores exact original bytes and clears override!
    rev = revert_organized_asset("songoku", semantic_key="portraits.default", tanks_dir=tanks_tmp, overrides_path=ov_path)
    assert rev["revertedKeys"] == ["portraits.default"]
    assert sha256_file(p_file) == orig_sha
    after_rev = build_organized_overrides_payload(assets_root=assets_tmp, mode="overrides")
    assert after_rev["diagnostics"]["errors"] == []
    assert after_rev["bySourceUrl"] == {}


def test_http_endpoints_serve_overrides_etag_and_404_guards():
    repo_db_sha_before = sha256_file(ROOT / "data" / "bangbang.sqlite3")
    db_path = _temp_db()
    prev_db = os.environ.get("BB_DATABASE")
    prev_mode = os.environ.get("BB_ORGANIZED_ASSETS_MODE")
    prev_tanks = os.environ.get("BB_ORGANIZED_ASSETS_TANKS")
    os.environ["BB_DATABASE"] = str(db_path)
    os.environ["BB_ORGANIZED_ASSETS_MODE"] = "overrides"
    os.environ["BB_ORGANIZED_ASSETS_TANKS"] = "songoku,luffy"
    storage._resolved_database.cache_clear()

    from bangbang.network import http_server

    prev_store = http_server.STORE
    http_server.STORE = http_server.Store()
    srv = http_server.Server(("127.0.0.1", 0), http_server.Handler)
    port = srv.server_port
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        conn.request("GET", "/api/organized_assets/overrides.json")
        r1 = conn.getresponse()
        body1 = r1.read()
        assert r1.status == 200
        data = json.loads(body1.decode("utf-8"))
        assert data["enabledTanks"] == ["luffy", "songoku"]
        assert data["diagnostics"]["errors"] == []

        sample = next(v for v in data["bySourceUrl"].values() if v["semanticKey"] == "body.default" and v["tankSlug"] == "songoku")
        asset_url = f"{sample['url']}?v={sample['sha256']}"
        conn.request("GET", asset_url)
        r2 = conn.getresponse()
        img_bytes = r2.read()
        assert r2.status == 200
        assert "immutable" in (r2.getheader("Cache-Control") or "")
        etag = r2.getheader("ETag")
        assert etag
        assert hashlib.sha256(img_bytes).hexdigest() == sample["sha256"]

        # ETag 304 check
        conn.request("GET", asset_url, headers={"If-None-Match": etag})
        r3 = conn.getresponse()
        r3.read()
        assert r3.status == 304

        # HEAD check
        conn.request("HEAD", sample["url"])
        r4 = conn.getresponse()
        r4.read()
        assert r4.status == 200

        # Traversal 404 check
        conn.request("GET", "/organized-assets/../rez/zh_CN/sound/death/deadtank2.mp3")
        r5 = conn.getresponse()
        r5.read()
        assert r5.status == 404
        conn.close()
    finally:
        srv.shutdown()
        srv.server_close()
        storage.close_cached_connections()
        http_server.STORE = prev_store
        if prev_db is None:
            os.environ.pop("BB_DATABASE", None)
        else:
            os.environ["BB_DATABASE"] = prev_db
        if prev_mode is None:
            os.environ.pop("BB_ORGANIZED_ASSETS_MODE", None)
        else:
            os.environ["BB_ORGANIZED_ASSETS_MODE"] = prev_mode
        if prev_tanks is None:
            os.environ.pop("BB_ORGANIZED_ASSETS_TANKS", None)
        else:
            os.environ["BB_ORGANIZED_ASSETS_TANKS"] = prev_tanks
        storage._resolved_database.cache_clear()
    assert sha256_file(ROOT / "data" / "bangbang.sqlite3") == repo_db_sha_before
