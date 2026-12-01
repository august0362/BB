import os
import shutil
import struct
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "server"))

from bangbang.persistence import storage
from bangbang.services import player_settings_service
from bangbang.network import sixcube_server


def test_c75_rename_preserves_setting_flag():
    """Verify sixcube_server C75 rename re-emits S1036 alongside S1016 and persists C79/C88."""
    source_text = (ROOT / "server" / "bangbang" / "network" / "sixcube_server.py").read_text(encoding="utf-8")
    assert "in (1016,1036)" in source_text, "C75 rename must include S1036 in _template_batch"

    orig_env = os.environ.get("BB_DATABASE")
    orig_db_path = storage.DEFAULT_DATABASE
    with tempfile.TemporaryDirectory() as tmpdir:
        temp_db = Path(tmpdir) / "bangbang_test.sqlite3"
        shutil.copy2(orig_db_path, temp_db)
        os.environ["BB_DATABASE"] = str(temp_db)
        storage._resolved_database.cache_clear()
        try:
            assert storage.database_path() == temp_db.resolve()

            # 1. Persist settingFlag via C79 and keyBoardSet/skillSlot via C88 on isolated DB copy
            custom_flag = 65536 | 2097152
            c79_mid, c79_body = player_settings_service.save(79, struct.pack("<I", custom_flag))
            assert c79_mid == 1036 and struct.unpack_from("<I", c79_body, 0)[0] == custom_flag

            options_json = '{"keyBoardSet":["81-84","1001-70"],"skillSlot":[10,1,2]}'
            encoded = options_json.encode("utf-8")
            c88_payload = struct.pack("<H", len(encoded)) + encoded
            c88_mid, c88_body = player_settings_service.save(88, c88_payload)
            assert c88_mid == 1047 and c88_body == c88_payload

            # 2. Verify snapshot returns both persisted S1036 and S1047
            snap = player_settings_service.snapshot()
            assert 1036 in snap and 1047 in snap
            assert struct.unpack_from("<I", snap[1036], 0)[0] == custom_flag
            assert snap[1047] == c88_payload

            # 3. Simulate C75 _template_batch with (1016, 1036) frames
            templates = sixcube_server.load_templates()
            frames = [
                f for f in templates
                if struct.unpack_from("<H", f, 2)[0] in (1016, 1036)
            ]
            mids_in = [struct.unpack_from("<H", f, 2)[0] for f in frames]
            assert 1016 in mids_in and 1036 in mids_in, f"Expected both 1016 and 1036 in GATE_TEMPLATES, got {mids_in}"

            batch = sixcube_server._template_batch(frames, None)
            pos = 0
            found_flag = None
            found_mids = []
            while pos + 8 <= len(batch):
                length, mid = struct.unpack_from("<HH", batch, pos)
                body = batch[pos + 8 : pos + length]
                found_mids.append(mid)
                if mid == 1036:
                    found_flag = struct.unpack_from("<I", body, 0)[0]
                pos += length

            assert 1016 in found_mids and 1036 in found_mids, f"Rename batch missing S1036: {found_mids}"
            assert found_mids.index(1016) < found_mids.index(1036), f"S1036 must follow S1016 so saved settingFlag wins: {found_mids}"
            assert found_flag == custom_flag, f"Expected preserved settingFlag={custom_flag}, got {found_flag}"
        finally:
            if orig_env is None:
                os.environ.pop("BB_DATABASE", None)
            else:
                os.environ["BB_DATABASE"] = orig_env
            storage._resolved_database.cache_clear()


if __name__ == "__main__":
    test_c75_rename_preserves_setting_flag()
    print("M9_SETTINGS_SERVER_TESTS_OK")
