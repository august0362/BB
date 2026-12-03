import {resolveAssetUrl} from '../../core/runtime_paths.ts';
import {
  SONGOKU_ID, SONGOKU_LABELS, songokuAura, songokuBeamFrames, songokuEvolutionStatus,
  songokuKiBurstTexture, songokuMuzzle, songokuParts, songokuStage,
} from '../../rendering/songoku_visuals.js';
import {drawSequence2D} from './sprite_renderer.js';

export function drawSongokuFrame2D(ctx, host, item, x, y, zoom) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(item.angle);
  ctx.scale(item.scaleX * zoom, item.scaleY * zoom);
  drawSequence2D(ctx, host, item.sequence, item.frameIndex, 0, 0);
  ctx.restore();
}

export function drawSongokuBurst2D(ctx, item, x, y, zoom) {
  const image = songokuKiBurstTexture(item.stage);
  if (!image || item.alpha <= 0) return;
  const size = item.radius * 2 * zoom;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = item.alpha;
  ctx.translate(x, y);
  ctx.rotate(item.rotation || 0);
  ctx.drawImage(image, -size / 2, -size / 2, size, size);
  ctx.restore();
}

export class SongokuPreview {
  constructor(host) {
    this.host = host;
    this.stage = 0;
    this.startedAt = null;
    this.control = document.createElement('div');
    this.control.id = 'songoku-preview';
    this.control.hidden = true;
    this.forms = document.createElement('select');
    this.forms.setAttribute('aria-label', 'Saiyan form');
    for (const [stage, label] of SONGOKU_LABELS.entries()) this.forms.add(new Option(label, stage));
    this.forms.addEventListener('change', () => {
      this.stage = Number(this.forms.value);
      this.startedAt = null;
      this.updateIcons();
    });
    const charge = document.createElement('button');
    charge.type = 'button';
    charge.textContent = 'Preview Kamehameha';
    charge.addEventListener('click', () => { this.startedAt = performance.now(); });
    this.icons = document.createElement('span');
    this.control.append(this.forms, charge, this.icons);
    document.getElementById('appearance-select').after(this.control);
    this.arenaStatus = document.createElement('div');
    this.arenaStatus.className = 'glass-bar';
    this.arenaStatus.hidden = true;
    document.getElementById('controls-practice').append(this.arenaStatus);
  }

  select(detail) {
    this.visuals = Number(detail?.tank?.tankId) === SONGOKU_ID ? this.host.catalog?.songokuV2 : null;
    this.stage = 0;
    this.forms.value = '0';
    this.startedAt = null;
    this.control.hidden = !this.visuals;
    this.updateIcons();
    if (this.visuals) {
      for (const sequence of [...this.visuals.auras, ...Object.values(this.visuals.beam)]) {
        this.host.requestImage(sequence.asset);
      }
    }
  }

  updateIcons() {
    this.icons.replaceChildren();
    for (const [slot, asset] of Object.entries(this.visuals?.icons[this.stage] || {})) {
      const icon = document.createElement('img');
      icon.src = resolveAssetUrl(asset.url);
      icon.alt = ({passive: 'Saiyan Rage', e: 'Instant Transmission', space: 'Kamehameha', r: 'Saiyan Evolution'})[slot];
      icon.width = icon.height = 28;
      this.icons.append(icon);
    }
  }

  parts(externalId) {
    return songokuParts(this.visuals, externalId, this.stage);
  }

  practiceSnapshot(snapshot) {
    const {songokuCombat, songokuV2} = this.host.catalog || {};
    const player = snapshot.player;
    const active = songokuCombat && Number(player?.tankId) === SONGOKU_ID;
    this.arenaStatus.hidden = !active;
    if (!active) return snapshot;
    const stage = songokuStage(player);
    const evolution = player.slots.find(slot => slot.slot === 10);
    this.arenaStatus.textContent = songokuEvolutionStatus(songokuCombat, stage,
      player.alive && evolution && evolution.skillId === songokuCombat.evolution && !evolution.sealed && !evolution.readyInMs);
    const icons = songokuV2?.icons[stage];
    if (!icons) return snapshot;
    return {...snapshot, player: {...player, slots: player.slots.map(slot => ({
      ...slot, iconUrl: icons[slot.slotKey] ? resolveAssetUrl(icons[slot.slotKey].url) : slot.iconUrl,
    }))}};
  }

  zoom(x, y, externalId, zoom, now) {
    if (this.startedAt === null) return zoom;
    const {beam, dissipate} = this.visuals.beam;
    const stageInfo = this.host.catalog?.songokuCombat?.stages?.[this.stage];
    const chargeMs = stageInfo?.chargeMs ?? 650;
    const beamMs = stageInfo?.beamMs ?? (beam.frames.length * beam.frameMs);
    if (now - this.startedAt >= chargeMs + beamMs + dissipate.frames.length * dissipate.frameMs) {
      this.startedAt = null;
      return zoom;
    }
    const distance = this.visuals.muzzles[externalId] || 0;
    const range = (stageInfo || this.visuals.stages[this.stage]).beamRange;
    return Math.min(zoom, (Math.min(x, y) - 22) / (range + distance + 100));
  }

  draw(ctx, x, y, externalId, cannonAngle, zoom, now) {
    if (!this.visuals) return;
    const aura = songokuAura(this.visuals, this.stage);
    if (aura) {
      const frame = Math.floor(now / aura.frameMs) % aura.frames.length;
      drawSequence2D(ctx, this.host, aura, frame, x, y, 0, zoom, 1, {autoCenter: true});
    }
    if (this.startedAt === null) return;
    const stageInfo = this.host.catalog?.songokuCombat?.stages?.[this.stage];
    const chargeMs = stageInfo?.chargeMs ?? 650;
    const beamMs = stageInfo?.beamMs ?? (this.visuals.beam.beam.frames.length * this.visuals.beam.beam.frameMs);
    const angle = (cannonAngle - 90) * Math.PI / 180;
    const muzzle = songokuMuzzle(this.visuals, externalId, angle, 0, 0);
    const {beamWidth, beamRange} = stageInfo || this.visuals.stages[this.stage];
    const geometry = {
      ...muzzle, endX: muzzle.x + beamRange * Math.cos(angle),
      endY: muzzle.y + beamRange * Math.sin(angle), width: beamWidth,
    };
    for (const item of songokuBeamFrames(this.visuals, this.stage, geometry, now - this.startedAt, chargeMs, beamMs)) {
      drawSongokuFrame2D(ctx, this.host, item, x + item.x * zoom, y + item.y * zoom, zoom);
    }
  }
}
