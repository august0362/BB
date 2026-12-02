"""M9.1 Map Selection System — authoritative server tests."""
from __future__ import annotations

import json
from pathlib import Path
import random
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / 'server'
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.persistence import storage
from bangbang.services import bot_setup_service as bot_setup
from bangbang.services.room_service import RoomError, RoomHub, decode_request, encode_reply


def _make_peer_public(account_id: int, name: str) -> dict:
    return dict(name=name, level=25, avatar_id=1, tank_id=10000019, tank_level=5, external_id=0)


def _make_bot(camp: int, level: int = 5, tank_id: int = 10000019) -> dict:
    return dict(
        tank_id=tank_id,
        tank_level=level,
        tank_ext=0,
        tank_strength=0,
        camp=camp,
        side='allies' if camp == 1 else 'enemies',
        name=f'Bot-{camp}-{tank_id}',
        level=36,
    )


class M9MapInventoryAndValidationTests(unittest.TestCase):
    def test_read_only_map_inventory_classification(self):
        with storage.connection() as db:
            report = bot_setup.classify_all_maps(db)
        counts = report['counts']
        self.assertEqual(counts['total_db'], 150)
        self.assertEqual(counts['regular_pvp'], 22)
        self.assertEqual(counts['pve_normal'], 49)
        self.assertEqual(counts['pve_hard'], 44)
        self.assertEqual(counts['world_boss'], 1)
        self.assertEqual(counts['tank_test'], 1)
        self.assertEqual(counts['unsupported'], 33)
        self.assertEqual(len(report['playable']), 116)
        self.assertEqual([m['map_id'] for m in report['missing_assets']], [101])
        self.assertEqual(len(report['incomplete_rules']), 33)
        self.assertEqual(report['practice_aliases'], ['test_desert'])

        # Cross-check all 22 multiplayer maps against client m3 preview catalog on disk
        assets_dir = ROOT / 'assets' / 'html5'
        m3 = json.loads((assets_dir / 'm3_asset_catalog.json').read_text(encoding='utf-8'))
        self.assertEqual(len(bot_setup.MULTIPLAYER_MODES), 22)
        for mode_key in bot_setup.MULTIPLAYER_MODES:
            entry = bot_setup.MAP_REGISTRY[mode_key]
            self.assertTrue(entry['playable'])
            self.assertTrue(entry['supports_multiplayer'])
            self.assertEqual(entry['team_sizes'], (1, 3, 5))
            self.assertEqual(entry['supports_bot_ai'], ('legacy', 'elite_v1'))
            preview = m3['maps'].get(str(entry['map_id']), {}).get('preview')
            self.assertIsNotNone(preview, f'Missing preview for map {entry["map_id"]}')
            self.assertTrue(preview.get('url'), f'Missing preview url for map {entry["map_id"]}')
            self.assertTrue((ROOT / 'assets' / preview['url'].lstrip('/')).is_file(),
                            f'Preview file missing on disk for map {entry["map_id"]}')

    def test_team_size_bot_ai_and_tank_count_compatibility(self):
        # Valid 1v1, 3v3, 5v5 setups
        for size in (1, 3, 5):
            res = bot_setup.validate_map_compatibility(
                'pk_robo',
                allies=[5] * (size - 1),
                enemies=[5] * size,
                bot_ai='elite_v1',
                bot_ai_allies='legacy',
                bot_ai_enemies='elite_v1',
                team_size=size,
                multiplayer=True,
            )
            self.assertEqual(res['max_per_side'], size)

        # Invalid team sizes rejected
        for bad_size in (0, 2, 4, 6):
            with self.assertRaises(ValueError):
                bot_setup.validate_map_compatibility('pk_robo', team_size=bad_size, multiplayer=True)

        # Tank counts exceeding 1v1 / 3v3 rejected
        with self.assertRaises(ValueError):
            bot_setup.validate_map_compatibility('pk_robo', allies=[5], enemies=[5], team_size=1)
        with self.assertRaises(ValueError):
            bot_setup.validate_map_compatibility('pk_robo', allies=[], enemies=[5, 5], team_size=1)
        with self.assertRaises(ValueError):
            bot_setup.validate_map_compatibility('death_mine', allies=[5, 5, 5], enemies=[5, 5, 5], team_size=3)

        # Practice map rejected for multiplayer & elite_v1 AI
        with self.assertRaises(ValueError):
            bot_setup.validate_map_compatibility('test_desert', multiplayer=True)
        with self.assertRaises(ValueError):
            bot_setup.validate_map_compatibility('test_desert', bot_ai='elite_v1', multiplayer=False)

        # Unplayable / unsupported maps rejected
        for bad_mode in ('unsupported_80', 'map_101', 'pve_201', ''):
            with self.assertRaises(ValueError):
                bot_setup.validate_map_compatibility(bad_mode, multiplayer=True)
        with self.assertRaises(ValueError):
            bot_setup.validate_map_compatibility('test', multiplayer=True)

        # validate_setup supports random + team_size and enforces caps
        valid = bot_setup.validate_setup(dict(
            mode='random_death', allies=[5, 5], enemies=[5, 5, 5], team_size=3,
            bot_ai='elite_v1', bot_ai_allies='legacy', bot_ai_enemies='elite_v1',
            bot_guild=False, bot_crystals=False, bot_military=False, quanvu_execute_hint=False,
        ))
        self.assertEqual(valid['mode'], 'random_death')
        self.assertEqual(valid['team_size'], 3)
        with self.assertRaises(ValueError):
            bot_setup.validate_setup(dict(
                mode='random', allies=[5, 5], enemies=[5, 5], team_size=1,
            ))

    def test_random_map_only_picks_valid_compatible_maps(self):
        rng = random.Random(2026)
        pvp_ids = set(bot_setup.BOT_MAPS)
        for pool_name, expected_modes in bot_setup.RANDOM_POOLS.items():
            for team_size in (1, 3, 5):
                seen = set()
                for _ in range(30):
                    chosen, entry = bot_setup.resolve_mode(
                        pool_name, rng=rng, multiplayer=True, team_size=team_size
                    )
                    self.assertIn(chosen, expected_modes)
                    self.assertIn(entry['map_id'], pvp_ids)
                    self.assertNotEqual(entry['map_id'], 101)
                    self.assertNotEqual(chosen, 'test_desert')
                    self.assertTrue(entry['playable'])
                    self.assertTrue(entry['supports_multiplayer'])
                    self.assertIn(team_size, entry['team_sizes'])
                    seen.add(chosen)
                if len(expected_modes) > 1:
                    self.assertGreater(len(seen), 1, f'{pool_name} did not vary across draws')

        # exclude_map_id avoids repeating current map when pool has >1 choice
        for _ in range(25):
            chosen, entry = bot_setup.resolve_mode('random_death', rng=rng, multiplayer=True, exclude_map_id=30)
            self.assertEqual(entry['map_id'], 40)
            self.assertEqual(chosen, 'death_city')

        # configure_room resolves random mode to a concrete playable map & preserves team_size
        state = {'tank_id': 10000019, 'room': {'camp': 1}}
        setup = bot_setup.validate_setup(dict(
            mode='random_pk', allies=[4, 4], enemies=[4, 4, 4], team_size=3,
            bot_ai='legacy', bot_ai_allies='legacy', bot_ai_enemies='elite_v1',
        ))
        bot_setup.configure_room(state, db=None, setup=setup, rng=rng)
        self.assertIn(state['room']['map_id'], bot_setup.PK_MAPS)
        self.assertEqual(state['room']['team_size'], 3)
        self.assertEqual(state['room']['max_num'], 6)
        self.assertEqual(len(state['bots']), 5)


class M9RoomHubMapSelectionTests(unittest.TestCase):
    def setUp(self):
        self.hub = RoomHub()
        self.g_host = self.hub.register(1001, _make_peer_public(1001, 'Host'))
        self.g_guest = self.hub.register(1002, _make_peer_public(1002, 'Guest'))

    def _create_5v5_room(self):
        cfg = bot_setup.room_map_config('pk_robo', multiplayer=True, team_size=5)
        cfg['bot_ai_camps'] = {'1': 'legacy', '2': 'elite_v1'}
        bots = [_make_bot(1, 5, 10000019), _make_bot(1, 5, 10000003), _make_bot(1, 5, 10000008),
                _make_bot(2, 5, 10000031), _make_bot(2, 5, 10000041), _make_bot(2, 5, 10000034), _make_bot(2, 5, 10000036)]
        room = self.hub.create(1001, self.g_host, cfg, bots)
        self.hub.join(1002, self.g_guest, room['code'], camp=1)
        return self.hub.snapshot(1001, self.g_host)['room']

    def test_host_permission_and_validation_on_set_map(self):
        room = self._create_5v5_room()

        # Non-host cannot change map
        denied = self.hub.command(1002, self.g_guest, {
            'v': 1, 'request_id': 'req-nonhost', 'action': 'set_map',
            'mode': 'death_mine', 'team_size': 3, 'revision': room['revision'],
        })
        self.assertFalse(denied['ok'])
        self.assertEqual(denied['error']['code'], 'owner_required')

        # Stale revision rejected
        stale = self.hub.command(1001, self.g_host, {
            'v': 1, 'request_id': 'req-stale', 'action': 'set_map',
            'mode': 'death_mine', 'team_size': 3, 'revision': max(1, room['revision'] - 1),
        })
        self.assertFalse(stale['ok'])
        self.assertEqual(stale['error']['code'], 'room_changed')

        # Unplayable / practice map rejected in multiplayer room
        for bad_mode in ('test_desert', 'test', 'not_a_map'):
            bad = self.hub.command(1001, self.g_host, {
                'v': 1, 'request_id': f'req-bad-{bad_mode}', 'action': 'set_map',
                'mode': bad_mode, 'team_size': 5, 'revision': room['revision'],
            })
            self.assertFalse(bad['ok'])
            self.assertEqual(bad['error']['code'], 'invalid_map')

        # Host switches to 3v3 Death Mine -> trims excess bots cleanly, preserves both humans
        ok = self.hub.command(1001, self.g_host, {
            'v': 1, 'request_id': 'req-3v3', 'action': 'set_map',
            'mode': 'death_mine', 'team_size': 3, 'revision': room['revision'],
        })
        self.assertTrue(ok['ok'])
        updated = ok['room']
        self.assertEqual(updated['map_id'], 30)
        self.assertEqual(updated['mode'], 4)
        self.assertEqual(updated['mode_key'], 'death_mine')
        self.assertEqual(updated['team_size'], 3)
        self.assertEqual(updated['human_count'], 2)
        camp1_occ = [s for s in updated['seats'][:5] if s['kind'] != 'empty']
        camp2_occ = [s for s in updated['seats'][5:] if s['kind'] != 'empty']
        self.assertLessEqual(len(camp1_occ), 3)
        self.assertLessEqual(len(camp2_occ), 3)
        # Slots 3,4 and 8,9 must be empty after shrinking to 3v3
        self.assertTrue(all(updated['seats'][idx]['kind'] == 'empty' for idx in (3, 4, 8, 9)))

        # Host cannot shrink to 1v1 while 2 humans are on camp 1
        conflict = self.hub.command(1001, self.g_host, {
            'v': 1, 'request_id': 'req-1v1-conflict', 'action': 'set_map',
            'mode': 'random_pk', 'team_size': 1, 'revision': updated['revision'],
        })
        self.assertFalse(conflict['ok'])
        self.assertEqual(conflict['error']['code'], 'team_size_conflict')

        # Move guest to camp 2, then shrink to 1v1 random_pk
        moved = self.hub.command(1001, self.g_host, {
            'v': 1, 'request_id': 'req-move', 'action': 'team',
            'account_id': 1002, 'camp': 2, 'revision': updated['revision'],
        })
        self.assertTrue(moved['ok'])
        one_v_one = self.hub.command(1001, self.g_host, {
            'v': 1, 'request_id': 'req-1v1-ok', 'action': 'set_map',
            'mode': 'random_pk', 'team_size': 1, 'revision': moved['room']['revision'],
        })
        self.assertTrue(one_v_one['ok'])
        r1 = one_v_one['room']
        self.assertIn(r1['map_id'], bot_setup.PK_MAPS)
        self.assertEqual(r1['team_size'], 1)
        self.assertEqual(r1['bot_count'], 0)
        self.assertEqual(r1['human_count'], 2)

        # Adding a bot to a full 1v1 camp is rejected
        full = self.hub.command(1001, self.g_host, {
            'v': 1, 'request_id': 'req-addbot-1v1', 'action': 'add_bot',
            'camp': 1, 'level': 5, 'revision': r1['revision'],
        }, bot=_make_bot(1, 5))
        self.assertFalse(full['ok'])
        self.assertEqual(full['error']['code'], 'room_full')

        # Guest readies and host starts selection; set_map must be rejected once started
        self.hub.command(1002, self.g_guest, {'v': 1, 'request_id': 'req-rdy', 'action': 'ready', 'ready': True})
        self.hub.begin_selection(1001, self.g_host)
        started = self.hub.command(1001, self.g_host, {
            'v': 1, 'request_id': 'req-started', 'action': 'set_map',
            'mode': 'pk_maya', 'team_size': 1, 'revision': r1['revision'] + 2,
        })
        self.assertFalse(started['ok'])
        self.assertEqual(started['error']['code'], 'room_started')

    def test_reject_unplayable_maps_on_room_create_and_wire_codec(self):
        # Cannot create shared room with Flash-only map 101, unsupported map 80, or tank_test
        for bad_cfg in (
            dict(map_id=101, mode=1, name='Legacy test'),
            dict(map_id=80, mode=3, name='Unsupported'),
            dict(map_id=7, mode=2, name='Practice', tank_test=True),
        ):
            with self.assertRaises(RoomError) as ctx:
                self.hub.create(1001, self.g_host, bad_cfg)
            self.assertEqual(ctx.exception.code, 'invalid_map')

        # Wire decode/encode round-trip for set_map
        req_bytes = encode_reply({
            'v': 1, 'request_id': 'wire-1', 'action': 'set_map',
            'mode': 'random_occupy', 'team_size': 3, 'revision': 4,
        })
        decoded = decode_request(req_bytes)
        self.assertEqual(decoded['action'], 'set_map')
        self.assertEqual(decoded['mode'], 'random_occupy')
        self.assertEqual(decoded['team_size'], 3)

        # Invalid team_size fails wire decode
        bad_bytes = encode_reply({
            'v': 1, 'request_id': 'wire-bad', 'action': 'set_map',
            'mode': 'pk_robo', 'team_size': 4, 'revision': 4,
        })
        with self.assertRaises(ValueError):
            decode_request(bad_bytes)


if __name__ == '__main__':
    unittest.main()
