import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Allow Node ESM tests to import Vite modules that include CSS imports.
registerHooks({
  load(url, context, nextLoad) {
    if (/\.css(?:$|\?)/i.test(url)) {
      return { format: 'module', shortCircuit: true, source: 'export default "";' };
    }
    return nextLoad(url, context);
  },
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function createFake2dContext() {
  const calls = [];
  const gradient = { addColorStop() {} };
  return {
    calls,
    save() { calls.push('save'); },
    restore() { calls.push('restore'); },
    translate() {},
    scale() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() { calls.push('arc'); },
    quadraticCurveTo() {},
    bezierCurveTo() {},
    fill() { calls.push('fill'); },
    stroke() { calls.push('stroke'); },
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    setLineDash() {},
    fillText(text) { calls.push(`text:${text}`); },
    strokeText() {},
    drawImage() { calls.push('drawImage'); },
    createRadialGradient() { return gradient; },
    createLinearGradient() { return gradient; },
    measureText(t) { return { width: String(t || '').length * 7 }; },
  };
}

function createFakeElement(tag) {
  const ctx = createFake2dContext();
  return {
    tagName: String(tag).toUpperCase(),
    width: 64,
    height: 64,
    style: {},
    dataset: {},
    classList: { add() {}, remove() {}, contains() { return false; } },
    getContext() { return ctx; },
    _ctx: ctx,
  };
}

globalThis.document = {
  baseURI: 'http://127.0.0.1:18083/html5/',
  hidden: false,
  createElement: createFakeElement,
  addEventListener() {},
  removeEventListener() {},
};
globalThis.location = new URL(globalThis.document.baseURI);
globalThis.window = {
  location: globalThis.location,
  addEventListener() {},
  removeEventListener() {},
};

// ------------------------------------------------------------------
// 1. M10A Sidecar Combat Overlay (Phase 5 + Phase 6)
// ------------------------------------------------------------------
const overlay = await import('../client/src/resources/loaders/m10a_combat_overlay.js');

assert.equal(overlay.INDOMITABLE_GROUP_ID, 3400);
assert.equal(overlay.INDOMITABLE_SKILL_IDS.length, 9);
assert.equal(overlay.INDOMITABLE_SKILL_IDS[0], 511601);
assert.equal(overlay.INDOMITABLE_SKILL_IDS[8], 511609);
assert.equal(overlay.INDOMITABLE_RADIUS_UNITS, 240);
assert.deepEqual(overlay.MAP_PICKUP_IDS, { FURY: 494, PROTECTION: 495, HASTE: 496 });
assert.deepEqual(overlay.MAP_BUFF_IDS, { FURY: 30111, PROTECTION: 30112, HASTE: 30113 });

// Verify all 16 supplementary skills (1100..3400)
const expectedGroups = [
  1100, 1500, 1800, 1900, 2000, 2300, 2400, 2600,
  2700, 2750, 2900, 3000, 3100, 3200, 3300, 3400,
];
assert.equal(overlay.COMPETITIVE_SUPPLEMENTARY_SKILLS.length, 16);
for (const grp of expectedGroups) {
  const entry = overlay.COMPETITIVE_SUPPLEMENTARY_BY_GROUP[grp];
  assert.ok(entry, `Missing supplementary skill group ${grp}`);
  assert.ok(entry.cooldownMs >= 35_000 && entry.cooldownMs <= 90_000, `Unexpected CD for ${grp}`);
  assert.ok(entry.name && entry.competitiveDesc, `Missing tooltip text for ${grp}`);
}
assert.equal(overlay.COMPETITIVE_SUPPLEMENTARY_BY_GROUP[3400].cooldownMs, 60_000);
assert.equal(overlay.isIndomitableBuffId(511601), true);
assert.equal(overlay.isIndomitableBuffId(511609), true);
assert.equal(overlay.isIndomitableBuffId(30111), false);

// Merge into battle / HUD / menu / guild catalogs
const battleCat = { sceneItems: {}, propsTemplate: {}, buffs: {}, guildSkills: {}, guildSceneManifests: {}, skills: {} };
overlay.mergeM10ABattleCatalog(battleCat);
for (const pid of [494, 495, 496]) {
  assert.ok(battleCat.sceneItems[pid], `Missing battleCat.sceneItems[${pid}]`);
  assert.equal(battleCat.sceneItems[pid].prop?.exists, true);
  assert.ok(battleCat.propsTemplate[pid], `Missing battleCat.propsTemplate[${pid}]`);
}
for (const bid of [30111, 30112, 30113, 511120, 511121, 511601, 511609]) {
  assert.ok(battleCat.buffs[bid], `Missing battleCat.buffs[${bid}]`);
}

const hudCat = { skills: {}, resources: {} };
overlay.mergeM10AHudCatalog(hudCat);
assert.ok(hudCat.skills[511601], 'Missing Indomitable skill 511601 in HUD catalog');
assert.ok(Object.keys(hudCat.resources).length >= 4, 'Expected Indomitable & map buff icon resources in HUD catalog');

const guildPres = {};
overlay.mergeM10AGuildPresentation(guildPres);
assert.ok(guildPres.guildPresentation, 'Expected guildPresentation overlay');
assert.ok(guildPres.dependencyManifests, 'Expected dependencyManifests overlay');

// ------------------------------------------------------------------
// 2. Phase 3 Competitive Crystals UI (30 slots, 14 types, Lv1-3)
// ------------------------------------------------------------------
const crystals = await import('../client/src/features/crystals/competitive_crystals.js');

assert.equal(crystals.COMPETITIVE_CRYSTAL_CONFIG.unlockedSlots, 30);
assert.deepEqual(crystals.COMPETITIVE_CRYSTAL_CONFIG.slotsPerColor, { 2: 10, 3: 10, 4: 10 });
assert.equal(crystals.COMPETITIVE_CRYSTAL_CONFIG.types.length, 14);
assert.equal(crystals.COMPETITIVE_CRYSTAL_CONFIG.minLevel, 1);
assert.equal(crystals.COMPETITIVE_CRYSTAL_CONFIG.maxLevel, 3);
assert.equal(crystals.COMPETITIVE_CRYSTAL_CONFIG.deterministicUpgrades, true);
assert.equal(crystals.COMPETITIVE_CRYSTAL_CONFIG.upgradeFailureRate, 0);
assert.equal(crystals.COMPETITIVE_CRYSTAL_CONFIG.gachaRequired, false);

for (const ctype of crystals.COMPETITIVE_CRYSTAL_CONFIG.types) {
  const v1 = crystals.competitiveAttrValue(ctype.id, 1);
  const v2 = crystals.competitiveAttrValue(ctype.id, 2);
  const v3 = crystals.competitiveAttrValue(ctype.id, 3);
  assert.ok(Math.abs(v1.value - v3.value * 0.6) < 1e-5, `Lv1 scaling mismatch for ${ctype.id}`);
  assert.ok(Math.abs(v2.value - v3.value * 0.8) < 1e-5, `Lv2 scaling mismatch for ${ctype.id}`);
}

const pveState = { boards: { 1: { id: 1, name: 'PvE 1', items: [5650101] } } };
const compState = crystals.createCompetitiveCrystalState({ containers: { 10: { items: [] } } }, pveState);
assert.equal(Object.keys(compState.levels).length, 14);
assert.equal(compState.levels.red_phys_atk, 3); // migrated from Lv5 item 5650101
assert.equal(compState.levels.blue_cdr, 1);
// PvE state untouched
assert.deepEqual(pveState.boards[1].items, [5650101]);

// Deterministic upgrade Lv1 -> Lv2 -> Lv3 (pure state update)
const up1 = crystals.upgradeCompetitiveCrystal(compState, 'blue_cdr', { silver: 1000 });
assert.equal(up1.ok, true);
assert.equal(up1.nextLevel, 2);
assert.equal(up1.state.levels.blue_cdr, 2);
const up2 = crystals.upgradeCompetitiveCrystal(up1.state, 'blue_cdr', { silver: 1000 });
assert.equal(up2.ok, true);
assert.equal(up2.nextLevel, 3);
assert.equal(up2.state.levels.blue_cdr, 3);

// ------------------------------------------------------------------
// 3. Phase 6 5s Supply Drop Warning Parser & SceneItemRenderer Helpers
// ------------------------------------------------------------------
const combatStateMod = await import('../client/src/gameplay/combat_state.js');
const sceneItemsMod = await import('../client/src/rendering/scene_items.js');

const state = combatStateMod.createCombatState(
  { sceneId: 101, mapId: 14, roomType: 1 },
  1,
  10_000,
);

// Feed S1501 (requestId=0, errorId=3996) warning packet
combatStateMod.applyCombatPacket(
  state,
  {
    type: 'systemError',
    requestId: 0,
    errorId: 3996,
    params: ['Tiếp tế sắp rơi sau 5 giây! [1404,924]'],
  },
  10_000,
);
const warn = combatStateMod.activeSupplyDropWarning(state, 12_000);
assert.ok(warn, 'Expected activeSupplyDropWarning after S1501(0, 3996)');
assert.equal(warn.x, 1404);
assert.equal(warn.y, 924);
assert.ok(warn.remainingMs > 0 && warn.remainingMs <= 5000);

// Control flags for Indomitable and Map Buffs must NOT lock movement or attacks
for (const bid of [511601, 511609, 30111, 30112, 30113]) {
  const actorStub = { hp: 3000, dead: false, removed: false, buffs: { 1: { templateId: bid } } };
  const flags = combatStateMod.nativeControlFlags(actorStub, battleCat.buffs, 12_000);
  assert.equal(Boolean(flags.movementBlocked), false, `Buff ${bid} must not lock movement`);
  assert.equal(Boolean(flags.attackBlocked), false, `Buff ${bid} must not lock attack`);
}

// SceneItemRenderer renders procedural pickup icons for 494/495/496 & warning reticle without throwing
const renderer = new sceneItemsMod.SceneItemRenderer({ catalog: battleCat });
const drawnWarnings = [];
const drew = renderer.drawSupplyDropWarning(state, 12_000, {
  isVisible: () => true,
  drawCircle: (source, x, y) => drawnWarnings.push({ source, x, y }),
});
assert.equal(drew, true, 'Expected drawSupplyDropWarning to return true');
assert.equal(drawnWarnings.length, 1);
assert.equal(drawnWarnings[0].x, 1404);
assert.equal(drawnWarnings[0].y, 924);

// ------------------------------------------------------------------
// 4. Phase 2 Cosmetic-Only PvP Skin Notice in Selection & Garage UI
// ------------------------------------------------------------------
const selInfoSrc = fs.readFileSync(
  path.join(ROOT, 'client', 'src', 'features', 'rooms', 'selection_info.js'),
  'utf8',
);
const garageSrc = fs.readFileSync(
  path.join(ROOT, 'client', 'src', 'features', 'garage', 'garage.js'),
  'utf8',
);
assert.match(selInfoSrc, /ngoại hình|chỉ mang tính thẩm mỹ|thẩm mỹ/i, 'Expected cosmetic-only PvP skin notice in selection_info.js');
assert.match(garageSrc, /ngoại hình|chỉ mang tính thẩm mỹ|thẩm mỹ/i, 'Expected cosmetic-only PvP skin notice in garage.js');

console.log('ALL_M10A_FRONTEND_NODE_TESTS_OK');
