import {resolveAssetUrl} from '../../core/runtime_paths.ts';
import {GEAR_LABELS, LuffyEffects, luffyGroundRing, luffyIcon, luffyParts, luffyStatus} from '../../rendering/luffy_visuals.js';
import {drawSequence2D} from './sprite_renderer.js';

export function drawLuffyFrame2D(ctx, host, item, x, y, zoom) {
  if (item.radiusX != null) {
    if (item.alpha <= 0) return false;
    const {image, width, height} = luffyGroundRing(item.radiusX, item.radiusY);
    ctx.save();
    ctx.globalAlpha = item.alpha;
    ctx.drawImage(image, x - width * zoom / 2, y - height * zoom / 2, width * zoom, height * zoom);
    ctx.restore();
    return true;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(item.angle);
  ctx.scale(item.scaleX * zoom, item.scaleY * zoom);
  const result = drawSequence2D(ctx, host, item.sequence, item.frameIndex, 0, 0, 0, 1, item.alpha ?? 1);
  ctx.restore();
  return result.drawn;
}

export class LuffyPreview {
  constructor(host) {
    this.host = host;
    this.effects = new LuffyEffects();
    this.control = document.createElement('div');
    this.control.id = 'luffy-preview';
    this.control.hidden = true;
    this.selectGear = document.createElement('select');
    this.selectGear.setAttribute('aria-label', 'Gear của Luffy');
    for (const [index, label] of GEAR_LABELS.entries()) this.selectGear.add(new Option(label, index));
    this.selectGear.addEventListener('change', () => this.changeGear(Number(this.selectGear.value)));
    const cue = document.createElement('select');
    cue.setAttribute('aria-label', 'Hiệu ứng Luffy');
    for (const [role, label] of [['dash', 'E1 · Lướt'], ['punch', 'E2 · Đấm'], ['space', 'Space · Gatling'], ['haki', 'R · Haki']]) {
      cue.add(new Option(label, role));
    }
    const play = document.createElement('button');
    play.type = 'button';
    play.textContent = 'Xem hiệu ứng';
    play.addEventListener('click', () => { this.pending = cue.value; });
    this.icons = document.createElement('span');
    this.control.append(this.selectGear, cue, play, this.icons);
    document.getElementById('appearance-select').after(this.control);
    this.arenaStatus = document.createElement('div');
    this.arenaStatus.className = 'glass-bar';
    this.arenaStatus.hidden = true;
    document.getElementById('controls-practice').append(this.arenaStatus);
  }

  select(detail) {
    const {luffyCombat, luffyV2} = this.host.catalog || {};
    this.kit = Number(detail?.tank?.tankId) === luffyCombat?.tankId ? luffyCombat : null;
    this.art = this.kit && luffyV2;
    this.actor = {tankId: this.kit?.tankId};
    this.control.hidden = !this.art;
    this.changeGear(0, false);
  }

  changeGear(gear, transform = true) {
    this.gear = gear;
    this.selectGear.value = String(gear);
    this.effects.active.clear();
    this.pending = gear && transform ? 'evolution' : null;
    this.hakiUntil = 0;
    this.icons.replaceChildren();
    if (!this.art) return;
    for (const asset of Object.values(this.art.forms[gear])) this.host.requestImage(asset.source);
    for (const [role, asset] of Object.entries(this.art.icons[gear])) {
      if (!asset) continue;
      const icon = document.createElement('img');
      icon.src = resolveAssetUrl(asset.url);
      icon.alt = ({e1: 'E1', e2: 'E2', space: 'Space', rHaki: 'R Haki', rNextGear: 'R Gear', passive: 'Nội tại', basic: 'Đòn đánh thường'})[role];
      icon.width = icon.height = 28;
      this.icons.append(icon);
    }
  }

  parts(externalId) {
    return luffyParts(this.kit, this.art, this.actor, externalId, this.gear);
  }

  practiceSnapshot(snapshot) {
    const {luffyCombat: kit, luffyV2: art} = this.host.catalog || {};
    const player = snapshot.player;
    this.arenaStatus.hidden = !kit || Number(player?.tankId) !== kit.tankId;
    if (this.arenaStatus.hidden) return snapshot;
    const slots = player.slots.map(slot => ({...slot, remainingMs: slot.readyInMs, nextChargeRemainingMs: slot.nextChargeInMs,
      iconUrl: resolveAssetUrl(luffyIcon(kit, art, player, slot.slotKey, slot.skillId)?.url || slot.iconUrl)}));
    const buffs = player.buffs.map(buff => ({...buff,
      expiresAt: buff.permanent ? null : snapshot.timeMs + buff.remainingMs}));
    this.arenaStatus.textContent = luffyStatus(kit, {...player, buffs},
      slots.find(slot => slot.slot === 10), slots.find(slot => slot.slot === 1), snapshot.timeMs);
    return {...snapshot, player: {...player, slots}};
  }

  zoom(x, y, zoom) {
    return this.effects.active.size || this.pending ? Math.min(zoom, (Math.min(x, y) - 16) / 450) : zoom;
  }

  aura(ctx, x, y, zoom, now) {
    const aura = this.art?.forms[this.gear]?.aura;
    if (aura) drawSequence2D(ctx, this.host, aura, Math.floor(now / aura.frameMs) % aura.frames.length, x, y, 0, zoom, .78);
  }

  draw(ctx, x, y, externalId, angle, zoom, now) {
    if (!this.art) return;
    if (this.pending) {
      const role = this.pending, stage = this.kit.stages[this.gear];
      const heading = (angle - 90) * Math.PI / 180;
      const point = distance => ({x: distance * Math.cos(heading), y: distance * Math.sin(heading)});
      const reach = ({dash: stage.dashRange, punch: stage.punchRange, space: stage.channelRange})[role] || 0;
      const attackOrigin = this.gear ? this.kit.muzzle[this.gear] : this.kit.baseMuzzles[externalId] ?? this.kit.muzzle[0];
      const muzzle = ['punch', 'space'].includes(role) ? attackOrigin : 0;
      if (role === 'haki') this.hakiUntil = now + this.kit.hakiMs;
      this.effects.receive(this.kit, this.art, 0, this.kit[role], now, point(muzzle), point(reach),
        {gear: this.gear, hakiGear: now < this.hakiUntil ? this.gear : null});
      this.pending = null;
    }
    this.effects.draw(this.kit, this.art, now, item => {
      drawLuffyFrame2D(ctx, this.host, item, x + item.x * zoom, y + item.y * zoom, zoom);
    });
  }
}
