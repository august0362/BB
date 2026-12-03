"""Songoku V2 uses scoped post-chain assets while the organized baseline stays intact."""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))

from bangbang.gameplay.tanks.semantic_assets import build_organized_overrides_payload


def test_songoku_v2_presentation_uses_distinct_verified_assets():
    assets = ROOT / "assets"
    payload = build_organized_overrides_payload(assets_root=assets)
    assert payload["diagnostics"]["errors"] == []
    presentation = payload["songokuV2"]
    assert set(presentation["appearances"]) == {"273", "274", "275"}
    assert all(len(forms) == 4 for forms in presentation["appearances"].values())
    assert [len(aura["frames"]) for aura in presentation["auras"]] == [9, 18, 18, 18]
    assert all(aura["frameMs"] == 1000 / 24 for aura in presentation["auras"])
    assert set(presentation["beam"]) == {"charge", "beam", "impact", "dissipate"}
    for visual, combat in zip(presentation["stages"], payload["songokuCombat"]["stages"], strict=True):
        assert (visual["beamWidth"], visual["beamRange"]) == (combat["beamWidth"], combat["beamRange"])
    assert presentation["stages"][-1]["impactVisualScale"] == 1.63
    icons = [icon for stage in presentation["icons"] for icon in stage.values()]
    assert len({icon["url"] for icon in icons}) == 20
    for icon in icons:
        assert icon["sha256"] == hashlib.sha256((assets / icon["url"].removeprefix("/organized-assets/")).read_bytes()).hexdigest()
    assert "songokuV2" not in build_organized_overrides_payload(assets_root=assets, mode="off")
    legacy = json.loads((assets / "tanks/songoku/manifest.json").read_bytes())
    assert legacy["assets"]["body.default"]["path"] == "body/default.png"
    assert legacy["appearances"]["skins"] == [274, 275]
