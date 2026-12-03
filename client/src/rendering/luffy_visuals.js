export const LUFFY_ID = 10000046;
export const GEAR_LABELS = ['Base', 'Gear 2', 'Gear 3', 'Gear 4'];
const smoothstep = value => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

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
  const stage = luffyGear(kit, actor), gear = kit.stages[stage];
  if (skill.nId === kit.dash) return {...skill, iRange: gear.dashRange, iSelectRange: gear.dashRange};
  if (skill.nId === kit.punch) return {...skill, iRange: gear.punchRange, iSelectRange: gear.punchRange,
    iSRangeType: 1, iSRangeParam: gear.punchWidth};
  if (skill.nId === kit.space) return {...skill, iRange: gear.channelRange, iSelectRange: gear.channelRange,
    iReadyTime: gear.channelMs, iSRangeType: 2, iSRangeParam: gear.channelAngle, sectorAtHullCenter: true};
  if (skill.nId === kit.haki && stage === 3)
    return {...skill, iRange: kit.shockwaveRadius, iSelectRange: kit.shockwaveRadius, iSRangeType: 0};
  return skill;
}

function luffyNextGear(kit, gear) {
  const next = kit.stages[gear + 1];
  if (!next) return 'Gear tối đa';
  const minutes = Math.floor(next.seconds / 60), remainder = next.seconds % 60;
  const elapsed = [minutes ? `${minutes} phút` : '', remainder ? `${remainder} giây` : ''].filter(Boolean).join(' ');
  return `${GEAR_LABELS[gear + 1]} · ${elapsed} trong trận`;
}

const seconds = ms => `${(Math.max(0, ms) / 1000).toFixed(1)}s`;

export function luffyStatus(kit, actor, r, e, now) {
  const gear = luffyGear(kit, actor), haki = luffyHaki(kit, actor, now);
  const hakiCooldown = r?.skillId === kit.haki ? r?.remainingMs : r?.nextChargeRemainingMs;
  const evolution = r?.skillId === kit.evolution && gear + 1 < kit.stages.length
    ? `R nâng ${GEAR_LABELS[gear + 1]}` : luffyNextGear(kit, gear);
  return [GEAR_LABELS[gear], evolution,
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

export function luffyRText(kit, skillId, gear = null) {
  const skill = kit.skills[skillId], passive = kit.skills[320101];
  const description = skillId === kit.evolution
    ? [skill.description, gear == null ? kit.skills[kit.haki].description : luffyNextGear(kit, gear)]
    : [gear === 3 ? 'Bật Haki trong 6 giây ở mọi khoảng cách. Khi kích hoạt, làm choáng kẻ địch trong vòng Bá Vương.'
      : skill.description, gear < 2 ? 'Xuyên giáp vật lý +20%.' : 'Xuyên giáp vật lý +30%.', 'Giảm sát thương vật lý 15%.'];
  return {...skill, ...(skillId === kit.haki && gear === 3 ? {name: 'Haki Bá Vương'} : {}),
    description: `${description.join('\n')}\n\nNội tại — ${passive.name}\n${passive.description}`};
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
  if (haki?.gear === 3) {
    const age = now - (haki.expiresAt - kit.hakiMs);
    const alpha = .42 * smoothstep((age - HAKI_SHOCKWAVE_VISUAL_MS) / 150) * smoothstep((haki.expiresAt - now) / 240);
    if (alpha > 0) values.push({...hakiGroundSize(60), alpha});
  } else if (haki) {
    const ring = art.forms[haki.gear].haki_activation;
    if (ring) values.push({sequence: ring, index: Math.floor(ring.frames.length / 2), alpha: .30});
  }
  return values;
}

export function luffyCastState(kit, actor, now) {
  const channel = marker(actor, [kit.channelMarker], now);
  return {gear: luffyGear(kit, actor), hakiGear: luffyHaki(kit, actor, now)?.gear ?? null,
    channelRemaining: channel?.expiresAt == null ? null : Math.max(0, channel.expiresAt - now)};
}

// Sample once per punch index so motion is repeatable across render rates.
function punchRandom(seed, index, stream) {
  let value = seed ^ Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(stream, 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
}

function drawGatlingPunches(profile, cast, length, age, sequence, draw) {
  const {role, caster, seed} = cast;
  const [, front, , rear] = sequence.extent;
  const muzzleOffset = profile.channelRange - length;
  const frameMs = sequence.frameMs / profile.fistPlayback;
  const punchMs = sequence.frames.length * frameMs;
  const interval = punchMs * .32;
  const first = Math.max(0, Math.floor((age - punchMs) / interval) - 1);
  const last = Math.floor(age / interval) + 1;
  for (let index = first; index <= last; index++) {
    const bornAt = index ? interval * (index + (punchRandom(seed, index, 1) - .5) * .44) : 0;
    const localAge = age - bornAt;
    if (localAge < 0 || localAge >= punchMs) continue;
    // The aim sample is picked at launch, so punches already in flight keep their path.
    const sample = cast.aimSamples.findLast(sample => sample.at <= cast.startedAt + bornAt) ?? cast;
    if (sample.contacts?.length) {
      for (const [lane, contact] of sample.contacts.entries()) {
        const delay = lane * interval * .66 / sample.contacts.length;
        if (localAge >= delay) drawFocusedPunch(contact, index, localAge - delay);
      }
      continue;
    }
    const {start, end} = sample;
    const heading = Math.atan2(end.y - start.y, end.x - start.x);
    const progress = bornAt / profile.channelMs;
    const cone = profile.channelStartAngle + (profile.channelAngle - profile.channelStartAngle) * progress;
    const bearing = heading + (punchRandom(seed, index, 2) - .5) * cone * Math.PI / 180;
    const reach = profile.channelStartRange + (profile.channelRange - profile.channelStartRange) * progress;
    const radius = reach * (.70 + punchRandom(seed, index, 3) * .30);
    const dx = Math.cos(bearing) * radius - Math.cos(heading) * muzzleOffset;
    const dy = Math.sin(bearing) * radius - Math.sin(heading) * muzzleOffset;
    drawPunch(start, dx, dy, localAge, seed, index);
  }

  function drawFocusedPunch({start, end, target}, index, localAge) {
    const dx = end.x - start.x, dy = end.y - start.y;
    const distance = Math.hypot(dx, dy);
    const heading = Math.atan2(dy, dx);
    const variation = seed ^ target;
    const depth = distance - Math.min(distance * .35, 25) * punchRandom(variation, index, 2);
    const sideways = (punchRandom(variation, index, 3) - .5) * 38;
    drawPunch(start, Math.cos(heading) * depth - Math.sin(heading) * sideways,
      Math.sin(heading) * depth + Math.cos(heading) * sideways, localAge, variation, index);
  }

  function drawPunch(start, dx, dy, localAge, variation, index) {
    const direction = Math.atan2(dy, dx);
    const scaleY = Math.hypot(dx, dy) / (rear - front);
    draw({sequence, frameIndex: Math.floor(localAge / frameMs), role, caster,
      angle: direction + Math.PI / 2,
      x: start.x + Math.cos(direction) * rear * scaleY,
      y: start.y + Math.sin(direction) * rear * scaleY,
      scaleX: profile.fistScale * (.63 + punchRandom(variation, index, 4) * .18), scaleY});
  }
}

const HAKI_SHOCKWAVE_VISUAL_MS = 520;
const HAKI_RIM = .95;
const hakiGroundSize = radiusX => ({radiusX, radiusY: radiusX * .62});
let hakiRingTexture;

export function luffyGroundRing(radiusX, radiusY) {
  if (!hakiRingTexture) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d'), center = canvas.width / 2;
    const ring = ctx.createRadialGradient(center, center, 0, center, center, center);
    ring.addColorStop(0, 'rgba(255,44,41,0)');
    ring.addColorStop(.87, 'rgba(184,21,24,0)');
    ring.addColorStop(.928, 'rgba(125,16,27,.54)');
    ring.addColorStop(HAKI_RIM, 'rgba(255,122,78,.92)');
    ring.addColorStop(.97, 'rgba(217,43,28,.42)');
    ring.addColorStop(1, 'rgba(255,35,32,0)');
    ctx.fillStyle = ring;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    hakiRingTexture = canvas;
  }
  // The brightest part of the ring marks the radius in map units.
  return {image: hakiRingTexture, width: 2 * radiusX / HAKI_RIM, height: 2 * radiusY / HAKI_RIM};
}

export class LuffyEffects {
  constructor() { this.active = new Map(); }

  receive(kit, art, caster, skill, startedAt, start, end, status) {
    const role = skill === kit.dash ? 'e1_dash' : skill === kit.punch ? 'e2_punch'
      : skill === kit.space ? 'space_gatling' : skill === kit.evolution ? 'transform'
      : skill === kit.haki ? 'haki_activation' : null;
    const form = art?.forms[status.gear];
    if (!role || !form) return false;
    const shockwave = role === 'haki_activation' && status.gear === 3;
    if (!shockwave && !form[role === 'space_gatling' ? 'e2_punch' : role]) return false;
    if (shockwave) this.stop(caster, kit.evolution);
    const profile = kit.stages[status.gear];
    const channelMs = role === 'space_gatling' ? profile.channelMs : null;
    this.active.set(`${caster}:${skill}`, {caster, role, gear: status.gear, hakiGear: status.hakiGear, start, end,
      ...(channelMs ? {aimSamples: []} : {}),
      seed: Math.floor(startedAt) ^ Math.imul(caster, 0x9e3779b1),
      startedAt: channelMs && status.channelRemaining != null
        ? startedAt - Math.max(0, channelMs - status.channelRemaining) : startedAt});
    return true;
  }

  aimGatling(caster, skill, at, start, end, target = 0, pulse = at) {
    const cast = this.active.get(`${caster}:${skill}`);
    if (!cast?.aimSamples) return;
    const last = cast.aimSamples.at(-1);
    if (target && last?.pulse === pulse && last.contacts) {
      last.contacts.push({start, end, target});
    } else if (target || start.x !== end.x || start.y !== end.y) {
      cast.aimSamples.push({at, pulse, start, end, ...(target ? {contacts: [{start, end, target}]} : {})});
    }
  }

  stop(caster, skill) {
    if (skill != null) this.active.delete(`${caster}:${skill}`);
    else for (const [key, cast] of this.active) if (cast.caster === caster) this.active.delete(key);
  }

  draw(kit, art, now, draw, actorState = null, layer = null, actorPosition = null) {
    for (const [key, cast] of this.active) {
      const {start, end, role, gear} = cast;
      const shockwave = role === 'haki_activation' && gear === 3;
      if (layer && layer !== (shockwave ? 'below-actors' : 'above-actors')) continue;
      const profile = kit.stages[gear], form = art.forms[gear];
      const actor = actorState?.(cast.caster);
      if (actorState && (!actor || actor.dead || actor.removed || actor.alive === false)) { this.active.delete(key); continue; }
      const age = now - cast.startedAt;
      if (age < 0) continue;
      if (shockwave) {
        if (age >= HAKI_SHOCKWAVE_VISUAL_MS) { this.active.delete(key); continue; }
        const reach = 1 - .75 * (1 - Math.min(1, age / 170)) ** 3;
        const alpha = smoothstep(age / 55) * smoothstep((HAKI_SHOCKWAVE_VISUAL_MS - age) / 310);
        const center = actor ? actorPosition?.(actor) ?? start : start;
        draw({x: center.x, y: center.y, ...hakiGroundSize(kit.shockwaveRadius * reach), alpha, role, caster: cast.caster});
        continue;
      }
      const haki = actorState ? luffyHaki(kit, actor, now) : cast.hakiGear != null;
      const assetRole = role === 'space_gatling' ? 'e2_punch' : role;
      const sequence = haki && form[`haki_${assetRole}`] || form[assetRole];
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      const duration = role === 'space_gatling' ? profile.channelMs
        : role === 'e1_dash' ? Math.max(50, length * 1000 / profile.dashSpeed)
        : sequence.frames.length * sequence.frameMs;
      if (age >= duration) { this.active.delete(key); continue; }
      if (role === 'space_gatling') {
        if (sequence.extent && length > 0) drawGatlingPunches(profile, cast, length, age, sequence, draw);
        continue;
      }
      let frameIndex = Math.floor(age / sequence.frameMs);
      let x = start.x, y = start.y, angle = 0, scaleX = 1, scaleY = 1;
      if (role === 'e1_dash' || role === 'e2_punch') {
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
      draw({sequence, frameIndex, x, y, angle, scaleX, scaleY, role, caster: cast.caster});
    }
  }
}
