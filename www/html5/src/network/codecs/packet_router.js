import {decodePacket as decodeBattlePacket} from './combat_decoders.js';
import {decodeMetaPacket} from './meta_protocol.js';
import {decodeCrystalPacket} from './crystal_protocol.js';
import {decodeAccountPacket} from './account_protocol.js';
import {decodePvePacket} from './pve_companion_protocol.js';
import {decodeMailboxPacket} from './mail_protocol.js';
import {decodeWorldBossPacket} from './world_boss_protocol.js';
import {decodeEconomyPacket} from './economy_protocol.js';
import {decodeRoomsPacket} from './rooms_protocol.js';
import {decodeShopPacket} from './shop_protocol.js';
export function decodePacket(frame) {
  return decodeShopPacket(frame) || decodeRoomsPacket(frame) || decodeEconomyPacket(frame) || decodeWorldBossPacket(frame) || decodeMailboxPacket(frame) || decodePvePacket(frame) || decodeMetaPacket(frame) || decodeCrystalPacket(frame)
    || decodeAccountPacket(frame) || decodeBattlePacket(frame);
}
