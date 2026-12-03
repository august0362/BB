"""Provisional M12.1 tuning for Songoku's five in-match forms."""
from decimal import Decimal as D

TANK_ID = 10000042
BASIC = 316100
PASSIVE = 316101
TELEPORT = 316201
BEAM = 316301
EVOLUTION = 316401
BURST = 316402
KI_TEMPLATES = (BASIC, 316104, 316105, 316106, 316107)
FORM_AURAS = (None, 316311, 316312, 316313, 316314)
MUZZLE_DISTANCE = {273: 31, 274: 57, 275: 58}
SSJ4_IMPACT_VISUAL_SCALE = 1.63

# Stage | elapsed seconds | battle level | beam width, range, EATK | Ki scale, EATK | charge ms, beam ms.
FORMS = (
    (0, 1, 72, 480, D("2.20"), 1.00, D("1.00"), 650, 800),
    (15, 2, 96, 528, D("2.50"), 1.12, D("1.04"), 550, 1000),
    (35, 4, 120, 576, D("2.80"), 1.25, D("1.08"), 450, 1200),
    (60, 6, 144, 624, D("3.20"), 1.40, D("1.12"), 350, 1400),
    (90, 8, 176, 706, D("4.45"), 2.20, D("1.16"), 250, 1600),
)
KI_HALF_WIDTH = 14  # 28 visible pixels inside the original 30px PNG.
SSJ4_KI_SPLASH_RADIUS = 144
SSJ4_KI_SPLASH_POWER = D(".60")
TELEPORT_RANGE = 432
TELEPORT_WINDUP = 600
TELEPORT_COOLDOWN = 6000
BEAM_WINDUP = FORMS[0][7]
BEAM_COOLDOWN = 20000
BEAM_TICK_MS = 200
EVOLUTION_LOCKOUT = 1000
BURST_PUSH = 72
BURST_DAMAGE = D(".75")
KI_BURST_COOLDOWN = 5000
KI_BURST_RADII = (168, 192, 216, 240, 264)
KI_BURST_RADIUS = KI_BURST_RADII[0]
KI_BURST_PUSH = 108
KI_BURST_DAMAGE = D(".55")
KI_BURST_WALL_STUN_MS = 800

SKILL_TEXT = {
    BASIC: ("Ki Blast", "Fire an energy projectile. Each form increases its range, width and damage. In SSJ4, it explodes on hit and deals 60% damage to nearby enemies within 144 units."),
    PASSIVE: ("Saiyan Rage", "+20% attack speed per nearby enemy tank within 432, up to +60%."),
    TELEPORT: ("Instant Transmission", "After 0.6s, teleport to a nearby visible tank (enemies take 200% EATK and a 1s stun) or blink to ground within 432. If the target is lost, blink toward the selected point."),
    BEAM: ("Kamehameha", "Charge (0.65s–0.25s by form), then fire a wall-piercing beam (0.8s–1.6s). The beam damages enemies inside it every 0.2s, up to 445% energy attack in total at SSJ4."),
    EVOLUTION: ("Saiyan Evolution", "Advance one form for the rest of the match at 15s/35s/60s/90s. The transformation damages and pushes nearby enemies; wall impacts stun for 0.8s. At other times R casts Ki Burst."),
    BURST: ("Ki Burst", "Deal 55% energy attack as damage around Songoku and knock enemies back. Enemies pushed into a wall are stunned for 0.8s. The radius grows from 168 to 264 with Saiyan form. Cooldown: 5s."),
}


def ki_range(stage: int) -> int:
    from bangbang.persistence.template_repo import table_row_ro
    return int(table_row_ro('SkillTemplate_table.xml', nId=KI_TEMPLATES[stage])['iFlyRange'])


def kit_payload() -> dict:
    return {
        "tankId": TANK_ID, "teleport": TELEPORT, "teleportRange": TELEPORT_RANGE,
        "space": BEAM, "evolution": EVOLUTION, "burst": BURST,
        "kiTemplates": KI_TEMPLATES, "chargeMs": BEAM_WINDUP,
        "kiSplash": {"template": KI_TEMPLATES[-1], "radius": SSJ4_KI_SPLASH_RADIUS},
        "burstCooldownMs": KI_BURST_COOLDOWN, "burstRadius": KI_BURST_RADIUS,
        "stages": [
            {"seconds": seconds, "level": level, "beamWidth": width, "beamRange": reach,
             "kiScale": scale, "kiRange": ki_range(stage), "chargeMs": charge_ms, "beamMs": beam_ms, "burstRadius": radius}
            for stage, ((seconds, level, width, reach, _, scale, _, charge_ms, beam_ms), radius)
            in enumerate(zip(FORMS, KI_BURST_RADII, strict=True))
        ],
        "skills": {ident: {"name": name, "description": description}
                   for ident, (name, description) in SKILL_TEXT.items()},
    }


def studio_skill_row(skill_id: int, row: dict, stage: int = 0) -> dict:
    text = SKILL_TEXT.get(skill_id)
    if text is None:
        return row
    result = {**row, "szName": text[0], "szDesc2": text[1]}
    if skill_id == BASIC:
        reach = ki_range(stage)
        result.update(iRange=reach, iSelectRange=reach)
    elif skill_id == BEAM:
        width, reach = FORMS[stage][2:4]
        charge_ms = FORMS[stage][7]
        result.update(iSType=1, iSingTime=charge_ms, iRange=reach,
                      iSelectRange=reach, iSRangeType=1, iSRangeParam=width)
    elif skill_id == TELEPORT:
        result.update(iSingTime=TELEPORT_WINDUP, iRange=TELEPORT_RANGE, iSelectLimit=11)
    elif skill_id == BURST:
        radius = KI_BURST_RADII[stage]
        result.update(iSType=0, iCoolTime=KI_BURST_COOLDOWN, iRange=radius,
                      iSelectRange=radius, iSkillEffectId=0)
    return result
