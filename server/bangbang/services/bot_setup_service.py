"""Next-match settings, separate from the active room's durable snapshot."""
import json
import random
from bangbang.ai import cosmetics as bot_cosmetics
from bangbang.ai import loadouts as bot_loadouts

from bangbang.persistence.roster_policy import RETIRED_TANKS, is_retired_tank
from bangbang.persistence.storage import connection, setting_key

SETTING = 'pk_bot_setup'
ALL_AI_TANKS = {10000019:'Gundam',10000001:'Iron Man',10000056:'Quan Vũ',
            10000031:'Captain',10000065:'Tiên Cá',10000003:'Panda',
            10000029:'Chopper',10000032:'Teddy Bear',10000041:'Legolas',10000063:'Thạch Sanh',
            10000002:'Groot',10000037:'Hồ Lô',10000073:'Baymax',10000085:'Athena',
            10000039:'Thor',10000047:'Pikachu',10000043:'Thánh Gióng',
            10000069:'Bò Cạp Độc',10000089:'Star Lord',
            10000034:'Hulk',10000036:'Ngộ Không',10000046:'Luffy',
            10000066:'Edwina Knight',10000103:'Ngưu Ma Vương',
            10000067:'Triệu Vân',10000075:'Lữ Bố',10000077:'Zoro',
            10000081:'Kiếm Thần',10000096:'Kirito',10000099:'Hoa Mộc Lan',
            10000045:'Bọt Biển',10000074:'Điêu Thuyền',10000107:'Hikari',
            10000086:'Cửu Vĩ Hồ',10000106:'Elsa',10000079:'Thủy Tinh',
            10000105:'Hỏa Thần',10000112:'Chu Du',10000058:'Medusa',
            10000088:'Gilgamesh',10000098:'Tư Mã Ý',
            10000008:'Spider Man',10000100:'Black Panther',10000078:'Mikasa',
            10000110:'Aquaman',10000111:'Tsubasa',
            10000048:'Sát thủ',10000030:'Dark Knight',10000071:'Joker',
            10000114:'Night Wing',10000108:'Shadowblade',
            10000038:'Ghost Rider',10000059:'Phượng Hoàng Lửa',10000070:'Deadpool',10000076:'Kaneki - Ghoul',
            10000051:'Sơn Tinh',10000042:'Songoku',10000064:'Ichigo',10000062:'Optimus Prime',10000082:'Na Tra',
            10000061:'Thiên Thần',10000092:'Hades',10000044:'Naruto',10000093:'Sasuke',
            10000049:'Transformer',10000053:'Superman',10000090:'Natsu',10000104:'Falcon',10000102:'Saitama',
            10000033:'Pea Shooter',10000101:'Sniper',10000052:'Bí Ngô Vương',10000060:'Minion',10000095:'Kurumi',
            10000035:'Pegasus',10000040:'Người Sói',10000072:'Apocalypse',10000087:'Dương Tiễn',
            10000050:'Thợ Săn Thời Gian',10000109:'Thạch Thần',10000083:'Doctor Strange',10000080:'Doraemon',
            10000054:'Ông già Noel',10000057:'Dracula',10000091:'Tào Tháo',10000115:'Daredevil',10000084:'Gia Cát Lượng',10000055:'Kakashi',10000094:'Lạc Long Quân',10000097:'Magneto',10000113:'Nữ Thần Thời Gian'}
AI_TANKS = {k: v for k, v in ALL_AI_TANKS.items() if k not in RETIRED_TANKS}
# Same verified fallback approved for the playable base tank on 28/09.
# It changes presentation only; the default 452 still has missing body/cannon.
AI_EXTERNALS = {10000063:453,10000002:833,10000103:825,10000096:782,10000107:866,10000105:872,10000098:869,10000111:887,10000082:642,10000090:723,10000060:10507,10000109:882,10000084:662}
PK_MAPS=(1,4,17,18,19,20,21,34,35,36)
BOT_MAPS=(70,30,40,7,9,10,12,14,37,50,169,170,*PK_MAPS)
TEAM_SIZES=(1,3,5)
MAP_CATEGORIES=('pk','occupy','base','escort','death')

MAP_REGISTRY={
    'pk_robo':dict(mode='pk_robo',map_id=19,category='pk',group='PK',name='Robo – Star Wars',wire_mode=3,
        room_name='PK Robo - 25 điểm / 4 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=240,
        objective='Tiêu diệt đối thủ, kiếm điểm',playable=True),
    'pk_maya':dict(mode='pk_maya',map_id=1,category='pk',group='PK',name='Lời Tiên Tri Maya',wire_mode=3,
        room_name='PK Lời Tiên Tri Maya - 25 điểm / 4 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=240,
        objective='Diệt đối thủ, hoàn thành nhiệm vụ Tù Trưởng',playable=True),
    'pk_snow':dict(mode='pk_snow',map_id=4,category='pk',group='PK',name='Băng Thiên Tuyết Địa',wire_mode=3,
        room_name='PK Băng Thiên Tuyết Địa - 25 điểm / 4 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=240,
        objective='Tiêu diệt đối thủ, kiếm điểm',playable=True),
    'pk_fastfood':dict(mode='pk_fastfood',map_id=17,category='pk',group='PK',name='Quán Ăn Vui Vẻ',wire_mode=3,
        room_name='PK Quán Ăn Vui Vẻ - 25 điểm / 4 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=240,
        objective='Diệt đối thủ, tận dụng trụ hồi phục',playable=True),
    'pk_totem':dict(mode='pk_totem',map_id=18,category='pk',group='PK',name='Vật Tổ',wire_mode=3,
        room_name='PK Vật Tổ - 25 điểm / 3 phút 30 giây',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=210,
        objective='Diệt đối thủ, tranh đoạt Vật Tổ',playable=True),
    'pk_cow':dict(mode='pk_cow',map_id=20,category='pk',group='PK',name='Dắt Bò',wire_mode=3,
        room_name='PK Dắt bò - 25 điểm / 4 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=240,
        objective='Dẫn bò đối phương về chuồng đội mình',playable=True),
    'pk_lightning':dict(mode='pk_lightning',map_id=21,category='pk',group='PK',name='Điện Chớp Sấm Rền',wire_mode=3,
        room_name='PK Điện Chớp Sấm Rền - 25 điểm / 4 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=240,
        objective='Diệt đối thủ, kiểm soát trụ năng lượng',playable=True),
    'pk_polar':dict(mode='pk_polar',map_id=34,category='pk',group='PK',name='Tiền Đồn Cực Địa',wire_mode=3,
        room_name='PK Tiền Đồn Cực Địa - 25 điểm / 3 phút 30 giây',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=210,
        objective='Tiêu diệt đối thủ, kiếm điểm',playable=True),
    'pk_fortress':dict(mode='pk_fortress',map_id=35,category='pk',group='PK',name='Pháo Đài Không Gian',wire_mode=3,
        room_name='PK Pháo Đài Không Gian - 25 điểm / 4 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=240,
        objective='Diệt đối thủ, tận dụng cổng dịch chuyển',playable=True),
    'pk_mine':dict(mode='pk_mine',map_id=36,category='pk',group='PK',name='Khu Mỏ Phóng Xạ',wire_mode=3,
        room_name='PK Khu Mỏ Phóng Xạ - 25 điểm / 4 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=240,
        objective='Hộ tống xe mỏ về căn cứ',playable=True),
    'occupy_desert':dict(mode='occupy_desert',map_id=7,category='occupy',group='Chiếm cứ điểm',name='Việt Dã',wire_mode=2,
        room_name='Chiếm cờ Việt Dã - 1.000 điểm / 10 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=600,
        objective='Giữ cứ điểm · 1.000 điểm · 10 phút',playable=True),
    'occupy_tomb':dict(mode='occupy_tomb',map_id=9,category='occupy',group='Chiếm cứ điểm',name='Cổ Mộ',wire_mode=2,
        room_name='Chiếm cờ Cổ Mộ - 1.000 điểm / 10 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=600,
        objective='Giữ cứ điểm · 1.000 điểm · 10 phút',playable=True),
    'occupy_freight':dict(mode='occupy_freight',map_id=10,category='occupy',group='Chiếm cứ điểm',name='Trung Tâm Vận Chuyển',wire_mode=2,
        room_name='Chiếm cờ Trung Tâm Vận Chuyển - 1.000 điểm / 10 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=600,
        objective='Giữ cứ điểm · 1.000 điểm · 10 phút',playable=True),
    'occupy_military':dict(mode='occupy_military',map_id=37,category='occupy',group='Chiếm cứ điểm',name='Quân Khu Tử Thần',wire_mode=2,
        room_name='Chiếm cờ Quân Khu Tử Thần - 1.000 điểm / 10 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=600,
        objective='Giữ cứ điểm · 1.000 điểm · 10 phút',playable=True),
    'occupy_quicksand':dict(mode='occupy_quicksand',map_id=170,category='occupy',group='Chiếm cứ điểm',name='Vùng Cát Lún',wire_mode=2,
        room_name='Chiếm cờ Vùng Cát Lún - 1.000 điểm / 10 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=600,
        objective='Giữ cứ điểm · 1.000 điểm · 10 phút',playable=True),
    'base_mineral':dict(mode='base_mineral',map_id=12,category='base',group='Phá trụ',name='Tranh Đoạt Tinh Khoáng',wire_mode=1,
        room_name='Phá nhà Tranh Đoạt Tinh Khoáng - 15 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=900,
        objective='Phá hủy căn cứ đối phương · 15 phút',playable=True),
    'base_ruins':dict(mode='base_ruins',map_id=14,category='base',group='Phá trụ',name='Di Tích Maya',wire_mode=1,
        room_name='Phá nhà Di Tích Maya - 15 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=900,
        objective='Phá hủy căn cứ đối phương · 15 phút',playable=True),
    'base_town':dict(mode='base_town',map_id=50,category='base',group='Phá trụ',name='Thị Trấn Ánh Dương',wire_mode=1,
        room_name='Phá nhà Thị Trấn Ánh Dương - 15 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=900,
        objective='Phá hủy căn cứ đối phương · 15 phút',playable=True),
    'base_polar':dict(mode='base_polar',map_id=169,category='base',group='Phá trụ',name='Địa Cực Dota',wire_mode=1,
        room_name='Phá nhà Địa Cực Dota - 15 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=900,
        objective='Phá hủy căn cứ đối phương · 15 phút',playable=True),
    'escort_bomb':dict(mode='escort_bomb',map_id=70,category='escort',group='Hộ tống',name='Hộ Tống Xe Bom',wire_mode=1,
        room_name='Hộ tống xe bom - về đích / 15 phút',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=900,
        objective='Hộ tống xe bom về đích · 15 phút',playable=True),
    'death_mine':dict(mode='death_mine',map_id=30,category='death',group='Sinh Tử',name='Mỏ Khoáng Sụp Đổ',wire_mode=4,
        room_name='Sinh Tử Mỏ Khoáng Sụp Đổ - thắng 2 vòng',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=150,
        objective='Một mạng mỗi vòng · Thắng 2 vòng',playable=True),
    'death_city':dict(mode='death_city',map_id=40,category='death',group='Sinh Tử',name='Thành Tận Thế',wire_mode=4,
        room_name='Sinh Tử Thành Tận Thế - thắng 2 vòng',team_sizes=(1,3,5),min_per_side=1,max_per_side=5,
        supports_multiplayer=True,supports_bot_ai=('legacy','elite_v1'),duration_sec=150,
        objective='Một mạng mỗi vòng · Thắng 2 vòng',playable=True),
    'test_desert':dict(mode='test_desert',map_id=7,category='practice',group='Luyện tập',name='Việt Dã luyện tập',wire_mode=2,
        room_name='Phòng test tank - Việt Dã',team_sizes=(1,),min_per_side=1,max_per_side=5,
        supports_multiplayer=False,supports_bot_ai=('legacy',),duration_sec=0,
        objective='Luyện chiêu · 5 tank Lv6 · Hồi sinh sau 5 giây · Không giới hạn giờ',playable=True),
}
MULTIPLAYER_MODES=tuple(k for k,v in MAP_REGISTRY.items() if v['supports_multiplayer'])
RANDOM_POOLS={
    'random':MULTIPLAYER_MODES,
    'random_pk':tuple(k for k in MULTIPLAYER_MODES if MAP_REGISTRY[k]['category']=='pk'),
    'random_occupy':tuple(k for k in MULTIPLAYER_MODES if MAP_REGISTRY[k]['category']=='occupy'),
    'random_base':tuple(k for k in MULTIPLAYER_MODES if MAP_REGISTRY[k]['category']=='base'),
    'random_escort':tuple(k for k in MULTIPLAYER_MODES if MAP_REGISTRY[k]['category']=='escort'),
    'random_death':tuple(k for k in MULTIPLAYER_MODES if MAP_REGISTRY[k]['category']=='death'),
}
MODE_MAPS={'escort_bomb':70,'death_city':40,'death_mine':30,'base_polar':169,'base_ruins':14,'base_mineral':12,'base_town':50,'pk_mine':36,'pk_fortress':35,'pk_polar':34,'pk_lightning':21,'pk_fastfood':17,'pk_snow':4,'pk_maya':1,'occupy_quicksand':170,'occupy_military':37,'occupy_freight':10,'occupy_tomb':9,'occupy_desert':7,'pk_robo':19,'pk_cow':20,'pk_totem':18,'test':101,'test_desert':7}
for _rand_key in RANDOM_POOLS:
    MODE_MAPS[_rand_key]=0
# Clear ground on the east side of map 7, 180px minimum spacing. These are
# room-specific positions; the original map spawns/terrain stay unchanged.
TEST_DESERT_TANKS=(10000019,10000003,10000034,10000042,10000044)
TEST_DESERT_POSITIONS=((1380,636),(1560,636),(1380,816),(1560,816),(1470,996))


def is_random_mode(mode):
    return isinstance(mode,str) and mode in RANDOM_POOLS


def is_multiplayer_mode(mode):
    return isinstance(mode,str) and (mode in RANDOM_POOLS or (mode in MAP_REGISTRY and MAP_REGISTRY[mode]['supports_multiplayer']))


def mode_for_map_id(map_id, *, tank_test=False):
    if tank_test and int(map_id)==7:
        return 'test_desert'
    for key in MULTIPLAYER_MODES:
        if MAP_REGISTRY[key]['map_id']==int(map_id):
            return key
    return None


def resolve_mode(mode, *, rng=None, multiplayer=False, exclude_map_id=None, team_size=None):
    """Resolve a concrete or random mode to (mode_key, entry), rejecting invalid/unplayable maps."""
    if not isinstance(mode,str):
        raise ValueError('Chế độ hoặc bản đồ không hợp lệ.')
    if mode in RANDOM_POOLS:
        pool=[k for k in RANDOM_POOLS[mode]
              if MAP_REGISTRY[k]['playable']
              and (not multiplayer or MAP_REGISTRY[k]['supports_multiplayer'])
              and (team_size is None or team_size in MAP_REGISTRY[k]['team_sizes'])]
        if not pool:
            raise ValueError('Không có bản đồ hợp lệ nào khớp với chế độ ngẫu nhiên đã chọn.')
        if exclude_map_id is not None and len(pool)>1:
            filtered=[k for k in pool if MAP_REGISTRY[k]['map_id']!=exclude_map_id]
            if filtered:
                pool=filtered
        chosen=(rng or random.SystemRandom()).choice(pool)
        return chosen,MAP_REGISTRY[chosen]
    entry=MAP_REGISTRY.get(mode)
    if not entry or not entry['playable']:
        raise ValueError('Bản đồ chưa được hỗ trợ hoặc thiếu tài nguyên.')
    if multiplayer and not entry['supports_multiplayer']:
        raise ValueError('Bản đồ này không hỗ trợ phòng nhiều người chơi.')
    if team_size is not None and team_size not in entry['team_sizes']:
        raise ValueError(f'Bản đồ {entry["name"]} không hỗ trợ đội hình {team_size}v{team_size}.')
    return mode,entry


def validate_map_compatibility(mode, *, allies=None, enemies=None, bot_ai='legacy',
                               bot_ai_allies=None, bot_ai_enemies=None,
                               team_size=None, multiplayer=False, map_id=None):
    """Authoritative compatibility validation across map, mode, team size, tank counts, and bot AI."""
    if team_size is not None:
        if type(team_size) is not int or team_size not in TEAM_SIZES:
            raise ValueError('Quy mô đội hình phải là 1v1, 3v3 hoặc 5v5.')
    if mode=='test' and not multiplayer:
        return dict(mode='test',map_id=101,team_size=team_size)
    if mode in RANDOM_POOLS:
        pool=[MAP_REGISTRY[k] for k in RANDOM_POOLS[mode]
              if MAP_REGISTRY[k]['playable']
              and (not multiplayer or MAP_REGISTRY[k]['supports_multiplayer'])
              and (team_size is None or team_size in MAP_REGISTRY[k]['team_sizes'])]
        if not pool:
            raise ValueError('Không có bản đồ khả dụng cho lựa chọn ngẫu nhiên này.')
        allowed_ai=set(pool[0]['supports_bot_ai'])
        for item in pool[1:]:
            allowed_ai&=set(item['supports_bot_ai'])
        if map_id is not None and map_id!=0 and map_id not in {item['map_id'] for item in pool}:
            raise ValueError('Mã bản đồ không khớp nhóm bản đồ ngẫu nhiên đã chọn.')
        max_side=min(item['max_per_side'] for item in pool)
    else:
        _,entry=resolve_mode(mode,multiplayer=multiplayer,team_size=team_size)
        if map_id is not None and map_id!=entry['map_id']:
            raise ValueError('Mã bản đồ không khớp chế độ đã chọn.')
        allowed_ai=set(entry['supports_bot_ai'])
        max_side=entry['max_per_side']
    for policy in (bot_ai,bot_ai_allies,bot_ai_enemies):
        if policy is not None and policy not in allowed_ai:
            raise ValueError('Loại bot AI không tương thích với bản đồ đã chọn.')
    cap=team_size if team_size is not None else max_side
    if allies is not None:
        if len(allies)>max(0,cap-1):
            raise ValueError(f'Số bot cùng đội vượt quá giới hạn đội hình {cap}v{cap}.')
    if enemies is not None:
        if len(enemies)>cap:
            raise ValueError(f'Số bot đối thủ vượt quá giới hạn đội hình {cap}v{cap}.')
    return dict(mode=mode,team_size=team_size,max_per_side=cap)


def room_map_config(mode, *, rng=None, multiplayer=False, exclude_map_id=None, team_size=None):
    """Build authoritative room map fields for a concrete or random mode."""
    if team_size is not None and (type(team_size) is not int or team_size not in TEAM_SIZES):
        raise ValueError('Quy mô đội hình phải là 1v1, 3v3 hoặc 5v5.')
    resolved_mode,entry=resolve_mode(mode,rng=rng,multiplayer=multiplayer,
                                     exclude_map_id=exclude_map_id,team_size=team_size)
    size=team_size if team_size is not None else 5
    return dict(map_id=entry['map_id'],mode=entry['wire_mode'],mode_key=resolved_mode,
                room_type=2,name=entry['room_name'],tank_test=(resolved_mode=='test_desert'),
                team_size=size,max_num=size*2,min_num=2)


def classify_all_maps(db=None):
    """Read-only audit classifying every client_MapTemplate_table entry."""
    if db is None:
        with connection() as opened:
            return classify_all_maps(opened)
    from bangbang.gameplay.modes.pve.pve_catalog import MAPS as PVE_MAPS, HARD_TO_NORMAL
    rows=db.execute('SELECT nMapId,szMapName,szGameMode,iMapType,nModeType FROM client_MapTemplate_table ORDER BY CAST(nMapId AS INTEGER)').fetchall()
    geom_ids={int(r[0].split('_')[-1]) for r in db.execute("SELECT name FROM settings WHERE name LIKE 'battle_map_%'") if r[0].split('_')[-1].isdigit()}
    pvp_set=set(BOT_MAPS)
    pve_set=set(PVE_MAPS)
    hard_set=set(HARD_TO_NORMAL)
    playable=[];missing_assets=[];incomplete_rules=[]
    counts=dict(total_db=len(rows),regular_pvp=0,pve_normal=0,pve_hard=0,world_boss=0,tank_test=0,unsupported=0)
    for row in rows:
        mid=int(row[0])
        info=dict(map_id=mid,raw_name=row[1] or '',raw_mode=row[2] or '',map_type=row[3],mode_type=row[4])
        if mid in pvp_set and mid in geom_ids:
            counts['regular_pvp']+=1
            info['bucket']='regular_pvp'
            playable.append(info)
        elif mid in pve_set and mid in geom_ids:
            counts['pve_normal']+=1
            info['bucket']='pve_normal'
            playable.append(info)
        elif mid in hard_set and HARD_TO_NORMAL[mid] in geom_ids:
            counts['pve_hard']+=1
            info['bucket']='pve_hard'
            playable.append(info)
        elif mid==40002:
            counts['world_boss']+=1
            info['bucket']='world_boss'
            playable.append(info)
        elif mid==101:
            counts['tank_test']+=1
            info['bucket']='tank_test'
            info['reason']='missing_html5_battle_catalog'
            missing_assets.append(info)
        else:
            counts['unsupported']+=1
            info['bucket']='unsupported'
            info['reason']='incomplete_server_rules_and_assets'
            incomplete_rules.append(info)
    return dict(counts=counts,playable=playable,missing_assets=missing_assets,
                incomplete_rules=incomplete_rules,practice_aliases=['test_desert'])


def default_setup():
    return dict(mode='pk_robo',allies=[5]*4,enemies=[5]*5,quanvu_execute_hint=False,bot_guild=False,bot_crystals=False,bot_military=False,bot_ai='legacy',bot_ai_allies='legacy',bot_ai_enemies='legacy')


def validate_setup(value):
    if not isinstance(value,dict) or value.get('mode') not in MODE_MAPS:
        raise ValueError('Chọn bản đồ hợp lệ (PK, Chiếm cứ điểm, Phá trụ, Hộ tống, Sinh Tử, Ngẫu nhiên hoặc Luyện tập).')
    out = {'mode':value['mode']}
    for key,minimum,maximum in (('allies',0,4),('enemies',0,5)):
        levels = value.get(key)
        if (not isinstance(levels,list) or not minimum<=len(levels)<=maximum
                or any(type(level) is not int or not 1<=level<=6 for level in levels)):
            raise ValueError('Mỗi bot cần cấp tank từ 1 đến 6; tối đa 5 xe mỗi phe.')
        out[key] = list(levels)
    team_size=value.get('team_size')
    if team_size is not None:
        if type(team_size) is not int or team_size not in TEAM_SIZES:
            raise ValueError('Quy mô đội hình phải là 1v1, 3v3 hoặc 5v5.')
        out['team_size']=team_size
    hint=value.get('quanvu_execute_hint',False)
    if type(hint) is not bool:
        raise ValueError('Gợi ý trảm Quan Vũ cần chọn bật hoặc tắt.')
    out['quanvu_execute_hint']=hint
    from bangbang.ai.policy import validate as validate_policy
    out['bot_ai']=validate_policy(value.get('bot_ai','legacy'))
    for side in ('allies','enemies'):
        out['bot_ai_'+side]=validate_policy(value.get('bot_ai_'+side,out['bot_ai']))
    for flag in ('bot_guild','bot_crystals','bot_military'):
        value_flag=value.get(flag,False)
        if type(value_flag) is not bool:raise ValueError('Trang bị bot cần chọn bật hoặc tắt.')
        out[flag]=value_flag
    if out['mode']=='test_desert':
        out.update(allies=[],enemies=[6]*5,bot_ai='legacy',bot_ai_allies='legacy',bot_ai_enemies='legacy')
        out.pop('team_size',None)
    elif out['mode']!='test':
        validate_map_compatibility(
            out['mode'],
            allies=out['allies'],
            enemies=out['enemies'],
            bot_ai=out['bot_ai'],
            bot_ai_allies=out['bot_ai_allies'],
            bot_ai_enemies=out['bot_ai_enemies'],
            team_size=out.get('team_size'),
            multiplayer=False,
        )
    return out


def load_setup(db=None):
    if db is None:
        with connection() as opened:
            return load_setup(opened)
    row = db.execute('SELECT value FROM settings WHERE name=?',(setting_key(SETTING),)).fetchone()
    return validate_setup(json.loads(row[0])) if row else default_setup()


def save_setup(value):
    value = validate_setup(value)
    with connection(write=True) as db:
        db.execute('INSERT INTO settings(name,value) VALUES (?,?) '
                   'ON CONFLICT(name) DO UPDATE SET value=excluded.value',
                   (setting_key(SETTING),json.dumps(value)))
    return value


def make_roster(setup, rng=None, player_tank=None):
    """Roll once per room. Levels don't enter tank choice or AI policy."""
    rng = rng or random.SystemRandom()
    roster = []
    for side in ('enemies','allies'):
        pool=[t for t in AI_TANKS if side!='allies' or t!=player_tank]
        fixed=setup.get('mode')=='test_desert'
        levels=([6]*5 if side=='enemies' else []) if fixed else setup[side]
        tanks=TEST_DESERT_TANKS if fixed else rng.sample(pool,len(levels))
        for tank,level in zip(tanks,levels):
            ident = len(roster)+2
            roster.append(dict(object_id=ident,acct_id=88888886+ident,
                char_uuid=f'robot-pk-{ident}',name=f'{AI_TANKS[tank]} {ident-1}',
                tank_id=tank,tank_level=level,tank_ext=AI_EXTERNALS.get(tank,0),tank_strength=0,
                side=side,ready=1,in_room=True))
            if fixed:
                roster[-1]['test_spawn']=TEST_DESERT_POSITIONS[ident-2]
            else:
                bot_cosmetics.roll(roster[-1],rng)
            bot_loadouts.apply(roster[-1],setup)
    return roster


def unique_room_roster(state,rng=None):
    """Changing the human's tank only rerolls conflicting lobby bots."""
    if state.get('battle') or (state.get('room') or {}).get('map_id') not in BOT_MAPS:return []
    if (state.get('room') or {}).get('ranked') and state.get('rank_bot_roster'):
        from bangbang.services.ranked_service import stable_room_roster
        return stable_room_roster(state)
    rng=rng or random.SystemRandom();changed=[]
    for side in ('enemies','allies'):
        bots=[b for b in state.get('bots',[]) if b['side']==side and b.get('in_room',True)]
        used={state['tank_id']} if side=='allies' else set()
        conflicts=[]
        for bot in bots:
            if is_retired_tank(bot['tank_id']) or bot['tank_id'] in used:
                conflicts.append(bot)
            else:
                used.add(bot['tank_id'])
        pool=[t for t in AI_TANKS if t not in used]
        for bot,tank in zip(conflicts,rng.sample(pool,len(conflicts))):
            bot.update(tank_id=tank,tank_ext=AI_EXTERNALS.get(tank,0),name=f'{AI_TANKS[tank]} {bot["object_id"]-1}')
            if not (state.get('room') or {}).get('tank_test'):
                bot_cosmetics.roll(bot,rng,skin_only=True)
            bot_loadouts.apply(bot,state.get('room') or {})
            changed.append(bot)
    return changed


def room_bots(state):
    if (state.get('room') or {}).get('room_type') in (4,7):return []
    if (state.get('room') or {}).get('map_id') in BOT_MAPS:
        bots=[b for b in state.get('bots',[]) if b.get('in_room',True)]
    else:
        bots=[state[k] for k in ('bot','ally_bot') if state.get(k) and state[k].get('in_room',True)]
    for bot in bots:
        bot['avatar']=bot_cosmetics.valid_avatar(bot.get('avatar'))
    return bots


def configure_room(state, db, *, setup=None, rng=None):
    """Apply web choices only when creating a room, never to an active match."""
    setup=load_setup(db) if setup is None else validate_setup(setup)
    room=state['room']
    room['quanvu_execute_hint']=setup['quanvu_execute_hint']
    room.update({key:setup[key] for key in ('bot_guild','bot_crystals','bot_military')})
    if setup['mode']=='test':
        room['tank_test']=False
        camp=int(room.get('camp',1))
        room['bot_ai_camps']={str(camp):setup['bot_ai_allies'],str(3-camp):setup['bot_ai_enemies']}
        if setup['bot_ai']=='elite_v1':
            room['bot_ai']=setup['bot_ai']
        else:
            room.pop('bot_ai',None)
        from bangbang.services.battle_entry import ensure_test_ally
        room.update(map_id=101,mode=1,room_type=1)
        state.pop('bots',None)
        state['bot']['in_room']=True
        ensure_test_ally(state)['in_room']=True
        return
    resolved_mode,entry=resolve_mode(setup['mode'],rng=rng,multiplayer=False,team_size=setup.get('team_size'))
    room['tank_test']=resolved_mode=='test_desert'
    camp=int(room.get('camp',1))
    if not room['tank_test']:
        room['bot_ai_camps']={str(camp):setup['bot_ai_allies'],str(3-camp):setup['bot_ai_enemies']}
    else:
        room.pop('bot_ai_camps',None)
    if setup['bot_ai']=='elite_v1' and not room['tank_test']:
        room['bot_ai']=setup['bot_ai']
    else:
        room.pop('bot_ai',None)
    team_size=setup.get('team_size')
    if team_size is None:
        team_size=5
    room.update(map_id=entry['map_id'],mode=entry['wire_mode'],mode_key=resolved_mode,
                room_type=2,name=entry['room_name'],team_size=team_size,max_num=team_size*2)
    resolved_setup=dict(setup,mode=resolved_mode)
    state['bots']=make_roster(resolved_setup,rng=rng,player_tank=state['tank_id'])
    state['bot_cosmetics_prepared']=True
