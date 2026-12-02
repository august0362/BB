export const LUFFY_ID = 10000046;
export const GEAR_LABELS = ['Base', 'Gear 2', 'Gear 3', 'Gear 4'];
const BATTLE_LEVEL_MAPS = new Set([12, 14, 50, 169]);

function marker(actor, ids, now) {
  return Object.values(actor?.buffs || {}).find(buff =>
    ids.includes(buff.templateId) && (buff.expiresAt == null || buff.expiresAt > now));
}

export function luffyGear(kit, actor) {
  if (!kit || Number(actor?.tankId) !== kit.tankId) return 0;
  return Math.max(0, kit.markers.indexOf(marker(actor, kit.markers)?.templateId));
}

export function luffyHaki(kit, actor, now) {
  if (!kit || Number(actor?.tankId) !== kit.tankId) return null;
  const buff = marker(actor, kit.hakiMarkers, now);
  return buff ? {...buff, gear: kit.hakiMarkers.indexOf(buff.templateId)} : null;
}

export function luffyParts(kit, art, actor, externalId, gear = luffyGear(kit, actor)) {
  if (!art?.appearances.includes(Number(externalId)) || Number(actor?.tankId) !== kit?.tankId) return null;
  return gear ? art.forms[gear] : null;
}

export function luffySkillRange(kit, actor, skill) {
  if (!kit || kit.tankId !== Number(actor?.tankId) || !skill) return skill;
  const gear = kit.stages[luffyGear(kit, actor)];
  if (skill.nId === kit.dash) return {...skill, iRange: gear.dashRange, iSelectRange: gear.dashRange};
  if (skill.nId === kit.punch) return {...skill, iRange: gear.punchRange, iSelectRange: gear.punchRange,
    iSRangeType: 1, iSRangeParam: gear.punchWidth};
  if (skill.nId === kit.space) return {...skill, iRange: gear.channelRange, iSelectRange: gear.channelRange,
    iReadyTime: gear.channelMs, iSRangeType: 2, iSRangeParam: gear.channelAngle};
  return skill;
}

export function luffyNextGear(kit, gear, mapId) {
  const next = kit.stages[gear + 1];
  if (!next) return 'Gear tối đa';
  const minutes = Math.floor(next.seconds / 60), remainder = next.seconds % 60;
  const elapsed = [minutes ? `${minutes} phút` : '', remainder ? `${remainder} giây` : ''].filter(Boolean).join(' ');
  const requirement = BATTLE_LEVEL_MAPS.has(Number(mapId))
    ? `cấp ${next.level} trong trận` : `${elapsed} trong trận`;
  return `${GEAR_LABELS[gear + 1]} · ${requirement}`;
}

const seconds = ms => `${(Math.max(0, ms) / 1000).toFixed(1)}s`;

export function luffyStatus(kit, actor, mapId, r, e, now) {
  const gear = luffyGear(kit, actor), haki = luffyHaki(kit, actor, now);
  const hakiCooldown = r?.skillId === kit.haki ? r?.remainingMs : r?.nextChargeRemainingMs;
  return [GEAR_LABELS[gear], luffyNextGear(kit, gear, mapId),
    haki?.expiresAt > now ? `Haki ${seconds(haki.expiresAt - now)}`
      : hakiCooldown > 0 ? `Haki hồi ${seconds(hakiCooldown)}` : null,
    e?.skillId === kit.punch && e.nextChargeRemainingMs > 0 ? `E2 còn ${seconds(e.nextChargeRemainingMs)}` : null,
  ].filter(Boolean).join(' · ');
}

export function luffyIcon(kit, art, actor, slot, skillId) {
  if (!art || !kit || Number(actor?.tankId) !== kit.tankId) return null;
  const icons = art.icons[luffyGear(kit, actor)];
  const role = slot === 'e' ? (skillId === kit.punch ? 'e2' : 'e1')
    : slot === 'r' ? (skillId === kit.haki ? 'rHaki' : 'rNextGear') : slot;
  return icons?.[role] ?? (role === 'rNextGear' ? icons?.rHaki : null);
}

export function luffyRText(kit, skillId, gear = 0, mapId = null) {
  const skill = kit.skills[skillId], passive = kit.skills[320101];
  const description = skillId === kit.evolution
    ? [skill.description, mapId == null ? kit.skills[kit.haki].description : luffyNextGear(kit, gear, mapId)]
    : [skill.description, gear < 2 ? 'Xuyên giáp vật lý +20%.' : 'Xuyên giáp vật lý +30%.', 'Giảm sát thương vật lý 15%.'];
  return {...skill, description: `${description.join('\n')}\n\nNội tại — ${passive.name}\n${passive.description}`};
}

export function luffyProjectile(kit, art, template) {
  if (!kit || !art || template === kit.basic) return null;
  let gear = kit.hakiBasics.indexOf(template);
  const haki = gear >= 0;
  if (!haki) gear = kit.basicVariants.indexOf(template);
  const sequence = art.forms[gear]?.[haki ? 'haki_basic_attack' : 'basic_attack'];
  if (!sequence) return null;
  const profile = kit.stages[gear];
  // Only the extra sweep margin scales the fist width. The tank's common
  // collision radius is already covered by the target's body.
  const radius = haki ? profile.hakiBasicRadius : profile.basicRadius;
  return {sequence, scaleX: (25 + 2 * radius) / sequence.frames[0].w};
}

export function luffyAuras(kit, art, actor, now) {
  if (!art || !kit || Number(actor?.tankId) !== kit.tankId || actor.dead || actor.alive === false) return [];
  const {aura} = art.forms[luffyGear(kit, actor)];
  const haki = luffyHaki(kit, actor, now);
  const values = aura ? [{sequence: aura, index: Math.floor(now / aura.frameMs) % aura.frames.length, alpha: .78}] : [];
  // The kit contains an activation ring. Reuse a settled ring frame under the
  // hull for the active buff; the one-shot lightning stays on the cast event.
  const ring = haki && art.forms[haki.gear].haki_activation;
  if (ring) values.push({sequence: ring, index: Math.floor(ring.frames.length / 2), alpha: .30});
  return values;
}

export function luffyCastState(kit, actor, now) {
  const channel = marker(actor, [kit.channelMarker], now);
  return {gear: luffyGear(kit, actor), hakiGear: luffyHaki(kit, actor, now)?.gear ?? null,
    channelRemaining: channel?.expiresAt == null ? null : Math.max(0, channel.expiresAt - now)};
}

function drawGatlingFan(kit, profile, cast, length, sequence, frameIndex, draw) {
  const {start, end, gear, role, caster} = cast;
  const [, front, , rear] = sequence.extent;
  const heading = Math.atan2(end.y - start.y, end.x - start.x);
  const muzzleOffset = kit.muzzle[gear];
  const originX = start.x - Math.cos(heading) * muzzleOffset;
  const originY = start.y - Math.sin(heading) * muzzleOffset;
  const spread = profile.channelAngle * Math.PI / 540;
  const radius = length + muzzleOffset;
  // All three streaks start at the muzzle. Their ends follow the same arc as
  // the server cone, which is measured from the center of the hull.
  for (const turn of [-spread, 0, spread]) {
    const dx = originX + Math.cos(heading + turn) * radius - start.x;
    const dy = originY + Math.sin(heading + turn) * radius - start.y;
    const direction = Math.atan2(dy, dx);
    const scaleY = Math.hypot(dx, dy) / (rear - front);
    draw({sequence, frameIndex, role, caster, angle: direction + Math.PI / 2,
      x: start.x + Math.cos(direction) * rear * scaleY,
      y: start.y + Math.sin(direction) * rear * scaleY,
      scaleX: turn === 0 ? .74 : .54, scaleY});
  }
}

export class LuffyEffects {
  constructor() { this.active = new Map(); }

  receive(kit, art, caster, skill, startedAt, start, end, status) {
    const role = skill === kit.dash ? 'e1_dash' : skill === kit.punch ? 'e2_punch'
      : skill === kit.space ? 'space_gatling' : skill === kit.evolution ? 'transform'
      : skill === kit.haki ? 'haki_activation' : null;
    if (!role || !art?.forms[status.gear]?.[role]) return false;
    const profile = kit.stages[status.gear];
    const channelMs = role === 'space_gatling' ? profile.channelMs : null;
    this.active.set(`${caster}:${skill}`, {caster, role, gear: status.gear, hakiGear: status.hakiGear, start, end,
      startedAt: channelMs && status.channelRemaining != null
        ? startedAt - Math.max(0, channelMs - status.channelRemaining) : startedAt});
    return true;
  }

  stop(caster, skill) {
    if (skill != null) this.active.delete(`${caster}:${skill}`);
    else for (const [key, cast] of this.active) if (cast.caster === caster) this.active.delete(key);
  }

  draw(kit, art, now, draw, actorState = null) {
    for (const [key, cast] of this.active) {
      const {start, end, role, gear} = cast;
      const profile = kit.stages[gear], form = art.forms[gear];
      const actor = actorState?.(cast.caster);
      if (actorState && (!actor || actor.dead || actor.removed || actor.alive === false)) { this.active.delete(key); continue; }
      const haki = actorState ? luffyHaki(kit, actor, now) : cast.hakiGear != null;
      const sequence = haki && form[`haki_${role}`] || form[role];
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      const duration = role === 'space_gatling' ? profile.channelMs
        : role === 'e1_dash' ? Math.max(50, length * 1000 / profile.dashSpeed)
        : sequence.frames.length * sequence.frameMs;
      const age = now - cast.startedAt;
      if (age >= duration) { this.active.delete(key); continue; }
      if (age < 0) continue;
      if (role === 'space_gatling' && gear === 3 && sequence.extent && length > 0) {
        // Fit the original Gear 4 atlas playback into the shorter channel.
        const frameMs = sequence.frameMs * profile.channelMs / 600;
        drawGatlingFan(kit, profile, cast, length, sequence, Math.floor(age / frameMs), draw);
        continue;
      }
      let frameIndex = Math.floor(age / sequence.frameMs);
      let x = start.x, y = start.y, angle = 0, scaleX = 1, scaleY = 1;
      if (role === 'haki_activation' && gear === 3) scaleX = scaleY = kit.shockwaveRadius / 100;
      if (role === 'e1_dash' || role === 'e2_punch' || role === 'space_gatling') {
        const facing = Math.atan2(end.y - start.y, end.x - start.x);
        angle = facing + Math.PI / 2;
        if (role === 'e1_dash') {
          const travelled = length * age / duration;
          frameIndex = Math.min(sequence.frames.length - 1, Math.floor(age / duration * sequence.frames.length));
          x += Math.cos(facing) * (travelled - 72);
          y += Math.sin(facing) * (travelled - 72);
          scaleX = scaleY = .62;
        } else if (sequence.extent) {
          const [left, front, right, rear] = sequence.extent;
          scaleY = length / (rear - front);
          if (role === 'e2_punch') scaleX = profile.punchWidth / (right - left);
          x += Math.cos(facing) * rear * scaleY;
          y += Math.sin(facing) * rear * scaleY;
        }
      }
      if (frameIndex >= sequence.frames.length) {
        const launch = art.timing[gear].visualLaunchIntervalFrames;
        frameIndex -= Math.ceil((frameIndex - sequence.frames.length + 1) / launch) * launch;
      }
      draw({sequence, frameIndex, x, y, angle, scaleX, scaleY, role, caster: cast.caster});
    }
  }
}
