export const SONGOKU_ID = 10000042;
export const SONGOKU_FORMS = ['base', 'ssj1', 'ssj2', 'ssj3', 'ssj4'];
export const SONGOKU_LABELS = ['Base', 'SSJ1', 'SSJ2', 'SSJ3', 'SSJ4'];

export const SONGOKU_BURST_VISUAL_MS = 480;
export const SONGOKU_BURST_PALETTES = Object.freeze([
  Object.freeze({core: '#efffff', mid: '#75dfff', edge: '#428ffc'}), // Base
  Object.freeze({core: '#fff3ae', mid: '#ffdc36', edge: '#eab222'}), // SSJ1 aura
  Object.freeze({core: '#d3ebff', mid: '#ffe36b', edge: '#8dbdff'}), // SSJ2 aura and blue lightning
  Object.freeze({core: '#fffde0', mid: '#ffe34c', edge: '#f8c328'}), // SSJ3 aura and gold lightning
  Object.freeze({core: '#fff0cf', mid: '#ff982b', edge: '#e94722'}), // SSJ4 orange-red aura
]);
const burstTextures = new Map();

export function songokuBurstPalette(stage) {
  const index = Math.max(0, Math.min(SONGOKU_BURST_PALETTES.length - 1, Math.trunc(Number(stage) || 0)));
  return SONGOKU_BURST_PALETTES[index];
}

export function songokuBurstRadius(kit, stage) {
  return kit?.stages?.[stage]?.burstRadius ?? kit?.burstRadius ?? 168;
}

export function songokuKiBurstTexture(stage) {
  const index = Math.max(0, Math.min(SONGOKU_BURST_PALETTES.length - 1, Math.trunc(Number(stage) || 0)));
  let texture = burstTextures.get(index);
  if (texture || typeof document === 'undefined') return texture || null;
  const palette = SONGOKU_BURST_PALETTES[index];
  const size = 256, center = size / 2, outer = center - 4;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const glow = ctx.createRadialGradient(center, center, 0, center, center, outer);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  glow.addColorStop(0.45, `${palette.core}44`);
  glow.addColorStop(0.76, `${palette.mid}cc`);
  glow.addColorStop(0.90, `${palette.edge}88`);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(center, center, outer, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = palette.mid;
  ctx.shadowColor = palette.edge;
  ctx.shadowBlur = 10;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(center, center, outer - 3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(center, center);
  ctx.globalCompositeOperation = 'lighter';
  const rays = 14;
  for (let i = 0; i < rays; i++) {
    const theta = (i / rays) * Math.PI * 2;
    const inner = i % 2 === 0 ? 18 : 28;
    const tip = i % 2 === 0 ? outer * 0.96 : outer * 0.84;
    const halfSpread = i % 2 === 0 ? 0.11 : 0.075;
    const rayGrad = ctx.createRadialGradient(0, 0, inner, 0, 0, tip);
    rayGrad.addColorStop(0, `${palette.core}00`);
    rayGrad.addColorStop(0.35, `${palette.core}99`);
    rayGrad.addColorStop(0.75, `${palette.mid}aa`);
    rayGrad.addColorStop(1, `${palette.edge}00`);
    ctx.fillStyle = rayGrad;
    ctx.beginPath();
    ctx.moveTo(Math.cos(theta - halfSpread * 0.45) * inner, Math.sin(theta - halfSpread * 0.45) * inner);
    ctx.lineTo(Math.cos(theta - halfSpread) * tip * 0.72, Math.sin(theta - halfSpread) * tip * 0.72);
    ctx.lineTo(Math.cos(theta) * tip, Math.sin(theta) * tip);
    ctx.lineTo(Math.cos(theta + halfSpread) * tip * 0.72, Math.sin(theta + halfSpread) * tip * 0.72);
    ctx.lineTo(Math.cos(theta + halfSpread * 0.45) * inner, Math.sin(theta + halfSpread * 0.45) * inner);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  burstTextures.set(index, canvas);
  return canvas;
}

export class SongokuKiBursts {
  constructor() {
    this.active = [];
  }

  clear() {
    this.active = [];
  }

  receive(caster, stage, origin, now, kit, radius = songokuBurstRadius(kit, stage)) {
    if (!origin) return;
    const form = Math.max(0, Math.min(SONGOKU_BURST_PALETTES.length - 1, Math.trunc(Number(stage) || 0)));
    this.active.push({
      caster,
      stage: form,
      x: Number(origin.x) || 0,
      y: Number(origin.y) || 0,
      radius,
      startedAt: now,
    });
  }

  draw(now, draw) {
    if (!this.active.length) return;
    const next = [];
    for (const cast of this.active) {
      const age = now - cast.startedAt;
      if (age >= SONGOKU_BURST_VISUAL_MS) continue;
      next.push(cast);
      if (age < 0 || !draw) continue;
      const baseRadius = cast.radius;
      const palette = songokuBurstPalette(cast.stage);

      const tOuter = Math.min(1, age / SONGOKU_BURST_VISUAL_MS);
      const easeOuter = 1 - Math.pow(1 - Math.min(1, tOuter / .72), 3);
      const fadeInOuter = Math.min(1, age / 55);
      const fadeOutOuter = Math.max(0, 1 - Math.max(0, tOuter - 0.35) / 0.65);
      draw({
        x: cast.x, y: cast.y,
        radius: baseRadius * (0.28 + 0.72 * easeOuter),
        stage: cast.stage,
        palette,
        alpha: 0.92 * fadeInOuter * fadeOutOuter,
        rotation: age * 0.0014,
      });

      if (age >= 55 && age < 410) {
        const innerSpan = 410 - 55;
        const tInner = Math.min(1, (age - 55) / innerSpan);
        const easeInner = 1 - Math.pow(1 - tInner, 2.5);
        const fadeOutInner = Math.max(0, 1 - Math.max(0, tInner - 0.3) / 0.7);
        draw({
          x: cast.x, y: cast.y,
          radius: baseRadius * (0.20 + 0.66 * easeInner),
          stage: cast.stage,
          palette,
          alpha: 0.62 * fadeOutInner,
          rotation: -age * 0.0018 + 0.4,
        });
      }
    }
    this.active = next;
  }
}

export function songokuEvolutionText(kit, skillId = kit?.evolution) {
  const skill = kit?.skills?.[skillId] || kit?.skills?.[kit?.evolution];
  const passive = kit?.skills?.[316101];
  if (!skill || !passive?.description) return skill;
  return {...skill, description: `${skill.description}\n\nNội tại — ${passive.name}\n${passive.description}`};
}

export function songokuStage(actor) {
  if (Number(actor?.tankId) !== SONGOKU_ID) return 0;
  let stage = 0;
  for (const buff of Object.values(actor.buffs || {})) {
    const form = Number(buff.templateId) - 316310;
    if (form >= 1 && form <= 4 && (buff.durationMs === 0xffffffff || buff.permanent || buff.remainingMs > 86400000)) {
      stage = Math.max(stage, form);
    }
  }
  return stage;
}

export function songokuKiScale(kit, templateId) {
  return kit?.stages[kit.kiTemplates.indexOf(Number(templateId))]?.kiScale ?? 1;
}

export function songokuSkillRange(kit, actor, skill) {
  if (!kit || Number(actor?.tankId) !== kit.tankId || !skill) return skill;
  const form = songokuStage(actor);
  const id = Number(skill.nId);
  const stage = kit.stages[form];
  if (id === kit.kiTemplates?.[0] && stage?.kiRange > 0) {
    return {...skill, iRange: stage.kiRange, iSelectRange: stage.kiRange};
  }
  if (id === kit.burst || id === kit.evolution) {
    const radius = songokuBurstRadius(kit, id === kit.evolution ? Math.min(form + 1, kit.stages.length - 1) : form);
    return {...skill, iRange: radius, iSelectRange: radius};
  }
  if (id !== kit.space) return skill;
  return {
    ...skill,
    iRange: stage.beamRange,
    iSelectRange: stage.beamRange,
    iSRangeParam: stage.beamWidth,
    iReadyTime: stage.chargeMs ?? kit.chargeMs,
  };
}

export function songokuEvolutionStatus(kit, stage, evolutionReady) {
  if (!kit) return '';
  const current = SONGOKU_LABELS[stage];
  const next = kit.stages[stage + 1];
  if (!next) return `${current} · Maximum evolution · R Ki Burst`;
  const mins = Math.floor(next.seconds / 60);
  const secs = String(next.seconds % 60).padStart(2, '0');
  const requirement = `${mins}:${secs} match time`;
  return `${current} → ${SONGOKU_LABELS[stage + 1]} · ${requirement} · R ${evolutionReady ? 'evolve ready' : 'Ki Burst'}`;
}

export function songokuParts(visuals, externalId, stage) {
  return stage > 0 ? visuals?.appearances[externalId]?.[SONGOKU_FORMS[stage]] : null;
}

export function songokuAura(visuals, stage) {
  return stage > 0 ? visuals?.auras[stage - 1] : null;
}

export function songokuMuzzle(visuals, externalId, angle, x, y) {
  const distance = visuals.muzzles[externalId] || 0;
  return {x: x + distance * Math.cos(angle), y: y + distance * Math.sin(angle)};
}

export function songokuBeamFrames(visuals, stage, geometry, age, chargeMs, beamDurationMs = null) {
  const {x, y, endX, endY, width} = geometry;
  const length = Math.hypot(endX - x, endY - y);
  const angle = Math.atan2(endY - y, endX - x);
  const {chargeVisualScale, impactVisualScale} = visuals.stages[stage];
  const placements = [];
  function place(phase, elapsed, ox, oy, sx, sy, stretched = false) {
    const sequence = visuals.beam[phase];
    const frameIndex = Math.floor(elapsed / sequence.frameMs);
    const frame = sequence.frames[frameIndex];
    if (frame) placements.push({
      sequence, frameIndex, x: ox, y: oy, angle,
      scaleX: stretched ? sx / frame.w : sx,
      scaleY: stretched ? sy / frame.h : sy,
    });
  }
  if (age < 0) return placements;
  if (age < chargeMs) {
    const {frames, frameMs} = visuals.beam.charge;
    place('charge', age * frames.length * frameMs / chargeMs, x, y, chargeVisualScale, chargeVisualScale);
  } else {
    const elapsed = age - chargeMs;
    const beamSeq = visuals.beam.beam;
    const impactSeq = visuals.beam.impact;
    const beamCycleMs = Math.max(beamSeq.frameMs, beamSeq.frames.length * beamSeq.frameMs);
    const impactCycleMs = Math.max(impactSeq.frameMs, impactSeq.frames.length * impactSeq.frameMs);
    const beamMs = beamDurationMs ?? beamCycleMs;
    if (elapsed < beamMs) {
      place('beam', elapsed % beamCycleMs, x, y, length, width, true);
      place('impact', elapsed % impactCycleMs, endX, endY, impactVisualScale, impactVisualScale);
    } else {
      place('dissipate', elapsed - beamMs, x, y, length, width, true);
    }
  }
  return placements;
}

export class SongokuBeams {
  constructor() {
    this.byCaster = new Map();
  }

  receive(caster, stage, charge, start, end, now, kit) {
    const geometry = {x: start.x, y: start.y, endX: end.x, endY: end.y, width: kit.stages[stage].beamWidth};
    this.byCaster.set(caster, {stage, charge, geometry, startedAt: now});
  }

  stop(caster) {
    if (this.byCaster.get(caster)?.charge) this.byCaster.delete(caster);
  }

  draw(visuals, kit, now, draw, anchor = null) {
    if (!visuals || !kit) return;
    for (const [caster, cast] of this.byCaster) {
      const stageInfo = kit.stages?.[cast.stage] || {};
      const stageChargeMs = stageInfo.chargeMs ?? kit.chargeMs ?? 650;
      const stageBeamMs = stageInfo.beamMs ?? 800;
      const age = Math.max(0, now - cast.startedAt);
      const phaseAge = cast.charge ? Math.min(stageChargeMs - 1, age) : age;
      let geometry = cast.geometry;
      if (typeof anchor === 'function') {
        const origin = anchor(caster, cast);
        if (origin) {
          const dx = origin.x - geometry.x, dy = origin.y - geometry.y;
          if (dx || dy) geometry = {...geometry, x: origin.x, y: origin.y, endX: geometry.endX + dx, endY: geometry.endY + dy};
        }
      }
      const frames = songokuBeamFrames(
        visuals, cast.stage, geometry, phaseAge,
        cast.charge ? stageChargeMs : 0,
        cast.charge ? null : stageBeamMs,
      );
      if (!frames.length && !cast.charge) this.byCaster.delete(caster);
      for (const item of frames) draw(item);
    }
  }
}
