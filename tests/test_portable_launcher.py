"""Tests for portable_launcher read-only SQLite WAL check (Defect #1)."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.application import portable_launcher


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class TestPortableLauncherReadOnlyCheck(unittest.TestCase):
    def test_wal_sidecar_fallback_to_immutable_without_mutation(self) -> None:
        with tempfile.TemporaryDirectory(prefix="bb_launcher_wal_") as tmp:
            db_path = Path(tmp) / "wal_test.sqlite3"
            # Create a real WAL-mode database with uncheckpointed WAL data + sidecars.
            writer = sqlite3.connect(db_path)
            try:
                writer.execute("PRAGMA journal_mode=WAL")
                writer.execute("PRAGMA wal_autocheckpoint=0")
                writer.execute("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT)")
                writer.execute("INSERT INTO items (name) VALUES ('tank_a')")
                writer.commit()
                # Open a second read transaction so -wal and -shm sidecars stay present on disk.
                reader = sqlite3.connect(db_path)
                try:
                    reader.execute("BEGIN")
                    reader.execute("SELECT * FROM items").fetchall()
                    writer.execute("INSERT INTO items (name) VALUES ('tank_b')")
                    writer.commit()

                    wal_path = Path(str(db_path) + "-wal")
                    shm_path = Path(str(db_path) + "-shm")
                    self.assertTrue(wal_path.exists(), "Expected -wal sidecar on disk")
                    self.assertTrue(shm_path.exists(), "Expected -shm sidecar on disk")

                    db_hash_before = _sha256(db_path)
                    wal_hash_before = _sha256(wal_path)

                    # Simulate unmappable -shm / read-only WAL OperationalError on ?mode=ro.
                    real_connect = sqlite3.connect
                    seen_uris: list[str] = []

                    def fake_connect(database, *args, **kwargs):
                        seen_uris.append(str(database))
                        if str(database).endswith("?mode=ro"):
                            raise sqlite3.OperationalError("unable to open database file")
                        return real_connect(database, *args, **kwargs)

                    with mock.patch.object(portable_launcher.sqlite3, "connect", side_effect=fake_connect):
                        result = portable_launcher.check_database_readonly(db_path)

                    self.assertEqual(result, "ok")
                    self.assertEqual(len(seen_uris), 2)
                    self.assertTrue(seen_uris[0].endswith("?mode=ro"))
                    self.assertTrue(seen_uris[1].endswith("?mode=ro&immutable=1"))
                    self.assertEqual(_sha256(db_path), db_hash_before)
                    self.assertEqual(_sha256(wal_path), wal_hash_before)
                finally:
                    reader.close()
            finally:
                writer.close()

    def test_quick_check_operational_error_on_query_also_falls_back(self) -> None:
        with tempfile.TemporaryDirectory(prefix="bb_launcher_query_") as tmp:
            db_path = Path(tmp) / "query_test.sqlite3"
            conn = sqlite3.connect(db_path)
            try:
                conn.execute("CREATE TABLE t (x INTEGER)")
                conn.commit()
            finally:
                conn.close()

            calls: list[str] = []
            real_quick = portable_launcher._quick_check_uri

            def flaky_quick(uri: str) -> str:
                calls.append(uri)
                if uri.endswith("?mode=ro"):
                    raise sqlite3.OperationalError("unable to open database file")
                return real_quick(uri)

            with mock.patch.object(portable_launcher, "_quick_check_uri", side_effect=flaky_quick):
                self.assertEqual(portable_launcher.check_database_readonly(db_path), "ok")
            self.assertEqual(len(calls), 2)
            self.assertTrue(calls[1].endswith("?mode=ro&immutable=1"))

    def test_corrupt_quick_check_result_raises(self) -> None:
        with tempfile.TemporaryDirectory(prefix="bb_launcher_corrupt_") as tmp:
            db_path = Path(tmp) / "corrupt.sqlite3"
            db_path.write_bytes(b"")
            with mock.patch.object(portable_launcher, "_quick_check_uri", return_value="corrupt page 1"):
                with self.assertRaises(RuntimeError):
                    portable_launcher.check_database_readonly(db_path)

    def test_cli_check_passes(self) -> None:
        py = ROOT / "runtime" / "python" / "python.exe"
        exe = py if py.is_file() else Path(sys.executable)
        proc = subprocess.run(
            [str(exe), str(SERVER_DIR / "portable_launcher.py"), "--check"],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=30,
        )
        self.assertEqual(proc.returncode, 0, msg=f"stdout={proc.stdout}\nstderr={proc.stderr}")
        payload = json.loads(proc.stdout.strip().splitlines()[-1])
        self.assertEqual(payload["database"], "ok")
        self.assertEqual(payload["combat"]["abi_version"], 1)

    def test_open_pages_admin_only_and_offline_launchers(self) -> None:
        opened: list[str] = []
        with mock.patch.object(portable_launcher.webbrowser, "open", side_effect=lambda u, **_: opened.append(u)):
            portable_launcher.open_pages("http://127.0.0.1:19083", admin_only=True)
        self.assertEqual(opened, ["http://127.0.0.1:19083/admin/buff/"])

        self.assertFalse((ROOT / "run_admin.bat").exists())
        run_bat = (ROOT / "run.bat").read_text(encoding="utf-8")
        self.assertIn("portable_launcher.py", run_bat)
        self.assertIn("--game-only", run_bat)
        stop_bat = (ROOT / "stop.bat").read_text(encoding="utf-8")
        self.assertIn("--stop", stop_bat)
        self.assertNotIn("--all", stop_bat)

        ps_filter = portable_launcher._launcher_ps_filter(12345)
        expected_prefix = str(ROOT.resolve()).rstrip("\\/") + "\\"
        self.assertIn(f"*{expected_prefix}*", ps_filter)


if __name__ == "__main__":
    unittest.main(verbosity=2)
