"""M9.3 automated asset verification suite.

Verifies:
1. Normal shop catalog revision integrity and all 207 offers resolve to case-exact
   on-disk image files with matching SHA-256 and exact pixel dimensions.
2. All 14 Tab 2 Tank offers use crisp >=200x200 tank portraits (no 24x24 micro icons).
3. All 30 Tab 7 Skin offers resolve to case-exact on-disk images with valid frames.
4. All 91 base tanks (including the 13 previously blank selectionHead-only tanks) and
   all ready skins across garage + M81333/34/35 packs resolve to case-exact on-disk
   images via portraits or selectionHeads.
5. All cosmetic shop items resolve to case-exact on-disk images.
6. guild_view.css has no hardcoded root-only /html5/ asset URLs.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import struct
import sys

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / 'assets'
HTML5_DIR = ASSETS_DIR / 'html5'
sys.path.insert(0, str(ROOT / 'server'))

from bangbang.services import normal_shop_service

_DIR_CACHE: dict[Path, set[str]] = {}


def case_exact_path(url: str) -> Path:
    assert isinstance(url, str) and url.startswith(('/rez/', '/html5/')), f'Unexpected asset URL: {url!r}'
    assert '..' not in url.split('/'), f'Path traversal in URL: {url!r}'
    cur = ASSETS_DIR
    for part in url.lstrip('/').split('/'):
        if not part:
            continue
        entries = _DIR_CACHE.get(cur)
        if entries is None:
            assert cur.is_dir(), f'Missing directory on disk: {cur} (for {url})'
            entries = set(os.listdir(cur))
            _DIR_CACHE[cur] = entries
        assert part in entries, f'Case-exact file/dir missing: {part!r} in {cur} (for {url})'
        cur = cur / part
    assert cur.is_file(), f'Expected file on disk: {cur} (for {url})'
    return cur


def image_dimensions(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    if data[:8] == b'\x89PNG\r\n\x1a\n':
        return struct.unpack('>II', data[16:24])
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        chunk = data[12:16]
        if chunk == b'VP8X':
            w = 1 + int.from_bytes(data[24:27], 'little')
            h = 1 + int.from_bytes(data[27:30], 'little')
            return w, h
        if chunk == b'VP8L':
            bits = int.from_bytes(data[21:25], 'little')
            return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
        if chunk == b'VP8 ':
            w, h = struct.unpack('<HH', data[26:30])
            return w & 0x3FFF, h & 0x3FFF
    if data[:2] == b'\xff\xd8':
        i = 2
        while i < len(data) - 9:
            if data[i] != 0xFF:
                i += 1
                continue
            marker = data[i + 1]
            if marker in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack('>HH', data[i + 5:i + 9])
                return w, h
            length = struct.unpack('>H', data[i + 2:i + 4])[0]
            i += 2 + length
    if data[:6] in (b'GIF87a', b'GIF89a'):
        return struct.unpack('<HH', data[6:10])
    raise AssertionError(f'Unrecognized image format: {path}')


def test_normal_shop_catalog() -> None:
    normal_shop_service.catalog.cache_clear()
    catalog = normal_shop_service.catalog()
    public = normal_shop_service.public_catalog()
    assert catalog['revision'] == public['revision']
    offers = catalog['offers']
    assert len(offers) >= 200, f'Expected >=200 shop offers, got {len(offers)}'

    tank_offers = []
    skin_offers = []
    for offer in offers:
        icon = offer['icon']
        url = icon['url']
        path = case_exact_path(url)
        raw = path.read_bytes()
        sha = hashlib.sha256(raw).hexdigest()
        assert sha == icon['sha256'], f'SHA-256 mismatch for goodsId={offer["goodsId"]} ({url})'
        w, h = image_dimensions(path)
        assert (w, h) == (icon['width'], icon['height']), (
            f'Dimension mismatch for goodsId={offer["goodsId"]} ({url}): disk={w}x{h} catalog={icon["width"]}x{icon["height"]}'
        )
        frame = icon.get('frame')
        if frame is not None:
            assert frame['x'] >= 0 and frame['y'] >= 0
            assert frame['w'] >= 1 and frame['h'] >= 1
            assert frame['x'] + frame['w'] <= w and frame['y'] + frame['h'] <= h
        if offer.get('grantKind') == 'tank':
            tank_offers.append(offer)
            assert '/avatar/micro/' not in url, f'Tank offer still uses 24x24 micro icon: {offer["goodsId"]} {url}'
            assert w >= 200 and h >= 200, f'Tank offer icon too small ({w}x{h}): {offer["goodsId"]} {url}'
        if offer.get('tab') == 7:
            skin_offers.append(offer)
            eff_w = frame['w'] if frame else w
            eff_h = frame['h'] if frame else h
            assert eff_w >= 64 and eff_h >= 64, f'Skin offer icon too small ({eff_w}x{eff_h}): {offer["goodsId"]}'

    assert len(tank_offers) == 14, f'Expected 14 tank offers, got {len(tank_offers)}'
    assert len(skin_offers) == 30, f'Expected 30 skin offers, got {len(skin_offers)}'
    print(f'[OK] normal_shop_catalog: {len(offers)} offers verified ({len(tank_offers)} tanks >=200px, {len(skin_offers)} skins, 0 case/hash/dim errors)')


def _load_json(name: str) -> dict:
    return json.loads((HTML5_DIR / name).read_text(encoding='utf-8'))


def _portrait_url(entry: dict | None) -> str | None:
    if not isinstance(entry, dict):
        return None
    for key in ('asset', 'source'):
        val = entry.get(key)
        if isinstance(val, dict) and isinstance(val.get('url'), str):
            return val['url']
    anim = entry.get('animation')
    if isinstance(anim, dict):
        if isinstance(anim.get('url'), str):
            return anim['url']
        for layer in anim.get('layers', []):
            if isinstance(layer, dict) and isinstance(layer.get('url'), str):
                return layer['url']
    if isinstance(entry.get('stillUrl'), str):
        return entry['stillUrl']
    if isinstance(entry.get('url'), str):
        return entry['url']
    return None


def test_garage_tanks_and_skins_resolution() -> None:
    garage = _load_json('m8_garage_catalog.json')
    m7 = _load_json('m7_robo_ui_catalog.json')
    m81 = _load_json('m81_panel_catalog.json')
    m82 = _load_json('m82_animation_catalog.json')

    portraits: dict[str, dict] = dict(m7.get('portraits', {}))
    selection_heads: dict[str, dict] = {
        **m81.get('selectionHeads', {}),
        **m82.get('selectionHeads', {}),
    }

    # Merge supplemental tank & skin packs the same way M8UIAssets.load() does.
    for extra_name in (
        'm81319_tanks_catalog.json',
        'm81333_skins_catalog.json',
        'm81333_lac_skin_catalog.json',
        'm81334_skins_catalog.json',
        'm81335_skins_catalog.json',
        'm81338_level_looks_catalog.json',
    ):
        extra = _load_json(extra_name)
        for key in ('portraits', 'hudPortraits'):
            if isinstance(extra.get(key), dict):
                portraits.update(extra[key])
        if isinstance(extra.get('selectionHeads'), dict):
            selection_heads.update(extra['selectionHeads'])
        # Skin packs also carry nested assets / hudPortraits under entries
        for skin in extra.get('skins', []) if isinstance(extra.get('skins'), list) else []:
            ext = str(skin.get('externalId') or '')
            if ext and isinstance(skin.get('portrait'), dict):
                portraits[ext] = skin['portrait']
            if ext and isinstance(skin.get('selectionHead'), dict):
                selection_heads[ext] = skin['selectionHead']
        # Some packs store tank/skin records keyed by id under `tanks` or `entries`
        for section in ('tanks', 'entries', 'looks'):
            sec = extra.get(section)
            if isinstance(sec, dict):
                for rec in sec.values():
                    if not isinstance(rec, dict):
                        continue
                    ext = str(rec.get('externalId') or '')
                    if ext and isinstance(rec.get('portrait'), dict):
                        portraits[ext] = rec['portrait']
                    if ext and isinstance(rec.get('selectionHead'), dict):
                        selection_heads[ext] = rec['selectionHead']

    # 1. Verify ALL 91 base tanks resolve to case-exact on-disk images
    tanks = garage['tanks']
    levels = garage['levels']
    resolved_via_portrait = 0
    resolved_via_head = 0
    missing_tanks = []
    for tid_str, tank in tanks.items():
        lvl1 = levels.get(f'{tid_str}:1') or {}
        ext = str(lvl1.get('externalId') or lvl1.get('defaultExternal') or '')
        url = _portrait_url(portraits.get(ext))
        if url:
            case_exact_path(url)
            resolved_via_portrait += 1
            continue
        head = selection_heads.get(ext)
        head_url = _portrait_url(head)
        if head_url:
            case_exact_path(head_url)
            resolved_via_head += 1
            continue
        missing_tanks.append((tid_str, tank.get('name'), ext))

    assert not missing_tanks, f'Tanks missing both portrait and selectionHead: {missing_tanks}'
    assert resolved_via_head >= 13, f'Expected the 13 selectionHead fallback tanks, got {resolved_via_head}'
    print(f'[OK] garage tanks: {len(tanks)}/{len(tanks)} resolved case-exact on disk ({resolved_via_portrait} portraits + {resolved_via_head} selectionHeads)')

    # 2. Verify ALL ready skins in garage resolve to case-exact on-disk images
    ready_skins = [s for s in garage.get('skins', []) if s.get('ready')]
    missing_ready_skins = []
    for skin in ready_skins:
        ext = str(skin.get('externalId') or '')
        url = _portrait_url(portraits.get(ext)) or _portrait_url(selection_heads.get(ext))
        if not url:
            missing_ready_skins.append((skin.get('itemId'), ext))
            continue
        case_exact_path(url)
    assert not missing_ready_skins, f'Ready skins missing image: {missing_ready_skins}'
    print(f'[OK] garage ready skins: {len(ready_skins)}/{len(ready_skins)} resolved case-exact on disk')

    # 3. Verify all cosmetic shop items resolve case-exact on disk
    account = _load_json('m8_account_catalog.json')
    cosmetic_checked = 0
    for item in account.get('cosmetics', []):
        icon = item.get('icon')
        if isinstance(icon, dict) and icon.get('url'):
            case_exact_path(icon['url'])
            cosmetic_checked += 1
    assert cosmetic_checked > 0
    print(f'[OK] cosmetic shop icons: {cosmetic_checked} verified case-exact on disk')


def test_guild_css_subpath_safe() -> None:
    css = (ROOT / 'client/src/styles/guild_view.css').read_text(encoding='utf-8')
    assert "url('/html5/" not in css and 'url("/html5/' not in css, (
        'guild_view.css still contains hardcoded root-only /html5/ URL'
    )
    print('[OK] guild_view.css: no hardcoded root-only /html5/ URLs')


def main() -> None:
    test_normal_shop_catalog()
    test_garage_tanks_and_skins_resolution()
    test_guild_css_subpath_safe()
    print('ALL_M9_ASSET_PYTHON_TESTS_OK')


if __name__ == '__main__':
    main()
