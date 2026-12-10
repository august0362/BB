# Wukong mini-rework — integration contract (shared by Agent 1 & Agent 2)

Working copy: this folder (`Bang Bang VIE`, local only). Not a git repo.
The server-PC copy of Bang Bang VIE is NOT touched: no deploy, no SSH, no admin/remote tools.

## IDs (proposed by coordinator; Agent 1 must verify they are unused in code AND in the
## template DB tables, read-only)

| Item | ID | Notes |
|---|---|---|
| Tank | 10000036 | `WukongActions`, `server/bangbang/gameplay/tanks/wukong.py` |
| Ẩn Thân Chi Thuật (clone skill, shares slot 1 with dash 310201) | **310251** | new skill id |
| Linh Hầu (stacking passive buff) | **310151** | new buff id, stack count = points |

If Agent 1 finds a collision, Agent 1 picks a replacement, updates THIS file (table above +
changelog below), and states it in the report. Agent 2 re-reads this file before finalising
its manifest. Coordinator reconciles at review.

## Semantic keys (follow existing `assets/tanks/wukong/manifest.json` convention)

| Purpose | Semantic key (default skin) |
|---|---|
| Clone skill icon | `skills.skill_310251.icon` |
| Linh Hầu buff icon | `buffs.buff_310151_linh_hau_icon` |

Per-skin variants: Agent 2 determines how skins currently get per-skin skill/buff icons
(e.g. the `skills.variant_611xxx.icon` entries) and proposes per-skin keys in
`ASSET_MANIFEST.json` following that same convention. Agent 1 wires only the default keys
with a placeholder (an existing, valid icon file — no new art).

## File ownership

- Agent 1 (gameplay): `server/**`, `assets/tanks/wukong/manifest.json` (add placeholder entries
  only; never modify/replace existing image files), `client/dist/**` only if strictly required,
  `tools/test_wukong_rework.py`, `docs/wukong_rework/WUKONG_REWORK_REPORT.md`,
  backup snapshots under `docs/wukong_rework/backup/`.
- Agent 2 (assets): `handoff/wukong_rework_icon_asset_handoff/**` and
  `handoff/wukong_rework_icon_asset_handoff.zip`. Read-only everywhere else.
- Neither agent edits other tanks' files unless strictly necessary (Agent 1 must justify).

## Changelog
- 2026-12-10 coordinator: initial contract.
