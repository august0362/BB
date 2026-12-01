import {
  DEFAULT_MOVEMENT_KEYS,
  formatDomKeyCode,
  isValidMovementCode,
  movementCodeToNativeKey,
  normalizeMovementKeys,
} from '../../core/game_settings.ts';
import { DEFAULT_QUICKCAST_SLOTS } from '../../gameplay/input_options.js';

// SystemSetModel.ARR_DEFAULT_KEY / ARR_CAN_SET_KEY; SettingsBattleProxy.initView.
// These are native action identities, not the keyboard's current bindings.
export const SETTINGS_KEYS = Object.freeze(
  [
    [82, 'Skill 1'],
    [69, 'Skill 2'],
    [32, 'Tuyệt chiêu'],
    [81, 'Skill Guild'],
    [1000, 'Xạ kích'],
    [1001, 'Tự động bắn'],
    [71, 'Thông tin chiến trường'],
    [70, 'Phun sơn xe'],
    [90, 'Công'],
    [88, 'Rút lui'],
    [67, 'Tập hợp'],
    [66, 'Về thành'],
    [72, 'Thuộc tính Tank'],
  ].map(([code, label]) => Object.freeze({ code, label })),
);

export const ALLOWED_SETTING_KEYS = Object.freeze([
  ...'BCEFGHIJKLMNOPQRTUVXYZ'.split('').map(k => k.charCodeAt(0)),
  ...Array.from({ length: 10 }, (_, i) => 48 + i),
  32,
  1000,
  1001,
  ...Array.from({ length: 10 }, (_, i) => 96 + i),
]);

export const QUICKCAST_SLOTS = Object.freeze([10, 1, 2, 4]);

export const SETTINGS_FLAGS = Object.freeze([
  { bit: 65536, label: 'Chỉ nhận lời mời từ bạn bè' },
  { bit: 2097152, label: 'Chỉ nhận lời mời Guild từ bạn bè' },
]);

export const MOVEMENT_DIRECTIONS = Object.freeze([
  Object.freeze({ dir: 'up', label: 'Đi lên' }),
  Object.freeze({ dir: 'down', label: 'Đi xuống' }),
  Object.freeze({ dir: 'left', label: 'Sang trái' }),
  Object.freeze({ dir: 'right', label: 'Sang phải' }),
]);

// All 6 native actions genuinely implemented in battle_input.js (including Q Guild Skill & Right-Click Auto-Fire).
export const DEFAULT_SUPPORTED_ACTIONS = Object.freeze([82, 69, 32, 81, 1000, 1001]);
export const DEFAULT_SUPPORTED_QUICKCAST = DEFAULT_QUICKCAST_SLOTS;

// MathScriptTemplate_table.xml nId129; SystemSetModel.setInitKey evaluates by index.
// Native reset is NOT identity: native action F(70) resets to T(84).
export const NATIVE_RESET_KEYS = Object.freeze([82, 69, 32, 81, 1000, 1001, 71, 84, 90, 88, 67, 66, 72]);

export function settingKeyName(code) {
  if (code === 0) return 'Chưa gán';
  if (code === 32) return 'Space';
  if (code === 1000) return 'Chuột trái';
  if (code === 1001) return 'Chuột phải';
  if (code >= 96 && code <= 105) return `Num ${code - 96}`;
  return ALLOWED_SETTING_KEYS.includes(code) ? String.fromCharCode(code) : `Phím ${code}`;
}

export function displayKeyName(code) {
  return code === 32
    ? 'P. Cách'
    : code === 1000
      ? 'Chuột Trái'
      : code === 1001
        ? 'Chuột Phải'
        : settingKeyName(code);
}

export function settingsBindings(keyBoardSet = []) {
  const result = Object.fromEntries(SETTINGS_KEYS.map(row => [row.code, row.code]));
  for (const pair of keyBoardSet) {
    const match = /^(\d+)-(\d+)$/.exec(pair);
    if (match && Object.hasOwn(result, Number(match[1]))) result[Number(match[1])] = Number(match[2]);
  }
  return result;
}

export function visibleSettingsKeys(supported = DEFAULT_SUPPORTED_ACTIONS) {
  return SETTINGS_KEYS.filter(row => supported.includes(row.code));
}

export function visibleQuickcastSlots(supported = DEFAULT_SUPPORTED_QUICKCAST) {
  return QUICKCAST_SLOTS.filter(slot => supported.includes(slot));
}

export function detectControlConflicts(
  keyBoardSet = [],
  movementKeys = DEFAULT_MOVEMENT_KEYS,
  supportedActions = DEFAULT_SUPPORTED_ACTIONS,
) {
  const bindings = settingsBindings(keyBoardSet);
  const activeSet = new Set(supportedActions);
  const byNativeKey = new Map();
  const addOwner = (keyId, keyLabel, ownerLabel) => {
    const entry = byNativeKey.get(keyId) || { keyId, keyLabel, owners: [] };
    entry.owners.push(ownerLabel);
    byNativeKey.set(keyId, entry);
  };

  for (const row of SETTINGS_KEYS) {
    if (!activeSet.has(row.code)) continue;
    const bound = bindings[row.code];
    if (bound != null && bound !== 0) {
      addOwner(`n:${bound}`, settingKeyName(bound), row.label);
    }
  }

  const normalizedMove = normalizeMovementKeys(movementKeys);
  for (const { dir, label } of MOVEMENT_DIRECTIONS) {
    const code = normalizedMove[dir];
    const nativeKey = movementCodeToNativeKey(code);
    const keyId = nativeKey != null ? `n:${nativeKey}` : `d:${code}`;
    addOwner(keyId, formatDomKeyCode(code), `Di chuyển (${label})`);
  }

  return [...byNativeKey.values()].filter(entry => entry.owners.length > 1);
}

export function bindSettingsKey(pairs, action, key, { supportedActions = null, movementKeys = null } = {}) {
  if (!SETTINGS_KEYS.some(row => row.code === action) || !ALLOWED_SETTING_KEYS.includes(key)) {
    throw new Error('Phím không được phép sử dụng.');
  }
  const bindings = settingsBindings(pairs);
  const candidateRows = Array.isArray(supportedActions)
    ? SETTINGS_KEYS.filter(row => supportedActions.includes(row.code))
    : SETTINGS_KEYS;
  const conflict = candidateRows.find(row => row.code !== action && bindings[row.code] === key);
  if (conflict) {
    throw new Error(`${settingKeyName(key)} đang dùng cho ${conflict.label}. Hãy đổi phím đó trước.`);
  }
  if (movementKeys) {
    const normalizedMove = normalizeMovementKeys(movementKeys);
    for (const { dir, label } of MOVEMENT_DIRECTIONS) {
      if (movementCodeToNativeKey(normalizedMove[dir]) === key) {
        throw new Error(`${settingKeyName(key)} đang dùng cho di chuyển (${label}). Hãy đổi phím di chuyển trước.`);
      }
    }
  }
  // Keep unknown action mappings from newer native clients unchanged.
  return [
    ...pairs.filter(pair => !new RegExp(`^${action}-`).test(pair)),
    ...(action === key ? [] : [`${action}-${key}`]),
  ];
}

export function bindMovementKey(
  movementKeys,
  direction,
  code,
  { keyBoardSet = [], supportedActions = DEFAULT_SUPPORTED_ACTIONS } = {},
) {
  if (!MOVEMENT_DIRECTIONS.some(item => item.dir === direction)) {
    throw new Error('Hướng di chuyển không hợp lệ.');
  }
  if (!isValidMovementCode(code)) {
    throw new Error('Phím này không được hỗ trợ cho di chuyển.');
  }
  const current = normalizeMovementKeys(movementKeys);
  for (const { dir, label } of MOVEMENT_DIRECTIONS) {
    if (dir !== direction && current[dir] === code) {
      throw new Error(`${formatDomKeyCode(code)} đang dùng cho di chuyển (${label}). Hãy đổi phím đó trước.`);
    }
  }
  const nativeKey = movementCodeToNativeKey(code);
  if (nativeKey != null) {
    const bindings = settingsBindings(keyBoardSet);
    const activeSet = new Set(supportedActions);
    const conflict = SETTINGS_KEYS.find(row => activeSet.has(row.code) && bindings[row.code] === nativeKey);
    if (conflict) {
      throw new Error(`${formatDomKeyCode(code)} đang dùng cho ${conflict.label}. Hãy đổi phím kỹ năng trước.`);
    }
  }
  return { ...current, [direction]: code };
}

export function toggleQuickcast(slots, slot, enabled) {
  if (!QUICKCAST_SLOTS.includes(slot)) throw new Error('Ô kỹ năng không hợp lệ.');
  return enabled ? [...new Set([...slots, slot])] : slots.filter(value => value !== slot);
}

export function setAllQuickcast(slots, enabled, supported = DEFAULT_SUPPORTED_QUICKCAST) {
  return supported.reduce((next, slot) => toggleQuickcast(next, slot, enabled), [...slots]);
}

export function setSettingsFlag(flags, bit, enabled) {
  if (!SETTINGS_FLAGS.some(row => row.bit === bit)) throw new Error('Thiết lập không hợp lệ.');
  return (enabled ? flags | bit : flags & ~bit) >>> 0;
}

/** Reset supported bindings; preserve unsupported mappings and passive slot 3. */
export function resetSupportedSettings(
  options = {},
  supportedActions = DEFAULT_SUPPORTED_ACTIONS,
  supportedQuickcast = DEFAULT_SUPPORTED_QUICKCAST,
) {
  const actions = new Set(supportedActions);
  if (
    [...actions].some(code => !SETTINGS_KEYS.some(row => row.code === code)) ||
    supportedQuickcast.some(slot => !QUICKCAST_SLOTS.includes(slot))
  ) {
    throw new Error('Điều khiển khôi phục không hợp lệ.');
  }
  const next = {
    keyBoardSet: [...(options.keyBoardSet || [])],
    skillSlot: [...(options.skillSlot || [])],
  };
  next.keyBoardSet = next.keyBoardSet.filter(pair => {
    const match = /^(\d+)-/.exec(pair);
    return !match || !actions.has(Number(match[1]));
  });
  SETTINGS_KEYS.forEach(({ code }, index) => {
    if (actions.has(code) && code !== NATIVE_RESET_KEYS[index]) {
      next.keyBoardSet.push(`${code}-${NATIVE_RESET_KEYS[index]}`);
    }
  });
  const bindings = settingsBindings(next.keyBoardSet);
  for (const row of SETTINGS_KEYS.filter(row => actions.has(row.code))) {
    const conflict = SETTINGS_KEYS.find(
      other => actions.has(other.code) && other.code !== row.code && bindings[other.code] === bindings[row.code],
    );
    if (conflict) {
      throw new Error(
        `Không thể khôi phục: ${settingKeyName(bindings[row.code])} đang dùng cho ${conflict.label}. Các thiết lập chưa thay đổi.`,
      );
    }
  }
  for (const slot of supportedQuickcast) {
    if (!next.skillSlot.includes(slot)) next.skillSlot.push(slot);
  }
  return next;
}
