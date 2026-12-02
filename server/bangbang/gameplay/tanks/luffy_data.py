"""Provisional in-match tuning for Luffy's four Gear profiles."""
from dataclasses import dataclass
from decimal import Decimal as D

TANK_ID = 10000046
BASIC = 320100
PASSIVE = 320101
SPACE = 320201
PUNCH = 320301
DASH = 320901
EVOLUTION = 320902
HAKI = 320903
FORM_MARKERS = (None, 320911, 320912, 320913)
HAKI_MARKERS = (320921, 320922, 320923, 320924)
HAKI_STUN = 320925
CHANNEL_MARKER = 320926
BASIC_TEMPLATES = (BASIC, 320931, 320932, 320933)
HAKI_BASICS = (320934, 320935, 320936, 320937)
RECAST_MS = 3000
RUSH_COOLDOWN = 8000
SPACE_COOLDOWN = 25000
HAKI_MS = 6000
HAKI_COOLDOWN = 18000
COMBAT_MS = 4000
COMBAT_RANGE = 480
SHOCKWAVE_RADIUS = 216
SHOCKWAVE_MS = 750


@dataclass(frozen=True)
class GearProfile:
    level: int
    seconds: int
    movement: float
    basic_speed: float
    basic_radius: int
    basic_power: D
    dash_range: int
    dash_speed: int
    punch_range: int
    punch_width: int
    push: int
    punch_power: D
    windup_ms: int
    recovery_ms: int
    channel_ms: int
    channel_range: int
    channel_angle: int


GEARS = (
    GearProfile(1, 0, 1, 1, 0, D('1'), 336, 1050, 360, 72, 240, D('1.24'), 65, 120, 1000, 360, 60),
    GearProfile(4, 60, 1.12, 1.25, 4, D('1'), 380, 1540, 375, 80, 220, D('1.24'), 35, 70, 750, 360, 60),
    GearProfile(8, 180, .96, .90, 12, D('1.12'), 336, 875, 400, 118, 285, D('1.47'), 125, 180, 1350, 384, 66),
    GearProfile(12, 300, 1.16, 1.40, 9, D('1.16'), 408, 1730, 420, 104, 265, D('1.39'), 30, 55, 450, 396, 96),
)
# Attack origins follow the hull profiles and are independent of the atlas dimensions.
MUZZLE = (23, 23, 32, 28)
BASE_MUZZLES = {313: 23, 314: 23, 315: 29}

SKILL_TEXT = {
    BASIC: ('Đòn đánh thường', 'Bắn đạn vật lý theo Gear hiện tại. Haki thay đổi dạng đạn.'),
    PASSIVE: ('Thân Cao Su', 'Khi máu tụt dưới 40%, miễn sát thương trong 3 giây. Đòn kích hoạt giữ ít nhất 1 HP. Hồi 30 giây.'),
    DASH: ('Rubber Rush', 'Lướt theo hướng chọn. Trong 3 giây, bấm E lần nữa để tung cú đấm.'),
    PUNCH: ('Elastic Punch', 'Đấm theo hướng chọn và đẩy lùi mục tiêu. Va chạm gây thêm sát thương và choáng.'),
    SPACE: ('Gum-Gum Gatling', 'Tung 5 đòn theo hướng chọn. Khống chế có thể ngắt chuỗi đấm.'),
    EVOLUTION: ('Tiến hóa Gear', 'Ngoài giao tranh, nâng một Gear khi đủ điều kiện. Gear được giữ đến hết trận.'),
    HAKI: ('Haki', 'Trong giao tranh, bật Haki trong 6 giây. Haki tăng xuyên giáp và giảm sát thương vật lý. Gear 4 gây choáng một lần khi kích hoạt.'),
}


def kit_payload():
    return {
        'tankId': TANK_ID, 'basic': BASIC, 'dash': DASH, 'punch': PUNCH, 'space': SPACE,
        'evolution': EVOLUTION, 'haki': HAKI, 'markers': FORM_MARKERS, 'hakiMarkers': HAKI_MARKERS,
        'stun': HAKI_STUN, 'shockwaveRadius': SHOCKWAVE_RADIUS, 'channelMarker': CHANNEL_MARKER, 'basicVariants': BASIC_TEMPLATES, 'hakiBasics': HAKI_BASICS,
        'recastMs': RECAST_MS, 'rushCooldown': RUSH_COOLDOWN, 'hakiMs': HAKI_MS, 'hakiCooldown': HAKI_COOLDOWN,
        'muzzle': MUZZLE, 'baseMuzzles': BASE_MUZZLES,
        'stages': [{
            'seconds': g.seconds, 'level': g.level, 'dashRange': g.dash_range, 'dashSpeed': g.dash_speed,
            'punchRange': g.punch_range, 'punchWidth': g.punch_width,
            'channelMs': g.channel_ms, 'channelRange': g.channel_range, 'channelAngle': g.channel_angle,
            'basicRadius': g.basic_radius, 'hakiBasicRadius': g.basic_radius + 7,
        } for g in GEARS],
        'skills': {ident: {'name': name, 'description': desc} for ident, (name, desc) in SKILL_TEXT.items()},
    }


def studio_skill_row(skill_id, row, gear=0):
    text_id = BASIC if skill_id in (*BASIC_TEMPLATES, *HAKI_BASICS) else skill_id
    if text_id not in SKILL_TEXT:
        return row
    name, description = SKILL_TEXT[text_id]
    row = {**row, 'szName': name, 'szDesc2': description}
    profile = GEARS[gear]
    if skill_id == DASH:
        row.update(iRange=profile.dash_range, iSelectRange=profile.dash_range)
    elif skill_id == PUNCH:
        row.update(iRange=profile.punch_range, iSelectRange=profile.punch_range, iSRangeParam=profile.punch_width)
    elif skill_id == SPACE:
        row.update(iRange=profile.channel_range, iSelectRange=profile.channel_range, iSRangeParam=profile.channel_angle)
    return row
