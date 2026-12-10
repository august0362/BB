# Báo cáo mini-rework Ngộ Không (tank 10000036) — Agent 1 (gameplay & QA)

Ngày: 2026-12-10. Bản làm việc cục bộ `Bang Bang VIE` (không phải git). Không deploy, không SSH, không dùng công cụ admin/remote. DB mẫu `data/bangbang.sqlite3` chỉ được mở ở chế độ đọc (`?mode=ro`), không ghi.

## 1. Tóm tắt

- Toàn bộ gameplay của spec (Phase 1–5) đã được cài đặt **phía server** trong `server/bangbang/gameplay/tanks/wukong.py`. Các con số chưa chốt nằm ở dạng hằng số có tên ở đầu file.
- Có 45 test tự động mới trong `tools/test_wukong_rework.py`. Bộ test mới cùng các bộ combat cũ đều pass: 115/115 (kết quả chạy thật ở mục 9).
- **Blocker UI (quan trọng):** client đi kèm (`client/dist`, đã build sẵn) chỉ biết các skill/buff có trong catalog `assets/html5/m6_asset_catalog.json`, và catalog này được kiểm tra bằng chuỗi SHA. Nếu server gửi buff `310151` hoặc đặt skill `310251` vào ô E khi client chưa biết hai ID này, client của người chơi sẽ **từ chối mọi lệnh cast** ("Xe đang bị khống chế hoặc chưa đủ dữ liệu điều khiển" / "metadata"). Vì vậy hai ID này đang bị chặn bằng cờ `CLIENT_TEMPLATES_READY = False` (mặc định an toàn). Chi tiết ở mục 7.

## 2. Kết quả audit

### 2.1 Mapping slot ↔ phím ↔ skill (lấy từ code, không suy ra từ tên)

| Slot (server) | Phím client (`battle_view`) | Skill ID | Chức năng |
|---|---|---|---|
| 0 | Bắn/chuột | 310100 / 310121 (khi có buff 310111) | Đánh thường / đánh thường cường hóa (quét 180°, bán kính 192) |
| 1 | E | 310201 → **310251 khi cửa sổ phân thân mở** | Lướt / Ẩn Thân Chi Thuật |
| 2 | Space | 310301 | Chiêu cuối (dịch chuyển, biến mất 700 ms) |
| 10 | R | 310401 | Xoay gậy (bán kính 216) |

Manifest đặt nhãn `e/r/space/passive` theo tên icon gốc. Nhãn đó không trùng với slot thật: icon `skill_wukong03` (gắn nhãn passive) thực ra là Xoay gậy ở slot 10/R, còn `skill_wukong04` (gắn nhãn r) là chiêu cuối ở slot 2/Space. Code dùng mapping ở bảng trên.

Skin có bộ ID trình diễn riêng (611xxx skill, 407xxx/611xxx buff). Server luôn gửi ID gốc 310xxx, sau đó client tự đổi sang ID của skin qua `nativePresentationReverse` trong catalog. Server không cần làm gì thêm cho skin.

### 2.2 Quy ước tàng hình / phân thân đang có và cách tái sử dụng

- **Tàng hình:** là buff có `nEffectType 26`. Các ví dụ hiện có: 305202 Dark Knight, 451403 Joker, 368403 Sasuke, 30105 vật phẩm bản đồ. Client ẩn tank với phe địch. AI (`legacy_policy`), trụ bản đồ và nhiều mode khác bỏ qua mục tiêu có hiệu ứng 26. Các kit cũ thường đặt thêm `is_untargetable`, tức là miễn nhiễm thực tế. Spec yêu cầu **không** miễn nhiễm, nên Ngộ Không chỉ nhận buff 26 và **không** chỉnh `is_untargetable`: projectile và sát thương diện vẫn trúng. Engine đã có quy ước phá tàng hình khi cast (30105, 510501 trong `TankActions.handle`). Ngộ Không làm theo: đánh thường, Xoay gậy hoặc chiêu cuối đều phá tàng hình. Lướt không phá tàng hình vì không gây sát thương.
- **Template tàng hình dùng lại:** `451403`. Đây là template "隐身" chung, icon rỗng, và đã có trong catalog client. Nó chỉ được tham chiếu trong `joker.py` (logic gắn với đối tượng Joker) và `bot_ai09` (lọc theo tank_id Joker), nên không ảnh hưởng chéo.
- **Phân thân:** theo khuôn của `JokerClone`/`KurumiClone`/`StrangeShadow`, tức là một actor summon có `npc_template` và `owner`. Client có binding NPC `owner-derived-TankShadow` cho template `451401`, nên phân thân được **vẽ bằng chính skin hiện tại của chủ** (đã có sẵn cho mọi skin, không cần asset mới). Server dùng khóa nội bộ `npc_template = 310261` để map sang lớp `WukongClone` (khôi phục checkpoint qua `registry._LEGACY_SUMMONS`). Gói snapshot S1556 gửi `451401` cho client.

### 2.3 Cơ chế giáp

Engine có hai đường xử lý: `reduction_pct` (danh sách buff ID hard-code trong `damage()`) và `penetration_pct`. `penetration_pct` gồm `attack_penetration_pct` cộng tham số `penetration_bonus` của `TankActions.damage`. Tiền lệ dùng `penetration_bonus` là Luffy rework và Zhao Yun. Cả hai đường đều đi qua `combat_math.effective_armor` / `damage_amount`, nên các chặn toàn cục vẫn áp dụng (trần giảm sát thương 80%, xuyên giáp không tạo giáp âm).

Phá giáp của Ngộ Không được cài bằng **`penetration_bonus`**. Cộng dồn được theo dõi theo từng mục tiêu `(id, generation)` và áp lên **mọi đòn của chính Ngộ Không** vào mục tiêu đó. Không có công thức sát thương riêng.

Lý do không dùng debuff giảm giáp dạng buff (hiệu ứng 201, thuộc tính 2/6): template mới thì client không biết (gây blocker như trên). Template sẵn có thì sai thông số: 22 và 3182 là −10%/stack, 40202 không cộng dồn, 416415 nằm trong danh sách bị `attr_bonus` bỏ qua.

### 2.4 Quy ước tài nguyên khi chết

Rage của Optimus (`on_spawn` → 0), stack của Saitama (`on_spawn` → 0), `power_stacks` của Natsu (`on_death` → 0) và bộ đếm của Sniper đều **reset khi chết/hồi sinh**. Ngoài ra `commit_hp` xóa mọi buff không thuộc `PERSISTENT_PRESENTATION_BUFFS`. Mặc định cho Linh Hầu theo quy ước này: **mất toàn bộ điểm khi chết**. Đây là cờ `LINH_HAU_KEEP_ON_DEATH = False` và cần owner quyết định (mục 6).

### 2.5 Kiểm tra ID (DB chỉ đọc + code + catalog client)

- `310251`, `310151`, `310261` **không xuất hiện** ở bất kỳ đâu trong các nguồn sau: bảng client `SkillTemplate`, `BuffTemplate`, `NpcTemplate`, `AINpcTemplate`, `EffectTemplate`, `SceneItem_Templet`, `PropsTemplate`, `BulletExhibit`; code `server/`, `tools/`; manifest `assets/tanks`; catalog client `m6_asset_catalog.json`. **Không có xung đột**, nên ID trong `INTEGRATION_CONTRACT.md` giữ nguyên. Agent 2 cũng đã xác nhận.
- `310261` là ID **chỉ dùng phía server** (khóa summon của phân thân). Nó không bao giờ được gửi xuống client và không cần asset.

## 3. Thiết kế đã cài đặt

### 3.1 Linh Hầu (Phase 1)

- Giá trị thật được giữ trong `self.linh_hau` (số nguyên, **không giới hạn**) và do server quyết định.
- **+1** khi đánh thường cường hóa trúng ≥1 tank địch thật. **+1** khi Xoay gậy trúng ≥1 tank địch thật. Mỗi lần đánh/cast chỉ cộng tối đa 1 điểm, bất kể trúng bao nhiêu tank.
- **+1** khi chiêu cuối được chấp nhận. Điểm được cộng ngay lúc cast hợp lệ, không cần trúng. Cast bị từ chối (đang hồi, `start == dest`, bị phong ấn/khóa…) không cộng.
- Đánh thường thường, Lướt và phân thân không cộng điểm.
- "Tank địch thật" (`enemy_tank`) loại trừ `npc_template` (phân thân/summon/lính), `map_object`, `totem`, `bomb_cart`. Đồng đội không bao giờ nằm trong `enemies()`.
- "Trúng" nghĩa là mục tiêu nằm trong vùng đánh và đòn đánh được đưa vào pipeline sát thương. Đòn bị khiên hấp thụ hoàn toàn vẫn tính là trúng.
- Hiển thị (khi `CLIENT_TEMPLATES_READY=True`): buff `310151` vĩnh viễn, stack = `min(điểm, 255)`. Khi về 0 điểm thì gỡ buff. Template server nằm trong overlay `server/bangbang/gameplay/data/wukong_rework.json` với `iStackCount 255`.
- **Kẹp 255 (theo ghi chú của coordinator):** client đọc stackCount dạng u8 trong cả danh sách buff (S1558) lẫn bản tin buffTime (S1581). Server giữ số thật không giới hạn và chỉ gửi `min(stacks, 255)`. `battle_persistence.resume_packets` gửi lại khi reconnect lấy từ `buff_stacks`, vốn đã được kẹp, nên reconnect cũng đúng. Có test `test_stack_count_sent_to_client_is_clamped_to_255` cho cả gói thường và gói reconnect.
- Đồng bộ: reconnect gửi lại buff, ô E và phân thân qua `resume_packets` (có test). Checkpoint lưu/khôi phục `linh_hau` và cửa sổ (có test). Khi hồi sinh, `on_spawn` hiển thị lại điểm.

### 3.2 Đánh thường cường hóa (Phase 2)

- Giữ nguyên 200% ATK, quét 180°, bán kính 192, hút máu 25%, mỗi lần cường hóa một đòn.
- **Đầu gậy:** mục tiêu có khoảng cách tới Ngộ Không (tại thời điểm phân giải đòn) ≥ `TIP_RATIO × 192` và vẫn nằm trong góc quét thì nhận `×(1 + TIP_BONUS)`.
- **Phá giáp:** mỗi đòn cường hóa trúng thêm 1 cộng dồn (tối đa 3, mỗi cộng dồn 5% xuyên giáp, kéo dài 5 s, cộng dồn mới làm mới thời gian). Đòn tạo cộng dồn **không** tự hưởng cộng dồn đó. Cộng dồn chỉ có hiệu lực từ đòn sau.

### 3.3 Xoay gậy (Phase 3)

Giữ nguyên 177% ATK, bán kính 216, hồi 8 s, cường hóa đòn kế. Thêm +1 Linh Hầu khi trúng tank địch. Vùng rìa dùng chung quy ước (`SPIN_TIP_RATIO`/`SPIN_TIP_BONUS`, mặc định bằng giá trị của đánh thường). Không thêm cơ chế giảm hồi Lướt.

### 3.4 Lướt và Ẩn Thân Chi Thuật (Phase 4)

Lướt được giữ nguyên (khoảng cách, tốc độ, hồi 6 s, khiên phản ứng 25%, giảm 25% hồi khi khiên kích hoạt, cường hóa đòn kế).

Có ba bộ đếm độc lập:

1. Hồi chiêu thật của Lướt: `self.cooldowns[1]`. Không bao giờ bị phân thân đọc lại, reset hay sửa.
2. Cửa sổ phân thân: `self.window = {end, ready_at, generation}`, dài 3.500 ms, có event `wukong_window_end` kiểm tra danh tính.
3. Tàng hình (buff 451403, 1.500 ms) và tuổi thọ phân thân (3.500 ms, event riêng trên actor phân thân).

Các quy tắc của máy trạng thái:

- **Mở cửa sổ chỉ bằng sự kiện, không bao giờ bằng timer.** Có ba sự kiện: (a) cast Lướt khi đủ ≥5 điểm; (b) nhận điểm trong lúc Lướt đang hồi và không có cửa sổ nào đang mở; (c) vừa dùng phân thân xong, còn ≥5 điểm và Lướt vẫn đang hồi. Hết cửa sổ mà không dùng thì không mất điểm và không tự mở lại.
- Nhận thêm điểm khi cửa sổ đang mở **không** gia hạn cửa sổ.
- Trong suốt cửa sổ, phím E là phân thân, kể cả khi hồi Lướt đã xong. Cửa sổ đóng thì E quay về Lướt với cooldown thật còn lại (hoặc sẵn sàng).
- **Chống trùng/spam:** cửa sổ mới chỉ nhận lệnh sau `CLONE_INPUT_GUARD_MS` (300 ms). Gói Lướt bị gửi trùng trong cùng ms vì vậy không thể bắn ra phân thân. Spam 5 gói trong 1 ms chỉ cast được 1 lần.
- **Khi dùng phân thân:** trừ đúng 5 điểm; nhận buff tàng hình; để lại `WukongClone` tại vị trí kích hoạt (mang HP và giáp hiện tại của Ngộ Không để đánh lừa, không tấn công, không gây sát thương, có thể bị đánh). Không cộng điểm, không cường hóa, không kích hoạt lại khiên, không đụng tới cooldown Lướt. Nếu Lướt đang giữa đường bay thì vẫn bay tiếp.
- **Dọn dẹp:**
  - Phân thân tự biến mất khi hết hạn hoặc HP = 0.
  - Khi Ngộ Không chết, cửa sổ đóng, mọi phân thân bị xóa, buff tàng hình bị gỡ và điểm reset (theo cờ). Event cũ bị vô hiệu nhờ kiểm tra danh tính/generation.
  - Khi trận kết thúc, `pk_rules.finish` xóa toàn bộ `arena.pending` (đóng băng mô phỏng như mọi summon khác), input bị chặn và không timer nào còn chạy.
  - Khi chuyển scene, arena bị hủy cùng toàn bộ actor; cách này giống Joker/Kurumi.
- Bot AI (legacy) không dùng phân thân. Bot chỉ bấm slot 1 khi `cooldowns[1]` đã hết, nên hành vi AI không đổi. Chỉ có người chơi dùng được phân thân.

### 3.5 Chiêu cuối kết liễu (Phase 5)

Giữ nguyên toàn bộ kit gốc. Cast hợp lệ được +1 điểm. Sát thương từng mục tiêu, tính tại thời điểm tiếp đất:
`4.87 × ATK × (1 + EXECUTE_BONUS_MAX × clamp(1 − hp/max_hp, 0, 1))`. Đây vẫn là sát thương vật lý qua `TankActions.damage`: không phải sát thương chuẩn, không giết ngay, vẫn tính giáp, khiên, miễn nhiễm và các trần.

## 4. Danh sách file thay đổi / thêm mới

Bản gốc của mọi file bị sửa nằm trong `docs/wukong_rework/backup/<cùng đường dẫn>`.

| File | Loại | Nội dung |
|---|---|---|
| `server/bangbang/gameplay/tanks/wukong.py` | sửa | Toàn bộ gameplay rework, hằng số cấu hình, lớp `WukongClone` |
| `server/bangbang/gameplay/tanks/registry.py` | sửa (1 dòng) | `310261 → WukongClone` trong `_LEGACY_SUMMONS` (để khôi phục checkpoint) |
| `server/bangbang/persistence/template_repo.py` | sửa (2 dòng) | Thêm `wukong_rework.json` vào `_OVERLAY_FILES`; `lru_cache` 4→8 (đủ chỗ cho 5 file overlay) |
| `server/bangbang/gameplay/data/wukong_rework.json` | mới | Overlay chỉ đọc trong bộ nhớ: skill 310251, buff 310151 (`iStackCount 255`). DB không bị ghi |
| `assets/tanks/wukong/manifest.json` | sửa (chỉ thêm) | `skills.clone_skill_310251`, asset `skills.skill_310251.icon`, `buffs.buff_310151_linh_hau_icon` (placeholder) |
| `tools/test_wukong_rework.py` | mới | 45 test |
| `docs/wukong_rework/WUKONG_REWORK_REPORT.md` | mới | Báo cáo này |
| `docs/wukong_rework/backup/**` | mới | Bản gốc để rollback |

Không sửa tank nào khác. Không sửa `client/dist`. Không sửa ảnh. Không ghi DB.

**Placeholder icon:** cả hai semantic key mới trỏ tới `assets/shared/icons/offline_empty_skill.png` (sha256 `43739c56…`, 1×1). Đây là icon placeholder chính thức mà game đang dùng cho các skill/buff chưa có icon, ví dụ 310100 và 310101. Hai entry có `"placeholder": true`, `overrideEnabled: false` và không có `sourceUrl`, nên **không thay đổi** payload override hiện tại. Đã kiểm tra: `build_organized_overrides_payload` ở cả chế độ `overrides` và `all` không có lỗi cho wukong.

## 5. Thông số cân bằng cần owner xác nhận (giá trị test hiện tại)

| Hằng số (`wukong.py`) | Giá trị | Ghi chú |
|---|---|---|
| `TIP_RATIO` | 0.70 | Vùng rìa tính từ 70% bán kính quét (≥134,4/192) |
| `TIP_BONUS` | +30% | Sát thương vùng rìa của đánh thường cường hóa |
| `SPIN_TIP_RATIO` / `SPIN_TIP_BONUS` | 0.70 / +30% | Xoay gậy dùng chung quy ước (≥151,2/216) |
| `ARMOR_BREAK_PER_STACK` | 5% | Xuyên giáp mỗi cộng dồn, chỉ áp cho đòn của Ngộ Không |
| `ARMOR_BREAK_MAX_STACKS` | 3 | |
| `ARMOR_BREAK_MS` | 5000 | Làm mới khi có cộng dồn mới |
| `EXECUTE_BONUS_MAX` | +50% | Spec ghi 0,50 |
| `CLONE_COST` | 5 | Spec |
| `CLONE_WINDOW_MS` | 3500 | Spec |
| `CLONE_STEALTH_MS` | 1500 | Chưa chốt |
| `CLONE_LIFETIME_MS` | 3500 | Chưa chốt |
| `CLONE_INPUT_GUARD_MS` | 300 | Mới, để chống gói trùng/spam (độ trễ trước khi cửa sổ mới nhận lệnh) |
| HP phân thân | HP hiện tại / HP tối đa của Ngộ Không | Để đánh lừa; giáp/ATK là snapshot. Phân thân không tấn công |

## 6. Quyết định cần owner

1. **Linh Hầu khi chết** (`LINH_HAU_KEEP_ON_DEATH`): mặc định `False` (mất hết), theo quy ước của Optimus/Saitama/Natsu. Phương án khác là `True` (giữ điểm khi hồi sinh, buff hiển thị lại). Cả hai đều đã có test.
2. **Phá giáp chỉ có hiệu lực với Ngộ Không** (xuyên giáp) hay là debuff cho cả đội (giảm giáp mục tiêu)? Hiện là xuyên giáp riêng của Ngộ Không: an toàn cân bằng và không cần template mới. Nếu muốn debuff cho cả đội và có hiển thị trên mục tiêu, cần một template buff mới (hiệu ứng 201, thuộc tính 6, −5%/stack, 3 stack, 5 s) **và** cập nhật catalog client.
3. **Phá giáp chỉ giáp vật lý hay mọi loại giáp:** xuyên giáp áp theo loại sát thương của đòn. Ngộ Không gây sát thương vật lý nên thực tế là giáp vật lý.
4. **Lướt có phá tàng hình không:** hiện là không (spec chỉ yêu cầu phá khi tấn công/dùng kỹ năng gây sát thương). Nhận sát thương cũng không phá tàng hình.
5. **"Trúng" khi khiên hấp thụ hết:** hiện vẫn tính là trúng (+1 điểm). Có thể đổi sang yêu cầu mất HP như Optimus.
6. **Phân thân có thể bị đánh và mang HP hiện tại của Ngộ Không:** hãy xác nhận đây là hành vi mong muốn (mồi nhử), hay phân thân nên không thể bị chọn làm mục tiêu.

## 7. Giới hạn đã biết / blocker

1. **Client chưa biết `310151` và `310251` (blocker chính).** `client/dist` chỉ có bản build. Catalog `assets/html5/m6_asset_catalog.json` (45 MB) được `ui_asset_registry` xác thực bằng SHA. Cơ chế gộp catalog phụ của client chỉ nhận tank custom (hàm `h0` ném lỗi nếu ID trùng tank gốc) hoặc mã viết riêng cho Songoku/Luffy (`songokuCombat`/`luffyCombat`). Client chặn cast khi tank mang buff lạ (`unknownTemplates`) và chặn cast khi skill trong ô không có metadata. Vì vậy:
   - `CLIENT_TEMPLATES_READY = False` (hiện tại). Gameplay đầy đủ chạy trên server. Không có buff hiển thị số Linh Hầu. Ô E giữ icon Lướt, nhưng khi cửa sổ phân thân mở thì ô E chuyển sang **sẵn sàng** (cooldown 0) để người chơi bấm được; bấm trong cửa sổ sẽ ra phân thân. Tàng hình và phân thân hiển thị bình thường vì dùng template/binding client đã có (451403, 451401).
   - Để bật UI đầy đủ: (a) thêm hàng skill 310251 / buff 310151 (lấy theo `wukong_rework.json`, kèm icon của Agent 2) vào catalog client, hoặc build client kèm hook merge giống `luffyCombat`; (b) đổi `CLIENT_TEMPLATES_READY = True`. Phía server đã được test ở cả hai chế độ.
   - Tôi **không** sửa `client/dist`: phải sửa bundle đã minify kèm chuỗi SHA, rủi ro cao và ngoài phạm vi "chỉ khi thật cần".
2. **Đồng hồ cửa sổ 3,5 s** không có thanh đếm riêng trên UI. Client chỉ thấy ô E "sẵn sàng" (có thêm 300 ms chống trùng ở đầu cửa sổ). Đây là giới hạn của gói props.
3. **Icon theo skin:** client đổi ID theo skin qua `nativePresentationReverse`. Muốn có icon phân thân/Linh Hầu riêng cho từng skin thì cần thêm mapping trong catalog client. Phần đề xuất key theo skin thuộc Agent 2.
4. **Phân thân không có hiệu ứng cast riêng** (không có skill event, vì 310251 chưa có trong client). Hình ảnh hiện có là tank biến mất + phân thân xuất hiện.
5. **Phá giáp không có biểu tượng trên mục tiêu** (xem quyết định 6.2).
6. **Bot AI không dùng phân thân** (hành vi AI cũ giữ nguyên).
7. Kakashi mượn E của Ngộ Không: chỉ mượn được Lướt (gồm khiên phản ứng). Điểm Linh Hầu và phân thân **không** được mượn, vì view mượn có bộ đếm điểm riêng bằng 0. Hành vi này được chủ động chọn và có test.

## 8. Truy vết test theo Phase 7

| Yêu cầu spec | Test |
|---|---|
| Cường hóa trượt không cộng | `test_empowered_sweep_that_misses_gives_nothing`, `test_normal_basic_and_dash_give_nothing` |
| Trúng 1 tank +1 / nhiều tank vẫn +1 | `test_sweep_hitting_one_tank_gives_one`, `test_sweep_hitting_many_tanks_still_gives_one` |
| Xoay gậy trúng nhiều vẫn +1 | `test_spin_hitting_many_tanks_still_gives_one`, `test_spin_without_enemy_tank_gives_nothing` |
| Ult không trúng vẫn +1 / ult bị từ chối không cộng | `test_ultimate_that_hits_nothing_still_gives_one`, `test_rejected_ultimate_gives_nothing` |
| Tích lũy vượt 5, 10, 100 | `test_points_accumulate_past_5_10_100_without_cap` |
| Không cộng khi đánh phân thân/summon | `test_hitting_a_clone_or_summon_gives_nothing` |
| Kẹp stack 255 (S1558 + reconnect) | `test_stack_count_sent_to_client_is_clamped_to_255` |
| Lướt với 4 điểm chưa mở / 5 điểm mở | `test_dash_with_four_points_opens_nothing`, `test_dash_with_five_points_opens_the_window` |
| Đạt điểm thứ 5 trong cooldown thì mở | `test_fifth_point_during_cooldown_opens_the_window`, `test_point_gained_after_dash_cooldown_does_not_open` |
| Hết 3,5 s không mất điểm, không tự mở lại | `test_window_expires_without_cost_and_does_not_reopen_itself`, `test_point_after_expiry_reopens_once` |
| Lướt hồi xong trong cửa sổ không ghi đè | `test_window_outlives_a_finished_dash_cooldown` |
| Dùng mất đúng 5 / cooldown Lướt không reset / không khiên | `test_clone_costs_exactly_five_and_keeps_dash_cooldown`, `test_clone_cast_does_not_empower` |
| 12 điểm dùng 2 lần còn 2 / không đủ điểm không cast | `test_twelve_points_two_clones_leaves_two`, `test_not_enough_points_no_clone` |
| Không refresh cửa sổ liên tục | `test_extra_points_do_not_refresh_an_open_window` |
| Spam / gói trùng | `test_duplicate_and_spam_packets_cast_once` |
| Ba timer độc lập; tàng hình không miễn nhiễm; tấn công phá tàng hình | `test_stealth_and_clone_timers_are_independent`, `test_stealth_is_not_damage_immunity_and_attacks_reveal`, `test_clone_deals_no_damage_and_can_be_hit` |
| Reconnect | `test_reconnect_resends_window_clone_and_stealth`, `test_checkpoint_round_trip_keeps_window_state` |
| Chết / kết thúc trận | `test_death_cleans_up`, `test_keep_on_death_option`, `test_match_end_freezes_clone_and_rejects_input` |
| Cổng client (không gửi ID lạ) / bật UI | `test_gate_off_never_sends_unknown_templates`, `test_gate_on_shows_stacks_and_swaps_the_e_icon` |
| Ranh giới vùng trong/ngoài, ngoài bán kính | `test_tip_boundary`, `test_spin_tip_bonus` |
| Ngoài góc quét | `test_target_outside_the_sweep_angle_is_missed` |
| Phá giáp cộng dồn & hết hạn; đi qua engine | `test_armor_break_stacks_to_three_and_expires`, `test_armor_break_goes_through_engine_penetration` |
| Ult 100/50/10/1% máu; nhiều mục tiêu khác % máu | `test_ultimate_execute_scales_with_missing_hp`, `test_ultimate_execute_per_target` |
| Không bypass pipeline / trần / khiên / miễn nhiễm | `test_damage_stays_in_pipeline_and_caps` |
| Kỹ năng cũ vẫn hoạt động | `test_existing_kit_still_works` |
| Mượn kỹ năng Kakashi | `KakashiBorrowsWukongTest.test_borrowed_e_is_the_plain_dash` |
| AI/headless | `HeadlessRegressionTest.test_bot_match_with_wukong_runs` (2v2: 3 Ngộ Không bot + 1 tank khác, bot_attacks bật) |
| Không ảnh hưởng tank khác | Các bộ test cũ (`test_optimus_rage`, `test_battle_motion`, `test_match_rules`, `test_zhaoyun_space`, custom tanks) đều pass |

Những mục **không tự động hóa được**: hiển thị thực tế trên client (icon, số stack, hiệu ứng tàng hình, phân thân dùng đúng skin, animation skin cũ). Lý do: không có client source và không có trình chạy client headless. Server chỉ được kiểm chứng ở mức gói tin (S1556 với template 451401, S1558, props S1572/S1579). Cần kiểm tra thủ công trong game sau khi bật `CLIENT_TEMPLATES_READY`.

## 9. Lệnh test và kết quả thực tế (chạy từ thư mục gốc dự án, Python 3.13)

```
python -m unittest tools.test_wukong_rework -v
→ Ran 45 tests in ~2.1s — OK (0 skipped)

python -m unittest tools.test_optimus_rage tools.test_battle_motion tools.test_match_rules tools.test_zhaoyun_space tools.test_wukong_rework
→ Ran 115 tests in 3.515s — OK
   (baseline trước khi sửa: 4 bộ cũ = 70 tests OK; sau khi sửa vẫn 70 OK + 45 mới)

python -m pytest -q server/bangbang/gameplay/tanks/custom
→ 5 passed in 1.65s

python -m unittest tools.test_account_auth tools.test_account_database tools.test_rank_matchmaking tools.test_security
→ Ran 25 tests — FAILED (errors=4, skipped=1). Lỗi do môi trường thiếu thư viện (`argon2`, `psycopg`)
   và khóa file tạm trên Windows; các bộ này không liên quan tới combat hay tới các file đã sửa.
```

`tools/test_remote_admin.py` không được chạy, vì quy định cấm dùng công cụ remote/admin.

Ngoài ra đã chạy một mô phỏng headless dài 120 s (6000 bước, 2v2, ba bot Ngộ Không). Kết quả: không có lỗi, có hạ gục/hồi sinh, bot tích lũy điểm (5 và 9), không phát sinh phân thân (AI không dùng phân thân).

## Cập nhật 2026-12-10: chỉnh Ẩn Thân Chi Thuật + tích hợp icon

- Tàng hình: `CLONE_STEALTH_MS` 1500 → 2000 ms.
- Khi kích hoạt: phân thân ở lại vị trí cũ, Ngộ Không blink `CLONE_BLINK = 96` theo hướng chuột qua `blink_destination` có sẵn (bị tường chặn thì dừng trước tường, không xuyên). Không spawn object/vệt, không bật `damage_immune`/`untargetable`. Nếu đang dash, cắt dash như các action khác.
- Icon: bộ màu skin 213 (dùng chung cho mọi skin vì runtime chọn icon theo ID) đặt ở `assets/tanks/wukong/skills/clone_skill_310251/icon.jpg` (50×50) và `assets/tanks/wukong/buffs/buff_310151_linh_hau_icon.jpg` (32×32); bỏ cờ placeholder trong manifest. 5 bộ màu skin khác lưu trong `skin_variants/` (chưa định tuyến được). `build_organized_overrides_payload` overrides/all: 0 lỗi.
- Test: `tools.test_wukong_rework` 47/47 (thêm 2 test blink/tàng hình), combat suites 35/35, `tanks/custom` 5/5.

- Mô tả 310251 cập nhật theo cơ chế mới (lướt 96 về hướng con trỏ, không xuyên tường, tàng hình 2 giây); overlay trỏ icon `skill_wukong_clone.jpg` / `buff_wukong_linh_hau.jpg`. Mô phỏng 1 lần cast: buff tàng hình 451403 và phân thân được gửi xuống client; 310251/310151 vẫn bị chặn vì client catalog chưa có.

### Cập nhật 2026-12-10 (2)
- Chiêu cuối: khi đáp xuống không còn cường hóa đòn đánh kế tiếp (R và E vẫn cường hóa như cũ).
- R (xoay gậy, slot 10): +1 Linh Hầu ngay khi chiêu được chấp nhận, trúng hay trượt đều tính. Đòn quét cường hóa vẫn chỉ +1 khi trúng tank địch thật.
- Test: `test_wukong_rework` 48/48 (thêm test R trượt vẫn +1, R bị từ chối không +1; test chiêu cuối đổi sang "không cường hóa").

### Cập nhật 2026-12-10 (3): đưa 310251/310151 vào client đã build
- Thêm skill 310251 (m6 + icon ô E trong m7) và buff 310151 (m6, hiện số cộng dồn) vào catalog; icon chép vào `assets/rez/zh_CN/icon/{skills,buff}/`.
- Hash catalog được ghim theo chuỗi (byte SHA-256 và SHA-256 JSON chuẩn hóa `q()`), tận tới hằng số trong `ui_asset_registry-*.js`. Đã tính lại toàn chuỗi (9 vòng, 22 catalog + 24 bản `ui_asset_registry`), kiểm tra: 61 chỗ ghim khớp, 0 hash cũ còn sót. Sidecar `.br/.gz` cũ của file đã sửa bị xóa (server tự gzip).
- `CLIENT_TEMPLATES_READY=True`. Sao lưu + cách khôi phục: `docs/wukong_rework/backup/client_catalog_20261210/RESTORE.txt` (khôi phục thì đặt lại cờ False).
- Test: `test_wukong_rework` 49/49 (thêm test đối chiếu catalog khi bật cờ).
