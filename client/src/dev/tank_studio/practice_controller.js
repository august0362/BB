/**
 * Authoritative Tank Studio Practice Controller backed by BattleArena (Map 7 tank_test).
 * All combat state, damage, cooldowns, charges, buffs, and projectiles come from the
 * server engine; client draws real assets and nativeSkillPreview overlays only.
 */
import { nativeSkillPreview } from '../../rendering/targeting_overlay.js';
import {
  drawBackdrop,
  drawCollisionCircle,
  drawFrame2D,
  drawSequence2D,
  drawTankPart,
  resolveAppearanceParts,
  resolveProjectileSequence,
} from './sprite_renderer.js';
import {drawSongokuFrame2D} from './songoku_preview.js';
import {drawLuffyFrame2D} from './luffy_preview.js';
import {LuffyEffects, luffyAuras, luffyParts, luffyProjectile} from '../../rendering/luffy_visuals.js';
import {SongokuBeams, songokuAura, songokuKiScale, songokuParts, songokuStage} from '../../rendering/songoku_visuals.js';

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
    this.luffyEffects = new LuffyEffects();
    this.lastLuffyEvent = 0;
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
      hitboxes: true,
    };
    this.zoom = 0.85;
    this.lastFireByActor = new Map();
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
      this.keysDown.add(key);
      return;
    }
    if (!this.sessionId || this.paused) return;
    if (key === 'e') {
      e.preventDefault();
      this.castSlot(1);
    } else if (e.code === 'Space') {
      e.preventDefault();
      this.castSlot(2);
    } else if (key === 'r') {
      e.preventDefault();
      this.castSlot(10);
    }
  }

  handleKeyUp(e) {
    this.keysDown.delete(e.key.toLowerCase());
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

  async start(tankDetail, externalId = null) {
    await this.stop();
    this.tankDetail = tankDetail;
    this.paused = false;
    this.lastFireByActor.clear();
    this.songokuBeams.byCaster.clear();
    this.luffyEffects.active.clear();
    this.lastLuffyEvent = 0;
    this.lastSongokuEvent = 0;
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
    const sid = this.sessionId;
    this.sessionId = null;
    this.snapshot = null;
    if (sid) {
      await fetch('/api/dev/tank-studio/practice/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sid }),
      }).catch(() => null);
    }
  }

  startLoop() {
    this.stopLoop();
    this.tickTimer = window.setInterval(() => {
      if (this.paused || !this.sessionId || this.inFlight) return;
      const dir = this.currentMoveDirection();
      if (dir !== 8) {
        this.sendAction({ action: 'move', direction: dir, dtMs: 80 });
      } else {
        this.sendAction({ action: 'step', dtMs: 80 });
      }
    }, 90);
  }

  stopLoop() {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  applySnapshot(snap) {
    this.snapshot = snap;
    const kit = this.host.catalog?.songokuCombat;
    const luffy = this.host.catalog?.luffyCombat, art = this.host.catalog?.luffyV2;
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
      if (luffy && art && ev.seq > this.lastLuffyEvent) {
        this.lastLuffyEvent = ev.seq;
        if (ev.kind === 'cast_interrupted' && ev.skillId === luffy.space) {
          this.luffyEffects.stop(ev.actorId, ev.skillId);
        } else if (ev.kind === 'skill' && ev.luffyGear != null) {
          const [x, y] = ev.start, [endX, endY] = ev.dest;
          this.luffyEffects.receive(luffy, art, ev.ownerId, ev.skillId, ev.timeMs,
            {x, y}, {x: endX, y: endY}, {gear: ev.luffyGear, hakiGear: ev.luffyHaki});
        }
      }
      if (ev.kind === 'fire' && ev.ownerId != null) {
        this.lastFireByActor.set(ev.ownerId, ev.timeMs);
      }
    }
    this.onSnapshot(snap);
  }

  async sendAction(payload) {
    if (!this.sessionId) return null;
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
    return this.sendAction({ action: 'reset' });
  }

  screenToWorld(canvasX, canvasY, width, height) {
    const p = this.snapshot?.player || { x: 1404, y: 1236 };
    const worldX = p.x + (canvasX - width / 2) / this.zoom;
    const worldY = p.y + (canvasY - height / 2) / this.zoom;
    return { x: worldX, y: worldY };
  }

  render(ctx, width, height) {
    drawBackdrop(ctx, width, height, 'neutral');
    const snap = this.snapshot;
    if (!snap) return;

    const catalog = this.host.catalog;
    const p = snap.player;
    const cx = width / 2;
    const cy = height / 2;
    const worldToScreen = (wx, wy) => ({
      x: cx + (wx - p.x) * this.zoom,
      y: cy + (wy - p.y) * this.zoom,
    });

    // Draw Map 7 background if available in loaded battle catalog.
    const mapBg = catalog?.maps?.['7']?.background;
    const bounds = snap.mapBounds || { width: 1800, height: 1512, obstacles: [] };
    const topLeft = worldToScreen(0, 0);
    if (mapBg) {
      const bgImg = this.host.getCachedImage(mapBg);
      if (bgImg) {
        ctx.drawImage(bgImg, topLeft.x, topLeft.y, bounds.width * this.zoom, bounds.height * this.zoom);
      } else {
        this.host.requestImage(mapBg);
      }
    }

    // Playable boundary & grid lines
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(topLeft.x, topLeft.y, bounds.width * this.zoom, bounds.height * this.zoom);

    // Obstacles
    ctx.fillStyle = 'rgba(100, 116, 139, 0.32)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 1;
    for (const rect of bounds.obstacles || []) {
      const [rx, ry, rw, rh] = rect;
      const pt = worldToScreen(rx, ry);
      ctx.fillRect(pt.x, pt.y, rw * this.zoom, rh * this.zoom);
      ctx.strokeRect(pt.x, pt.y, rw * this.zoom, rh * this.zoom);
    }
    ctx.restore();

    // Skill range & AoE preview overlays
    if (this.overlays.skillRange || this.overlays.aoe) {
      const activeSlot = this.hoveredSlot ?? p.slots.find((s) => s.slot !== 0 && s.range > 0)?.slot ?? 0;
      const slotInfo = p.slots.find((s) => s.slot === activeSlot) || p.slots[0];
      if (slotInfo && slotInfo.range > 0) {
        const origin = worldToScreen(p.x, p.y);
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
            { x: p.x, y: p.y },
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

    // Actors
    const aimAngleDeg = (Math.atan2(this.aimWorld.x - p.x, -(this.aimWorld.y - p.y)) * 180) / Math.PI;
    for (const actor of snap.actors || []) {
      const scr = worldToScreen(actor.x, actor.y);
      const alpha = actor.alive ? 1 : 0.35;
      const extId = actor.isSelf ? p.activeExternalId : actor.externalId;
      const stage = songokuStage(actor);
      const evolvedParts = luffyParts(catalog?.luffyCombat, catalog?.luffyV2, actor, extId)
        || songokuParts(catalog?.songokuV2, extId, stage);
      const aura = songokuAura(catalog?.songokuV2, stage);
      const cast = this.songokuBeams.byCaster.get(actor.objectId);
      const beamAim = cast?.charge
        ? Math.atan2(cast.geometry.endY - cast.geometry.y, cast.geometry.endX - cast.geometry.x) * 180 / Math.PI + 90
        : null;
      const parts = evolvedParts || (actor.isSelf
        ? resolveAppearanceParts(catalog, this.tankDetail, extId)
        : resolveAppearanceParts(catalog, null, extId));
      const ang = beamAim ?? (actor.isSelf ? aimAngleDeg : 180);
      const fireAt = this.lastFireByActor.get(actor.objectId);
      const fireAge = fireAt != null ? snap.timeMs - fireAt : null;

      for (const cue of luffyAuras(catalog?.luffyCombat, catalog?.luffyV2, actor, snap.timeMs)) {
        drawSequence2D(ctx, this.host, cue.sequence, cue.index, scr.x, scr.y, 0, this.zoom, alpha * cue.alpha);
      }
      if (parts.body || parts.cannon) {
        drawTankPart(ctx, this.host, parts.body, scr.x, scr.y, ang, snap.timeMs, {
          zoom: this.zoom,
          alpha,
        });
        drawTankPart(ctx, this.host, parts.cannon, scr.x, scr.y, ang, snap.timeMs, {
          fireAgeMs: fireAge,
          zoom: this.zoom,
          alpha,
        });
      } else {
        ctx.save();
        ctx.fillStyle = actor.camp === 1 ? '#38bdf8' : '#f87171';
        ctx.beginPath();
        ctx.arc(scr.x, scr.y, 24 * this.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (aura && actor.alive) {
        const frame = Math.floor(snap.timeMs / aura.frameMs) % aura.frames.length;
        drawSequence2D(ctx, this.host, aura, frame, scr.x, scr.y, 0, this.zoom, alpha, {autoCenter: true});
      }

      if (this.overlays.hitboxes) {
        drawCollisionCircle(ctx, scr.x, scr.y, actor.collisionRadius || 36, this.zoom);
      }

      // Health + shield bar & name
      const barW = 54;
      const barH = 6;
      const bx = scr.x - barW / 2;
      const by = scr.y - 46 * this.zoom;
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
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${actor.name} (${Math.ceil(actor.hp)})`, scr.x, by - 4);
      ctx.restore();
    }

    // Projectiles & trajectories
    for (const proj of snap.projectiles || []) {
      const pScr = worldToScreen(proj.x, proj.y);
      if (this.overlays.projectilePaths) {
        const sScr = worldToScreen(proj.start[0], proj.start[1]);
        const eScr = worldToScreen(proj.end[0], proj.end[1]);
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(sScr.x, sScr.y);
        ctx.lineTo(eScr.x, eScr.y);
        ctx.stroke();
        ctx.restore();
      }
      const seq = resolveProjectileSequence(this.host, catalog, proj.templateId, p.activeExternalId);
      const frame = seq?.frames?.[0];
      const fist = luffyProjectile(catalog?.luffyCombat, catalog?.luffyV2, proj.templateId);
      const drawn = fist ? drawLuffyFrame2D(ctx, this.host, {sequence: fist.sequence, frameIndex: 0,
        angle: Math.atan2(proj.end[0] - proj.start[0], -(proj.end[1] - proj.start[1])),
        scaleX: fist.scaleX, scaleY: 1}, pScr.x, pScr.y, this.zoom)
        : frame ? drawFrame2D(
            ctx,
            this.host,
            frame.asset || seq.asset,
            frame,
            pScr.x,
            pScr.y,
            Math.atan2(proj.end[0] - proj.start[0], -(proj.end[1] - proj.start[1])),
            this.zoom * songokuKiScale(catalog?.songokuCombat, proj.templateId),
          )
        : false;
      if (!drawn) {
        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(pScr.x, pScr.y, 6 * this.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    if (catalog?.luffyV2) this.luffyEffects.draw(catalog.luffyCombat, catalog.luffyV2, snap.timeMs, item => {
      const point = worldToScreen(item.x, item.y);
      drawLuffyFrame2D(ctx, this.host, item, point.x, point.y, this.zoom);
    }, id => snap.actors.find(actor => actor.objectId === id));
    // Aim reticle
    this.songokuBeams.draw(catalog?.songokuV2, catalog?.songokuCombat, snap.timeMs, item => {
      const point = worldToScreen(item.x, item.y);
      drawSongokuFrame2D(ctx, this.host, item, point.x, point.y, this.zoom);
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
