/**
 * Authoritative Tank Studio Practice Controller backed by BattleArena (Map 7 tank_test).
 * All combat state, damage, cooldowns, charges, buffs, and projectiles come from the
 * server engine; client renders real assets, skill VFX, buff auras, scene items, floats, and audio.
 */
import {
  NORMAL_TICK_MS,
  angle,
  bulletExhibit,
  exhibitLifecycle,
  resourceSequence,
  timelineSample,
} from '../../rendering/battle_effects.js';
import { nativeHaloSample } from '../../rendering/battle_halo.js';
import {
  NativeEffectClock,
  isNativeEffectMovie,
  nativeEffectSample,
} from '../../rendering/effect_timeline.js';
import {
  sceneItemAllowed,
  sceneItemCoverField,
  sceneItemFrame,
  sceneItemTemplate,
} from '../../rendering/scene_items.js';
import { nativeSkillPreview } from '../../rendering/targeting_overlay.js';
import { distanceFrame, nativeLinkRotation } from '../../rendering/visual_math.js';
import { isNativeSpeedBuff } from '../../resources/loaders/status_presentation.js';
import {
  drawCollisionCircle,
  drawSequence2D,
  drawTankPart,
  resolveAppearanceParts,
  resolveBuffSequence,
  resolveProjectileSequence,
} from './sprite_renderer.js';
import {drawSongokuBurst2D, drawSongokuFrame2D} from './songoku_preview.js';
import {drawLuffyFrame2D} from './luffy_preview.js';
import {LuffyEffects, luffyAuras, luffyParts, luffyProjectile} from '../../rendering/luffy_visuals.js';
import {SongokuBeams, SongokuKiBursts, songokuAura, songokuKiScale, songokuParts, songokuStage} from '../../rendering/songoku_visuals.js';

// Matches DIRECTIONS in battle_runtime.py and MOVE_DIRECTIONS in combat_state.js.
function vectorToDirection(dx, dy) {
  if (dx === 0 && dy === 0) return 8;
  if (dx < 0 && dy < 0) return 0;
  if (dx === 0 && dy < 0) return 1;
  if (dx > 0 && dy < 0) return 2;
  if (dx > 0 && dy === 0) return 3;
  if (dx > 0 && dy > 0) return 4;
  if (dx === 0 && dy > 0) return 5;
  if (dx < 0 && dy > 0) return 6;
  return 7;
}

export class PracticeController {
  constructor(host, callbacks = {}) {
    this.host = host;
    this.songokuBeams = new SongokuBeams();
    this.songokuBursts = new SongokuKiBursts();
    this.luffyEffects = new LuffyEffects();
    this.lastSongokuEvent = 0;
    this.onSnapshot = callbacks.onSnapshot || (() => {});
    this.onError = callbacks.onError || (() => {});
    this.snapshot = null;
    this.sessionId = null;
    this.tankDetail = null;
    this.paused = false;
    this.inFlight = false;
    this.keysDown = new Set();
    this.aimWorld = { x: 1470, y: 996 };
    this.hoveredSlot = null;
    this.overlays = {
      skillRange: true,
      aoe: true,
      projectilePaths: true,
      hitboxes: false,
    };
    this.soundEnabled = true;
    this.zoom = 0.85;
    this.lastFireByActor = new Map();
    this.lastEventSeq = 0;
    this.lastSnapshotWallMs = performance.now();
    this.prevActorPos = new Map();
    this.snapIntervalMs = 80;
    this.mapBgPinnedUrl = null;
    this.activeEffects = [];
    this.floatingNumbers = [];
    this.buffFirstSeen = new Map();
    this.sceneItemFirstSeen = new Map();
    this.linkFrames = new Map();
    this._actorPartsCache = new Map();
    this.effectClock = new NativeEffectClock();
    this.nextEffectId = 0;
    this.tickTimer = null;
    this._onKeyDown = (e) => this.handleKeyDown(e);
    this._onKeyUp = (e) => this.handleKeyUp(e);
  }

  attachKeyboard() {
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  detachKeyboard() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.keysDown.clear();
  }

  handleKeyDown(e) {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    const key = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      const wasEmpty = this.keysDown.size === 0;
      this.keysDown.add(key);
      if (wasEmpty && this.sessionId && !this.paused && !this.inFlight) {
        const dir = this.currentMoveDirection();
        if (dir !== 8) this.sendAction({ action: 'move', direction: dir, dtMs: 80 });
      }
      return;
    }
    if (!this.sessionId || this.paused) return;
    if (key === 'e') {
      e.preventDefault();
      this.castSlot(1);
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (this.snapshot?.player?.tankId === this.host.catalog?.luffyCombat?.tankId && this.host.catalog?.luffyCombat) {
        if (!e.repeat) this.gatlingPress = this.castSlot(2);
      } else {
        this.castSlot(2);
      }
    } else if (key === 'r') {
      e.preventDefault();
      this.castSlot(10);
    }
  }

  handleKeyUp(e) {
    this.keysDown.delete(e.key.toLowerCase());
    if (e.code !== 'Space' || !this.gatlingPress) return;
    const session = this.sessionId;
    const cast = this.gatlingPress;
    this.gatlingPress = null;
    cast.then(snapshot => {
      if (snapshot && session === this.sessionId) this.sendAction({action: 'release_cast', dtMs: 20});
    });
  }

  currentMoveDirection() {
    let dx = 0;
    let dy = 0;
    if (this.keysDown.has('a') || this.keysDown.has('arrowleft')) dx -= 1;
    if (this.keysDown.has('d') || this.keysDown.has('arrowright')) dx += 1;
    if (this.keysDown.has('w') || this.keysDown.has('arrowup')) dy -= 1;
    if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) dy += 1;
    return vectorToDirection(dx, dy);
  }

  async postJson(url, payload) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.message || `Practice API error (${res.status})`);
    }
    return data;
  }

  resetVfxState() {
    this.lastFireByActor.clear();
    this.songokuBeams.byCaster.clear();
    this.songokuBursts.clear();
    this.luffyEffects.active.clear();
    this.lastSongokuEvent = 0;
    this.lastEventSeq = 0;
    this.prevActorPos.clear();
    this.snapIntervalMs = 80;
    this.activeEffects = [];
    this.floatingNumbers = [];
    this.buffFirstSeen.clear();
    this.sceneItemFirstSeen.clear();
    this.linkFrames.clear();
    this._actorPartsCache.clear();
    this.effectClock = new NativeEffectClock();
    this.nextEffectId = 0;
  }

  async start(tankDetail, externalId = null) {
    await this.stop();
    this.tankDetail = tankDetail;
    this.paused = false;
    this.resetVfxState();
    if (!tankDetail?.tank?.practiceSupported) {
      this.onError(tankDetail?.tank?.practiceNote || 'Practice not supported for disabled custom tank.');
      return null;
    }
    try {
      const snap = await this.postJson('/api/dev/tank-studio/practice/create', {
        tankId: tankDetail.tank.tankId,
        externalId: externalId || tankDetail.appearances?.default || null,
        spawnEnemy: true,
        spawnAlly: false,
      });
      this.sessionId = snap.sessionId;
      this.applySnapshot(snap);
      this.aimWorld = { x: snap.player.x + 60, y: snap.player.y - 220 };
      this.startLoop();
      return snap;
    } catch (err) {
      this.onError(err.message);
      return null;
    }
  }

  async stop() {
    this.stopLoop();
    this.gatlingPress = null;
    const sid = this.sessionId;
    this.sessionId = null;
    this.snapshot = null;
    this.resetVfxState();
    if (sid) {
      await fetch('/api/dev/tank-studio/practice/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sid }),
      }).catch(() => null);
    }
  }

  _isCombatBusy() {
    if (this.gatlingPress || this.currentMoveDirection() !== 8) return true;
    if (this.activeEffects.length > 0) return true;
    if (this.songokuBeams.byCaster.size > 0) return true;
    if (this.songokuBursts.active.length > 0) return true;
    const snap = this.snapshot;
    if (!snap) return false;
    if (snap.projectiles?.length > 0) return true;
    if (snap.player?.castPrep) return true;
    if ((snap.player?.slots || []).some((s) => s.readyInMs > 0)) return true;
    return false;
  }

  scheduleNextTick() {
    this.stopLoop();
    if (this.paused || !this.sessionId) return;
    const delayMs = this._isCombatBusy() ? 80 : 200;
    this.tickTimer = window.setTimeout(async () => {
      this.tickTimer = null;
      if (this.paused || !this.sessionId) return;
      if (!this.inFlight) {
        const dir = this.currentMoveDirection();
        const action = dir !== 8 ? {action: 'move', direction: dir, dtMs: 80} : {action: 'step', dtMs: delayMs};
        if (this.gatlingPress) action.gatlingAim = {x: Math.round(this.aimWorld.x), y: Math.round(this.aimWorld.y)};
        await this.sendAction(action);
      } else {
        this.scheduleNextTick();
      }
    }, delayMs);
  }

  startLoop() {
    this.scheduleNextTick();
  }

  stopLoop() {
    if (this.tickTimer !== null) {
      clearTimeout(this.tickTimer);
      this.tickTimer = null;
    }
  }

  spawnVfxResource(resource, x, y, nowWall, options = {}) {
    const catalog = this.host.catalog;
    if (!catalog || !resource || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    this.host.ensureResourceLoaded(resource);
    const seq = resourceSequence(this.host.assets, resource, {
      kind: options.seqKind || 'movie',
      exhibit: options.exhibit || null,
    });
    if (!seq?.frames?.length) return null;
    const item = {
      id: ++this.nextEffectId,
      sequence: seq,
      x,
      y,
      startedAt: nowWall,
      startNormalTick: null,
      normalTicks: 0,
      nativeTimeline: isNativeEffectMovie(seq),
      rotation: options.rotation || 0,
      layer: options.layer || 'above-actors',
      autoCenter: Boolean(options.autoCenter),
      loop: Boolean(options.loop),
      charge: Boolean(options.charge),
      exhibitId: options.exhibitId || null,
      skillId: options.skillId || null,
      casterId: options.casterId || null,
      count: options.count || 0,
    };
    if (seq.derived?.presentationRotation === 'per-instance-random') {
      item.rotation += Math.random() * Math.PI * 2;
    }
    if (item.charge && item.exhibitId != null) {
      this.activeEffects = this.activeEffects.filter(
        (fx) => !(fx.charge && fx.exhibitId === item.exhibitId && fx.casterId === item.casterId),
      );
    } else if (item.loop && item.skillId != null) {
      this.activeEffects = this.activeEffects.filter(
        (fx) => !(fx.loop && fx.skillId === item.skillId && fx.casterId === item.casterId),
      );
    }
    this.activeEffects.push(item);
    if (this.activeEffects.length > 64) {
      let excess = this.activeEffects.length - 64;
      const kept = [];
      for (const fx of this.activeEffects) {
        if (excess > 0 && !fx.loop) {
          excess -= 1;
          continue;
        }
        kept.push(fx);
      }
      if (kept.length > 64) {
        this.activeEffects = kept.slice(kept.length - 64);
      } else {
        this.activeEffects = kept;
      }
    }
    return item;
  }

  _actorPos(snap, actorId) {
    const a = (snap?.actors || []).find((row) => row.objectId === actorId);
    return a ? [a.x, a.y] : null;
  }

  _interpActorPos(actor, nowWall) {
    const prev = this.prevActorPos.get(actor.objectId);
    if (!prev || this.paused) return { x: actor.x, y: actor.y };
    const dist = Math.hypot(actor.x - prev.x, actor.y - prev.y);
    if (dist === 0 || dist > 160) return { x: actor.x, y: actor.y };
    const t = Math.max(0, Math.min(1, (nowWall - this.lastSnapshotWallMs) / Math.max(1, this.snapIntervalMs)));
    return {
      x: prev.x + (actor.x - prev.x) * t,
      y: prev.y + (actor.y - prev.y) * t,
    };
  }

  applySnapshot(snap) {
    const nowWall = performance.now();
    const prevSnap = this.snapshot;
    if (prevSnap?.actors) {
      for (const a of prevSnap.actors) {
        this.prevActorPos.set(a.objectId, this._interpActorPos(a, nowWall));
      }
      this.snapIntervalMs = Math.max(32, Math.min(200, (nowWall - this.lastSnapshotWallMs) || 80));
    } else {
      this.prevActorPos.clear();
      this.snapIntervalMs = 80;
    }
    this.snapshot = snap;
    this.lastSnapshotWallMs = nowWall;
    const catalog = this.host.catalog;

    const kit = this.host.catalog?.songokuCombat;
    const luffy = catalog?.luffyCombat, luffyArt = catalog?.luffyV2;
    for (const ev of snap.events || []) {
      if (kit && ev.skillId === kit.space && ev.seq > this.lastSongokuEvent) {
        this.lastSongokuEvent = ev.seq;
        if (ev.kind === 'cast_interrupted') this.songokuBeams.stop(ev.actorId);
        else if (ev.kind === 'skill' && ev.start && ev.dest && ev.songokuStage != null) {
          const [x, y] = ev.start, [endX, endY] = ev.dest;
          this.songokuBeams.receive(ev.ownerId, ev.songokuStage, ev.ready,
            {x, y}, {x: endX, y: endY}, ev.timeMs, kit);
        }
      }
      const seqNo = ev.seq ?? 0;
      if (seqNo > 0 && seqNo <= this.lastEventSeq) continue;
      if (seqNo > this.lastEventSeq) this.lastEventSeq = seqNo;

      if (ev.kind === 'skill' && kit?.kiSplash?.template === ev.skillId && ev.start) {
        const [x, y] = ev.start;
        this.songokuBursts.receive(ev.ownerId, kit.stages.length - 1, {x, y}, nowWall, kit, kit.kiSplash.radius);
        continue;
      }
      if (kit && ev.kind === 'skill' && (ev.skillId === kit.burst || ev.skillId === kit.evolution)) {
        const [x, y] = ev.start || this._actorPos(snap, ev.ownerId) || [snap.player.x, snap.player.y];
        this.songokuBursts.receive(ev.ownerId, ev.songokuStage ?? 0, {x, y}, nowWall, kit);
        if (ev.skillId === kit.burst) {
          if (this.soundEnabled) this.host.playSound(catalog?.assets?.['zh_CN/sound/bullet/saiyarenbianshen.mp3'], 0.45);
          continue;
        }
      }

      if (luffy && luffyArt && ev.kind === 'cast_interrupted' && ev.skillId === luffy.space) {
        this.luffyEffects.stop(ev.actorId, ev.skillId);
      }
      if (luffy && luffyArt && ev.kind === 'skill' && ev.luffyGear != null) {
        const [x, y] = ev.start, [endX, endY] = ev.dest;
        if (ev.skillId === luffy.gatlingHit || ev.skillId === luffy.punch) {
          if (this.soundEnabled && ev.targetId) {
            this.host.playSound(catalog.assets?.[luffy.punchSound], ev.skillId === luffy.punch ? .65 : .23);
          }
          if (ev.skillId === luffy.gatlingHit) {
            this.luffyEffects.aimGatling(ev.ownerId, luffy.space, ev.timeMs, {x, y}, {x: endX, y: endY},
              luffy.gatlingTracksTargets ? ev.targetId : 0);
            continue;
          }
        }
        if (this.luffyEffects.receive(luffy, luffyArt, ev.ownerId, ev.skillId, ev.timeMs,
          {x, y}, {x: endX, y: endY}, {gear: ev.luffyGear, hakiGear: ev.luffyHaki})) continue;
      }
      if (ev.kind === 'fire') {
        if (ev.ownerId != null) {
          this.lastFireByActor.set(ev.ownerId, nowWall);
        }
        if (catalog) {
          const ex = bulletExhibit(catalog, {
            templateId: ev.templateId,
            casterExternalId: ev.casterExternalId ?? snap.player?.activeExternalId,
          });
          if (ex?.resources) {
            const start = ev.start || this._actorPos(snap, ev.ownerId) || [snap.player.x, snap.player.y];
            const dest = ev.dest || start;
            const lc = exhibitLifecycle(ex);
            this.spawnVfxResource(ex.resources.szFireEffectSwf, start[0], start[1], nowWall, {
              layer: lc.layer,
              rotation: lc.needDirection ? angle(start[0], start[1], dest[0], dest[1]) : 0,
              casterId: ev.ownerId,
            });
            if (this.soundEnabled) this.host.playSound(ex.resources.szFireSound, 0.45);
          }
        }
      } else if (ev.kind === 'skill' && catalog) {
        const skill = catalog.skills?.[String(ev.skillId)];
        if (skill) {
          const isCharge = Boolean(ev.ready);
          const execute = !isCharge && Boolean(skill.iSkillEffectId);
          const exIds = isCharge
            ? [skill.iChargeEffectId]
            : execute
              ? [skill.iSkillEffectId, skill.iSkillEffectId2]
              : [];
          if (execute && skill.iChargeEffectId) {
            this.activeEffects = this.activeEffects.filter(
              (fx) => !(fx.charge && fx.casterId === ev.ownerId && fx.exhibitId === skill.iChargeEffectId),
            );
          }
          const start = ev.start || this._actorPos(snap, ev.ownerId) || [snap.player.x, snap.player.y];
          const dest = ev.dest || start;
          for (const eid of exIds.filter(Boolean)) {
            const ex = catalog.exhibits?.[String(eid)];
            if (!ex?.resources) continue;
            const lc = exhibitLifecycle(ex);
            this.spawnVfxResource(ex.resources.szFireEffectSwf, start[0], start[1], nowWall, {
              exhibitId: eid,
              skillId: ev.skillId,
              casterId: ev.ownerId,
              charge: isCharge,
              loop: !isCharge && Boolean(skill.willRemoveByServer),
              layer: lc.layer,
              autoCenter: false,
              rotation: lc.needDirection ? angle(start[0], start[1], dest[0], dest[1]) : 0,
            });
            this.spawnVfxResource(ex.resources.szExplodeFileName, dest[0], dest[1], nowWall, {
              seqKind: 'explode',
              exhibit: ex,
              exhibitId: eid,
              skillId: ev.skillId,
              casterId: ev.ownerId,
              layer: 'above-actors',
              autoCenter: false,
              rotation: lc.rotateBlow ? angle(start[0], start[1], dest[0], dest[1]) : 0,
            });
            if (this.soundEnabled) this.host.playSound(ex.resources.szFireSound, 0.55);
          }
        }
      } else if (ev.kind === 'cast_interrupted') {
        this.activeEffects = this.activeEffects.filter(
          (fx) => !(fx.loop && fx.casterId === ev.actorId && fx.skillId === ev.skillId),
        );
      } else if (ev.kind === 'impact' && catalog) {
        const ex = bulletExhibit(catalog, {
          templateId: ev.templateId,
          casterExternalId: ev.casterExternalId ?? snap.player?.activeExternalId,
        });
        if (ex?.resources && ev.pos) {
          const lc = exhibitLifecycle(ex);
          const start = ev.start || ev.pos;
          this.spawnVfxResource(ex.resources.szExplodeFileName, ev.pos[0], ev.pos[1], nowWall, {
            seqKind: 'explode',
            exhibit: ex,
            layer: 'above-actors',
            autoCenter: false,
            rotation: lc.rotateBlow ? angle(start[0], start[1], ev.pos[0], ev.pos[1]) : 0,
          });
          if (this.soundEnabled) this.host.playSound(ex.resources.szExplodeSound, 0.45);
        }
      } else if (ev.kind === 'object_removed' && catalog) {
        const tpl = catalog.sceneItems?.[String(ev.templateId)];
        if (tpl?.resources && ev.pos) {
          this.spawnVfxResource(tpl.resources.szRemoveSwf, ev.pos[0], ev.pos[1], nowWall, {
            layer: 'above-actors',
            count: 1,
          });
          if (this.soundEnabled) this.host.playSound(tpl.resources.szRemoveMp3, 0.45);
        }
      } else if (ev.kind === 'buff_add' && catalog) {
        const brow = catalog.buffs?.[String(ev.templateId)];
        if (this.soundEnabled && brow?.resources?.szBuffMp3) {
          this.host.playSound(brow.resources.szBuffMp3, 0.45);
        }
      } else if ((ev.kind === 'damage' || ev.kind === 'heal') && ev.amount > 0) {
        const pos = ev.pos || this._actorPos(snap, ev.targetId);
        if (pos) {
          this.floatingNumbers.push({
            kind: ev.kind,
            amount: Math.round(ev.amount),
            x: pos[0] + (Math.random() - 0.5) * 18,
            y: pos[1] - 28,
            startedAt: nowWall,
          });
        }
      }
    }

    this.onSnapshot(snap);
  }

  async sendAction(payload) {
    if (!this.sessionId) return null;
    this.stopLoop();
    this.inFlight = true;
    try {
      const snap = await this.postJson('/api/dev/tank-studio/practice/action', {
        sessionId: this.sessionId,
        ...payload,
      });
      this.applySnapshot(snap);
      return snap;
    } catch (err) {
      this.onError(err.message);
      return null;
    } finally {
      this.inFlight = false;
      this.scheduleNextTick();
    }
  }

  fireBasic() {
    return this.sendAction({
      action: 'basic',
      x: Math.round(this.aimWorld.x),
      y: Math.round(this.aimWorld.y),
      dtMs: 40,
    });
  }

  castSlot(slot) {
    return this.sendAction({
      action: 'cast',
      slot,
      x: Math.round(this.aimWorld.x),
      y: Math.round(this.aimWorld.y),
      dtMs: 40,
    });
  }

  spawnDummy(camp = 'enemy') {
    const px = this.snapshot?.player?.x ?? 1404;
    const py = this.snapshot?.player?.y ?? 1236;
    const tx = camp === 'ally' ? px - 140 : px + 140;
    const ty = py - 140;
    return this.sendAction({ action: 'spawn_target', camp, x: Math.round(tx), y: Math.round(ty), dtMs: 20 });
  }

  clearDummies() {
    return this.sendAction({ action: 'clear_targets', dtMs: 20 });
  }

  resetSession() {
    this.resetVfxState();
    return this.sendAction({ action: 'reset' });
  }

  _cameraCenter(nowWall = performance.now()) {
    const p = this.snapshot?.player;
    if (!p) return { x: 1404, y: 1236 };
    const selfActor = (this.snapshot.actors || []).find((a) => a.isSelf);
    return selfActor ? this._interpActorPos(selfActor, nowWall) : { x: p.x, y: p.y };
  }

  screenToWorld(canvasX, canvasY, width, height) {
    const cam = this._cameraCenter();
    const worldX = cam.x + (canvasX - width / 2) / this.zoom;
    const worldY = cam.y + (canvasY - height / 2) / this.zoom;
    return { x: worldX, y: worldY };
  }

  _drawEffectsLayer(ctx, layer, nowWall, normalTick, worldToScreen) {
    const remaining = [];
    for (const fx of this.activeEffects) {
      if (fx.layer !== layer) {
        remaining.push(fx);
        continue;
      }
      if (fx.loop && nowWall - fx.startedAt > 15000) continue;
      const seq = fx.sequence;
      if (!seq?.frames?.length) continue;
      let sample;
      let hideAtCompletion = false;
      if (fx.nativeTimeline) {
        if (fx.startNormalTick == null) fx.startNormalTick = normalTick;
        fx.normalTicks = normalTick - fx.startNormalTick;
        sample = nativeEffectSample(seq.frames.length, fx.normalTicks, fx.loop);
        hideAtCompletion = true;
      } else if (fx.count > 0) {
        sample = sceneItemFrame(seq.frames.length, nowWall - fx.startedAt, seq.frameMs || NORMAL_TICK_MS, fx.count);
        hideAtCompletion = true;
      } else {
        sample = timelineSample(seq.frames.length, nowWall - fx.startedAt, seq.frameMs || NORMAL_TICK_MS, fx.loop);
      }
      if (!sample || (hideAtCompletion && sample.complete)) continue;
      const scr = worldToScreen(fx.x, fx.y);
      drawSequence2D(ctx, this.host, seq, sample.index, scr.x, scr.y, fx.rotation, this.zoom, 1, {
        autoCenter: fx.autoCenter,
      });
      if (!sample.complete) remaining.push(fx);
    }
    this.activeEffects = remaining;
  }

  _drawActorBuffs(ctx, actor, pos, snap, scr, bodyAngleDeg, cannonAngleDeg, nowWall, normalTick, bottom, alpha) {
    const catalog = this.host.catalog;
    if (!catalog) return;
    const stage = songokuStage(actor);
    const aura = songokuAura(catalog.songokuV2, stage);
    const seen = new Set();
    for (const buff of actor.buffs || []) {
      if (aura && (buff.templateId === 316310 + stage || [316131, 316132, 316133].includes(buff.templateId))) continue;
      if (seen.has(buff.templateId)) continue;
      seen.add(buff.templateId);
      const resolved = resolveBuffSequence(this.host, catalog, buff.templateId);
      if (!resolved) continue;
      const { sequence, row } = resolved;
      if (isNativeSpeedBuff(row)) continue;
      if (Number(row?.nEffectType) === 61) continue;
      const isBottom = [1, 2].includes(Number(row?.iBuffLayer));
      if (isBottom !== bottom) continue;
      const key = `${actor.objectId}:${buff.templateId}`;
      if (!this.buffFirstSeen.has(key)) {
        let castRotation = 0;
        if (Number(row?.nFollowType) === 4) {
          const caster = (snap.actors || []).find((a) => a.objectId === buff.casterId);
          if (caster) castRotation = angle(caster.x, caster.y, pos.x, pos.y);
        }
        this.buffFirstSeen.set(key, { at: nowWall, castRotation });
      }
      const first = this.buffFirstSeen.get(key);
      const nativeHalo = nativeHaloSample(sequence, first, normalTick);
      const sample = nativeHalo || timelineSample(sequence.frames.length, nowWall - first.at, sequence.frameMs || NORMAL_TICK_MS, true);
      if (!sample) continue;
      let rot = Number(row?.nFollowType) === 1
        ? (bodyAngleDeg * Math.PI) / 180
        : Number(row?.nFollowType) === 2
          ? (cannonAngleDeg * Math.PI) / 180
          : 0;
      if (Number(row?.nFollowType) === 4) rot = first.castRotation;
      drawSequence2D(ctx, this.host, sequence, sample.index, scr.x, scr.y, rot, this.zoom, alpha, { autoCenter: true });
    }
  }

  _drawSceneItems(ctx, snap, nowWall, worldToScreen) {
    const catalog = this.host.catalog;
    if (!catalog || !snap.sceneItems?.length) return;
    const selfCamp = snap.player?.camp ?? 1;
    const liveIds = new Set();
    for (const item of snap.sceneItems) {
      liveIds.add(item.objectId);
      const tpl = sceneItemTemplate(catalog, item);
      if (tpl && !sceneItemAllowed(tpl, item, selfCamp, false)) continue;
      const field = sceneItemCoverField(item, selfCamp, false);
      const res = tpl?.resources?.[field] || tpl?.resources?.szCoverSwf;
      const scr = worldToScreen(item.x, item.y);
      let drawn = false;
      if (res) {
        this.host.ensureResourceLoaded(res);
        const seq = resourceSequence(this.host.assets, res, { kind: 'movie' });
        if (seq?.frames?.length) {
          if (!this.sceneItemFirstSeen.has(item.objectId)) {
            this.sceneItemFirstSeen.set(item.objectId, nowWall);
          }
          const started = this.sceneItemFirstSeen.get(item.objectId);
          const sample = sceneItemFrame(seq.frames.length, nowWall - started, seq.frameMs || NORMAL_TICK_MS, 0);
          if (sample) {
            const out = drawSequence2D(ctx, this.host, seq, sample.index, scr.x, scr.y, 0, this.zoom, 1, {
              autoCenter: true,
            });
            drawn = out.drawn;
          }
        }
      }
      if (!drawn) {
        ctx.save();
        ctx.strokeStyle = item.camp === selfCamp ? 'rgba(56, 189, 248, 0.7)' : 'rgba(248, 113, 113, 0.7)';
        ctx.fillStyle = item.camp === selfCamp ? 'rgba(56, 189, 248, 0.16)' : 'rgba(248, 113, 113, 0.16)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(scr.x, scr.y, (Number(tpl?.nCampRadius) || 24) * this.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    for (const oid of this.sceneItemFirstSeen.keys()) {
      if (!liveIds.has(oid)) this.sceneItemFirstSeen.delete(oid);
    }
  }

  _drawProjectilesLayer(ctx, snap, visServerTime, nowWall, layer, worldToScreen) {
    const catalog = this.host.catalog;
    for (const proj of snap.projectiles || []) {
      const resolved = resolveProjectileSequence(
        this.host,
        catalog,
        proj.templateId,
        proj.casterExternalId ?? snap.player?.activeExternalId,
      );
      const projLayer = resolved?.lifecycle?.layer || 'above-actors';
      if (projLayer !== layer) continue;

      const dur = Math.max(1, proj.finishMs - proj.beginMs);
      const frac = Math.max(0, Math.min(1, (visServerTime - proj.beginMs) / dur));
      const curX = proj.start[0] + (proj.end[0] - proj.start[0]) * frac;
      const curY = proj.start[1] + (proj.end[1] - proj.start[1]) * frac;
      const pScr = worldToScreen(curX, curY);

      if (this.overlays.projectilePaths) {
        const sScr = worldToScreen(proj.start[0], proj.start[1]);
        const eScr = worldToScreen(proj.end[0], proj.end[1]);
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(sScr.x, sScr.y);
        ctx.lineTo(eScr.x, eScr.y);
        ctx.stroke();
        ctx.restore();
      }

      const fist = luffyProjectile(catalog?.luffyCombat, catalog?.luffyV2, proj.templateId);
      let drawn = fist ? drawLuffyFrame2D(ctx, this.host, {sequence: fist.sequence, frameIndex: 0,
        angle: angle(proj.start[0], proj.start[1], proj.end[0], proj.end[1]), scaleX: fist.scaleX, scaleY: 1}, pScr.x, pScr.y, this.zoom) : false;
      const seq = drawn ? null : resolved?.sequence;
      const exhibit = resolved?.exhibit;
      if (seq?.frames?.length) {
        if (Number(exhibit?.nBulletLoopType) === 2) {
          const caster = (snap.actors || []).find((a) => a.objectId === proj.ownerId);
          if (caster && seq.derived?.mode === 'distance-frames') {
            const cScr = worldToScreen(caster.x, caster.y);
            const dist = Math.hypot(curX - caster.x, curY - caster.y);
            const key = `bullet:${proj.id}`;
            const idx = distanceFrame(seq.frames.length, dist, this.linkFrames.get(key) || 0);
            this.linkFrames.set(key, idx);
            const out = drawSequence2D(
              ctx,
              this.host,
              seq,
              idx,
              cScr.x,
              cScr.y,
              nativeLinkRotation({ x: caster.x, y: caster.y }, { x: curX, y: curY }),
              this.zoom,
              1,
            );
            drawn = out.drawn;
          }
        } else {
          let idx = 0;
          if (Number(exhibit?.nBulletLoopType) === 0 && seq.frames.length > 1) {
            idx = Math.min(seq.frames.length - 1, Math.floor(frac * (seq.frames.length - 1)));
          } else {
            const elapsed = Math.max(0, visServerTime - proj.beginMs);
            idx = timelineSample(seq.frames.length, elapsed, seq.frameMs || NORMAL_TICK_MS, true)?.index || 0;
          }
          const rot = angle(proj.start[0], proj.start[1], proj.end[0], proj.end[1]);
          const scale = songokuKiScale(catalog?.songokuCombat, proj.templateId);
          const out = drawSequence2D(ctx, this.host, seq, idx, pScr.x, pScr.y, rot, this.zoom * scale, 1);
          drawn = out.drawn;
        }
      }

      if (!drawn) {
        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(pScr.x, pScr.y, 6 * this.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  _drawLinkBuffs(ctx, snap, worldToScreen) {
    const catalog = this.host.catalog;
    if (!catalog) return;
    const seen = new Set();
    for (const target of snap.actors || []) {
      if (!target.alive) continue;
      for (const buff of target.buffs || []) {
        if (seen.has(buff.instanceId)) continue;
        const row = catalog.buffs?.[String(buff.templateId)];
        if (Number(row?.nEffectType) !== 61) continue;
        seen.add(buff.instanceId);
        const caster = (snap.actors || []).find((a) => a.objectId === buff.casterId);
        if (!caster || !caster.alive) continue;
        const resolved = resolveBuffSequence(this.host, catalog, buff.templateId);
        if (!resolved?.sequence?.frames?.length || resolved.sequence.derived?.mode !== 'distance-frames') continue;
        const seq = resolved.sequence;
        const dist = Math.hypot(target.x - caster.x, target.y - caster.y);
        const key = `buff:${buff.instanceId}`;
        const idx = distanceFrame(seq.frames.length, dist, this.linkFrames.get(key) || 0, Number(row.nReuseA));
        this.linkFrames.set(key, idx);
        const fromScr = worldToScreen(caster.x, caster.y);
        drawSequence2D(
          ctx,
          this.host,
          seq,
          idx,
          fromScr.x,
          fromScr.y,
          angle(caster.x, caster.y, target.x, target.y),
          this.zoom,
          1,
        );
      }
    }
  }

  render(ctx, width, height) {
    ctx.fillStyle = '#0f1722';
    ctx.fillRect(0, 0, width, height);
    const snap = this.snapshot;
    if (!snap) return;

    const nowWall = performance.now();
    const normalTick = this.effectClock.sample(nowWall);
    const visServerTime = snap.timeMs + (this.paused ? 0 : Math.min(80, Math.max(0, nowWall - this.lastSnapshotWallMs)));
    const catalog = this.host.catalog;
    const p = snap.player;
    const cam = this._cameraCenter(nowWall);
    const cx = width / 2;
    const cy = height / 2;
    const worldToScreen = (wx, wy) => ({
      x: cx + (wx - cam.x) * this.zoom,
      y: cy + (wy - cam.y) * this.zoom,
    });

    // Prune stale buffFirstSeen keys no longer active on any actor
    const liveBuffKeys = new Set();
    for (const actor of snap.actors || []) {
      for (const buff of actor.buffs || []) {
        liveBuffKeys.add(`${actor.objectId}:${buff.templateId}`);
      }
    }
    for (const k of this.buffFirstSeen.keys()) {
      if (!liveBuffKeys.has(k)) this.buffFirstSeen.delete(k);
    }

    // 1. Map 7 background (cropped to visible viewport) & tactical bounds
    const mapBg = catalog?.maps?.['7']?.background;
    const bounds = snap.mapBounds || { width: 1800, height: 1512, obstacles: [] };
    const topLeft = worldToScreen(0, 0);
    if (mapBg) {
      if (mapBg.url && this.mapBgPinnedUrl !== mapBg.url) {
        this.mapBgPinnedUrl = mapBg.url;
        this.host.pinPersistentUrl?.(mapBg.url);
      }
      const bgImg = this.host.getCachedImage(mapBg);
      if (bgImg) {
        const imgW = bgImg.naturalWidth || bgImg.width || bounds.width;
        const imgH = bgImg.naturalHeight || bgImg.height || bounds.height;
        const viewLeft = cam.x - cx / this.zoom;
        const viewTop = cam.y - cy / this.zoom;
        const viewRight = cam.x + cx / this.zoom;
        const viewBottom = cam.y + cy / this.zoom;
        const sx = Math.max(0, Math.min(imgW, viewLeft));
        const sy = Math.max(0, Math.min(imgH, viewTop));
        const sx2 = Math.max(0, Math.min(imgW, viewRight));
        const sy2 = Math.max(0, Math.min(imgH, viewBottom));
        const sw = sx2 - sx;
        const sh = sy2 - sy;
        if (sw > 0 && sh > 0) {
          const dst = worldToScreen(sx, sy);
          ctx.drawImage(bgImg, sx, sy, sw, sh, dst.x, dst.y, sw * this.zoom, sh * this.zoom);
        }
      } else {
        this.host.requestImage(mapBg);
      }
    }

    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(topLeft.x, topLeft.y, bounds.width * this.zoom, bounds.height * this.zoom);

    if (this.overlays.hitboxes) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 1;
      for (const rect of bounds.obstacles || []) {
        const [x1, y1, x2, y2] = rect;
        const rw = Math.max(0, x2 - x1);
        const rh = Math.max(0, y2 - y1);
        if (rw === 0 || rh === 0) continue;
        const pt = worldToScreen(x1, y1);
        ctx.fillRect(pt.x, pt.y, rw * this.zoom, rh * this.zoom);
        ctx.strokeRect(pt.x, pt.y, rw * this.zoom, rh * this.zoom);
      }
    }
    ctx.restore();

    // Skill range & AoE preview overlays
    if (this.overlays.skillRange || this.overlays.aoe) {
      const activeSlot = this.hoveredSlot ?? p.slots.find((s) => s.slot !== 0 && s.range > 0)?.slot ?? 0;
      const slotInfo = p.slots.find((s) => s.slot === activeSlot) || p.slots[0];
      if (slotInfo && slotInfo.range > 0) {
        const origin = worldToScreen(cam.x, cam.y);
        if (this.overlays.skillRange) {
          ctx.save();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.arc(origin.x, origin.y, slotInfo.range * this.zoom, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        if (this.overlays.aoe) {
          const preview = nativeSkillPreview(
            {
              iRange: slotInfo.range,
              iSelectRange: slotInfo.selectRange,
              iSRangeType: slotInfo.rangeType,
              iSRangeParam: slotInfo.rangeParam,
              iSType: slotInfo.targetType,
            },
            { x: cam.x, y: cam.y },
            this.aimWorld,
          );
          if (preview?.shape) {
            ctx.save();
            const aimScr = worldToScreen(this.aimWorld.x, this.aimWorld.y);
            ctx.fillStyle = 'rgba(2, 240, 255, 0.22)';
            ctx.strokeStyle = 'rgba(2, 240, 255, 0.65)';
            ctx.lineWidth = 1.5;
            if (preview.shape.kind === 'circle' && preview.shape.radius > 0) {
              ctx.beginPath();
              ctx.arc(aimScr.x, aimScr.y, preview.shape.radius * this.zoom, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            } else {
              ctx.beginPath();
              ctx.moveTo(origin.x, origin.y);
              ctx.lineTo(aimScr.x, aimScr.y);
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }
    }

    // 2. Below-actors projectiles, VFX, and scene items
    const drawLuffy = layer => {
      if (!catalog?.luffyV2) return;
      this.luffyEffects.draw(catalog.luffyCombat, catalog.luffyV2, visServerTime, item => {
        const point = worldToScreen(item.x, item.y);
        drawLuffyFrame2D(ctx, this.host, item, point.x, point.y, this.zoom);
      }, id => snap.actors.find(actor => actor.objectId === id), layer,
      actor => this._interpActorPos(actor, nowWall));
    };
    drawLuffy('below-actors');
    this._drawProjectilesLayer(ctx, snap, visServerTime, nowWall, 'below-actors', worldToScreen);
    this._drawEffectsLayer(ctx, 'below-actors', nowWall, normalTick, worldToScreen);
    this._drawSceneItems(ctx, snap, nowWall, worldToScreen);

    // 3. Actors (bottom buffs -> body + cannon -> top buffs -> HP & buff tags)
    const aimAngleDeg = ((Math.atan2(this.aimWorld.x - cam.x, -(this.aimWorld.y - cam.y)) * 180) / Math.PI + 360) % 360;
    for (const actor of snap.actors || []) {
      const pos = this._interpActorPos(actor, nowWall);
      const scr = worldToScreen(pos.x, pos.y);
      const alpha = actor.alive ? 1 : 0.35;
      const extId = actor.isSelf ? p.activeExternalId : actor.externalId;
      const stage = songokuStage(actor);
      const evolvedParts = luffyParts(catalog?.luffyCombat, catalog?.luffyV2, actor, extId)
        || songokuParts(catalog?.songokuV2, extId, stage);
      const aura = songokuAura(catalog?.songokuV2, stage);
      const cast = this.songokuBeams.byCaster.get(actor.objectId);
      const beamAim = cast
        ? Math.atan2(cast.geometry.endY - cast.geometry.y, cast.geometry.endX - cast.geometry.x) * 180 / Math.PI + 90
        : null;
      const pKey = `${actor.isSelf ? 'self' : actor.objectId}:${extId || 0}:${Boolean(catalog)}`;
      let parts = this._actorPartsCache.get(pKey);
      if (!parts) {
        parts = actor.isSelf
          ? resolveAppearanceParts(catalog, this.tankDetail, extId)
          : resolveAppearanceParts(catalog, null, extId);
        this._actorPartsCache.set(pKey, parts);
      }
      if (evolvedParts) parts = evolvedParts;
      const cannonAng = beamAim ?? (actor.isSelf ? aimAngleDeg : (actor.facingDeg ?? 180));
      const bodyAng = actor.facingDeg ?? cannonAng;
      const fireAt = this.lastFireByActor.get(actor.objectId);
      const fireAge = fireAt != null ? nowWall - fireAt : null;

      if (actor.alive) {
        this._drawActorBuffs(ctx, actor, pos, snap, scr, bodyAng, cannonAng, nowWall, normalTick, true, alpha);
      }

      for (const cue of luffyAuras(catalog?.luffyCombat, catalog?.luffyV2, actor, snap.timeMs)) {
        drawLuffyFrame2D(ctx, this.host, {...cue, frameIndex: cue.index, angle: 0,
          scaleX: 1, scaleY: 1, alpha: alpha * cue.alpha}, scr.x, scr.y, this.zoom);
      }
      if (parts.body || parts.cannon) {
        drawTankPart(ctx, this.host, parts.body, scr.x, scr.y, bodyAng, nowWall, {
          moving: Boolean(actor.moving),
          zoom: this.zoom,
          alpha,
        });
        drawTankPart(ctx, this.host, parts.cannon, scr.x, scr.y, cannonAng, nowWall, {
          fireAgeMs: fireAge,
          zoom: this.zoom,
          alpha,
        });
      } else if (actor.isSummon) {
        const s = Math.max(5, 7 * this.zoom);
        ctx.save();
        ctx.translate(scr.x, scr.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = actor.camp === 1 ? 'rgba(56, 189, 248, 0.35)' : 'rgba(245, 158, 11, 0.32)';
        ctx.strokeStyle = actor.camp === 1 ? 'rgba(56, 189, 248, 0.8)' : 'rgba(245, 158, 11, 0.78)';
        ctx.lineWidth = 1.25;
        ctx.fillRect(-s, -s, s * 2, s * 2);
        ctx.strokeRect(-s, -s, s * 2, s * 2);
        ctx.restore();
      } else {
        ctx.save();
        ctx.fillStyle = actor.camp === 1 ? '#38bdf8' : '#f87171';
        ctx.beginPath();
        ctx.arc(scr.x, scr.y, 20 * this.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (actor.alive) {
        this._drawActorBuffs(ctx, actor, pos, snap, scr, bodyAng, cannonAng, nowWall, normalTick, false, alpha);
      }

      if (aura && actor.alive) {
        const frame = Math.floor(snap.timeMs / aura.frameMs) % aura.frames.length;
        drawSequence2D(ctx, this.host, aura, frame, scr.x, scr.y, 0, this.zoom, alpha, {autoCenter: true});
      }

      if (this.overlays.hitboxes) {
        drawCollisionCircle(ctx, scr.x, scr.y, actor.collisionRadius || 36, this.zoom);
      }

      // Health + shield bar & name (keep destructible NPCs unobtrusive unless hitboxes are on)
      if (!actor.isSummon || this.overlays.hitboxes) {
        const barW = actor.isSummon ? 40 : 54;
        const barH = actor.isSummon ? 4 : 6;
        const bx = scr.x - barW / 2;
        const by = scr.y - (actor.isSummon ? 24 : 46) * this.zoom;
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
        const pct = Math.max(0, Math.min(1, actor.maxHp > 0 ? actor.hp / actor.maxHp : 0));
        ctx.fillStyle = actor.camp === 1 ? '#22c55e' : '#ef4444';
        ctx.fillRect(bx, by, barW * pct, barH);
        if (actor.shield > 0 && actor.maxHp > 0) {
          const spct = Math.min(1, actor.shield / actor.maxHp);
          ctx.fillStyle = '#e2e8f0';
          ctx.fillRect(bx, by + barH - 2, barW * spct, 2);
        }
        if (!actor.isSummon || this.overlays.hitboxes) {
          ctx.fillStyle = '#e2e8f0';
          ctx.font = '11px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${actor.name} (${Math.ceil(actor.hp)})`, scr.x, by - 4);
        }
        ctx.restore();
      }
    }

    // 4. Above-actors projectiles, skill/explode VFX, and link buffs
    this._drawProjectilesLayer(ctx, snap, visServerTime, nowWall, 'above-actors', worldToScreen);
    this._drawEffectsLayer(ctx, 'above-actors', nowWall, normalTick, worldToScreen);
    this._drawLinkBuffs(ctx, snap, worldToScreen);

    // 5. Floating damage & heal numbers
    const nextFloats = [];
    for (const fl of this.floatingNumbers) {
      const age = nowWall - fl.startedAt;
      if (age >= 900) continue;
      nextFloats.push(fl);
      const prog = age / 900;
      const scr = worldToScreen(fl.x, fl.y);
      const fy = scr.y - 34 * prog;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - prog * prog);
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      const label = fl.kind === 'heal' ? `+${fl.amount}` : `-${fl.amount}`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.strokeText(label, scr.x, fy);
      ctx.fillStyle = fl.kind === 'heal' ? '#4ade80' : '#ff6b6b';
      ctx.fillText(label, scr.x, fy);
      ctx.restore();
    }
    this.floatingNumbers = nextFloats;

    drawLuffy('above-actors');
    // 6. Aim reticle
    this.songokuBeams.draw(catalog?.songokuV2, catalog?.songokuCombat, snap.timeMs, item => {
      const point = worldToScreen(item.x, item.y);
      drawSongokuFrame2D(ctx, this.host, item, point.x, point.y, this.zoom);
    });
    this.songokuBursts.draw(nowWall, item => {
      const point = worldToScreen(item.x, item.y);
      drawSongokuBurst2D(ctx, item, point.x, point.y, this.zoom);
    });

    const aimScr = worldToScreen(this.aimWorld.x, this.aimWorld.y);
    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(aimScr.x, aimScr.y, 8, 0, Math.PI * 2);
    ctx.moveTo(aimScr.x - 12, aimScr.y);
    ctx.lineTo(aimScr.x + 12, aimScr.y);
    ctx.moveTo(aimScr.x, aimScr.y - 12);
    ctx.lineTo(aimScr.x, aimScr.y + 12);
    ctx.stroke();
    ctx.restore();
  }
}
