import {visualPosition, activeSupplyDropWarning} from '../gameplay/combat_state.js';
import {worldBossDirectSceneVisual} from '../resources/loaders/world_boss_assets.js';
import {MAP_PICKUP_SPECS} from '../resources/loaders/m10a_combat_overlay.js';

// BattleObjectTool.getObjectType and TankActions.add_object: top six bits are
// the native object kind. A table/template ID alone is not an object kind.
export function sceneItemTemplate(catalog, object) {
  if (!object || (object.objectId >>> 26) !== 4) return null;
  const row = catalog?.sceneItems?.[String(object.templateId)];
  if (row) return row;
  const spec = MAP_PICKUP_SPECS[Number(object.templateId)];
  if (!spec) return null;
  const coverSwf = catalog?.assets?.['zh_CN/swf/sceneItem/buff_fx.swf'] || null;
  return {
    nItemId: spec.itemId,
    nCampRadius: 24,
    m10aProceduralPickup: spec,
    prop: {exists: true, isEnemyInvisible: false, raw: {nTemplateId: spec.itemId, nType: 3, szName: spec.name}},
    resources: coverSwf ? {
      szCoverSwf: coverSwf,
      szCoverEnemySwf: coverSwf,
      szCoverNeutralSwf: coverSwf,
    } : {},
  };
}

export function sceneItemCoverField(object, selfCamp, isLook = false) {
  if (isLook || object.camp === 0) return 'szCoverNeutralSwf';
  return object.camp === selfCamp ? 'szCoverSwf' : 'szCoverEnemySwf';
}

export function sceneItemAllowed(template, object, selfCamp, isLook = false) {
  // ActiveObjectLayer requires the separate gameplay PropTemplet row. Its
  // isEnemyInvisible flag also applies while a dead player watches a teammate.
  return template?.prop?.exists === true
    && (isLook || !template.prop.isEnemyInvisible || object.camp === selfCamp);
}

export function sceneItemRotation(template, object, state, now) {
  if (!Number(template.isRotateByOwner)) return 0;
  let point;
  if (Object.hasOwn(object, 'ownerPositionAtSnapshot')) point = object.ownerPositionAtSnapshot;
  else {
    const owner = state.actors[String(object.ownerId)] || state.objects[String(object.ownerId)];
    point = owner && !owner.removed ? visualPosition(owner, now) : null;
  }
  if (!point) return 0;
  // CMath.getRotation accepts ints and returns int degrees, zero facing north.
  const dx = Math.trunc(object.x) - Math.trunc(point.x);
  const dy = Math.trunc(object.y) - Math.trunc(point.y);
  const degrees = dx === 0 ? (dy < 0 ? 0 : 180)
    : Math.trunc(Math.atan2(dy, dx) * 180 / Math.PI + 90);
  return (degrees + (Number(template.nRotateOffset) || 0)) * Math.PI / 180;
}

export function sceneItemFrame(length, elapsedMs, frameMs, count) {
  if (!(length > 0) || !(frameMs > 0)) return null;
  if (length === 1) return {index: 0, complete: false};
  // CMovieClipLite starts on frame 1, increments on normalTick, and either
  // stops on the last frame or immediately replays frame 1 at that tick.
  const ticks = Math.floor(Math.max(0, elapsedMs) / frameMs), cycle = length - 1;
  const complete = count > 0 && ticks >= cycle * count;
  return {index: complete ? length - 1 : ticks % cycle, complete};
}

export function campEncircleSpec(camp, selfCamp, radius) {
  if (!(radius > 0)) return null;
  const color = camp === 0 ? 16776960 : camp === selfCamp ? 2669294 : 16653067;
  const detail = camp === 0 ? 16776960 : camp === selfCamp ? 8364525 : 15570047;
  const outerRadius = radius + 1.5, fraction = 3 / outerRadius * 2;
  return {radius, outerRadius, color, detail,
    stops: [[0, color, 0], [Math.max(0, 1 - fraction), detail, 0],
      [Math.max(0, 1 - fraction / 2), color, 1], [1, detail, .1]]};
}

function createCanvas2D(width, height) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!context) return null;
  return {canvas, context};
}

function buildProceduralPickupCanvas(spec) {
  const pair = createCanvas2D(64, 64);
  if (!pair) return {width: 64, height: 64};
  const {canvas, context: c} = pair;
  const cx = 32, cy = 30;

  // Outer soft radial glow
  const glow = c.createRadialGradient(cx, cy, 4, cx, cy, 28);
  glow.addColorStop(0, `${spec.primaryColor}cc`);
  glow.addColorStop(0.65, `${spec.primaryColor}44`);
  glow.addColorStop(1, `${spec.primaryColor}00`);
  c.fillStyle = glow;
  c.beginPath();
  c.arc(cx, cy, 28, 0, Math.PI * 2);
  c.fill();

  // Hexagonal crate base
  c.save();
  c.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = -Math.PI / 2 + i * (Math.PI / 3);
    const px = cx + Math.cos(a) * 18;
    const py = cy + Math.sin(a) * 18;
    if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
  }
  c.closePath();
  c.fillStyle = '#0d1b2acc';
  c.fill();
  c.lineWidth = 2.4;
  c.strokeStyle = spec.primaryColor;
  c.stroke();

  // Distinct center emblem per pickup ID
  c.fillStyle = spec.secondaryColor;
  c.strokeStyle = '#ffffff';
  c.lineWidth = 1.3;
  if (spec.itemId === 494) {
    // Fury (494): upward flame / power burst
    c.beginPath();
    c.moveTo(cx, cy - 11);
    c.quadraticCurveTo(cx + 10, cy - 3, cx + 7, cy + 7);
    c.quadraticCurveTo(cx + 3, cy + 12, cx, cy + 11);
    c.quadraticCurveTo(cx - 5, cy + 12, cx - 7, cy + 6);
    c.quadraticCurveTo(cx - 9, cy - 2, cx, cy - 11);
    c.closePath();
    c.fill();
    c.fillStyle = spec.primaryColor;
    c.beginPath();
    c.moveTo(cx, cy - 5);
    c.lineTo(cx + 4, cy + 2);
    c.lineTo(cx + 1.5, cy + 2);
    c.lineTo(cx + 1.5, cy + 8);
    c.lineTo(cx - 1.5, cy + 8);
    c.lineTo(cx - 1.5, cy + 2);
    c.lineTo(cx - 4, cy + 2);
    c.closePath();
    c.fill();
  } else if (spec.itemId === 495) {
    // Protection (495): reinforced bastion shield
    c.beginPath();
    c.moveTo(cx, cy - 11);
    c.lineTo(cx + 9, cy - 7);
    c.lineTo(cx + 8, cy + 3);
    c.quadraticCurveTo(cx + 5, cy + 9, cx, cy + 11);
    c.quadraticCurveTo(cx - 5, cy + 9, cx - 8, cy + 3);
    c.lineTo(cx - 9, cy - 7);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#0a2e46';
    c.beginPath();
    c.arc(cx, cy - 1, 3.6, 0, Math.PI * 2);
    c.fill();
  } else {
    // Haste (496): lightning bolt + chrono arc
    c.beginPath();
    c.moveTo(cx + 3, cy - 11);
    c.lineTo(cx - 7, cy + 1);
    c.lineTo(cx - 1, cy + 1);
    c.lineTo(cx - 3, cy + 11);
    c.lineTo(cx + 7, cy - 1);
    c.lineTo(cx + 1, cy - 1);
    c.closePath();
    c.fill();
  }
  c.restore();

  // Crisp readable mini tag below crate
  c.font = 'bold 9px Tahoma, Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineWidth = 3;
  c.strokeStyle = '#061019';
  c.fillStyle = '#ffffff';
  c.strokeText(spec.subtitle, cx, 55);
  c.fillText(spec.subtitle, cx, 55);
  return canvas;
}

function buildSupplyWarningCanvas(bucketTenths, progressBucket) {
  const size = 128;
  const pair = createCanvas2D(size, size);
  if (!pair) return {width: size, height: size};
  const {canvas, context: c} = pair;
  const cx = size / 2, cy = size / 2;
  const outerR = 46;
  const progress = Math.max(0, Math.min(1, progressBucket / 20));

  // Soft amber ground beacon
  const glow = c.createRadialGradient(cx, cy, 6, cx, cy, outerR + 10);
  glow.addColorStop(0, 'rgba(255, 214, 79, 0.34)');
  glow.addColorStop(0.7, 'rgba(255, 152, 0, 0.18)');
  glow.addColorStop(1, 'rgba(255, 152, 0, 0)');
  c.fillStyle = glow;
  c.beginPath();
  c.arc(cx, cy, outerR + 10, 0, Math.PI * 2);
  c.fill();

  // Dashed outer drop-zone boundary
  c.save();
  c.strokeStyle = '#ffd54f';
  c.lineWidth = 2.5;
  c.setLineDash([8, 5]);
  c.beginPath();
  c.arc(cx, cy, outerR, 0, Math.PI * 2);
  c.stroke();
  c.setLineDash([]);

  // Progress sweep arc
  c.strokeStyle = '#ff6f00';
  c.lineWidth = 3.5;
  c.beginPath();
  c.arc(cx, cy, outerR - 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  c.stroke();

  // Shrinking lock-in ring
  const innerR = Math.max(12, outerR * (1 - progress * 0.65));
  c.strokeStyle = 'rgba(255, 243, 176, 0.85)';
  c.lineWidth = 1.6;
  c.beginPath();
  c.arc(cx, cy, innerR, 0, Math.PI * 2);
  c.stroke();

  // Target crosshairs
  c.strokeStyle = 'rgba(255, 224, 130, 0.9)';
  c.lineWidth = 2;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    c.beginPath();
    c.moveTo(cx + dx * (outerR - 10), cy + dy * (outerR - 10));
    c.lineTo(cx + dx * (outerR + 4), cy + dy * (outerR + 4));
    c.stroke();
  }
  c.restore();

  // Countdown text in center + TIẾP TẾ label
  const secLabel = `${(bucketTenths / 10).toFixed(1)}s`;
  c.font = 'bold 14px Tahoma, Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineWidth = 3.5;
  c.strokeStyle = '#1b0d00';
  c.fillStyle = '#fff3c4';
  c.strokeText(secLabel, cx, cy - 3);
  c.fillText(secLabel, cx, cy - 3);

  c.font = 'bold 10px Tahoma, Arial, sans-serif';
  c.fillStyle = '#ffb74d';
  c.strokeText('TIẾP TẾ', cx, cy + 14);
  c.fillText('TIẾP TẾ', cx, cy + 14);
  return canvas;
}

/** Only displays S1556/snapshot objects and pre-spawn supply drop markers; no collision or gameplay rules. */
export class SceneItemRenderer {
  constructor(store, sequenceFor, onReleaseTexture = null) {
    this.store = store; this.sequenceFor = sequenceFor;
    this.onReleaseTexture = onReleaseTexture;
    this.circleSources = new Map();
    this.pickupSources = new Map();
    this.warningSources = new Map();
    this.reset();
  }

  reset() {
    if (this.onReleaseTexture) {
      for (const tex of this.warningSources.values()) this.onReleaseTexture(tex);
    }
    this.warningSources.clear();
    this.entries = new Map(); this.history = []; this.missing = new Set();
    this.stats = {created: 0, removed: 0, coverDraws: 0, iconDraws: 0, ringDraws: 0, warningDraws: 0};
  }

  circle(spec) {
    const key = `${spec.radius}:${spec.color}:${spec.detail}`;
    if (this.circleSources.has(key)) return this.circleSources.get(key);
    const edge = Math.ceil(spec.outerRadius * 2 + 2);
    const pair = createCanvas2D(edge, edge);
    if (!pair) return {width: edge, height: edge};
    const {canvas, context: c} = pair;
    const center = edge / 2;
    const gradient = c.createRadialGradient(center, center, 0, center, center, spec.outerRadius);
    for (const [at, color, alpha] of spec.stops) {
      gradient.addColorStop(at, `rgba(${color >> 16 & 255},${color >> 8 & 255},${color & 255},${alpha})`);
    }
    c.fillStyle = gradient; c.beginPath(); c.arc(center, center, spec.outerRadius, 0, Math.PI * 2); c.fill();
    this.circleSources.set(key, canvas); return canvas;
  }

  proceduralPickup(spec) {
    if (!spec) return null;
    const key = String(spec.itemId);
    if (!this.pickupSources.has(key)) {
      this.pickupSources.set(key, buildProceduralPickupCanvas(spec));
    }
    return this.pickupSources.get(key);
  }

  supplyWarningCanvas(warning) {
    const tenths = Math.max(1, Math.min(99, Math.ceil(warning.remainingSeconds * 10)));
    const progBucket = Math.max(0, Math.min(20, Math.round(warning.progress * 20)));
    const key = `${tenths}:${progBucket}`;
    if (!this.warningSources.has(key)) {
      if (this.warningSources.size >= 24) {
        const oldestKey = this.warningSources.keys().next().value;
        const oldest = this.warningSources.get(oldestKey);
        if (oldest && this.onReleaseTexture) this.onReleaseTexture(oldest);
        this.warningSources.delete(oldestKey);
      }
      this.warningSources.set(key, buildSupplyWarningCanvas(tenths, progBucket));
    }
    return this.warningSources.get(key);
  }

  drawSupplyDropWarning(state, now, {isVisible, drawCircle}) {
    const warning = activeSupplyDropWarning(state, now);
    if (!warning || !Number.isFinite(warning.x) || !Number.isFinite(warning.y)) return false;
    if (!isVisible(warning.x, warning.y, 68)) return false;
    const source = this.supplyWarningCanvas(warning);
    drawCircle(source, warning.x, warning.y);
    this.stats.warningDraws += 1;
    return true;
  }

  draw(state, now, {isVisible, drawSequence, drawCircle}) {
    this.drawSupplyDropWarning(state, now, {isVisible, drawCircle});
    const catalog = this.store.catalog, selfCamp = state.actors[String(state.selfObjectId)]?.camp;
    const live = new Set();
    for (const object of Object.values(state.objects)) {
      if (object.removed || (object.objectId >>> 26) !== 4) continue;
      const template = sceneItemTemplate(catalog, object);
      if (!template) {
        if (!this.missing.has(object.templateId)) {
          this.missing.add(object.templateId); this.store.recordMissing(`sceneItem:${object.templateId}`, 'binding_absent');
        }
        continue;
      }
      if (!sceneItemAllowed(template, object, selfCamp)
          && !worldBossDirectSceneVisual(catalog,template,object,state)) {
        if (template.prop?.exists !== true && !this.missing.has(object.templateId)) {
          this.missing.add(object.templateId);
          this.store.recordMissing(`sceneItem:${object.templateId}`, 'native_prop_row_absent');
        }
        continue;
      }
      live.add(object.objectId);
      let entry = this.entries.get(object.objectId);
      if (!entry || entry.lifeEpoch !== object.lifeEpoch) {
        const coverField = sceneItemCoverField(object, selfCamp);
        const proceduralSpec = template.m10aProceduralPickup || MAP_PICKUP_SPECS[Number(object.templateId)] || null;
        entry = {objectId: object.objectId, templateId: object.templateId, lifeEpoch: object.lifeEpoch,
          coverField, coverLogical: template.resources?.[coverField]?.logical || null,
          rotation: sceneItemRotation(template, object, state, now),
          playCount: Math.max(0, Number(template.nCoverSwfPlayTime) || 0),
          startedAt: object.lastSnapshotAt ?? now, visible: null, lastFrame: null,
          drawnFrames: 0, coverFramesDrawn: 0, iconFramesDrawn: 0, ringFramesDrawn: 0,
          cover: this.sequenceFor(template.resources?.[coverField]),
          icon: this.sequenceFor(template.resources?.szFileName),
          proceduralIcon: proceduralSpec ? this.proceduralPickup(proceduralSpec) : null,
          ring: campEncircleSpec(object.camp, selfCamp, Number(template.nCampRadius))};
        this.entries.set(object.objectId, entry); this.stats.created += 1;
      }
      const visible = isVisible(object.x, object.y, 40);
      // SceneItemView stops offscreen and replays its declared count on reentry.
      if (visible && entry.visible === false) entry.startedAt = now;
      entry.visible = visible;
      if (!visible) continue;
      let drawn = false;
      if (entry.ring) {
        drawCircle(this.circle(entry.ring), object.x, object.y);
        entry.ringFramesDrawn += 1; this.stats.ringDraws += 1; drawn = true;
      }
      if (entry.proceduralIcon) {
        drawCircle(entry.proceduralIcon, object.x, object.y);
        entry.iconFramesDrawn += 1; this.stats.iconDraws += 1; drawn = true;
      } else if (entry.icon && drawSequence(entry.icon, 0, object.x, object.y, entry.rotation, 1)) {
        entry.iconFramesDrawn += 1; this.stats.iconDraws += 1; drawn = true;
      }
      if (entry.cover) {
        const sample = sceneItemFrame(entry.cover.frames.length, now - entry.startedAt,
          entry.cover.frameMs, entry.playCount);
        if (drawSequence(entry.cover, sample.index, object.x, object.y, entry.rotation, 1, {autoCenter: true})) {
          entry.lastFrame = sample.index; entry.coverFramesDrawn += 1;
          this.stats.coverDraws += 1; drawn = true;
        }
      }
      if (drawn) entry.drawnFrames += 1;
    }
    for (const [id, entry] of this.entries) {
      if (live.has(id)) continue;
      this.history.push({...this.describe(entry), removedAt: now});
      if (this.history.length > 100) this.history.shift();
      this.entries.delete(id); this.stats.removed += 1;
    }
  }

  describe({cover, icon, proceduralIcon, ring, ...entry}) {
    return {...entry, campRadius: ring?.radius || 0, coverFrameCount: cover?.frames.length || 0,
      hasProceduralIcon: !!proceduralIcon};
  }

  snapshot() {
    return {active: [...this.entries.values()].map(entry => this.describe(entry)),
      history: structuredClone(this.history), stats: {...this.stats}};
  }
}
