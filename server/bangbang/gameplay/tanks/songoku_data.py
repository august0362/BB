"""Provisional M12.1 tuning for Songoku's five in-match forms."""
from decimal import Decimal as D

TANK_ID = 10000042
BASIC = 316100
PASSIVE = 316101
TELEPORT = 316201
BEAM = 316301
EVOLUTION = 316401
KI_TEMPLATES = (BASIC, 316104, 316105, 316106, 316107)
FORM_AURAS = (None, 316311, 316312, 316313, 316314)
MUZZLE_DISTANCE = {273: 31, 274: 57, 275: 58}

# Stage | elapsed seconds | battle level | beam width, range, EATK | Ki scale, EATK.
FORMS = (
    (0, 1, 72, 480, D("2.20"), 1.00, D("1.00")),
    (60, 4, 96, 528, D("2.50"), 1.12, D("1.04")),
    (180, 8, 120, 576, D("2.80"), 1.25, D("1.08")),
    (300, 12, 144, 624, D("3.20"), 1.40, D("1.12")),
    (420, 16, 168, 672, D("3.60"), 1.55, D("1.16")),
)
KI_HALF_WIDTH = 14  # 28 visible pixels inside the original 30px PNG.
TELEPORT_RANGE = 432
TELEPORT_WINDUP = 600
TELEPORT_COOLDOWN = 6000
BEAM_WINDUP = 650
BEAM_COOLDOWN = 20000
EVOLUTION_LOCKOUT = 1000
BURST_RADIUS = 144
BURST_PUSH = 72
BURST_DAMAGE = D(".75")

SKILL_TEXT = {
    BASIC: ("Ki Blast", "Fire an energy projectile. Each form increases its width and damage."),
    PASSIVE: ("Saiyan Rage", "+20% attack speed per nearby enemy tank within 432, up to +60%."),
    TELEPORT: ("Instant Transmission", "After 0.6s, teleport to a nearby tank. Enemies take 200% EATK and a 1s stun."),
    BEAM: ("Kamehameha", "Charge for 0.65s, then fire a directional energy beam. Each form increases its width, range and damage."),
    EVOLUTION: ("Saiyan Evolution", "Advance one eligible form for the rest of the match. The burst deals 75% EATK and pushes nearby enemies."),
}


def kit_payload() -> dict:
    return {
        "tankId": TANK_ID, "space": BEAM, "evolution": EVOLUTION,
        "kiTemplates": KI_TEMPLATES, "chargeMs": BEAM_WINDUP,
        "stages": [
            {"seconds": seconds, "level": level, "beamWidth": width, "beamRange": reach,
             "kiScale": scale}
            for seconds, level, width, reach, _, scale, _ in FORMS
        ],
        "skills": {ident: {"name": name, "description": description}
                   for ident, (name, description) in SKILL_TEXT.items()},
    }


def studio_skill_row(skill_id: int, row: dict, stage: int = 0) -> dict:
    text = SKILL_TEXT.get(skill_id)
    if text is None:
        return row
    result = {**row, "szName": text[0], "szDesc2": text[1]}
    if skill_id == BEAM:
        width, reach = FORMS[stage][2:4]
        result.update(iSType=1, iSingTime=BEAM_WINDUP, iRange=reach,
                      iSelectRange=reach, iSRangeType=1, iSRangeParam=width)
    elif skill_id == TELEPORT:
        result.update(iSingTime=TELEPORT_WINDUP)
    return result
