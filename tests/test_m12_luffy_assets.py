"""Acceptance checks for the local, post-chain Luffy V3 package."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))

from bangbang.gameplay.tanks.semantic_assets import build_organized_overrides_payload


def test_luffy_assets_are_available_as_scoped_form_bindings():
    args = {"assets_root": ROOT / "assets", "tanks_filter": "luffy"}
    data = build_organized_overrides_payload(**args)
    assert data["diagnostics"]["errors"] == []
    kit = data["luffyV3"]
    assert kit["appearances"] == [313, 314, 315]
    assert [len(form["body"]["frames"]) for form in kit["forms"][1:]] == [48, 48, 48]
    assert [form["cannon"]["directionLayout"]["mode"] for form in kit["forms"][1:]] == ["rotate"] * 3
    assert [row["visualLaunchIntervalFrames"] for row in kit["timing"]] == [6, 3, 9, 2]
    assert [row["visualFlightFrames"] for row in kit["timing"]] == [7, 5, 10, 4]
    for form, icons in zip(kit["forms"], kit["icons"]):
        assert all(form[key]["frameMs"] == 1000 / 24 for key in ("e1_dash", "e2_punch", "space_gatling"))
        assert all(icons[key]["width"] == 50 for key in ("passive", "basic", "e1", "e2", "space", "rHaki"))
    assert kit["icons"][-1]["rNextGear"] is None
    assert "luffyV3" not in build_organized_overrides_payload(**args, mode="off")
    assert "luffyV3" not in build_organized_overrides_payload(assets_root=ROOT / "assets", tanks_filter="songoku")
