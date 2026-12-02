export const SONGOKU_ID = 10000042;
export const SONGOKU_FORMS = ['base', 'ssj1', 'ssj2', 'ssj3', 'ssj4'];
export const SONGOKU_LABELS = ['Base', 'SSJ1', 'SSJ2', 'SSJ3', 'SSJ4'];

export function songokuEvolutionText(kit) {
  const evolution = kit.skills[kit.evolution];
  const passive = kit.skills[316101];
  if (!evolution || !passive?.description) return evolution;
  return {...evolution, description: `${evolution.description}\n\nNội tại — ${passive.name}\n${passive.description}`};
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
  if (!kit || Number(actor.tankId) !== kit.tankId || Number(skill?.nId) !== kit.space) return skill;
  const stage = kit.stages[songokuStage(actor)];
  return {...skill, iRange: stage.beamRange, iSelectRange: stage.beamRange, iSRangeParam: stage.beamWidth};
}

export function songokuEvolutionStatus(kit, stage, mapId, availability) {
  if (!kit) return '';
  const current = SONGOKU_LABELS[stage];
  const next = kit.stages[stage + 1];
  if (!next) return `${current} · Maximum evolution`;
  const requirement = [12, 14, 50, 169].includes(Number(mapId))
    ? `battle level ${next.level}` : `${next.seconds / 60}:00 match time`;
  return `${current} → ${SONGOKU_LABELS[stage + 1]} · ${requirement} · R ${availability ? 'ready' : 'locked'}`;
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

export function songokuBeamFrames(visuals, stage, geometry, age, chargeMs) {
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
    const beamMs = visuals.beam.beam.frames.length * visuals.beam.beam.frameMs;
    place('beam', elapsed, x, y, length, width, true);
    place('impact', elapsed, endX, endY, impactVisualScale, impactVisualScale);
    if (elapsed >= beamMs) place('dissipate', elapsed - beamMs, x, y, length, width, true);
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

  draw(visuals, kit, now, draw) {
    if (!visuals || !kit) return;
    for (const [caster, cast] of this.byCaster) {
      const age = Math.max(0, now - cast.startedAt);
      const phaseAge = cast.charge ? Math.min(kit.chargeMs - 1, age) : age;
      const frames = songokuBeamFrames(visuals, cast.stage, cast.geometry, phaseAge, cast.charge ? kit.chargeMs : 0);
      if (!frames.length && !cast.charge) this.byCaster.delete(caster);
      for (const item of frames) draw(item);
    }
  }
}
