/**
 * M10A client-side sidecar catalog overlay (following world_boss_assets.js pattern):
 * - Phase 5: Supplementary Skill #16 Bất Khuất (Indomitable: group 3400, skills/buffs 511601..511609),
 *   competitive Bão Táp V1 buffs (511120, 511121), and Balance V1 metadata for all 16 supplementary skills.
 * - Phase 6: 3 new map pickups (494 Cuồng Nộ -> 30111, 495 Hộ Thể -> 30112, 496 Gia Tốc -> 30113)
 *   registered in both SceneItem_Templet (`catalog.sceneItems`) and PropsTemplate_table (`prop.exists = true`
 *   + `catalog.propsTemplate`) + BuffTemplate (`catalog.buffs`), plus Balance V1 map buff descriptions.
 *
 * Strictly additive / presentation-only: never mutates baseline catalog SHA-256 verification inputs.
 */

const PVE_SOLO_MAPS = new Set([
  31101, 31102, 31103,
  31201, 31202, 31203,
  31301, 31302, 31303,
  31401, 31402, 31403,
  31501, 31502, 31503,
]);
const WORLD_BOSS_MAP_ID = 40002;

export const INDOMITABLE_GROUP_ID = 3400;
export const INDOMITABLE_SKILL_IDS = Object.freeze(
  Array.from({length: 9}, (_, index) => 511601 + index)
);
export const INDOMITABLE_BUFF_IDS = INDOMITABLE_SKILL_IDS;
export const INDOMITABLE_RADIUS_UNITS = 240;

export const MAP_PICKUP_IDS = Object.freeze({
  FURY: 494,
  PROTECTION: 495,
  HASTE: 496,
});

export const MAP_BUFF_IDS = Object.freeze({
  FURY: 30111,
  PROTECTION: 30112,
  HASTE: 30113,
});

function svgDataUri(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function makeDerivedAsset(logical, width, height, svg) {
  return Object.freeze({
    logical,
    url: svgDataUri(svg),
    width,
    height,
    exists: true,
    category: 'derived-m10a',
    status: 'ready-derived',
  });
}

// 50x50 skill icon for #16 Bất Khuất (Indomitable) — matches native skill_guide_zd_*.jpg dimensions.
const INDOMITABLE_SKILL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50" viewBox="0 0 50 50">
  <defs>
    <radialGradient id="bg" cx="50%" cy="42%" r="65%">
      <stop offset="0%" stop-color="#5a2310"/>
      <stop offset="60%" stop-color="#2b1008"/>
      <stop offset="100%" stop-color="#120705"/>
    </radialGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffe799"/>
      <stop offset="50%" stop-color="#f5a623"/>
      <stop offset="100%" stop-color="#9e5408"/>
    </linearGradient>
    <linearGradient id="shield" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff0b8"/>
      <stop offset="45%" stop-color="#e89b25"/>
      <stop offset="100%" stop-color="#8c3b0a"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="48" height="48" rx="6" fill="url(#bg)" stroke="url(#rim)" stroke-width="2"/>
  <circle cx="25" cy="25" r="20" fill="none" stroke="#ffbe44" stroke-width="1.4" stroke-dasharray="5 3" opacity="0.85"/>
  <circle cx="25" cy="25" r="16" fill="none" stroke="#ff6b2b" stroke-width="1" opacity="0.55"/>
  <path d="M25 8 L39 13.5 V24.5 C39 33.2 33.1 39.8 25 43 C16.9 39.8 11 33.2 11 24.5 V13.5 Z" fill="url(#shield)" stroke="#fff5cc" stroke-width="1.5"/>
  <path d="M25 12 L35 16 V24.2 C35 30.8 30.6 35.8 25 38.4 C19.4 35.8 15 30.8 15 24.2 V16 Z" fill="#5e190b"/>
  <path d="M25 14.5 L29.5 23 H26.8 V34 H23.2 V23 H20.5 Z" fill="#ffe89c"/>
</svg>`;

// 32x32 HUD buff icon for #16 Bất Khuất — matches native buff_guide_zd_*.jpg dimensions.
const INDOMITABLE_BUFF_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="bBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#4d1d0c"/>
      <stop offset="100%" stop-color="#180804"/>
    </linearGradient>
    <linearGradient id="bSh" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffeaa3"/>
      <stop offset="100%" stop-color="#c96b10"/>
    </linearGradient>
  </defs>
  <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="4" fill="url(#bBg)" stroke="#f6b23c" stroke-width="1.5"/>
  <circle cx="16" cy="16" r="12.5" fill="none" stroke="#ffd269" stroke-width="1" stroke-dasharray="3.5 2"/>
  <path d="M16 5.5 L25 9 V16 C25 21.6 21.2 25.8 16 27.8 C10.8 25.8 7 21.6 7 16 V9 Z" fill="url(#bSh)" stroke="#fff5cc" stroke-width="1"/>
  <path d="M16 9.5 L19.2 15.5 H17.2 V22.5 H14.8 V15.5 H12.8 Z" fill="#591608"/>
</svg>`;

const FURY_BUFF_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="fBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#521010"/>
      <stop offset="100%" stop-color="#1e0505"/>
    </linearGradient>
    <linearGradient id="fFl" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0%" stop-color="#ff3b1f"/>
      <stop offset="60%" stop-color="#ff8c1a"/>
      <stop offset="100%" stop-color="#fff099"/>
    </linearGradient>
  </defs>
  <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="4" fill="url(#fBg)" stroke="#ff5e36" stroke-width="1.5"/>
  <path d="M16.5 4.5 C20 9 24.5 12.2 24 18.2 C23.6 23.2 20.1 27 16 27.5 C11.6 27 8 23.3 8 18.5 C8 14.4 10.5 11.4 12.4 9.5 C11.9 12.3 13.4 13.8 14.8 14.2 C13.8 10.6 14.8 7.1 16.5 4.5 Z" fill="url(#fFl)"/>
  <path d="M16 13 L18.8 19 H17 V24.5 H15 V19 H13.2 Z" fill="#4a0909"/>
</svg>`;

const PROTECTION_BUFF_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="pBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0b2f4a"/>
      <stop offset="100%" stop-color="#051322"/>
    </linearGradient>
    <linearGradient id="pSh" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#a8f5ff"/>
      <stop offset="100%" stop-color="#1b8cd8"/>
    </linearGradient>
  </defs>
  <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="4" fill="url(#pBg)" stroke="#43d0ff" stroke-width="1.5"/>
  <path d="M16 5 L25.5 9 V16.2 C25.5 21.8 21.4 26 16 28 C10.6 26 6.5 21.8 6.5 16.2 V9 Z" fill="url(#pSh)" stroke="#e6fcff" stroke-width="1.1"/>
  <polygon points="16,9.2 21,12 21,18 16,21.5 11,18 11,12" fill="#093654"/>
  <path d="M16 11.5 L18.8 13.2 V16.8 L16 18.8 L13.2 16.8 V13.2 Z" fill="#9ef3ff"/>
</svg>`;

const HASTE_BUFF_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="hBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0e3b2c"/>
      <stop offset="100%" stop-color="#051912"/>
    </linearGradient>
    <linearGradient id="hBolt" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#eaffb0"/>
      <stop offset="100%" stop-color="#2ee68a"/>
    </linearGradient>
  </defs>
  <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="4" fill="url(#hBg)" stroke="#3df09c" stroke-width="1.5"/>
  <circle cx="16" cy="16" r="10.8" fill="none" stroke="#6bffbc" stroke-width="1.3" stroke-dasharray="4 2"/>
  <path d="M18.2 5.5 L10 17.2 H15.6 L13.6 26.5 L22.5 14.6 H16.8 Z" fill="url(#hBolt)" stroke="#073022" stroke-width="0.9"/>
</svg>`;

export const M10A_ICONS = Object.freeze({
  indomitableSkill: makeDerivedAsset('m10a/icon/skills/skill_guide_zd_16.svg', 50, 50, INDOMITABLE_SKILL_SVG),
  indomitableBuff: makeDerivedAsset('m10a/icon/buff/buff_guide_zd_16.svg', 32, 32, INDOMITABLE_BUFF_SVG),
  furyBuff: makeDerivedAsset('m10a/icon/buff/buff_fury_30111.svg', 32, 32, FURY_BUFF_SVG),
  protectionBuff: makeDerivedAsset('m10a/icon/buff/buff_protection_30112.svg', 32, 32, PROTECTION_BUFF_SVG),
  hasteBuff: makeDerivedAsset('m10a/icon/buff/buff_haste_30113.svg', 32, 32, HASTE_BUFF_SVG),
});

// Authoritative Phase 5 Balance V1 table for all 16 supplementary skills.
export const COMPETITIVE_SUPPLEMENTARY_SKILLS = Object.freeze([
  {
    group: 1100,
    skillBase: 510101,
    name: 'Mưa Sương (Chủ động)',
    shortName: 'Mưa Sương',
    cooldownMs: 60000,
    durationMs: 2000,
    weight: 100,
    competitiveDesc: 'Hồi 15% HP tối đa cho bản thân và đồng minh trong bán kính 192u; tăng 30% tốc độ di chuyển trong 2 giây. (CD cố định 60s)',
  },
  {
    group: 1500,
    skillBase: 510201,
    name: 'Khiên Thép (Chủ động)',
    shortName: 'Khiên Thép',
    cooldownMs: 45000,
    durationMs: 5000,
    weight: 99,
    competitiveDesc: 'Tạo lá chắn hấp thụ sát thương bằng 25% HP tối đa trong 5 giây (tổng khiên không vượt quá 100% HP tối đa). (CD cố định 45s)',
  },
  {
    group: 2300,
    skillBase: 510701,
    name: 'Tịnh Hóa (Chủ động)',
    shortName: 'Tịnh Hóa',
    cooldownMs: 60000,
    durationMs: 2000,
    weight: 98,
    competitiveDesc: 'Giải trừ hiệu ứng bất lợi và khống chế hợp lệ (trừ áp chế); nhận miễn nhiễm khống chế và giảm 30% sát thương kỹ năng nhận vào trong 2 giây. (CD cố định 60s)',
  },
  {
    group: 2750,
    skillBase: 511201,
    name: 'Kim Cang Bất Hoại (Chủ động)',
    shortName: 'Kim Cang Bất Hoại',
    cooldownMs: 90000,
    durationMs: 3000,
    weight: 97,
    competitiveDesc: 'Hóa tượng bất tử trong 3 giây: miễn nhiễm mọi sát thương nhưng không thể di chuyển hoặc tấn công; sau 1 giây có thể bấm lại để hủy sớm. (CD cố định 90s)',
  },
  {
    group: 3400,
    skillBase: 511601,
    name: 'Bất Khuất (Chủ động)',
    shortName: 'Bất Khuất',
    cooldownMs: 60000,
    durationMs: 4000,
    weight: 96,
    competitiveDesc: 'Trong 4 giây: bản thân giảm 40% mọi sát thương nhận vào (kể cả sát thương chuẩn) và tỏa hào quang 240u khiến địch trong vùng giảm 20% sát thương gây ra lên bạn và đồng minh (không cộng dồn). Vẫn di chuyển, bắn và dùng chiêu bình thường; không miễn khống chế, không tạo khiên. (CD cố định 60s)',
    pveDesc: 'Trong 4 giây: bản thân giảm 40% mọi sát thương nhận vào (kể cả sát thương chuẩn) và tỏa hào quang 240u khiến địch trong vùng giảm 20% sát thương gây ra lên bạn và đồng minh. Không miễn khống chế, không tạo khiên.',
  },
  {
    group: 1800,
    skillBase: 510301,
    name: 'Liên Xạ (Chủ động)',
    shortName: 'Liên Xạ',
    cooldownMs: 60000,
    durationMs: 5000,
    weight: 95,
    competitiveDesc: 'Trong 5 giây, đòn đánh thường bắn 3 phát liên tiếp: phát đầu 100% sát thương, 2 phát phụ gây 50% sát thương mỗi phát (không kích hoạt thêm chí mạng/hút máu/hiệu ứng đòn đánh; không cộng dồn đạn bản đồ). (CD cố định 60s)',
  },
  {
    group: 1900,
    skillBase: 510401,
    name: 'Tán Xạ (Chủ động)',
    shortName: 'Tán Xạ',
    cooldownMs: 60000,
    durationMs: 5000,
    weight: 94,
    competitiveDesc: 'Trong 5 giây, đòn đánh thường bắn 3 viên đạn tỏa góc: viên chính 100% sát thương, 2 viên phụ gây 60% sát thương mỗi viên (không kích hoạt thêm chí mạng/hút máu/hiệu ứng đòn đánh; không cộng dồn đạn bản đồ). (CD cố định 60s)',
  },
  {
    group: 2000,
    skillBase: 510601,
    name: 'Mất Máu (Chủ động)',
    shortName: 'Mất Máu',
    cooldownMs: 50000,
    durationMs: 5000,
    weight: 93,
    competitiveDesc: 'Gây sát thương chuẩn bằng tổng 12% HP tối đa của mục tiêu trong 5 giây và giảm 60% hiệu quả hồi máu nhận vào. (CD cố định 50s)',
  },
  {
    group: 2600,
    skillBase: 510901,
    name: 'Cường Hóa (Chủ động)',
    shortName: 'Cường Hóa',
    cooldownMs: 60000,
    durationMs: 6000,
    weight: 92,
    competitiveDesc: 'Tăng 20% sát thương gây ra và 20% hiệu quả hồi phục trong 6 giây. (CD cố định 60s)',
  },
  {
    group: 3100,
    skillBase: 511401,
    name: 'Trảm Sát (Chủ động)',
    shortName: 'Trảm Sát',
    cooldownMs: 60000,
    durationMs: 0,
    weight: 91,
    competitiveDesc: 'Gây sát thương chuẩn lên các tank địch trong bán kính 192u bằng 20% lượng HP đã mất của mỗi mục tiêu. (CD cố định 60s)',
  },
  {
    group: 3200,
    skillBase: 511501,
    name: 'Trừng Trị (Chủ động)',
    shortName: 'Trừng Trị',
    cooldownMs: 35000,
    durationMs: 2000,
    weight: 90,
    competitiveDesc: 'Lên tank địch: gây sát thương chuẩn bằng 5% HP tối đa mục tiêu và làm chậm 50% trong 2 giây (giữ nguyên sát thương chuẩn lên quái PvE). (CD cố định 35s)',
  },
  {
    group: 2900,
    skillBase: 510501,
    name: 'Ẩn Thân (Chủ động)',
    shortName: 'Ẩn Thân',
    cooldownMs: 60000,
    durationMs: 5000,
    weight: 89,
    competitiveDesc: 'Tàng hình trong 5 giây; đòn đánh hoặc kỹ năng tấn công sẽ làm lộ diện ngay lập tức. (CD cố định 60s)',
  },
  {
    group: 3000,
    skillBase: 511001,
    name: 'Đột Kích (Chủ động)',
    shortName: 'Đột Kích',
    cooldownMs: 60000,
    durationMs: 0,
    weight: 88,
    competitiveDesc: 'Dịch chuyển tức thời tối đa 288u đến vị trí hợp lệ được chỉ định. (CD cố định 60s)',
  },
  {
    group: 2700,
    skillBase: 511101,
    name: 'Bão Táp (Chủ động)',
    shortName: 'Bão Táp',
    cooldownMs: 55000,
    durationMs: 3000,
    weight: 87,
    competitiveDesc: 'Đẩy lùi địch trong bán kính 240u và làm chậm 40% trong 2 giây; bản thân tăng 40% tốc độ di chuyển trong 3 giây. (CD cố định 55s)',
  },
  {
    group: 2400,
    skillBase: 510801,
    name: 'Suy Nhược (Chủ động)',
    shortName: 'Suy Nhược',
    cooldownMs: 50000,
    durationMs: 3000,
    weight: 86,
    competitiveDesc: 'Trong 3 giây, giảm 30% tấn công, tốc độ đánh và tốc độ di chuyển của mục tiêu; khiến mục tiêu nhận thêm 10% sát thương. (CD cố định 50s)',
  },
  {
    group: 3300,
    skillBase: 511301,
    name: 'Tăng Tốc Nạp (Chủ động)',
    shortName: 'Tăng Tốc Nạp',
    cooldownMs: 60000,
    durationMs: 0,
    weight: 85,
    competitiveDesc: 'Giảm tối đa 10 giây thời gian hồi chiêu còn lại của kỹ năng E (tuân theo giới hạn hồi chiêu toàn cục 45%). (CD cố định 60s)',
  },
]);

export const COMPETITIVE_SUPPLEMENTARY_BY_GROUP = Object.freeze(
  Object.fromEntries(COMPETITIVE_SUPPLEMENTARY_SKILLS.map(entry => [String(entry.group), entry]))
);

export const COMPETITIVE_SUPPLEMENTARY_BY_SKILL_ID = Object.freeze((() => {
  const table = {};
  for (const entry of COMPETITIVE_SUPPLEMENTARY_SKILLS) {
    for (let level = 0; level < 9; level += 1) {
      table[String(entry.skillBase + level)] = entry;
    }
  }
  return table;
})());

// Competitive Balance V1 HUD buff text overrides (applied only in competitive PvP scenes).
export const COMPETITIVE_BUFF_TEXT_OVERRIDES = Object.freeze({
  203: {
    name: 'Đạn Tán Xạ',
    description: '10 đòn đánh thường kế tiếp (tối đa 20s) bắn thêm 2 viên đạn phụ, mỗi viên gây 60% sát thương, không kích hoạt thêm hiệu ứng đòn đánh và không cộng dồn kỹ năng bổ trợ.',
  },
  204: {
    name: 'Đạn Liên Thanh',
    description: '10 đòn đánh thường kế tiếp (tối đa 20s) bắn thêm 1 viên đạn phụ gây 50% sát thương, không kích hoạt thêm hiệu ứng đòn đánh và không cộng dồn kỹ năng bổ trợ.',
  },
  30101: {
    name: 'Giáp Chống Đạn',
    description: 'Giảm 80% sát thương nhận vào từ 3 đòn đánh thường kế tiếp. Nhặt lại làm mới 3 lượt, chết mất.',
  },
  30106: {
    name: 'Tăng Tốc',
    description: 'Tăng 25% tốc độ di chuyển trong 10 giây (tối đa 180% tốc chạy cơ bản). Nhặt lại làm mới thời gian, chết mất.',
  },
  30111: {
    name: 'Cuồng Nộ',
    description: 'Tăng 15% sát thương gây ra trong 8 giây. Nhặt lại làm mới thời gian, chết mất.',
  },
  30112: {
    name: 'Hộ Thể',
    description: 'Giảm 20% sát thương nhận vào trong 8 giây (tối đa 80% giảm sát thương tổng). Nhặt lại làm mới thời gian, chết mất.',
  },
  30113: {
    name: 'Gia Tốc',
    description: 'Giảm 15% thời gian hồi chiêu trong 10 giây (tối đa 45% giảm hồi chiêu tổng). Nhặt lại làm mới thời gian, chết mất.',
  },
  510201: {name: 'Khiên Thép', description: 'Lá chắn hấp thụ sát thương bằng 25% HP tối đa trong 5 giây.'},
  510301: {name: 'Liên Xạ', description: 'Đòn đánh thường bắn 3 phát liên tiếp trong 5 giây (2 phát phụ 50% sát thương, không kích hoạt thêm hiệu ứng).'},
  510401: {name: 'Tán Xạ', description: 'Đòn đánh thường bắn 3 viên tỏa góc trong 5 giây (2 viên phụ 60% sát thương, không kích hoạt thêm hiệu ứng).'},
  510501: {name: 'Ẩn Thân', description: 'Tàng hình tối đa 5 giây; tấn công hoặc dùng kỹ năng gây sát thương sẽ lộ diện.'},
  510610: {name: 'Mất Máu', description: 'Nhận sát thương chuẩn theo HP tối đa và giảm 60% hiệu quả hồi máu trong 5 giây.'},
  510711: {name: 'Tịnh Hóa', description: 'Miễn nhiễm khống chế trong 2 giây.'},
  510720: {name: 'Tịnh Hóa Hộ Thể', description: 'Giảm 30% sát thương kỹ năng nhận vào trong 2 giây.'},
  510841: {name: 'Suy Nhược', description: 'Giảm 30% tấn công, tốc đánh, tốc chạy và nhận thêm 10% sát thương trong 3 giây.'},
  510901: {name: 'Cường Hóa', description: 'Tăng 20% sát thương gây ra và 20% hiệu quả hồi phục trong 6 giây.'},
  511120: {name: 'Bão Táp', description: 'Tăng 40% tốc độ di chuyển trong 3 giây.'},
  511121: {name: 'Bão Táp (Làm Chậm)', description: 'Giảm 40% tốc độ di chuyển trong 2 giây.'},
  511201: {name: 'Kim Cang Bất Hoại', description: 'Hóa tượng miễn nhiễm mọi sát thương trong 3 giây; không thể di chuyển hoặc tấn công.'},
});

export const MAP_PICKUP_SPECS = Object.freeze({
  494: {
    itemId: 494,
    buffId: 30111,
    name: 'Cuồng Nộ',
    shortLabel: 'CUỒNG NỘ',
    subtitle: '+15% ST',
    primaryColor: '#ff5733',
    secondaryColor: '#ffc300',
    ringColor: 0xff5733,
    buffIcon: M10A_ICONS.furyBuff,
    durationMs: 8000,
    effectType: 201,
    typeParam: 4,
    effectValA: 0.15,
    description: 'Tăng 15% sát thương gây ra trong 8 giây; nhặt lại làm mới thời gian, chết mất.',
  },
  495: {
    itemId: 495,
    buffId: 30112,
    name: 'Hộ Thể',
    shortLabel: 'HỘ THỂ',
    subtitle: '-20% ST',
    primaryColor: '#29b6f6',
    secondaryColor: '#b3e5fc',
    ringColor: 0x29b6f6,
    buffIcon: M10A_ICONS.protectionBuff,
    durationMs: 8000,
    effectType: 201,
    typeParam: 20,
    effectValA: -0.20,
    description: 'Giảm 20% sát thương nhận vào trong 8 giây (trong trần 80% giảm sát thương); nhặt lại làm mới thời gian, chết mất.',
  },
  496: {
    itemId: 496,
    buffId: 30113,
    name: 'Gia Tốc',
    shortLabel: 'GIA TỐC',
    subtitle: '15% CDR',
    primaryColor: '#26e689',
    secondaryColor: '#dcff9e',
    ringColor: 0x26e689,
    buffIcon: M10A_ICONS.hasteBuff,
    durationMs: 10000,
    effectType: 201,
    typeParam: 16,
    effectValA: -0.15,
    description: 'Giảm 15% thời gian hồi chiêu trong 10 giây (trong trần 45% CDR); nhặt lại làm mới thời gian, chết mất.',
  },
});

export function isIndomitableBuffId(templateId) {
  const id = Number(templateId);
  return Number.isInteger(id) && id >= 511601 && id <= 511609;
}

export function actorHasIndomitable(actor) {
  if (!actor || actor.dead || actor.removed) return false;
  for (const buff of Object.values(actor.buffs || {})) {
    if (isIndomitableBuffId(buff?.templateId)) return true;
  }
  return false;
}

export function isCompetitivePvpMode({mapId = null, roomType = null, mode = null} = {}) {
  const rt = Number(roomType);
  const mid = Number(mapId);
  if (mode === 'pve_progression' || mode === 'pve' || mode === 'world_boss') return false;
  if (rt === 4 || rt === 7) return false;
  if (Number.isInteger(mid) && mid > 0 && (PVE_SOLO_MAPS.has(mid) || mid === WORLD_BOSS_MAP_ID)) return false;
  return true;
}

export function isCompetitiveSnapshot(snapshot) {
  if (!snapshot) return true;
  const scene = snapshot.play?.scene;
  if (scene) return isCompetitivePvpMode({mapId: scene.mapId, roomType: scene.roomType});
  const room = snapshot.play?.room;
  if (room) return isCompetitivePvpMode({mapId: room.mapId, roomType: room.roomType});
  const flow = snapshot.flow;
  if (flow && (flow.mapId != null || flow.roomType != null)) {
    return isCompetitivePvpMode({mapId: flow.mapId, roomType: flow.roomType});
  }
  const setupMode = snapshot.play?.setup?.mode;
  if (setupMode) return isCompetitivePvpMode({mode: setupMode});
  return true;
}

export function competitiveHudSkillOverride(skillId, state) {
  if (!isCompetitivePvpMode({mapId: state?.mapId, roomType: state?.roomType})) return null;
  const entry = COMPETITIVE_SUPPLEMENTARY_BY_SKILL_ID[String(skillId)];
  if (!entry) return null;
  return {
    skillId: Number(skillId),
    name: entry.name,
    description: entry.competitiveDesc,
    cooldownMs: entry.cooldownMs,
    mpCost: 0,
  };
}

export function competitiveBuffTextOverride(templateId, state) {
  if (!isCompetitivePvpMode({mapId: state?.mapId, roomType: state?.roomType})) return null;
  const id = Number(templateId);
  if (!Number.isInteger(id)) return null;
  if (isIndomitableBuffId(id)) {
    return {
      name: 'Bất Khuất',
      description: 'Giảm 40% mọi sát thương nhận vào (kể cả sát thương chuẩn); hào quang 240u khiến địch xung quanh giảm 20% sát thương gây ra.',
    };
  }
  if (COMPETITIVE_BUFF_TEXT_OVERRIDES[id]) return COMPETITIVE_BUFF_TEXT_OVERRIDES[id];
  // Level 2..9 variants of supplementary active buffs (510202..510209, 510302..510309, etc.)
  if (id >= 510101 && id <= 511509) {
    const baseId = Math.floor(id / 100) * 100 + 1;
    if (COMPETITIVE_BUFF_TEXT_OVERRIDES[baseId]) return COMPETITIVE_BUFF_TEXT_OVERRIDES[baseId];
  }
  return null;
}

function buildIndomitableGuildRows() {
  const entry = COMPETITIVE_SUPPLEMENTARY_BY_GROUP['3400'];
  const merits = [10, 2300, 5200, 9600, 15500, 23000, 32500, 44000, 58000];
  const fees = [0, 7600, 18600, 34000, 55000, 82000, 116000, 158000, 210000];
  return Array.from({length: 9}, (_, idx) => {
    const level = idx + 1;
    const skillId = 511600 + level;
    return {
      nGuildSkillId: INDOMITABLE_GROUP_ID,
      nLevel: level,
      nLevelMax: 9,
      nNeedGuildLevel: level,
      nCharLevelMin: 11,
      nNeedMerit: merits[idx],
      nResearchFee: fees[idx],
      nSkillTpltPveId: skillId,
      nSkillTpltPvpId: skillId,
      nWeight: entry.weight,
      skillType: 2,
      name: entry.name,
      description: entry.pveDesc,
      competitiveDescription: entry.competitiveDesc,
      cooldownMs: entry.cooldownMs,
      icon: M10A_ICONS.indomitableSkill,
    };
  });
}

export function validateM10ACombatOverlay() {
  if (COMPETITIVE_SUPPLEMENTARY_SKILLS.length !== 16) {
    throw new Error('Danh mục kỹ năng bổ trợ M10A phải có đủ 16 kỹ năng.');
  }
  if (INDOMITABLE_SKILL_IDS.length !== 9) {
    throw new Error('Bất Khuất (#16) phải có đủ 9 cấp mẫu (511601..511609).');
  }
  for (const id of [494, 495, 496]) {
    if (!MAP_PICKUP_SPECS[id]?.buffId) {
      throw new Error(`Thiếu cấu hình vật phẩm bản đồ M10A: ${id}.`);
    }
  }
  return true;
}

/**
 * Registers group 3400 in `catalog.guildPresentation` and runtime preload manifests
 * so `guildSceneManifests` accepts `(3400 << 4) | level` on match entry.
 */
export function mergeM10AGuildPresentation(catalog) {
  validateM10ACombatOverlay();
  if (!catalog) return catalog;
  const guild = (catalog.guildPresentation ||= {groups: {}, passivePreload: null});
  guild.groups ||= {};
  const levels = {};
  const castFx = 'zh_CN/swf/skills/fxstart_juntuantongyong.swf';
  const hasCastFx = !!catalog.assets?.[castFx];
  const runtimeSkills = (catalog.dependencyManifests ||= {runtime: {}}).runtime.skill ||= {};
  const runtimeBuffs = catalog.dependencyManifests.runtime.buff ||= {};

  for (let level = 1; level <= 9; level += 1) {
    const skillId = 511600 + level;
    levels[String(level)] = skillId;
    runtimeSkills[String(skillId)] = {
      guildGroup: INDOMITABLE_GROUP_ID,
      skillIds: [skillId],
      buffIds: [skillId],
      logicalResources: hasCastFx ? [castFx] : [],
      missing: [],
    };
    runtimeBuffs[String(skillId)] = {
      logicalResources: [],
      missing: [],
    };
  }
  guild.groups[String(INDOMITABLE_GROUP_ID)] = {active: true, levels};
  return catalog;
}

/**
 * Merges Indomitable (511601..511609), Bão Táp V1 buffs (511120..511121),
 * and Phase 6 map pickups/props/buffs (494..496 / 30111..30113) into battle catalog.
 */
export function mergeM10ABattleCatalog(catalog) {
  validateM10ACombatOverlay();
  if (!catalog) return catalog;
  mergeM10AGuildPresentation(catalog);

  const skills = (catalog.skills ||= {});
  const buffs = (catalog.buffs ||= {});
  const sceneItems = (catalog.sceneItems ||= {});
  const propsTemplate = (catalog.propsTemplate ||= {});
  const runtime = ((catalog.dependencyManifests ||= {}).runtime ||= {});
  runtime.scene ||= {};
  runtime.buff ||= {};

  const indomitableEntry = COMPETITIVE_SUPPLEMENTARY_BY_GROUP['3400'];
  for (let level = 1; level <= 9; level += 1) {
    const id = 511600 + level;
    const key = String(id);
    skills[key] = {
      ...(skills[key] || {}),
      nId: id,
      nLevel: level,
      nType: 2,
      fEffect: id,
      iCoolTime: indomitableEntry.cooldownMs,
      iSkillEffectId: catalog.exhibits?.['1001'] ? 1001 : null,
      exhibitIds: catalog.exhibits?.['1001'] ? [1001] : [],
      isAssist: 1,
      iSelectLimit: 3,
      iStackCount: -1,
      isGuide: false,
      willRemoveByServer: false,
      szName: indomitableEntry.name,
      szDesc: indomitableEntry.competitiveDesc,
      szDesc2: indomitableEntry.competitiveDesc,
      szIconPath1: 'skill_guide_zd_16.svg',
      resources: {
        ...(skills[key]?.resources || {}),
        szIconPath1: M10A_ICONS.indomitableSkill,
      },
    };
    if (catalog.modePresentation?.skillText) {
      catalog.modePresentation.skillText[key] = {
        skillId: id,
        level,
        name: indomitableEntry.name,
        description: indomitableEntry.competitiveDesc,
        cooldownMs: indomitableEntry.cooldownMs,
        mpCost: 0,
      };
    }
    buffs[key] = {
      ...(buffs[key] || {}),
      nBuffId: id,
      iAspect: 1,
      iBuffLayer: 1,
      iPersistTime: indomitableEntry.durationMs,
      iStackCount: 1,
      iUseNum: -1,
      isShow: 1,
      nEffectType: 0,
      nBuffShowType: null,
      szBuffName: 'Bất Khuất',
      szBuffDesc: 'Giảm 40% mọi sát thương nhận vào (kể cả sát thương chuẩn); hào quang 240u khiến địch xung quanh giảm 20% sát thương gây ra.',
      szBuffIcon: 'buff_guide_zd_16.svg',
      szBuffSwf: null,
      hudVisible: true,
      hudHideExistTime: false,
      hudStackCountVisible: false,
      canonicalNativeBuffIds: [id],
      resources: {
        ...(buffs[key]?.resources || {}),
        szBuffIcon: M10A_ICONS.indomitableBuff,
      },
    };
  }

  // Competitive Bão Táp (2700) V1 speed/slow buffs (511120 +40% MS 3s, 511121 -40% slow 2s)
  const stormIcon = catalog.assets?.['zh_CN/icon/buff/buff_guide_zd_11.jpg'] || M10A_ICONS.hasteBuff;
  const stormIconLogicals = catalog.assets?.['zh_CN/icon/buff/buff_guide_zd_11.jpg']
    ? ['zh_CN/icon/buff/buff_guide_zd_11.jpg']
    : [];
  for (const [id, aspect, valA, persistMs, name, desc] of [
    [511120, 1, 0.4, 3000, 'Bão Táp', 'Tăng 40% tốc độ di chuyển trong 3 giây.'],
    [511121, -1, -0.4, 2000, 'Bão Táp (Làm Chậm)', 'Giảm 40% tốc độ di chuyển trong 2 giây.'],
  ]) {
    const key = String(id);
    buffs[key] = {
      ...(buffs[key] || {}),
      nBuffId: id,
      fEffectValA: valA,
      iAspect: aspect,
      iBuffLayer: null,
      iPersistTime: persistMs,
      iStackCount: 1,
      iUseNum: -1,
      iValType: 2,
      isShow: 1,
      nEffectType: 201,
      nTypeParam: 11,
      nBuffShowType: null,
      szBuffName: name,
      szBuffDesc: desc,
      szBuffIcon: 'buff_guide_zd_11.jpg',
      szBuffSwf: null,
      hudVisible: true,
      hudHideExistTime: false,
      hudStackCountVisible: false,
      canonicalNativeBuffIds: [id],
      resources: {szBuffIcon: stormIcon},
    };
    runtime.buff[key] = {logicalResources: stormIconLogicals, missing: []};
  }

  // Phase 6: 3 new map pickups (494..496) in SceneItem_Templet + PropsTemplate_table + BuffTemplate (30111..30113)
  const coverSwf = catalog.assets?.['zh_CN/swf/sceneItem/buff_fx.swf'] || null;
  const coverMp3 = catalog.assets?.['zh_CN/sound/bullet/chuxiandaoju.mp3'] || null;
  const sceneLogicalResources = [
    coverMp3 ? 'zh_CN/sound/bullet/chuxiandaoju.mp3' : null,
    coverSwf ? 'zh_CN/swf/sceneItem/buff_fx.swf' : null,
  ].filter(Boolean);

  for (const spec of Object.values(MAP_PICKUP_SPECS)) {
    const itemKey = String(spec.itemId);
    const buffKey = String(spec.buffId);
    const propRow = {
      nTemplateId: spec.itemId,
      nType: 3,
      iLifeTime: 30000,
      iSelectRange: 60,
      isInheritOwner: 1,
      nEnemyEffectId: spec.buffId,
      nTeamEffectId: spec.buffId,
      szName: spec.name,
    };
    propsTemplate[itemKey] = propRow;
    sceneItems[itemKey] = {
      ...(sceneItems[itemKey] || {}),
      nItemId: spec.itemId,
      isRotateByOwner: null,
      nCampRadius: 24,
      nCoverSwfPlayTime: null,
      szName: spec.name,
      szFileName: `m10a_pickup_${spec.itemId}.procedural`,
      szCoverSwf: coverSwf ? 'buff_fx.swf' : null,
      szCoverEnemySwf: coverSwf ? 'buff_fx.swf' : null,
      szCoverNeutralSwf: coverSwf ? 'buff_fx.swf' : null,
      szCoverMp3: coverMp3 ? 'bullet/chuxiandaoju.mp3' : null,
      m10aProceduralPickup: spec,
      prop: {
        exists: true,
        isEnemyInvisible: false,
        nativeVisibilityFieldPresent: false,
        legacyIInvisibleFieldPresent: false,
        raw: propRow,
      },
      resources: {
        ...(coverSwf ? {
          szCoverSwf: coverSwf,
          szCoverEnemySwf: coverSwf,
          szCoverNeutralSwf: coverSwf,
        } : {}),
        ...(coverMp3 ? {szCoverMp3: coverMp3} : {}),
      },
    };
    runtime.scene[itemKey] = {
      typedIds: {
        skill: [],
        buff: [spec.buffId],
        effect: [],
        prop: [spec.itemId],
        scene: [spec.itemId],
        npc: [],
        arms: [],
        mapNpc: [],
        appearance: [],
        exhibit: [],
      },
      logicalResources: sceneLogicalResources,
      missing: [],
    };
    buffs[buffKey] = {
      ...(buffs[buffKey] || {}),
      nBuffId: spec.buffId,
      fEffectValA: spec.effectValA,
      iAspect: 1,
      iBuffLayer: null,
      iPersistTime: spec.durationMs,
      iStackCount: 1,
      iUseNum: -1,
      iValType: 2,
      isShow: 1,
      nEffectType: spec.effectType,
      nTypeParam: spec.typeParam,
      nBuffShowType: null,
      szBuffName: spec.name,
      szBuffDesc: spec.description,
      szBuffIcon: spec.buffIcon.logical.split('/').pop(),
      szBuffSwf: null,
      hudVisible: true,
      hudHideExistTime: false,
      hudStackCountVisible: false,
      canonicalNativeBuffIds: [spec.buffId],
      resources: {
        szBuffIcon: spec.buffIcon,
      },
    };
    runtime.buff[buffKey] = {
      logicalResources: [],
      missing: [],
    };
  }

  catalog.m10aCombatOverlay = {
    schemaVersion: 1,
    indomitableGroupId: INDOMITABLE_GROUP_ID,
    indomitableSkillIds: INDOMITABLE_SKILL_IDS,
    mapPickupIds: Object.values(MAP_PICKUP_IDS),
    mapBuffIds: Object.values(MAP_BUFF_IDS),
  };
  return catalog;
}

/**
 * Merges Indomitable skill icons and M10A buff icons into RoboHud catalog.
 */
export function mergeM10AHudCatalog(hud) {
  validateM10ACombatOverlay();
  if (!hud) return hud;
  hud.skills ||= {};
  hud.resources ||= {};

  for (const icon of Object.values(M10A_ICONS)) {
    hud.resources[icon.logical] = icon;
  }
  for (const id of INDOMITABLE_SKILL_IDS) {
    hud.skills[String(id)] = {
      ...(hud.skills[String(id)] || {}),
      nId: id,
      szIconPath1: 'skill_guide_zd_16.svg',
      logical: M10A_ICONS.indomitableSkill.logical,
      asset: M10A_ICONS.indomitableSkill,
    };
  }
  return hud;
}

/**
 * Merges Indomitable (#16, group 3400) and competitive Balance V1 descriptions
 * into outside menu catalogs (`ui.account.guildSkills`, `ui.resources`, `ui.hud`).
 */
export function mergeM10AMenuCatalog(ui) {
  validateM10ACombatOverlay();
  if (!ui) return ui;
  mergeM10AHudCatalog(ui.hud);
  if (ui.resources?.set) {
    for (const icon of Object.values(M10A_ICONS)) {
      ui.resources.set(icon.logical, icon);
    }
  }
  if (ui.account) {
    const existing = Array.isArray(ui.account.guildSkills) ? ui.account.guildSkills : [];
    const without3400 = existing.filter(row => Number(row?.nGuildSkillId) !== INDOMITABLE_GROUP_ID);
    const enriched = without3400.map(row => {
      const comp = COMPETITIVE_SUPPLEMENTARY_BY_GROUP[String(row?.nGuildSkillId)];
      return comp
        ? {...row, competitiveDescription: comp.competitiveDesc, competitiveCooldownMs: comp.cooldownMs}
        : row;
    });
    ui.account.guildSkills = [...enriched, ...buildIndomitableGuildRows()];
  }
  return ui;
}
