"""Tests for M11.5 Phase 3 developer-only Tank Studio backend & HTTP security."""
from __future__ import annotations

import http.client
import json
import os
from pathlib import Path
import re
import shutil
import sys
import threading

import pytest

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.gameplay.tanks.custom_assets import read_png_dimensions, sha256_file
from bangbang.gameplay.tanks.registry import REGISTRY
from bangbang.persistence import roster_policy, storage
from bangbang.services import tank_studio


def _with_temp_db(tmp_path: Path):
    src_db = ROOT / "data" / "bangbang.sqlite3"
    dst_db = tmp_path / "studio_test.sqlite3"
    shutil.copy2(src_db, dst_db)
    for ext in ("-wal", "-shm"):
        side = Path(str(src_db) + ext)
        if side.is_file():
            shutil.copy2(side, Path(str(dst_db) + ext))
    return dst_db


def test_disabled_by_default_and_loopback_gate(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BB_ENABLE_TANK_STUDIO", raising=False)
    monkeypatch.setattr(tank_studio, "_CLI_ENABLED", False)
    assert tank_studio.is_enabled() is False

    monkeypatch.setenv("BB_ENABLE_TANK_STUDIO", "1")
    assert tank_studio.is_enabled() is True

    assert tank_studio.is_loopback("127.0.0.1") is True
    assert tank_studio.is_loopback("::1") is True
    assert tank_studio.is_loopback("::ffff:127.0.0.1") is True
    assert tank_studio.is_loopback("192.168.1.50") is False
    assert tank_studio.is_loopback("8.8.8.8") is False
    assert tank_studio.is_loopback("invalid") is False


def test_tank_listing_counts_and_registry_isolation(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BB_ENABLE_DEV_FIXTURES", raising=False)
    REGISTRY.reload_custom_tanks()
    before_supported = len(REGISTRY.active_tank_ids())
    before_all = len(REGISTRY.all_tank_ids())
    assert before_supported == 81
    assert before_all == 91

    payload = tank_studio.list_tanks()
    assert payload["counts"]["active"] == 81
    assert payload["counts"]["retired"] == 10
    assert payload["counts"]["custom"] >= 2
    for row in payload["tanks"]:
        purl = row.get("portraitUrl")
        assert purl, f"Missing portraitUrl for {row['slug']}"
        if purl.startswith("/organized-assets/"):
            disk = ROOT / "assets" / purl[len("/organized-assets/"):]
            assert disk.is_file(), f"Missing portrait file {disk}"
            if disk.suffix.lower() == ".png":
                pw, ph = read_png_dimensions(disk)
                assert pw <= 512 and ph <= 512, f"Oversized portrait {row['slug']}: {pw}x{ph}"
    # Listing disabled dev-only custom tanks must NOT mutate production REGISTRY.
    assert len(REGISTRY.active_tank_ids()) == 81
    assert len(REGISTRY.all_tank_ids()) == 91


def test_detail_inspection_pilots_retired_and_custom() -> None:
    goku = tank_studio.get_tank_detail("songoku")
    assert goku is not None
    assert goku["tank"]["tankId"] == 10000042
    assert any(a["semanticKey"] == "body.default" for a in goku["assets"])
    assert any(a["semanticKey"] == "body.cannon" for a in goku["assets"])
    assert all(a["validationStatus"] == "ok" for a in goku["assets"])
    assert len(goku["appearances"]["skins"]) == 2
    assert not goku["appearances"]["transforms"]
    assert any(sk["skillId"] == 316201 for sk in goku["skills"])
    cjk_re = re.compile(r"[\u4e00-\u9fff]")
    goku_skills = {sk["slotKey"]: sk for sk in goku["skills"]}
    assert set(("basic", "e", "space", "r")).issubset(goku_skills.keys())
    for sk in goku["skills"]:
        assert sk.get("slotKey"), f"Missing slotKey on {sk}"
        assert not cjk_re.search(sk["name"]), f"CJK in skill name: {sk['name']}"
        assert "offline_empty_skill" not in (sk.get("iconUrl") or "")
    for slot_k in ("e", "space", "r"):
        assert goku_skills[slot_k]["iconUrl"], f"Missing iconUrl for {slot_k}"

    luffy = tank_studio.get_tank_detail("10000046")
    assert luffy is not None
    assert luffy["tank"]["slug"] == "luffy"
    assert len(luffy["appearances"]["skins"]) == 2

    ironman = tank_studio.get_tank_detail("ironman")
    assert ironman is not None
    assert ironman["tank"]["retired"] is True
    assert ironman["tank"]["practiceSupported"] is True

    aegis = tank_studio.get_tank_detail("aegis_vanguard")
    assert aegis is not None
    assert aegis["tank"]["tankId"] == 10000991
    assert aegis["tank"]["origin"] == "original"
    assert any(a["semanticKey"] == "body" for a in aegis["assets"])
    assert any(sk["maxCharges"] == 2 for sk in aegis["skills"])


def test_authoritative_practice_sessions_across_tank_archetypes(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    repo_db = ROOT / "data" / "bangbang.sqlite3"
    sha_before = sha256_file(repo_db)
    tmp_db = _with_temp_db(tmp_path)
    monkeypatch.setenv("BB_DATABASE", str(tmp_db))
    storage._resolved_database.cache_clear()
    storage.close_cached_connections()

    mgr = tank_studio.TankStudioPracticeManager()

    # 1. Songoku (10000042): move, basic shot, E teleport, Space transform buff
    goku_s = mgr.create_session(10000042)
    sid = goku_s["sessionId"]
    enemy = next(a for a in goku_s["actors"] if a["camp"] == 2)
    goku_s = mgr.step_or_action({"sessionId": sid, "action": "move", "direction": 1, "dtMs": 60})
    goku_s = mgr.step_or_action({"sessionId": sid, "action": "basic", "x": int(enemy["x"]), "y": int(enemy["y"]), "dtMs": 100})
    goku_s = mgr.step_or_action({"sessionId": sid, "action": "cast", "slot": 1, "targetId": enemy["objectId"], "x": int(enemy["x"]), "y": int(enemy["y"]), "dtMs": 120})
    goku_s = mgr.step_or_action({"sessionId": sid, "action": "cast", "slot": 2, "x": int(enemy["x"]), "y": int(enemy["y"]), "dtMs": 100})
    e_slot = next(s for s in goku_s["player"]["slots"] if s["slot"] == 1)
    assert e_slot["readyInMs"] > 0
    assert all(s["skillId"] > 0 for s in goku_s["player"]["slots"])
    cjk_re = re.compile(r"[\u4e00-\u9fff]")
    assert all(not cjk_re.search(s["name"]) for s in goku_s["player"]["slots"])
    assert e_slot.get("iconUrl") and next(s for s in goku_s["player"]["slots"] if s["slot"] == 2).get("iconUrl")
    perm_buff = next(b for b in goku_s["player"]["buffs"] if b["templateId"] == 316141)
    assert perm_buff["permanent"] is True and perm_buff["hudVisible"] is False
    assert all("name" in b and "permanent" in b and "hudVisible" in b for b in goku_s["player"]["buffs"])
    assert any(ev["kind"] in ("skill", "fire", "damage", "buff_add") for ev in goku_s["events"])
    reset_s = mgr.step_or_action({"sessionId": sid, "action": "reset"})
    assert reset_s["player"]["slots"][1]["readyInMs"] == 0
    mgr.close_session(sid)

    # 2. Luffy (10000046)
    luffy_s = mgr.create_session(10000046)
    lsid = luffy_s["sessionId"]
    luffy_enemy = next(a for a in luffy_s["actors"] if a["camp"] == 2)
    luffy_s = mgr.step_or_action({"sessionId": lsid, "action": "cast", "slot": 1, "x": int(luffy_enemy["x"]), "y": int(luffy_enemy["y"]), "dtMs": 120})
    assert any(s["readyInMs"] > 0 for s in luffy_s["player"]["slots"] if s["slot"] == 1)
    luffy_s = mgr.step_or_action({"sessionId": lsid, "action": "reset"})
    x, y = int(luffy_s["player"]["x"]), int(luffy_s["player"]["y"])
    mgr.step_or_action({"sessionId": lsid, "action": "cast", "slot": 2, "x": x + 150, "y": y, "dtMs": 40})
    luffy_s = mgr.step_or_action({"sessionId": lsid, "action": "step", "dtMs": 180,
                                  "gatlingAim": {"x": x, "y": y + 150}})
    hit = next(ev for ev in luffy_s["events"] if ev.get("skillId") == 320904)
    assert hit["dest"][0] == hit["start"][0] == x and hit["dest"][1] > hit["start"][1]
    luffy_s = mgr.step_or_action({"sessionId": lsid, "action": "release_cast", "dtMs": 20})
    assert any(ev["kind"] == "cast_interrupted" and ev["skillId"] == 320201 for ev in luffy_s["events"])
    mgr.close_session(lsid)

    # 3. Retired tank (Iron Man 10000001) inspectable & playable in studio only while staying retired globally
    assert roster_policy.is_retired_tank(10000001) is True
    iron_s = mgr.create_session(10000001)
    isid = iron_s["sessionId"]
    iron_enemy = next(a for a in iron_s["actors"] if a["camp"] == 2)
    iron_s = mgr.step_or_action({"sessionId": isid, "action": "basic", "x": int(iron_enemy["x"]), "y": int(iron_enemy["y"]), "dtMs": 80})
    assert any(ev["kind"] == "fire" for ev in iron_s["events"])
    mgr.close_session(isid)

    # 4. Support tank (Athena 10000085): spawn ally dummy and clear extras
    ath_s = mgr.create_session(10000085, spawn_ally=True)
    asid = ath_s["sessionId"]
    ath_s = mgr.step_or_action({"sessionId": asid, "action": "spawn_target", "camp": "ally", "dtMs": 40})
    assert sum(1 for a in ath_s["actors"] if a["camp"] == 1 and not a["isSelf"]) >= 2
    ath_s = mgr.step_or_action({"sessionId": asid, "action": "clear_targets", "dtMs": 20})
    assert sum(1 for a in ath_s["actors"] if a["camp"] == 1 and not a["isSelf"]) == 0
    mgr.close_session(asid)

    # 5. Custom M11 package (aegis_vanguard 10000991) with ResourcePool + ChargePool
    monkeypatch.setenv("BB_ENABLE_DEV_FIXTURES", "1")
    REGISTRY.reload_custom_tanks()
    try:
        aegis_s = mgr.create_session(10000991)
        ag_sid = aegis_s["sessionId"]
        assert aegis_s["player"]["hasMpBar"] is True
        assert aegis_s["player"]["mp"] == 100
        aegis_s = mgr.step_or_action({"sessionId": ag_sid, "action": "cast", "slot": 1, "x": 1470, "y": 996, "dtMs": 60})
        slot1 = next(s for s in aegis_s["player"]["slots"] if s["slot"] == 1)
        assert slot1["maxCharges"] == 2
        assert slot1["charges"] == 1
        assert aegis_s["player"]["mp"] < 100
        mgr.close_session(ag_sid)
    finally:
        monkeypatch.delenv("BB_ENABLE_DEV_FIXTURES", raising=False)
        REGISTRY.reload_custom_tanks()

    storage.close_cached_connections()
    storage._resolved_database.cache_clear()
    assert sha256_file(repo_db) == sha_before


def test_http_routes_security_disabled_by_default_and_traversal(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    repo_db = ROOT / "data" / "bangbang.sqlite3"
    sha_before = sha256_file(repo_db)
    tmp_db = _with_temp_db(tmp_path)
    monkeypatch.setenv("BB_DATABASE", str(tmp_db))
    storage._resolved_database.cache_clear()
    storage.close_cached_connections()

    from bangbang.network import http_server, tank_studio_routes
    from bangbang.services.auth_service import Store

    orig_store = http_server.STORE
    http_server.STORE = Store()
    monkeypatch.delenv("BB_ENABLE_TANK_STUDIO", raising=False)
    monkeypatch.setattr(tank_studio, "_CLI_ENABLED", False)

    httpd = http_server.Server(("127.0.0.1", 0), http_server.Handler)
    port = httpd.server_port
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        # 1. Disabled by default -> 404
        for req_path in ("/dev/tank-studio/", "/api/dev/tank-studio/tanks"):
            conn.request("GET", req_path)
            r = conn.getresponse()
            r.read()
            assert r.status == 404

        # 2. Explicitly enabled -> serves studio HTML, APIs, blocks traversal & non-loopback
        monkeypatch.setenv("BB_ENABLE_TANK_STUDIO", "1")
        conn.request("GET", "/dev/tank-studio/")
        r_html = conn.getresponse()
        html = r_html.read().decode("utf-8")
        assert r_html.status == 200
        assert r_html.getheader("Content-Security-Policy")
        assert "Bang Bang Tank Studio" in html

        conn.request("GET", "/api/dev/tank-studio/tanks")
        r_list = conn.getresponse()
        data = json.loads(r_list.read().decode("utf-8"))
        assert r_list.status == 200
        assert data["counts"]["active"] == 81
        assert data["counts"]["retired"] == 10

        conn.request("GET", "/api/dev/tank-studio/tanks/songoku")
        r_goku = conn.getresponse()
        goku = json.loads(r_goku.read().decode("utf-8"))
        assert r_goku.status == 200
        assert goku["tank"]["tankId"] == 10000042

        # Path traversal & disallowed extension checks
        for bad_path in (
            "/api/dev/tank-studio/custom-asset/aegis_vanguard/..%2Factions.py",
            "/dev/tank-studio/../rez/secret.json",
            "/bundles/../../index.html",
        ):
            conn.request("GET", bad_path)
            r_bad = conn.getresponse()
            r_bad.read()
            assert r_bad.status == 404

        # Non-loopback origin on POST -> 403
        conn.request(
            "POST",
            "/api/dev/tank-studio/practice/create",
            body=json.dumps({"tankId": 10000042}).encode("utf-8"),
            headers={"Content-Type": "application/json", "Origin": "https://evil.example"},
        )
        r_orig = conn.getresponse()
        r_orig.read()
        assert r_orig.status == 403

        # Non-loopback client_address check via direct route unit call
        class _FakeRemote:
            path = "/api/dev/tank-studio/tanks"
            command = "GET"
            client_address = ("10.0.0.25", 12345)
            headers = {}

            def __init__(self):
                import io
                self.wfile = io.BytesIO()
                self.code = 0

            def send_response(self, code):
                self.code = code

            def send_header(self, k, v):
                pass

            def end_headers(self):
                pass

        fake = _FakeRemote()
        assert tank_studio_routes.handle(fake) is True
        assert fake.code == 403
    finally:
        conn.close()
        httpd.shutdown()
        httpd.server_close()
        http_server.STORE = orig_store
        storage.close_cached_connections()
        storage._resolved_database.cache_clear()

    assert sha256_file(repo_db) == sha_before
