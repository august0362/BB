/* Native SelectExtraFuncProxy / SelectTankWindow / CorpsSkillSelectProxy.
 * Exposes the selected owned tank's C427 crystal board and slot 1 C322 supplementary skill.
 * In competitive PvP modes, all 16 Balance V1 supplementary skills (including #16 Bất Khuất)
 * are unlocked immediately without guild membership and locked once selection is confirmed/started.
 * PvE progression modes preserve guild membership, slot unlock, and learned/researched gating. */
import {element,actionButton,assetImage,selectInput,nativeText} from '../../core/dom_helpers.js';
import {createNativePanel} from '../lobby/native_panel.js';
import {encodeGuildAction} from '../../network/codecs/account_protocol.js';
import {
  COMPETITIVE_SUPPLEMENTARY_SKILLS,
  COMPETITIVE_SUPPLEMENTARY_BY_GROUP,
  INDOMITABLE_GROUP_ID,
  M10A_ICONS,
  isCompetitiveSnapshot,
} from '../../resources/loaders/m10a_combat_overlay.js';

export const SELECTION_EXTRAS_GEOMETRY=Object.freeze({frame:[457,437,183,67],crystal:[493,447,108,20],guild:[404,435,50,50],switch:[405,485,49,21],popup:[157,448,350,132]});

function buildCompetitiveOptions(skills) {
  const iconByGroup=new Map();
  for(const row of skills){
    if(row?.icon&&!iconByGroup.has(Number(row.nGuildSkillId))){
      iconByGroup.set(Number(row.nGuildSkillId),row.icon);
    }
  }
  return COMPETITIVE_SUPPLEMENTARY_SKILLS.map(spec=>{
    const icon=spec.group===INDOMITABLE_GROUP_ID
      ?(iconByGroup.get(INDOMITABLE_GROUP_ID)||M10A_ICONS.indomitableSkill)
      :(iconByGroup.get(spec.group)||null);
    return {
      nGuildSkillId:spec.group,
      nLevel:1,
      requestedLevel:1,
      nSkillTpltPvpId:spec.skillBase,
      nSkillTpltPveId:spec.skillBase,
      nWeight:spec.weight,
      skillType:2,
      name:spec.name,
      shortName:spec.shortName,
      cooldownMs:spec.cooldownMs,
      description:spec.competitiveDesc,
      competitive:true,
      icon,
    };
  });
}

function resolveCompetitiveSelectedGroup(snapshot,account) {
  const slotGroup=Number(account?.slots?.[1]?.skillId||0);
  if(COMPETITIVE_SUPPLEMENTARY_BY_GROUP[String(slotGroup)])return slotGroup;
  const accountId=clientIdentity(snapshot);
  const selfBrief=(snapshot?.flow?.roster||[]).find(person=>person?.accountId===accountId);
  const command=Number(selfBrief?.commandSkill||0);
  const commandGroup=command>>>4;
  if(COMPETITIVE_SUPPLEMENTARY_BY_GROUP[String(commandGroup)])return commandGroup;
  return 1100;
}

export function selectionExtrasModel(snapshot,catalog={}) {
  const competitive=isCompetitiveSnapshot(snapshot);
  const tank=(snapshot?.meta?.tanks||[]).find(t=>t.containerType===0&&t.tankId===snapshot?.play?.selection?.selectedTankId)||null;
  const boards=Object.values(snapshot?.crystals?.boards||{}).sort((a,b)=>a.boardId-b.boardId);
  const boardId=boards.some(b=>b.boardId===tank?.crystalSchemeId)?tank.crystalSchemeId:boards[0]?.boardId||0;
  const account=snapshot?.account||{},active=account.slots?.[1],skills=catalog.guildSkills||[];
  const ownId=clientIdentity(snapshot);
  const locked=Array.isArray(snapshot?.flow?.lockedAccountIds)&&snapshot.flow.lockedAccountIds.includes(ownId);
  const mutable=snapshot?.phase==='ready'&&snapshot?.play?.phase==='selecting'&&!snapshot.play.busy&&!locked;

  if(competitive){
    const allSkills=buildCompetitiveOptions(skills);
    const currentGroup=resolveCompetitiveSelectedGroup(snapshot,account);
    const current=allSkills.find(row=>row.nGuildSkillId===currentGroup)||allSkills[0]||null;
    const options=allSkills.filter(row=>row.nGuildSkillId!==current?.nGuildSkillId);
    return {
      competitive:true,
      locked,
      tank,
      boards,
      boardId,
      options,
      allSkills,
      current,
      guildOpen:true,
      mutable,
    };
  }

  const used=new Set(Object.values(account.slots||{}).map(slot=>slot.skillId));
  const options=skills.filter(row=>[1,2].includes(row.skillType)&&!used.has(row.nGuildSkillId)&&
    row.nLevel===Math.min(account.learned?.[row.nGuildSkillId]||0,account.research?.[row.nGuildSkillId]||0))
    .map(row=>({...row,requestedLevel:account.learned[row.nGuildSkillId]}));
  // SelectTankWindow.refreshCorpsSkill displays the native default 1100 behind
  // the lock when the player has no Guild; saved skills remain owned, not active.
  const current=skills.find(row=>row.nGuildSkillId===(account.guild?active?.skillId:1100)&&row.nLevel===(account.guild?active?.level:1))||null;
  return {
    competitive:false,
    locked,
    tank,
    boards,
    boardId,
    options,
    allSkills:options,
    current,
    guildOpen:!!account.guild&&!!(account.slotFlags&2),
    mutable,
  };
}

function skillTooltipText(row,competitive) {
  if(!row)return '';
  const name=nativeText(row.name);
  const desc=nativeText(row.description||'');
  if(competitive){
    const cdSec=row.cooldownMs?Math.round(row.cooldownMs/1000):null;
    const header=cdSec?`${name} · Chuẩn PvP (CD ${cdSec}s)`:`${name} · Chuẩn PvP`;
    return desc?`${header}\n${desc}`:header;
  }
  return desc?`${name} · Cấp ${row.nLevel}\n${desc}`:`${name} · Cấp ${row.nLevel}`;
}

function at(node,[x,y,w,h]){Object.assign(node.style,{position:'absolute',left:`${x}px`,top:`${y}px`,...(w==null?{}:{width:`${w}px`}),...(h==null?{}:{height:`${h}px`})});return node;}
export function createSelectionExtras({host,client,assets,run=work=>work()}) {
  return new SelectionExtras({host,client,assets,run});
}
class SelectionExtras {
  constructor({host,client,assets,run}) {
    Object.assign(this,{host,client,assets,run,disposed:false,open:false,pending:false,notice:'',epoch:0});
    this.root=element('div',null,'m82-selection-extras');host.append(this.root);
    this.abort=new AbortController();
    host.addEventListener('pointerdown',event=>{if(this.open&&!this.root.contains(event.target)){this.open=false;this.render();}},{signal:this.abort.signal});
    this.root.addEventListener('keydown',event=>{if(event.key==='Escape'&&this.open){event.preventDefault();event.stopPropagation();this.open=false;this.render();this.root.querySelector('[data-testid="selection-guild-switch"]')?.focus({preventScroll:true});}});
    this.root.addEventListener('focusout',event=>{if(this.open&&event.relatedTarget&&!this.root.contains(event.relatedTarget)){this.open=false;this.render();}});
  }
  update(snapshot) {
    if(this.disposed)return;
    const identity=[clientIdentity(snapshot),this.client.generation,snapshot.play?.selection?.sceneId].join('|');
    if(this.identity!==identity){this.identity=identity;this.epoch++;this.pending=false;this.open=false;this.notice='';}
    this.snapshot=snapshot;
    const signature=JSON.stringify([
      identity,
      snapshot.phase,
      snapshot.play?.phase,
      snapshot.play?.busy,
      snapshot.play?.selection?.selectedTankId,
      snapshot.flow?.lockedAccountIds,
      snapshot.flow?.roster,
      snapshot.meta?.revision,
      snapshot.crystals?.revision,
      snapshot.account?.revision,
    ]);
    if(signature!==this.signature){
      this.signature=signature;
      if(snapshot.play?.phase!=='selecting'||!this.model.mutable)this.open=false;
      this.render();
    }
  }
  get model(){return selectionExtrasModel(this.snapshot,this.assets?.account);}
  picture(path,rect,alt='') {
    const asset=this.assets?.get?.(path)||this.assets?.ui?.assets?.[path];if(!asset)return null;
    const image=this.assets?.menuArt?this.assets.menuArt(asset,alt):assetImage(asset,alt);return at(image,[rect[0],rect[1],rect[2]??asset.width,rect[3]??asset.height]);
  }
  equipSkill(skillId,level,competitive) {
    if(!competitive||typeof this.client.action!=='function'){
      return this.client.setSelectionGuildSkill(skillId,level);
    }
    // In competitive PvP selection, all 16 supplementary skills are unlocked without
    // requiring guild membership; send C322 slot 1 directly and await server S1350/S1045 ACK.
    return this.client.action('selectionGuild',['selecting'],async gate=>{
      const values={slotId:1,skillId,level:level||1},after=gate.sequence;
      gate.send(encodeGuildAction('equipSkill',values));
      const packet=await gate.until(history=>{
        const slots=history.find(p=>p.sequence>after&&p.type==='guildSlots'&&p.slots.some(row=>
          row.slotId===1&&row.skillId===skillId));
        return history.find(p=>p.sequence>after&&(
          p.type==='limits'&&slots&&p.sequence>slots.sequence
          ||p.type==='selected'&&p.accountId===this.client.state?.accountId&&(p.commandSkill>>>4)===skillId
          ||p.type==='systemError'&&p.requestId===322
          ||p.type==='battleStart'
          ||p.type==='backToMain'
        ));
      },'đổi kỹ năng bổ trợ trước trận');
      if(packet.type==='systemError'){
        const message=packet.params?.[0]||`Máy chủ từ chối đổi kỹ năng bổ trợ (${packet.errorId}).`;
        throw new Error(message);
      }
      if(packet.type==='battleStart'||packet.type==='backToMain')return null;
      return packet;
    });
  }
  async mutate(task) {
    if(this.disposed||this.pending||!this.model.mutable)return;
    const epoch=this.epoch;this.pending=true;this.open=false;this.notice='Đang chờ xác nhận…';this.render();
    try {await this.run(async()=>{try{await task();if(!this.disposed&&epoch===this.epoch)this.notice='';}catch(error){if(!this.disposed&&epoch===this.epoch)this.notice=error.message;throw error;}});}
    catch(error){if(!this.disposed&&epoch===this.epoch)this.notice=error.message;}
    finally{if(!this.disposed&&epoch===this.epoch){this.pending=false;this.snapshot=this.client.snapshot();this.render();}}
  }
  render() {
    if(this.disposed||!this.snapshot)return;
    this.root.hidden=this.snapshot.play?.phase!=='selecting';if(this.root.hidden){this.root.replaceChildren();return;}
    const focus=this.root.contains(document.activeElement)?document.activeElement?.dataset?.selectionExtrasFocus:null;
    const model=this.model,disabled=this.pending||!model.mutable,content=[],epoch=this.epoch;
    const current=()=>!this.disposed&&epoch===this.epoch;
    const bg=this.picture('zh_CN/gui_summer/controls/pvp/extra_func_BG.png',SELECTION_EXTRAS_GEOMETRY.frame);if(bg)content.push(bg);
    const label=this.picture('zh_CN/gui_summer/controls/pvp/extra_func_crystal_t.png',[464,449]);
    if(label)content.push(label);else content.push(at(element('span','Tinh thể','m82-selection-crystal-label'),[458,432,130,16]));
    const select=selectInput(model.boards.map(board=>({value:board.boardId,label:nativeText(board.name)||`Bảng ${board.boardId}`})),model.boardId,'Bảng tinh thể của tank đang chọn');
    select.dataset.testid='selection-crystal-board';select.dataset.selectionExtrasFocus='crystal';select.disabled=disabled||!model.tank||!model.boards.length;
    select.title=model.competitive?'Bảng tinh thể chuẩn thi đấu PvP (30 ô · Tối đa Lv3 · Cố định khi vào trận)':'Bảng tinh thể của tank đang chọn';
    select.addEventListener('change',()=>{if(!current())return;const boardId=Number(select.value),tankUuid=model.tank?.uuid;this.mutate(()=>this.client.setSelectionCrystal(boardId,tankUuid));});content.push(at(select,SELECTION_EXTRAS_GEOMETRY.crystal));
    const open=()=>{if(!current()||disabled||!model.guildOpen)return;this.open=!this.open;this.render();};
    const skillLabel=!model.guildOpen?'Kỹ năng Guild chưa mở'
      :model.current?nativeText(model.current.name)
      :(model.competitive?'Kỹ năng bổ trợ PvP':'Kỹ năng Guild');
    const skillTitle=!model.guildOpen
      ?'Tham gia Guild và mở ô kỹ năng chủ động để sử dụng'
      :model.locked
        ?`${skillTooltipText(model.current,model.competitive)}\n(Đã khóa lựa chọn cho trận này)`
        :model.current
          ?skillTooltipText(model.current,model.competitive)
          :(model.competitive?'Chọn 1 trong 16 kỹ năng bổ trợ chuẩn PvP (không cần Guild)':'Chọn kỹ năng Guild');
    const skill=actionButton('',open,{disabled:disabled||!model.guildOpen,className:'m82-selection-guild-icon',testId:'selection-guild-current'});
    skill.dataset.selectionExtrasFocus='guild';skill.setAttribute('aria-label',skillLabel);skill.title=skillTitle;
    if(model.current?.icon)skill.append(assetImage(model.current.icon,nativeText(model.current.name)));
    if(!model.guildOpen){const lockedArt=this.picture('zh_CN/gui_summer/controls/public/locked.png',[10,5]);if(lockedArt)skill.append(lockedArt);else skill.append(element('span','🔒'));}
    else if(!model.current?.icon)skill.textContent=model.competitive?'Bổ trợ':'Guild';content.push(at(skill,SELECTION_EXTRAS_GEOMETRY.guild));
    const switchLabel=model.competitive?'Đổi kỹ năng bổ trợ PvP (mở sẵn 16 kỹ năng)':'Đổi kỹ năng Guild';
    const button=actionButton('',open,{disabled:disabled||!model.guildOpen,className:'m82-selection-guild-switch',title:model.locked?'Đã chốt lựa chọn cho trận đấu':switchLabel,testId:'selection-guild-switch'});
    button.dataset.selectionExtrasFocus='switch';button.setAttribute('aria-label',switchLabel);button.setAttribute('aria-expanded',String(this.open));
    const switchArt=this.assets?.ui?.assets?.['selection.switchSkill'];if(switchArt)button.append(assetImage(switchArt));else button.textContent='Đổi';content.push(at(button,SELECTION_EXTRAS_GEOMETRY.switch));
    if(this.notice){const status=at(element('div',this.notice,'m82-selection-extra-status'),[232,512,400,36]);status.setAttribute('role','status');content.push(status);}
    if(this.open){
      const popupHeight=model.competitive?168:148;
      const listHeight=model.competitive?140:120;
      const popupTop=model.competitive?SELECTION_EXTRAS_GEOMETRY.popup[1]-20:SELECTION_EXTRAS_GEOMETRY.popup[1];
      const popup=at(element('div',null,'m82-selection-guild-popup'),[SELECTION_EXTRAS_GEOMETRY.popup[0],popupTop,SELECTION_EXTRAS_GEOMETRY.popup[2],popupHeight-16]);
      popup.setAttribute('role','group');popup.setAttribute('aria-label',model.competitive?'Chọn kỹ năng bổ trợ thi đấu (16 kỹ năng mở sẵn)':'Chọn kỹ năng Guild');
      if(this.assets?.panels?.assets){
        const frame=createNativePanel({assets:this.assets.panels.assets,kind:'box3',state:'LIGHT_BG',width:350,height:popupHeight});
        popup.append(at(frame.root,[0,-8]));
      }
      const arrow=this.picture('zh_CN/gui_summer/controls/helper/tankhelper_arrow.png',[254,-18]);if(arrow)popup.append(arrow);
      const list=at(element('div',null,'m82-selection-guild-options'),[17,6,320,listHeight]);
      list.style.overflowY='auto';
      list.tabIndex=0;list.dataset.selectionExtrasFocus='options';
      for(const row of model.options){
        const aria=model.competitive?`${nativeText(row.name)} (Chuẩn PvP)`:`${nativeText(row.name)} cấp ${row.nLevel}`;
        const pick=actionButton('',()=>{if(current())this.mutate(()=>this.equipSkill(row.nGuildSkillId,row.requestedLevel,model.competitive));},{
          disabled,
          className:'m82-selection-guild-option',
          title:skillTooltipText(row,model.competitive),
          testId:`selection-guild-skill-${row.nGuildSkillId}`,
        });
        pick.setAttribute('aria-label',aria);
        pick.dataset.selectionExtrasFocus=`skill-${row.nGuildSkillId}`;
        if(row.icon)pick.append(assetImage(row.icon,nativeText(row.name)));
        else pick.append(element('span',nativeText(row.shortName||row.name)));
        list.append(pick);
      }
      if(!model.options.length)list.append(element('p','Chưa có kỹ năng khác. Hãy học kỹ năng trong Guild.'));
      popup.append(list);content.push(popup);
    }
    this.root.replaceChildren(...content);
    if(focus)this.root.querySelector(`[data-selection-extras-focus="${focus}"]`)?.focus({preventScroll:true});
  }
  dispose(){this.disposed=true;this.epoch++;this.abort.abort();this.root.remove();}
}
function clientIdentity(snapshot){return snapshot?.meta?.character?.accountId??snapshot?.accountId??'';}
