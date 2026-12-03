import {PK_MAPS,pkMapName,pkObjectiveText} from './pk_maps.js';
import {DEATH_MAPS,isDeathMap} from '../rendering/death.js';
import {isPveMap} from '../network/codecs/pve_companion_protocol.js';
import {WORLD_BOSS_MAP} from '../network/codecs/world_boss_protocol.js';
import {resolveAssetUrl} from '../core/runtime_paths.ts';
import {fetchCatalogJson} from '../resources/catalog_cache.ts';

export const OBJECTIVE_MAPS=Object.freeze([
  {mapId:12,mode:'base_mineral',name:'Tranh Đoạt Tinh Khoáng',group:'Phá trụ'},
  {mapId:14,mode:'base_ruins',name:'Di Tích Maya',group:'Phá trụ'},
  {mapId:50,mode:'base_town',name:'Thị Trấn Ánh Dương',group:'Phá trụ'},
  {mapId:169,mode:'base_polar',name:'Địa Cực Dota',group:'Phá trụ'},
  {mapId:7,mode:'occupy_desert',name:'Việt Dã',group:'Chiếm cứ điểm'},
  {mapId:9,mode:'occupy_tomb',name:'Cổ Mộ',group:'Chiếm cứ điểm'},
  {mapId:10,mode:'occupy_freight',name:'Trung Tâm Vận Chuyển',group:'Chiếm cứ điểm'},
  {mapId:37,mode:'occupy_military',name:'Quân Khu Tử Thần',group:'Chiếm cứ điểm'},
  {mapId:170,mode:'occupy_quicksand',name:'Vùng Cát Lún',group:'Chiếm cứ điểm'},
  {mapId:70,mode:'escort_bomb',name:'Hộ Tống Xe Bom',group:'Hộ tống'},
]);
// Existing native test_desert room: same map7 assets, different server rules.
// Keep it out of OBJECTIVE_MAPS and the server's ranked map pool.
export const PRACTICE_MAP=Object.freeze({mapId:7,mode:'test_desert',name:'Việt Dã luyện tập',group:'Luyện tập'});
export const BATTLE_MAPS=Object.freeze([...PK_MAPS.map(row=>({...row,group:'PK'})),...OBJECTIVE_MAPS,...DEATH_MAPS,PRACTICE_MAP]);
export const TEAM_SIZE_OPTIONS=Object.freeze([1,3,5]);
export const MAP_CATEGORIES=Object.freeze([
  {id:'all',label:'Tất cả'},
  {id:'pk',label:'PK'},
  {id:'occupy',label:'Chiếm cứ điểm'},
  {id:'base',label:'Phá trụ'},
  {id:'escort',label:'Hộ tống'},
  {id:'death',label:'Sinh Tử'},
  {id:'practice',label:'Luyện tập'},
]);
export const RANDOM_MAP_MODES=Object.freeze([
  {mode:'random',category:'all',label:'Ngẫu nhiên (Tất cả)',group:'Ngẫu nhiên',
    description:'Chọn ngẫu nhiên 1 trong 22 bản đồ PvP khả dụng'},
  {mode:'random_pk',category:'pk',label:'Ngẫu nhiên · PK',group:'PK',
    description:'Chọn ngẫu nhiên bản đồ chế độ PK (10 bản đồ)'},
  {mode:'random_occupy',category:'occupy',label:'Ngẫu nhiên · Chiếm cứ điểm',group:'Chiếm cứ điểm',
    description:'Chọn ngẫu nhiên bản đồ Chiếm cứ điểm (5 bản đồ)'},
  {mode:'random_base',category:'base',label:'Ngẫu nhiên · Phá trụ',group:'Phá trụ',
    description:'Chọn ngẫu nhiên bản đồ Phá trụ (4 bản đồ)'},
  {mode:'random_escort',category:'escort',label:'Ngẫu nhiên · Hộ tống',group:'Hộ tống',
    description:'Chọn bản đồ Hộ Tống Xe Bom'},
  {mode:'random_death',category:'death',label:'Ngẫu nhiên · Sinh Tử',group:'Sinh Tử',
    description:'Chọn ngẫu nhiên bản đồ Sinh Tử (2 bản đồ)'},
]);
const CATEGORY_BY_GROUP=Object.freeze({
  'PK':'pk','Chiếm cứ điểm':'occupy','Phá trụ':'base',
  'Hộ tống':'escort','Sinh Tử':'death','Luyện tập':'practice',
});
const WIRE_MODE_BY_CATEGORY=Object.freeze({pk:3,occupy:2,base:1,escort:1,death:4,practice:2});
const DURATION_BY_MODE=Object.freeze({pk_totem:210,pk_polar:210});
const DURATION_BY_CATEGORY=Object.freeze({pk:240,occupy:600,base:900,escort:900,death:150,practice:0});
export const SELECTABLE_MAP_CATALOG=Object.freeze(BATTLE_MAPS.map(row=>{
  const category=CATEGORY_BY_GROUP[row.group]||'pk';
  const practice=row.mode==='test_desert';
  return Object.freeze({
    mapId:row.mapId,
    mode:row.mode,
    name:row.name,
    group:row.group,
    category,
    wireMode:WIRE_MODE_BY_CATEGORY[category]||3,
    teamSizes:Object.freeze(practice?[1]:[1,3,5]),
    minPerSide:1,
    maxPerSide:5,
    supportsMultiplayer:!practice,
    supportsBotAI:Object.freeze(practice?['legacy']:['legacy','elite_v1']),
    durationSec:DURATION_BY_MODE[row.mode]??DURATION_BY_CATEGORY[category]??240,
    objective:practice?'Luyện chiêu · 5 tank Lv6 · Hồi sinh sau 5 giây · Không giới hạn giờ'
      :category==='death'?'Một mạng mỗi vòng · Thắng 2 vòng'
      :category==='base'?'Phá hủy căn cứ đối phương · 15 phút'
      :category==='occupy'?'Giữ cứ điểm · 1.000 điểm · 10 phút'
      :category==='escort'?'Hộ tống xe bom về đích · 15 phút'
      :pkObjectiveText(row.mapId),
    playable:true,
  });
}));
export const isRandomMode=mode=>RANDOM_MAP_MODES.some(row=>row.mode===mode);
export const isSelectableMode=(mode,{multiplayer=false}={})=>{
  if(isRandomMode(mode))return true;
  const entry=SELECTABLE_MAP_CATALOG.find(row=>row.mode===mode&&row.playable);
  return !!entry&&(!multiplayer||entry.supportsMultiplayer);
};
export function getMapMeta(modeOrId,room=null){
  if(typeof modeOrId==='string'){
    const randomEntry=RANDOM_MAP_MODES.find(row=>row.mode===modeOrId);
    if(randomEntry)return randomEntry;
    return SELECTABLE_MAP_CATALOG.find(row=>row.mode===modeOrId)||null;
  }
  const id=Number(modeOrId);
  if(id===7&&isPracticeRoom(room))return SELECTABLE_MAP_CATALOG.find(row=>row.mode==='test_desert')||null;
  return SELECTABLE_MAP_CATALOG.find(row=>row.mapId===id&&row.mode!=='test_desert')||null;
}
export function getSelectableMaps({category='all',teamSize=null,multiplayer=false,includePractice=true}={}){
  return SELECTABLE_MAP_CATALOG.filter(row=>row.playable
    &&(!multiplayer||row.supportsMultiplayer)
    &&(includePractice||row.category!=='practice')
    &&(category==='all'||row.category===category)
    &&(teamSize==null||row.teamSizes.includes(Number(teamSize))));
}
export function pickRandomMap(randomMode='random',{teamSize=null,multiplayer=true,excludeMapId=null,rng=Math.random}={}){
  const spec=RANDOM_MAP_MODES.find(row=>row.mode===randomMode);
  if(!spec)return null;
  let pool=getSelectableMaps({category:spec.category,teamSize,multiplayer,includePractice:false});
  if(!pool.length)return null;
  if(excludeMapId!=null&&pool.length>1){
    const filtered=pool.filter(row=>row.mapId!==Number(excludeMapId));
    if(filtered.length)pool=filtered;
  }
  const index=Math.min(pool.length-1,Math.max(0,Math.floor(rng()*pool.length)));
  return pool[index];
}
export function validateMapSelection({mode,teamSize=null,allies=null,enemies=null,
  botAI='legacy',botAIAllies=null,botAIEnemies=null,multiplayer=false}={}){
  if(teamSize!=null&&!TEAM_SIZE_OPTIONS.includes(Number(teamSize)))
    return {ok:false,reason:'Quy mô đội hình phải là 1v1, 3v3 hoặc 5v5.'};
  const size=teamSize==null?null:Number(teamSize);
  let pool=[];
  if(isRandomMode(mode)){
    const spec=RANDOM_MAP_MODES.find(row=>row.mode===mode);
    pool=getSelectableMaps({category:spec.category,teamSize:size,multiplayer,includePractice:false});
    if(!pool.length)return {ok:false,reason:'Không có bản đồ khả dụng cho lựa chọn ngẫu nhiên này.'};
  }else{
    const entry=SELECTABLE_MAP_CATALOG.find(row=>row.mode===mode&&row.playable);
    if(!entry)return {ok:false,reason:'Bản đồ chưa được hỗ trợ hoặc thiếu tài nguyên.'};
    if(multiplayer&&!entry.supportsMultiplayer)
      return {ok:false,reason:'Bản đồ luyện tập không hỗ trợ phòng nhiều người chơi.'};
    if(size!=null&&!entry.teamSizes.includes(size))
      return {ok:false,reason:`Bản đồ ${entry.name} không hỗ trợ đội hình ${size}v${size}.`};
    pool=[entry];
  }
  const allowedAI=pool.reduce((acc,row)=>acc.filter(ai=>row.supportsBotAI.includes(ai)),['legacy','elite_v1']);
  for(const policy of [botAI,botAIAllies,botAIEnemies]){
    if(policy!=null&&!allowedAI.includes(policy))
      return {ok:false,reason:'Loại bot AI không tương thích với bản đồ đã chọn.'};
  }
  const cap=size??Math.min(...pool.map(row=>row.maxPerSide));
  if(Array.isArray(allies)&&allies.length>Math.max(0,cap-1))
    return {ok:false,reason:`Số bot cùng đội vượt quá giới hạn đội hình ${cap}v${cap}.`};
  if(Array.isArray(enemies)&&enemies.length>cap)
    return {ok:false,reason:`Số bot đối thủ vượt quá giới hạn đội hình ${cap}v${cap}.`};
  return {ok:true,mode,teamSize:size,maxPerSide:cap};
}
export function mapPreviewAsset(assets,mapId){
  const key=String(mapId);
  const preview=assets?.m3?.maps?.[key]?.preview;
  if(preview?.url)return {src:resolveAssetUrl(preview.url),width:preview.width||154,height:preview.height||70};
  const mapRow=assets?.loadingPresentation?.maps?.[key];
  const minimapKey=mapRow?.miniKey||mapRow?.minimap;
  const minimap=minimapKey&&assets?.loadingPresentation?.assets?.[minimapKey];
  if(minimap?.url)return {src:resolveAssetUrl(minimap.url),width:minimap.width||200,height:minimap.height||131};
  return null;
}
export const isBattleMap=id=>BATTLE_MAPS.some(row=>row.mapId===Number(id))||isPveMap(id)||Number(id)===WORLD_BOSS_MAP;
export const isBattleMode=mode=>BATTLE_MAPS.some(row=>row.mode===mode)||isRandomMode(mode);
// Read the acknowledged native room, never a next-match preference. Ordinary
// map7 and ranked map7 must retain their capture-point labels and clock.
export const isPracticeRoom=room=>Number(room?.mapId)===7&&Number(room?.roomType)===2
  &&room?.name==='Phòng test tank - Việt Dã';
const SURRENDER_ROOM_TYPES=new Set([1,2,5,6,9,12,15,16,17,18,19]);
export function canSurrenderBattle(state,room) {
  if(!state||state.isLook||state.result||state.mode==='test_desert'||room?.mode==='test_desert'||isPracticeRoom(room))return false;
  const roomType=Number(state.roomType);
  return SURRENDER_ROOM_TYPES.has(roomType)||(roomType===4&&isPveMap(state.mapId));
}
export const battleMapName=(id,room=null)=>Number(id)===7&&isPracticeRoom(room)?PRACTICE_MAP.name
  :Number(id)===WORLD_BOSS_MAP?'Cứ địa Lunar · Boss Thế Giới'
  :isPveMap(id)?room?.name||`PvE · Màn ${Number(id)}`:BATTLE_MAPS.find(row=>row.mapId===Number(id))?.name||pkMapName(id);
export const battleObjectiveText=(id,room=null)=>{
  if(Number(id)===WORLD_BOSS_MAP)return 'Boss Thế Giới · HP chung toàn server · Hồi sinh 5 giây · Thu 8 năng lượng để thay kỹ năng E';
  if(Number(id)===7&&isPracticeRoom(room))return 'Luyện chiêu · 5 tank Lv6 · Hồi sinh sau 5 giây · Không giới hạn giờ';
  if(isPveMap(id))return 'PvE đơn · 3 mạng · 15 phút · Hoàn thành mục tiêu của màn';
  if(isDeathMap(id))return 'Một mạng mỗi vòng · Thắng 2 vòng';
  const row=OBJECTIVE_MAPS.find(row=>row.mapId===Number(id));
  return row?.group==='Phá trụ'?'Phá hủy căn cứ đối phương · 15 phút'
    :row?.group==='Chiếm cứ điểm'?'Giữ cứ điểm · 1.000 điểm · 10 phút'
    :Number(id)===70?'Hộ tống xe bom về đích · 15 phút':pkObjectiveText(id);
};

export async function loadModeCatalog(url='./m810_modes_catalog.json',{refresh=false}={}) {
  return fetchCatalogJson(url,{refresh,errorMessage:'Không tải được tài nguyên các chế độ chiến đấu.'});
}

/** Additive native definitions. Map7 already existed as a test map; replace
 * only that definition, with the same original geometry source checksum. */
export function mergeModeCatalog(catalog,extra,baseSha256) {
  if(extra?.schemaVersion!==1||extra.source?.m6CatalogSha256!==baseSha256
      ||extra.mapChoices?.length!==OBJECTIVE_MAPS.length||OBJECTIVE_MAPS.some(m=>
        !extra.mapChoices.some(row=>row.mapId===m.mapId&&row.mode===m.mode)))
    throw new Error('Tài nguyên chế độ chiến đấu không khớp client.');
  for(const [logical,resource] of Object.entries(extra.assets||{})) {
    const previous=catalog.assets[logical];
    if(resource.reuseM6) {
      const sourceMissing=resource.sha256===null&&previous?.exists===false&&previous?.status==='source_missing';
      if(!previous||(!sourceMissing&&previous.sha256!==resource.sha256))throw new Error(`Sai tài nguyên dùng chung: ${logical}`);
    } else {
      if(previous&&previous.sha256!==resource.sha256)throw new Error(`Trùng tài nguyên khác nội dung: ${logical}`);
      catalog.assets[logical]=previous||resource;
    }
  }
  for(const [table,rows] of Object.entries(extra.bindings||{})) {
    if(!['skills','buffs','exhibits','sceneItems','aiNPCs','aiArms','mapNPCs','appearances'].includes(table))throw new Error('Bảng chế độ không hợp lệ');
    catalog[table]||={};
    for(const [id,row] of Object.entries(rows))catalog[table][id]={...catalog[table][id],...row,
      ...(row.resources?{resources:{...catalog[table][id]?.resources,...row.resources}}:{})};
  }
  for(const [id,map] of Object.entries(extra.maps||{})) {
    if(!OBJECTIVE_MAPS.some(row=>row.mapId===Number(id)))throw new Error('Bản đồ ngoài danh sách đã kiểm');
    if(catalog.maps[id]&&Number(id)!==7)throw new Error('Trùng bản đồ đã có');
    if(Number(id)===7&&catalog.maps[id]?.source?.sha256&&catalog.maps[id].source.sha256!==catalog.assets[map.source.assetRef]?.sha256)
      throw new Error('Bản đồ Việt Dã không khớp bản gốc');
    catalog.maps[id]=map;
  }
  for(const [id,row] of Object.entries(extra.dependencies||{}))catalog.dependencyManifests.maps[id]=row;
  for(const [kind,rows] of Object.entries(extra.runtime||{})) {
    const table=catalog.dependencyManifests.runtime[kind]||={};
    for(const [id,row] of Object.entries(rows))table[id]={...table[id],...row,
      logicalResources:[...new Set([...(table[id]?.logicalResources||[]),...row.logicalResources])]};
  }
  catalog.modePresentation={maps:extra.hudMaps,resources:extra.presentation,skillText:extra.skillText};
  return catalog;
}
