"""Update the B | S | P columns in docs/TANK_ROLE_INVENTORY.md from verified calibration results."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re

REPO_ROOT = Path(__file__).resolve().parents[2]
TOOL_DIR = Path(__file__).resolve().parent


def update_inventory(
    *,
    inventory_md: Path = REPO_ROOT / "docs" / "TANK_ROLE_INVENTORY.md",
    results_dir: Path = TOOL_DIR / "results",
) -> int:
    b_path = results_dir / "b_calibration_summary.json"
    s_path = results_dir / "s_diagnostics_summary.json"
    p_path = results_dir / "p_evaluation_summary.json"

    b_map = {}
    if b_path.exists():
        b_data = json.loads(b_path.read_text(encoding="utf-8"))
        for row in b_data.get("roster_b_scores", []):
            b_map[int(row["tank_id"])] = f"{row['b_predicted']:.1f} (B0:{row['b0_analytical']:.1f})"

    s_map = {}
    if s_path.exists():
        s_data = json.loads(s_path.read_text(encoding="utf-8"))
        for row in s_data.get("tanks", []):
            s_map[int(row["tank_id"])] = f"{row['s_score']:+.1f}"

    p_map = {}
    if p_path.exists():
        p_data = json.loads(p_path.read_text(encoding="utf-8"))
        for row in p_data.get("tanks", []):
            p_map[int(row["tank_id"])] = f"{row['p_score']:.1f} (n={row['matches']})"

    lines = inventory_md.read_text(encoding="utf-8").splitlines()
    updated = 0
    id_pat = re.compile(r"^\|\s*`(1000\d{4})`")
    new_lines = []
    for line in lines:
        m = id_pat.match(line)
        if m and line.rstrip().endswith("|"):
            tid = int(m.group(1))
            parts = line.split("|")
            # Table has 11 data columns -> split('|') produces 13 elements (leading/trailing '')
            if len(parts) >= 13:
                b_val = b_map.get(tid, "`Pending`")
                s_val = s_map.get(tid, "`Pending`")
                p_val = p_map.get(tid, "`Pending`")
                parts[-4] = f" {b_val} "
                parts[-3] = f" {s_val} "
                parts[-2] = f" {p_val} "
                line = "|".join(parts)
                updated += 1
        new_lines.append(line)

    inventory_md.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
    return updated


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--inventory", type=Path, default=REPO_ROOT / "docs" / "TANK_ROLE_INVENTORY.md")
    parser.add_argument("--results", type=Path, default=TOOL_DIR / "results")
    args = parser.parse_args()
    n = update_inventory(inventory_md=args.inventory, results_dir=args.results)
    print(f"Updated {n} tank rows in {args.inventory}")
