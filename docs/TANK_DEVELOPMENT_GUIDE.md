# BangBang Tank Extensibility Audit, 2D Asset Specification & Future Tank Development Guide (Phase 10.1–10.3)

> [!IMPORTANT]
> **Architectural Invariants**:
> 1. **Authoritative 2D Combat & 2D Renderer Only**: BangBang runs a deterministic 2D authoritative Python/C++ server (`SimulationWorld` / `TankActions`) paired with a 2D HTML5 Canvas/WebGL sprite renderer ([`battle_view.js`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/rendering/battle_view.js)). **There is NO 3D runtime migration.** External 3D generators (such as **Tripo Studio**) are used strictly offline to author meshes that are rendered in Blender into 2D RGBA PNG sprite sheets and icons matching the exact 2D catalog contract below.
> 2. **No `TankActions` Rewrite**: `TankActions` ([`battle_runtime.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/engine/battle_runtime.py#L483)) is a 1,400+ line central hub (`graphify` top god-node) coupled to 91 battle-tested kits, Kakashi's `BorrowedE` spell-stealing proxy, checkpoint serialization, and C++ accelerated movement/projectiles. New tanks extend `TankActions` directly and reuse lightweight helper modules rather than introducing deep inheritance hierarchies or ECS rewrites.
> 3. **Hash-Pinned Baseline Catalogs**: Baseline client catalogs (`m6_asset_catalog.json`, `m81319_tanks_catalog.json`, `m8_garage_catalog.json`, etc.) enforce chained `expectedCatalogSha256` integrity checks across `m81314` → `m81338`. Adding Tank #92+ **must** merge via a post-chain extension sidecar rather than mutating pinned baseline JSONs.

---

## 1. Backend Extensibility Audit (Phase 10.1)

### 1.1 Registry & Discovery Touchpoints
Adding a tank (`nTankId`, e.g., `10000117`) currently touches **two manual lists** in [`server/bangbang/engine/battle_runtime.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/engine/battle_runtime.py) plus template tables:

1. **Template Repository ([`template_repo.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/persistence/template_repo.py))**:
   - `TankBaseTemplate_table.xml`: Core tank definition (`nId`, `szName`, `nClassification`, `nSkill1..4` -> slots `0/1/2/3`, `nShowId` -> external appearance ID, `szIconName`).
   - `TankUpTemplate_table.xml`: 6 rows (`nLv = 1..6`) keyed by `(nTankId, nLv)` defining `iHp`, `iAttack`, `iEgAtk`, `iArmor`, `iEgArmor`, `iCentesis`, `iEgCtsis`, `iSpeed`, `iFireInterv`, `nFireRange`, `iMp`. *(Competitive PvP locks `COMPETITIVE_TANK_LEVEL = 6` via [`ruleset.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/engine/ruleset.py); PvE also reads `TankStrengthen_table.xml` if `allow_tank_strength` is enabled).*
   - `SkillTemplate_table.xml`, `BuffTemplate_table.xml`, `BulletExhibit_table.xml`, and `ItemTemplate_table.xml` (for inventory/shop ownership item `iReuseA = str(nTankId)`).
2. **`SUPPORTED_TANKS` & `tank_action_classes()` ([`battle_runtime.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/engine/battle_runtime.py#L24-L166))**:
   - `SUPPORTED_TANKS` (`L24–36`): Hardcoded `tuple[int, ...]` of 91 IDs checked by [`prebattle_selection.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/services/prebattle_selection.py), [`economy_service.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/services/economy_service.py), [`tank_upgrade.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/services/tank_upgrade.py), and [`headless.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/engine/headless.py).
   - `tank_action_classes()` (`L43–166`): Lazy-imports each subclass from `server/bangbang/gameplay/tanks/<slug>.py` and maps `{nTankId: Subclass}`.
   - `DEFERRED_TANKS` in [`storage.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/persistence/storage.py#L29): Currently `frozenset()`; can temporarily gate unfinished tanks out of player selection while combat work is in progress.

### 1.2 `TankActions` Lifecycle, Combat Hooks & Resource Systems
Every tank module subclasses `TankActions` (`SLOTS = {0: basic_id, 1: e_id, 2: r_id, 3: space_id}`) and overrides only the hooks its kit requires:

| Hook / Helper | Signature / Mechanism | Extensibility Notes & Pitfalls |
| :--- | :--- | :--- |
| `__init__(self, ...)` | Initializes per-actor state, `Charges(max_count, cd_ms)` pools, mark dicts, passive buff (`self._buff(...)`). | Any new `int` timestamp attribute (`*_until`, `*_at`, `*_next_charge`) **must** be rebased on checkpoint restore (see §1.5). |
| `cast(self, now, slot, tx, ty, target_id)` | Entry point for basic (`0`), `E` (`1`), `R` (`2`), `Space` (`3`). Guild active (`4`) is handled by `guild_combat.py`. | Always pass `school='physical' \| 'energy' \| 'true'` explicitly to `self.damage(...)` (default is `'physical'`). Pass `basic=True` **only** on slot-0 basic hits so basic lifesteal, guild extra-shots (`1800`/`1900`), and Bullet Protection (`30101`) trigger accurately. |
| `step(self, now)` | Called every simulation tick (`33ms` / `30 Hz`). | Call `super().step(now)` **first** so flights, timed buffs, stealth, shields, MP regen, and summons tick before custom logic. |
| `_speed(self, now)` | Computes effective movement speed. | 60 of 91 subclasses override `_speed`. Always call or respect the Phase 4 `[0.30 * base, 1.80 * base]` movement speed clamp helper unless returning `0` (root/stasis/channel lock) or executing a fixed dash velocity. |
| `shoot(...)` & `on_bullet_hit(...)` | Spawns authoritative projectile flights tracked in `self.flights` (accelerated by C++ `_combat_accel` for standard flights). | Custom per-flight dict keys (`pierce`, `wall_pierce`, `hit_allies`, `attack_key`, `damage_scale`) are preserved in Python; ensure values are JSON-primitive (`int`, `float`, `str`, `bool`, `list`) for `battle_persistence.py`. |
| `restore_hp(...)` & `add_shield(...)` | Central healing and `Shield` absorption (`self.shields`). | **Never** mutate `self.hp += ...` directly for normal healing — route through `self.restore_hp(amount, now, ...)` so Grievous Wounds (`60%`) and the Phase 4 rolling 3s `70% max_hp` heal cap apply. `add_shield()` enforces the `100% max_hp` active shield cap. |
| `sync_mp(self)` & `S1579` slot swap | `self.mp` (`0..100` resource/ammo bar) + `self.send_skill_replace(slot, new_skill_id)`. | Used by 25 MP/ammo kits (Ichigo, Kakashi, Athena, Falcon, Time Goddess, Night Wing, etc.) and stance/form kits (Angel, Sơn Tinh, Optimus, Deadpool). Requires reconnect resume entries (§1.5). |

### 1.3 Hardcoded `tank_id` & Buff-ID Couplings Found in Engine
Inspection of `battle_runtime.py` and `battle_persistence.py` uncovered **specific hardcoded tank/buff branches** that bypass polymorphism:

1. **Directional Projectile Blocking & Reflection ([`battle_runtime.py#L866-L875`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/engine/battle_runtime.py#L866-L875))**:
   - `projectile_blocked()` hardcodes buff IDs `341211` (Edwina `±90°`), `351311` (Zoro `R` reflection), and `382311` (Hikari `±90°`).
   - *Minimal Hook Recommendation*: Delegate fallback `target.blocks_projectile(flight, now) -> bool` on `TankActions` (default `False`) so future barrier/reflector tanks need zero edits to `battle_runtime.py`.
2. **Silence-on-Hard-CC Interrupts ([`battle_runtime.py#L1134`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/engine/battle_runtime.py#L1134))**:
   - `_buff()` checks `if self.tank_id in (10000045, 10000051, 10000057, 10000058, 10000060, 10000062, 10000090, 10000094, 10000102): self.on_control(now)` when applying silence.
   - *Minimal Hook Recommendation*: Check `getattr(self, 'SILENCE_TRIGGERS_ON_CONTROL', False)` alongside the legacy tuple.
3. **Reactive Damage/Buff Hooks ([`battle_runtime.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/engine/battle_runtime.py))**:
   - `_buff()` special-cases `388111` (Chu Du `L1069`) and `391311`/`391312` (Daredevil `L1130`); `cleanse()` special-cases `10000048`/`10000099` marks (`L898–906`); `damage()` special-cases `10000105` Fire God (`L1494, L1519`), `athena_shield` (`L1562`), `10000040` Wolf (`L1602`), and `10000073` Baymax ally damage redirect (`L1607`).
   - *Rule for New Tanks*: Implement reactive behavior via `on_damaged(self, source, amount, school, basic, now)` or `on_ally_damaged(...)` overrides rather than adding new `self.tank_id == ...` branches in `damage()`.

### 1.4 Kakashi `BorrowedE` (`10000055`) Cross-Tank Contract
> [!WARNING]
> **Hidden Global Coupling**: In [`kakashi_borrowing.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/gameplay/tanks/borrowing/kakashi_borrowing.py#L88), Kakashi's `R` (`330301`) looks up `tank_action_classes().get(hit_target.tank_id)` and wraps **any** registered tank class inside [`BorrowedE`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/gameplay/tanks/borrowing/borrowed_e.py)!
> - When Tank #92 is added to `tank_action_classes()`, Kakashi can immediately steal its `E` (`slot 1`) in live matches.
> - You **must** audit [`borrowed_e_rules.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/gameplay/tanks/borrowing/borrowed_e_rules.py) for the new tank:
>   1. Ensure `__init__` passive buffs on the donor do NOT leak permanently onto Kakashi when `BorrowedE` instantiates the donor helper (`overrides(tank_id)` suppresses passive methods/buffs).
>   2. If the new tank's `E` temporarily modifies `slot 0` (like Sơn Tinh, Zoro, Falcon, or Night Wing), register it in `borrowed_e_rules.py` so Kakashi's basic attack restores cleanly to `330100` when the 20s borrow expires.

### 1.5 Persistence, Checkpoint Reconnect, Multiplayer Sync & Headless/RL
1. **Checkpoint & Reconnect ([`battle_persistence.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/persistence/battle_persistence.py))**:
   - **Timestamp Rebasing (`TIMES`, `L21–41`)**: Any custom monotonic-clock attribute (e.g. `foo_until`) not matching existing names in `TIMES` will freeze/expire wrongly after server restart unless added to `TIMES` (or stored inside `self.buffs` / `Charges`, which rebase automatically!). **Best Practice**: Prefer timed `self.buffs[buff_id]` and `Charges` over ad-hoc `*_until` attributes.
   - **Summons (`restore_arena`, `L194–227`)**: `restore_arena` dispatches `npc_template` IDs (`41115` `HuluTurret`, `35701` `StrangeShadow`, `42701` Pumpkin, `43501/43502` Minion, `44501` Joker, `47001` Kurumi, `47601` Sniper). Reuse `HuluTurret` / `StrangeShadow` or register any new `npc_template` constructor here.
   - **Reconnect Packet Synthesis (`resume_packets`, `L339–467`)**: Hardcodes `tank_id` tuples for dynamic `S1579` slot-replacement replay (`L339–378`), active `S1572` MP bar sync (`L399`), channel bars (`359411` Athena, `377401` Saitama), and `S1590` reflection windows (`351311` Zoro, `386311` Tsubasa). Expose `actor.resume_slot_overrides(now)` / `HAS_MP_BAR = True` so new stance/MP tanks reconnect cleanly without growing hardcoded ID lists.
2. **Multiplayer & Bot Policies**:
   - **Packet Routing ([`multiplayer_battle.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/services/multiplayer_battle.py) & [`viewers.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/services/viewers.py))**: Tank-agnostic (`S1579` slot swaps, `S1572` MP, `S1550` casts, `S1555` buffs route generically by `actor_id` and template IDs).
   - **Bot Loadouts ([`ai/loadouts.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/ai/loadouts.py))**: Reads `CrystalTankRmdTemplate_table.xml` or `RECOMMEND_FALLBACKS`; ensure the role/school mapping matches the tank's **actual** damage school (`physical` vs `energy`), avoiding the `nClassification=2/3` pitfall documented in `docs/TANK_ROLE_INVENTORY.md` §2.1.
   - **Bot Policies**: [`elite/teamwork.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/ai/elite/teamwork.py) assigns tactical formation roles (`SUPPORT`, `FRONTLINE`, `ARTILLERY`, `SKIRMISHER`, default `'fighter'`), and [`elite_policy.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/ai/elite/elite_policy.py) handles skill aiming automatically from `SkillTemplate` ranges (add to `_BASIC_SHOTS` only if `E`/`R`/`Space` requires manual lead/recast). Legacy bots (`bot_ai01..20.py` + `AI_TANKS` in `bot_setup_service.py`) are optional and only needed if the tank joins the 20-tank legacy PvE bot pool.
   - **Headless & RL ([`headless.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/engine/headless.py), [`rl_adapter/spaces.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/rl_adapter/spaces.py))**: Observation (`OBS_DIM = 86`) and Action (`Discrete/MultiDiscrete`) spaces are **100% tank-ID agnostic** (normalized stats/cooldowns/HP/MP). Zero RL adapter changes are required for new tanks.

### 1.6 Lightweight Composition Opportunities (Zero-Rewrite Pattern)
Instead of refactoring `TankActions`, compose new kits from existing building blocks:
- **Melee, Dash & Terrain Geometry**: Import `piercing_step`, `in_strip`, `in_cone`, `prepare_displacement`, and `accept_water_reclip` from [`_melee_common.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/gameplay/tanks/_melee_common.py) so dashes and knockbacks never strand actors inside water or walls.
- **Ammo/Charge Pools & Shields**: Use `combat_math.Charges` (auto-CDR aware, checkpoint-safe) and `combat_math.Shield` via `self.add_shield(...)`.
- **Declarative Class Flags**: Set `HAS_MP_BAR: bool = False` and optional `resume_slot_overrides(self, now) -> dict[int, int]` on `TankActions` subclasses so `battle_persistence.py` handles reconnect packets generically.

---

## 2. Frontend & 2D Asset Extensibility Audit (Phase 10.2–10.3)

### 2.1 Hash-Pinned Catalog Chain & Sidecar Extension Architecture
Client asset loading is split across two registries that **verify SHA-256 digests at runtime**:
1. **Battle Sprite & Audio Registry ([`battle_catalog_loader.js`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/resources/battle_catalog_loader.js))**:
   - Loads `assets/html5/m6_asset_catalog.json`, then chains `m81314_assets_catalog.json` → `m81319_tanks_catalog.json` (which registers all 91 tanks + skins) → `m81333` → `m81334` → `m81335` → `m81336` → `m81338`.
   - Every loader in `client/src/resources/loaders/` asserts `expectedCatalogSha256` on the previous catalog (`m81319` pins `m81314`; `m81333` pins `m81319`, etc.) and verifies per-file `sha256` on audio/sheets.
2. **UI / Garage / Portrait Registry ([`ui_asset_registry.js`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/resources/ui_asset_registry.js))**:
   - Loads `assets/html5/m8_garage_catalog.json` → `m81331_locale_catalog.json` → `m81337_garage_skin_catalog.json`.

> [!CAUTION]
> **Never edit `m6_asset_catalog.json`, `m81319_tanks_catalog.json`, or `m8_garage_catalog.json` directly!** Changing even 1 byte invalidates downstream `expectedCatalogSha256` assertions and halts client boot.
> **Required Extension Pattern**: Follow the `world_boss_assets.js` overlay pattern — append a post-chain optional sidecar merge (`assets/html5/custom_tanks_battle_catalog.json` at the end of `M6Assets.loadCatalog()` after [`battle_catalog_loader.js#L230`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/resources/battle_catalog_loader.js#L230), and `assets/html5/custom_tanks_ui_catalog.json` at the end of `M8UIAssets.load()` after [`ui_asset_registry.js#L179`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/resources/ui_asset_registry.js#L179)). Also precompress with [`tools/precompress_catalogs.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/tools/precompress_catalogs.py) (`.gz` / `.br`) when building for production.

### 2.2 Client Gameplay & Shop/Garage Touchpoints
- **[`client/src/gameplay/tank_registry.js`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/gameplay/tank_registry.js)**:
  - `NATIVE_TANK_IDS`: Add `nTankId` to the `Set` (`L290+`) so client prediction, HUD, and aim indicators treat it as a native supported tank.
  - `SOURCE_TYPES`: Map each active skill ID (`E`, `R`, `Space`, plus swapped stance/recast skill IDs) to its targeting reticle mode:
    - `1` = Self / Instant AoE around caster (no cursor aim needed)
    - `2` = Directional line / skillshot arrow
    - `3` = Ground-targeted circle / location reticle
    - `4` = Unit/Ally-targeted reticle (e.g., Athena `E`/`R`)
  - `RECAST` (optional): Add recast window skills (e.g., Deadpool `Space`, Susanoo) if a skill swaps into a timed second activation.
- **Garage UI ([`client/src/features/garage/tank_ui.js`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/features/garage/tank_ui.js))**: Data-driven from server snapshots + `M8UIAssets` (`portraits`, `items`, `skills`, `tankSkins`) + locale strings.
- **Normal Shop ([`server/bangbang/gameplay/data/normal_shop_catalog.json`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/gameplay/data/normal_shop_catalog.json) & [`shop_ui.js`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/features/shop/shop_ui.js))**: Add an item entry (`itemId`, `tankId`, `price`, `currency`, `iconUrl`, `iconSha256`) only when the tank should be purchasable in the public shop.

---

### 2.3 Exact 2D Sprite, Icon, VFX & Audio Specifications

All combat sprites live under `assets/rez/zh_CN/tank/{body,cannon}/` or `assets/custom_tanks/` (served under `/assets/...`) and use **8-bit/channel RGBA PNG-32 with straight (unpremultiplied) alpha** and **transparent background (`rgba(0,0,0,0)`)**.

#### A. World Scale & Pivot Alignment
- **Authoritative Physics Hitbox**: Every tank has collision radius **`36 px` (`72 px` diameter)**; nav-grid cell = **`24 × 24 px`**.
- **Visual Cell & Silhouette Footprint**: Standard frame cell is **`200 × 200 px`** (`offsetX: -100, offsetY: -100`, placing world origin `(0, 0)` at pixel `(100.0, 100.0)` — the **turret-ring / chassis center**) or compact **`150 × 150 px`** (`offsetX: -75, offsetY: -75`).
- **Recommended Tank Visual Silhouette**: **`88–118 px`** hull length/width centered at `(100, 100)`, leaving `>= 40 px` padding on all sides for tread dust, wings/capes, muzzle flash, and rotation without clipping cell borders.

#### B. Tank Body Sprite Sheet (`directionLayout.mode: "eight-groups"`)
Verified against [`body_display.js`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/rendering/body_display.js), [`body_motion.js`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/rendering/body_motion.js), and existing PNG sheets (e.g. Gundam `7c97304d5baea1475e345249ab789b70.png`):

| Parameter | Exact Requirement | Renderer Behavior |
| :--- | :--- | :--- |
| **Format & Grid** | `format: "png-sheet"`, **`K` columns × `8` rows** (`width = K * 200`, `height = 8 * 200 = 1600 px`; e.g., **`200 × 1600 px`** for `K=1` hover/static hull, or **`1200 × 1600 px`** for `K=6` animated walk/tread cycle). | Sliced row-major (`frameIndex = row * K + col`). |
| **8 Direction Rows (Top → Bottom)** | **Row 0**: `0°` (**North / Up `-Y`**)<br>**Row 1**: `45°` (**NE**)<br>**Row 2**: `90°` (**East / Right `+X`**)<br>**Row 3**: `135°` (**SE**)<br>**Row 4**: `180°` (**South / Down `+Y`**)<br>**Row 5**: `225°` (**SW**)<br>**Row 6**: `270°` (**West / Left `-X`**)<br>**Row 7**: `315°` (**NW**) | `NativeBodyTurn` selects nearest `45°` sector (`Math.round(deg / 45) % 8`) and smoothly canvas-rotates the residual **`±22.5°`** (`turnDurationMs = 250`). |
| **Camera & World Shadow** | **Orthographic camera at `85°–88°` overhead elevation** (slight foreshortening gives BangBang's signature chunky chibi-mecha depth). **World-fixed key light from Top-Left (`NW`, `315°`)** casting a soft (`alpha ~0.32`, `6–10 px` offset) ground shadow toward **Bottom-Right (`SE`, `+X, +Y`) in EVERY row**. | Because the light/shadow stays fixed in world space across all 8 rows rather than rotating with the tank, hull turns look grounded on the 2D terrain. |
| **Animation Cadence** | `NATIVE_BODY_TICK_MS = 41.67 ms` (`24 Hz` base clock). `standFrames: [0]`, `walkFrames: [0..K-1]` (`ticksPerFrame: 2` → **`12 FPS`**), `rushFrames: [0..K-1]` (`ticksPerFrame: 1` → **`24 FPS`**). | Advances only while moving (`speed > 0`). |

#### C. Tank Cannon / Turret Strip (`directionLayout.mode: "rotate"`)
Verified against [`battle_view.js`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/rendering/battle_view.js) and Gundam cannon `22b6107d007e736ac2a00a33b939fa0b.png`:

| Parameter | Exact Requirement | Renderer Behavior |
| :--- | :--- | :--- |
| **Format & Grid** | `format: "png-sheet"`, **`N` columns × `1` row** (`width = N * 200`, `height = 200 px`; e.g., **`200 × 200 px`** for `N=1` static turret or **`1200 × 200 px`** for `N=6` recoil + muzzle-flash strip). | `standFrames: [0]`, `fireFrames: [0, 1, ..., N-1]`. |
| **Zero-Angle Orientation** | Muzzle/weapon **MUST point straight UP (`0°` = North / `-Y`)** in every frame. Pivot `(100, 100)` (`offsetX: -100, offsetY: -100`) sits directly on the turret rotation pin matching the body's `(100, 100)` center. | `battle_view.js` continuously rotates the cannon sprite `0°–360°` toward the player's aim cursor (`atan2`). |
| **Camera & Shadow Rule** | **Pure `90°` top-down orthographic camera**, centered zenith key light, **NO directional ground drop-shadow** (only tight contact ambient occlusion on the turret collar). | Prevents a baked shadow from spinning unnaturally around the hull as the turret aims `360°`. |

#### D. Projectiles, Hit Explosions, UI Icons, Skins & Audio

| Asset Category | Path Convention | Dimensions & Format | Catalog / Table Binding |
| :--- | :--- | :--- | :--- |
| **Projectile Strip** | `assets/custom_tanks/<slug>/bullet_<id>.png` | `N × 1` RGBA PNG strip (typically `64×64` to `128×128` per frame, pointing **UP `0°` or RIGHT** per `BulletExhibit` convention; centered pivot `-W/2, -H/2`). | `BulletExhibit_table.xml` (`nBulletImageFrame = N`) + `bullets[exhibitId]` in battle sidecar. |
| **Hit / AoE Explosion** | `assets/custom_tanks/<slug>/explode_<id>.png` | `M × 1` RGBA PNG strip (`128×128` to `256×256` per frame, `12–24 FPS`, straight alpha additive-friendly glow). | `BulletExhibit_table.xml` (`nExplodeTotalFrame = M`) + `explosions` / `skillEffects` in battle sidecar. |
| **Garage Avatar Portrait** | `assets/custom_tanks/<slug>/avatar.png` | **`200 × 200 px`** RGBA PNG (`3/4` bust/chibi hero render). | `M8UIAssets.portraits[tankId]`. |
| **Prebattle Head Card** | `assets/custom_tanks/<slug>/head.png` | **`200 × 200 px`** (or `178 × 98 px`) RGBA PNG. | `M8UIAssets` head/card slot. |
| **Minimap Micro Icon** | `assets/custom_tanks/<slug>/micro.png` | **`24 × 24 px`** high-contrast circular RGBA PNG (readable at `1:1` pixel scale!). | `M6Assets` / `M8UIAssets` minimap icon. |
| **Skill Icons (`0, E, R, Space` + Swaps)** | `assets/custom_tanks/<slug>/skill_<skillId>.png` | **`50 × 50 px`** RGBA PNG (`2–3 px` dark inner bevel for HUD cooldown overlay legibility). | `SkillTemplate.szIconName` + `M8UIAssets.skills[skillId]`. |
| **Tank / Skin Item Icon** | `assets/custom_tanks/<slug>/item_<itemId>.png` | **`100 × 100 px`** RGBA PNG (Shop card optional **`200 × 200 px`** rendered at `160 × 140`). | `ItemTemplate` + `M8UIAssets.items[itemId]` + `normal_shop_catalog.json` (`sha256` pinned). |
| **Cosmetic Skins** | `assets/custom_tanks/<slug>_skin1/...` | Same body (`eight-groups`) + cannon (`rotate`) + portrait + skill-VFX overrides. | `TankSkinTemplate_table.xml` + [`tank_skins.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/services/tank_skins.py) + [`skin_effects.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/gameplay/modifiers/skin_effects.py) *(visual-only in Competitive PvP per Phase 2!)*. |
| **Fire / Skill / Hit SFX** | `assets/custom_tanks/<slug>/sfx_<id>.mp3` | **MP3**, **`44.1 kHz`**, `128–192 kbps` CBR, mono/stereo, trimmed leading silence `< 10 ms`, peak `-1.0 dBFS`, **exact `sha256` required**. | `M6Assets.audio` (`battle_catalog_loader.js` verifies full WebAudio decode + `sha256`). |

---

## 3. Concrete Tripo 3D-to-2D Sprite Authoring Pipeline (Offline Only — Zero 3D Runtime)

To turn AI/sculpted 3D models from **Tripo Studio** into production-ready 2D sprites indistinguishable from native BangBang tanks:

1. **Step A — Tripo Generation with Chibi-Mecha Proportions**:
   - Generate or import the tank in Tripo Studio with **exaggerated top-readability proportions** (chunky hull/shoulders, oversized barrel/weapon `~1.4x` realistic thickness, bold color blocking, clean PBR albedo without baked directional shadows).
   - Export `.glb` / `.fbx` and split in **Blender 5.2** into two collections centered at world origin `(0, 0, 0)` (the turret rotation pin):
     - `COL_Body`: Hull, treads/legs/hover-skirts, plus an invisible **Shadow-Catcher ground plane** at `Z = 0`.
     - `COL_Cannon`: Turret head + weapon barrel pointing along **`+Y` in Blender** (which maps to **UP / North `0°` (`-Y` image space)** in the top-down camera).
2. **Step B — Blender Orthographic Camera & Dual-Rig Lighting**:
   - **Resolution**: `200 × 200 px` per frame (`RGBA`, `Film -> Transparent = True`, `Color Management -> Khronos PBR Neutral` or `Standard`, straight alpha PNG-32).
   - **Orthographic Scale**: Set `ortho_scale` so `1.0` Blender unit = `36 px` collision radius (`ortho_scale = 200 / 36 = 5.556` BU); verify the hull spans `~2.5–3.2` BU (`90–115 px`).
   - **Body Render Pass (`COL_Body` + Shadow Catcher)**:
     - Camera at `(0, -0.52, 6.0)` pitched `5°` off zenith (`85°` overhead) looking at `(0, 0, 0)`.
     - **World-Fixed Key Sun** from `NW` (`azimuth 315°`, `elevation 50°`) + soft hemisphere fill (`0.45` energy) so the shadow catcher casts a crisp-soft `SE` (`+X, +Y`) ground shadow.
     - **Rotate `COL_Body` (NOT the camera or sun!) clockwise in `45°` steps** (`0°, 45°, 90°, 135°, 180°, 225°, 270°, 315°`) across `K = 6` walk/tread frames per step → `48` PNGs packed into a **`1200 × 1600 px`** sheet (`row 0..7`, `col 0..5`).
   - **Cannon Render Pass (`COL_Cannon`, Shadow Catcher OFF)**:
     - Pure **`90°` top-down orthographic camera** at `(0, 0, 6.0)`, symmetric zenith dome/ring light (zero directional cast shadow), optional Freestyle/`1.2 px` inverted-hull dark outline so the turret pops cleanly over the hull.
     - Keyframe `N = 6` recoil frames along local `-Y` (`0 -> -8 px` kickback on frame 1 + emissive muzzle flash plane on frames 1–2, easing back to `0` by frame 5) → pack horizontally into a **`1200 × 200 px`** strip.
   - **Portrait & Icon Passes**: Switch to a `35°` 3/4 hero camera (`50mm` perspective) for `200 × 200` `avatar.png` / `head.png`, and crop/paint high-contrast `24 × 24` `micro.png` + `50 × 50` `skill_*.png`.
3. **Step C — Automated Sheet Packing & Sidecar Manifest Generation**:
   - Run a small Python packer (`Pillow` + `hashlib.sha256`) that stitches the rendered frames, asserts zero non-zero alpha pixels on the outer `2 px` border of every `200 × 200` cell (preventing WebGL bilinear atlas bleed), computes `sha256` digests, and emits the `tankAppearances[externalId]` JSON stanza into `custom_tanks_battle_catalog.json`.

---

## 4. 13-Step Future Tank Development Workflow

1. **Reserve Collision-Free IDs**: Allocate unused `nTankId` (`10000117+`), `externalId` (`nShowId`), body/cannon visual IDs, `SkillTemplate` IDs (`0, E, R, Space` + stance/recast sub-skills), `BuffTemplate` IDs, `BulletExhibit` IDs, and `ItemTemplate` ownership ID across all SQLite/XML tables.
2. **Define Combat Role, School & Stat Band**: Assign one of the 6 primary roles (`Defender`, `Fighter`, `Assassin`, `Marksman`, `Mage`, `Support`), verify Lv1 & Lv6 stat bands against `docs/TANK_ROLE_INVENTORY.md` §2 (e.g., `nFireRange == 552` iff Marksman), and decide the **explicit** basic-attack school (`physical`, `energy`, or `dual_physical_energy`).
3. **Author Template Rows**: Add rows to `TankBaseTemplate_table.xml`, `TankUpTemplate_table.xml` (`nLv = 1..6`), `SkillTemplate_table.xml`, `BuffTemplate_table.xml`, `BulletExhibit_table.xml`, `CrystalTankRmdTemplate_table.xml`, and `ItemTemplate_table.xml`.
4. **Produce 2D Sprites, Icons & SFX (Tripo → Blender → PNG/MP3)**: Render the `eight-groups` body sheet (`200×1600` or `1200×1600`), `rotate` cannon strip (`200×200` or `1200×200`), bullet/explosion strips, `200×200` portrait, `24×24` micro icon, `50×50` skill icons, and `44.1 kHz` MP3 SFX with verified SHA-256 digests.
5. **Register Client Post-Chain Sidecar Assets**: Add `tankAppearances[externalId]`, `bullets`, `skillEffects`, and `audio` to `custom_tanks_battle_catalog.json` (merged post-`m81338` in `battle_catalog_loader.js`) and UI icons/locale entries to `custom_tanks_ui_catalog.json` (merged post-`m81337` in `ui_asset_registry.js`), leaving all hash-pinned baseline catalogs untouched.
6. **Implement `TankActions` Subclass**: Create `server/bangbang/gameplay/tanks/<slug>.py` using `_melee_common.py`, `combat_math.Charges`/`Shield`, explicit `school=...` on every `self.damage(...)`, `self.restore_hp(...)` for all heals, and Phase 4 `_speed` clamp helpers.
7. **Wire Backend Registry**: Register `<slug>` in `SUPPORTED_TANKS` and `tank_action_classes()` in `battle_runtime.py` (keep in `DEFERRED_TANKS` if still WIP).
8. **Audit Kakashi `BorrowedE` Compatibility**: Add passive-suppression and temporary slot-0 cleanup rules (if needed) to [`borrowed_e_rules.py`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/server/bangbang/gameplay/tanks/borrowing/borrowed_e_rules.py) and test Kakashi `R` (`330301`) stealing the new tank's `E`.
9. **Verify Persistence & Reconnect Resume**: Ensure any custom timers use `self.buffs`/`Charges` (or `TIMES` in `battle_persistence.py`), register any new `npc_template` summon in `restore_arena`, and verify `resume_packets` replays `S1579` dynamic slots and `S1572` MP bars on mid-match reconnect.
10. **Configure Client Gameplay Registry**: Add `nTankId` to `NATIVE_TANK_IDS` and skill aiming types (`1..4`) to `SOURCE_TYPES` (plus `RECAST` if applicable) in [`client/src/gameplay/tank_registry.js`](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/client/src/gameplay/tank_registry.js).
11. **Configure Bot Loadouts & Tactical Role**: Verify `ai/loadouts.py` maps the tank to its true role/school (never misrouting Fighters/Mages/Assassins via `nClassification=2/3`), add the tank ID to the appropriate tactical set in `ai/elite/teamwork.py`, and add any custom recast/aim hints to `elite_policy.py`.
12. **Wire Optional Progression / Shop / Skins**: Add shop listing in `normal_shop_catalog.json` (with icon `sha256`) and optional cosmetic skins in `TankSkinTemplate_table.xml` + `skin_effects.py` (strictly visual-only in `pvp_competitive`), then run `npm --prefix client run build` and `tools/precompress_catalogs.py`.
13. **Run Verification & Offline B/S/P Calibration**: Execute unit tests (basic school, CD/heal/shield/speed caps, Kakashi steal, checkpoint save/restore, reconnect), headless 1v1/5v5 bot smoke matches (`SimulationWorld`), client render check, and `tools/balance/` (`extract_roster.py` → `b_calibration` / `s_diagnostics` / `p_evaluation`) before enabling in live PvP queues.

---

## 5. Extension-Impact Table

| Area | Current files requiring changes | Proposed minimal workflow | Risks |
| :--- | :--- | :--- | :--- |
| **Templates & Stats** | `TankBaseTemplate_table.xml`, `TankUpTemplate_table.xml`, `SkillTemplate_table.xml`, `BuffTemplate_table.xml`, `BulletExhibit_table.xml`, `CrystalTankRmdTemplate_table.xml`, `ItemTemplate_table.xml` (`data/bangbang.sqlite3`) | Single declarative tank manifest (`tools/tank_sdk/register_tank.py` or dev overlay) validated for ID collisions across all 8 tables before import. | ID collisions (e.g. `990xxx` clashes in `BuffTemplate`; orphan rows like `10000068`/`10000116`); accidentally mutating player tables in `bangbang.sqlite3`. |
| **Combat Runtime & Registry** | `server/bangbang/gameplay/tanks/<slug>.py`, `server/bangbang/engine/battle_runtime.py` (`SUPPORTED_TANKS`, `tank_action_classes`, plus hardcoded `projectile_blocked` / `_buff` / `damage` ID checks) | Derive `SUPPORTED_TANKS = tuple(tank_action_classes())`; use `_melee_common.py` + `Charges`/`Shield` + optional fallback hooks (`blocks_projectile`, `SILENCE_TRIGGERS_ON_CONTROL`) without rewriting `TankActions`. | Omitting `school='energy'` (silently defaults to `'physical'`); bypassing `restore_hp()`/`add_shield()` Phase 4 caps; desyncing `SUPPORTED_TANKS` vs `tank_action_classes()`. |
| **Kakashi Spell-Steal (`10000055`)** | `server/bangbang/gameplay/tanks/borrowing/borrowed_e_rules.py` | Mandatory checklist item + automated test casting Kakashi `R` (`330301`) on every new tank in `tank_action_classes()`. | Donor `__init__` passives leaking permanently onto Kakashi, or donor `E` overwriting Kakashi's slot-0 basic attack after the 20s borrow expires. |
| **Checkpoint & Reconnect** | `server/bangbang/persistence/battle_persistence.py` (`TIMES`, `restore_arena` summons, `resume_packets` `S1579`/`S1572`/channels) | Prefer `self.buffs` & `Charges` over raw `*_until` ints; read class flags (`HAS_MP_BAR`, `resume_slot_overrides`) in `resume_packets`. | Unrebased `*_until` timestamps freezing skills after checkpoint restore; missing `S1579`/`S1572` packets leaving reconnected clients with stale HUD slots or `0 MP`. |
| **Bot AI & Loadouts** | `server/bangbang/ai/loadouts.py`, `server/bangbang/ai/elite/teamwork.py`, `server/bangbang/ai/elite/elite_policy.py` (optional: `bot_setup_service.py` + `ai/legacy/tanks/bot_aiXX.py`) | Key `loadouts.py` fallback by explicit role + actual damage school; add ID to one `teamwork.py` set; rely on `elite_policy.py` generic `SkillTemplate` range solver. | Setting `nClassification=2/3` on a Fighter/Mage/Assassin causes `loadouts.py` to equip Tank/Support guild skills and wrong-school crystals. |
| **Client Gameplay & HUD** | `client/src/gameplay/tank_registry.js` (`NATIVE_TANK_IDS`, `SOURCE_TYPES`, `RECAST`) | Add `nTankId` + 3–4 skill targeting enums (`1..4`) in `tank_registry.js` (or auto-hydrate from sidecar metadata). | Missing `SOURCE_TYPES` entry breaks client skill aiming reticle; missing `NATIVE_TANK_IDS` disables native client prediction/HUD handling. |
| **2D Battle & UI Assets** | `client/src/resources/battle_catalog_loader.js`, `client/src/resources/ui_asset_registry.js`, `assets/custom_tanks/<slug>/*`, `tools/precompress_catalogs.py` | Load optional post-chain `custom_tanks_battle_catalog.json` (after `m81338`) and `custom_tanks_ui_catalog.json` (after `m81337`); generate PNG/MP3 `sha256` automatically from Tripo→Blender packer. | Editing `m6_asset_catalog.json` or `m81319_tanks_catalog.json` directly **breaks `expectedCatalogSha256` boot checks**; wrong cannon orientation (`!= 0°` UP) or baked cannon shadow causes `360°` visual spin artifacts. |
| **Shop, Garage & Skins** | `server/bangbang/gameplay/data/normal_shop_catalog.json`, `TankSkinTemplate_table.xml`, `server/bangbang/services/tank_skins.py`, `server/bangbang/gameplay/modifiers/skin_effects.py` | Keep dev/test tanks out of `normal_shop_catalog.json` until launch; register skins via `TankSkinTemplate` + visual-only `skin_effects.py` remaps. | Mismatched shop icon `sha256`; leaking PvE skin stat bonuses into `pvp_competitive` matches. |
| **Headless, RL & Balance (`tools/balance/`)** | `tools/balance/extract_roster.py` (`tools/balance/data/roster.json`) — `headless.py` and `rl_adapter/spaces.py` require **zero** changes | Re-run `extract_roster.py` and single-tank `B/S/P` evaluation against frozen Wave 2/3 reference population. | Including uncalibrated/WIP fixture tanks in official 91-tank calibration runs if not gated behind `BB_ENABLE_DEV_FIXTURE_TANK`. |

---

## 6. Phase 10.4 Temporary Dev-Only Registration Fixture Specification

Phase 10.4 will prove end-to-end tank extensibility **without mutating `data/bangbang.sqlite3`, without altering any of the 91 production tanks, and without touching any SHA-256-pinned baseline catalog**.

### 6.1 Activation Gate & Production Isolation
- **Environment Gate**: Active **ONLY** when `os.environ.get("BB_ENABLE_DEV_FIXTURE_TANK") == "1"` (server/tests) and URL query `?devFixtureTank=1` or `window.__BB_DEV_FIXTURE_TANK__ === true` (client).
- **Default Off**: When unset (`default`), `SUPPORTED_TANKS` remains exact length **`91`**, `extract_roster.py` exports exact **`91`** tanks, and shop/garage/bot pools never expose `10000999`.

### 6.2 Verified Collision-Free Identifier Block (`10000999` / `950xxx`)
Verified against all 8 template tables in `data/bangbang.sqlite3` (**zero existing rows in `950000..950999` or `10000999`**; note `990xxx` *does* collide in `BuffTemplate_table.xml` and must NOT be used):

| Entity | Reserved Dev ID | Specification |
| :--- | :---: | :--- |
| **`nTankId`** | `10000999` | Module `server/bangbang/gameplay/tanks/_dev_fixture_tank.py` (`DevFixtureTankActions`), Primary Role `Marksman` (`nFireRange = 552`, `iFireInterv = 500`, Lv6 `iHp = 3300`, `iEgAtk = 360`, `iAttack = 150`, `iArmor = 140`, `iEgArmor = 145`, `iCentesis = 18`, `iEgCtsis = 32`, `iSpeed = 170`, `iMp = 100`). |
| **Appearance `nShowId`** | `950001` | Body `950011` (`eight-groups`), Cannon `950012` (`rotate`), Bullet Exhibit `950001`. Sidecar aliases verified donor PNGs (e.g. Gundam `10000019` sheets) or minimal generated `200×1600` / `200×200` test PNGs under `assets/html5/dev_fixture/`. |
| **Slot `0` (Basic)** | `950100` | `1.0x iEgAtk` **`energy`** projectile (`552 px`, `basic=True`, `+10 MP` on hit). |
| **Slot `1` (`E` Skill)** | `950201` | `SOURCE_TYPES = 2` (line skillshot, `20 MP`): `1.3x iEgAtk` energy bolt + `25%` slow buff `950211` (`2000 ms`). Safe when stolen by Kakashi `R` (`330301`). |
| **Slot `2` (`R` Dash + Shield)** | `950301` | `SOURCE_TYPES = 2` (`250 px` dash via `_melee_common.prepare_displacement` + `15% max_hp` `Shield` `950311` for `3000 ms`). |
| **Slot `3` (`Space` AoE Pulse)** | `950401` | `SOURCE_TYPES = 3` (`300 px` ground-targeted AoE dealing `1.8x iEgAtk` energy + self-heal `0.6x iEgAtk` via `restore_hp()`). |

### 6.3 In-Memory Template Overlay (Zero SQLite Mutation)
- Following the `merge_rows` in-memory overlay pattern in `server/bangbang/gameplay/modes/pve/world_boss/data.py`, `TemplateRepository` (invoked only when `BB_ENABLE_DEV_FIXTURE_TANK == "1"`) appends synthetic read-only dict rows for `10000999` / `950xxx` to the cached in-memory lists returned for `TankBaseTemplate_table.xml`, `TankUpTemplate_table.xml` (`nLv = 1..6`), `SkillTemplate_table.xml`, `BuffTemplate_table.xml`, and `BulletExhibit_table.xml`.
- **Database Integrity Check**: Assert `sha256(data/bangbang.sqlite3)` before and after the Phase 10.4 test suite is **bit-for-bit identical**.

### 6.4 Phase 10.4 Acceptance Verification Matrix
1. **Default Isolation Test**: With `BB_ENABLE_DEV_FIXTURE_TANK` unset, `len(SUPPORTED_TANKS) == 91` and `10000999 not in tank_action_classes()`.
2. **Headless Combat & Global Caps Test (`BB_ENABLE_DEV_FIXTURE_TANK=1`)**: Spawn `10000999` in `SimulationWorld` (`pvp_competitive` Lv6) vs a standard bot; verify slot `0` deals `energy` damage, `E`/`R`/`Space` execute without exceptions, `restore_hp` & `add_shield` honor Phase 4 caps, and `elite_policy` pilots `10000999` cleanly for `300` ticks.
3. **Kakashi `BorrowedE` Interop Test**: Spawn `10000055` (Kakashi) vs `10000999`, cast `330301` (`R`) onto `10000999`, cast stolen `950201` (`E`), advance `20,000 ms`, and verify Kakashi's slot `1` & slot `0` restore cleanly with zero leaked buffs.
4. **Checkpoint Save/Restore & Reconnect Test**: Serialize arena via `battle_persistence.dump_arena()`, restore into a fresh `Arena` via `restore_arena()`, verify `resume_packets()` emits `S1572` MP sync for `10000999`, and step another `60` ticks deterministically.
5. **Client Sidecar Load Test**: Node/Vite test verifying `custom_tanks_battle_catalog.json` / dev fixture sidecar registers `tankAppearances[950001]` without triggering any `expectedCatalogSha256` mismatch on `m6` or `m81314..m81338`.
