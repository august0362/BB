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
GATLING_HIT = 320904
FORM_MARKERS = (None, 320911, 320912, 320913)
HAKI_MARKERS = (320921, 320922, 320923, 320924)
HAKI_STUN = 320925
CHANNEL_MARKER = 320926
BASIC_TEMPLATES = (BASIC, 320931, 320932, 320933)
HAKI_BASICS = (320934, 320935, 320936, 320937)
BASIC_SPLASH_RADIUS = (0, 0, 108, 132)
BASIC_SPLASH_POWER = D('.60')
RECAST_MS = 3000
RUSH_COOLDOWN = 8000
SPACE_COOLDOWN = 25000
GATLING_ENERGY = 100
GATLING_REGEN = 20
GATLING_LIFESTEAL = D('.20')
GATLING_PENETRATION_PER_HIT = D('.04')
GATLING_MAX_PENETRATION = D('.24')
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
    punch_stun_ms: int
    windup_ms: int
    recovery_ms: int
    channel_ms: int
    channel_range: int
    channel_angle: int
    channel_hits: int
    channel_power: D
    channel_start_range: int
    channel_start_angle: int
    channel_movement: float
    fist_scale: float
    fist_playback: float


GEARS = (
    GearProfile(1, 0, 1, 1, 0, D('1'), 336, 1050, 360, 72, 240, D('1.44'), 300, 65, 120,
                2800, 375, 66, 14, D('.325'), 160, 26, 0, .90, 1),
    GearProfile(4, 30, 1.12, 1.25, 4, D('1'), 380, 1540, 375, 80, 220, D('1.50'), 280, 35, 70,
                2240, 405, 74, 16, D('.325'), 176, 30, 0, 1.00, 1.25),
    GearProfile(8, 70, .96, .90, 12, D('1.12'), 336, 875, 400, 118, 285, D('1.80'), 480, 125, 180,
                2520, 440, 84, 14, D('.44'), 196, 34, .40, 1.16, .90),
    GearProfile(12, 120, 1.16, 1.40, 9, D('1.16'), 408, 1730, 420, 104, 265, D('1.68'), 400, 30, 55,
                2000, 540, 96, 20, D('.48'), 238, 40, .47, 1.26, 1.5),
)
# Attack origins follow the hull profiles and are independent of the atlas dimensions.
MUZZLE = (23, 23, 32, 28)
BASE_MUZZLES = {313: 23, 314: 23, 315: 29}

SKILL_TEXT = {
    BASIC: ('Đòn đánh thường', 'Bắn đạn vật lý theo Gear hiện tại. Ở Gear 3 và Gear 4, đạn nổ khi trúng '
            'và gây 60% sát thương đòn đánh lên địch xung quanh. Haki thay đổi dạng đạn.'),
    PASSIVE: ('Thân Cao Su', 'Khi máu tụt dưới 40%, miễn sát thương trong 3 giây. Đòn kích hoạt giữ ít nhất 1 HP. Hồi 30 giây.'),
    DASH: ('Rubber Rush', 'Lướt theo hướng chọn. Trong 3 giây, bấm E lần nữa để tung cú đấm.'),
    PUNCH: ('Elastic Punch', 'Đấm mạnh, đẩy lùi rồi làm choáng mục tiêu khi dừng. Va chạm gây thêm sát thương và kéo dài choáng.'),
    SPACE: ('Gum-Gum Gatling', 'Giữ Space để đấm liên tục theo chuột. Cú đấm vươn xa và tỏa rộng dần. '
            'Chuỗi đấm bám theo từng kẻ địch trong vùng chiêu. '
            'Gear 3 và Gear 4 có thể đi chậm khi đấm. Gear 4 đi nhanh hơn, đấm xa hơn và mạnh hơn. '
            'Hút máu 20% lượng máu địch mất. Mỗi cú trúng liên tiếp cộng 4 điểm phần trăm xuyên giáp '
            'cho cú tiếp theo trên cùng mục tiêu, tối đa 24. Thả phím, cạn nội năng hoặc bị ngắt chiêu sẽ dừng đấm.'),
    EVOLUTION: ('Tiến hóa Gear', 'Đến mốc thời gian, R tự chuyển sang tiến hóa. Bấm R để nâng một Gear '
                'ngay cả khi đang giao tranh. Gear được giữ đến hết trận.'),
    HAKI: ('Haki', 'Bật Haki trong 6 giây khi đang chờ mốc tiến hóa hoặc đã ở Gear 4, kể cả khi ở xa địch. '
           'Ở Gear 4, làm choáng kẻ địch trong vòng Bá Vương ngay khi kích hoạt.'),
}


def kit_payload():
    return {
        'tankId': TANK_ID, 'basic': BASIC, 'dash': DASH, 'punch': PUNCH, 'space': SPACE,
        'gatlingHit': GATLING_HIT, 'gatlingTracksTargets': True, 'punchSound': 'zh_CN/sound/bullet/jurenzhiqiang.mp3',
        'evolution': EVOLUTION, 'haki': HAKI, 'markers': FORM_MARKERS, 'hakiMarkers': HAKI_MARKERS,
        'stun': HAKI_STUN, 'shockwaveRadius': SHOCKWAVE_RADIUS, 'channelMarker': CHANNEL_MARKER, 'basicVariants': BASIC_TEMPLATES, 'hakiBasics': HAKI_BASICS,
        'recastMs': RECAST_MS, 'rushCooldown': RUSH_COOLDOWN, 'hakiMs': HAKI_MS, 'hakiCooldown': HAKI_COOLDOWN,
        'muzzle': MUZZLE, 'baseMuzzles': BASE_MUZZLES,
        'stages': [{
            'seconds': g.seconds, 'level': g.level, 'dashRange': g.dash_range, 'dashSpeed': g.dash_speed,
            'punchRange': g.punch_range, 'punchWidth': g.punch_width,
            'channelMs': g.channel_ms, 'channelRange': g.channel_range, 'channelAngle': g.channel_angle,
            'channelHits': g.channel_hits, 'channelStartRange': g.channel_start_range,
            'channelStartAngle': g.channel_start_angle, 'channelMovement': g.channel_movement,
            'fistScale': g.fist_scale, 'fistPlayback': g.fist_playback,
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
