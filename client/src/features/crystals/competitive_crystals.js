import {crystalAttributeText} from './crystal_attributes.js';

/**
 * Provisional M10A Phase 3 competitive crystal configuration for the client UI.
 * Mirrors `server/bangbang/gameplay/data/competitive_crystals.json`.
 * Attribute values and upgrade costs are explicitly provisional and configurable.
 */
export const COMPETITIVE_CRYSTAL_CONFIG = Object.freeze({
  schemaVersion: 1,
  mode: 'pvp_competitive',
  provisional: true,
  pricingProvisional: true,
  unlockedSlots: 30,
  slotsPerColor: Object.freeze({2: 10, 3: 10, 4: 10}),
  minLevel: 1,
  maxLevel: 3,
  deterministicUpgrades: true,
  upgradeFailureRate: 0,
  gachaRequired: false,
  cdrCap: 0.45,
  critChanceCap: 1.0,
  levelScaling: Object.freeze({1: 0.6, 2: 0.8, 3: 1.0}),
  upgradeCosts: Object.freeze({
    1: Object.freeze({toLevel: 2, currency: 'silver', amount: 20, provisional: true}),
    2: Object.freeze({toLevel: 3, currency: 'silver', amount: 50, provisional: true}),
  }),
  legacyLevelMap: Object.freeze({1: 1, 2: 1, 3: 2, 4: 2, 5: 3}),
  types: Object.freeze([
    Object.freeze({id: 'red_phys_atk', color: 2, attrType: 4, valueType: 1, baseLv3Value: 2.5, nativeLv5ItemId: 5650101, nameVi: 'Tấn công vật lý', nameEn: 'Physical Attack', legacyItemIds: Object.freeze([5610101, 5620101, 5630101, 5640101, 5650101])}),
    Object.freeze({id: 'red_energy_atk', color: 2, attrType: 5, valueType: 1, baseLv3Value: 2.5, nativeLv5ItemId: 5650105, nameVi: 'Tấn công năng lượng', nameEn: 'Energy Attack', legacyItemIds: Object.freeze([5610105, 5620105, 5630105, 5640105, 5650105])}),
    Object.freeze({id: 'red_hp_regen', color: 2, attrType: 26, valueType: 1, baseLv3Value: 5, nativeLv5ItemId: 5650103, nameVi: 'Hồi HP mỗi 5 giây', nameEn: 'Health Regeneration', legacyItemIds: Object.freeze([5630103, 5640103, 5650103])}),
    Object.freeze({id: 'red_basic_lifesteal', color: 2, attrType: 28, valueType: 2, baseLv3Value: 0.01, nativeLv5ItemId: 5650208, nameVi: 'Hút máu đánh thường', nameEn: 'Basic Attack Lifesteal', legacyItemIds: Object.freeze([5630208, 5640208, 5650208])}),
    Object.freeze({id: 'red_skill_lifesteal', color: 2, attrType: 29, valueType: 2, baseLv3Value: 0.01, nativeLv5ItemId: 5650104, nameVi: 'Hút máu kỹ năng', nameEn: 'Skill Lifesteal', legacyItemIds: Object.freeze([5630104, 5640104, 5650104])}),
    Object.freeze({id: 'yellow_max_hp', color: 3, attrType: 12, valueType: 1, baseLv3Value: 30, nativeLv5ItemId: 5650309, nameVi: 'HP tối đa', nameEn: 'Maximum HP', legacyItemIds: Object.freeze([5610309, 5620309, 5630309, 5640309, 5650309])}),
    Object.freeze({id: 'yellow_phys_pen', color: 3, attrType: 8, valueType: 1, baseLv3Value: 1.5, nativeLv5ItemId: 5650310, nameVi: 'Xuyên giáp vật lý', nameEn: 'Physical Penetration', legacyItemIds: Object.freeze([5620310, 5630310, 5640310, 5650310])}),
    Object.freeze({id: 'yellow_energy_pen', color: 3, attrType: 9, valueType: 1, baseLv3Value: 1.5, nativeLv5ItemId: 5650312, nameVi: 'Xuyên giáp năng lượng', nameEn: 'Energy Penetration', legacyItemIds: Object.freeze([5620312, 5630312, 5640312, 5650312])}),
    Object.freeze({id: 'yellow_crit_chance', color: 3, attrType: 27, valueType: 2, baseLv3Value: 0.01, nativeLv5ItemId: 5650311, nameVi: 'Tỷ lệ bạo kích', nameEn: 'Critical Chance', legacyItemIds: Object.freeze([5630311, 5640311, 5650311])}),
    Object.freeze({id: 'blue_phys_armor', color: 4, attrType: 6, valueType: 1, baseLv3Value: 3, nativeLv5ItemId: 5650205, nameVi: 'Giáp vật lý', nameEn: 'Physical Armor', legacyItemIds: Object.freeze([5610205, 5620205, 5630205, 5640205, 5650205])}),
    Object.freeze({id: 'blue_energy_armor', color: 4, attrType: 7, valueType: 1, baseLv3Value: 3, nativeLv5ItemId: 5650209, nameVi: 'Giáp năng lượng', nameEn: 'Energy Armor', legacyItemIds: Object.freeze([5650209])}),
    Object.freeze({id: 'blue_move_speed', color: 4, attrType: 11, valueType: 2, baseLv3Value: 0.01, nativeLv5ItemId: 5650102, nameVi: 'Tốc độ di chuyển', nameEn: 'Movement Speed', legacyItemIds: Object.freeze([5630102, 5640102, 5650102])}),
    Object.freeze({id: 'blue_attack_speed', color: 4, attrType: 10, valueType: 2, baseLv3Value: 0.01, nativeLv5ItemId: 5650206, nameVi: 'Tốc độ bắn', nameEn: 'Attack Speed', legacyItemIds: Object.freeze([5620102, 5620206, 5630206, 5640206, 5650206])}),
    Object.freeze({id: 'blue_cdr', color: 4, attrType: 16, valueType: 2, baseLv3Value: -0.01, nativeLv5ItemId: 5650207, nameVi: 'Giảm hồi chiêu kỹ năng', nameEn: 'Cooldown Reduction', legacyItemIds: Object.freeze([5620207, 5630207, 5640207, 5650207])}),
  ]),
});

export const COMPETITIVE_TYPE_BY_ID = Object.freeze(
  Object.fromEntries(COMPETITIVE_CRYSTAL_CONFIG.types.map(t => [t.id, t])),
);

const LEGACY_TO_COMPETITIVE = (() => {
  const map = new Map();
  for (const type of COMPETITIVE_CRYSTAL_CONFIG.types) {
    for (const itemId of type.legacyItemIds) {
      const legacyLv = Math.floor((itemId % 100000) / 10000);
      const level = COMPETITIVE_CRYSTAL_CONFIG.legacyLevelMap[legacyLv] || 1;
      map.set(itemId, {typeId: type.id, level});
    }
  }
  return map;
})();

export function legacyItemToCompetitive(itemId) {
  return LEGACY_TO_COMPETITIVE.get(Number(itemId)) || null;
}

export function competitiveAttrValue(typeId, level) {
  const type = COMPETITIVE_TYPE_BY_ID[typeId];
  const scale = COMPETITIVE_CRYSTAL_CONFIG.levelScaling[level];
  if (!type || scale == null) return null;
  const raw = Number((type.baseLv3Value * scale).toFixed(6));
  return {type: type.attrType, valueType: type.valueType, value: raw};
}

export function competitiveTypeLabel(typeId, level) {
  const attr = competitiveAttrValue(typeId, level);
  if (!attr) return '';
  return crystalAttributeText(attr.type, attr.valueType, attr.value);
}

/**
 * Safely initialize competitive crystal state from existing PvE ownership/boards
 * without modifying or deleting any PvE crystal items or boards.
 */
export function createCompetitiveCrystalState(meta, pveState, catalogSlots = null) {
  const levels = Object.fromEntries(COMPETITIVE_CRYSTAL_CONFIG.types.map(t => [t.id, 1]));
  for (const item of meta?.containers?.[10]?.items || []) {
    if (!Number.isInteger(item.count) || item.count <= 0) continue;
    const mapped = legacyItemToCompetitive(item.templateId);
    if (mapped && mapped.level > levels[mapped.typeId]) levels[mapped.typeId] = mapped.level;
  }
  const slotColorByPos = new Map((catalogSlots || []).map(s => [s.position, s.type]));
  const boards = {};
  const pveBoards = Object.values(pveState?.boards || {});
  if (pveBoards.length) {
    for (const board of pveBoards) {
      const slots = Array(30).fill(null);
      (board.items || []).slice(0, 30).forEach((itemId, idx) => {
        const mapped = legacyItemToCompetitive(itemId);
        if (!mapped) return;
        if (mapped.level > levels[mapped.typeId]) levels[mapped.typeId] = mapped.level;
        const expectedColor = slotColorByPos.get(idx + 1);
        const type = COMPETITIVE_TYPE_BY_ID[mapped.typeId];
        if (!expectedColor || type.color === expectedColor) slots[idx] = mapped.typeId;
      });
      boards[board.boardId] = {boardId: board.boardId, name: board.name || '', slots};
    }
  } else {
    boards[1] = {boardId: 1, name: 'Thi đấu 1', slots: Array(30).fill(null)};
    boards[2] = {boardId: 2, name: 'Thi đấu 2', slots: Array(30).fill(null)};
  }
  return {
    mode: 'pvp_competitive',
    provisional: true,
    levels,
    boards,
    activeBoardId: Number(Object.keys(boards)[0]) || 1,
    spentSilver: 0,
  };
}

export function validateCompetitiveBoard(slots, state, catalogSlots) {
  const errors = [];
  if (!Array.isArray(slots) || slots.length !== 30) {
    return {valid: false, errors: ['Bảng tinh thể thi đấu phải có đúng 30 ô.']};
  }
  const byPos = new Map((catalogSlots || []).map(s => [s.position, s.type]));
  slots.forEach((typeId, index) => {
    if (!typeId) return;
    const type = COMPETITIVE_TYPE_BY_ID[typeId];
    if (!type) {
      errors.push(`Ô ${index + 1}: tinh thể không thuộc 14 loại thi đấu.`);
      return;
    }
    const expectedColor = byPos.get(index + 1);
    if (expectedColor && type.color !== expectedColor) {
      errors.push(`Ô ${index + 1}: tinh thể không đúng màu ô.`);
    }
    const lv = state?.levels?.[typeId] || 0;
    if (lv < 1 || lv > COMPETITIVE_CRYSTAL_CONFIG.maxLevel) {
      errors.push(`${type.nameVi}: cấp tinh thể thi đấu không hợp lệ.`);
    }
  });
  return {valid: errors.length === 0, errors};
}

export function competitiveBoardPreview(slots, state) {
  const totals = new Map();
  let totalLevel = 0;
  let filledSlots = 0;
  for (const typeId of slots || []) {
    if (!typeId) continue;
    const lv = state?.levels?.[typeId] || 1;
    const attr = competitiveAttrValue(typeId, lv);
    if (!attr) continue;
    totalLevel += lv;
    filledSlots += 1;
    const key = `${attr.type}:${attr.valueType}`;
    const row = totals.get(key) || {type: attr.type, valueType: attr.valueType, value: 0};
    row.value += attr.value;
    totals.set(key, row);
  }
  const attributes = [...totals.values()];
  return {
    filledSlots,
    maxSlots: 30,
    level: totalLevel,
    maxLevel: 90,
    attributes,
    text: attributes.map(a => crystalAttributeText(a.type, a.valueType, a.value)).join('\n'),
  };
}

export function upgradeCompetitiveCrystal(state, typeId, availableSilver) {
  const type = COMPETITIVE_TYPE_BY_ID[typeId];
  if (!type) return {ok: false, error: 'Loại tinh thể không hợp lệ.'};
  const current = state?.levels?.[typeId] || 1;
  if (current >= COMPETITIVE_CRYSTAL_CONFIG.maxLevel) {
    return {ok: false, error: `${type.nameVi} đã đạt cấp tối đa (Lv3).`};
  }
  const spec = COMPETITIVE_CRYSTAL_CONFIG.upgradeCosts[current];
  if (!spec) return {ok: false, error: 'Không có cấu hình nâng cấp.'};
  if (Number(availableSilver) < spec.amount) {
    return {ok: false, error: `Cần ${spec.amount} xu khóa để nâng cấp lên Lv${spec.toLevel}.`};
  }
  const nextState = {
    ...state,
    levels: {...state.levels, [typeId]: spec.toLevel},
    spentSilver: (state.spentSilver || 0) + spec.amount,
  };
  return {ok: true, state: nextState, cost: spec.amount, nextLevel: spec.toLevel, error: null};
}
