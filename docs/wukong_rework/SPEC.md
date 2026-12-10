# WUKONG MINI-REWORK — GAMEPLAY & ASSET HANDOFF (owner spec, verbatim)

> Coordinator notes (override the spec where they conflict):
> - The working copy is the local `Bang Bang VIE` folder (not the `august0362/BB` repo, which is obsolete). It is not a git repo: there is no branch; nothing is merged or pushed anywhere.
> - The server-PC copy of Bang Bang VIE must stay unchanged: no deploy, no SSH, no admin/remote tools.
> - Paths in the spec such as `wukong.py`, `registry.py`, `_melee_common.py` live under `server/bangbang/gameplay/tanks/`. VIE ships only a built client (`client/dist`), no client source.
> - Shared IDs, semantic keys and file ownership: see `INTEGRATION_CONTRACT.md` next to this file.

## 0. Mục tiêu

Thực hiện mini-rework tank Ngộ Không.

- Tank ID: `10000036`
- Class: `WukongActions`
- Source: `server/bangbang/gameplay/tanks/wukong.py`

Định hướng thiết kế:

**Ngộ Không là đấu sĩ cơ động, xuyên giáp, kiểm soát khoảng cách bằng đầu gậy, đánh nhấp nhả, sử dụng phân thân để thoát giao tranh và dùng chiêu cuối để kết liễu.**

Không rework toàn bộ tank. Giữ lại các cơ chế, animation, asset và hiệu ứng hiện có nếu không được yêu cầu thay đổi.

---

# AGENT 1 — GAMEPLAY IMPLEMENTATION

## 2. Phase 0 — Audit hiện trạng

Đọc toàn bộ implementation của Ngộ Không, bao gồm: `wukong.py`, `registry.py`, `_melee_common.py`, skill templates, buff templates, combat runtime, damage calculation và armor penetration, cooldown management, skill slot replacement, stealth và summon/clone mechanics của các tank khác, client skill UI, buff UI và semantic asset mapping, ruleset PvP/PvE và global caps.

Xác minh mapping chính xác giữa slot, phím điều khiển và skill ID.

| Slot | Skill ID | Chức năng |
|---|---|---|
| 0 | 310100 / 310121 | Đánh thường / cường hóa |
| 1 | 310201 | Lướt |
| 2 | 310301 | Chiêu cuối |
| 10 | 310401 | Xoay gậy |

Không suy diễn số thứ tự kỹ năng theo tên gọi của người chơi. Sử dụng mapping thực tế trong code.
Ưu tiên tái sử dụng primitive và cơ chế đã tồn tại. Không xây dựng framework mới chỉ phục vụ một tank.

## 3. Phase 1 — Nội tại Linh Hầu

Tài nguyên tích lũy mới: **Linh Hầu**.

- Điểm khởi tạo: 0. Không giới hạn số điểm tối đa theo luật gameplay.
- Đánh thường thông thường không cấp điểm.
- Đánh thường cường hóa trúng ít nhất một tank địch: +1.
- Chiêu xoay gậy trúng ít nhất một tank địch: +1.
- Sử dụng chiêu cuối thành công: +1, không yêu cầu trúng mục tiêu.
- Chiêu lướt không trực tiếp cấp điểm.
- Mỗi lần sử dụng Ẩn Thân Chi Thuật thành công: tiêu hao 5 điểm.
- Mỗi lần đánh hoặc cast chỉ cấp tối đa một điểm, bất kể số tank địch trúng đòn.
- Không cấp điểm từ: đồng đội, phân thân, vật thể môi trường, lính hoặc summon không phải tank địch thực sự, cast bị từ chối hoặc không hợp lệ.
- Server-authoritative.

Hiển thị: buff có số cộng dồn, đúng số điểm hiện tại; đồng bộ khi reconnect, respawn, thay đổi trạng thái; icon placeholder hợp lệ trong lúc chờ asset chính thức.

Không tự quyết định giữ/mất điểm khi chết. Kiểm tra quy ước hiện có của game, đề xuất phương án và ghi rõ trong báo cáo.

## 4. Phase 2 — Đòn đánh thường cường hóa

Giữ nguyên: 200% ATK, góc quét 180°, phạm vi 192, hút máu 25%, mỗi lần cường hóa một đòn.

Bổ sung:
- 4.1 Đầu gậy: vùng ngoài của phạm vi quét nhận thêm sát thương (khoảng cách tới Ngộ Không tại thời điểm hit resolution; vẫn phải trong góc quét). Đầu gậy là vùng mạnh nhất.
- 4.2 Phá giáp: ưu tiên armor penetration / armor reduction đã có trong combat engine. Không tự tạo công thức damage riêng, không bypass global caps.

Thông số thử nghiệm (tách cấu hình, ghi giả định): vùng rìa từ 70% bán kính; +30% sát thương vùng rìa; giảm giáp 5% mỗi đòn cường hóa trúng; tối đa 3 cộng dồn; 5 giây.

## 5. Phase 3 — Chiêu xoay gậy

Giữ nguyên: 177% ATK, bán kính 216, hồi 8 s, animation/VFX/buff, cường hóa đòn kế tiếp.
Bổ sung: trúng ≥1 tank địch: +1 Linh Hầu; vùng rìa gây thêm sát thương (dùng chung quy ước vùng rìa nếu phù hợp).
Không tự bổ sung giảm hồi chiêu lướt khi đánh trúng vùng rìa.

## 6. Phase 4 — Chiêu lướt và Ẩn Thân Chi Thuật

6.1 Giữ nguyên chiêu lướt: khoảng cách, tốc độ, hồi 6 s, khiên phản ứng 25% máu tối đa, giảm 25% hồi còn lại khi khiên kích hoạt, cường hóa đòn kế tiếp, buff/animation.

6.2 Ẩn Thân Chi Thuật dùng chung ô với lướt. Mở khi đồng thời: (1) lướt đang hồi, (2) ≥5 Linh Hầu. Hỗ trợ cả: có sẵn ≥5 khi lướt, và đạt đủ 5 trong lúc lướt đang hồi. Khi đủ điều kiện thay icon + trạng thái ô lướt bằng Ẩn Thân Chi Thuật.

6.3 Cửa sổ 3.500 ms: cooldown lướt chạy ngầm; nếu lướt hồi xong không ghi đè phân thân đang mở; người chơi vẫn dùng phân thân trước; hết cửa sổ không dùng → không tiêu hao; khi trở về lướt hiển thị đúng cooldown còn lại / sẵn sàng. Không reset/làm mất cooldown thật của lướt.

6.4 Khi dùng phân thân: tiêu đúng 5 điểm; tàng hình; để lại phân thân tại vị trí kích hoạt; không cấp Linh Hầu; không cường hóa đòn; không kích hoạt lại khiên; không reset cooldown lướt; phân thân không gây sát thương; không miễn nhiễm sát thương vì tàng hình. Nếu cooldown lướt đã xong → sau đó dùng lướt bình thường. Nếu lướt chưa xong và còn ≥5 điểm → mở tiếp cửa sổ mới.

6.5 Chống lỗi: không tự mở lại cửa sổ vô hạn sau khi hết hạn không dùng. Có thể mở lại khi: lướt mới và đủ điểm; nhận thêm điểm trong lúc lướt đang hồi và không có cửa sổ hoạt động; vừa dùng phân thân thành công, còn ≥5 và lướt vẫn hồi. Không refresh cửa sổ đang hoạt động khi nhận thêm điểm. Ba bộ đếm độc lập: cooldown thật của lướt; cửa sổ phân thân 3,5 s; thời gian tồn tại phân thân + tàng hình. Thông số thử nghiệm: tàng hình 1,5 s; phân thân tồn tại 3,5 s (tách cấu hình, chưa chốt). Kiểm tra quy ước stealth hiện tại; ưu tiên phá tàng hình khi Ngộ Không chủ động tấn công/dùng kỹ năng gây sát thương. Phân thân phải dọn dẹp đúng khi hết hạn, chết, kết thúc trận, chuyển scene.

## 7. Phase 5 — Chiêu cuối kết liễu

Giữ nguyên: 487% ATK, hồi 20 s, dịch chuyển, biến mất 700 ms, miễn nhiễm/untargetable, bán kính 192, animation/VFX/buff, cường hóa đòn kế tiếp.
Bổ sung: cast thành công +1 Linh Hầu; sát thương tăng theo % máu đã mất của từng mục tiêu:

```python
missing_hp_ratio = clamp(1 - target.hp / target.max_hp, 0, 1)
damage = base_damage * (1 + EXECUTE_BONUS_MAX * missing_hp_ratio)
EXECUTE_BONUS_MAX = 0.50
```

Tính riêng từng mục tiêu tại thời điểm gây sát thương. Không sát thương chuẩn, không instant kill, không bỏ qua giáp/khiên/damage pipeline.

## 8. Phase 6 — UI và đồng bộ

Buff Linh Hầu + số cộng dồn; thay icon giữa lướt và phân thân; hiển thị cửa sổ 3,5 s; khôi phục cooldown; đồng bộ server/client; icon theo skin nếu hệ thống hỗ trợ. Không yêu cầu asset mới ngoài hai loại icon của Agent 2. Ưu tiên tái sử dụng sprite tank, hiệu ứng tàng hình, opacity, animation, object system cho phân thân. Asset bắt buộc khác không tồn tại → báo blocker, không tự tạo asset sai style.

## 9. Phase 7 — Verification (automated tests tối thiểu)

Linh Hầu: cường hóa trượt không cộng; trúng 1 tank +1; trúng nhiều tank vẫn +1; xoay gậy trúng nhiều vẫn +1; ult không trúng vẫn +1; ult bị từ chối không cộng; tích lũy vượt 5, 10, 100; không cộng khi đánh phân thân/summon.

Phân thân: lướt với 4 điểm chưa mở; lướt với 5 điểm mở; đạt điểm thứ 5 trong cooldown mở; hết cửa sổ 3,5 s không mất điểm; lướt hồi xong trong cửa sổ không ghi đè; dùng mất đúng 5; 12 điểm dùng 2 lần còn 2; không đủ điểm không cast; không refresh cửa sổ liên tục; cooldown lướt không reset; không cast trùng do spam/duplicate packet; reconnect không sai trạng thái; dọn dẹp khi chết/kết thúc trận.

Sát thương: ranh giới vùng trong/ngoài; mục tiêu ngoài góc quét; cộng dồn & hết hạn phá giáp; ult với mục tiêu 100%, 50%, 10%, 1% máu; ult trúng nhiều mục tiêu khác % máu; không bypass damage pipeline & global caps.

Regression: kỹ năng cũ vẫn hoạt động; skin/animation cũ không lỗi; không ảnh hưởng tank khác; không ảnh hưởng mượn kỹ năng của Kakashi ngoài hành vi được chủ động xác định; không regression AI/headless simulation.

Chạy test suite liên quan và báo cáo kết quả thực tế.

---

# AGENT 2 — ASSET HANDOFF

## 10. Asset audit
Kiểm tra toàn bộ asset Ngộ Không (`assets/tanks/wukong/`, `assets/shared/`), semantic manifests, metadata, asset override mapping, catalog runtime. Xác định: toàn bộ skin thực sự tồn tại, skin ID và tên, icon kỹ năng hiện có từng skin, icon buff, màu chủ đạo, style viền, mức chi tiết, ánh sáng/glow/particle, kích thước pixel thực tế, transparency & định dạng, asset dùng chung giữa skin. Không suy đoán danh sách skin.

## 11. Hai icon cần tạo
Icon A — Ẩn Thân Chi Thuật: Ngộ Không biến mất để lại phân thân (bóng kép, dư ảnh, một thân rõ + một bóng tan); đánh lừa, tàng hình, thoát giao tranh; không nhầm với lướt/chiêu cuối; dễ nhận ở kích thước nhỏ.
Icon B — Buff Linh Hầu: biểu tượng tinh gọn linh lực/tinh thần Linh Hầu (Kim Cô Bổng, dấu ấn linh hầu, linh khí); nhận diện tốt khi hiển thị số cộng dồn; không nhúng số; không chữ.
Đồng bộ art direction gốc Bang Bang; không style MOBA hiện đại nếu không phù hợp.

## 12. Skin variants
Spec cho đầy đủ mọi skin đã kiểm kê: giữ concept/silhouette/bố cục; đổi màu, chất liệu, ánh sáng, hiệu ứng theo skin; không đổi ý nghĩa; tham chiếu trực tiếp icon & VFX từng skin; không áp màu mặc định nếu asset thực dùng màu khác. Mỗi skin đủ 2 icon. Nếu buff chỉ hỗ trợ icon dùng chung, vẫn chuẩn bị spec từng skin nhưng ghi rõ phương án tích hợp hiện tại.

## 13. ZIP `wukong_rework_icon_asset_handoff.zip`
```
wukong_rework_icon_asset_handoff/
├── README.md
├── ICON_GENERATION_PROMPT.md
├── SKIN_CATALOG.md
├── ASSET_MANIFEST.json
├── CONTACT_SHEET.png
├── references/
│   ├── default/{skill_icons,buff_icons,tank_sprites,vfx}/
│   ├── skin_<actual_id>/
│   └── shared_style/
└── output/README.md
```
Chứa: icon kỹ năng gốc, icon buff liên quan, sprite đại diện từng skin, VFX tiêu biểu từng skin, vài icon tàng hình/phân thân của tank khác nếu có & phù hợp, metadata, contact sheet. Không đóng gói repo / asset không liên quan. Giữ nguyên chất lượng gốc (không upscale, không chỉnh màu).

## 14. ICON_GENERATION_PROMPT.md
Đủ chi tiết cho AI tạo ảnh ở phiên độc lập: mục tiêu gameplay 2 icon; art direction rút từ asset thực; hình dạng, bố cục, silhouette; ánh sáng, màu, glow; danh sách skin đầy đủ; reference file từng skin; kích thước & định dạng output chính xác; quy tắc đặt tên file; transparency nếu asset gốc dùng; negative prompt; tiêu chí nghiệm thu. Nhất quán giữa các skin (giữ hình, đổi màu/hiệu ứng). Không tự tạo icon cuối cùng.

## 15. ASSET_MANIFEST.json
Mapping: tank ID, skin ID, skin name, skill icon semantic key, buff icon semantic key, reference paths, expected output paths, expected dimensions, expected format. Thống nhất semantic key với Agent 1 (xem INTEGRATION_CONTRACT.md).

---

# FINAL / GOVERNANCE
Không thay đổi ngoài phạm vi; không overengineering; thông số chưa chốt tách cấu hình; không sửa tank khác nếu không thật cần; không tự ý thay đổi asset gốc; không tuyên bố test pass nếu chưa chạy; không thêm cơ chế ngoài phạm vi; không tune để Ngộ Không mạnh hơn; implementation nhỏ, rõ, kiểm chứng được, dễ bảo trì.

Deliverables: source code; automated tests; `WUKONG_REWORK_REPORT.md`; `wukong_rework_icon_asset_handoff.zip` (có `ICON_GENERATION_PROMPT.md`); danh sách thông số cân bằng cần owner xác nhận; danh sách file đã thay đổi; kết quả test thực tế.
