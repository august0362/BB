export const SONGOKU_ID = 10000042;
export const SONGOKU_FORMS = ['base', 'ssj1', 'ssj2', 'ssj3', 'ssj4'];
export const SONGOKU_LABELS = ['Base', 'SSJ1', 'SSJ2', 'SSJ3', 'SSJ4'];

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
